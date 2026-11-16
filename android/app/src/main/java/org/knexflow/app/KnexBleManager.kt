package org.knexflow.app

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.ContextCompat
import java.util.UUID
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Native BLE GATT NUS bridge for ESP32-S3 KNEXFlow-Bridge on Android WebView.
 *
 * Exposes `window.KnexAndroidBle` to JavaScript because Android WebView does
 * not support the browser Web Bluetooth API (`navigator.bluetooth`).
 */
class KnexBleManager(
    private val context: Context,
    private val webView: WebView,
    private val requestPermissionsFn: (Array<String>, () -> Unit) -> Unit
) {
    companion object {
        private const val TAG = "KnexBleManager"
        private val SERVICE_UUID = UUID.fromString("6e400001-b5a3-f393-e0a9-e50e24dcca9e")
        private val TX_CHAR_UUID = UUID.fromString("6e400002-b5a3-f393-e0a9-e50e24dcca9e")
        private val RX_CHAR_UUID = UUID.fromString("6e400003-b5a3-f393-e0a9-e50e24dcca9e")
        private val CCCD_UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
        private const val SCAN_TIMEOUT_MS = 6000L
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val bluetoothManager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    private val adapter: BluetoothAdapter? get() = bluetoothManager?.adapter

    private var gatt: BluetoothGatt? = null
    private var txChar: BluetoothGattCharacteristic? = null
    private var rxChar: BluetoothGattCharacteristic? = null
    private var scanner: BluetoothLeScanner? = null
    private var scanCallback: ScanCallback? = null

    @Volatile private var connected = false
    @Volatile private var scanning = false
    private val writeInFlight = AtomicBoolean(false)
    private val writeQueue = ConcurrentLinkedQueue<ByteArray>()

    @JavascriptInterface
    fun isSupported(): Boolean {
        return context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE) &&
            adapter != null
    }

    @JavascriptInterface
    fun isConnected(): Boolean = connected

    @JavascriptInterface
    fun connect() {
        val perms = requiredBlePermissions()
        val missing = perms.filter {
            ContextCompat.checkSelfPermission(context, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) {
            mainHandler.post {
                requestPermissionsFn(missing.toTypedArray()) {
                    startScanAndConnect()
                }
            }
        } else {
            mainHandler.post { startScanAndConnect() }
        }
    }

    @JavascriptInterface
    fun writeChunkBase64(b64: String): Boolean {
        val g = gatt ?: return false
        val ch = txChar ?: return false
        if (!connected) return false
        val bytes = try {
            Base64.decode(b64, Base64.DEFAULT)
        } catch (e: Exception) {
            Log.e(TAG, "Invalid Base64 BLE chunk", e)
            return false
        }
        if (bytes.isEmpty()) return true
        writeQueue.add(bytes)
        drainWriteQueue(g, ch)
        return true
    }

    @JavascriptInterface
    fun disconnect() {
        mainHandler.post { cleanupGatt(notifyJs = true) }
    }

    private fun requiredBlePermissions(): List<String> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            listOf(
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_CONNECT
            )
        } else {
            listOf(Manifest.permission.ACCESS_FINE_LOCATION)
        }
    }

    @SuppressLint("MissingPermission")
    private fun startScanAndConnect() {
        val bt = adapter
        if (bt == null || !bt.isEnabled) {
            dispatchState(false, "Bluetooth disabled")
            return
        }
        cleanupGatt(notifyJs = false)

        val leScanner = bt.bluetoothLeScanner
        if (leScanner == null) {
            dispatchState(false, "BLE scanner unavailable")
            return
        }
        scanner = leScanner
        scanning = true

        val cb = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                if (!scanning) return
                val dev = result.device ?: return
                val name = dev.name ?: result.scanRecord?.deviceName ?: ""
                val hasService = result.scanRecord?.serviceUuids?.any { it.uuid == SERVICE_UUID } == true
                if (hasService || name.startsWith("KNEXFlow", ignoreCase = true)) {
                    stopScan()
                    connectDevice(dev, name.ifEmpty { "KNEXFlow-Bridge" })
                }
            }

            override fun onScanFailed(errorCode: Int) {
                stopScan()
                dispatchState(false, "BLE scan failed ($errorCode)")
            }
        }
        scanCallback = cb
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build()
        leScanner.startScan(null, settings, cb)

        mainHandler.postDelayed({
            if (scanning) {
                stopScan()
                if (!connected && gatt == null) {
                    dispatchState(false, "No KNEXFlow-Bridge BLE device found")
                }
            }
        }, SCAN_TIMEOUT_MS)
    }

    @SuppressLint("MissingPermission")
    private fun stopScan() {
        if (!scanning) return
        scanning = false
        val cb = scanCallback
        scanCallback = null
        if (cb != null) {
            try {
                scanner?.stopScan(cb)
            } catch (_: Exception) {}
        }
    }

    @SuppressLint("MissingPermission")
    private fun connectDevice(device: BluetoothDevice, deviceName: String) {
        gatt = device.connectGatt(context, false, object : BluetoothGattCallback() {
            override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
                if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                    g.requestMtu(247)
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                    cleanupGatt(notifyJs = true)
                }
            }

            override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) {
                g.discoverServices()
            }

            override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    cleanupGatt(notifyJs = true)
                    return
                }
                val service = g.getService(SERVICE_UUID)
                val tx = service?.getCharacteristic(TX_CHAR_UUID)
                val rx = service?.getCharacteristic(RX_CHAR_UUID)
                if (service == null || tx == null || rx == null) {
                    cleanupGatt(notifyJs = true)
                    return
                }
                txChar = tx
                rxChar = rx
                g.setCharacteristicNotification(rx, true)
                val cccd = rx.getDescriptor(CCCD_UUID)
                if (cccd != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        g.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
                    } else {
                        @Suppress("DEPRECATION")
                        cccd.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                        @Suppress("DEPRECATION")
                        g.writeDescriptor(cccd)
                    }
                } else {
                    connected = true
                    dispatchState(true, deviceName)
                }
            }

            override fun onDescriptorWrite(
                g: BluetoothGatt,
                descriptor: BluetoothGattDescriptor,
                status: Int
            ) {
                if (descriptor.uuid == CCCD_UUID) {
                    connected = true
                    dispatchState(true, deviceName)
                }
            }

            @Deprecated("Deprecated in API 33")
            override fun onCharacteristicChanged(
                g: BluetoothGatt,
                characteristic: BluetoothGattCharacteristic
            ) {
                if (characteristic.uuid == RX_CHAR_UUID) {
                    @Suppress("DEPRECATION")
                    val bytes = characteristic.value ?: return
                    dispatchChunk(bytes)
                }
            }

            override fun onCharacteristicChanged(
                g: BluetoothGatt,
                characteristic: BluetoothGattCharacteristic,
                value: ByteArray
            ) {
                if (characteristic.uuid == RX_CHAR_UUID) {
                    dispatchChunk(value)
                }
            }

            override fun onCharacteristicWrite(
                g: BluetoothGatt,
                characteristic: BluetoothGattCharacteristic,
                status: Int
            ) {
                writeInFlight.set(false)
                val ch = txChar
                if (ch != null && connected) {
                    drainWriteQueue(g, ch)
                }
            }
        }, BluetoothDevice.TRANSPORT_LE)
    }

    @SuppressLint("MissingPermission")
    private fun drainWriteQueue(g: BluetoothGatt, ch: BluetoothGattCharacteristic) {
        if (!writeInFlight.compareAndSet(false, true)) return
        val next = writeQueue.poll()
        if (next == null) {
            writeInFlight.set(false)
            return
        }
        val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            g.writeCharacteristic(
                ch,
                next,
                BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
            ) == BluetoothGatt.GATT_SUCCESS || true
        } else {
            @Suppress("DEPRECATION")
            ch.value = next
            @Suppress("DEPRECATION")
            ch.writeType = BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
            @Suppress("DEPRECATION")
            g.writeCharacteristic(ch)
        }
        if (!ok) {
            writeInFlight.set(false)
        }
    }

    @SuppressLint("MissingPermission")
    private fun cleanupGatt(notifyJs: Boolean) {
        stopScan()
        val wasConnected = connected
        connected = false
        writeInFlight.set(false)
        writeQueue.clear()
        txChar = null
        rxChar = null
        val g = gatt
        gatt = null
        if (g != null) {
            try { g.disconnect() } catch (_: Exception) {}
            try { g.close() } catch (_: Exception) {}
        }
        if (notifyJs && wasConnected) {
            dispatchState(false, "Disconnected")
        }
    }

    private fun dispatchChunk(bytes: ByteArray) {
        val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
        mainHandler.post {
            webView.evaluateJavascript(
                "window.__knexOnAndroidBleChunk && window.__knexOnAndroidBleChunk('$b64');",
                null
            )
        }
    }

    private fun dispatchState(isConnected: Boolean, detail: String) {
        val safeDetail = detail.replace("\\", "\\\\").replace("'", "\\'")
        mainHandler.post {
            webView.evaluateJavascript(
                "window.__knexOnAndroidBleState && window.__knexOnAndroidBleState($isConnected, '$safeDetail');",
                null
            )
        }
    }
}
