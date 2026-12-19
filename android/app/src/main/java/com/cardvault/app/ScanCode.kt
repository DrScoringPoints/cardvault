package com.cardvault.app

/**
 * Set-code text rules for the camera (1.0.5.13 parity).
 * A set code is 2-4 letters/digits, a separator or region, and a three-character number that holds at least one
 * real digit, so a card name like "KASHTIRA BIG BANG" (letters OCR can misread as digits) never counts as a code.
 */
object ScanCode {
    private const val SEP = "[-–—·•_. ]"
    private const val REGIONS = "(?:EN|E|FR|DE|IT|SP|PT|JP|AE|KR)"
    private const val DIGITS = "(?=[0-9ODILSBZG|]{0,2}[0-9])[0-9ODILSBZG|]{3}"

    /** A line that holds something shaped like a set code. */
    val CODE_LIKE = Regex("(?<![A-Z0-9])[A-Z0-9]{2,4}(?:\\s*$SEP\\s*[A-Z0-9|]{0,2}|$REGIONS)\\s*$DIGITS(?![A-Z0-9])")
    private val CODE_PARTS = Regex("(?<![A-Z0-9])([A-Z0-9]{2,4})(?:\\s*$SEP\\s*([A-Z0-9|]{0,2})|($REGIONS))\\s*($DIGITS)(?![A-Z0-9])")

    fun normalize(s: String): String =
        s.uppercase().replace(Regex("[–—·•_.~ ]"), "-").replace(Regex("\\s+"), "")
            .replace('O', '0').replace('I', '1').replace('|', '1').replace('B', '8').replace('S', '5')

    /** The set code in a line, with OCR look-alikes fixed (MZMU-EN02O -> MZMU-EN020), else null. */
    fun codeOf(line: String): String? {
        val m = CODE_PARTS.find(line.uppercase()) ?: return null
        val set = m.groupValues[1]
        var region = m.groupValues[2]
        if (region.isEmpty()) region = m.groupValues[3]
        val num = m.groupValues[4]
        val fixedRegion = region.replace('1', 'I').replace('|', 'I').replace('0', 'O')
        val digits = num.map {
            when (it) {
                'O', 'D' -> '0'
                'I', 'L', '|' -> '1'
                'S' -> '5'
                'B' -> '8'
                'Z' -> '2'
                'G' -> '6'
                else -> it
            }
        }
        return set + "-" + fixedRegion + digits.joinToString("")
    }

    /** What the camera screen shows: the code line, else the readable card-name line, else the prompt. */
    fun hintText(codeLine: String?, previewLine: String?, prompt: String): String {
        if (!codeLine.isNullOrBlank()) return "Code: " + codeLine.trim().take(40)
        if (!previewLine.isNullOrBlank()) return "Reading: " + previewLine.trim().take(40)
        return prompt
    }
}
