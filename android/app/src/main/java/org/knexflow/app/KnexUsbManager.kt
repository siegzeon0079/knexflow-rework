package org.knexflow.app

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.Build
import android.util.Log
import java.util.concurrent.atomic.AtomicBoolean

class KnexUsbManager(
    private val context: Context,
    private val onReportReceived: (ByteArray) -> Unit,
    private val onStateChanged: (Boolean, String?) -> Unit
) {
    companion object {
        private const val TAG = "KnexUsbManager"
        const val KNEX_VID = 0x2A3A // 10810
        const val KNEX_PID = 0x03E8 // 1000
        private const val ACTION_USB_PERMISSION = "org.knexflow.app.USB_PERMISSION"
        private const val REPORT_SIZE = 64
    }

    private val usbManager: UsbManager =
        context.getSystemService(Context.USB_SERVICE) as UsbManager

    private var connection: UsbDeviceConnection? = null
    private var usbInterface: UsbInterface? = null
    private var endpointIn: UsbEndpoint? = null
    private var endpointOut: UsbEndpoint? = null

    private var currentDevice: UsbDevice? = null
    private val isRunning = AtomicBoolean(false)
    private var readThread: Thread? = null

    val isConnected: Boolean
        get() = connection != null && isRunning.get()

    val deviceName: String?
        get() = currentDevice?.productName ?: "K'NEX Education Robotics Control Box"

    private val permissionReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val action = intent?.action ?: return
            val device: UsbDevice? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
            }

            when (action) {
                ACTION_USB_PERMISSION -> {
                    synchronized(this) {
                        if (intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)) {
                            device?.let { connectToDevice(it) }
                        } else {
                            Log.w(TAG, "USB permission denied for device: $device")
                            onStateChanged(false, "Permission denied by user")
                        }
                    }
                }
                UsbManager.ACTION_USB_DEVICE_ATTACHED -> {
                    if (device != null && isKnexDevice(device)) {
                        Log.i(TAG, "K'NEX device attached via hotplug")
                        findAndConnect()
                    }
                }
                UsbManager.ACTION_USB_DEVICE_DETACHED -> {
                    if (device != null && device == currentDevice) {
                        Log.i(TAG, "K'NEX device detached")
                        disconnect()
                    }
                }
            }
        }
    }

    private var receiversRegistered = false

    fun registerReceivers() {
        if (receiversRegistered) return
        val permissionFilter = IntentFilter(ACTION_USB_PERMISSION)
        val usbEventsFilter = IntentFilter().apply {
            addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
            addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(permissionReceiver, permissionFilter, Context.RECEIVER_NOT_EXPORTED)
            context.registerReceiver(permissionReceiver, usbEventsFilter, Context.RECEIVER_EXPORTED)
        } else {
            context.registerReceiver(permissionReceiver, permissionFilter)
            context.registerReceiver(permissionReceiver, usbEventsFilter)
        }
        receiversRegistered = true
    }

    fun unregisterReceivers() {
        if (!receiversRegistered) return
        try {
            context.unregisterReceiver(permissionReceiver)
        } catch (_: IllegalArgumentException) {}
        receiversRegistered = false
    }

    fun findAndConnect(): Boolean {
        val deviceList = usbManager.deviceList
        Log.d(TAG, "Scanning ${deviceList.size} USB devices...")

        for ((_, device) in deviceList) {
            if (isKnexDevice(device)) {
                Log.i(TAG, "Found K'NEX device: ${device.deviceName} (VID: ${device.vendorId}, PID: ${device.productId})")
                if (usbManager.hasPermission(device)) {
                    return connectToDevice(device)
                } else {
                    requestPermission(device)
                    return true
                }
            }
        }

        Log.w(TAG, "No K'NEX device found on USB bus")
        onStateChanged(false, "No K'NEX Control Box detected")
        return false
    }

    private fun isKnexDevice(device: UsbDevice): Boolean {
        return device.vendorId == KNEX_VID && device.productId == KNEX_PID
    }

    private fun requestPermission(device: UsbDevice) {
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        val explicitIntent = Intent(ACTION_USB_PERMISSION).setPackage(context.packageName)
        val permissionIntent = PendingIntent.getBroadcast(
            context,
            0,
            explicitIntent,
            flags
        )
        usbManager.requestPermission(device, permissionIntent)
    }

    private fun connectToDevice(device: UsbDevice): Boolean {
        disconnect()

        val conn = usbManager.openDevice(device) ?: run {
            Log.e(TAG, "Failed to open USB device connection")
            onStateChanged(false, "Could not open USB connection")
            return false
        }

        if (device.interfaceCount == 0) {
            conn.close()
            onStateChanged(false, "No USB interfaces on device")
            return false
        }

        val iface = device.getInterface(0)
        if (!conn.claimInterface(iface, true)) {
            conn.close()
            Log.e(TAG, "Could not claim interface 0")
            onStateChanged(false, "Failed to claim USB HID interface")
            return false
        }

        var inEp: UsbEndpoint? = null
        var outEp: UsbEndpoint? = null

        for (i in 0 until iface.endpointCount) {
            val ep = iface.getEndpoint(i)
            if (ep.direction == UsbConstants.USB_DIR_IN) {
                inEp = ep
            } else if (ep.direction == UsbConstants.USB_DIR_OUT) {
                outEp = ep
            }
        }

        if (inEp == null) {
            conn.releaseInterface(iface)
            conn.close()
            Log.e(TAG, "No IN endpoint found on USB HID interface")
            onStateChanged(false, "No USB IN endpoint found")
            return false
        }

        this.connection = conn
        this.usbInterface = iface
        this.endpointIn = inEp
        this.endpointOut = outEp
        this.currentDevice = device
        this.isRunning.set(true)

        startReadLoop()
        onStateChanged(true, deviceName)
        Log.i(TAG, "Successfully connected to K'NEX Control Box!")
        return true
    }

    private fun startReadLoop() {
        readThread = Thread({
            val buffer = ByteArray(REPORT_SIZE)
            Log.d(TAG, "USB HID read loop started")

            while (isRunning.get()) {
                val conn = connection ?: break
                val epIn = endpointIn ?: break

                val bytesRead = conn.bulkTransfer(epIn, buffer, buffer.size, 100)
                if (bytesRead > 0) {
                    val reportCopy = buffer.copyOf(bytesRead)
                    onReportReceived(reportCopy)
                } else if (bytesRead < 0 && isRunning.get()) {
                    // Timeout or minor transfer error, sleep briefly
                    try {
                        Thread.sleep(10)
                    } catch (_: InterruptedException) {
                        break
                    }
                }
            }

            Log.d(TAG, "USB HID read loop finished")
        }, "KnexUsbReaderThread").apply {
            isDaemon = true
            start()
        }
    }

    fun sendReport(report: ByteArray): Boolean {
        val conn = connection ?: return false
        val dataToSend = if (report.size == REPORT_SIZE) {
            report
        } else {
            val padded = ByteArray(REPORT_SIZE)
            System.arraycopy(report, 0, padded, 0, minOf(report.size, REPORT_SIZE))
            padded
        }

        val epOut = endpointOut
        return if (epOut != null) {
            val transferred = conn.bulkTransfer(epOut, dataToSend, dataToSend.size, 300)
            transferred >= 0
        } else {
            // Fallback: HID SET_REPORT via control transfer
            val transferred = conn.controlTransfer(
                0x21, // Class | Interface | Host-to-Device
                0x09, // SET_REPORT
                0x0200, // Report type Output (0x02), Report ID 0x00
                usbInterface?.id ?: 0,
                dataToSend,
                dataToSend.size,
                300
            )
            transferred >= 0
        }
    }

    fun disconnect() {
        isRunning.set(false)
        readThread?.interrupt()
        readThread = null

        try {
            usbInterface?.let { connection?.releaseInterface(it) }
        } catch (_: Exception) {}

        try {
            connection?.close()
        } catch (_: Exception) {}

        connection = null
        usbInterface = null
        endpointIn = null
        endpointOut = null
        currentDevice = null

        onStateChanged(false, null)
    }
}
