package com.cardvault.app

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.WebView
import android.widget.Toast
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Saves files the web app "downloads" (backup JSON, "cards I need" CSV) into the public Downloads folder.
 *
 * The site creates a Blob, makes an <a download href=blob:...> and clicks it. WebView does not save blob URLs,
 * so [PATCH_JS] intercepts that click and hands the bytes (base64) to [saveFile]. The web app itself is untouched.
 */
class DownloadBridge(private val context: Context) {
    private val main = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun saveFile(name: String, mimeType: String, base64: String) {
        try {
            val bytes = Base64.decode(base64, Base64.DEFAULT)
            val saved = save(sanitize(name), mimeType.ifBlank { "application/octet-stream" }, bytes)
            toast("Saved to Downloads: $saved")
        } catch (e: Exception) {
            toast("Couldn't save the file. If one with that name is already in Downloads, delete it and try again.")
        }
    }

    private fun toast(msg: String) = main.post { Toast.makeText(context, msg, Toast.LENGTH_LONG).show() }

    private fun sanitize(name: String): String {
        val n = name.substringAfterLast('/').substringAfterLast('\\').replace(Regex("[^A-Za-z0-9._ -]"), "_").trim().trimStart('.')
        return n.ifEmpty { "cardvault-download" }
    }

    /**
     * Returns the file name actually used.
     * MediaStore will itself add " (1)" when this app already owns a same-named file.
     * When a leftover file with that name exists (often with a null owner), insert/publish
     * throws a SQLite UNIQUE error; retry with -1, -2, then a timestamp, and never toast the raw SQL.
     */
    private fun save(name: String, mime: String, bytes: ByteArray): String {
        var last: Exception? = null
        for (candidate in uniqueSaveNames(name)) {
            try {
                return saveOnce(candidate, mime, bytes)
            } catch (e: Exception) {
                last = e
            }
        }
        throw IOException("Couldn't save the file. If one with that name is already in Downloads, delete it and try again.", last)
    }

    private fun uniqueSaveNames(name: String): List<String> {
        val dot = name.lastIndexOf('.')
        val base = if (dot > 0) name.substring(0, dot) else name
        val ext = if (dot > 0) name.substring(dot) else ""
        val ts = SimpleDateFormat("HHmmss", Locale.US).format(Date())
        return listOf(name) + (1..9).map { "$base-$it$ext" } + listOf("$base-$ts$ext")
    }

    private fun saveOnce(name: String, mime: String, bytes: ByteArray): String {
        if (Build.VERSION.SDK_INT >= 29) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE, mime)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: error("MediaStore insert failed")
            try {
                resolver.openOutputStream(uri)?.use { it.write(bytes) } ?: error("could not open output")
                resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
            } catch (e: Exception) {
                resolver.delete(uri, null, null)
                throw e
            }
            resolver.query(uri, arrayOf(MediaStore.Downloads.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) return it.getString(0)
            }
            return name
        }
        // API 26-28: app-specific external Downloads (no storage permission needed).
        val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: error("no storage")
        dir.mkdirs()
        var f = File(dir, name)
        var i = 1
        while (f.exists()) {
            f = File(dir, name.substringBeforeLast('.') + "-$i." + name.substringAfterLast('.', ""))
            i++
        }
        FileOutputStream(f).use { it.write(bytes) }
        return "Android/data/${context.packageName}/files/Download/${f.name}"
    }

    companion object {
        /** Idempotent; injected on every page start/finish of our own origin. */
        val PATCH_JS = """
(function () {
  if (window.__cvDownloadPatched || !window.${MainActivity.BRIDGE_NAME}) return;
  window.__cvDownloadPatched = true;
  var blobs = new Map();
  var origCreate = URL.createObjectURL.bind(URL);
  URL.createObjectURL = function (o) {
    var u = origCreate(o);
    if (o instanceof Blob) { blobs.set(u, o); setTimeout(function () { blobs.delete(u); }, 120000); }
    return u;
  };
  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    var href = this.href || '';
    if (this.hasAttribute('download') && href.indexOf('blob:') === 0) {
      var b = blobs.get(href);
      if (b) {
        var name = this.getAttribute('download') || 'cardvault-download';
        var r = new FileReader();
        r.onloadend = function () {
          var s = String(r.result);
          window.${MainActivity.BRIDGE_NAME}.saveFile(name, b.type || 'application/octet-stream', s.substring(s.indexOf(',') + 1));
        };
        r.readAsDataURL(b);
        return;
      }
    }
    return origClick.apply(this, arguments);
  };
})();
""".trimIndent()

        /** Fallback from WebView's DownloadListener: blob/data URLs are re-read in the page; http(s) is opened externally. */
        fun handleDownloadUrl(webView: WebView, url: String, contentDisposition: String?, mimeType: String?) {
            val name = URLUtil.guessFileName(url, contentDisposition, mimeType)
            if (url.startsWith("blob:")) {
                val js = """
(function(){var x=new XMLHttpRequest();x.open('GET',${quote(url)});x.responseType='blob';
x.onload=function(){var r=new FileReader();r.onloadend=function(){var s=String(r.result);
window.${MainActivity.BRIDGE_NAME}.saveFile(${quote(name)},${quote(mimeType ?: "application/octet-stream")},s.substring(s.indexOf(',')+1));};r.readAsDataURL(x.response);};x.send();})();
""".trimIndent()
                webView.evaluateJavascript(js, null)
            } else {
                Toast.makeText(webView.context, "Downloads are only supported from inside CardVault", Toast.LENGTH_SHORT).show()
            }
        }

        private fun quote(s: String) = "'" + s.replace("\\", "\\\\").replace("'", "\\'").replace("\n", " ") + "'"
    }
}
