'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const TextProgramming = require('../js/text-programming.js');

test('parses supported commands and emits compiler-compatible Blockly XML', () => {
  const program = TextProgramming.parse([
    'motor A forward 30',
    'wait 1.5',
    'repeat 2:',
    '    output 2 yellow',
    'stop',
    'stop motor B',
    'sensor-led 6 on',
    'sensor-gain 2 S1'
  ].join('\n'));
  const xml = TextProgramming.toBlocklyXml(program);

  assert.match(xml, /knex_motor_run/);
  assert.match(xml, /<field name="SECONDS">1\.5<\/field>/);
  assert.match(xml, /<field name="TIMES">2<\/field>/);
  assert.match(xml, /<field name="OUTPUT">1<\/field><field name="VALUE">yellow<\/field>/);
  assert.match(xml, /<field name="PORT">6<\/field><field name="STATE">ON<\/field>/);
  assert.match(xml, /<field name="PORT">2<\/field><field name="GAIN">1<\/field>/);
  assert.match(xml, /<field name="MOTOR">all<\/field>/);
  assert.match(xml, /<field name="MOTOR">B<\/field>/);
});

test('lowers fixed-size array reads and writes to scalar Blockly variables', () => {
  const program = TextProgramming.parse([
    'const SIZE = 2',
    'const LAST = 1',
    'array values[SIZE]',
    'set values[0] = 4',
    'set values[LAST] = values[0] + 1',
    'wait values[1]'
  ].join('\n'));

  assert.deepEqual(program.slice(0, 2), [
    { type: 'variable-set', name: 'v', expression: '4' },
    { type: 'variable-set', name: 'w', expression: 'v + 1' }
  ]);
  assert.equal(program[2].seconds, 5);
  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /<field name="NAME">v<\/field>/);
  assert.match(xml, /<field name="NAME">w<\/field>/);
  assert.ok(TextProgramming.getCompletions('array').includes('array values[4]'));
  assert.ok(TextProgramming.getCompletions('set values').includes('set values[0] = 10'));
});

test('validates array declaration, indexing, and initialization rules', () => {
  assert.throws(() => TextProgramming.parse('array values[0]\nwait 1'), /positive whole numbers/);
  assert.throws(() => TextProgramming.parse('array values[LIMIT]\nconst LIMIT = 2\nwait 1'), /declared before the array/);
  assert.throws(() => TextProgramming.parse('array values[2]\narray VALUES[3]\nwait 1'), /already defined/);
  assert.throws(() => TextProgramming.parse('array values[2]\nset values = 1\nwait 1'), /is an array/);
  assert.throws(() => TextProgramming.parse('array values[2]\nwait values[0]'), /has not been assigned/);
  assert.throws(() => TextProgramming.parse('array values[2]\nset values[2] = 1\nwait 1'), /outside "values" bounds 0\.\.1/);
  assert.throws(() => TextProgramming.parse('array values[2]\nset values[-1] = 1\nwait 1'), /nonnegative compile-time whole-number constants/);
  assert.throws(() => TextProgramming.parse('array values[2]\nset values[1.5] = 1\nwait 1'), /compile-time whole-number constants/);
  assert.throws(() => TextProgramming.parse('array values[9]\nset index = 0\nset values[index] = 1\nwait 1'), /runtime indexing is not supported/);
  assert.throws(() => TextProgramming.parse('array values[1]\nset v = 1\nwait 1'), /reserved for array element/);
  assert.throws(() => TextProgramming.parse('array values[1]\nset values[0] = 1\nwait v'), /reserved for array element/);
  assert.throws(() => TextProgramming.parse('array values[9]\nset values[v] = 1\nwait 1'), /runtime indexing is not supported/);
  assert.throws(() => TextProgramming.parse('array v[1]\nwait 1'), /reserved by the compiler/);
  assert.throws(() => TextProgramming.parse('if 1 == 1:\n    array values[2]\n    wait 1'), /top level/);
});

test('enforces scalar-variable and expanded-command limits with arrays', () => {
  const scalarVariables = count => Array.from({ length: count }, (_unused, index) => `set item${index} = 1`).join('\n');
  assert.doesNotThrow(() => TextProgramming.parse(scalarVariables(59)));
  assert.throws(() => TextProgramming.parse(scalarVariables(60)), /at most 59 user variables/);
  assert.throws(() => TextProgramming.parse([
    ...Array.from({ length: 30 }, (_unused, index) => `set main${index} = 1`),
    'call initialize',
    'wait 1',
    'procedure initialize:',
    ...Array.from({ length: 30 }, (_unused, index) => `    set sub${index} = 1`)
  ].join('\n')), /at most 59 user variables/);
  assert.doesNotThrow(() => TextProgramming.parse([
    'array values[63]',
    'set values[62] = 1',
    'set extra = 1',
    'wait extra'
  ].join('\n')));
  assert.doesNotThrow(() => TextProgramming.parse([
    'array values[64]',
    'set values[63] = 1',
    'wait values[63]'
  ].join('\n')));
  assert.throws(() => TextProgramming.parse([
    'array values[64]',
    'set extra = 1',
    'wait extra'
  ].join('\n')), /at most 59 user variables/);
  assert.throws(() => TextProgramming.parse('array first[40]\narray second[25]\nwait 1'), /at most 64 scalar variables/);
  const atCommandLimit = TextProgramming.parse([
    'array values[1]',
    'set values[0] = 1',
    'repeat 49:',
    ...Array.from({ length: 5 }, () => '    wait values[0]'),
    ...Array.from({ length: 4 }, () => 'wait values[0]')
  ].join('\n'));
  assert.equal(atCommandLimit.length, 6);
  assert.equal(1 + atCommandLimit[1].times * atCommandLimit[1].body.length + 4, 250);
  assert.throws(() => TextProgramming.parse([
    'array values[1]',
    'set values[0] = 1',
    'repeat 50:',
    ...Array.from({ length: 5 }, () => '    wait values[0]')
  ].join('\n')), /Expanded programs are limited to 250 commands/);
});

test('parses all-motor and per-motor stop commands', () => {
  const program = TextProgramming.parse('stop\nstop all\nstop all motors\nstop motors\nstop motor C\nstop motors B');
  assert.deepEqual(program, [
    { type: 'stop', motor: 'all' },
    { type: 'stop', motor: 'all' },
    { type: 'stop', motor: 'all' },
    { type: 'stop', motor: 'all' },
    { type: 'stop', motor: 'C' },
    { type: 'stop', motor: 'B' }
  ]);
  assert.match(TextProgramming.toBlocklyXml(program), /knex_stop_motors/);
  assert.ok(TextProgramming.getCompletions('stop').includes('stop motor A'));
  assert.throws(() => TextProgramming.parse('stop motor E'), /Unknown command/);
});

test('parses named procedures and emits separate native procedure charts', () => {
  const program = TextProgramming.parse([
    'call Startup',
    'call startup times 2',
    'procedure startup:',
    '    output 1 green',
    '    wait 1'
  ].join('\n'));

  assert.deepEqual(program.slice(0, 2), [
    { type: 'procedure-call', name: 'Startup', times: 1, timesExpression: '1' },
    { type: 'procedure-call', name: 'startup', times: 2, timesExpression: '2' }
  ]);
  assert.deepEqual(program[2], {
    type: 'procedure-definition',
    name: 'startup',
    body: [
      { type: 'output', output: 0, value: 'green' },
      { type: 'wait', seconds: 1 }
    ]
  });
  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /type="knex_procedure_call"><field name="NAME">Startup<\/field><field name="TIMES">1<\/field>/);
  assert.match(xml, /type="knex_procedure_def"[^>]*><field name="NAME">startup<\/field><statement name="DO">/);
});

test('validates procedure names, definitions, call counts, and non-recursive calls', () => {
  assert.throws(() => TextProgramming.parse('call missing\nwait 1'), /undefined procedure/);
  assert.throws(() => TextProgramming.parse('wait 1\nprocedure blink:\n    wait 1\nprocedure BLINK:\n    wait 1'), /already defined/);
  assert.throws(() => TextProgramming.parse('call blink\nprocedure blink:\n    call blink'), /Recursive procedure calls/);
  assert.throws(() => TextProgramming.parse('wait 1\nprocedure blink:\n'), /needs a nonempty body/);
  assert.throws(() => TextProgramming.parse('call blink times 0\nprocedure blink:\n    wait 1'), /call count must be a whole number/);
  assert.throws(() => TextProgramming.parse('call blink times 101\nprocedure blink:\n    wait 1'), /call count must be a whole number/);
  assert.throws(() => TextProgramming.parse('call invalid-name\nwait 1'), /Unknown command/);
});

test('keeps procedure conditions runtime-dependent on shared variables', () => {
  const program = TextProgramming.parse([
    'set speed = 30',
    'call startup',
    'procedure startup:',
    '    if speed > 20:',
    '        wait speed'
  ].join('\n'));

  assert.equal(program[2].body[0].type, 'runtime-if-variable');
  assert.match(TextProgramming.toBlocklyXml(program), /knex_if_variable/);
});

test('lowers sin(deg) and cos(deg) for compile-time constants and runtime variables, and performs self-tail-call optimization (TCO)', () => {
  const trigProgram = TextProgramming.parse([
    'const HALF = sin(30)',
    'set c_val = cos(60)',
    'set ang = timer()',
    'set s_val = sin(ang)',
    'wait 0.1'
  ].join('\n'));
  assert.equal(trigProgram[0].type, 'variable-set');
  assert.equal(trigProgram[0].expression, '0.5');
  assert.equal(trigProgram[2].type, 'runtime-if-variable');

  const tcoProgram = TextProgramming.parse([
    'def countdown(n):',
    '    if n <= 0:',
    '        return',
    '    output 1 green',
    '    wait 0.1',
    '    call countdown(n - 1)',
    'call countdown(5)'
  ].join('\n'));
  const procDef = tcoProgram.find(node => node.type === 'procedure-definition');
  assert.ok(procDef);
  assert.equal(procDef.body[0].type, 'runtime-while');
  assert.equal(procDef.body[0].source, '1 == 1');
});

test('supports rotations and comments', () => {
  const program = TextProgramming.parse([
    '# cautious sample',
    'motor D reverse rotations 2.5 at 40'
  ].join('\n'));
  assert.deepEqual(program[0], {
    type: 'rotations', motor: 'D', direction: 'rev', rotations: 2.5, speed: 40
  });
  assert.match(TextProgramming.toBlocklyXml(program), /knex_motor_rotations/);
  assert.deepEqual(TextProgramming.parse('motor A forward rotation 4 at 100')[0], {
    type: 'rotations', motor: 'A', direction: 'fwd', rotations: 4, speed: 100
  });
});

test('parses coordinated motors as one simultaneous command', () => {
  const program = TextProgramming.parse([
    'set speed = 80',
    'motors A forward speed and D reverse 75',
    'motors A reverse 80 and D forward 70 for 1.5 rotations'
  ].join('\n'));

  assert.deepEqual(program[1], {
    type: 'motor-pair',
    motors: [
      { motor: 'A', direction: 'fwd', speed: 80, speedExpression: 'speed' },
      { motor: 'D', direction: 'rev', speed: 75 }
    ],
    action: 'indefinite'
  });
  assert.deepEqual(program[2], {
    type: 'motor-pair',
    motors: [
      { motor: 'A', direction: 'rev', speed: 80 },
      { motor: 'D', direction: 'fwd', speed: 70 }
    ],
    action: 'rotations',
    rotations: 1.5
  });
  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /type="knex_motor_pair"/);
  assert.match(xml, /<field name="MOTOR1">A<\/field><field name="DIRECTION1">fwd<\/field><field name="SPEED1">speed<\/field>/);
  assert.match(xml, /<field name="MOTOR2">D<\/field><field name="DIRECTION2">rev<\/field><field name="SPEED2">75<\/field>/);
  assert.match(xml, /<field name="ACTION">rotations<\/field><field name="ROTATIONS">1\.5<\/field>/);
  assert.ok(TextProgramming.getCompletions('motors').includes('motors A forward 80 and D reverse 80 for 1.5 rotations'));
});

test('validates coordinated motor ports, expressions, and rotation limits', () => {
  assert.throws(() => TextProgramming.parse('motors A forward 80 and A reverse 80'), /two different motor ports/);
  assert.throws(() => TextProgramming.parse('motors A forward 101 and D reverse 80'), /whole number from 1 to 100/);
  assert.throws(() => TextProgramming.parse('motors A forward 80 and D reverse 80 for 0 rotations'), /Rotations must be from 0.1 to 1000/);
  assert.throws(() => TextProgramming.parse('motors A forward unknown and D reverse 80'), /has not been assigned/);
});

test('nests following commands in Blockly next connections after repeats', () => {
  const xml = TextProgramming.toBlocklyXml(TextProgramming.parse([
    'repeat 2:',
    '    motor B reverse 40',
    'wait 1',
    'stop'
  ].join('\n')));

  assert.match(xml, /<\/statement><next><block type="knex_wait"><field name="SECONDS">1<\/field><next><block type="knex_stop_motors"><field name="MOTOR">all<\/field><\/block><\/next><\/block><\/next><\/block><\/statement>/);
});

test('expands counted for loops to literal commands', () => {
  const program = TextProgramming.parse([
    'for 3 times:',
    '    motor A forward 30',
    'wait 1'
  ].join('\n'));

  assert.deepEqual(program.map(node => node.type), ['motor', 'motor', 'motor', 'wait']);
  assert.deepEqual(program.slice(0, 3).map(node => node.speed), [30, 30, 30]);
  assert.doesNotMatch(TextProgramming.toBlocklyXml(program), /knex_repeat/);
  assert.ok(TextProgramming.getCompletions('for').includes('for 3 times:'));
});

test('expands BASIC-style numeric For loops with inclusive bounds and Step', () => {
  const ascending = TextProgramming.parse([
    'For index = 1 To 5 Step 2',
    'wait index',
    'EndFor',
    'wait index'
  ].join('\n'));
  assert.deepEqual(ascending.map(command => command.seconds), [1, 3, 5, 7]);

  const descending = TextProgramming.parse([
    'For index = 3 To 1',
    'wait index',
    'EndFor'
  ].join('\n'));
  assert.deepEqual(descending.map(command => command.seconds), [3, 2, 1]);

  const nested = TextProgramming.parse([
    'For outer = 1 To 2',
    'For inner = outer To outer + 1',
    'wait inner',
    'EndFor',
    'EndFor'
  ].join('\n'));
  assert.deepEqual(nested.map(command => command.seconds), [1, 2, 2, 3]);

  const mismatchedStep = TextProgramming.parse([
    'For index = 3 To 1 Step 1',
    'wait index',
    'EndFor',
    'wait 9'
  ].join('\n'));
  assert.deepEqual(mismatchedStep.map(command => command.seconds), [9]);

  const zeroIterations = TextProgramming.parse([
    'For index = 5 To 1 Step 1',
    'wait index',
    'EndFor',
    'wait index'
  ].join('\n'));
  assert.deepEqual(zeroIterations.map(command => command.seconds), [5]);

  assert.throws(() => TextProgramming.parse('For index = 1.5 To 3\nwait 1\nEndFor'), /whole numbers/);
  assert.throws(() => TextProgramming.parse('For index = 1 To 3 Step 0\nwait 1\nEndFor'), /Step cannot be zero/);
  assert.throws(() => TextProgramming.parse('For index = 1 To 101\nwait 1\nEndFor'), /100 iterations/);
  assert.throws(() => TextProgramming.parse('For index = 1 To 3\nEndFor'), /at least one indented command/);
  assert.match(TextProgramming.toBlocklyXml(ascending), /type="knex_wait"/);
});

test('supports BASIC-style explicit control-block terminators', () => {
  const program = TextProgramming.parse([
    'set count = 2',
    'For count Times',
    'If distance(1) < 100 Then',
    'wait 1',
    'Else',
    'wait 2',
    'EndIf',
    'EndFor',
    'While button(1) == 0 Max 3',
    'wait 1',
    'EndWhile',
    'Repeat Until button(1) == 1 Max 3',
    'wait 1',
    'EndRepeat'
  ].join('\n'));

  assert.deepEqual(program.map(node => node.type), [
    'variable-set',
    'runtime-if-distance', 'runtime-if-distance',
    'runtime-while',
    'runtime-while'
  ]);
  assert.deepEqual(program.slice(1, 3).map(node => [node.thenBody[0].seconds, node.elseBody[0].seconds]), [
    [1, 2],
    [1, 2]
  ]);
  assert.equal(program[3].source, 'button(1) == 0');
  assert.equal(program[4].source, 'not (button(1) == 1)');
  assert.ok(TextProgramming.getCompletions('end').includes('EndFor'));
  assert.ok(TextProgramming.getCompletions('end').includes('EndIf'));

  const procedureProgram = TextProgramming.parse([
    'Procedure blink',
    'wait 1',
    'EndProcedure',
    'For 2 Times',
    'call blink',
    'EndFor'
  ].join('\n'));
  assert.deepEqual(procedureProgram, [
    { type: 'procedure-call', name: 'blink', times: 1, timesExpression: '1' },
    { type: 'procedure-call', name: 'blink', times: 1, timesExpression: '1' },
    { type: 'procedure-definition', name: 'blink', body: [{ type: 'wait', seconds: 1 }] }
  ]);

  const differentlyIndented = TextProgramming.parse([
    '\tFor 2 Times',
    '      If 1 == 1 Then',
    '\t\twait 1',
    '    Else',
    'wait 2',
    '\tEndIf',
    'EndFor'
  ].join('\n'));
  assert.deepEqual(differentlyIndented.map(node => node.seconds), [1, 1]);
});

test('validates BASIC-style block terminators and rejects mixed block syntax', () => {
  assert.throws(() => TextProgramming.parse('For 2 Times\nwait 1'), /needs EndFor/);
  assert.throws(() => TextProgramming.parse('For 2 Times\nwait 1\nEndWhile'), /expected EndFor/);
  assert.throws(() => TextProgramming.parse('EndFor'), /no matching open block/);
  assert.throws(() => TextProgramming.parse('If 1 == 1 Then\nwait 1\nElse\nwait 2\nElse\nwait 3\nEndIf'), /only one Else/);
  assert.throws(() => TextProgramming.parse('If 1 == 1 Then\nwait 1\nElse\nwait 2\nElseIf 2 == 2 Then\nwait 3\nEndIf'), /cannot follow Else/);
  assert.throws(() => TextProgramming.parse('For 2 Times\nif 1 == 1:\n    wait 1\nEndFor'), /Do not mix colon-and-indentation/);
});

test('supports explicit ElseIf chains, including runtime conditions', () => {
  const runtime = TextProgramming.parse([
    'set choice = 0',
    'If button(1) == 1 Then',
    'set choice = 1',
    'ElseIf button(2) == 1 Then',
    'set choice = 2',
    'ElseIf button(3) == 1 Then',
    'set choice = 3',
    'Else',
    'set choice = 4',
    'EndIf'
  ].join('\n'));

  assert.equal(runtime[1].type, 'runtime-if-boolean');
  assert.equal(runtime[1].thenBody[0].name, 'choice');
  assert.equal(runtime[1].elseBody[0].type, 'runtime-if-boolean');
  assert.equal(runtime[1].elseBody[0].thenBody[0].expression, '2');
  assert.equal(runtime[1].elseBody[0].elseBody[0].type, 'runtime-if-boolean');
  assert.equal(runtime[1].elseBody[0].elseBody[0].thenBody[0].expression, '3');
  assert.equal(runtime[1].elseBody[0].elseBody[0].elseBody[0].expression, '4');
  assert.match(TextProgramming.toBlocklyXml(runtime), /type="knex_if_boolean"/);

  const compileTime = TextProgramming.parse([
    'If 1 == 2 Then',
    'wait 1',
    'ElseIf 2 == 2 Then',
    'wait 2',
    'Else',
    'wait 3',
    'EndIf'
  ].join('\n'));
  assert.deepEqual(compileTime, [{ type: 'wait', seconds: 2 }]);
  assert.throws(() => TextProgramming.parse('ElseIf 1 == 1 Then\nwait 1'), /inside an open If/);
  assert.throws(() => TextProgramming.parse('const ElseIf = 1\nwait 1'), /reserved/);
});

test('supports named numeric constants and preserves them as compile-time values', () => {
  const program = TextProgramming.parse([
    'const BASE = 20',
    'const SPEED = BASE + 10',
    'motor A forward SPEED',
    'For SPEED / 10 Times',
    'wait 1',
    'EndFor',
    'display line 1 "SPEED is {SPEED}"'
  ].join('\n'));

  assert.deepEqual(program.map(node => node.type), ['motor', 'wait', 'wait', 'wait', 'display-text']);
  assert.equal(program[0].speed, 30);
  assert.equal(program[4].text, 'SPEED is 30');
  assert.throws(() => TextProgramming.parse('const SPEED = 30\nset SPEED = 40\nwait 1'), /Cannot assign to constant/);
  assert.throws(() => TextProgramming.parse('const SPEED = OTHER\nwait 1'), /has not been assigned/);
  assert.throws(() => TextProgramming.parse('const SPEED = 30\nconst speed = 40\nwait 1'), /already defined/);
  assert.throws(() => TextProgramming.parse('const MAX = 10\nwait 1'), /reserved/);
});

test('supports numeric switch, case, and default without fall-through', () => {
  const selectedCase = TextProgramming.parse([
    'const TARGET = 3',
    'Switch TARGET',
    'Case 1, 3, 5',
    'wait 2',
    'Case 2',
    'wait 3',
    'Default',
    'wait 4',
    'EndSwitch'
  ].join('\n'));
  assert.deepEqual(selectedCase, [{ type: 'wait', seconds: 2 }]);

  const selectedRange = TextProgramming.parse([
    'const LOW = 2',
    'const HIGH = LOW + 3',
    'const TARGET = 4',
    'Switch TARGET',
    'Case LOW To HIGH',
    'wait 4',
    'Default',
    'wait 9',
    'EndSwitch'
  ].join('\n'));
  assert.deepEqual(selectedRange, [{ type: 'wait', seconds: 4 }]);

  const runtimeCase = TextProgramming.parse([
    'set state = 0',
    'If button(1) == 1 Then',
    'set state = 3',
    'Else',
    'set state = 2',
    'EndIf',
    'Switch state',
    'Case 1, 3, 5',
    'wait 1',
    'Case 2',
    'wait 2',
    'Default',
    'wait 3',
    'EndSwitch'
  ].join('\n'));
  const runtimeSwitch = runtimeCase[2];
  assert.equal(runtimeSwitch.type, 'runtime-if-boolean');
  assert.deepEqual(runtimeSwitch.condition, {
    type: 'or',
    children: [
      { type: 'compare', left: 'state', operator: '==', right: '1', value: null },
      { type: 'compare', left: 'state', operator: '==', right: '3', value: null },
      { type: 'compare', left: 'state', operator: '==', right: '5', value: null }
    ]
  });
  assert.equal(runtimeSwitch.thenBody[0].seconds, 1);
  assert.equal(runtimeSwitch.elseBody[0].thenBody[0].seconds, 2);
  assert.equal(runtimeSwitch.elseBody[0].elseBody[0].seconds, 3);

  const runtimeRange = TextProgramming.parse([
    'set state = 0',
    'If button(1) == 1 Then',
    'set state = 3',
    'Else',
    'set state = 8',
    'EndIf',
    'Switch state',
    'Case 2 To 4',
    'wait 1',
    'Default',
    'wait 2',
    'EndSwitch'
  ].join('\n'));
  const rangeCondition = runtimeRange[2];
  assert.equal(rangeCondition.type, 'runtime-if-boolean');
  assert.equal(rangeCondition.condition.type, 'and');
  assert.deepEqual(rangeCondition.condition.children.map(({ left, operator, right }) => [left, operator, right]), [
    ['state', '>=', '2'],
    ['state', '<=', '4']
  ]);
  assert.equal(rangeCondition.thenBody[0].seconds, 1);
  assert.equal(rangeCondition.elseBody[0].seconds, 2);

  const defaultCase = TextProgramming.parse([
    'set state = 0',
    'If button(1) == 1 Then',
    'set state = 1',
    'Else',
    'set state = 2',
    'EndIf',
    'Switch state',
    'Case 1',
    'wait 1',
    'Case 2',
    'wait 2',
    'Case 3',
    'wait 3',
    'Default',
    'wait 4',
    'EndSwitch'
  ].join('\n'));
  assert.equal(defaultCase[1].type, 'runtime-if-boolean');
  assert.equal(defaultCase[2].type, 'runtime-if-variable');
  assert.equal(defaultCase[2].leftExpression, 'state');
  assert.equal(defaultCase[2].thenBody[0].seconds, 1);
  assert.equal(defaultCase[2].elseBody[0].thenBody[0].seconds, 2);
  const thirdCase = defaultCase[2].elseBody[0].elseBody[0];
  assert.equal(thirdCase.thenBody[0].seconds, 3);
  assert.equal(thirdCase.elseBody[0].seconds, 4);
  assert.match(TextProgramming.toBlocklyXml(defaultCase), /type="knex_if_variable"/);
  assert.throws(() => TextProgramming.parse('Switch 1\nCase 1\nwait 1\nCase 1\nwait 2\nEndSwitch'), /Duplicate Case/);
  assert.throws(() => TextProgramming.parse('Switch 1\nCase 1, 1\nwait 1\nEndSwitch'), /Duplicate Case/);
  assert.throws(() => TextProgramming.parse('Switch 1\nCase 1, 2\nwait 1\nCase 2, 3\nwait 2\nEndSwitch'), /Duplicate Case/);
  assert.throws(() => TextProgramming.parse('Switch 1\nCase 1 To 5\nwait 1\nCase 5\nwait 2\nEndSwitch'), /overlapping Case/);
  assert.throws(() => TextProgramming.parse('Switch 1\nCase 5 To 1\nwait 1\nEndSwitch'), /must be ascending/);
  assert.throws(() => TextProgramming.parse('Switch 1\nCase 1 To\nwait 1\nEndSwitch'), /numeric constants/);
  assert.throws(() => TextProgramming.parse('Switch 1\nCase To 5\nwait 1\nEndSwitch'), /numeric constants/);
  assert.throws(() => TextProgramming.parse('Switch 1\nCase 1,\nwait 1\nEndSwitch'), /each side of a comma/);
  assert.throws(() => TextProgramming.parse('Switch 1\nCase , 1\nwait 1\nEndSwitch'), /each side of a comma/);
  assert.throws(() => TextProgramming.parse('Switch 1\nCase 1\nwait 1\nEndFor'), /expected EndSwitch/);
  assert.throws(() => TextProgramming.parse('Switch 1\nCase 1\nCase 2\nwait 1\nEndSwitch'), /at least one indented command/);

  const nested = TextProgramming.parse([
    'set state = 0',
    'If button(1) == 1 Then',
    'set state = 2',
    'Else',
    'set state = 1',
    'EndIf',
    'set inner = 0',
    'If button(2) == 1 Then',
    'set inner = 3',
    'Else',
    'set inner = 4',
    'EndIf',
    'Switch state',
    'Case 1',
    'wait 1',
    'Case 2',
    'Switch inner',
    'Case 3',
    'wait 3',
    'Default',
    'wait 4',
    'EndSwitch',
    'EndSwitch',
  ].join('\n'));
  assert.equal(nested[4].type, 'runtime-if-variable');
  assert.equal(nested[4].elseBody[0].type, 'runtime-if-variable');
  assert.equal(nested[4].elseBody[0].thenBody[0].type, 'runtime-if-variable');
  assert.equal(nested[4].elseBody[0].thenBody[0].thenBody[0].seconds, 3);
  assert.equal(nested[4].elseBody[0].thenBody[0].elseBody[0].seconds, 4);

  const switchInsideIf = TextProgramming.parse([
    'set mode = 0',
    'If button(1) == 1 Then',
    'set mode = 1',
    'Else',
    'set mode = 2',
    'EndIf',
    'If button(2) == 1 Then',
    'Switch mode',
    'Case 1',
    'wait 1',
    'Case 2',
    'wait 2',
    'Default',
    'wait 3',
    'EndSwitch',
    'EndIf'
  ].join('\n'));
  assert.equal(switchInsideIf[2].type, 'runtime-if-boolean');
  assert.equal(switchInsideIf[2].thenBody[0].type, 'runtime-if-variable');
  assert.throws(() => TextProgramming.parse('If button(1) == 1 Then\nconst SPEED = 20\nEndIf'), /top level/);
});

test('supports bounded Wait Until using the existing condition-loop path', () => {
  const program = TextProgramming.parse([
    'Wait Until button(1) == 1 Max 5',
    'EndWaitUntil',
    'wait 1'
  ].join('\n'));

  assert.equal(program[0].type, 'runtime-while');
  assert.equal(program[0].source, 'not (button(1) == 1)');
  assert.equal(program[0].maxIterations, 5);
  assert.deepEqual(program[0].body, [{ type: 'wait', seconds: 0.1 }]);
  assert.equal(program[1].seconds, 1);
  assert.match(TextProgramming.toBlocklyXml(program), /<field name="CONDITION">not \(button\(1\) == 1\)<\/field>/);
  const indentationStyle = TextProgramming.parse('wait until button(1) == 1 max 5:\nwait 1');
  assert.equal(indentationStyle[0].source, 'not (button(1) == 1)');
  assert.equal(indentationStyle[1].seconds, 1);

  const nested = TextProgramming.parse([
    'If button(2) == 1 Then',
    'Wait Until button(1) == 1 Max 5',
    'EndWaitUntil',
    'EndIf'
  ].join('\n'));
  assert.equal(nested[0].thenBody[0].type, 'runtime-while');
  assert.deepEqual(nested[0].thenBody[0].body, [{ type: 'wait', seconds: 0.1 }]);
});

test('preserves bounded runtime while loops and rechecks their controller condition', () => {
  const program = TextProgramming.parse([
    'set count = 3',
    'while count > 0 max 3:',
    '    set count = count - 1',
    '    motor A forward 20',
    'wait count'
  ].join('\n'));

  assert.deepEqual(program.map(node => node.type), ['variable-set', 'runtime-while', 'wait']);
  assert.deepEqual(program[1], {
    type: 'runtime-while',
    source: 'count > 0',
    maxIterations: 3,
    body: [
      { type: 'variable-set', name: 'count', expression: 'count - 1' },
      { type: 'motor', motor: 'A', direction: 'fwd', speed: 20 }
    ],
    conditionChecks: 1
  });
  assert.equal(program[2].seconds, null);
  assert.match(TextProgramming.toBlocklyXml(program), /type="knex_while"><field name="CONDITION">count &gt; 0<\/field><field name="MAX_ITERATIONS">3<\/field><statement name="DO"><block type="knex_variable_set"/);
  assert.ok(TextProgramming.getCompletions('while').includes('while distance(1) > 100 max 10:'));
});

test('supports bounded repeat-until loops with typed button conditions', () => {
  const program = TextProgramming.parse([
    'repeat until button(6) == 1 max 5:',
    '    output 1 green',
    '    wait 1'
  ].join('\n'));

  assert.equal(program[0].type, 'runtime-while');
  assert.equal(program[0].source, 'not (button(6) == 1)');
  assert.equal(program[0].maxIterations, 5);
  assert.equal(program[0].body[0].type, 'output');
  assert.match(TextProgramming.toBlocklyXml(program), /<field name="CONDITION">not \(button\(6\) == 1\)<\/field>/);
  assert.equal(TextProgramming.evaluateRuntimeCondition('button(6) == 1', {}, () => 1), true);
  assert.equal(TextProgramming.evaluateRuntimeCondition('button(6) == 0', {}, () => 0), true);
  assert.equal(TextProgramming.evaluateRuntimeCondition('button(6) != 1', {}, () => 0), true);
  assert.equal(TextProgramming.evaluateRuntimeCondition('button(6) == 0', {}, () => 1), false);
  assert.throws(() => TextProgramming.parse('repeat until button(7) == 1 max 5:\n    wait 1'), /port must be from 1 to 6/);
  assert.throws(() => TextProgramming.parse('repeat until button(6) > 1 max 5:\n    wait 1'), /only return 0 or 1/);
  assert.throws(() => TextProgramming.parse('repeat until button(6) == 2 max 5:\n    wait 1'), /compare against 0 or 1/);
  assert.throws(() => TextProgramming.parse('repeat until button(6) == 1 max 101:\n    wait 1'), /max iterations must be a whole number from 1 to 100/);
});

test('button conditions abort bounded polling when pressed and stop at the iteration cap otherwise', () => {
  let pressed = false;
  let bodyRuns = 0;
  for (let iteration = 0; iteration < 5 &&
      TextProgramming.evaluateRuntimeCondition('button(1) == 0', {}, () => pressed ? 1 : 0); iteration++) {
    bodyRuns++;
    if (bodyRuns === 2) pressed = true;
  }
  assert.equal(bodyRuns, 2);

  bodyRuns = 0;
  for (let iteration = 0; iteration < 3 &&
      TextProgramming.evaluateRuntimeCondition('button(1) == 0', {}, () => 0); iteration++) {
    bodyRuns++;
  }
  assert.equal(bodyRuns, 3);
});

test('keeps loop-mutated variables runtime-dependent inside the loop body', () => {
  const program = TextProgramming.parse([
    'set count = 3',
    'while count > 0 max 3:',
    '    set count = count - 1',
    '    if count > 0:',
    '        wait count',
    'wait count'
  ].join('\n'));

  assert.equal(program[1].body[1].type, 'runtime-if-variable');
  assert.equal(program[1].body[1].leftExpression, 'count');
  assert.equal(program[1].body[1].thenBody[0].seconds, null);
  assert.equal(program[2].seconds, null);
});

test('validates bounded while limits, initialized variables, nonempty bodies, and expansion size', () => {
  assert.throws(() => TextProgramming.parse('set count = 1\nwhile count > 0 max 0:\n    wait 1'), /max iterations must be a whole number from 1 to 100/);
  assert.throws(() => TextProgramming.parse('set count = 1\nwhile count > 0 max 101:\n    wait 1'), /max iterations must be a whole number from 1 to 100/);
  assert.throws(() => TextProgramming.parse('while count > 0 max 3:\n    wait 1'), /Variable "count" has not been assigned/);
  assert.throws(() => TextProgramming.parse('while 1 == 1 max 3:\n    set count = 1'), /Variable "count" must be assigned before a bounded while loop/);
  assert.throws(() => TextProgramming.parse('set count = 1\nwhile count > 0 max 3:'), /While loops need at least one/);
  assert.throws(() => TextProgramming.parse([
    'set count = 1',
    'while count > 0 max 100:',
    '    wait 1',
    '    output 1 red'
  ].join('\n')), /Expanded programs are limited to 250 commands/);
});

test('preserves runtime assignments and variable expressions in Blockly XML', () => {
  const program = TextProgramming.parse([
    'set speed = 10 + 5 * 2',
    'set count = 1 + 2',
    'set distance = (1 + 2.5) * 2',
    'set duration = distance - 4',
    'motor A forward speed',
    'motor B reverse rotation distance at speed / 2',
    'wait duration / 3',
    'for count times:',
    '    stop'
  ].join('\n'));

  assert.deepEqual(program.map(node => node.type), [
    'variable-set', 'variable-set', 'variable-set', 'variable-set',
    'motor', 'rotations', 'wait', 'stop', 'stop', 'stop'
  ]);
  assert.equal(program[4].speed, 20);
  assert.equal(program[4].speedExpression, 'speed');
  assert.equal(program[5].rotations, 7);
  assert.equal(program[5].rotationsExpression, 'distance');
  assert.equal(program[5].speed, 10);
  assert.equal(program[6].seconds, 1);
  assert.equal(program[6].secondsExpression, 'duration / 3');
  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /type="knex_variable_set"><field name="NAME">speed<\/field><field name="VALUE">10 \+ 5 \* 2<\/field>/);
  assert.match(xml, /<field name="SPEED">speed<\/field>/);
  assert.match(xml, /<field name="ROTATIONS">distance<\/field>/);
});

test('validates expression variables, arithmetic, and runtime assignment limits', () => {
  assert.throws(() => TextProgramming.parse('motor A forward unknown'), /has not been assigned/);
  assert.throws(() => TextProgramming.parse('set speed = 10 / (3 - 3)\nwait speed'), /Division by zero/);
  assert.throws(() => TextProgramming.parse('set speed = 1 +\nwait speed'), /Expected a number or variable/);
  assert.throws(() => TextProgramming.parse('set speed = 1 + 2 + 3'), /at most one addition or subtraction/);
  assert.throws(() => TextProgramming.parse('set speed = 2 * 3 * 4'), /at most one multiplication or division/);
  assert.throws(() => TextProgramming.parse('set speed = +2'), /does not support unary plus/);
  assert.throws(() => TextProgramming.parse('motor A forward 20 / 3'), /whole number from 1 to 100/);
  assert.throws(() => TextProgramming.parse('set speed = 90 + 20\nmotor A forward speed'), /whole number from 1 to 100/);
  assert.throws(() => TextProgramming.parse('repeat 2:\n    set speed = 30\n    motor A forward speed'), /require a counted for loop/);
  const updated = TextProgramming.parse('set speed = 1\nset speed = speed + 1\nwait speed');
  assert.deepEqual(updated.slice(0, 2).map(node => node.type), ['variable-set', 'variable-set']);
  assert.equal(updated[2].seconds, 2);
  assert.equal(updated[2].secondsExpression, 'speed');
});

test('accepts native grouped arithmetic and unary minus in runtime expressions', () => {
  const program = TextProgramming.parse([
    'set value = (1 + 2) * (3 - 1)',
    'set value = -value + 5',
    'if distance(2) <= (100 + 20 * 2):',
    '    wait 1'
  ].join('\n'));

  assert.equal(program[0].expression, '(1 + 2) * (3 - 1)');
  assert.equal(program[1].expression, '-value + 5');
  assert.equal(program[2].type, 'runtime-if-distance');
  assert.match(TextProgramming.toBlocklyXml(program), /knex_if_sensor_distance/);
});

test('evaluates runtime numeric expressions without executing arbitrary code', () => {
  assert.equal(TextProgramming.evaluateRuntimeExpression('speed * 2 + 5', { speed: 20 }), 45);
  assert.equal(TextProgramming.evaluateRuntimeExpression('-speed', { speed: 3 }), -3);
  assert.equal(TextProgramming.evaluateRuntimeExpression('(1 + 2) * (3 - 1)', {}), 6);
  assert.throws(() => TextProgramming.evaluateRuntimeExpression('1 + 2 + 3', {}), /at most one addition or subtraction/);
  assert.throws(() => TextProgramming.evaluateRuntimeExpression('2 * 3 * 4', {}), /at most one multiplication or division/);
  assert.throws(() => TextProgramming.evaluateRuntimeExpression('+1', {}), /does not support unary plus/);
  assert.throws(() => TextProgramming.evaluateRuntimeExpression('missing + 1', {}), /has not been assigned/);
  assert.throws(() => TextProgramming.evaluateRuntimeExpression('1; globalThis.process', {}), /Invalid expression/);
});

test('updates compile-time variables across counted for-loop iterations', () => {
  const program = TextProgramming.parse([
    'motor A forward 30',
    'set speed=100',
    'for 3 times:',
    '    set speed = speed - 20',
    '    motor A forward speed',
    'wait 1',
    'stop'
  ].join('\n'));

  assert.deepEqual(
    program.filter(node => node.type === 'motor').map(node => node.speed),
    [30, 80, 60, 40]
  );
  assert.deepEqual(program.slice(-2).map(node => node.type), ['wait', 'stop']);
});

test('selects and expands compile-time if/else branches', () => {
  const program = TextProgramming.parse([
    'set speed = 10',
    'if speed < 20:',
    '    set speed = speed + 5',
    '    motor A forward speed',
    'else:',
    '    set speed = 80',
    '    stop motor A',
    'wait speed'
  ].join('\n'));

  assert.deepEqual(program, [
    { type: 'variable-set', name: 'speed', expression: '10' },
    { type: 'variable-set', name: 'speed', expression: 'speed + 5' },
    { type: 'motor', motor: 'A', direction: 'fwd', speed: 15, speedExpression: 'speed' },
    { type: 'wait', seconds: 15, secondsExpression: 'speed' }
  ]);
  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /knex_motor_run/);
  assert.doesNotMatch(xml, /knex_stop_motors/);

  const elseProgram = TextProgramming.parse([
    'set speed = 30',
    'if speed >= 50:',
    '    motor A forward 90',
    'else:',
    '    set speed = speed + 10',
    '    stop motor B',
    'wait speed'
  ].join('\n'));
  assert.deepEqual(elseProgram, [
    { type: 'variable-set', name: 'speed', expression: '30' },
    { type: 'variable-set', name: 'speed', expression: 'speed + 10' },
    { type: 'stop', motor: 'B' },
    { type: 'wait', seconds: 40, secondsExpression: 'speed' }
  ]);
});

test('supports all numeric comparison operators and nested conditionals', () => {
  const cases = [
    ['1 == 1', true],
    ['1 != 2', true],
    ['1 < 2', true],
    ['2 <= 2', true],
    ['3 > 2', true],
    ['3 >= 3', true]
  ];
  for (const [condition, expected] of cases) {
    const program = TextProgramming.parse([
      `if ${condition}:`,
      '    output 1 red',
      'else:',
      '    output 1 green'
    ].join('\n'));
    assert.equal(program[0].value, expected ? 'red' : 'green');
  }

  const nested = TextProgramming.parse([
    'if 1 == 1:',
    '    if 2 > 1:',
    '        output 2 yellow',
    '    else:',
    '        output 2 red',
    'else:',
    '    output 2 green'
  ].join('\n'));
  assert.deepEqual(nested, [{ type: 'output', output: 1, value: 'yellow' }]);
});

test('preserves distance conditions for evaluation by the uploaded program', () => {
  const program = TextProgramming.parse([
    'set threshold = 100 + 50',
    'if distance(2) <= threshold:',
    '    motor A forward 30',
    'else:',
    '    stop motor A',
    'wait 1'
  ].join('\n'));

  assert.deepEqual(program, [
    { type: 'variable-set', name: 'threshold', expression: '100 + 50' },
    {
      type: 'runtime-if-distance',
      port: 2,
      operator: '<=',
      threshold: 150,
      thresholdExpression: 'threshold',
      thenBody: [{ type: 'motor', motor: 'A', direction: 'fwd', speed: 30 }],
      elseBody: [{ type: 'stop', motor: 'A' }]
    },
    { type: 'wait', seconds: 1 }
  ]);
  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /type="knex_if_sensor_distance"/);
  assert.match(xml, /<field name="PORT">2<\/field><field name="OPERATOR">&lt;=<\/field><field name="THRESHOLD">threshold<\/field>/);
  assert.match(xml, /<statement name="DO"><block type="knex_motor_run"/);
  assert.match(xml, /<statement name="ELSE"><block type="knex_stop_motors"/);
  assert.ok(TextProgramming.getCompletions('if').includes('if distance(1) < 100:'));
});

test('validates both if branches and their indentation', () => {
  assert.throws(() => TextProgramming.parse('if speed > 1:\n    wait 1'), /has not been assigned/);
  assert.throws(() => TextProgramming.parse('if 1:\n    wait 1'), /Conditions must compare numeric expressions/);
  assert.throws(() => TextProgramming.parse('if 1 == 1:\n  wait 1'), /Indent if\/else bodies by exactly 4 spaces/);
  assert.throws(() => TextProgramming.parse('if 1 == 1:\n    wait 1\n    else:\n        wait 2'), /else must align with its if/);
  assert.throws(() => TextProgramming.parse('if 1 == 1:\n    wait 1\nelse:'), /Else blocks need at least one/);
  assert.throws(() => TextProgramming.parse('if 1 == 1:\n    wait 1\nelse:\n    unknown'), /Unknown command/);
});

test('supports runtime variable comparisons and assignments in runtime branches', () => {
  const program = TextProgramming.parse([
    'set threshold = 100',
    'set speed = 20',
    'if distance(1) < threshold:',
    '    set speed = speed + 10',
    'else:',
    '    set speed = speed - 5',
    'if speed >= 25:',
    '    motor A forward speed',
    'else:',
    '    stop motor A'
  ].join('\n'));

  assert.deepEqual(program.slice(0, 2), [
    { type: 'variable-set', name: 'threshold', expression: '100' },
    { type: 'variable-set', name: 'speed', expression: '20' }
  ]);
  assert.equal(program[2].type, 'runtime-if-distance');
  assert.deepEqual(program[2].thenBody, [{ type: 'variable-set', name: 'speed', expression: 'speed + 10' }]);
  assert.deepEqual(program[2].elseBody, [{ type: 'variable-set', name: 'speed', expression: 'speed - 5' }]);
  assert.deepEqual(program[3], {
    type: 'runtime-if-variable',
    leftExpression: 'speed',
    operator: '>=',
    rightExpression: '25',
    thenBody: [{ type: 'motor', motor: 'A', direction: 'fwd', speed: null, speedExpression: 'speed' }],
    elseBody: [{ type: 'stop', motor: 'A' }]
  });
  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /type="knex_if_variable"/);
  assert.match(xml, /<field name="LEFT">speed<\/field><field name="OPERATOR">&gt;=<\/field><field name="RIGHT">25<\/field>/);
});

test('parses boolean precedence, grouping, and negation for runtime conditions', () => {
  const program = TextProgramming.parse([
    'set speed = 30',
    'set limit = 20',
    'if speed > limit and not (distance(1) < 100 or speed == 0):',
    '    wait 1',
    'else:',
    '    wait 2'
  ].join('\n'));

  assert.equal(program[2].type, 'runtime-if-boolean');
  assert.equal(program[2].condition.type, 'and');
  assert.equal(program[2].condition.children[0].type, 'compare');
  assert.equal(program[2].condition.children[1].type, 'not');
  assert.equal(program[2].condition.children[1].child.type, 'or');
  assert.match(TextProgramming.toBlocklyXml(program), /type="knex_if_boolean"/);
  assert.match(TextProgramming.toBlocklyXml(program), /speed &gt; limit and not \(distance\(1\) &lt; 100 or speed == 0\)/);
});

test('parses browser-calibrated named-colour conditions for live execution', () => {
  const program = TextProgramming.parse([
    'if colour(1) == red:',
    '    wait 1',
    'else:',
    '    wait 2'
  ].join('\n'));

  assert.equal(program[0].type, 'runtime-if-color');
  assert.deepEqual(
    { port: program[0].port, operator: program[0].operator, color: program[0].color },
    { port: 1, operator: '==', color: 'red' }
  );
  assert.match(TextProgramming.toBlocklyXml(program), /type="knex_if_sensor_color"/);
  assert.match(TextProgramming.toBlocklyXml(program), /<field name="COLOR">red<\/field>/);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'color(1) == red',
    {},
    (port, type) => type === 'color' && port === 1 ? 'red' : 'blue'
  ), true);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'colour(1) != red',
    {},
    () => 'green'
  ), true);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'speed > 10 or color(1) == red',
    { speed: 20 },
    () => { throw new Error('colour read should short-circuit'); }
  ), true);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'speed > 10 and color(1) == red',
    { speed: 20 },
    (port, type) => type === 'color' && port === 1 ? 'red' : 'blue'
  ), true);
  assert.throws(() => TextProgramming.evaluateRuntimeCondition(
    'color(1) == red',
    {},
    () => undefined
  ), /reading on port 1 is unavailable or invalid/);
  const mixedProgram = TextProgramming.parse('set speed = 20\nif speed > 10 and color(1) == red:\n    wait 1');
  assert.equal(mixedProgram[1].type, 'runtime-if-boolean');
  assert.match(TextProgramming.toBlocklyXml(mixedProgram), /type="knex_if_boolean"/);
  assert.throws(() => TextProgramming.parse('if color(7) == red:\n    wait 1'), /Colour sensor port must be from 1 to 6/);
  assert.throws(() => TextProgramming.parse('if color(1) > red:\n    wait 1'), /support only == and !=/);
  assert.throws(() => TextProgramming.parse('if color(1) == cyan:\n    wait 1'), /must compare against red, orange, yellow, green, blue, or violet/);
});

test('parses browser-calibrated light percentage conditions for live execution', () => {
  const program = TextProgramming.parse([
    'set threshold = 50',
    'if light(1) >= threshold:',
    '    wait 1',
    'else:',
    '    wait 2'
  ].join('\n'));

  assert.equal(program[1].type, 'runtime-if-light');
  assert.deepEqual(
    { channel: program[1].channel, port: program[1].port, operator: program[1].operator, threshold: program[1].threshold, thresholdExpression: program[1].thresholdExpression },
    { channel: 'light', port: 1, operator: '>=', threshold: 50, thresholdExpression: 'threshold' }
  );
  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /type="knex_if_sensor_light"/);
  assert.match(xml, /<field name="CHANNEL">light<\/field><field name="PORT">1<\/field><field name="OPERATOR">&gt;=<\/field><field name="THRESHOLD">threshold<\/field>/);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'light(1) > 50',
    {},
    (port, type) => type === 'light' && port === 1 ? 75 : 0
  ), true);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'light(1) == 50',
    {},
    () => 50
  ), true);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'speed > 10 or light(1) > 50',
    { speed: 20 },
    () => { throw new Error('light read should short-circuit'); }
  ), true);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'speed > 10 and light(1) > 50',
    { speed: 20 },
    (port, type) => type === 'light' && port === 1 ? 75 : 0
  ), true);
  assert.throws(() => TextProgramming.evaluateRuntimeCondition(
    'light(1) > 50',
    {},
    () => NaN
  ), /reading on port 1 is unavailable or invalid/);
  assert.throws(() => TextProgramming.evaluateRuntimeCondition(
    'light(1) > threshold',
    { threshold: 101 },
    () => 75
  ), /Light thresholds must be from 0 to 100 percent/);
  assert.throws(() => TextProgramming.parse('if light(7) > 50:\n    wait 1'), /Light sensor port must be from 1 to 6/);
  assert.throws(() => TextProgramming.parse('if light(1) > 101:\n    wait 1'), /Light thresholds must be from 0 to 100 percent/);
  assert.throws(() => TextProgramming.parse('if light(1) < -1:\n    wait 1'), /Light thresholds must be from 0 to 100 percent/);
  const secondChannel = TextProgramming.parse('if light2(1) < 20:\n    wait 1');
  assert.equal(secondChannel[0].channel, 'light2');
  assert.match(TextProgramming.toBlocklyXml(secondChannel), /<field name="CHANNEL">light2<\/field>/);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'light2(1) < 20',
    {},
    (port, type) => type === 'light2' && port === 1 ? 15 : 0
  ), true);
  const differenceChannel = TextProgramming.parse('if lightdiff(1) > 30:\n    wait 1');
  assert.equal(differenceChannel[0].channel, 'lightdiff');
  assert.match(TextProgramming.toBlocklyXml(differenceChannel), /<field name="CHANNEL">lightdiff<\/field>/);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'lightdiff(1) > 30',
    {},
    (port, type) => type === 'lightdiff' && port === 1 ? 40 : 0
  ), true);
  const mixedProgram = TextProgramming.parse('set limit = 50\nif color(1) == red and lightdiff(1) > limit:\n    wait 1');
  assert.equal(mixedProgram[1].type, 'runtime-if-boolean');
  assert.match(TextProgramming.toBlocklyXml(mixedProgram), /type="knex_if_boolean"/);
});

test('short-circuits runtime boolean conditions and validates their operands', () => {
  let sensorReads = 0;
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'speed > 10 or distance(1) < 100',
    { speed: 20 },
    () => { sensorReads++; return 0; }
  ), true);
  assert.equal(sensorReads, 0);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'speed < 10 and distance(1) < 100',
    { speed: 20 },
    () => { sensorReads++; return 0; }
  ), false);
  assert.equal(sensorReads, 0);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'not (speed > 10 or distance(1) < 100)',
    { speed: 0 },
    port => { sensorReads++; return port === 1 ? 0 : 0; }
  ), false);
  assert.equal(sensorReads, 1);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'distance(1) < 50',
    {},
    () => 40
  ), true);
  assert.equal(TextProgramming.evaluateRuntimeCondition(
    'distance(1) < 40',
    {},
    () => 40
  ), false);
  assert.throws(() => TextProgramming.parse('if 1 and:\n    wait 1'), /Conditions must compare/);
  assert.throws(() => TextProgramming.parse('if distance(1) < 2501 or speed < 2:\n    wait 1'), /Distance thresholds must be from 0 to 2500/);
});

test('validates runtime distance ports, thresholds, and branch variable initialization', () => {
  assert.throws(() => TextProgramming.parse('if distance(7) < 100:\n    wait 1'), /Distance sensor port must be from 1 to 6/);
  assert.throws(() => TextProgramming.parse('if distance(1) < 2501:\n    wait 1'), /thresholds must be from 0 to 2500 mm/);
  assert.throws(() => TextProgramming.parse('if distance(1) < missing:\n    wait 1'), /has not been assigned/);
  assert.throws(() => TextProgramming.parse('if distance(1) < 100:\n    set speed = 20\n    wait 1'), /must be assigned before a runtime branch or assigned in both branches/);
  const updatedAfterBranch = TextProgramming.parse('set speed = 10\nif distance(1) < 100:\n    set speed = 20\nwait speed');
  assert.equal(updatedAfterBranch.at(-1).seconds, null);
  assert.equal(updatedAfterBranch.at(-1).secondsExpression, 'speed');
});

test('displays interpolated numeric variables and clears the LCD', () => {
  const program = TextProgramming.parse([
    'set speed = 100',
    'for 3 times:',
    '    set speed = speed - 20',
    '    display line 1 "Speed: {speed}%"',
    'display line 2 "Ready"',
    'display clear'
  ].join('\n'));

  assert.deepEqual(
    program.filter(node => node.type === 'display-text').map(node => [node.line, node.text]),
    [[0, 'Speed: 80%'], [0, 'Speed: 60%'], [0, 'Speed: 40%'], [1, 'Ready']]
  );
  assert.deepEqual(program.at(-1), { type: 'display-clear' });
  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /knex_display_text/);
  assert.match(xml, /<field name="LINE">0<\/field><field name="TEXT">Speed: 80%<\/field>/);
  assert.match(xml, /knex_display_clear/);
  assert.ok(TextProgramming.getCompletions('display').includes('display line 1 "Speed: {speed}"'));
});

test('parses sensors as general value expressions in variables and display interpolation', () => {
  const program = TextProgramming.parse([
    'set d = distance(1)',
    'set b = button(2)',
    'set l = light(3)',
    'set l2 = light2(4)',
    'set ld = lightdiff(5)',
    'set t = timer()',
    'set r = random()',
    'display line 1 "Dist: {distance(1)}"',
    'display line 2 "Val: {d} mm"',
    'display line 3 "Timer: {timer()}"',
    'stop all'
  ].join('\n'));

  assert.equal(program.filter(n => n.type === 'variable-set').length, 7);
  const displays = program.filter(n => n.type === 'display-text');
  assert.equal(displays.length, 3);
  assert.equal(displays[0].text, 'Dist: {distance(1)}');
  assert.equal(displays[1].text, 'Val: {d} mm');
  assert.equal(displays[2].text, 'Timer: {timer()}');

  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /<field name="NAME">d<\/field><field name="VALUE">distance\(1\)<\/field>/);
  assert.match(xml, /<field name="NAME">l<\/field><field name="VALUE">light\(3\)<\/field>/);
  assert.match(xml, /<field name="TEXT">Dist: {distance\(1\)}<\/field>/);
});

test('validates display interpolation, line selection, and text size', () => {
  assert.throws(() => TextProgramming.parse('display "Speed: {speed}"'), /has not been assigned/);
  assert.throws(() => TextProgramming.parse('display line 5 "Hello"'), /Unknown command/);
  assert.throws(() => TextProgramming.parse('display "unmatched {speed"'), /unmatched braces/);
  assert.throws(() => TextProgramming.parse(`display "${'x'.repeat(121)}"`), /120 characters/);
  assert.throws(() => TextProgramming.parse('display "bad\\ntext"'), /control characters/);
});

test('reports source line and column for invalid syntax', () => {
  assert.throws(
    () => TextProgramming.parse('wait 1\nmotor A forward fast'),
    error => error instanceof SyntaxError && /line 2, column/.test(error.message)
  );
});

test('validates ranges and indentation', () => {
  assert.throws(() => TextProgramming.parse('motor A forward 0'), /from 1 to 100/);
  assert.throws(() => TextProgramming.parse('repeat 2:\n  wait 1'), /Indent loop bodies by exactly 4 spaces/);
  assert.throws(() => TextProgramming.parse('repeat 2:'), /need at least one indented command/);
  assert.throws(() => TextProgramming.parse('    wait 1'), /top-level commands start at column 1/);
});

test('bounds program size, repeat nesting, and autocomplete suggestions', () => {
  assert.throws(() => TextProgramming.parse('wait 1\n'.repeat(251)), /limited to 250 instructions/);
  const nested = `${Array.from({ length: 9 }, (_, depth) => `${'    '.repeat(depth)}repeat 1:`).join('\n')}\n${'    '.repeat(9)}wait 1`;
  assert.throws(() => TextProgramming.parse(nested), /at most 8 levels/);
  assert.throws(() => TextProgramming.parse('repeat 100:\n    repeat 100:\n        wait 1'), /Expanded programs are limited/);
  assert.throws(() => TextProgramming.parse('for 100 times:\n    wait 1\n    wait 2\n    wait 3'), /Programs are limited to 250 instructions/);
  assert.ok(TextProgramming.getCompletions('motor A').some(item => item.startsWith('motor A forward')));
  assert.deepEqual(TextProgramming.getCompletions('not-a-command'), []);
});

test('parses sound, display image, and thread commands with Blockly XML parity', () => {
  const program = TextProgramming.parse([
    'sound 0 wait',
    'sound 1 once at 80%',
    'stop sound',
    'display image 3',
    'display image clear',
    'stop thread',
    'stop all threads',
    'thread Beacon:',
    '    output 1 green',
    '    wait 0.5'
  ].join('\n'));

  assert.equal(program.length, 8);
  assert.equal(program[0].type, 'sound-output');
  assert.equal(program[0].soundId, 0);
  assert.equal(program[0].action, 1);
  assert.equal(program[0].volume, 100);

  assert.equal(program[1].type, 'sound-output');
  assert.equal(program[1].soundId, 1);
  assert.equal(program[1].action, 0);
  assert.equal(program[1].volume, 80);

  assert.equal(program[2].type, 'sound-stop');
  assert.equal(program[3].type, 'display-image');
  assert.equal(program[3].imageIndex, '3');
  assert.equal(program[4].type, 'display-image');
  assert.equal(program[4].imageIndex, 'clear');

  assert.equal(program[5].type, 'stop-thread');
  assert.equal(program[6].type, 'stop-all-threads');
  assert.equal(program[7].type, 'thread-definition');
  assert.equal(program[7].name, 'Beacon');

  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /<block type="knex_sound_output"><field name="SOUND_INDEX">0<\/field><field name="ACTION">1<\/field><field name="VOLUME">100<\/field>/);
  assert.match(xml, /<block type="knex_sound_output"><field name="SOUND_INDEX">1<\/field><field name="ACTION">0<\/field><field name="VOLUME">80<\/field>/);
  assert.match(xml, /<block type="knex_display_image"><field name="IMAGE_INDEX">3<\/field>/);
  assert.match(xml, /<block type="knex_display_image"><field name="IMAGE_INDEX">clear<\/field>/);
  assert.match(xml, /<block type="knex_stop_thread">/);
  assert.match(xml, /<block type="knex_stop_all_threads">/);
  assert.match(xml, /<block type="knex_thread_def" x="650" y="30"><field name="NAME">Beacon<\/field>/);
});

test('parses continuous loops, break, continue, and hardware tokens', () => {
  const program = TextProgramming.parse([
    'set t = timer()',
    'set r = random()',
    'loop:',
    '    if distance(2) < 150:',
    '        break',
    '    if random() > 0.5:',
    '        continue',
    '    motor A forward 40'
  ].join('\n'));

  assert.equal(program[0].type, 'variable-set');
  assert.equal(program[0].name, 't');
  assert.equal(program[1].type, 'variable-set');
  assert.equal(program[1].name, 'r');
  assert.equal(program[2].type, 'loop-forever');
  assert.equal(program[2].body.length, 3);
  assert.equal(program[2].body[0].type, 'runtime-if-distance');
  assert.equal(program[2].body[0].thenBody[0].type, 'loop-break');
  assert.equal(program[2].body[1].type, 'runtime-if-variable');
  assert.equal(program[2].body[1].thenBody[0].type, 'loop-continue');
  assert.equal(program[2].body[2].type, 'motor');

  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /<block type="knex_loop_forever">/);
  assert.match(xml, /<block type="knex_loop_break">/);
  assert.match(xml, /<block type="knex_loop_continue">/);
});

test('parses natural semantic aliases for TriLED and sensor LED/gain configurations', () => {
  const program = TextProgramming.parse([
    'set LED output 1 to YELLOW',
    'set led output 2 to green',
    'set led 1 to red',
    'set output 2 to not set',
    'output channel 0 green',
    'set sensor led 3 to on',
    'set sensor-gain 3 to S2',
    'stop all'
  ].join('\n'));

  const outputs = program.filter(n => n.type === 'output');
  assert.equal(outputs.length, 5);
  assert.deepEqual(outputs[0], { type: 'output', output: 0, value: 'yellow' });
  assert.deepEqual(outputs[1], { type: 'output', output: 1, value: 'green' });
  assert.deepEqual(outputs[2], { type: 'output', output: 0, value: 'red' });
  assert.deepEqual(outputs[3], { type: 'output', output: 1, value: 'notset' });
  assert.deepEqual(outputs[4], { type: 'output', output: 0, value: 'green' });

  const sled = program.find(n => n.type === 'sensor-led');
  assert.deepEqual(sled, { type: 'sensor-led', port: 3, state: 'ON' });

  const sgain = program.find(n => n.type === 'sensor-gain');
  assert.deepEqual(sgain, { type: 'sensor-gain', port: 3, gain: 2 });
});

test('validates sound, image, thread, and loop error conditions', () => {
  assert.throws(() => TextProgramming.parse('sound 256 wait'), /from 0 to 255/);
  assert.throws(() => TextProgramming.parse('sound 0 wait at 101%'), /from 0 to 100/);
  assert.throws(() => TextProgramming.parse('display image 32'), /from 0 to 31/);
  assert.throws(() => TextProgramming.parse('loop:\n  wait 1'), /Indent loop bodies by exactly 4 spaces/);
  assert.throws(() => TextProgramming.parse('loop:'), /need at least one indented command/);
  assert.throws(() => TextProgramming.parse('thread T1:\n    wait 1\nthread T1:\n    wait 1'), /already defined/);
  assert.throws(() => TextProgramming.parse('thread T1:\nwait 1'), /indented by exactly 4 spaces/);
  assert.ok(TextProgramming.getCompletions('sound').includes('sound 0 wait'));
  assert.ok(TextProgramming.getCompletions('display image').includes('display image 0'));
  assert.ok(TextProgramming.getCompletions('loop').includes('loop:'));
});

test('parses images bank directive and named expression presets for display image', () => {
  const program = TextProgramming.parse([
    'images robot_eyes',
    'display image neutral',
    'display image happy',
    'display image alert',
    'display image clear',
    'images dashboard',
    'display image system',
    'display image radar'
  ].join('\n'));

  assert.equal(program.length, 8);
  assert.deepEqual(program[0], { type: 'image-bank', preset: 'robot_eyes' });
  assert.deepEqual(program[1], { type: 'display-image', imageIndex: '0' });
  assert.deepEqual(program[2], { type: 'display-image', imageIndex: '9' });
  assert.deepEqual(program[3], { type: 'display-image', imageIndex: '11' });
  assert.deepEqual(program[4], { type: 'display-image', imageIndex: 'clear' });
  assert.deepEqual(program[5], { type: 'image-bank', preset: 'dashboard' });
  assert.deepEqual(program[6], { type: 'display-image', imageIndex: '0' });
  assert.deepEqual(program[7], { type: 'display-image', imageIndex: '1' });

  const xml = TextProgramming.toBlocklyXml(program);
  assert.match(xml, /<block type="knex_image_bank"><field name="PRESET">robot_eyes<\/field>/);
  assert.match(xml, /<block type="knex_display_image"><field name="IMAGE_INDEX">0<\/field>/);
  assert.match(xml, /<block type="knex_display_image"><field name="IMAGE_INDEX">9<\/field>/);
  assert.match(xml, /<block type="knex_display_image"><field name="IMAGE_INDEX">11<\/field>/);
  assert.match(xml, /<block type="knex_display_image"><field name="IMAGE_INDEX">clear<\/field>/);

  assert.throws(() => TextProgramming.parse('images unknown_bank'), /Unknown image bank preset/);
  assert.ok(TextProgramming.getCompletions('images').includes('images robot_eyes'));
  assert.ok(TextProgramming.getCompletions('display image').includes('display image happy'));
});

test('parses parameterized procedures and arguments with positional and keyword calls', () => {
  const code = [
    'def MoveArm(p_spd, p_sec):',
    '    motor A forward p_spd',
    '    wait p_sec',
    '    stop motor A',
    '',
    'MoveArm(50, 0.5)',
    'call MoveArm(p_spd=70, p_sec=1.0) times 2'
  ].join('\n');

  const ast = TextProgramming.parse(code);
  const proc = ast.find(n => n.type === 'procedure-definition');
  assert.ok(proc);
  assert.equal(proc.name, 'MoveArm');
  assert.deepEqual(proc.params, ['p_spd', 'p_sec']);

  const mainCmds = ast.filter(n => n.type !== 'procedure-definition');
  // First call: MoveArm(50, 0.5) emits set p_spd = 50, set p_sec = 0.5, procedure-call MoveArm
  assert.deepEqual(mainCmds[0], { type: 'variable-set', name: 'p_spd', expression: '50' });
  assert.deepEqual(mainCmds[1], { type: 'variable-set', name: 'p_sec', expression: '0.5' });
  assert.deepEqual(mainCmds[2], { type: 'procedure-call', name: 'MoveArm', times: 1, timesExpression: '1' });

  // Second call: call MoveArm(p_spd=70, p_sec=1.0) times 2
  assert.deepEqual(mainCmds[3], { type: 'variable-set', name: 'p_spd', expression: '70' });
  assert.deepEqual(mainCmds[4], { type: 'variable-set', name: 'p_sec', expression: '1.0' });
  assert.deepEqual(mainCmds[5], { type: 'procedure-call', name: 'MoveArm', times: 2, timesExpression: '2' });
});

test('parses procedure early return and rejects return outside procedures', () => {
  const code = [
    'procedure check_limit:',
    '    if distance(2) < 50:',
    '        return',
    '    motor A forward 40',
    '',
    'call check_limit'
  ].join('\n');

  const ast = TextProgramming.parse(code);
  const proc = ast.find(n => n.type === 'procedure-definition');
  assert.ok(proc);
  const ifNode = proc.body[0];
  assert.equal(ifNode.type, 'runtime-if-distance');
  assert.deepEqual(ifNode.thenBody[0], { type: 'procedure-return' });

  // XML compile parity
  const xml = TextProgramming.toBlocklyXml(ast);
  assert.ok(xml.includes('knex_procedure_return'));

  // Rejection tests
  assert.throws(() => TextProgramming.parse('motor A forward 40\nreturn'), /Return statement cannot be used outside a procedure/);
  assert.throws(() => TextProgramming.parse('thread T1:\n    return'), /Return statement cannot be used in thread/);
});

test('parses in-code drivetrain geometry configuration and lowers to Blockly XML', () => {
  const code = [
    'drivetrain left=C right=D wheel_diameter=32 track_width=110',
    'drive forward 20 cm at 40'
  ].join('\n');

  const ast = TextProgramming.parse(code);
  assert.deepEqual(ast[0], {
    type: 'drivetrain-config',
    left: 'C',
    right: 'D',
    wheelDiameter: 32,
    trackWidth: 110
  });

  const xml = TextProgramming.toBlocklyXml(ast);
  assert.ok(xml.includes('knex_drivetrain_config'));
  assert.ok(xml.includes('<field name="LEFT">C</field>'));
  assert.ok(xml.includes('<field name="RIGHT">D</field>'));
  assert.ok(xml.includes('<field name="WHEEL_DIAMETER">32</field>'));
  assert.ok(xml.includes('<field name="TRACK_WIDTH">110</field>'));
});

test('parses thread join and synchronization and lowers to Blockly XML', () => {
  const code = [
    'thread worker:',
    '    motor B forward 40',
    '    wait 0.2',
    '    stop motor B',
    '',
    'motor A forward 30',
    'wait for thread worker',
    'stop motor A'
  ].join('\n');

  const ast = TextProgramming.parse(code);
  const joinNode = ast.find(n => n.type === 'thread-join');
  assert.ok(joinNode);
  assert.equal(joinNode.name, 'worker');

  const xml = TextProgramming.toBlocklyXml(ast);
  assert.ok(xml.includes('knex_thread_join'));
  assert.ok(xml.includes('<field name="NAME">worker</field>'));
});

test('lowers dynamic array indexing to bounded switch ladder for size <= 8', () => {
  const code = [
    'array speeds[3]',
    'set i = timer()',
    'set speeds[i] = 60',
    'set active_speed = speeds[i]',
    'motor A forward active_speed'
  ].join('\n');

  const ast = TextProgramming.parse(code);
  assert.ok(ast.length > 0);
  const xml = TextProgramming.toBlocklyXml(ast);
  assert.ok(xml.includes('knex_if_variable') || xml.includes('knex_if_condition'));
  assert.ok(xml.includes('knex_motor_run'));
});

test('parses volume parameter for notes, tones, synths, and melodies with XML round-tripping', () => {
  const code = [
    'play note C4 for 1s at 50%',
    'note D4 at 30%',
    'play note C4 0.5s at 30%',
    'tone 880 for 0.2s at 25%',
    'tone 440 0.5s at 70%',
    'play synth laser at 40%',
    'play melody "star_wars" at 60%',
    'sound 0 wait at 80%'
  ].join('\n');

  const ast = TextProgramming.parse(code);
  assert.equal(ast.length, 8);

  assert.equal(ast[0].type, 'play-note');
  assert.equal(ast[0].note, 'C4');
  assert.equal(ast[0].duration, 1);
  assert.equal(ast[0].volume, 50);

  assert.equal(ast[1].type, 'play-note');
  assert.equal(ast[1].note, 'D4');
  assert.equal(ast[1].duration, 0.5);
  assert.equal(ast[1].volume, 30);

  assert.equal(ast[2].type, 'play-note');
  assert.equal(ast[2].note, 'C4');
  assert.equal(ast[2].duration, 0.5);
  assert.equal(ast[2].volume, 30);

  assert.equal(ast[3].type, 'tone');
  assert.equal(ast[3].frequency, 880);
  assert.equal(ast[3].duration, 0.2);
  assert.equal(ast[3].volume, 25);

  assert.equal(ast[4].type, 'tone');
  assert.equal(ast[4].frequency, 440);
  assert.equal(ast[4].duration, 0.5);
  assert.equal(ast[4].volume, 70);

  assert.equal(ast[5].type, 'play-synth');
  assert.equal(ast[5].effect, 'laser');
  assert.equal(ast[5].volume, 40);

  assert.equal(ast[6].type, 'play-melody');
  assert.equal(ast[6].melody, 'star_wars');
  assert.equal(ast[6].volume, 60);

  assert.equal(ast[7].type, 'sound-output');
  assert.equal(ast[7].volume, 80);

  const xml = TextProgramming.toBlocklyXml(ast);
  assert.match(xml, /<block type="knex_play_note">[\s\S]*?<field name="NOTE">C4<\/field>[\s\S]*?<field name="VOLUME">50<\/field>/);
  assert.match(xml, /<block type="knex_play_note">[\s\S]*?<field name="NOTE">D4<\/field>[\s\S]*?<field name="VOLUME">30<\/field>/);
  assert.match(xml, /<block type="knex_tone">[\s\S]*?<field name="FREQ">880<\/field>[\s\S]*?<field name="VOLUME">25<\/field>/);
  assert.match(xml, /<block type="knex_play_synth">[\s\S]*?<field name="EFFECT">laser<\/field>[\s\S]*?<field name="VOLUME">40<\/field>/);
  assert.match(xml, /<block type="knex_play_melody">[\s\S]*?<field name="MELODY">star_wars<\/field>[\s\S]*?<field name="VOLUME">60<\/field>/);
  assert.match(xml, /<block type="knex_sound_output">[\s\S]*?<field name="VOLUME">80<\/field>/);

  // Out of range volume validation
  assert.throws(() => TextProgramming.parse('play note C4 at 101%'), /from 0 to 100/);
  assert.throws(() => TextProgramming.parse('tone 440 for 0.5 at 120%'), /from 0 to 100/);
  assert.throws(() => TextProgramming.parse('play synth laser at 150%'), /from 0 to 100/);
  assert.throws(() => TextProgramming.parse('play melody "fanfare" at 200%'), /from 0 to 100/);
});

test('Variables assigned inside loop: do not require pre-loop assignment', () => {
  const code = `
loop:
    set claps = 1
    if claps == 1:
        motor A forward 40
`;
  const ast = TextProgramming.parse(code);
  assert.equal(ast.length, 1);
  assert.equal(ast[0].type, 'loop-forever');
  const xml = TextProgramming.compileToXml(code);
  assert.match(xml, /<block type="knex_loop_forever">/);
  assert.match(xml, /<field name="NAME">claps<\/field>/);
});

test('parses autonomous audio cues and robotic voice prompts with Blockly XML parity', () => {
  const code = [
    'cue ready',
    'cue obstacle nowait',
    'cue scan at 75%',
    'say "ready"',
    'say "go" nowait at 90%',
    'speak "stop" wait'
  ].join('\n');

  const ast = TextProgramming.parse(code);
  assert.equal(ast.length, 6);
  assert.equal(ast[0].type, 'audio-cue');
  assert.equal(ast[0].cue, 'ready');
  assert.equal(ast[0].wait, true);
  assert.equal(ast[0].volume, 100);

  assert.equal(ast[1].type, 'audio-cue');
  assert.equal(ast[1].cue, 'obstacle');
  assert.equal(ast[1].wait, false);
  assert.equal(ast[1].volume, 100);

  assert.equal(ast[2].type, 'audio-cue');
  assert.equal(ast[2].cue, 'scan');
  assert.equal(ast[2].wait, true);
  assert.equal(ast[2].volume, 75);

  assert.equal(ast[3].type, 'voice-say');
  assert.equal(ast[3].prompt, 'ready');
  assert.equal(ast[3].wait, true);
  assert.equal(ast[3].volume, 100);

  assert.equal(ast[4].type, 'voice-say');
  assert.equal(ast[4].prompt, 'go');
  assert.equal(ast[4].wait, false);
  assert.equal(ast[4].volume, 90);

  assert.equal(ast[5].type, 'voice-say');
  assert.equal(ast[5].prompt, 'stop');
  assert.equal(ast[5].wait, true);
  assert.equal(ast[5].volume, 100);

  const xml = TextProgramming.toBlocklyXml(ast);
  assert.match(xml, /<block type="knex_audio_cue">[\s\S]*?<field name="CUE">ready<\/field>[\s\S]*?<field name="WAIT">TRUE<\/field>/);
  assert.match(xml, /<block type="knex_audio_cue">[\s\S]*?<field name="CUE">obstacle<\/field>[\s\S]*?<field name="WAIT">FALSE<\/field>/);
  assert.match(xml, /<block type="knex_voice_say">[\s\S]*?<field name="PROMPT">ready<\/field>[\s\S]*?<field name="WAIT">TRUE<\/field>/);
  assert.match(xml, /<block type="knex_voice_say">[\s\S]*?<field name="PROMPT">go<\/field>[\s\S]*?<field name="WAIT">FALSE<\/field>[\s\S]*?<field name="VOLUME">90<\/field>/);
});

test('decompiles knex_wait_until, knex_switch_case, knex_array_decl, knex_array_set, and knex_synth_custom round-trip', () => {
  const { parseXmlTree } = require('../js/bytecode-ir.js');
  const TextXmlCompiler = require('../js/text-xml-compiler.js');

  function toDomElement(node) {
    const children = (node.children || []).map(toDomElement);
    return {
      tagName: node.tag,
      nodeType: 1,
      textContent: node.text || '',
      children,
      getAttribute: (k) => (node.attrs && Object.prototype.hasOwnProperty.call(node.attrs, k) ? node.attrs[k] : null),
      getElementsByTagName: (tag) => {
        const out = [];
        const walk = (el) => {
          for (const c of el.children) {
            if (c.tagName.toLowerCase() === tag.toLowerCase()) out.push(c);
            walk(c);
          }
        };
        walk({ children });
        return out;
      },
    };
  }

  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_array_decl">
            <field name="NAME">scores</field>
            <field name="SIZE">3</field>
            <next>
              <block type="knex_array_set">
                <field name="NAME">scores</field>
                <field name="INDEX">0</field>
                <field name="VALUE">42</field>
                <next>
                  <block type="knex_wait_until">
                    <field name="CONDITION">button(1) == 1</field>
                    <field name="TIMEOUT">2</field>
                    <next>
                      <block type="knex_synth_custom">
                        <field name="WAVEFORM">sawtooth</field>
                        <field name="START_FREQ">200</field>
                        <field name="END_FREQ">800</field>
                        <field name="DURATION">0.3</field>
                        <field name="VOLUME">85</field>
                      </block>
                    </next>
                  </block>
                </next>
              </block>
            </next>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const dom = toDomElement(parseXmlTree(xml));
  const text = TextXmlCompiler.workspaceToText(dom);
  assert.match(text, /array scores\[3\]/);
  assert.match(text, /set scores\[0\] = 42/);
  assert.match(text, /wait until button\(1\) == 1 timeout 2:/);
  assert.match(text, /synth sawtooth from 200 to 800 for 0\.3s at 85%/);

  const recompiledXml = TextProgramming.compileToXml(text);
  assert.match(recompiledXml, /<block type="knex_synth_custom">/);
  assert.match(recompiledXml, /<field name="WAVEFORM">sawtooth<\/field>/);

  const switchXml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_variable_set">
            <field name="NAME">state</field>
            <field name="VALUE">distance(1)</field>
            <next>
              <block type="knex_switch_case">
                <field name="EXPRESSION">state</field>
                <field name="CASE1">1</field>
                <statement name="DO1">
                  <block type="knex_wait">
                    <field name="SECONDS">0.5</field>
                  </block>
                </statement>
                <statement name="DEFAULT">
                  <block type="knex_wait">
                    <field name="SECONDS">0.1</field>
                  </block>
                </statement>
              </block>
            </next>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const switchText = TextXmlCompiler.workspaceToText(toDomElement(parseXmlTree(switchXml)));
  assert.match(switchText, /Switch state/);
  assert.match(switchText, /Case 1/);
  assert.match(switchText, /Default/);
  assert.match(switchText, /EndSwitch/);
  const recompiledSwitchXml = TextProgramming.compileToXml(switchText);
  assert.match(recompiledSwitchXml, /<block type="knex_if_variable">|<block type="knex_if_boolean">/);
});

test('KinexBasic compiles and round-trips beacon status/color commands', () => {
  const { parseXmlTree } = require('../js/bytecode-ir.js');
  const TextXmlCompiler = require('../js/text-xml-compiler.js');

  function toDomElement(node) {
    const children = (node.children || []).map(toDomElement);
    return {
      tagName: node.tag,
      nodeType: 1,
      textContent: node.text || '',
      children,
      getAttribute: (k) => (node.attrs && Object.prototype.hasOwnProperty.call(node.attrs, k) ? node.attrs[k] : null),
      getElementsByTagName: (tag) => {
        const out = [];
        const walk = (el) => {
          for (const c of el.children) {
            if (c.tagName.toLowerCase() === tag.toLowerCase()) out.push(c);
            walk(c);
          }
        };
        walk({ children });
        return out;
      },
    };
  }

  const src = [
    'beacon status ok',
    'beacon caution',
    'beacon red',
    'beacon off'
  ].join('\n');
  const xml = TextProgramming.compileToXml(src);
  assert.match(xml, /<block type="knex_beacon">\s*<field name="VALUE">green<\/field>/);
  assert.match(xml, /<block type="knex_beacon">\s*<field name="VALUE">yellow<\/field>/);
  assert.match(xml, /<block type="knex_beacon">\s*<field name="VALUE">red<\/field>/);
  assert.match(xml, /<block type="knex_beacon">\s*<field name="VALUE">off<\/field>/);

  const decompiled = TextProgramming.workspaceXmlToText(toDomElement(parseXmlTree(xml)));
  assert.match(decompiled, /beacon green/);
  assert.match(decompiled, /beacon yellow/);
  assert.match(decompiled, /beacon red/);
  assert.match(decompiled, /beacon off/);

  const roundtripXml = TextProgramming.compileToXml(decompiled);
  assert.match(roundtripXml, /<block type="knex_beacon">\s*<field name="VALUE">green<\/field>/);
  assert.match(roundtripXml, /<block type="knex_beacon">\s*<field name="VALUE">off<\/field>/);
});

test('workspaceToText decompiles standard Blockly controls_if, loops, logic, math, variables, and sensor value blocks', () => {
  function parseXmlTree(xml) {
    const tokens = [];
    const tagPattern = /<(\/?)([A-Za-z0-9_:-]+)([^>]*)(\/?)>/g;
    let lastIndex = 0;
    let match;
    while ((match = tagPattern.exec(xml))) {
      if (match.index > lastIndex) tokens.push({ type: 'text', value: xml.slice(lastIndex, match.index) });
      const attrMap = {};
      const attrPattern = /([A-Za-z0-9_:-]+)="([^"]*)"/g;
      let attrMatch;
      while ((attrMatch = attrPattern.exec(match[3]))) attrMap[attrMatch[1]] = attrMatch[2];
      tokens.push({ type: match[1] ? 'close' : 'open', name: match[2], attrs: attrMap, selfClosing: Boolean(match[4]) });
      lastIndex = tagPattern.lastIndex;
    }
    const root = { tagName: 'root', attrs: {}, children: [], text: '' };
    const stack = [root];
    for (const tok of tokens) {
      if (tok.type === 'text') stack[stack.length - 1].text += tok.value;
      else if (tok.type === 'open') {
        const node = { tagName: tok.name, attrs: tok.attrs, children: [], text: '' };
        stack[stack.length - 1].children.push(node);
        if (!tok.selfClosing) stack.push(node);
      } else if (tok.type === 'close' && stack.length > 1) stack.pop();
    }
    return root.children[0];
  }
  function toDomElement(node) {
    return {
      tagName: node.tagName,
      textContent: node.text,
      children: node.children.map(toDomElement),
      getAttribute(n) { return Object.prototype.hasOwnProperty.call(node.attrs, n) ? node.attrs[n] : null; },
      getElementsByTagName(n) {
        const out = [];
        for (const c of this.children) {
          if (c.tagName.toLowerCase() === n.toLowerCase()) out.push(c);
          out.push(...c.getElementsByTagName(n));
        }
        return out;
      },
    };
  }

  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="variables_set">
            <field name="VAR">speed</field>
            <value name="VALUE"><block type="math_number"><field name="NUM">30</field></block></value>
            <next>
              <block type="controls_if">
                <value name="IF0">
                  <block type="logic_compare">
                    <field name="OP">EQ</field>
                    <value name="A"><block type="knex_button_value"><field name="PORT">1</field></block></value>
                    <value name="B"><block type="math_number"><field name="NUM">1</field></block></value>
                  </block>
                </value>
                <statement name="DO0">
                  <block type="knex_motor_run"><field name="MOTOR">A</field><field name="DIRECTION">fwd</field><field name="SPEED">30</field></block>
                </statement>
                <statement name="ELSE">
                  <block type="controls_repeat_ext">
                    <value name="TIMES"><shadow type="math_number"><field name="NUM">2</field></shadow></value>
                    <statement name="DO">
                      <block type="knex_wait"><field name="SECONDS">1</field></block>
                    </statement>
                  </block>
                </statement>
              </block>
            </next>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const decompiled = TextProgramming.workspaceXmlToText(toDomElement(parseXmlTree(xml)));
  assert.match(decompiled, /set speed = 30/);
  assert.match(decompiled, /if button\(1\) == 1:/);
  assert.match(decompiled, /motor A forward 30/);
  assert.match(decompiled, /else:/);
  assert.match(decompiled, /repeat 2:/);
  assert.match(decompiled, /wait 1/);
  // Must also parse cleanly back into KinexBasic AST
  assert.doesNotThrow(() => TextProgramming.parse(decompiled));
});

test('every knex_* block type emitted by text-xml-compiler is defined in blocks.js and generators.js', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const xmlCompilerSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'text-xml-compiler.js'), 'utf8');
  const blocksSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'blocks.js'), 'utf8');
  const generatorsSrc = fs.readFileSync(path.join(__dirname, '..', 'js', 'generators.js'), 'utf8');

  const emitted = new Set([...xmlCompilerSrc.matchAll(/['"](knex_[a-z0-9_]+)['"]/g)].map(m => m[1]));
  const defined = new Set([...blocksSrc.matchAll(/Blockly\.Blocks\['(knex_[a-z0-9_]+)'\]/g)].map(m => m[1]));
  const generated = new Set([...generatorsSrc.matchAll(/forBlock\['(knex_[a-z0-9_]+)'\]/g)].map(m => m[1]));

  assert.deepEqual([...emitted].filter(b => !defined.has(b)), []);
  assert.deepEqual([...emitted].filter(b => !generated.has(b)), []);
});

test('normalizes equivalent binary button comparisons (> 0, >= 1, < 1, <= 0, reversed) and decompiles Blockly logic_compare', () => {
  const code = [
    'if button(1) > 0:',
    '    motor A forward 30',
    'if button(2) >= 1:',
    '    motor A forward 30',
    'if button(3) < 1:',
    '    stop all',
    'if button(4) <= 0:',
    '    stop all',
    'if 0 < button(5):',
    '    wait 0.2',
    'while button(1) > 0 max 5:',
    '    wait 0.1'
  ].join('\n');

  const ast = TextProgramming.parse(code);
  assert.equal(ast[0].source, 'button(1) == 1');
  assert.equal(ast[1].source, 'button(2) == 1');
  assert.equal(ast[2].source, 'button(3) == 0');
  assert.equal(ast[3].source, 'button(4) == 0');
  assert.equal(ast[4].source, 'button(5) == 1');
  assert.equal(ast[5].source, 'button(1) == 1');

  const xml = TextProgramming.toBlocklyXml(ast);
  assert.ok(xml.includes('button(1) == 1'));
  assert.ok(xml.includes('button(3) == 0'));

  // Invalid button comparisons still fail cleanly
  assert.throws(() => TextProgramming.parse('if button(1) < 0:\n    wait 1'), /Button conditions only return 0 or 1/);
  assert.throws(() => TextProgramming.parse('if button(1) > 1:\n    wait 1'), /Button conditions only return 0 or 1/);
  assert.throws(() => TextProgramming.parse('if button(1) == 2:\n    wait 1'), /Button conditions must compare against 0 or 1/);

  // Blockly controls_if with button(1) > 0 decompiles to canonical button(1) == 1
  const blocklyXml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="controls_if">
            <value name="IF0">
              <block type="logic_compare">
                <field name="OP">GT</field>
                <value name="A"><block type="knex_button_value"><field name="PORT">1</field></block></value>
                <value name="B"><block type="math_number"><field name="NUM">0</field></block></value>
              </block>
            </value>
            <statement name="DO0">
              <block type="knex_motor_run"><field name="MOTOR">A</field><field name="DIRECTION">fwd</field><field name="SPEED">30</field></block>
            </statement>
          </block>
        </statement>
      </block>
    </xml>
  `;
  const { parseXmlTree } = require('../js/bytecode-ir');
  function toDomElement(node) {
    return {
      tagName: node.tag,
      nodeType: 1,
      getAttribute(name) { return (node.attrs && name in node.attrs) ? node.attrs[name] : null; },
      get textContent() { return node.text || ''; },
      get children() { return (node.children || []).filter(c => c.tag).map(toDomElement); },
      getElementsByTagName(tagName) {
        const out = [];
        const walk = (n) => {
          for (const c of (n.children || [])) {
            if (!c.tag) continue;
            if (c.tag.toLowerCase() === tagName.toLowerCase()) out.push(toDomElement(c));
            walk(c);
          }
        };
        walk(node);
        return out;
      }
    };
  }
  const decompiled = TextProgramming.workspaceXmlToText(toDomElement(parseXmlTree(blocklyXml)));
  assert.match(decompiled, /if button\(1\) == 1:/);
  assert.doesNotThrow(() => TextProgramming.parse(decompiled));
});

test('escapeQuotedText escapes backslashes before quotes for display, melody, and say decompilation', () => {
  const TextXmlCompiler = require('../js/text-xml-compiler.js');
  const { parseXmlTree } = require('../js/bytecode-ir.js');

  assert.equal(TextXmlCompiler.escapeQuotedText('C:\\bot\\"hi"'), 'C:\\\\bot\\\\\\"hi\\"');

  const rawText = 'C:\\bot\\"hi"';
  const escapedXmlText = TextXmlCompiler.xmlEscape(rawText);
  const blocklyXml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_display_text">
            <field name="LINE">1</field>
            <field name="TEXT">${escapedXmlText}</field>
            <next>
              <block type="knex_play_melody">
                <field name="MELODY">${escapedXmlText}</field>
                <field name="VOLUME">100</field>
                <next>
                  <block type="knex_voice_say">
                    <field name="PROMPT">${escapedXmlText}</field>
                    <field name="WAIT">TRUE</field>
                    <field name="VOLUME">100</field>
                  </block>
                </next>
              </block>
            </next>
          </block>
        </statement>
      </block>
    </xml>
  `;

  function toDomElement(node) {
    return {
      tagName: node.tag,
      nodeType: 1,
      getAttribute(name) { return (node.attrs && name in node.attrs) ? node.attrs[name] : null; },
      get textContent() { return node.text || ''; },
      get children() { return (node.children || []).filter(c => c.tag).map(toDomElement); },
      getElementsByTagName(tagName) {
        const out = [];
        const walk = (n) => {
          for (const c of (n.children || [])) {
            if (!c.tag) continue;
            if (c.tag.toLowerCase() === tagName.toLowerCase()) out.push(toDomElement(c));
            walk(c);
          }
        };
        walk(node);
        return out;
      }
    };
  }

  const decompiled = TextProgramming.workspaceXmlToText(toDomElement(parseXmlTree(blocklyXml)));
  assert.ok(decompiled.includes('display line 1 "C:\\\\bot\\\\\\"hi\\""'), 'escapes display text backslashes and quotes');
  assert.ok(decompiled.includes('play melody "C:\\\\bot\\\\\\"hi\\""'), 'escapes melody name backslashes and quotes');
  assert.ok(decompiled.includes('say "C:\\\\bot\\\\\\"hi\\""'), 'escapes voice say prompt backslashes and quotes');

  const displayLine = decompiled.split('\n').find(l => l.startsWith('display line 1'));
  const reparsed = TextProgramming.parse(displayLine);
  assert.equal(reparsed[0].text, rawText);
});

