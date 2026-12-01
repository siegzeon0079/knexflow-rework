/**
 * K'NEX Flow — ESP32-S3-N16R8 Edge Physical Soak Log Parser & Graduation Gate Evaluator
 *
 * Parses UART0/bridge soak captures (`STATUS`, `SRSTAT`, `MJPEGSTAT`, `HID READY`,
 * `HID DISCONNECTED`, optional `STOP_LAT_MS` / `WS_RTT_MS`) and evaluates graduation gates:
 *   - minFreeInternalSramKb >= 64 KB (safe DMA SRAM margin)
 *   - usbHidDisconnects === 0 (EspUsbHost 2A3A:03E8 stability)
 *   - p95UsbLoopMs <= 5 ms (Core 0 50 Hz USB loop budget)
 *   - maxStopLatencyMs <= 100 ms (un-waked voice stop / E-STOP dispatch)
 */

import { HARDWARE_LIMITS } from './resource-budget.js';
import { parseSrStatusLine, parseMjpegStatusLine } from './edge-bridge-protocol.js';

export const RECOMMENDED_SOAK_DURATION_SEC = 600;

export const DEFAULT_SOAK_THRESHOLDS = Object.freeze({
  minFreeInternalSramKb: HARDWARE_LIMITS.safeInternalSramHeadroomKb,
  maxUsbHidDisconnects: 0,
  maxP95UsbLoopMs: 5,
  maxStopLatencyMs: 100,
  maxWsP95RttMs: 25,
  minDurationSec: 0,
  minSamples: 1,
  requireStopLatency: true,
  requireUsbConnected: false,
  requireDisarmedOnUsbFault: false,
});

export const TEN_MINUTE_SOAK_THRESHOLDS = Object.freeze({
  ...DEFAULT_SOAK_THRESHOLDS,
  minDurationSec: RECOMMENDED_SOAK_DURATION_SEC,
  requireUsbConnected: true,
});

export const BENCH_VISION_ONLY_THRESHOLDS = Object.freeze({
  ...DEFAULT_SOAK_THRESHOLDS,
  requireStopLatency: false,
  requireUsbConnected: false,
});

const STATUS_REQUIRED_FIELDS = Object.freeze([
  'arm',
  'mode',
  'color',
  'sram_free_kb',
  'fps',
  'usb_ok',
]);

const NUMERIC_RE = /^-?\d+(?:\.\d+)?$/;
const TIMESTAMP_BRACKET_MS_RE = /^\[(\d+)\]\s+(.*)$/;
const TIMESTAMP_BRACKET_ISO_RE = /^\[([^\]]+)\]\s+(.*)$/;
const TIMESTAMP_PREFIX_MS_RE = /^(\d+)\s+((?:STATUS|SRSTAT|MJPEGSTAT|HID|STOP_LAT_MS|WS_RTT_MS|SR)\b.*)$/;
const SR_ACCEPTED_STOP_CMD_RE = /^SR\s+CMD\s+(12|13|14)\s+\S+\s+ACCEPT$/i;
const STOP_LAT_LINE_RE = /^STOP_LAT_MS\s+(\S+)$/i;
const WS_RTT_LINE_RE = /^WS_RTT_MS\s+(\S+)$/i;

function round2(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function parseStrictNonNegNumber(raw) {
  const str = String(raw ?? '');
  if (!NUMERIC_RE.test(str)) return null;
  const val = Number(str);
  return Number.isFinite(val) && val >= 0 ? val : null;
}

function computeNearestRankP95(values) {
  if (!Array.isArray(values) || values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const rankIndex = Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1);
  return round2(sorted[rankIndex]);
}

function stripTimestampPrefix(rawLine) {
  const trimmed = String(rawLine ?? '').trim();
  if (!trimmed) {
    return { timestampMs: null, body: '' };
  }

  let match = TIMESTAMP_BRACKET_MS_RE.exec(trimmed);
  if (match) {
    const ms = Number(match[1]);
    return {
      timestampMs: Number.isFinite(ms) ? ms : null,
      body: match[2].trim(),
    };
  }

  match = TIMESTAMP_BRACKET_ISO_RE.exec(trimmed);
  if (match && /[-T:]/.test(match[1])) {
    const parsedMs = Date.parse(match[1]);
    if (Number.isFinite(parsedMs)) {
      return {
        timestampMs: parsedMs,
        body: match[2].trim(),
      };
    }
  }

  match = TIMESTAMP_PREFIX_MS_RE.exec(trimmed);
  if (match) {
    const ms = Number(match[1]);
    return {
      timestampMs: Number.isFinite(ms) ? ms : null,
      body: match[2].trim(),
    };
  }

  return { timestampMs: null, body: trimmed };
}

function firstDefined(obj, keys) {
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null) {
      return { key, value: obj[key] };
    }
  }
  return null;
}

function parseSampleNumeric(raw, fieldName, sampleIndex, failures, { allowNegative = false } = {}) {
  if (typeof raw === 'string' && raw.trim() === '') {
    failures.push(`Sample #${sampleIndex} has empty ${fieldName}.`);
    return null;
  }
  const val = Number(raw);
  if (!Number.isFinite(val) || (!allowNegative && val < 0)) {
    failures.push(`Sample #${sampleIndex} has invalid ${fieldName}: ${String(raw)}.`);
    return null;
  }
  return val;
}

function resolveThresholds(overrides) {
  const resolved = { ...DEFAULT_SOAK_THRESHOLDS };
  if (!overrides || typeof overrides !== 'object') {
    return resolved;
  }
  for (const [key, defaultVal] of Object.entries(DEFAULT_SOAK_THRESHOLDS)) {
    if (overrides[key] === undefined) continue;
    if (typeof defaultVal === 'boolean') {
      resolved[key] = Boolean(overrides[key]);
    } else {
      const num = Number(overrides[key]);
      if (Number.isFinite(num) && num >= 0) {
        resolved[key] = num;
      }
    }
  }
  return resolved;
}

/**
 * Parse a firmware ASCII STATUS telemetry line emitted by `edge_bridge_cmds.h`.
 * Supports optional `max_usb_tick_us` for backward compatibility with `formatEdgeStatusLine`.
 *
 * @param {string} line
 * @returns {{ valid: true, armed: boolean, mode: string, color: string, sramFreeKb: number, fps: number, usbOk: boolean, maxUsbTickUs: number | null } | { valid: false, reason: string }}
 */
export function parseEdgeStatusLine(line) {
  const trimmed = String(line ?? '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Empty STATUS line.' };
  }

  const tokens = trimmed.split(/\s+/);
  if (tokens[0] !== 'STATUS') {
    return { valid: false, reason: `Expected STATUS prefix, got: ${tokens[0]}` };
  }

  const kv = new Map();
  for (const token of tokens.slice(1)) {
    const eqIdx = token.indexOf('=');
    if (eqIdx <= 0 || eqIdx === token.length - 1) {
      return { valid: false, reason: `Malformed STATUS token: ${token}` };
    }
    const key = token.slice(0, eqIdx);
    const val = token.slice(eqIdx + 1);
    if (kv.has(key)) {
      return { valid: false, reason: `Duplicate STATUS field: ${key}` };
    }
    kv.set(key, val);
  }

  for (const field of STATUS_REQUIRED_FIELDS) {
    if (!kv.has(field)) {
      return { valid: false, reason: `Missing required STATUS field: ${field}` };
    }
  }

  const armRaw = kv.get('arm');
  if (armRaw !== '0' && armRaw !== '1') {
    return { valid: false, reason: `Invalid STATUS arm value: ${armRaw}` };
  }

  const usbOkRaw = kv.get('usb_ok');
  if (usbOkRaw !== '0' && usbOkRaw !== '1') {
    return { valid: false, reason: `Invalid STATUS usb_ok value: ${usbOkRaw}` };
  }

  const sramFreeKb = parseStrictNonNegNumber(kv.get('sram_free_kb'));
  const fps = parseStrictNonNegNumber(kv.get('fps'));
  if (sramFreeKb === null) {
    return { valid: false, reason: `Invalid sram_free_kb value: ${kv.get('sram_free_kb')}` };
  }
  if (fps === null) {
    return { valid: false, reason: `Invalid fps value: ${kv.get('fps')}` };
  }

  let maxUsbTickUs = null;
  if (kv.has('max_usb_tick_us')) {
    maxUsbTickUs = parseStrictNonNegNumber(kv.get('max_usb_tick_us'));
    if (maxUsbTickUs === null) {
      return { valid: false, reason: `Invalid max_usb_tick_us value: ${kv.get('max_usb_tick_us')}` };
    }
  }

  let track = null;
  if (kv.has('track')) {
    const rawTrack = kv.get('track').toUpperCase();
    if (!rawTrack) {
      return { valid: false, reason: 'Invalid STATUS track value.' };
    }
    track = rawTrack;
  }

  let invert = null;
  if (kv.has('invert')) {
    const rawInvert = kv.get('invert');
    if (!/^[01]{4}$/.test(rawInvert)) {
      return { valid: false, reason: `Invalid STATUS invert value: ${rawInvert}` };
    }
    invert = rawInvert;
  }

  return {
    valid: true,
    armed: armRaw === '1',
    mode: kv.get('mode').toUpperCase(),
    color: kv.get('color').toLowerCase(),
    sramFreeKb,
    fps,
    usbOk: usbOkRaw === '1',
    maxUsbTickUs,
    ...(track !== null ? { track } : {}),
    ...(invert !== null ? { invert } : {}),
  };
}

/**
 * Parse a multi-line UART0/bridge soak log into normalized sample objects and line counts.
 *
 * @param {string} logText
 * @param {object} [options]
 * @param {number} [options.sampleIntervalMs] Optional synthetic interval (ms) when lines lack timestamps.
 * @returns {{ samples: object[], stats: { statusLines: number, srStatLines: number, mjpegStatLines: number, hidReadyEvents: number, hidDisconnectEvents: number, ignoredLines: number } }}
 */
export function parseSoakLogText(logText, options = {}) {
  const rawInterval = Number(options?.sampleIntervalMs);
  const hasInterval = Number.isFinite(rawInterval) && rawInterval > 0;

  const samples = [];
  const stats = {
    statusLines: 0,
    srStatLines: 0,
    mjpegStatLines: 0,
    hidReadyEvents: 0,
    hidDisconnectEvents: 0,
    ignoredLines: 0,
  };

  let currentSample = null;
  let pendingDisconnects = 0;
  let pendingTimestampMs = null;
  let sawAcceptedStopCmd = false;
  let syntheticIndex = 0;

  const nextTimestamp = (explicitMs) => {
    if (explicitMs !== null) return explicitMs;
    if (hasInterval) return syntheticIndex * rawInterval;
    return null;
  };

  const pushSample = (explicitMs, initialFields = {}) => {
    const ts = nextTimestamp(explicitMs);
    if (explicitMs === null && hasInterval) {
      syntheticIndex += 1;
    }
    const sample = { ...initialFields };
    if (ts !== null) {
      sample.timestampMs = ts;
    }
    if (pendingDisconnects > 0) {
      sample.usbHidDisconnects = (sample.usbHidDisconnects ?? 0) + pendingDisconnects;
      pendingDisconnects = 0;
    }
    samples.push(sample);
    currentSample = sample;
    return sample;
  };

  const ensureSample = (explicitMs) => currentSample ?? pushSample(explicitMs);

  const lines = String(logText ?? '').split(/\r?\n/);
  for (const rawLine of lines) {
    const { timestampMs, body } = stripTimestampPrefix(rawLine);
    if (!body) continue;

    if (body.startsWith('STATUS ') || body === 'STATUS') {
      const parsed = parseEdgeStatusLine(body);
      if (!parsed.valid) {
        stats.ignoredLines += 1;
        continue;
      }
      stats.statusLines += 1;
      const fields = {
        armed: parsed.armed,
        freeInternalSramKb: parsed.sramFreeKb,
        fps: parsed.fps,
        usbOk: parsed.usbOk,
      };
      if (parsed.maxUsbTickUs !== null) {
        fields.usbLoopMs = parsed.maxUsbTickUs / 1000;
      }
      pushSample(timestampMs, fields);
      continue;
    }

    if (body.startsWith('SRSTAT ') || body === 'SRSTAT') {
      const parsed = parseSrStatusLine(body);
      if (!parsed.valid) {
        stats.ignoredLines += 1;
        continue;
      }
      stats.srStatLines += 1;
      const target = ensureSample(timestampMs);
      if (target.timestampMs === undefined && timestampMs !== null) {
        target.timestampMs = timestampMs;
      }
      target.sramMinKb = parsed.sramMinKb;
      target.i2sErr = parsed.i2sErr;
      if (parsed.stopLatMs > 0 || sawAcceptedStopCmd) {
        target.stopLatencyMs = target.stopLatencyMs !== undefined
          ? Math.max(target.stopLatencyMs, parsed.stopLatMs)
          : parsed.stopLatMs;
        sawAcceptedStopCmd = false;
      }
      continue;
    }

    if (body.startsWith('MJPEGSTAT ') || body === 'MJPEGSTAT') {
      const parsed = parseMjpegStatusLine(body);
      if (!parsed.valid) {
        stats.ignoredLines += 1;
        continue;
      }
      stats.mjpegStatLines += 1;
      const target = ensureSample(timestampMs);
      if (target.timestampMs === undefined && timestampMs !== null) {
        target.timestampMs = timestampMs;
      }
      target.mjpegFrames = parsed.frames;
      target.mjpegDrops = parsed.drops;
      target.mjpegTimeouts = parsed.timeouts;
      continue;
    }

    if (body.startsWith('HID READY')) {
      stats.hidReadyEvents += 1;
      continue;
    }

    if (body.startsWith('HID DISCONNECTED')) {
      stats.hidDisconnectEvents += 1;
      pendingDisconnects += 1;
      if (pendingTimestampMs === null && timestampMs !== null) {
        pendingTimestampMs = timestampMs;
      }
      continue;
    }

    if (SR_ACCEPTED_STOP_CMD_RE.test(body)) {
      sawAcceptedStopCmd = true;
      continue;
    }

    let match = STOP_LAT_LINE_RE.exec(body);
    if (match) {
      const val = Number(match[1]);
      if (currentSample && currentSample.stopLatencyMs === undefined) {
        currentSample.stopLatencyMs = Number.isFinite(val) ? val : NaN;
      } else {
        pushSample(timestampMs, { stopLatencyMs: Number.isFinite(val) ? val : NaN });
      }
      continue;
    }

    match = WS_RTT_LINE_RE.exec(body);
    if (match) {
      const val = Number(match[1]);
      if (currentSample && currentSample.wsRttMs === undefined) {
        currentSample.wsRttMs = Number.isFinite(val) ? val : NaN;
      } else {
        pushSample(timestampMs, { wsRttMs: Number.isFinite(val) ? val : NaN });
      }
      continue;
    }

    stats.ignoredLines += 1;
  }

  if (pendingDisconnects > 0) {
    if (currentSample) {
      currentSample.usbHidDisconnects = (currentSample.usbHidDisconnects ?? 0) + pendingDisconnects;
      pendingDisconnects = 0;
    } else {
      pushSample(pendingTimestampMs);
    }
  }

  return { samples, stats };
}

/**
 * Evaluate captured soak telemetry samples against ESP32-S3 Edge graduation gates.
 *
 * @param {object[]} samples
 * @param {object} [thresholds]
 * @returns {{
 *   passed: boolean,
 *   sampleCount: number,
 *   thresholds: object,
 *   metrics: object,
 *   gates: object,
 *   failures: string[],
 *   warnings: string[],
 * }}
 */
export function evaluateSoakSamples(samples, thresholds = {}) {
  const resolved = resolveThresholds(thresholds);
  const failures = [];
  const warnings = [];

  if (!Array.isArray(samples) || samples.length === 0) {
    failures.push('No soak samples provided.');
    const metrics = {
      durationSec: 0,
      minFreeInternalSramKb: null,
      usbHidDisconnects: 0,
      usbHidReconnects: 0,
      unsafeUsbFaultArmedSamples: 0,
      usbConnectedSamples: 0,
      p95UsbLoopMs: null,
      maxUsbLoopMs: null,
      maxStopLatencyMs: null,
      stopLatencySamples: 0,
      p95WsRttMs: null,
      minFps: null,
      avgFps: null,
      maxI2sErrors: 0,
      maxMjpegTimeouts: 0,
    };
    const gates = {
      sampleCount: { passed: false, actual: 0, threshold: resolved.minSamples, comparator: '>=' },
      minFreeInternalSramKb: { passed: false, actual: null, threshold: resolved.minFreeInternalSramKb, comparator: '>=' },
      usbHidDisconnects: { passed: true, actual: 0, threshold: resolved.maxUsbHidDisconnects, comparator: '<=' },
      p95UsbLoopMs: { passed: false, actual: null, threshold: resolved.maxP95UsbLoopMs, comparator: '<=' },
      maxStopLatencyMs: resolved.requireStopLatency
        ? { passed: false, actual: null, threshold: resolved.maxStopLatencyMs, comparator: '<=' }
        : { passed: true, skipped: true, actual: null, threshold: resolved.maxStopLatencyMs, comparator: '<=' },
    };
    if (resolved.minDurationSec > 0) {
      gates.durationSec = { passed: false, actual: 0, threshold: resolved.minDurationSec, comparator: '>=' };
    }
    if (resolved.requireUsbConnected) {
      gates.usbConnected = { passed: false, actual: 0, threshold: 1, comparator: '>=' };
    }
    return {
      passed: false,
      sampleCount: 0,
      thresholds: resolved,
      metrics,
      gates,
      failures,
      warnings,
    };
  }

  let minFreeInternalSramKb = null;
  let usbHidDisconnects = 0;
  let usbHidReconnects = 0;
  let unsafeUsbFaultArmedSamples = 0;
  let usbConnectedSamples = 0;
  let sawUsbOkField = false;
  let prevUsbOk = null;

  const usbLoopValues = [];
  let maxUsbLoopMs = null;

  const stopLatencyValues = [];
  let maxStopLatencyMs = null;

  const wsRttValues = [];
  const timestamps = [];
  const fpsValues = [];
  let minFps = null;
  let maxI2sErrors = 0;
  let maxMjpegTimeouts = 0;

  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i];
    if (!sample || typeof sample !== 'object') {
      failures.push(`Sample #${i} is not an object.`);
      continue;
    }

    // Internal SRAM (prefer minimum across freeInternalSramKb & sramMinKb when both exist)
    const sramHit = firstDefined(sample, ['freeInternalSramKb', 'sramFreeKb', 'sram_free_kb']);
    const sramMinHit = firstDefined(sample, ['sramMinKb', 'sram_min_kb']);
    let sampleSram = null;

    if (sramHit) {
      const val = parseSampleNumeric(sramHit.value, sramHit.key, i, failures);
      if (val !== null) sampleSram = val;
    }
    if (sramMinHit) {
      const val = parseSampleNumeric(sramMinHit.value, sramMinHit.key, i, failures);
      if (val !== null) {
        sampleSram = sampleSram === null ? val : Math.min(sampleSram, val);
      }
    }
    if (sampleSram !== null) {
      minFreeInternalSramKb = minFreeInternalSramKb === null
        ? sampleSram
        : Math.min(minFreeInternalSramKb, sampleSram);
    }

    // Core 0 USB loop time (ms directly or derived from microseconds)
    const loopMsHit = firstDefined(sample, ['usbLoopMs']);
    const loopUsHit = firstDefined(sample, ['usbTickUs', 'maxUsbTickUs', 'max_usb_tick_us']);
    let sampleLoopMs = null;
    if (loopMsHit) {
      sampleLoopMs = parseSampleNumeric(loopMsHit.value, loopMsHit.key, i, failures);
    } else if (loopUsHit) {
      const us = parseSampleNumeric(loopUsHit.value, loopUsHit.key, i, failures);
      if (us !== null) sampleLoopMs = us / 1000;
    }
    if (sampleLoopMs !== null) {
      usbLoopValues.push(sampleLoopMs);
      maxUsbLoopMs = maxUsbLoopMs === null ? sampleLoopMs : Math.max(maxUsbLoopMs, sampleLoopMs);
    }

    // Stop / E-STOP latency
    const stopHit = firstDefined(sample, ['stopLatencyMs', 'stopLatMs', 'stop_lat_ms']);
    if (stopHit) {
      const lat = parseSampleNumeric(stopHit.value, stopHit.key, i, failures);
      if (lat !== null) {
        stopLatencyValues.push(lat);
        maxStopLatencyMs = maxStopLatencyMs === null ? lat : Math.max(maxStopLatencyMs, lat);
      }
    }

    // USB HID disconnects & usb_ok state transitions
    let sampleExplicitDisconnects = 0;
    const discHit = firstDefined(sample, ['usbHidDisconnects', 'usbDisconnects', 'hidDisconnects']);
    if (discHit) {
      const count = parseSampleNumeric(discHit.value, discHit.key, i, failures);
      if (count !== null) {
        sampleExplicitDisconnects += count;
      }
    }
    if (sample.usbHidDisconnect === true) {
      sampleExplicitDisconnects += 1;
    }
    usbHidDisconnects += sampleExplicitDisconnects;

    const usbOkHit = firstDefined(sample, ['usbOk', 'usb_ok']);
    if (usbOkHit) {
      let currUsbOk = null;
      if (typeof usbOkHit.value === 'boolean') {
        currUsbOk = usbOkHit.value;
      } else if (usbOkHit.value === 0 || usbOkHit.value === 1 || usbOkHit.value === '0' || usbOkHit.value === '1') {
        currUsbOk = Number(usbOkHit.value) === 1;
      } else {
        failures.push(`Sample #${i} has invalid ${usbOkHit.key}: ${String(usbOkHit.value)}.`);
      }

      if (currUsbOk !== null) {
        sawUsbOkField = true;
        if (currUsbOk) usbConnectedSamples += 1;
        if (prevUsbOk === true && currUsbOk === false && sampleExplicitDisconnects === 0) {
          usbHidDisconnects += 1;
        }
        const reconnected = prevUsbOk === false && currUsbOk === true;
        if (reconnected) {
          usbHidReconnects += 1;
        }
        let sampleArmed = null;
        if (typeof sample.armed === 'boolean') {
          sampleArmed = sample.armed;
        } else if (sample.arm === 0 || sample.arm === 1 || sample.arm === '0' || sample.arm === '1') {
          sampleArmed = Number(sample.arm) === 1;
        }
        if (sampleArmed === true && (!currUsbOk || reconnected)) {
          unsafeUsbFaultArmedSamples += 1;
        }
        prevUsbOk = currUsbOk;
      }
    }

    // Optional WebSocket RTT, timestamp, FPS, I2S errors, MJPEG timeouts
    const wsHit = firstDefined(sample, ['wsRttMs', 'ws_rtt_ms']);
    if (wsHit) {
      const rtt = parseSampleNumeric(wsHit.value, wsHit.key, i, failures);
      if (rtt !== null) wsRttValues.push(rtt);
    }

    const tsHit = firstDefined(sample, ['timestampMs', 'tsMs', 'tMs']);
    if (tsHit) {
      const ts = parseSampleNumeric(tsHit.value, tsHit.key, i, failures);
      if (ts !== null) timestamps.push(ts);
    }

    if (sample.fps !== undefined && sample.fps !== null) {
      const fpsVal = parseSampleNumeric(sample.fps, 'fps', i, failures);
      if (fpsVal !== null) {
        fpsValues.push(fpsVal);
        minFps = minFps === null ? fpsVal : Math.min(minFps, fpsVal);
      }
    }

    const i2sHit = firstDefined(sample, ['i2sErr', 'i2s_err']);
    if (i2sHit) {
      const errVal = parseSampleNumeric(i2sHit.value, i2sHit.key, i, failures);
      if (errVal !== null) maxI2sErrors = Math.max(maxI2sErrors, errVal);
    }

    const timeoutHit = firstDefined(sample, ['mjpegTimeouts', 'timeouts']);
    if (timeoutHit) {
      const toVal = parseSampleNumeric(timeoutHit.value, timeoutHit.key, i, failures);
      if (toVal !== null) maxMjpegTimeouts = Math.max(maxMjpegTimeouts, toVal);
    }
  }

  let durationSec = 0;
  if (timestamps.length >= 2) {
    let minTs = timestamps[0];
    let maxTs = timestamps[0];
    for (let i = 1; i < timestamps.length; i += 1) {
      if (timestamps[i] < minTs) minTs = timestamps[i];
      if (timestamps[i] > maxTs) maxTs = timestamps[i];
    }
    durationSec = round2((maxTs - minTs) / 1000);
  }

  const p95UsbLoopMs = computeNearestRankP95(usbLoopValues);
  const p95WsRttMs = computeNearestRankP95(wsRttValues);
  const roundedMinSram = minFreeInternalSramKb === null ? null : round2(minFreeInternalSramKb);
  const roundedMaxLoop = maxUsbLoopMs === null ? null : round2(maxUsbLoopMs);
  const roundedMaxStop = maxStopLatencyMs === null ? null : round2(maxStopLatencyMs);
  const avgFps = fpsValues.length > 0
    ? round2(fpsValues.reduce((acc, v) => acc + v, 0) / fpsValues.length)
    : null;
  const roundedMinFps = minFps === null ? null : round2(minFps);

  const sampleCount = samples.length;

  const gates = {};

  // 1. Sample count gate
  const sampleCountPassed = sampleCount >= resolved.minSamples;
  gates.sampleCount = {
    passed: sampleCountPassed,
    actual: sampleCount,
    threshold: resolved.minSamples,
    comparator: '>=',
  };
  if (!sampleCountPassed) {
    failures.push(`Insufficient soak samples (${sampleCount} < ${resolved.minSamples}).`);
  }

  // 2. Minimum free internal SRAM gate
  const sramPassed = roundedMinSram !== null && roundedMinSram >= resolved.minFreeInternalSramKb;
  gates.minFreeInternalSramKb = {
    passed: sramPassed,
    actual: roundedMinSram,
    threshold: resolved.minFreeInternalSramKb,
    comparator: '>=',
  };
  if (roundedMinSram === null) {
    failures.push('No internal SRAM telemetry samples recorded.');
  } else if (!sramPassed) {
    failures.push(
      `Minimum free internal SRAM too low (${roundedMinSram} KB < ${resolved.minFreeInternalSramKb} KB).`,
    );
  }

  // 3. USB HID disconnect gate
  const disconnectPassed = usbHidDisconnects <= resolved.maxUsbHidDisconnects;
  gates.usbHidDisconnects = {
    passed: disconnectPassed,
    actual: usbHidDisconnects,
    threshold: resolved.maxUsbHidDisconnects,
    comparator: '<=',
  };
  if (!disconnectPassed) {
    failures.push(
      `USB HID disconnects detected (${usbHidDisconnects} > ${resolved.maxUsbHidDisconnects}).`,
    );
  }

  // 4. Core 0 USB loop P95 latency gate
  const usbLoopPassed = p95UsbLoopMs !== null && p95UsbLoopMs <= resolved.maxP95UsbLoopMs;
  gates.p95UsbLoopMs = {
    passed: usbLoopPassed,
    actual: p95UsbLoopMs,
    threshold: resolved.maxP95UsbLoopMs,
    comparator: '<=',
  };
  if (p95UsbLoopMs === null) {
    failures.push('No Core 0 USB loop timing samples recorded.');
  } else if (!usbLoopPassed) {
    failures.push(
      `Core 0 USB loop P95 latency exceeded (${p95UsbLoopMs} ms > ${resolved.maxP95UsbLoopMs} ms).`,
    );
  }

  // 5. Stop / E-STOP latency gate
  if (stopLatencyValues.length > 0) {
    const stopPassed = roundedMaxStop <= resolved.maxStopLatencyMs;
    gates.maxStopLatencyMs = {
      passed: stopPassed,
      actual: roundedMaxStop,
      threshold: resolved.maxStopLatencyMs,
      comparator: '<=',
    };
    if (!stopPassed) {
      failures.push(
        `Max E-STOP latency exceeded (${roundedMaxStop} ms > ${resolved.maxStopLatencyMs} ms).`,
      );
    }
  } else if (resolved.requireStopLatency) {
    gates.maxStopLatencyMs = {
      passed: false,
      actual: null,
      threshold: resolved.maxStopLatencyMs,
      comparator: '<=',
    };
    failures.push('No stop latency samples recorded (required by soak policy).');
  } else {
    gates.maxStopLatencyMs = {
      passed: true,
      skipped: true,
      actual: null,
      threshold: resolved.maxStopLatencyMs,
      comparator: '<=',
    };
    warnings.push('No stop latency samples recorded; E-STOP latency gate skipped under bench policy.');
  }

  // 6. Optional duration enforcement or advisory warning
  if (resolved.minDurationSec > 0) {
    const durPassed = durationSec >= resolved.minDurationSec;
    gates.durationSec = {
      passed: durPassed,
      actual: durationSec,
      threshold: resolved.minDurationSec,
      comparator: '>=',
    };
    if (!durPassed) {
      failures.push(
        `Soak duration too short (${durationSec} s < ${resolved.minDurationSec} s).`,
      );
    }
  } else if (durationSec > 0 && durationSec < RECOMMENDED_SOAK_DURATION_SEC) {
    warnings.push(
      `Soak duration ${durationSec} s is shorter than the recommended ${RECOMMENDED_SOAK_DURATION_SEC} s (10-minute) graduation soak.`,
    );
  }

  // 7. Optional :81 WebSocket P95 RTT gate
  if (p95WsRttMs !== null) {
    const wsPassed = p95WsRttMs <= resolved.maxWsP95RttMs;
    gates.wsP95RttMs = {
      passed: wsPassed,
      actual: p95WsRttMs,
      threshold: resolved.maxWsP95RttMs,
      comparator: '<=',
    };
    if (!wsPassed) {
      failures.push(
        `WebSocket :81 P95 RTT exceeded (${p95WsRttMs} ms > ${resolved.maxWsP95RttMs} ms).`,
      );
    }
  }

  // 8. USB-OTG K'NEX box connection check
  if (resolved.requireUsbConnected) {
    const usbConnPassed = usbConnectedSamples > 0;
    gates.usbConnected = {
      passed: usbConnPassed,
      actual: usbConnectedSamples,
      threshold: 1,
      comparator: '>=',
    };
    if (!usbConnPassed) {
      failures.push('K\'NEX USB-OTG HID device never reported ready (usb_ok=1 count is 0).');
    }
  } else if (sawUsbOkField && usbConnectedSamples === 0) {
    warnings.push('USB-OTG K\'NEX HID was never ready (usb_ok=0 across all samples; bench run without K\'NEX box).');
  }

  // 9. Optional disarmed-on-USB-fault failsafe check (Task E6.2)
  if (resolved.requireDisarmedOnUsbFault) {
    const disarmedFaultPassed = unsafeUsbFaultArmedSamples === 0;
    gates.disarmedOnUsbFault = {
      passed: disarmedFaultPassed,
      actual: unsafeUsbFaultArmedSamples,
      threshold: 0,
      comparator: '===',
    };
    if (!disarmedFaultPassed) {
      failures.push(
        `Unsafe armed state observed during USB disconnect or reconnect (${unsafeUsbFaultArmedSamples} sample(s)).`,
      );
    }
  }

  if (maxI2sErrors > 0) {
    warnings.push(`I2S audio read errors observed (max i2s_err=${maxI2sErrors}).`);
  }

  return {
    passed: failures.length === 0,
    sampleCount,
    thresholds: resolved,
    metrics: {
      durationSec,
      minFreeInternalSramKb: roundedMinSram,
      usbHidDisconnects,
      usbHidReconnects,
      unsafeUsbFaultArmedSamples,
      usbConnectedSamples,
      p95UsbLoopMs,
      maxUsbLoopMs: roundedMaxLoop,
      maxStopLatencyMs: roundedMaxStop,
      stopLatencySamples: stopLatencyValues.length,
      p95WsRttMs,
      minFps: roundedMinFps,
      avgFps,
      maxI2sErrors,
      maxMjpegTimeouts,
    },
    gates,
    failures,
    warnings,
  };
}

/**
 * Format an `evaluateSoakSamples` result into a human-readable PASS/FAIL report.
 *
 * @param {ReturnType<typeof evaluateSoakSamples>} result
 * @returns {string}
 */
export function formatSoakReport(result) {
  if (!result || typeof result !== 'object') {
    return 'SOAK RESULT: FAIL (invalid evaluation result)';
  }

  const lines = [
    `SOAK RESULT: ${result.passed ? 'PASS' : 'FAIL'}`,
    `Samples: ${result.sampleCount ?? 0} | Duration: ${result.metrics?.durationSec ?? 0} s`,
    'Gates:',
  ];

  for (const [name, gate] of Object.entries(result.gates ?? {})) {
    const status = gate.skipped ? 'SKIP' : (gate.passed ? 'PASS' : 'FAIL');
    const actualText = gate.actual === null || gate.actual === undefined ? 'n/a' : String(gate.actual);
    lines.push(`  - [${status}] ${name}: actual=${actualText} (${gate.comparator} ${gate.threshold})`);
  }

  if (Array.isArray(result.failures) && result.failures.length > 0) {
    lines.push('Failures:');
    for (const f of result.failures) {
      lines.push(`  * ${f}`);
    }
  }

  if (Array.isArray(result.warnings) && result.warnings.length > 0) {
    lines.push('Warnings:');
    for (const w of result.warnings) {
      lines.push(`  ! ${w}`);
    }
  }

  return lines.join('\n');
}
