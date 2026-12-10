package com.cardvault.app

import android.webkit.JavascriptInterface

/** JS → native: `CardVaultScan.start()` opens the camera screen. The answer comes back through window.__cvScanCb (see MainActivity). */
class ScanBridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun start() {
        activity.runOnUiThread { activity.launchScanner() }
    }

    companion object { const val NAME = "CardVaultScan" }
}
