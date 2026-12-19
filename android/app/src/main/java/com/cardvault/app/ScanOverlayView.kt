package com.cardvault.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.SystemClock
import android.view.View

/**
 * Reticle scan box + tap-to-focus ring drawn over the camera preview.
 * OCR is filtered to [scanBoxRect] so holding a card farther away ignores unrelated card text outside the box.
 */
class ScanOverlayView(context: Context) : View(context) {
    enum class State { IDLE, TEXT, CODE }

    private val scrimPaint = Paint().apply {
        color = Color.parseColor("#88000000")
        style = Paint.Style.FILL
    }
    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        style = Paint.Style.STROKE
        strokeWidth = 4f
    }
    private val cornerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        style = Paint.Style.STROKE
        strokeWidth = 8f
        strokeCap = Paint.Cap.ROUND
    }
    private val focusPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#FFE082")
        style = Paint.Style.STROKE
        strokeWidth = 5f
    }

    private var state: State = State.IDLE
    private var focusX = -1f
    private var focusY = -1f
    private var focusShownAt = 0L

    val scanBoxRect: RectF = RectF()

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        val boxW = w * 0.86f
        val boxH = (h * 0.18f).coerceIn(140f, 340f)
        val left = (w - boxW) / 2f
        val top = (h * 0.40f) - (boxH / 2f)
        scanBoxRect.set(left, top, left + boxW, top + boxH)
    }

    fun setReadState(newState: State) {
        if (state == newState) return
        state = newState
        invalidate()
    }

    fun showFocusRing(x: Float, y: Float) {
        focusX = x
        focusY = y
        focusShownAt = SystemClock.elapsedRealtime()
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        val r = scanBoxRect
        if (r.isEmpty) return

        // Darken outside the scan box.
        canvas.drawRect(0f, 0f, w, r.top, scrimPaint)
        canvas.drawRect(0f, r.bottom, w, h, scrimPaint)
        canvas.drawRect(0f, r.top, r.left, r.bottom, scrimPaint)
        canvas.drawRect(r.right, r.top, w, r.bottom, scrimPaint)

        val accent = when (state) {
            State.CODE -> Color.parseColor("#4ADE80")
            State.TEXT -> Color.parseColor("#60A5FA")
            State.IDLE -> Color.WHITE
        }
        borderPaint.color = Color.argb(140, Color.red(accent), Color.green(accent), Color.blue(accent))
        cornerPaint.color = accent

        canvas.drawRoundRect(r, 16f, 16f, borderPaint)

        val c = 36f
        // Top-left
        canvas.drawLine(r.left, r.top + c, r.left, r.top, cornerPaint)
        canvas.drawLine(r.left, r.top, r.left + c, r.top, cornerPaint)
        // Top-right
        canvas.drawLine(r.right - c, r.top, r.right, r.top, cornerPaint)
        canvas.drawLine(r.right, r.top, r.right, r.top + c, cornerPaint)
        // Bottom-left
        canvas.drawLine(r.left, r.bottom - c, r.left, r.bottom, cornerPaint)
        canvas.drawLine(r.left, r.bottom, r.left + c, r.bottom, cornerPaint)
        // Bottom-right
        canvas.drawLine(r.right - c, r.bottom, r.right, r.bottom, cornerPaint)
        canvas.drawLine(r.right, r.bottom, r.right, r.bottom - c, cornerPaint)

        // Tap-to-focus ring with smooth fade-out.
        val elapsed = SystemClock.elapsedRealtime() - focusShownAt
        if (focusShownAt > 0L && elapsed < FOCUS_ANIM_MS) {
            val t = elapsed.toFloat() / FOCUS_ANIM_MS
            val radius = 58f - 14f * t.coerceAtMost(0.35f) / 0.35f
            val alpha = ((1f - t) * 255f).toInt().coerceIn(0, 255)
            focusPaint.alpha = alpha
            canvas.drawCircle(focusX, focusY, radius, focusPaint)
            postInvalidateOnAnimation()
        }
    }

    companion object {
        private const val FOCUS_ANIM_MS = 1200L
    }
}
