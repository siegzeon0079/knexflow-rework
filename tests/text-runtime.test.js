const test = require('node:test');
const assert = require('node:assert/strict');
const KnexTextLexer = require('../js/text-lexer.js');
const KnexTextRuntime = require('../js/text-runtime.js');
const KnexTextProgramming = require('../js/text-programming.js');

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

test('KnexTextRuntime autocomplete covers newly added KinexBasic command families, presets, and Quick Reference ordering', () => {
  assert.ok(
    KnexTextRuntime.getCompletions('drivetrain').includes('drivetrain left=A right=D wheel_dia=6.5 track=14.0')
  );
  assert.ok(KnexTextRuntime.getCompletions('play cue').includes('play cue ready'));
  assert.ok(KnexTextRuntime.getCompletions('say').includes('say "ready"'));
  assert.ok(KnexTextRuntime.getCompletions('speak').includes('speak "warning"'));
  assert.ok(KnexTextRuntime.getCompletions('wait for thread').includes('wait for thread beacon'));
  assert.ok(KnexTextRuntime.getCompletions('join').includes('join beacon'));
  assert.ok(KnexTextRuntime.getCompletions('when sound').includes('when sound > 60:'));
  assert.ok(KnexTextRuntime.getCompletions('when timer').includes('when timer > 5.0:'));
  assert.ok(KnexTextRuntime.getCompletions('Repeat Until').includes('Repeat Until button(1) == 1 Max 10'));
  assert.ok(KnexTextRuntime.getCompletions('return').includes('return'));

  const synthComps = KnexTextRuntime.getCompletions('play synth');
  assert.ok(synthComps.includes('play synth square from 440 to 880 for 0.3'));
  for (const alias of ['hit', 'beep', 'chirp', 'alert', 'click']) {
    assert.ok(synthComps.includes(`play synth ${alias}`), `Expected play synth ${alias}`);
  }

  const imageComps = KnexTextRuntime.getCompletions('images');
  for (const bank of ['robot_eyes', 'dashboard', 'radar', 'lion', 'cat', 'oiia', 'timer', 'reaction']) {
    assert.ok(imageComps.includes(`images ${bank}`), `Expected images ${bank}`);
  }

  const quickRefTop60 = KnexTextRuntime.getCompletions('').slice(0, 60);
  assert.ok(quickRefTop60.some(c => c.startsWith('drivetrain ')));
  assert.ok(quickRefTop60.some(c => c.startsWith('play cue ')));
  assert.ok(quickRefTop60.some(c => c.startsWith('beacon ')));
  assert.ok(quickRefTop60.some(c => c.startsWith('thread ')));
  assert.ok(quickRefTop60.some(c => c.startsWith('when ')));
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

test('every standalone command in KnexTextRuntime.completions parses cleanly', () => {
  const blockOrContextOnly = /^(?:If\s|ElseIf\s|Else$|End[A-Za-z]+$|For\s|While\s|Repeat\s|Wait Until\s|Switch\s|Case\s|Default$|Procedure\s|break$|continue$|return$|stop thread$)/;
  let testedCount = 0;

  for (const entry of KnexTextRuntime.completions) {
    if (entry.endsWith(':') || blockOrContextOnly.test(entry)) {
      continue;
    }

    const arrayPrefix = /\bvalues\[/i.test(entry) && !/^array\s+/i.test(entry) ? 'array values[4]\n' : '';
    const snippet = [
      `${arrayPrefix}set speed = 30`,
      'set count = 3',
      'set dist = 100',
      'set raw_val = 50',
      entry,
      'thread beacon:',
      '    wait 0.1',
      'procedure routine:',
      '    wait 0.1',
      'procedure startup:',
      '    wait 0.1'
    ].join('\n');

    assert.doesNotThrow(
      () => KnexTextProgramming.parse(snippet),
      `Expected completion "${entry}" to parse cleanly in KnexTextProgramming`
    );
    testedCount++;
  }

  assert.ok(testedCount >= 180, `Expected at least 180 standalone completions to be verified, got ${testedCount}`);
});

test('KnexTextRuntime ranked multi-mode matching, semantic tags, live symbols, and mid-line context completions', () => {
  // 1. Word-boundary & ranked matching: typing "button" finds button statements
  const buttonComps = KnexTextRuntime.getCompletions('button');
  assert.ok(buttonComps.includes('if button(1) == 1:'));
  assert.ok(buttonComps.includes('when button(1) pressed:'));
  assert.ok(buttonComps.includes('Wait Until button(1) == 1 Max 20'));
  assert.ok(buttonComps.includes('set btn = button(1)'));

  // Multi-word token matching & semantic beginner tags
  assert.ok(KnexTextRuntime.getCompletions('motor rot').some(c => c.includes('rotations')));
  assert.ok(KnexTextRuntime.getCompletions('music').some(c => c.includes('melody')));
  assert.ok(KnexTextRuntime.getCompletions('screen').some(c => c.startsWith('display')));

  // 2. Context-aware mid-line completions (replaceMode === 'token')
  const condRich = KnexTextRuntime.getRichCompletions('    if but');
  assert.ok(condRich.length > 0);
  assert.equal(condRich[0].replaceMode, 'token');
  assert.equal(condRich[0].replaceStart, 7); // "    if ".length
  assert.ok(condRich[0].label.startsWith('button('));
  assert.equal(condRich[0].category, 'SENSOR');
  assert.ok(condRich[0].hint.length > 0);

  const exprRich = KnexTextRuntime.getRichCompletions('set d = dist');
  assert.equal(exprRich[0].replaceMode, 'token');
  assert.equal(exprRich[0].replaceStart, 8);
  assert.equal(exprRich[0].label, 'distance(1)');

  const mathRich = KnexTextRuntime.getRichCompletions('set root = sq');
  assert.equal(mathRich[0].replaceMode, 'token');
  assert.equal(mathRich[0].label, 'sqrt(val)');
  assert.equal(mathRich[0].category, 'MATH');

  // 3. Live symbol extraction from the current program
  const program = [
    'const MAX_SPEED = 80',
    'set lap_count = 0',
    'array readings[4]',
    'procedure patrol_zone(speed):',
    '    motor A forward speed',
    'thread led_pulse:',
    '    beacon green'
  ].join('\n');

  const syms = KnexTextProgramming.extractProgramSymbols(program);
  assert.ok(syms.constants.includes('MAX_SPEED'));
  assert.ok(syms.variables.includes('lap_count'));
  assert.deepEqual(syms.arrays, [{ name: 'readings', size: 4 }]);
  assert.deepEqual(syms.procedures, [{ name: 'patrol_zone', params: ['speed'] }]);
  assert.ok(syms.threads.includes('led_pulse'));

  const callRich = KnexTextProgramming.getRichCompletions('call pat', { source: program });
  assert.equal(callRich[0].replaceMode, 'token');
  assert.equal(callRich[0].label, 'patrol_zone(speed)');
  assert.equal(callRich[0].category, 'PROC');

  const threadRich = KnexTextProgramming.getRichCompletions('wait for thread led', { source: program });
  assert.equal(threadRich[0].replaceMode, 'token');
  assert.equal(threadRich[0].label, 'led_pulse');
  assert.equal(threadRich[0].category, 'THREAD');

  const varCondRich = KnexTextProgramming.getRichCompletions('if lap', { source: program });
  assert.equal(varCondRich[0].replaceMode, 'token');
  assert.equal(varCondRich[0].label, 'lap_count > 0');
  assert.equal(varCondRich[0].category, 'VAR');
});


