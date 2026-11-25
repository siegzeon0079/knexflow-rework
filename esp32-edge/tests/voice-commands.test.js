import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MULTINET6_COMMANDS_TABLE,
  VoiceCommandController,
  formatMultiNetCommandsCsv,
  normalizeVoicePhrase,
} from '../src/voice-commands.js';

test('normalizeVoicePhrase maps MultiNet phrases and handles punctuation/noise', () => {
  assert.equal(normalizeVoicePhrase('Turn Left!').intent, 'turn_left');
  assert.equal(normalizeVoicePhrase('  "EMERGENCY STOP" ').intent, 'stop');
  assert.equal(normalizeVoicePhrase('beacon green').color, 'green');
  assert.equal(normalizeVoicePhrase('unknown gibberish'), null);
});

test('VoiceCommandController enforces wake window and confidence, while allowing un-waked stop', () => {
  const ctrl = new VoiceCommandController({
    wakeWindowMs: 5000,
    linearLeaseMs: 1500,
    turnLeaseMs: 800,
    minConfidence: 0.65,
    stopMinConfidence: 0.45,
    defaultSpeed: 40,
  });

  // Ignored while sleeping
  const asleepGo = ctrl.onCommand({ phrase: 'go', confidence: 0.95, nowMs: 100 });
  assert.equal(asleepGo.accepted, false);
  assert.equal(asleepGo.status, 'IGNORED_SLEEPING');

  // Un-waked stop MUST still succeed and emit CB + zero II
  const unwakedStop = ctrl.onCommand({ phrase: 'stop', confidence: 0.6, nowMs: 150 });
  assert.equal(unwakedStop.accepted, true);
  assert.equal(unwakedStop.status, 'EMERGENCY_STOP');
  assert.equal(unwakedStop.reports.length, 2);
  assert.equal(unwakedStop.reports[0][0], 0x43); // 'C'
  assert.equal(unwakedStop.reports[0][1], 0x42); // 'B'
  assert.equal(unwakedStop.reports[1][0], 0x49); // 'I'
  assert.equal(unwakedStop.reports[1][1], 0x49); // 'I'

  // Wake word opens window; low confidence motion rejected
  ctrl.onWakeWord(1000);
  const lowConf = ctrl.onCommand({ phrase: 'go', confidence: 0.4, nowMs: 1100 });
  assert.equal(lowConf.accepted, false);
  assert.equal(lowConf.status, 'LOW_CONFIDENCE');

  // Valid forward motion creates bounded lease
  const goRes = ctrl.onCommand({ phrase: 'go', confidence: 0.9, nowMs: 1200 });
  assert.equal(goRes.accepted, true);
  assert.equal(goRes.status, 'MOTION_ACTIVE');
  assert.equal(goRes.reports[0][7], 40); // Port A signed speed
  assert.equal(goRes.reports[0][25], 40); // Port D signed speed

  // Faster command updates active motion speed
  const fasterRes = ctrl.onCommand({ phrase: 'faster', confidence: 0.9, nowMs: 1400 });
  assert.equal(fasterRes.currentSpeed, 55);
  assert.equal(fasterRes.reports[0][7], 55);

  // Deadman lease expiry automatically emits zero-speed 'II'
  const preExpiry = ctrl.tick(2000);
  assert.equal(preExpiry.length, 0);

  const expired = ctrl.tick(2950);
  assert.ok(expired.some((e) => e.status === 'LEASE_EXPIRED_STOP'));
  const stopEvent = expired.find((e) => e.status === 'LEASE_EXPIRED_STOP');
  assert.equal(stopEvent.reports[0][7], 0);
  assert.equal(stopEvent.reports[0][25], 0);
});

test('formatMultiNetCommandsCsv exports 18 ordered MultiNet6 commands', () => {
  assert.equal(MULTINET6_COMMANDS_TABLE.length, 18);
  const csv = formatMultiNetCommandsCsv();
  const lines = csv.split('\n');
  assert.equal(lines.length, 18);
  assert.equal(lines[0], '1,go');
  assert.equal(lines[11], '12,stop');
  assert.equal(lines[17], '18,beacon off');
});

test('VoiceCommandController raises non-stop threshold under active motor noise while keeping stop at 0.45', () => {
  const ctrl = new VoiceCommandController({
    wakeWindowMs: 5000,
    linearLeaseMs: 2000,
    minConfidence: 0.65,
    stopMinConfidence: 0.45,
    motorNoiseConfidenceBoost: 0.08,
  });

  ctrl.onWakeWord(1000);
  // Motors active via explicit flag: 0.68 (< 0.73) is rejected
  const noisyFlagTurn = ctrl.onCommand({
    phrase: 'turn left',
    confidence: 0.68,
    nowMs: 1100,
    motorsActive: true,
  });
  assert.equal(noisyFlagTurn.accepted, false);
  assert.equal(noisyFlagTurn.status, 'LOW_CONFIDENCE');

  // Start real motion with high confidence
  const goRes = ctrl.onCommand({ phrase: 'go', confidence: 0.85, nowMs: 1200 });
  assert.equal(goRes.accepted, true);
  assert.equal(ctrl.activeMotionIntent, 'forward');

  // While activeMotionIntent is active, 0.68 turn left is rejected
  const noisyActiveTurn = ctrl.onCommand({
    phrase: 'turn left',
    confidence: 0.68,
    nowMs: 1300,
  });
  assert.equal(noisyActiveTurn.accepted, false);
  assert.equal(noisyActiveTurn.status, 'LOW_CONFIDENCE');

  // High confidence 0.75 passes under motor noise
  const strongTurn = ctrl.onCommand({
    phrase: 'turn left',
    confidence: 0.75,
    nowMs: 1400,
  });
  assert.equal(strongTurn.accepted, true);

  // Un-waked stop at 0.50 still succeeds even with motorsActive: true
  ctrl.tick(7000); // expire wake window
  assert.equal(ctrl.state, 'SLEEPING');
  const emergencyStop = ctrl.onCommand({
    phrase: 'stop',
    confidence: 0.50,
    nowMs: 7100,
    motorsActive: true,
  });
  assert.equal(emergencyStop.accepted, true);
  assert.equal(emergencyStop.status, 'EMERGENCY_STOP');
});

test('VoiceCommandController.setMotorInvert flips inverted ports on forward and keeps stop at zero', () => {
  const ctrl = new VoiceCommandController({
    wakeWindowMs: 5000,
    linearLeaseMs: 1500,
    defaultSpeed: 40,
  });

  ctrl.setMotorInvert({ A: true, B: false, C: false, D: false });
  ctrl.onWakeWord(100);
  const fwd = ctrl.onCommand({ phrase: 'forward', confidence: 0.9, nowMs: 200 });
  assert.equal(fwd.accepted, true);

  const forwardPkt = fwd.reports.at(-1);
  assert.equal(forwardPkt[7], (-40) & 0xff);
  assert.equal(forwardPkt[25], 40);

  const stopRes = ctrl.onCommand({ phrase: 'stop', confidence: 0.9, nowMs: 300 });
  assert.equal(stopRes.accepted, true);
  const stopPkt = stopRes.reports.at(-1);
  assert.deepEqual([stopPkt[7], stopPkt[13], stopPkt[19], stopPkt[25]], [0, 0, 0, 0]);
});
