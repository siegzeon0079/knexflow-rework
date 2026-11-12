package org.knexflow.app

import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.WebView

class KnexBridge(
    private val webView: WebView,
    private val usbManager: KnexUsbManager
) {
    private val mainHandler = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun isAndroid(): Boolean = true

    @JavascriptInterface
    fun isConnected(): Boolean = usbManager.isConnected

    @JavascriptInterface
    fun getDeviceName(): String = usbManager.deviceName ?: "K'NEX Control Box"

    @JavascriptInterface
    fun connect(): Boolean {
        mainHandler.post {
            usbManager.findAndConnect()
        }
        return true
    }

    @JavascriptInterface
    fun disconnect(): Boolean {
        mainHandler.post {
            usbManager.disconnect()
        }
        return true
    }

    @JavascriptInterface
    fun sendReportHex(hexString: String): Boolean {
        val cleanHex = hexString.trim().replace(" ", "")
        val bytes = ByteArray(cleanHex.length / 2)
        for (i in bytes.indices) {
            val index = i * 2
            bytes[i] = cleanHex.substring(index, index + 2).toInt(16).toByte()
        }
        return usbManager.sendReport(bytes)
    }

    @JavascriptInterface
    fun sendReportBase64(base64String: String): Boolean {
        return try {
            val bytes = Base64.decode(base64String, Base64.DEFAULT)
            usbManager.sendReport(bytes)
        } catch (_: Exception) {
            false
        }
    }

    fun dispatchReport(report: ByteArray) {
        val hex = buildString(report.size * 2) {
            for (b in report) {
                append(String.format("%02x", b))
            }
        }
        mainHandler.post {
            webView.evaluateJavascript(
                "if (window.KnexAndroidBridge && typeof window.KnexAndroidBridge.onReport === 'function') { window.KnexAndroidBridge.onReport('$hex'); }",
                null
            )
        }
    }

    fun dispatchStateChange(connected: Boolean, deviceName: String?) {
        val safeName = (deviceName ?: "DISCONNECTED").replace("'", "\\'")
        mainHandler.post {
            webView.evaluateJavascript(
                "if (window.KnexAndroidBridge && typeof window.KnexAndroidBridge.onStateChange === 'function') { window.KnexAndroidBridge.onStateChange($connected, '$safeName'); }",
                null
            )
        }
    }
}
