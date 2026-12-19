package com.cardvault.app

import android.webkit.JavascriptInterface

/** JS -> native: CardVaultScanner.open(ignoreCode, ignoreMs) opens the camera screen. The answer comes back through window.__cardvaultOnScan (see MainActivity). */
class ScannerBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun open(ignoreCode: String?, ignoreMs: Double) {
        activity.runOnUiThread { activity.openScanner(ignoreCode ?: "", ignoreMs.toLong()) }
    }

    companion object {
        const val NAME = "CardVaultScanner"
    }
}
