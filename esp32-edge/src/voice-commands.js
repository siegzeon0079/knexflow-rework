/**
 * K'NEX Flow — ESP-SR (WakeNet9 + MultiNet6) Offline Voice Command Controller
 * Enforces wake-word gating, confidence thresholds, un-waked emergency stop priority,
 * and bounded deadman motion leases emitting 64-byte K'NEX HID reports.
 */

import {
  buildBeaconReport,
  buildMotorReport,
  buildStopProgramReport,
  formatBridgeTxLine,
  normalizeMotorInvert,
} from './knex-hid-packets.js';

export const VOICE_PHRASE_MAP = Object.freeze({
  go: { commandId: 1, intent: 'forward' },
  forward: { commandId: 2, intent: 'forward' },
  'move forward': { commandId: 3, intent: 'forward' },
  reverse: { commandId: 4, intent: 'reverse' },
  'move back': { commandId: 5, intent: 'reverse' },
  'turn left': { commandId: 6, intent: 'turn_left' },
  'turn right': { commandId: 7, intent: 'turn_right' },
  faster: { commandId: 8, intent: 'faster' },
  'speed up': { commandId: 9, intent: 'faster' },
  slower: { commandId: 10, intent: 'slower' },
  'slow down': { commandId: 11, intent: 'slower' },
  stop: { commandId: 12, intent: 'stop' },
  halt: { commandId: 13, intent: 'stop' },
  'emergency stop': { commandId: 14, intent: 'stop' },
  'beacon green': { commandId: 15, intent: 'beacon', color: 'green' },
  'beacon yellow': { commandId: 16, intent: 'beacon', color: 'yellow' },
  'beacon red': { commandId: 17, intent: 'beacon', color: 'red' },
  'beacon off': { commandId: 18, intent: 'beacon', color: 'off' },
});

export const MULTINET6_COMMANDS_TABLE = Object.freeze(
  Object.entries(VOICE_PHRASE_MAP)
    .map(([phrase, spec]) => Object.freeze({ phrase, ...spec }))
    .sort((a, b) => a.commandId - b.commandId),
);

export function formatMultiNetCommandsCsv() {
  return MULTINET6_COMMANDS_TABLE
    .map((entry) => `${entry.commandId},${entry.phrase}`)
    .join('\n');
}

export function normalizeVoicePhrase(phrase) {
  const cleaned = String(phrase || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  const exact = VOICE_PHRASE_MAP[cleaned];
  if (exact) {
    return { phrase: cleaned, ...exact };
  }
  // Substring priority match (check stop first for safety)
  if (/\b(emergency stop|stop|halt)\b/.test(cleaned)) {
    return { phrase: 'stop', ...VOICE_PHRASE_MAP.stop };
  }
  for (const [key, spec] of Object.entries(VOICE_PHRASE_MAP)) {
    if (cleaned.includes(key)) {
      return { phrase: key, ...spec };
    }
  }
  return null;
}

export class VoiceCommandController {
  constructor(options = {}) {
    this.wakeWindowMs = Number(options.wakeWindowMs ?? 6000);
    this.linearLeaseMs = Number(options.linearLeaseMs ?? 2000);
    this.turnLeaseMs = Number(options.turnLeaseMs ?? 900);
    this.minConfidence = Number(options.minConfidence ?? 0.65);
    this.stopMinConfidence = Number(options.stopMinConfidence ?? 0.45);
    this.motorNoiseConfidenceBoost = Number(options.motorNoiseConfidenceBoost ?? 0.08);
    this.allowUnwakedStop = options.allowUnwakedStop !== false;
    this.defaultSpeed = Number(options.defaultSpeed ?? 40);
    this.speedStep = Number(options.speedStep ?? 15);
    this.leftPort = String(options.leftPort ?? 'A').toUpperCase();
    this.rightPort = String(options.rightPort ?? 'D').toUpperCase();
    this.invertMotors = normalizeMotorInvert(options.invertMotors);

    this.state = 'SLEEPING';
    this.wakeName = null;
    this.wakeExpiresAt = 0;
    this.leaseExpiresAt = 0;
    this.activeMotionIntent = null;
    this.currentSpeed = this.defaultSpeed;
  }

  setMotorInvert(invert = {}) {
    this.invertMotors = normalizeMotorInvert(invert);
    return this.invertMotors;
  }

  _buildMotors(leftSpeed, rightSpeed) {
    const motors = { A: 0, B: 0, C: 0, D: 0 };
    motors[this.leftPort] = leftSpeed;
    motors[this.rightPort] = rightSpeed;
    return motors;
  }

  _emitMotion(intent, nowMs) {
    let left = 0;
    let right = 0;
    let leaseDuration = this.linearLeaseMs;

    if (intent === 'forward') {
      left = this.currentSpeed;
      right = this.currentSpeed;
    } else if (intent === 'reverse') {
      left = -this.currentSpeed;
      right = -this.currentSpeed;
    } else if (intent === 'turn_left') {
      left = -this.currentSpeed;
      right = this.currentSpeed;
      leaseDuration = this.turnLeaseMs;
    } else if (intent === 'turn_right') {
      left = this.currentSpeed;
      right = -this.currentSpeed;
      leaseDuration = this.turnLeaseMs;
    }

    this.activeMotionIntent = intent;
    this.leaseExpiresAt = nowMs + leaseDuration;
    const report = buildMotorReport(this._buildMotors(left, right), { invert: this.invertMotors });
    return {
      reports: [report],
      txLines: [formatBridgeTxLine(report)],
      leaseExpiresAt: this.leaseExpiresAt,
    };
  }

  onWakeWord(nowMs, wakeName = 'hi_esp') {
    this.state = 'AWAKE';
    this.wakeName = wakeName;
    this.wakeExpiresAt = nowMs + this.wakeWindowMs;
    return {
      status: 'AWAKE',
      wakeName,
      wakeExpiresAt: this.wakeExpiresAt,
    };
  }

  onCommand({ phrase, confidence = 1.0, nowMs = Date.now(), motorsActive = false }) {
    this.tick(nowMs);
    const parsed = normalizeVoicePhrase(phrase);
    if (!parsed) {
      return { accepted: false, status: 'UNKNOWN_PHRASE', reports: [], txLines: [] };
    }

    const conf = Number(confidence);
    if (parsed.intent === 'stop') {
      if (conf < this.stopMinConfidence) {
        return { accepted: false, status: 'LOW_CONFIDENCE', intent: 'stop', reports: [], txLines: [] };
      }
      if (this.state !== 'AWAKE' && !this.allowUnwakedStop) {
        return { accepted: false, status: 'IGNORED_SLEEPING', intent: 'stop', reports: [], txLines: [] };
      }
      this.activeMotionIntent = null;
      this.leaseExpiresAt = 0;
      const stopCp = buildStopProgramReport();
      const zeroMotors = buildMotorReport({ A: 0, B: 0, C: 0, D: 0 });
      return {
        accepted: true,
        status: 'EMERGENCY_STOP',
        intent: 'stop',
        commandId: parsed.commandId,
        reports: [stopCp, zeroMotors],
        txLines: [formatBridgeTxLine(stopCp), formatBridgeTxLine(zeroMotors)],
      };
    }

    if (this.state !== 'AWAKE') {
      return { accepted: false, status: 'IGNORED_SLEEPING', intent: parsed.intent, reports: [], txLines: [] };
    }
    const effectiveMinConfidence = (this.activeMotionIntent !== null || Boolean(motorsActive))
      ? Math.min(0.95, this.minConfidence + this.motorNoiseConfidenceBoost)
      : this.minConfidence;
    if (conf < effectiveMinConfidence) {
      return { accepted: false, status: 'LOW_CONFIDENCE', intent: parsed.intent, reports: [], txLines: [] };
    }

    this.wakeExpiresAt = nowMs + this.wakeWindowMs;

    if (parsed.intent === 'beacon') {
      const report = buildBeaconReport(parsed.color);
      return {
        accepted: true,
        status: 'BEACON_UPDATED',
        intent: 'beacon',
        color: parsed.color,
        commandId: parsed.commandId,
        reports: [report],
        txLines: [formatBridgeTxLine(report)],
      };
    }

    if (parsed.intent === 'faster' || parsed.intent === 'slower') {
      const delta = parsed.intent === 'faster' ? this.speedStep : -this.speedStep;
      this.currentSpeed = Math.max(15, Math.min(100, this.currentSpeed + delta));
      if (this.activeMotionIntent) {
        const motion = this._emitMotion(this.activeMotionIntent, nowMs);
        return {
          accepted: true,
          status: 'SPEED_ADJUSTED',
          intent: parsed.intent,
          currentSpeed: this.currentSpeed,
          commandId: parsed.commandId,
          ...motion,
        };
      }
      return {
        accepted: true,
        status: 'SPEED_ADJUSTED',
        intent: parsed.intent,
        currentSpeed: this.currentSpeed,
        commandId: parsed.commandId,
        reports: [],
        txLines: [],
      };
    }

    const motion = this._emitMotion(parsed.intent, nowMs);
    return {
      accepted: true,
      status: 'MOTION_ACTIVE',
      intent: parsed.intent,
      currentSpeed: this.currentSpeed,
      commandId: parsed.commandId,
      ...motion,
    };
  }

  tick(nowMs) {
    const events = [];
    if (this.activeMotionIntent && nowMs >= this.leaseExpiresAt) {
      this.activeMotionIntent = null;
      this.leaseExpiresAt = 0;
      const zeroMotors = buildMotorReport({ A: 0, B: 0, C: 0, D: 0 });
      events.push({
        status: 'LEASE_EXPIRED_STOP',
        reports: [zeroMotors],
        txLines: [formatBridgeTxLine(zeroMotors)],
      });
    }
    if (this.state === 'AWAKE' && nowMs >= this.wakeExpiresAt) {
      this.state = 'SLEEPING';
      this.wakeExpiresAt = 0;
      events.push({
        status: 'WAKE_WINDOW_EXPIRED',
        reports: [],
        txLines: [],
      });
    }
    return events;
  }
}
