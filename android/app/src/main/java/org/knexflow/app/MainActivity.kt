package org.knexflow.app

import android.annotation.SuppressLint
import android.content.Intent
import android.hardware.usb.UsbManager
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.util.Log
import android.view.View
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebViewAssetLoader

class MainActivity : AppCompatActivity() {
    companion object {
        private const val TAG = "KnexMainActivity"
        private const val STUDIO_ASSET_URL = "https://appassets.androidplatform.net/assets/web/index.html"
    }

    private lateinit var webView: WebView
    private lateinit var usbManager: KnexUsbManager
    private lateinit var bleManager: KnexBleManager
    private lateinit var bridge: KnexBridge
    private lateinit var assetLoader: WebViewAssetLoader

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingExportBytes: ByteArray? = null
    private var pendingPermissionCallback: (() -> Unit)? = null

    private val requestBlePermissionsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->
            val cb = pendingPermissionCallback
            pendingPermissionCallback = null
            if (results.values.all { it }) {
                cb?.invoke()
            } else {
                webView.evaluateJavascript(
                    "window.__knexOnAndroidBleState && window.__knexOnAndroidBleState(false, 'Bluetooth permission denied');",
                    null
                )
            }
        }

    private val openDocumentsLauncher =
        registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
            val callback = filePathCallback
            filePathCallback = null
            if (callback != null) {
                callback.onReceiveValue(if (uris.isNotEmpty()) uris.toTypedArray() else null)
            }
        }

    private val createDocumentLauncher =
        registerForActivityResult(ActivityResultContracts.CreateDocument("*/*")) { uri ->
            val bytes = pendingExportBytes
            pendingExportBytes = null
            if (uri != null && bytes != null) {
                try {
                    contentResolver.openOutputStream(uri)?.use { out ->
                        out.write(bytes)
                        out.flush()
                    }
                    Log.i(TAG, "Exported ${bytes.size} bytes to $uri")
                } catch (e: Exception) {
                    Log.e(TAG, "Failed to write exported file", e)
                }
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Immersive full-screen classroom experience
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = (
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            )

        webView = WebView(this)
        setContentView(webView)

        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        usbManager = KnexUsbManager(
            this,
            onReportReceived = { report -> bridge.dispatchReport(report) },
            onStateChanged = { connected, deviceName ->
                runOnUiThread {
                    if (connected) {
                        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    } else {
                        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                    }
                }
                bridge.dispatchStateChange(connected, deviceName)
            }
        )
        bridge = KnexBridge(webView, usbManager)
        bleManager = KnexBleManager(this, webView) { perms, onGranted ->
            pendingPermissionCallback = onGranted
            requestBlePermissionsLauncher.launch(perms)
        }

        configureWebView()
        webView.loadUrl(STUDIO_ASSET_URL)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val settings: WebSettings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW

        webView.addJavascriptInterface(bridge, "KnexAndroidNative")
        webView.addJavascriptInterface(bleManager, "KnexAndroidBle")
        webView.addJavascriptInterface(DownloadHelper(), "KnexAndroidDownloads")

        webView.setDownloadListener { url, _, contentDisposition, mimeType, _ ->
            val suggestedName = guessDownloadFileName(contentDisposition, mimeType)
            when {
                url.startsWith("data:") -> {
                    val commaIdx = url.indexOf(',')
                    if (commaIdx > 0) {
                        val header = url.substring(0, commaIdx)
                        val payload = url.substring(commaIdx + 1)
                        val bytes = if (header.contains(";base64")) {
                            Base64.decode(payload, Base64.DEFAULT)
                        } else {
                            Uri.decode(payload).toByteArray(Charsets.UTF_8)
                        }
                        launchExportDocument(suggestedName, bytes)
                    }
                }
                url.startsWith("blob:") -> {
                    val escapedUrl = url.replace("'", "\\'")
                    val escapedName = suggestedName.replace("'", "\\'")
                    webView.evaluateJavascript(
                        """
                        (function() {
                            fetch('$escapedUrl')
                                .then(function(r) { return r.arrayBuffer(); })
                                .then(function(buf) {
                                    var bytes = new Uint8Array(buf);
                                    var binary = '';
                                    for (var i = 0; i < bytes.byteLength; i++) {
                                        binary += String.fromCharCode(bytes[i]);
                                    }
                                    window.KnexAndroidDownloads.saveBase64('$escapedName', btoa(binary));
                                })
                                .catch(function(err) { console.error('[Android Export] blob read failed:', err); });
                        })();
                        """.trimIndent(),
                        null
                    )
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                if (consoleMessage != null) {
                    Log.d(
                        TAG,
                        "[WebView Console] ${consoleMessage.message()} -- From line ${consoleMessage.lineNumber()} of ${consoleMessage.sourceId()}"
                    )
                }
                return true
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback
                return try {
                    openDocumentsLauncher.launch(arrayOf("*/*"))
                    true
                } catch (e: Exception) {
                    Log.e(TAG, "Unable to launch document picker", e)
                    this@MainActivity.filePathCallback = null
                    false
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val url = request?.url ?: return null
                return assetLoader.shouldInterceptRequest(url)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                Log.i(TAG, "Web Studio assets loaded successfully: $url")
                view?.evaluateJavascript(
                    """
                    (function() {
                        document.documentElement.setAttribute('data-env', 'android-webview');
                        console.log('[Android Native] Injected data-env=android-webview');
                    })();
                    """.trimIndent(),
                    null
                )
            }
        }
    }

    private fun launchExportDocument(fileName: String, bytes: ByteArray) {
        pendingExportBytes = bytes
        createDocumentLauncher.launch(fileName)
    }

    private fun guessDownloadFileName(contentDisposition: String?, mimeType: String?): String {
        if (!contentDisposition.isNullOrBlank()) {
            val match = Regex("filename=\"?([^\";]+)\"?").find(contentDisposition)
            if (match != null) return match.groupValues[1]
        }
        return when (mimeType) {
            "application/json" -> "knexflow-project.json"
            "application/xml", "text/xml" -> "knexflow-program.xml"
            "audio/wav" -> "knexflow-sound.wav"
            else -> "knexflow-program.kbas"
        }
    }

    inner class DownloadHelper {
        @JavascriptInterface
        fun saveBase64(fileName: String, base64Data: String) {
            val bytes = Base64.decode(base64Data, Base64.DEFAULT)
            runOnUiThread {
                launchExportDocument(fileName.ifBlank { "knexflow-export.dat" }, bytes)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.action == UsbManager.ACTION_USB_DEVICE_ATTACHED) {
            usbManager.findAndConnect()
        }
    }

    override fun onStart() {
        super.onStart()
        usbManager.registerReceivers()
        usbManager.findAndConnect()
    }

    override fun onStop() {
        super.onStop()
        usbManager.unregisterReceivers()
    }

    override fun onDestroy() {
        bleManager.disconnect()
        usbManager.disconnect()
        webView.destroy()
        super.onDestroy()
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
