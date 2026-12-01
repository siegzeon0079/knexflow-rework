/**
 * ASCII command parser and status line formatter for the ESP32-S3 Edge USB-CDC
 * serial bridge protocol.
 */

export const EDGE_MODES = Object.freeze(['OFF', 'BLOB', 'LINE', 'BBOX']);

export const EDGE_TRACK_BEHAVIORS = Object.freeze(['CHASE', 'TURRET']);

export const EDGE_COLORS = Object.freeze(['RED', 'GREEN', 'BLUE', 'YELLOW', 'ORANGE']);

export const SR_STATES = Object.freeze([
  'disabled',
  'ok',
  'model_missing',
  'i2s_failed',
  'afe_failed',
  'mn_failed',
  'sram_low',
]);

const HEX_PAYLOAD_RE = /^[0-9A-Fa-f]{2,128}$/;

/**
 * Parse a single ASCII command line sent over the USB-CDC bridge.
 *
 * @param {string} line
 * @returns {{ valid: true, type: string, [key: string]: unknown } | { valid: false, reason: string }}
 */
export function parseEdgeAsciiCommand(line) {
  const trimmed = String(line ?? '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Empty command.' };
  }

  const tokens = trimmed.split(/\s+/);
  const cmd = tokens[0].toUpperCase();
  const args = tokens.slice(1);

  switch (cmd) {
    case 'PING':
    case 'STATUS': {
      if (args.length !== 0) {
        return { valid: false, reason: `${cmd} takes no arguments.` };
      }
      return { valid: true, type: cmd };
    }

    case 'EDGE_ARM': {
      if (args.length !== 1) {
        return { valid: false, reason: 'EDGE_ARM requires exactly 1 argument (0 or 1).' };
      }
      const arg = args[0];
      if (arg !== '0' && arg !== '1') {
        return { valid: false, reason: `Invalid EDGE_ARM value: ${arg}` };
      }
      return { valid: true, type: 'EDGE_ARM', armed: arg === '1' };
    }

    case 'EDGE_MODE': {
      if (args.length !== 1) {
        return { valid: false, reason: 'EDGE_MODE requires exactly 1 argument.' };
      }
      const upperArg = args[0].toUpperCase();
      if (!EDGE_MODES.includes(upperArg)) {
        return { valid: false, reason: `Unsupported EDGE_MODE: ${args[0]}` };
      }
      return { valid: true, type: 'EDGE_MODE', mode: upperArg };
    }

    case 'EDGE_COLOR': {
      if (args.length !== 1) {
        return { valid: false, reason: 'EDGE_COLOR requires exactly 1 argument.' };
      }
      const upperArg = args[0].toUpperCase();
      if (!EDGE_COLORS.includes(upperArg)) {
        return { valid: false, reason: `Unsupported EDGE_COLOR: ${args[0]}` };
      }
      return { valid: true, type: 'EDGE_COLOR', color: args[0].toLowerCase() };
    }

    case 'EDGE_INVERT': {
      if (args.length !== 1) {
        return { valid: false, reason: 'EDGE_INVERT requires exactly 1 argument (4-bit mask e.g. 1001).' };
      }
      const mask = args[0];
      if (!/^[01]{4}$/.test(mask)) {
        return { valid: false, reason: `Invalid EDGE_INVERT mask: ${mask}` };
      }
      const invert = {
        A: mask[0] === '1',
        B: mask[1] === '1',
        C: mask[2] === '1',
        D: mask[3] === '1',
      };
      const bitmask = (invert.A ? 1 : 0) | (invert.B ? 2 : 0) | (invert.C ? 4 : 0) | (invert.D ? 8 : 0);
      return { valid: true, type: 'EDGE_INVERT', mask, bitmask, invert };
    }

    case 'EDGE_TRACK': {
      if (args.length !== 1) {
        return { valid: false, reason: 'EDGE_TRACK requires exactly 1 argument (CHASE or TURRET).' };
      }
      const upperArg = args[0].toUpperCase();
      if (!EDGE_TRACK_BEHAVIORS.includes(upperArg)) {
        return { valid: false, reason: `Unsupported EDGE_TRACK: ${args[0]}` };
      }
      return { valid: true, type: 'EDGE_TRACK', behavior: upperArg.toLowerCase() };
    }

    case 'TX':
    case 'TXN': {
      if (args.length !== 1) {
        return { valid: false, reason: `${cmd} requires exactly 1 hex argument.` };
      }
      const arg = args[0];
      if (!HEX_PAYLOAD_RE.test(arg) || arg.length % 2 !== 0) {
        return {
          valid: false,
          reason: `${cmd} payload must be 2-128 even-length hex characters.`,
        };
      }
      return {
        valid: true,
        type: cmd,
        hex: arg.toUpperCase(),
        byteCount: arg.length / 2,
      };
    }

    case 'WIFI': {
      if (args.length !== 2) {
        return { valid: false, reason: 'WIFI requires exactly 2 arguments (ssid and password).' };
      }
      return {
        valid: true,
        type: 'WIFI',
        ssid: args[0],
        password: args[1],
      };
    }

    case 'AP': {
      if (args.length !== 1) {
        return { valid: false, reason: 'AP requires exactly 1 argument (ON or OFF).' };
      }
      const upperArg = args[0].toUpperCase();
      if (upperArg !== 'ON' && upperArg !== 'OFF') {
        return { valid: false, reason: `Unsupported AP argument: ${args[0]}` };
      }
      return {
        valid: true,
        type: 'AP',
        enabled: upperArg === 'ON',
      };
    }

    default:
      return { valid: false, reason: `Unknown command: ${cmd}` };
  }
}

/**
 * Format edge telemetry into a single clean ASCII STATUS line (no CR/LF).
 *
 * @param {object} [telemetry]
 * @returns {string}
 */
export function formatEdgeStatusLine(telemetry = {}) {
  const t = telemetry ?? {};
  let line = `STATUS arm=${t.armed ? 1 : 0} mode=${String(t.mode ?? 'OFF').toUpperCase()} color=${String(t.color ?? 'red').toLowerCase()} sram_free_kb=${Number(t.sramFreeKb ?? 0)} fps=${Number(t.fps ?? 0)} usb_ok=${t.usbOk ? 1 : 0}`;
  if (t.track !== undefined && t.track !== null) {
    line += ` track=${String(t.track).toUpperCase()}`;
  }
  if (t.invert !== undefined && t.invert !== null) {
    line += ` invert=${String(t.invert)}`;
  }
  return line;
}

const SRSTAT_REQUIRED_FIELDS = Object.freeze([
  'state',
  'wake',
  'cmds',
  'last_id',
  'last_conf',
  'stop_lat_ms',
  'sram_min_kb',
  'i2s_err',
  'drops',
]);

function parseStrictInt(raw, allowNegative = false) {
  const re = allowNegative ? /^-?\d+$/ : /^\d+$/;
  if (!re.test(raw)) return null;
  const val = Number(raw);
  return Number.isSafeInteger(val) ? val : null;
}

/**
 * Parse a firmware SRSTAT telemetry line into a structured status object.
 *
 * @param {string} line
 * @returns {{ valid: true, state: string, wake: number, cmds: number, lastId: number, lastConf: number, stopLatMs: number, sramMinKb: number, i2sErr: number, drops: number } | { valid: false, reason: string }}
 */
export function parseSrStatusLine(line) {
  const trimmed = String(line ?? '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Empty SRSTAT line.' };
  }

  const tokens = trimmed.split(/\s+/);
  if (tokens[0] !== 'SRSTAT') {
    return { valid: false, reason: `Expected SRSTAT prefix, got: ${tokens[0]}` };
  }

  const kv = new Map();
  for (const token of tokens.slice(1)) {
    const eqIdx = token.indexOf('=');
    if (eqIdx <= 0 || eqIdx === token.length - 1) {
      return { valid: false, reason: `Malformed SRSTAT token: ${token}` };
    }
    const key = token.slice(0, eqIdx);
    const val = token.slice(eqIdx + 1);
    if (kv.has(key)) {
      return { valid: false, reason: `Duplicate SRSTAT field: ${key}` };
    }
    kv.set(key, val);
  }

  for (const field of SRSTAT_REQUIRED_FIELDS) {
    if (!kv.has(field)) {
      return { valid: false, reason: `Missing required SRSTAT field: ${field}` };
    }
  }

  const state = kv.get('state');
  if (!SR_STATES.includes(state)) {
    return { valid: false, reason: `Unknown SRSTAT state: ${state}` };
  }

  const wake = parseStrictInt(kv.get('wake'));
  const cmds = parseStrictInt(kv.get('cmds'));
  const lastId = parseStrictInt(kv.get('last_id'), true);
  const stopLatMs = parseStrictInt(kv.get('stop_lat_ms'));
  const sramMinKb = parseStrictInt(kv.get('sram_min_kb'));
  const i2sErr = parseStrictInt(kv.get('i2s_err'));
  const drops = parseStrictInt(kv.get('drops'));

  if (
    wake === null ||
    cmds === null ||
    lastId === null ||
    stopLatMs === null ||
    sramMinKb === null ||
    i2sErr === null ||
    drops === null
  ) {
    return { valid: false, reason: 'Invalid integer value in SRSTAT line.' };
  }

  const rawConf = kv.get('last_conf');
  if (!/^-?\d+(?:\.\d+)?$/.test(rawConf)) {
    return { valid: false, reason: `Invalid last_conf value: ${rawConf}` };
  }
  const lastConf = Number(rawConf);
  if (!Number.isFinite(lastConf)) {
    return { valid: false, reason: `Non-finite last_conf value: ${rawConf}` };
  }

  return {
    valid: true,
    state,
    wake,
    cmds,
    lastId,
    lastConf,
    stopLatMs,
    sramMinKb,
    i2sErr,
    drops,
  };
}

const MJPEGSTAT_REQUIRED_FIELDS = Object.freeze([
  'active',
  'frames',
  'drops',
  'timeouts',
  'clients',
  'port',
]);

/**
 * Parse a firmware MJPEGSTAT telemetry line into a structured status object.
 *
 * @param {string} line
 * @returns {{ valid: true, active: boolean, frames: number, drops: number, timeouts: number, clients: number, port: number } | { valid: false, reason: string }}
 */
export function parseMjpegStatusLine(line) {
  const trimmed = String(line ?? '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Empty MJPEGSTAT line.' };
  }

  const tokens = trimmed.split(/\s+/);
  if (tokens[0] !== 'MJPEGSTAT') {
    return { valid: false, reason: `Expected MJPEGSTAT prefix, got: ${tokens[0]}` };
  }

  const kv = new Map();
  for (const token of tokens.slice(1)) {
    const eqIdx = token.indexOf('=');
    if (eqIdx <= 0 || eqIdx === token.length - 1) {
      return { valid: false, reason: `Malformed MJPEGSTAT token: ${token}` };
    }
    const key = token.slice(0, eqIdx);
    const val = token.slice(eqIdx + 1);
    if (kv.has(key)) {
      return { valid: false, reason: `Duplicate MJPEGSTAT field: ${key}` };
    }
    kv.set(key, val);
  }

  for (const field of MJPEGSTAT_REQUIRED_FIELDS) {
    if (!kv.has(field)) {
      return { valid: false, reason: `Missing required MJPEGSTAT field: ${field}` };
    }
  }

  const activeRaw = kv.get('active');
  if (activeRaw !== '0' && activeRaw !== '1') {
    return { valid: false, reason: `Invalid MJPEGSTAT active value: ${activeRaw}` };
  }

  const frames = parseStrictInt(kv.get('frames'));
  const drops = parseStrictInt(kv.get('drops'));
  const timeouts = parseStrictInt(kv.get('timeouts'));
  const clients = parseStrictInt(kv.get('clients'));
  const port = parseStrictInt(kv.get('port'));

  if (
    frames === null ||
    drops === null ||
    timeouts === null ||
    clients === null ||
    port === null
  ) {
    return { valid: false, reason: 'Invalid integer value in MJPEGSTAT line.' };
  }

  if (port < 1 || port > 65535) {
    return { valid: false, reason: `Out-of-range MJPEGSTAT port: ${port}` };
  }

  return {
    valid: true,
    active: activeRaw === '1',
    frames,
    drops,
    timeouts,
    clients,
    port,
  };
}

const WIFISTAT_REQUIRED_FIELDS = Object.freeze([
  'ap',
  'ssid',
  'ap_ip',
  'sta',
  'sta_ip',
]);

/**
 * Parse a firmware WIFISTAT telemetry line into a structured status object.
 *
 * @param {string} line
 * @returns {{ valid: true, ap: boolean, ssid: string, apIp: string, sta: boolean, staIp: string } | { valid: false, reason: string }}
 */
export function parseWifiStatusLine(line) {
  const trimmed = String(line ?? '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Empty WIFISTAT line.' };
  }

  const tokens = trimmed.split(/\s+/);
  if (tokens[0] !== 'WIFISTAT') {
    return { valid: false, reason: `Expected WIFISTAT prefix, got: ${tokens[0]}` };
  }

  const kv = new Map();
  for (const token of tokens.slice(1)) {
    const eqIdx = token.indexOf('=');
    if (eqIdx <= 0 || eqIdx === token.length - 1) {
      return { valid: false, reason: `Malformed WIFISTAT token: ${token}` };
    }
    const key = token.slice(0, eqIdx);
    const val = token.slice(eqIdx + 1);
    if (kv.has(key)) {
      return { valid: false, reason: `Duplicate WIFISTAT field: ${key}` };
    }
    kv.set(key, val);
  }

  for (const field of WIFISTAT_REQUIRED_FIELDS) {
    if (!kv.has(field)) {
      return { valid: false, reason: `Missing required WIFISTAT field: ${field}` };
    }
  }

  const apRaw = kv.get('ap');
  if (apRaw !== '0' && apRaw !== '1') {
    return { valid: false, reason: `Invalid WIFISTAT ap value: ${apRaw}` };
  }

  const staRaw = kv.get('sta');
  if (staRaw !== '0' && staRaw !== '1') {
    return { valid: false, reason: `Invalid WIFISTAT sta value: ${staRaw}` };
  }

  return {
    valid: true,
    ap: apRaw === '1',
    ssid: kv.get('ssid'),
    apIp: kv.get('ap_ip'),
    sta: staRaw === '1',
    staIp: kv.get('sta_ip'),
  };
}
