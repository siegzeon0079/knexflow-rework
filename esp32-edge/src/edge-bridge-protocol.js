/**
 * ASCII command parser and status line formatter for the ESP32-S3 Edge USB-CDC
 * serial bridge protocol.
 */

export const EDGE_MODES = Object.freeze(['OFF', 'BLOB', 'LINE', 'BBOX']);

export const EDGE_COLORS = Object.freeze(['RED', 'GREEN', 'BLUE', 'YELLOW', 'ORANGE']);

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
  return `STATUS arm=${t.armed ? 1 : 0} mode=${String(t.mode ?? 'OFF').toUpperCase()} color=${String(t.color ?? 'red').toLowerCase()} sram_free_kb=${Number(t.sramFreeKb ?? 0)} fps=${Number(t.fps ?? 0)} usb_ok=${t.usbOk ? 1 : 0}`;
}
