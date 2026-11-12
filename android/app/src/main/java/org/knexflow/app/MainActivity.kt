package org.knexflow.app

import android.annotation.SuppressLint
import android.os.Bundle
import android.util.Log
import android.view.View
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
    companion object {
        private const val TAG = "KnexMainActivity"
        private const val STUDIO_ASSET_URL = "file:///android_asset/web/index.html"
    }

    private lateinit var webView: WebView
    private lateinit var usbManager: KnexUsbManager
    private lateinit var bridge: KnexBridge

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Immersive full-screen classroom experience
        window.decorView.systemUiVisibility = (
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            )

        webView = WebView(this)
        setContentView(webView)

        bridge = KnexBridge(webView, KnexUsbManager(this, {}, { _, _ -> }))
        usbManager = KnexUsbManager(
            this,
            onReportReceived = { report -> bridge.dispatchReport(report) },
            onStateChanged = { connected, deviceName -> bridge.dispatchStateChange(connected, deviceName) }
        )
        // Re-link the initialized usbManager to bridge
        bridge = KnexBridge(webView, usbManager)

        configureWebView()
        webView.loadUrl(STUDIO_ASSET_URL)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val settings: WebSettings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = true
        settings.allowContentAccess = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true

        // Cache configuration for reliable offline classroom use
        settings.cacheMode = WebSettings.LOAD_DEFAULT

        webView.addJavascriptInterface(bridge, "KnexAndroidNative")

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(consoleMessage: ConsoleMessage?): Boolean {
                if (consoleMessage != null) {
                    Log.d(TAG, "[WebView Console] ${consoleMessage.message()} -- From line ${consoleMessage.lineNumber()} of ${consoleMessage.sourceId()}")
                }
                return true
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                Log.i(TAG, "Web Studio assets loaded successfully: $url")
                // Notify web runtime that Android native bridge is active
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

            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                return super.shouldInterceptRequest(view, request)
            }
        }
    }

    override fun onStart() {
        super.onStart()
        usbManager.registerReceivers()
        // Auto-probe connected device on startup
        usbManager.findAndConnect()
    }

    override fun onStop() {
        super.onStop()
        usbManager.unregisterReceivers()
    }

    override fun onDestroy() {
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
