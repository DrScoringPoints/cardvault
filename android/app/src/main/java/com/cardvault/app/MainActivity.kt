package com.cardvault.app

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.DownloadListener
import android.webkit.JsResult
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

/**
 * Hosts the bundled CardVault web app (assets/www) in a WebView.
 *
 * The app is served from https://appassets.androidplatform.net/ through WebViewAssetLoader so the page
 * gets a real, stable https origin (IndexedDB/localStorage persist, fetch to YGOPRODeck and api.github.com
 * works normally, no file:// quirks). Everything else (external links) opens in the system browser.
 */
class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    // Last inset CSS written into the page; re-applied on every page load (1.1.2).
    private var insetJs: String = ""

    private val filePicker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val cb = fileCallback
        fileCallback = null
        cb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data))
    }

    // Camera screen for the set-code scanner; its answer goes to the page's window.__cardvaultOnScan as a JSON string.
    private val scanner = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val data = result.data
        val json = JSONObject()
        val text = data?.getStringExtra(ScannerActivity.EXTRA_TEXT)
        if (result.resultCode != RESULT_OK || text == null) json.put("cancelled", true) else json.put(ScannerActivity.EXTRA_TEXT, text)
        data?.getStringExtra(ScannerActivity.EXTRA_ERROR)?.let { json.put(ScannerActivity.EXTRA_ERROR, it) }
        val payload = json.toString()
        data?.getStringExtra(ScannerActivity.EXTRA_ERROR)?.let { Toast.makeText(this, it, Toast.LENGTH_LONG).show() }
        webView.evaluateJavascript("window.__cardvaultOnScan && window.__cardvaultOnScan(" + JSONObject.quote(payload) + ")", null)
    }

    fun openScanner(ignoreCode: String, ignoreMs: Long) {
        if (isFinishing) return
        scanner.launch(Intent(this, ScannerActivity::class.java)
            .putExtra(ScannerActivity.EXTRA_IGNORE_CODE, ignoreCode)
            .putExtra(ScannerActivity.EXTRA_IGNORE_MS, ignoreMs))
    }

    // Back walks the hash router's history (#/ -> #/search -> #/card/...) before it leaves the app.
    private val backCallback = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
            if (webView.canGoBack()) webView.goBack() else finish()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }

        // Serve assets/www/* at https://appassets.androidplatform.net/*
        assetLoader = WebViewAssetLoader.Builder()
            .setDomain(APP_HOST)
            .addPathHandler("/", WebViewAssetLoader.PathHandler { path ->
                val clean = path.substringBefore('?').substringBefore('#').ifEmpty { "index.html" }
                WebViewAssetLoader.AssetsPathHandler(this).handle("www/$clean")
            })
            .build()

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setBackgroundColor(Color.parseColor("#0B0D12"))
            overScrollMode = View.OVER_SCROLL_NEVER
        }
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#0B0D12"))
            addView(webView)
        }
        setContentView(root)

        WindowCompat.getInsetsController(window, root).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val sys = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            // 1.1.2: keep the WebView itself below the status bar / display cutout so the header can never
            // slide under the clock, even if the page's CSS inset variables are lost or reset.
            // Bottom stays edge-to-edge; only lift it when the keyboard (IME) is visible.
            v.setPadding(0, sys.top, 0, if (ime.bottom > sys.bottom) ime.bottom else 0)
            val d = resources.displayMetrics.density.coerceAtLeast(1f)
            val topDp = 0 // top inset is now applied natively as root padding (1.1.2)
            val bottomDp = (sys.bottom / d).toInt()
            val leftDp = (sys.left / d).toInt()
            val rightDp = (sys.right / d).toInt()
            webView.post {
                insetJs = "document.documentElement.style.setProperty('--cv-inset-top','" + topDp + "px');" +
                    "document.documentElement.style.setProperty('--cv-inset-bottom','" + bottomDp + "px');" +
                    "document.documentElement.style.setProperty('--cv-inset-left','" + leftDp + "px');" +
                    "document.documentElement.style.setProperty('--cv-inset-right','" + rightDp + "px');"
                webView.evaluateJavascript(insetJs, null)
            }
            WindowInsetsCompat.CONSUMED
        }

        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true            // localStorage + IndexedDB (the collection lives here)
            @Suppress("DEPRECATION") databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            mediaPlaybackRequiresUserGesture = false
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
            cacheMode = WebSettings.LOAD_DEFAULT
            textZoom = 100
        }

        webView.addJavascriptInterface(DownloadBridge(this), BRIDGE_NAME)
        webView.addJavascriptInterface(ShopBridge(this, webView), ShopBridge.NAME)
        webView.addJavascriptInterface(ScannerBridge(this), ScannerBridge.NAME)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                assetLoader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                if (uri.scheme == "https" && uri.host == APP_HOST) return false
                openExternal(uri)
                return true
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                if (url != null && url.startsWith("https://$APP_HOST/")) view.evaluateJavascript(DownloadBridge.PATCH_JS, null)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (url != null && url.startsWith("https://$APP_HOST/")) {
                    view.evaluateJavascript(DownloadBridge.PATCH_JS, null)
                    if (insetJs.isNotEmpty()) view.evaluateJavascript(insetJs, null)
                }
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // The WebView process died (memory pressure): restart the activity instead of crashing.
                recreate()
                return true
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams,
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                // "*/*": the site's accept=".xlsx,.csv" / ".json" would grey out files whose MIME the
                // provider reports oddly (Drive, Downloads). The page validates the file itself.
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                }
                return try {
                    filePicker.launch(intent)
                    true
                } catch (e: ActivityNotFoundException) {
                    fileCallback = null
                    callback.onReceiveValue(null)
                    false
                }
            }

            // The site uses window.confirm() for "replace my collection" / "clear all data" / delete.
            override fun onJsConfirm(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
                if (isFinishing) { result.cancel(); return true }
                AlertDialog.Builder(this@MainActivity)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok) { _, _ -> result.confirm() }
                    .setNegativeButton(android.R.string.cancel) { _, _ -> result.cancel() }
                    .setOnCancelListener { result.cancel() }
                    .show()
                return true
            }

            override fun onJsAlert(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
                if (isFinishing) { result.confirm(); return true }
                AlertDialog.Builder(this@MainActivity)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok) { _, _ -> result.confirm() }
                    .setOnCancelListener { result.confirm() }
                    .show()
                return true
            }

            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                if (BuildConfig.DEBUG) android.util.Log.d("CardVaultWeb", "${m.messageLevel()} ${m.message()} (${m.sourceId()}:${m.lineNumber()})")
                return super.onConsoleMessage(m)
            }
        }

        // Fallback for any real (non-blob) download, or a blob the page script could not capture.
        webView.setDownloadListener(DownloadListener { url, _, contentDisposition, mimeType, _ ->
            DownloadBridge.handleDownloadUrl(webView, url, contentDisposition, mimeType)
        })

        onBackPressedDispatcher.addCallback(this, backCallback)

        if (savedInstanceState != null) webView.restoreState(savedInstanceState)
        if (webView.url == null) webView.loadUrl(START_URL)
    }

    private fun openExternal(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, "No app can open that link", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onPause() {
        webView.onPause()
        // Make sure IndexedDB/localStorage writes reach disk even if the process is killed in the background.
        android.webkit.CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        fileCallback?.onReceiveValue(null)
        fileCallback = null
        (webView.parent as? ViewGroup)?.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        const val APP_HOST = "appassets.androidplatform.net"
        const val START_URL = "https://$APP_HOST/index.html"
        const val BRIDGE_NAME = "CardVaultAndroid"
    }
}
