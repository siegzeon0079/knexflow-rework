const test = require('node:test');
const assert = require('node:assert/strict');
const KnexTextLexer = require('../js/text-lexer.js');
const KnexTextRuntime = require('../js/text-runtime.js');

test('KnexTextRuntime autocomplete suggestions', () => {
  assert.ok(Array.isArray(KnexTextRuntime.completions));
  assert.ok(KnexTextRuntime.completions.length > 50);

  const motorComps = KnexTextRuntime.getCompletions('motor A');
  assert.ok(motorComps.some(c => c.startsWith('motor A forward')));
  assert.ok(motorComps.some(c => c.startsWith('motor A reverse')));

  const arrayComps = KnexTextRuntime.getCompletions('array');
  assert.ok(arrayComps.includes('array values[4]'));

  const emptyComps = KnexTextRuntime.getCompletions('');
  assert.equal(emptyComps.length, new Set(KnexTextRuntime.completions).size);

  const melodyComps = KnexTextRuntime.getCompletions('play melody');
  assert.ok(melodyComps.length >= 17);
  assert.ok(melodyComps.includes('play melody "zelda_secret"'));
  assert.ok(melodyComps.includes('play melody "megalovania"'));
  assert.ok(melodyComps.includes('play melody "pink_panther"'));
  assert.ok(melodyComps.includes('play melody "happy_birthday"'));
  assert.ok(melodyComps.includes('play melody "axel_f"'));

  const synthComps = KnexTextRuntime.getCompletions('play synth');
  assert.ok(synthComps.length >= 9);
  assert.ok(synthComps.includes('play synth laser'));
  assert.ok(synthComps.includes('play synth explosion'));
  assert.ok(synthComps.includes('play synth robot_chirp'));

  // Unquoted prefix autocomplete matching
  const zeldaMatch = KnexTextRuntime.getCompletions('play melody zelda');
  assert.ok(zeldaMatch.includes('play melody "zelda_secret"'));

  const noMatch = KnexTextRuntime.getCompletions('invalid_command_xyz');
  assert.deepEqual(noMatch, []);
});

test('KnexTextRuntime evaluateRuntimeExpression', () => {
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('5 + 3', {}), 8);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('speed * 2 + 10', { speed: 15 }), 40);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('-count', { count: 7 }), -7);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('(10 - 2) / 2', {}), 4);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('17 % 5', {}), 2);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('speed % 4', { speed: 15 }), 3);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('abs(-25)', {}), 25);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('abs(delta)', { delta: -12 }), 12);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('min(30, 15)', {}), 15);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('min(speed, 10)', { speed: 20 }), 10);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('max(30, 15)', {}), 30);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('max(speed, 50)', { speed: 20 }), 50);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('clamp(-10, 0, 100)', {}), 0);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('clamp(150, 0, 100)', {}), 100);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('clamp(speed, 0, 50)', { speed: 35 }), 35);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('sqrt(81)', {}), 9);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('sqrt(val)', { val: 25 }), 5);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('log2(32)', {}), 5);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('log2(val)', { val: 16 }), 4);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('pow(3, 4)', {}), 81);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('pow(val, 3)', { val: 4 }), 64);

  // Error cases
  assert.throws(() => KnexTextRuntime.evaluateRuntimeExpression('1 + 2 + 3', {}), /at most one addition or subtraction/);
  assert.throws(() => KnexTextRuntime.evaluateRuntimeExpression('+5', {}), /does not support unary plus/);
  assert.throws(() => KnexTextRuntime.evaluateRuntimeExpression('unknown_var + 1', {}), /has not been assigned/);
});

test('KnexTextRuntime evaluateRuntimeCondition', () => {
  // Numeric and variable comparisons
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('x > 10', { x: 20 }), true);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('x > 10', { x: 5 }), false);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('x == 10', { x: 10 }), true);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('x != 10', { x: 10 }), false);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('abs(diff) < 5', { diff: -3 }), true);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('count % 2 == 0', { count: 4 }), true);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('count % 2 == 1', { count: 4 }), false);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('min(x, y) >= 10', { x: 15, y: 12 }), true);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('clamp(val, 0, 10) == 10', { val: 25 }), true);

  // Logical operators
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('x > 10 and y < 5', { x: 15, y: 3 }), true);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('x > 10 and y < 5', { x: 15, y: 7 }), false);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('x > 10 or y < 5', { x: 5, y: 3 }), true);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('not (x > 10)', { x: 5 }), true);

  // Sensor conditions
  const mockSensors = (port, type) => {
    if (type === 'button') return 1;
    if (type === 'distance') return 120;
    if (type === 'color') return 'red';
    return 50;
  };

  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('button(1) == 1', {}, mockSensors), true);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('distance(2) < 150', {}, mockSensors), true);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('distance(2) > 200', {}, mockSensors), false);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('color(1) == red', {}, mockSensors), true);
  assert.equal(KnexTextRuntime.evaluateRuntimeCondition('color(1) == blue', {}, mockSensors), false);
});

