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
  return Math.max(-100, Math.min(100, Math.round(n)));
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
export function buildMotorReport(motors = {}) {
  if (!motors || typeof motors !== 'object' || Array.isArray(motors)) {
    throw new TypeError('Motor commands must be an object keyed by A, B, C, and D.');
  }
  const report = new Uint8Array(KNEX_REPORT_SIZE);
  report[0] = 0x49; // 'I'
  report[1] = 0x49; // 'I'
  const view = new DataView(report.buffer);

  for (let i = 0; i < MOTOR_PORTS.length; i++) {
    const port = MOTOR_PORTS[i];
    const signedSpeed = resolveChannelSpeed(motors[port], port);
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
