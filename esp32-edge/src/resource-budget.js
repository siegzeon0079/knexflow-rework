/**
 * K'NEX Flow — ESP32-S3-N16R8 SRAM, OPI PSRAM, GDMA, CPU & UART Bandwidth Budget Model
 */

export const HARDWARE_LIMITS = Object.freeze({
  internalSramTotalKb: 340,
  safeInternalSramHeadroomKb: 64,
  psramTotalKb: 8192,
  gdmaRxChannelsMax: 5,
  flashTotalKb: 16384,
});

const SUBSYSTEM_COSTS = Object.freeze({
  usbHost: {
    label: 'USB-OTG Host (EspUsbHost 50 Hz)',
    internalSramKb: 28,
    psramKb: 16,
    gdmaRx: 0,
    core0Pct: 16,
    core1Pct: 4,
  },
  dvpCamera: {
    label: 'DVP Camera (ESP32S3_EYE QVGA x2 PSRAM)',
    internalSramKb: 34,
    psramKb: 180,
    gdmaRx: 1,
    core0Pct: 6,
    core1Pct: 14,
  },
  aprilTagFiducial: {
    label: 'Grayscale Fiducial / AprilTag Detector (QVGA PSRAM)',
    internalSramKb: 26,
    psramKb: 320,
    gdmaRx: 0,
    core0Pct: 0,
    core1Pct: 38,
  },
  fastColorLineVision: {
    label: 'Fast Integer Blob / 3-Band Line Vision',
    internalSramKb: 14,
    psramKb: 160,
    gdmaRx: 0,
    core0Pct: 0,
    core1Pct: 12,
  },
  usbSerialStream: {
    label: 'USB UART0 0x02..0x03 Escaped JPEG+JSON Stream',
    internalSramKb: 18,
    psramKb: 32,
    gdmaRx: 0,
    core0Pct: 14,
    core1Pct: 2,
  },
  wifiMjpeg: {
    label: 'Wi-Fi SoftAP/STA + :81 WS + :82 MJPEG HTTP',
    internalSramKb: 78,
    psramKb: 256,
    gdmaRx: 0,
    core0Pct: 36,
    core1Pct: 4,
  },
  bleNus: {
    label: 'BLE GATT NUS (Bluedroid)',
    internalSramKb: 72,
    psramKb: 48,
    gdmaRx: 0,
    core0Pct: 20,
    core1Pct: 0,
  },
  espSrWakeNet: {
    label: 'ESP-SR AFE + WakeNet9 (I2S/PDM 16 kHz)',
    internalSramKb: 56,
    psramKb: 980,
    gdmaRx: 1,
    core0Pct: 2,
    core1Pct: 28,
  },
  espSrMultiNet: {
    label: 'ESP-SR MultiNet6 Offline Command Decoder',
    internalSramKb: 32,
    psramKb: 2100,
    gdmaRx: 0,
    core0Pct: 0,
    core1Pct: 24,
  },
  audioOffload: {
    label: 'ISD2130 PCM/ADPCM Offload Scratch',
    internalSramKb: 8,
    psramKb: 256,
    gdmaRx: 0,
    core0Pct: 2,
    core1Pct: 2,
  },
});

export const OPERATING_PROFILES = Object.freeze({
  vision_wifi_mjpeg_bridge: Object.freeze({
    name: 'Profile A: Wi-Fi MJPEG (:82) + Color/Line Edge Vision + K\'NEX USB Host',
    flags: Object.freeze({
      usbHost: true,
      dvpCamera: true,
      aprilTagFiducial: false,
      fastColorLineVision: true,
      usbSerialStream: false,
      wifiMjpeg: true,
      bleNus: false,
      espSrWakeNet: false,
      espSrMultiNet: false,
      audioOffload: true,
    }),
  }),
  vision_usb_serial_bridge: Object.freeze({
    name: 'Profile B: DVP Camera + Fiducial/Blob Vision + UART0 Frame Stream',
    flags: Object.freeze({
      usbHost: true,
      dvpCamera: true,
      aprilTagFiducial: true,
      fastColorLineVision: true,
      usbSerialStream: true,
      wifiMjpeg: false,
      bleNus: false,
      espSrWakeNet: false,
      espSrMultiNet: false,
      audioOffload: true,
    }),
  }),
  voice_offline_bridge: Object.freeze({
    name: 'Profile C: ESP-SR WakeNet9 + MultiNet6 Offline Voice + K\'NEX USB Host',
    flags: Object.freeze({
      usbHost: true,
      dvpCamera: false,
      aprilTagFiducial: false,
      fastColorLineVision: false,
      usbSerialStream: false,
      wifiMjpeg: true,
      bleNus: false,
      espSrWakeNet: true,
      espSrMultiNet: true,
      audioOffload: true,
    }),
  }),
  multimodal_vision_voice_no_ble: Object.freeze({
    name: 'Profile D: Multimodal DVP Vision + ESP-SR Voice (No Wi-Fi/BLE Radio)',
    flags: Object.freeze({
      usbHost: true,
      dvpCamera: true,
      aprilTagFiducial: false,
      fastColorLineVision: true,
      usbSerialStream: true,
      wifiMjpeg: false,
      bleNus: false,
      espSrWakeNet: true,
      espSrMultiNet: true,
      audioOffload: true,
    }),
  }),
  overcommitted_all_on: Object.freeze({
    name: 'Invalid Profile: Wi-Fi + BLE + Camera Vision + ESP-SR All Enabled',
    flags: Object.freeze({
      usbHost: true,
      dvpCamera: true,
      aprilTagFiducial: true,
      fastColorLineVision: true,
      usbSerialStream: true,
      wifiMjpeg: true,
      bleNus: true,
      espSrWakeNet: true,
      espSrMultiNet: true,
      audioOffload: true,
    }),
  }),
});

/**
 * Evaluate internal SRAM, OPI PSRAM, GDMA, CPU, and UART serial frame rate for a subsystem selection.
 */
export function evaluateResourceBudget(enabledFlags = {}, options = {}) {
  const serialBaud = Number(options.serialBaud ?? 921600);
  const avgQvgaJpegBytes = Number(options.avgQvgaJpegBytes ?? 9200);

  let internalSramUsedKb = 48; // FreeRTOS + Arduino/IDF base runtime overhead
  let psramUsedKb = 64;
  let gdmaRxChannels = 0;
  let core0LoadPct = 8;
  let core1LoadPct = 4;

  for (const [key, cost] of Object.entries(SUBSYSTEM_COSTS)) {
    if (!enabledFlags[key]) continue;
    internalSramUsedKb += cost.internalSramKb;
    psramUsedKb += cost.psramKb;
    gdmaRxChannels += cost.gdmaRx;
    core0LoadPct += cost.core0Pct;
    core1LoadPct += cost.core1Pct;
  }

  const internalSramFreeKb = HARDWARE_LIMITS.internalSramTotalKb - internalSramUsedKb;
  const psramFreeKb = HARDWARE_LIMITS.psramTotalKb - psramUsedKb;
  const bottlenecks = [];
  const recommendations = [];

  if (internalSramFreeKb < HARDWARE_LIMITS.safeInternalSramHeadroomKb) {
    bottlenecks.push(
      `Internal DMA SRAM headroom too low (${internalSramFreeKb} KB free < ${HARDWARE_LIMITS.safeInternalSramHeadroomKb} KB safe margin).`
    );
    if (enabledFlags.bleNus && enabledFlags.wifiMjpeg) {
      recommendations.push('Disable BLE GATT NUS when Wi-Fi + Camera/ESP-SR are active (saves ~72 KB internal SRAM).');
    }
    if (enabledFlags.wifiMjpeg && (enabledFlags.espSrWakeNet || enabledFlags.aprilTagFiducial)) {
      recommendations.push('Stream frames over UART0 (921600 baud) instead of Wi-Fi when running concurrent camera + voice workloads.');
    }
  }
  if (psramFreeKb < 512) {
    bottlenecks.push(`OPI PSRAM headroom low (${psramFreeKb} KB free).`);
  }
  if (gdmaRxChannels > HARDWARE_LIMITS.gdmaRxChannelsMax) {
    bottlenecks.push(`GDMA RX channels exceeded (${gdmaRxChannels} > ${HARDWARE_LIMITS.gdmaRxChannelsMax}).`);
  }
  if (core0LoadPct > 90) {
    bottlenecks.push(`Core 0 CPU saturated (${core0LoadPct}% estimated); EspUsbHost 50 Hz timing at risk.`);
  }
  if (core1LoadPct > 95) {
    bottlenecks.push(`Core 1 CPU saturated (${core1LoadPct}% estimated); consider lower camera FPS or integer vision.`);
    recommendations.push('Use fast integer RGB565 color-blob / scanline tracking or lower camera frame rate when running MultiNet.');
  }

  // Escaped serial frame (~1.03x byte-stuffing overhead, 10 UART bits/byte)
  const effectiveBytesPerFrame = avgQvgaJpegBytes * 1.03 + 128;
  const maxSerialFps = enabledFlags.usbSerialStream
    ? Number((serialBaud / 10 / effectiveBytesPerFrame).toFixed(1))
    : 0;

  if (enabledFlags.usbSerialStream && serialBaud <= 115200) {
    recommendations.push(
      `Increase UART0 baud from 115200 (~${maxSerialFps} FPS) to 921600 (~${(921600 / 10 / effectiveBytesPerFrame).toFixed(1)} FPS) for fluid QVGA streaming.`
    );
  }

  return {
    feasible: bottlenecks.length === 0,
    internalSramUsedKb,
    internalSramFreeKb,
    psramUsedKb,
    psramFreeKb,
    gdmaRxChannels,
    core0LoadPct,
    core1LoadPct,
    maxSerialFps,
    bottlenecks,
    recommendations,
  };
}
