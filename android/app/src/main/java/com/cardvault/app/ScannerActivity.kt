package com.cardvault.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Bundle
import android.os.SystemClock
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Full-screen camera that reads a card's printed set code (e.g. MZMU-EN020) with on-device ML Kit text recognition.
 *
 * It only finds a code-like line and waits until the same line is read on two frames in a row, then returns that
 * line's raw text. The web app decides everything else (exact vs corrected read, duplicates, auto-add), so the rules
 * live in one tested place (src/lib/scan.ts).
 *
 * Duplicate guard (Beat 1.0.5.8 #1, native half): when the web app reopens the camera after an add, it passes the
 * code it just handled; that code is ignored for ignoreMs so the same card still in front of the lens is not re-sent.
 */
class ScannerActivity : AppCompatActivity() {
    private lateinit var previewView: PreviewView
    private lateinit var hint: TextView
    private lateinit var executor: ExecutorService
    private val recognizer by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }
    private var lastCandidate: String? = null
    private var done = false
    private var ignoreCode = ""
    private var ignoreUntil = 0L

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) startCamera() else finishWith(null, "Camera permission is off. Turn it on in Settings > Apps > CardVault.")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ignoreCode = normalize(intent.getStringExtra(EXTRA_IGNORE_CODE) ?: "")
        ignoreUntil = SystemClock.elapsedRealtime() + intent.getLongExtra(EXTRA_IGNORE_MS, 0L).coerceIn(0L, 30_000L)
        executor = Executors.newSingleThreadExecutor()

        previewView = PreviewView(this).apply {
            layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            scaleType = PreviewView.ScaleType.FILL_CENTER
        }
        hint = TextView(this).apply {
            text = "Point at the set code under the card art (like MZMU-EN020)"
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#99000000"))
            setPadding(32, 24, 32, 24)
            textSize = 16f
            gravity = Gravity.CENTER
        }
        val cancel = Button(this).apply {
            text = "Cancel"
            setOnClickListener { finishWith(null, null) }
        }
        val bottom = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            addView(hint, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            addView(cancel, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = 16; bottomMargin = 48 })
        }
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            addView(previewView)
            addView(bottom, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
        }
        setContentView(root)

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) startCamera()
        else askCamera.launch(Manifest.permission.CAMERA)
    }

    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            val provider = try { future.get() } catch (e: Exception) { finishWith(null, "Camera could not start."); return@addListener }
            val preview = Preview.Builder().build().also { it.surfaceProvider = previewView.surfaceProvider }
            val analysis = ImageAnalysis.Builder()
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .build()
            analysis.setAnalyzer(executor) { proxy -> analyze(proxy) }
            try {
                provider.unbindAll()
                provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
            } catch (e: Exception) {
                finishWith(null, "Camera could not start.")
            }
        }, ContextCompat.getMainExecutor(this))
    }

    @androidx.annotation.OptIn(androidx.camera.core.ExperimentalGetImage::class)
    private fun analyze(proxy: ImageProxy) {
        val media = proxy.image
        if (media == null || done) { proxy.close(); return }
        val image = InputImage.fromMediaImage(media, proxy.imageInfo.rotationDegrees)
        recognizer.process(image)
            .addOnSuccessListener { result ->
                val line = result.textBlocks.flatMap { it.lines }.map { it.text }.firstOrNull { CODE_LIKE.containsMatchIn(it.uppercase()) }
                onLine(line)
            }
            .addOnCompleteListener { proxy.close() }
    }

    private fun onLine(line: String?) {
        if (done) return
        if (line == null) { lastCandidate = null; return }
        val norm = normalize(line)
        if (ignoreCode.isNotEmpty() && norm.contains(ignoreCode) && SystemClock.elapsedRealtime() < ignoreUntil) {
            runOnUiThread { hint.text = "Already got that one. Show the next card." }
            return
        }
        // Two frames in a row with the same reading: a steady read, not a blur.
        if (lastCandidate == line) finishWith(line, null) else lastCandidate = line
    }

    private fun finishWith(text: String?, error: String?) {
        if (done) return
        done = true
        val data = Intent().apply {
            if (text != null) putExtra(EXTRA_TEXT, text)
            if (error != null) putExtra(EXTRA_ERROR, error)
        }
        runOnUiThread {
            setResult(if (text != null) RESULT_OK else RESULT_CANCELED, data)
            finish()
        }
    }

    override fun onDestroy() {
        recognizer.close()
        executor.shutdown()
        super.onDestroy()
    }

    companion object {
        const val EXTRA_TEXT = "text"
        const val EXTRA_ERROR = "error"
        const val EXTRA_IGNORE_CODE = "ignoreCode"
        const val EXTRA_IGNORE_MS = "ignoreMs"

        /** Code-like: 2-4 letters/digits, a dash or space, an optional region, 3 digit-ish characters. */
        private val CODE_LIKE = Regex("[A-Z0-9]{2,4}\\s*[-–—_. ]\\s*[A-Z0-9|]{0,2}\\s*[0-9ODILSBZG|]{3}(?![A-Z0-9])")

        /** Uppercase, no spaces, one kind of dash, look-alike digits fixed: only for comparing with the ignored code. */
        fun normalize(s: String): String {
            val t = s.uppercase().replace(Regex("[–—_.~ ]"), "-").replace(Regex("\\s+"), "")
            return t.replace('O', '0').replace('I', '1').replace('|', '1').replace('B', '8').replace('S', '5')
        }
    }
}
