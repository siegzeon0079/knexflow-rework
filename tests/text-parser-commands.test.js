const test = require('node:test');
const assert = require('node:assert/strict');

const KnexTextParserCommands = require('../js/text-parser-commands.js');

const helpers = {
  evaluateExpression(expr) {
    const num = Number(String(expr).trim());
    return Number.isFinite(num) ? num : null;
  },
  normalizeExpression(expr) {
    return String(expr).trim();
  },
  fail(message, lineNum) {
    throw new Error(`Line ${lineNum}: ${message}`);
  }
};

test('KnexTextParserCommands parses motor, coordinated pair, and drivetrain commands', () => {
  const pair = KnexTextParserCommands.tryParseCommand(
    'motors A forward 60 and B reverse 45 for 2.5 rotations',
    'motors A forward 60 and B reverse 45 for 2.5 rotations',
    3,
    helpers
  );
  assert.equal(pair.type, 'motor-pair');
  assert.equal(pair.action, 'rotations');
  assert.equal(pair.rotations, 2.5);
  assert.equal(pair.motors[0].motor, 'A');
  assert.equal(pair.motors[1].direction, 'rev');

  const dt = KnexTextParserCommands.tryParseCommand(
    'drivetrain left=C right=D wheel_diameter=62 track_width=140',
    'drivetrain left=C right=D wheel_diameter=62 track_width=140',
    4,
    helpers
  );
  assert.deepEqual(dt, {
    type: 'drivetrain-config',
    left: 'C',
    right: 'D',
    wheelDiameter: 62,
    trackWidth: 140
  });

  const drive = KnexTextParserCommands.tryParseCommand(
    'drive forward 30 cm at 50',
    'drive forward 30 cm at 50',
    5,
    helpers
  );
  assert.deepEqual(drive, {
    type: 'drive-distance',
    direction: 'forward',
    distance: 30,
    unit: 'cm',
    speed: 50
  });
});

test('KnexTextParserCommands parses audio, wait, stop, and output commands', () => {
  const cue = KnexTextParserCommands.tryParseCommand('play cue fanfare nowait at 80%', 'play cue fanfare nowait at 80%', 1, helpers);
  assert.deepEqual(cue, { type: 'audio-cue', cue: 'fanfare', wait: false, volume: 80 });

  const say = KnexTextParserCommands.tryParseCommand('say "Ready" wait at 75%', 'say "Ready" wait at 75%', 2, helpers);
  assert.deepEqual(say, { type: 'voice-say', prompt: 'ready', wait: true, volume: 75 });

  const led = KnexTextParserCommands.tryParseCommand('led output 1 green', 'led output 1 green', 3, helpers);
  assert.deepEqual(led, { type: 'output', output: 0, value: 'green' });

  const wait = KnexTextParserCommands.tryParseCommand('wait 1.5', 'wait 1.5', 4, helpers);
  assert.deepEqual(wait, { type: 'wait', seconds: 1.5 });
});

test('KnexTextParserCommands parses display commands and returns null for control-flow lines', () => {
  const img = KnexTextParserCommands.tryParseCommand('display image happy', 'display image happy', 1, helpers);
  assert.deepEqual(img, { type: 'display-image', imageIndex: '9' });

  const line = KnexTextParserCommands.tryParseCommand('display line 2 "Dist={dist}"', 'display line 2 "Dist={dist}"', 2, helpers);
  assert.deepEqual(line, { type: 'display-text', line: 1, text: 'Dist={dist}' });

  const nonLeaf = KnexTextParserCommands.tryParseCommand('if distance 1 < 20:', 'if distance 1 < 20:', 3, helpers);
  assert.equal(nonLeaf, null);
});
