const assert = require('node:assert/strict');
const test = require('node:test');

const KnexLdModel = require('../js/ld-model.js');
const KnexLdTranspiler = require('../js/ld-transpiler.js');
const KnexTextProgramming = require('../js/text-programming.js');

const {
  ContactType,
  CoilType,
  BlockType,
  Contact,
  Coil,
  ParallelBranch,
  FunctionBlock,
  LadderDiagram,
  create3WireMotorStarter,
  createTimerDelayedStart
} = KnexLdModel;

const {
  ldToKinexBasic,
  ldToBlocklyXml,
  kinexBasicToLd
} = KnexLdTranspiler;

test('KnexLdTranspiler: transpiles 3-wire motor starter to KinexBasic PLC scan cycle', () => {
  const diagram = create3WireMotorStarter();
  const kbas = ldToKinexBasic(diagram, { scanRateHz: 50, speed: 100 });

  assert.ok(kbas.includes('loop:'), 'Should generate infinite PLC scan loop');
  assert.ok(kbas.includes('button(1) == 1'), 'Start PB should map to button(1) == 1');
  assert.ok(kbas.includes('button(2) == 0'), 'NC Stop PB should map to button(2) == 0');
  assert.ok(kbas.includes('motor_a == 1'), 'Motor Aux contact should map to motor_a == 1');
  assert.ok(kbas.includes('motor A forward 100'), 'Should energize Motor A');
  assert.ok(kbas.includes('stop motor A'), 'Should de-energize Motor A on else branch');
  assert.ok(kbas.includes('wait 0.02'), 'Should wait for 20ms scan interval (50 Hz)');

  // Verify KinexBasic can be parsed by KnexTextProgramming
  const parsed = KnexTextProgramming.parse(kbas);
  assert.ok(parsed, 'Generated KinexBasic should parse cleanly with KnexTextProgramming');
});

test('KnexLdTranspiler: transpiles timer delayed start (TON) to KinexBasic', () => {
  const diagram = createTimerDelayedStart({ delayMs: 1500 });
  const kbas = ldToKinexBasic(diagram, { scanRateHz: 50 });

  assert.ok(kbas.includes('t1_et = t1_et + 20'), 'Should accumulate timer ET by 20ms per scan');
  assert.ok(kbas.includes('t1_et >= 1500'), 'Should check PT threshold of 1500ms');
  assert.ok(kbas.includes('set t1_q = 1'), 'Should set done bit Q when threshold met');
  assert.ok(kbas.includes('t1_q == 1'), 'Rung 1 should test t1_q == 1');
  assert.ok(kbas.includes('motor A forward 100'), 'Motor should energize when timer done');

  const parsed = KnexTextProgramming.parse(kbas);
  assert.ok(parsed, 'Timer KinexBasic should parse cleanly');
});

test('KnexLdTranspiler: transpiles LadderDiagram to Blockly XML', () => {
  const diagram = create3WireMotorStarter();
  const xml = ldToBlocklyXml(diagram);

  assert.ok(xml.startsWith('<xml'), 'Should produce valid Blockly XML opening tag');
  assert.ok(xml.includes('knex_loop_forever'), 'Should contain loop_forever block');
  assert.ok(xml.includes('knex_motor_run'), 'Should contain motor_run block');
});

test('KnexLdTranspiler: reverse transpiles KinexBasic to LadderDiagram', () => {
  const kbas = `
set motor_a = 0
loop:
    if (button(1) == 1 or motor_a == 1) and button(2) == 0:
        motor A forward 100
    else:
        stop motor A
    wait 0.02
  `;

  const diagram = kinexBasicToLd(kbas);
  assert.equal(diagram.rungs.length, 1, 'Should create 1 rung');

  const rung = diagram.rungs[0];
  assert.ok(rung.elements.length >= 2, 'Should contain logic elements and coil');

  // Verify parallel branch was created for button(1) or motor_a
  const branch = rung.elements.find(el => el.type === 'branch' || el.type === 'parallel_branch');
  assert.ok(branch, 'Should reconstruct parallel branch');
  assert.equal(branch.branches.length, 2, 'Should have 2 parallel paths');

  // Verify coil was created
  const coil = rung.elements.find(el => el.type === 'coil');
  assert.ok(coil, 'Should reconstruct coil');
  assert.equal(coil.tag, '%Q0.0', 'Motor A should map to %Q0.0');
  assert.equal(coil.coilType, CoilType.NORMAL, 'Should be Normal coil due to else stop branch');
});

test('KnexLdTranspiler: supports SET and RESET coils', () => {
  const diagram = new LadderDiagram({ title: 'Set Reset Test' });
  const rung0 = diagram.addRung('Rung 0: Set latch');
  rung0.addElement(new Contact({ contactType: ContactType.NO, tag: '%I1.1' }));
  rung0.addElement(new Coil({ coilType: CoilType.SET, tag: '%Q0.0' }));

  const rung1 = diagram.addRung('Rung 1: Reset latch');
  rung1.addElement(new Contact({ contactType: ContactType.NO, tag: '%I1.2' }));
  rung1.addElement(new Coil({ coilType: CoilType.RESET, tag: '%Q0.0' }));

  const kbas = ldToKinexBasic(diagram);
  assert.ok(kbas.includes('button(1) == 1:'), 'Rung 0 condition');
  assert.ok(kbas.includes('motor A forward 100'), 'Set action');
  assert.ok(kbas.includes('button(2) == 1:'), 'Rung 1 condition');
  assert.ok(kbas.includes('stop motor A'), 'Reset action');
  // Neither rung should have an 'else:' because they are Set/Reset coils
  assert.equal(kbas.includes('else:'), false, 'Set/Reset coils should not emit else branches');
});

test('KnexLdTranspiler: supports CTU counter and edge contacts', () => {
  const diagram = new LadderDiagram({ title: 'Counter and Edge Test' });
  const rung0 = diagram.addRung('Rung 0: Pulse counter');
  rung0.addElement(new Contact({ contactType: ContactType.RISING, tag: '%I1.1' }));
  rung0.addElement(new FunctionBlock({
    blockType: BlockType.CTU,
    tag: 'C1',
    parameters: { PV: 10 }
  }));

  const rung1 = diagram.addRung('Rung 1: Done indicator');
  rung1.addElement(new Contact({ contactType: ContactType.NO, tag: 'C1.Q' }));
  rung1.addElement(new Coil({ coilType: CoilType.NEGATED, tag: '%Q0.1' }));

  const kbas = ldToKinexBasic(diagram, { scanRateHz: 25 });
  assert.ok(kbas.includes('c1_cv = c1_cv + 1'), 'Counter should increment');
  assert.ok(kbas.includes('c1_cv >= 10'), 'Counter should test PV');
  assert.ok(kbas.includes('c1_q == 1'), 'Rung 1 condition on C1.Q');
  assert.ok(kbas.includes('stop motor B'), 'Negated coil on Motor B when condition true');
  assert.ok(kbas.includes('motor B forward 100'), 'Negated coil on Motor B when condition false');
  assert.ok(kbas.includes('wait 0.04'), '25 Hz scan rate period (40ms)');

  const parsed = KnexTextProgramming.parse(kbas);
  assert.ok(parsed, 'Generated counter KinexBasic should parse cleanly');
});

test('KnexLdTranspiler: tag mapping helpers resolve aliases and addresses', () => {
  const diagram = new LadderDiagram();
  diagram.addTag('StartPB', '%I1.3');
  diagram.addTag('ConveyorMotor', '%Q0.2');

  assert.equal(KnexLdTranspiler.tagToHardwareToken('StartPB', diagram), 'button(3)');
  assert.equal(KnexLdTranspiler.tagToHardwareToken('ConveyorMotor', diagram), 'motor_c');
  assert.equal(KnexLdTranspiler.tagToMotorPort('ConveyorMotor', diagram), 'C');
  assert.equal(KnexLdTranspiler.tagToMotorPort('StartPB', diagram), null);
  assert.equal(KnexLdTranspiler.tagToEdgeVar('StartPB', diagram), 'button_3_prev');
});

test('KnexLdTranspiler: reverse transpiles event-driven and while statements to Ladder Diagram', () => {
  const kbas = [
    'when button(1) pressed:',
    '  motor A forward 100',
    'endwhen',
    'when button(2) released:',
    '  motor A stop',
    'endwhen',
    'when distance(1) < 25:',
    '  motor B reverse 80',
    'endwhen'
  ].join('\n');

  const diagram = KnexLdTranspiler.kinexBasicToLd(kbas, { name: 'Event Driven System' });
  assert.equal(diagram.rungs.length, 3);

  // Rung 0: Rising edge button 1 -> Motor A
  const rung0 = diagram.rungs[0];
  assert.equal(rung0.elements[0].type, 'contact');
  assert.equal(rung0.elements[0].contactType, 'RISING');
  assert.equal(rung0.elements[0].tag, '%I1.1');
  assert.equal(rung0.elements[1].type, 'coil');
  assert.equal(rung0.elements[1].tag, '%Q0.0');

  // Rung 1: Falling edge button 2 -> Motor A stop (Reset coil)
  const rung1 = diagram.rungs[1];
  assert.equal(rung1.elements[0].contactType, 'FALLING');
  assert.equal(rung1.elements[0].tag, '%I1.2');
  assert.equal(rung1.elements[1].coilType, 'RESET');

  // Rung 2: Distance sensor contact < 25 -> Motor B
  const rung2 = diagram.rungs[2];
  assert.equal(rung2.elements[0].type, 'contact');
  assert.equal(rung2.elements[0].tag, '%I2.1');
  assert.ok(rung2.elements[0].label.includes('< 25mm'));
  assert.equal(rung2.elements[1].tag, '%Q0.1');
});

test('KnexLdTranspiler: decompiles standalone top-level statements with %AlwaysTrue contacts', () => {
  const kbas = [
    'motor A forward 30',
    'wait 1',
    'stop motor A'
  ].join('\n');

  const diagram = KnexLdTranspiler.kinexBasicToLd(kbas, { name: 'Linear Program' });
  assert.equal(diagram.rungs.length, 2);

  // Rung 0: Run Motor A
  const rung0 = diagram.rungs[0];
  assert.equal(rung0.elements[0].type, 'contact');
  assert.equal(rung0.elements[0].tag, '%AlwaysTrue');
  assert.equal(rung0.elements[1].type, 'coil');
  assert.equal(rung0.elements[1].tag, '%Q0.0');
  assert.equal(rung0.elements[1].coilType, CoilType.NORMAL);

  // Rung 1: Stop Motor A (Reset)
  const rung1 = diagram.rungs[1];
  assert.equal(rung1.elements[0].type, 'contact');
  assert.equal(rung1.elements[0].tag, '%AlwaysTrue');
  assert.equal(rung1.elements[1].type, 'coil');
  assert.equal(rung1.elements[1].tag, '%Q0.0');
  assert.equal(rung1.elements[1].coilType, CoilType.RESET);

  // Verify %AlwaysTrue contact evaluates to 1 in simulation
  const tagVal = KnexLdModel.readTagValue({}, '%AlwaysTrue');
  assert.equal(tagVal, 1, '%AlwaysTrue tag should evaluate to 1 (true)');
});
