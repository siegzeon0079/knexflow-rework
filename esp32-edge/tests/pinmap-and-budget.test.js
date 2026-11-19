import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BOARD_PRESETS,
  VERIFIED_ESP32S3_EYE_PINMAP,
  validatePinmap,
} from '../src/pinmap-validator.js';
import {
  HARDWARE_LIMITS,
  OPERATING_PROFILES,
  evaluateResourceBudget,
} from '../src/resource-budget.js';

test('verified CAMERA_MODEL_ESP32S3_EYE + USB-OTG + INMP441 pinmap passes with zero errors', () => {
  const res = validatePinmap(VERIFIED_ESP32S3_EYE_PINMAP);
  assert.equal(res.valid, true);
  assert.equal(res.errors.length, 0);
  assert.ok(res.usedPins.includes(48)); // NeoPixel
  assert.ok(!res.usedPins.includes(19)); // USB-OTG protected
  assert.ok(!res.usedPins.includes(20));

  const pdmRes = validatePinmap(BOARD_PRESETS.esp32s3_eye_n16r8_pdm);
  assert.equal(pdmRes.valid, true);
  assert.equal(pdmRes.errors.length, 0);
});

test('pinmap validator rejects OPI PSRAM (GPIO33-37), USB-OTG (GPIO19-20), strapping GPIO45, and duplicates', () => {
  const opiRes = validatePinmap(BOARD_PRESETS.generic_qspi_cam_opi_conflict);
  assert.equal(opiRes.valid, false);
  assert.ok(opiRes.errors.some((e) => e.pin === 34 && /OPI/i.test(e.reason)));
  assert.ok(opiRes.errors.some((e) => e.pin === 37 && /OPI/i.test(e.reason)));

  const otgRes = validatePinmap(BOARD_PRESETS.usb_otg_cam_conflict);
  assert.equal(otgRes.valid, false);
  assert.ok(otgRes.errors.some((e) => e.pin === 19 && /USB-OTG/i.test(e.reason)));
  assert.ok(otgRes.errors.some((e) => e.pin === 20 && /USB-OTG/i.test(e.reason)));

  const customDupAndStrap = {
    camera: { ...VERIFIED_ESP32S3_EYE_PINMAP.camera },
    i2sMic: { mode: 'i2s_inmp441', bclk: 45, ws: 42, din: 15 }, // GPIO45 strap + GPIO15 dup with XCLK
    neopixel: 48,
  };
  const customRes = validatePinmap(customDupAndStrap);
  assert.equal(customRes.valid, false);
  assert.ok(customRes.errors.some((e) => e.pin === 45 && /VDD_SPI/i.test(e.reason)));
  assert.ok(customRes.errors.some((e) => e.pin === 15 && /collision/i.test(e.reason)));
});

test('resource budget passes feasible edge profiles and flags overcommitted all-on DRAM exhaustion', () => {
  const wifiProfile = evaluateResourceBudget(OPERATING_PROFILES.vision_wifi_mjpeg_bridge.flags);
  assert.equal(wifiProfile.feasible, true);
  assert.ok(wifiProfile.internalSramFreeKb >= HARDWARE_LIMITS.safeInternalSramHeadroomKb);
  assert.equal(wifiProfile.maxSerialFps, 0);

  const serialProfile = evaluateResourceBudget(OPERATING_PROFILES.vision_usb_serial_bridge.flags, { serialBaud: 921600 });
  assert.equal(serialProfile.feasible, true);
  assert.ok(serialProfile.internalSramFreeKb >= HARDWARE_LIMITS.safeInternalSramHeadroomKb);
  assert.ok(serialProfile.maxSerialFps > 7);

  const serial115k = evaluateResourceBudget(OPERATING_PROFILES.vision_usb_serial_bridge.flags, { serialBaud: 115200 });
  assert.ok(serial115k.maxSerialFps < 2);
  assert.ok(serial115k.recommendations.some((r) => r.includes('921600')));

  const voiceProfile = evaluateResourceBudget(OPERATING_PROFILES.voice_offline_bridge.flags);
  assert.equal(voiceProfile.feasible, true);

  const multimodalProfile = evaluateResourceBudget(OPERATING_PROFILES.multimodal_vision_voice_no_ble.flags, { serialBaud: 921600 });
  assert.equal(multimodalProfile.feasible, true);

  const over = evaluateResourceBudget(OPERATING_PROFILES.overcommitted_all_on.flags);
  assert.equal(over.feasible, false);
  assert.ok(over.bottlenecks.some((b) => /SRAM headroom/i.test(b)));
  assert.ok(over.recommendations.some((r) => /BLE/i.test(r)));
});
