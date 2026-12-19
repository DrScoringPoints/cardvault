package com.cardvault.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.RectF
import android.hardware.camera2.CaptureRequest
import android.os.Bundle
import android.os.SystemClock
import android.util.Size
import android.view.Gravity
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.camera2.interop.Camera2Interop
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max

/**
 * Camera screen for CardVault 1.0.5.14:
 * - Continuous autofocus enabled by default + tap-to-focus on preview (AF+AE, auto-cancels after 4s)
 * - Pinch-to-zoom + quick zoom pills (1x / 2x / 3x) clamped to device zoomState
 * - Reticle crop-box OCR filtering so pulling a card back ignores unrelated card text outside the box
 * - Tap-to-scan: returns the fresh set-code line (preferred) or scan-box text lines (for card-name scan)
 */
class ScannerActivity : AppCompatActivity() {
    private val recognizer by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }
    private val tap = ScanTap()
    private lateinit var executor: ExecutorService
    private lateinit var hint: TextView
    private lateinit var previewView: PreviewView
    private lateinit var overlayView: ScanOverlayView
    private val zoomButtons = mutableListOf<Pair<Float, Button>>()
    private var camera: Camera? = null
    private var currentZoom = 1f
    private var minZoom = 1f
    private var maxZoom = 4f
    private var done = false
    private var noCodeNoteUntil = 0L
    private var isPinching = false
    private var torchButton: Button? = null
    private var torchOn = false

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startCamera() else finishWith(null, "Camera permission is off. Turn it on in Settings > Apps > CardVault.")
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        executor = Executors.newSingleThreadExecutor()

        previewView = PreviewView(this).apply {
            layoutParams = FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
            scaleType = PreviewView.ScaleType.FILL_CENTER
        }
        overlayView = ScanOverlayView(this).apply {
            layoutParams = FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        }

        val scaleDetector = ScaleGestureDetector(this, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScaleBegin(detector: ScaleGestureDetector): Boolean {
                isPinching = true
                return true
            }

            override fun onScale(detector: ScaleGestureDetector): Boolean {
                val target = (currentZoom * detector.scaleFactor).coerceIn(minZoom, maxZoom)
                camera?.cameraControl?.setZoomRatio(target)
                return true
            }

            override fun onScaleEnd(detector: ScaleGestureDetector) {
                previewView.postDelayed({ isPinching = false }, 150)
            }
        })

        previewView.setOnTouchListener { _, event ->
            scaleDetector.onTouchEvent(event)
            if (!isPinching && event.action == MotionEvent.ACTION_UP && event.pointerCount == 1) {
                focusAt(event.x, event.y)
            }
            true
        }

        hint = TextView(this).apply {
            text = PROMPT
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#AA000000"))
            setPadding(32, 20, 32, 20)
            textSize = 15f
            gravity = Gravity.CENTER
        }

        val zoomRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        for (level in listOf(1f, 2f, 3f)) {
            val btn = Button(this).apply {
                text = "${level.toInt()}x"
                textSize = 13f
                minWidth = 0
                minimumWidth = 0
                minHeight = 0
                minimumHeight = 0
                setPadding(28, 12, 28, 12)
                setOnClickListener { setZoom(level) }
            }
            zoomButtons.add(level to btn)
            zoomRow.addView(btn, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                leftMargin = 8
                rightMargin = 8
            })
        }
        updateZoomButtons(1f)

        // Flashlight toggle (vc40, Devin 4:19 PM CT: dark spot, "Can we maybe use flashlight or something and then focus off that?")
        // Hidden until the camera reports a flash unit.
        val torch = Button(this).apply {
            textSize = 13f
            minWidth = 0
            minimumWidth = 0
            minHeight = 0
            minimumHeight = 0
            setPadding(36, 14, 36, 14)
            visibility = android.view.View.GONE
            setOnClickListener { toggleTorch() }
        }
        torchButton = torch
        updateTorchButton()

        val cancel = Button(this).apply {
            text = "Cancel"
            setOnClickListener { finishWith(null, null) }
        }
        val scan = Button(this).apply {
            text = "Scan"
            setOnClickListener { onScanTapped() }
        }
        val buttons = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            addView(cancel, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { rightMargin = 24 })
            addView(scan, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        }
        val bottom = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            addView(torch, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = 10
            })
            addView(zoomRow, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = 12
            })
            addView(hint, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
            addView(buttons, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                topMargin = 16
                bottomMargin = 48
            })
        }
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            addView(previewView)
            addView(overlayView)
            addView(bottom, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
        }
        setContentView(root)
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) startCamera()
        else askCamera.launch(Manifest.permission.CAMERA)
    }

    private fun focusAt(x: Float, y: Float) {
        val cam = camera ?: return
        val point = previewView.meteringPointFactory.createPoint(x, y)
        val action = FocusMeteringAction.Builder(point, FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE)
            .setAutoCancelDuration(4, TimeUnit.SECONDS)
            .build()
        cam.cameraControl.startFocusAndMetering(action)
        overlayView.showFocusRing(x, y)
    }

    private fun updateTorchButton() {
        val btn = torchButton ?: return
        btn.text = if (torchOn) "Flashlight: ON" else "Flashlight: OFF"
        btn.setBackgroundColor(if (torchOn) Color.parseColor("#E0B84A") else Color.parseColor("#99222222"))
        btn.setTextColor(if (torchOn) Color.parseColor("#161006") else Color.WHITE)
        btn.contentDescription = if (torchOn) "Flashlight on. Tap to turn off" else "Flashlight off. Tap to turn on"
    }

    private fun toggleTorch() {
        val cam = camera ?: return
        if (!cam.cameraInfo.hasFlashUnit()) return
        val turningOn = !torchOn
        val future = cam.cameraControl.enableTorch(turningOn)
        future.addListener({
            try {
                future.get()
                torchOn = turningOn
                updateTorchButton()
                if (turningOn) {
                    // Give the light a moment to come on, then focus and meter on the middle of the scan box.
                    previewView.removeCallbacks(torchFocusRunnable)
                    previewView.postDelayed(torchFocusRunnable, TORCH_FOCUS_DELAY_MS)
                }
            } catch (_: Exception) {
                hint.text = "The flashlight could not be switched."
            }
        }, ContextCompat.getMainExecutor(this))
    }

    /** Autofocus + exposure metering on the center of the scan box (same AF+AE action as tap-to-focus). */
    private fun focusScanBoxCenter() {
        val box = overlayView.scanBoxRect
        val x = if (!box.isEmpty) box.centerX() else previewView.width / 2f
        val y = if (!box.isEmpty) box.centerY() else previewView.height / 2f
        focusAt(x, y)
    }

    private val torchFocusRunnable = Runnable { if (torchOn && !done) focusScanBoxCenter() }

    private fun torchOff() {
        previewView.removeCallbacks(torchFocusRunnable)
        if (torchOn) {
            try { camera?.cameraControl?.enableTorch(false) } catch (_: Exception) {}
            torchOn = false
            updateTorchButton()
        }
    }

    private fun setZoom(ratio: Float) {
        val clamped = ratio.coerceIn(minZoom, maxZoom)
        camera?.cameraControl?.setZoomRatio(clamped)
    }

    private fun updateZoomButtons(ratio: Float) {
        val closest = zoomButtons.minByOrNull { abs(it.first - ratio) }?.first
        for ((level, btn) in zoomButtons) {
            val active = level == closest && abs(level - ratio) < 0.45f
            btn.setBackgroundColor(if (active) Color.parseColor("#3B82F6") else Color.parseColor("#99222222"))
            btn.setTextColor(Color.WHITE)
        }
    }

    @OptIn(ExperimentalCamera2Interop::class)
    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            try {
                val provider = future.get()
                val previewBuilder = Preview.Builder()
                try {
                    Camera2Interop.Extender(previewBuilder)
                        .setCaptureRequestOption(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
                } catch (_: Exception) {}
                val preview = previewBuilder.build().also { it.surfaceProvider = previewView.surfaceProvider }

                val analysisBuilder = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .setResolutionSelector(ResolutionSelector.Builder()
                        .setResolutionStrategy(ResolutionStrategy(Size(1280, 720), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)).build())
                try {
                    Camera2Interop.Extender(analysisBuilder)
                        .setCaptureRequestOption(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
                } catch (_: Exception) {}
                val analysis = analysisBuilder.build()
                analysis.setAnalyzer(executor) { proxy -> analyze(proxy) }

                val bound = try {
                    provider.unbindAll()
                    provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
                } catch (_: Exception) {
                    val plain = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
                    plain.setAnalyzer(executor) { proxy -> analyze(proxy) }
                    try {
                        provider.unbindAll()
                        provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, plain)
                    } catch (_: Exception) {
                        finishWith(null, "Camera could not start.")
                        return@addListener
                    }
                }
                camera = bound
                val hasFlash = try { bound.cameraInfo.hasFlashUnit() } catch (_: Exception) { false }
                torchButton?.visibility = if (hasFlash) android.view.View.VISIBLE else android.view.View.GONE
                bound.cameraInfo.torchState.observe(this) { state ->
                    val on = state == androidx.camera.core.TorchState.ON
                    if (on != torchOn) {
                        torchOn = on
                        updateTorchButton()
                    }
                }
                bound.cameraInfo.zoomState.observe(this) { state ->
                    if (state != null) {
                        minZoom = state.minZoomRatio
                        maxZoom = state.maxZoomRatio
                        currentZoom = state.zoomRatio
                        updateZoomButtons(currentZoom)
                    }
                }
            } catch (_: Exception) {
                finishWith(null, "Camera could not start.")
            }
        }, ContextCompat.getMainExecutor(this))
    }

    /** Maps the on-screen scan box into the upright (post-rotation) ML Kit image coordinates under FILL_CENTER. */
    private fun scanBoxInImage(proxy: ImageProxy): RectF? {
        val vw = previewView.width.toFloat()
        val vh = previewView.height.toFloat()
        val box = overlayView.scanBoxRect
        if (vw <= 0f || vh <= 0f || box.isEmpty) return null

        val rot = proxy.imageInfo.rotationDegrees
        val imgW = (if (rot == 90 || rot == 270) proxy.height else proxy.width).toFloat()
        val imgH = (if (rot == 90 || rot == 270) proxy.width else proxy.height).toFloat()
        if (imgW <= 0f || imgH <= 0f) return null

        val scale = max(vw / imgW, vh / imgH)
        val offsetX = (vw - imgW * scale) / 2f
        val offsetY = (vh - imgH * scale) / 2f

        val padX = box.width() * 0.03f
        val padY = box.height() * 0.06f
        val left = ((box.left - padX - offsetX) / scale).coerceIn(0f, imgW)
        val top = ((box.top - padY - offsetY) / scale).coerceIn(0f, imgH)
        val right = ((box.right + padX - offsetX) / scale).coerceIn(0f, imgW)
        val bottom = ((box.bottom + padY - offsetY) / scale).coerceIn(0f, imgH)
        return RectF(left, top, right, bottom)
    }

    private fun filterLinesToBox(text: Text, box: RectF?): List<String> {
        val allLines = text.textBlocks.flatMap { it.lines }
        val kept = if (box == null) {
            allLines
        } else {
            allLines.filter { line ->
                val bb = line.boundingBox ?: return@filter false
                val cx = bb.exactCenterX()
                val cy = bb.exactCenterY()
                cx in box.left..box.right && cy in box.top..box.bottom
            }
        }
        return kept
            .sortedWith(compareBy<Text.Line>({ it.boundingBox?.top ?: 0 }, { it.boundingBox?.left ?: 0 }))
            .map { it.text }
    }

    private fun analyze(proxy: ImageProxy) {
        val media = proxy.image
        if (media == null || done) {
            proxy.close()
            return
        }
        val cropBox = scanBoxInImage(proxy)
        val image = InputImage.fromMediaImage(media, proxy.imageInfo.rotationDegrees)
        recognizer.process(image)
            .addOnSuccessListener { text ->
                val lines = filterLinesToBox(text, cropBox)
                val codeLine = lines.firstOrNull { CODE_LIKE.containsMatchIn(it.uppercase()) }
                onFrameLines(codeLine, lines)
            }
            .addOnFailureListener {
                if (!done) runOnUiThread { hint.text = "Text reader error. Tap to focus, or tap Cancel and try again." }
            }
            .addOnCompleteListener { proxy.close() }
    }

    private fun onFrameLines(codeLine: String?, boxLines: List<String>) {
        if (done) return
        val firstReadable = boxLines.firstOrNull { it.trim().length >= 3 }
        val hintText = ScanCode.hintText(codeLine, firstReadable, PROMPT)
        val readState = when {
            codeLine != null -> ScanOverlayView.State.CODE
            firstReadable != null -> ScanOverlayView.State.TEXT
            else -> ScanOverlayView.State.IDLE
        }
        runOnUiThread {
            if (done) return@runOnUiThread
            tap.onFrame(codeLine, boxLines, SystemClock.elapsedRealtime())
            overlayView.setReadState(readState)
            if (codeLine != null || firstReadable != null || SystemClock.elapsedRealtime() >= noCodeNoteUntil) {
                hint.text = hintText
            }
        }
    }

    private fun onScanTapped() {
        if (done) return
        val result = tap.onTap(SystemClock.elapsedRealtime())
        if (result == null) {
            hint.text = "Nothing readable in the box yet. Tap the preview to focus, line up the set code or card name, and tap Scan."
            noCodeNoteUntil = SystemClock.elapsedRealtime() + 2500
            return
        }
        finishWith(result, null)
    }

    private fun finishWith(text: String?, error: String?) {
        if (done) return
        done = true
        val data = Intent()
        if (text != null) data.putExtra(EXTRA_TEXT, text)
        if (error != null) data.putExtra(EXTRA_ERROR, error)
        runOnUiThread {
            setResult(if (text != null) RESULT_OK else RESULT_CANCELED, data)
            finish()
        }
    }

    override fun onPause() {
        torchOff()
        super.onPause()
    }

    override fun onDestroy() {
        torchOff()
        recognizer.close()
        executor.shutdown()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_TEXT = "text"
        const val EXTRA_ERROR = "error"
        const val EXTRA_IGNORE_CODE = "ignoreCode"
        const val EXTRA_IGNORE_MS = "ignoreMs"
        const val TORCH_FOCUS_DELAY_MS = 450L
        const val PROMPT = "Line up the set code or card name in the box · tap preview to focus · tap Scan"
        val CODE_LIKE: Regex get() = ScanCode.CODE_LIKE
        fun normalize(s: String): String = ScanCode.normalize(s)
        fun codeOf(line: String): String? = ScanCode.codeOf(line)
    }
}
