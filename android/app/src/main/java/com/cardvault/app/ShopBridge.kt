package com.cardvault.app

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * "Check local shops": does the shop requests natively so the page isn't blocked by CORS.
 * Only plain public GET/POST requests to the shop hosts below (no cookies, no logins, no keys).
 * Results go back to window.__cvShopCb(id, status, base64Body).
 */
class ShopBridge(private val context: Context, private val webView: WebView) {
    private val main = Handler(Looper.getMainLooper())
    private val pool = Executors.newFixedThreadPool(3)

    @JavascriptInterface
    fun request(id: String, method: String, url: String, body: String) {
        pool.execute {
            var status = 0
            var text = ByteArray(0)
            try {
                val u = URL(url)
                if (u.protocol != "https" || u.host !in ALLOWED_HOSTS) throw IllegalArgumentException("host not allowed")
                val c = u.openConnection() as HttpURLConnection
                c.connectTimeout = 20000
                c.readTimeout = 25000
                c.instanceFollowRedirects = true
                c.requestMethod = if (method == "POST") "POST" else "GET"
                c.setRequestProperty("User-Agent", USER_AGENT)
                c.setRequestProperty("Accept-Language", "en-US,en;q=0.9")
                if (c.requestMethod == "POST") {
                    c.doOutput = true
                    c.setRequestProperty("Content-Type", "application/json")
                    c.setRequestProperty("Accept", "application/json")
                    c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                } else if (u.path.contains("/api/") || u.path.endsWith(".json")) {
                    c.setRequestProperty("Accept", "application/json")
                } else {
                    c.setRequestProperty("Accept", "text/html,application/json;q=0.9,*/*;q=0.8")
                }
                status = c.responseCode
                val stream = if (status in 200..399) c.inputStream else c.errorStream
                text = stream?.use { s -> s.readBytes().let { if (it.size > MAX_BYTES) it.copyOf(MAX_BYTES) else it } } ?: ByteArray(0)
                c.disconnect()
            } catch (e: Exception) {
                status = 0
            }
            val b64 = Base64.encodeToString(text, Base64.NO_WRAP)
            main.post {
                webView.evaluateJavascript("window.__cvShopCb && window.__cvShopCb(${quote(id)}, $status, '$b64')", null)
            }
        }
    }

    /** Opens the Android share sheet with plain text (want lists, trade lists). */
    @JavascriptInterface
    fun shareText(title: String, text: String) {
        main.post {
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, title)
                putExtra(Intent.EXTRA_TEXT, text)
            }
            context.startActivity(Intent.createChooser(send, title).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    private fun quote(s: String) = "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"

    companion object {
        const val NAME = "CardVaultShops"
        private const val MAX_BYTES = 3_000_000
        private const val USER_AGENT = "CardVault/1.0.3"
        val ALLOWED_HOSTS = setOf(
            "btdgamingtcg.tcgplayerpro.com",
            "playordraw.tcgplayerpro.com",
            "playordrawsurprise.tcgplayerpro.com",
            "www.amazingmtg.com",
            "www.sunvalleygaming.com",
            "jandjgamingfactory.com",
        )
    }
}
