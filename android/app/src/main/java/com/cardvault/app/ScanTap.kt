package com.cardvault.app

/**
 * Tap-to-scan state: frames only remember the latest set-code line and latest scan-box text lines;
 * nothing is returned until Scan is tapped, and only if seen within [freshMs].
 * Set codes always take priority over plain card-name lines.
 */
class ScanTap(private val freshMs: Long = FRESH_MS) {
    private var codeLine: String? = null
    private var codeAt = 0L
    private var boxText: String? = null
    private var textAt = 0L

    /** Called per frame with the frame's code-like line (if any) and all scan-box lines (top-to-bottom). */
    fun onFrame(frameCodeLine: String?, frameBoxLines: List<String>, now: Long): String? {
        val cleaned = frameBoxLines.map { it.trim() }.filter { it.isNotEmpty() }
        if (cleaned.isNotEmpty()) {
            boxText = cleaned.joinToString("\n")
            textAt = now
        } else {
            boxText = null
        }
        val code = frameCodeLine?.let { ScanCode.codeOf(it) }
        if (code == null) {
            codeLine = null
            return null
        }
        codeLine = frameCodeLine
        codeAt = now
        return code
    }

    /** The fresh code line (preferred) or fresh scan-box text lines when Scan is tapped, else null. */
    fun onTap(now: Long): String? {
        val c = codeLine
        if (c != null && now - codeAt <= freshMs) return c
        val t = boxText
        if (t != null && now - textAt <= freshMs) return t
        return null
    }

    companion object {
        const val FRESH_MS = 1500L
    }
}
