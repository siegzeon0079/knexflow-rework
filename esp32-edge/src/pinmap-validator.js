/**
 * K'NEX Flow — ESP32-S3-N16R8 / CAMERA_MODEL_ESP32S3_EYE Pinmap Validator
 * Encodes hardware bus reservations for OPI PSRAM, SPI Flash, USB-OTG Host,
 * CH343 UART0 bridge, strapping pins, DVP camera, SDMMC, NeoPixel, and I2S/PDM mic.
 */

export const S3_N16R8_RESERVED_PINS = Object.freeze({
  USB_OTG: Object.freeze([19, 20]),
  SPI_FLASH: Object.freeze([26, 27, 28, 29, 30, 31, 32]),
  OPI_PSRAM: Object.freeze([33, 34, 35, 36, 37]),
  STRAPPING: Object.freeze([0, 45, 46]),
  UART0_BRIDGE: Object.freeze([43, 44]),
  INVALID_GPIOS: Object.freeze([22, 23, 24, 25]),
});

export const VERIFIED_ESP32S3_EYE_PINMAP = Object.freeze({
  name: 'CAMERA_MODEL_ESP32S3_EYE + N16R8 OPI + USB-OTG + INMP441',
  camera: Object.freeze({
    xclk: 15,
    siod: 4,
    sioc: 5,
    vsync: 6,
    href: 7,
    pclk: 13,
    d0: 11,
    d1: 9,
    d2: 8,
    d3: 10,
    d4: 12,
    d5: 18,
    d6: 17,
    d7: 16,
    pullups: Object.freeze([13, 14]),
  }),
  sdmmc: Object.freeze({
    cmd: 38,
    clk: 39,
    d0: 40,
  }),
  i2sMic: Object.freeze({
    mode: 'i2s_inmp441',
    bclk: 41,
    ws: 42,
    din: 2,
  }),
  neopixel: 48,
});

export const BOARD_PRESETS = Object.freeze({
  esp32s3_eye_n16r8_i2s: VERIFIED_ESP32S3_EYE_PINMAP,
  esp32s3_eye_n16r8_pdm: Object.freeze({
    ...VERIFIED_ESP32S3_EYE_PINMAP,
    name: 'CAMERA_MODEL_ESP32S3_EYE + N16R8 OPI + USB-OTG + On-Board PDM Mic',
    i2sMic: Object.freeze({
      mode: 'pdm',
      clk: 42,
      din: 41,
    }),
  }),
  generic_qspi_cam_opi_conflict: Object.freeze({
    name: 'Generic QSPI S3 Camera Pinout (OPI PSRAM Conflict on GPIO34-37)',
    camera: Object.freeze({
      xclk: 15,
      siod: 4,
      sioc: 5,
      vsync: 6,
      href: 7,
      pclk: 13,
      d0: 34,
      d1: 35,
      d2: 36,
      d3: 37,
      d4: 12,
      d5: 18,
      d6: 17,
      d7: 16,
    }),
    i2sMic: Object.freeze({ mode: 'i2s_inmp441', bclk: 41, ws: 42, din: 2 }),
    neopixel: 48,
  }),
  usb_otg_cam_conflict: Object.freeze({
    name: 'Invalid Camera Mapping Colliding With USB-OTG (GPIO19/20)',
    camera: Object.freeze({
      xclk: 15,
      siod: 19,
      sioc: 20,
      vsync: 6,
      href: 7,
      pclk: 13,
      d0: 11,
      d1: 9,
      d2: 8,
      d3: 10,
      d4: 12,
      d5: 18,
      d6: 17,
      d7: 16,
    }),
    i2sMic: Object.freeze({ mode: 'i2s_inmp441', bclk: 41, ws: 42, din: 2 }),
    neopixel: 48,
  }),
});

function collectPinEntries(pinmap, enableSdmmc) {
  const entries = [];
  const pushPin = (signal, pin, allowSharedWithCamera = false) => {
    if (pin === undefined || pin === null || pin < 0) return;
    entries.push({ signal, pin: Number(pin), allowSharedWithCamera });
  };

  if (pinmap.camera) {
    for (const [k, v] of Object.entries(pinmap.camera)) {
      if (k === 'pullups' && Array.isArray(v)) {
        v.forEach((p, idx) => pushPin(`camera.pullup[${idx}]`, p, true));
      } else {
        pushPin(`camera.${k}`, v, false);
      }
    }
  }
  if (enableSdmmc && pinmap.sdmmc) {
    for (const [k, v] of Object.entries(pinmap.sdmmc)) {
      pushPin(`sdmmc.${k}`, v, false);
    }
  }
  if (pinmap.i2sMic) {
    for (const [k, v] of Object.entries(pinmap.i2sMic)) {
      if (k === 'mode') continue;
      pushPin(`i2sMic.${k}`, v, false);
    }
  }
  if (pinmap.neopixel !== undefined) {
    pushPin('neopixel', pinmap.neopixel, false);
  }
  if (pinmap.statusLed !== undefined) {
    pushPin('statusLed', pinmap.statusLed, false);
  }
  return entries;
}

/**
 * Validate a candidate ESP32-S3-N16R8 edge pinmap against hardware reservations and collisions.
 */
export function validatePinmap(
  pinmap,
  options = { psramMode: 'opi', usbHostRequired: true, uart0Bridge: true, enableSdmmc: true }
) {
  const opts = {
    psramMode: 'opi',
    usbHostRequired: true,
    uart0Bridge: true,
    enableSdmmc: true,
    ...options,
  };

  const errors = [];
  const warnings = [];
  const primaryAssignments = new Map();
  const entries = collectPinEntries(pinmap || {}, opts.enableSdmmc);

  for (const { signal, pin, allowSharedWithCamera } of entries) {
    if (!Number.isInteger(pin) || pin < 0 || pin > 48 || S3_N16R8_RESERVED_PINS.INVALID_GPIOS.includes(pin)) {
      errors.push({ pin, signal, reason: `GPIO${pin} is not a valid bonded ESP32-S3 GPIO.` });
      continue;
    }

    if (S3_N16R8_RESERVED_PINS.SPI_FLASH.includes(pin)) {
      errors.push({ pin, signal, reason: `GPIO${pin} is reserved for internal QIO SPI Flash.` });
    }
    if (opts.psramMode === 'opi' && S3_N16R8_RESERVED_PINS.OPI_PSRAM.includes(pin)) {
      errors.push({
        pin,
        signal,
        reason: `GPIO${pin} is reserved for 8 MB Octal (OPI) PSRAM (SPIIO4..7/SPIDQS); reassignment causes fatal cache crash.`,
      });
    }
    if (opts.usbHostRequired && S3_N16R8_RESERVED_PINS.USB_OTG.includes(pin)) {
      errors.push({
        pin,
        signal,
        reason: `GPIO${pin} is reserved for Native USB-OTG Host (K'NEX Control Box 2A3A:03E8).`,
      });
    }
    if (opts.uart0Bridge && S3_N16R8_RESERVED_PINS.UART0_BRIDGE.includes(pin)) {
      errors.push({
        pin,
        signal,
        reason: `GPIO${pin} is reserved for CH343 UART0 host bridge.`,
      });
    }
    if (pin === 45) {
      errors.push({
        pin,
        signal,
        reason: 'GPIO45 is the VDD_SPI strapping pin (must remain low for 3.3V OPI PSRAM).',
      });
    } else if (pin === 0 || pin === 46) {
      warnings.push({
        pin,
        signal,
        reason: `GPIO${pin} is a boot strapping pin; ensure external hardware does not force boot mode at reset.`,
      });
    }

    const existing = primaryAssignments.get(pin);
    if (existing) {
      const isSharedPclkPullup = allowSharedWithCamera && existing === 'camera.pclk';
      if (!isSharedPclkPullup) {
        errors.push({
          pin,
          signal,
          reason: `GPIO${pin} collision: assigned to both "${existing}" and "${signal}".`,
        });
      }
    } else {
      primaryAssignments.set(pin, signal);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    usedPins: Array.from(primaryAssignments.keys()).sort((a, b) => a - b),
  };
}
