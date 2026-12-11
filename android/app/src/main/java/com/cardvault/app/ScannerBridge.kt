package com.cardvault.app

import android.webkit.JavascriptInterface

/** window.CardVaultScanner: the web app's Scan button opens the native camera through this. */
class ScannerBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun open(ignoreCode: String?, ignoreMs: Double) {
        activity.runOnUiThread { activity.openScanner(ignoreCode ?: "", ignoreMs.toLong()) }
    }

    companion object {
        const val NAME = "CardVaultScanner"
    }
}
