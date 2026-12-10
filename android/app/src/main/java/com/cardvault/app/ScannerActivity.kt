package com.cardvault.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.Bundle
import android.util.Size
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.util.concurrent.Executors

/**
 * Camera screen that reads a printed set code (MAMS-EN007) on the device, offline (ML Kit text recognition, bundled model).
 * It only reads text. It returns the lines that look like a set code once the same one is seen in two frames;
 * the web app checks them against the card data and opens the card. Nothing is saved and nothing leaves the phone.
 * The camera permission is asked here, the first time the scan button is tapped.
 */
class ScannerActivity : AppCompatActivity() {
    private val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    private val analysisExecutor = Executors.newSingleThreadExecutor()
    private val seen = HashMap<String, Int>()
    @Volatile private var done = false
    @Volatile private var ignore: String? = null
    private var blankFrames = 0

    private val permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startCamera() else finishWith("denied")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val preview = PreviewView(this).apply { scaleType = PreviewView.ScaleType.FILL_CENTER }
        val hint = TextView(this).apply {
            text = "Line up the set code (like MAMS-EN007) in the box"
            setTextColor(Color.WHITE); textSize = 16f; gravity = Gravity.CENTER
            setPadding(32, 0, 32, 0)
        }
        val cancel = Button(this).apply { text = "Cancel"; setOnClickListener { finishWith("cancel") } }
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            addView(preview)
            addView(GuideOverlay(this@ScannerActivity))
            addView(hint, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP).apply { topMargin = 160 })
            addView(cancel, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply { bottomMargin = 120 })
        }
        setContentView(root)
        previewView = preview

        ignore = intent.getStringExtra(EXTRA_IGNORE)

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) startCamera()
        else permission.launch(Manifest.permission.CAMERA)
    }

    private lateinit var previewView: PreviewView

    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            try {
                val provider = future.get()
                val previewUse = Preview.Builder().build().also { it.surfaceProvider = previewView.surfaceProvider }
                val analysis = ImageAnalysis.Builder()
                    .setResolutionSelector(ResolutionSelector.Builder()
                        .setResolutionStrategy(ResolutionStrategy(Size(1920, 1080), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)).build())
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                analysis.setAnalyzer(analysisExecutor) { proxy ->
                    val media = proxy.image
                    if (media == null || done) { proxy.close(); return@setAnalyzer }
                    try {
                        val text = Tasks.await(recognizer.process(InputImage.fromMediaImage(media, proxy.imageInfo.rotationDegrees)))
                        onLines(text.textBlocks.flatMap { b -> b.lines.map { it.text } })
                    } catch (_: Exception) {
                        // a bad frame: try the next one
                    } finally {
                        proxy.close()
                    }
                }
                provider.unbindAll()
                provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, previewUse, analysis)
            } catch (e: Exception) {
                finishWith("error")
            }
        }, ContextCompat.getMainExecutor(this))
    }

    /** Keep lines that look like a set code; two frames with the same one means it is steady, so return it. */
    private fun onLines(lines: List<String>) {
        if (done) return
        var hits = lines.filter { gate(it) != null }
        ignore?.let { ig ->
            if (hits.none { gate(it) == ig }) {
                if (++blankFrames >= 2) ignore = null
            } else {
                blankFrames = 0
                hits = hits.filter { gate(it) != ig }
            }
        }
        if (hits.isEmpty()) return
        for (line in hits) {
            val key = gate(line)!!
            val n = (seen[key] ?: 0) + 1
            seen[key] = n
            if (n >= 2) {
                done = true
                runOnUiThread { finishWith("codes", ArrayList(listOf(line) + hits.filter { it != line }.take(2))) }
                return
            }
        }
    }

    private fun finishWith(status: String, codes: ArrayList<String>? = null) {
        setResult(if (status == "codes") RESULT_OK else RESULT_CANCELED, Intent().putExtra(EXTRA_STATUS, status).putStringArrayListExtra(EXTRA_CODES, codes))
        finish()
    }

    override fun onDestroy() {
        done = true
        analysisExecutor.shutdown()
        recognizer.close()
        super.onDestroy()
    }

    /** The dimmed screen with a clear rounded box to line the set code up in. Visual only. */
    private class GuideOverlay(context: android.content.Context) : View(context) {
        private val dim = Paint().apply { color = Color.argb(150, 0, 0, 0) }
        private val clear = Paint().apply { xfermode = android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.CLEAR) }
        private val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; style = Paint.Style.STROKE; strokeWidth = 4f }
        init { setLayerType(LAYER_TYPE_HARDWARE, null) }
        override fun onDraw(c: Canvas) {
            val w = width.toFloat(); val h = height.toFloat()
            val box = RectF(w * 0.06f, h * 0.40f, w * 0.94f, h * 0.40f + w * 0.30f)
            c.drawRect(0f, 0f, w, h, dim)
            c.drawRoundRect(box, 24f, 24f, clear)
            c.drawRoundRect(box, 24f, 24f, edge)
        }
    }

    companion object {
        const val EXTRA_STATUS = "status"
        const val EXTRA_IGNORE = "ignore"
        const val EXTRA_CODES = "codes"
        private const val DIG = "[0-9OQDILSBZ|]"
        private val DASHES = Regex("[\\u2010-\\u2015\\u2212_.~]")
        private val SHAPES = listOf(
            Regex("(?<![A-Z0-9])[A-Z0-9]{2,5}-[A-Z0-9]{2} ?$DIG{3}(?![A-Z0-9])"),   // MAMS-EN007, RA03-EN 037
            Regex("(?<![A-Z0-9])[A-Z0-9]{2,5} [A-Z]{2}$DIG{3}(?![A-Z0-9])"),        // MAMS EN007
            Regex("(?<![A-Z0-9-])[A-Z0-9]{2,5}-$DIG{3}(?![A-Z0-9])"),               // LOB-001
            Regex("^[A-Z0-9]{2,5}[A-Z]{2}$DIG{3}$"),                                  // MAMSEN007
        )

        /** The steady-frame key for a line that looks like a set code, else null. The web app does the real parsing and checking. */
        fun gate(line: String): String? {
            val t = line.uppercase().replace(DASHES, "-").replace(Regex("\\s*-\\s*"), "-").trim()
            for (r in SHAPES) r.find(t)?.let { return it.value.replace(" ", "") }
            return null
        }
    }
}
