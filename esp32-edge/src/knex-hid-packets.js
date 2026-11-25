/**
 * K'NEX Flow — ESP32-S3 Edge Co-Processor 64-Byte HID Report Builders
 * Matches js/protocol-knex.js byte-for-byte ('II', 'IJ', 'CB').
 */

export const KNEX_REPORT_SIZE = 64;

const MOTOR_PORTS = ['A', 'B', 'C', 'D'];

export const TRILED_WIRE_CODES = Object.freeze({
  off: 0,
  black: 0,
  green: 1,
  red: 2,
  yellow: 4,
});

function clampSignedSpeed(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    throw new TypeError(`Motor speed must be a finite number, got ${value}`);
  }
  const rounded = Math.max(-100, Math.min(100, Math.round(n)));
  return rounded === 0 ? 0 : rounded;
}

export function normalizeMotorInvert(invert = {}) {
  const out = { A: false, B: false, C: false, D: false };
  if (typeof invert === 'string') {
    const clean = invert.trim();
    if (/^[01]{4}$/.test(clean)) {
      for (let i = 0; i < MOTOR_PORTS.length; i++) {
        out[MOTOR_PORTS[i]] = clean[i] === '1';
      }
      return out;
    }
  }
  if (typeof invert === 'number' && Number.isInteger(invert)) {
    for (let i = 0; i < MOTOR_PORTS.length; i++) {
      out[MOTOR_PORTS[i]] = Boolean((invert >> i) & 1);
    }
    return out;
  }
  if (invert && typeof invert === 'object') {
    for (const port of MOTOR_PORTS) {
      out[port] = Boolean(invert[port]);
    }
  }
  return out;
}

export function formatMotorInvertMask(invert = {}) {
  const norm = normalizeMotorInvert(invert);
  return MOTOR_PORTS.map((port) => (norm[port] ? '1' : '0')).join('');
}

export function parseMotorInvertMask(raw) {
  const clean = String(raw ?? '').trim();
  if (!/^[01]{4}$/.test(clean)) return null;
  const invert = normalizeMotorInvert(clean);
  let bitmask = 0;
  for (let i = 0; i < MOTOR_PORTS.length; i++) {
    if (invert[MOTOR_PORTS[i]]) bitmask |= (1 << i);
  }
  return { ...invert, bitmask, mask: clean };
}

export function applyMotorInvert(motors = {}, invert = null) {
  const norm = normalizeMotorInvert(invert);
  const out = { A: 0, B: 0, C: 0, D: 0 };
  for (const port of MOTOR_PORTS) {
    const raw = resolveChannelSpeed(motors[port], port);
    const flipped = norm[port] && raw !== 0 ? -raw : raw;
    out[port] = flipped === 0 ? 0 : flipped;
  }
  return out;
}

function resolveChannelSpeed(entry, port) {
  if (entry === undefined || entry === null) {
    return 0;
  }
  if (typeof entry === 'number') {
    return clampSignedSpeed(entry);
  }
  if (typeof entry === 'object' && !Array.isArray(entry)) {
    const dir = String(entry.dir ?? 'stop').toLowerCase();
    const mag = Number(entry.speed ?? 0);
    if (!Number.isFinite(mag) || mag < 0 || mag > 100) {
      throw new RangeError(`Motor ${port} speed must be between 0 and 100.`);
    }
    if (dir === 'fwd') return Math.round(mag);
    if (dir === 'rev') return -Math.round(mag);
    if (dir === 'stop' || dir === 'coast') return 0;
    throw new RangeError(`Motor ${port} direction must be fwd, rev, stop, or coast.`);
  }
  throw new TypeError(`Motor ${port} command must be a signed number or { dir, speed } object.`);
}

/**
 * Build 64-byte SET_MOTOR ('II' = 0x49 0x49) report.
 * Channel layout: 4 x 6 bytes starting at offset 2:
 *   [action=1, float32BE(0.0), signedInt8(speed)]
 */
export function buildMotorReport(motors = {}, options = {}) {
  if (!motors || typeof motors !== 'object' || Array.isArray(motors)) {
    throw new TypeError('Motor commands must be an object keyed by A, B, C, and D.');
  }
  const invert = options && options.invert ? normalizeMotorInvert(options.invert) : null;
  const report = new Uint8Array(KNEX_REPORT_SIZE);
  report[0] = 0x49; // 'I'
  report[1] = 0x49; // 'I'
  const view = new DataView(report.buffer);

  for (let i = 0; i < MOTOR_PORTS.length; i++) {
    const port = MOTOR_PORTS[i];
    let signedSpeed = resolveChannelSpeed(motors[port], port);
    if (invert && invert[port] && signedSpeed !== 0) {
      signedSpeed = -signedSpeed;
    }
    const offset = 2 + i * 6;
    report[offset] = 1; // Indefinite action; speed 0 actively stops
    view.setFloat32(offset + 1, 0, false);
    report[offset + 5] = signedSpeed & 0xFF;
  }
  return report;
}

/**
 * Build 64-byte CP_Stop ('CB' = 0x43 0x42) report.
 */
export function buildStopProgramReport() {
  const report = new Uint8Array(KNEX_REPORT_SIZE);
  report[0] = 0x43; // 'C'
  report[1] = 0x42; // 'B'
  return report;
}

/**
 * Build 64-byte TriLED Output ('IJ' = 0x49 0x4A) beacon report driving both outputs 0 & 1.
 */
export function buildBeaconReport(color = 'off') {
  const key = String(color).trim().toLowerCase();
  const aliasMap = { ok: 'green', caution: 'yellow', alert: 'red' };
  const resolved = aliasMap[key] || key;
  if (!(resolved in TRILED_WIRE_CODES)) {
    throw new RangeError(`Unsupported beacon color "${color}". Expected green, yellow, red, off, or black.`);
  }
  const wire = TRILED_WIRE_CODES[resolved];
  const report = new Uint8Array(KNEX_REPORT_SIZE);
  report[0] = 0x49; // 'I'
  report[1] = 0x4A; // 'J'
  report[2] = 1;
  report[3] = wire;
  report[4] = 1;
  report[5] = wire;
  return report;
}

/**
 * Format a 64-byte HID report for the ESP32 UART/WS/BLE bridge ('TX ...' or compact 'TXN ...').
 */
export function formatBridgeTxLine(report, compact = false) {
  if (!(report instanceof Uint8Array) || report.length !== KNEX_REPORT_SIZE) {
    throw new TypeError(`Report must be a ${KNEX_REPORT_SIZE}-byte Uint8Array.`);
  }
  let end = report.length;
  if (compact) {
    while (end > 2 && report[end - 1] === 0) {
      end--;
    }
  }
  let hex = '';
  for (let i = 0; i < end; i++) {
    hex += report[i].toString(16).toUpperCase().padStart(2, '0');
  }
  return `${compact ? 'TXN' : 'TX'} ${hex}`;
}
