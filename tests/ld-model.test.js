const assert = require('node:assert/strict');
const test = require('node:test');
const KnexLdModel = require('../js/ld-model.js');

const {
  ContactType,
  CoilType,
  BlockType,
  Contact,
  Coil,
  ParallelBranch,
  FunctionBlock,
  Rung,
  LadderDiagram,
  evaluateScanCycle,
  create3WireMotorStarter,
  createTimerDelayedStart,
  createConveyorCounter,
  createSortingCellInterlock,
  createTwoHandSafety
} = KnexLdModel;

test('KnexLdModel: creates diagram with contacts, coils, and rungs', () => {
  const diagram = new LadderDiagram({ title: 'Basic Rung Test' });
  const rung = diagram.addRung('Rung 0: Simple Pushbutton to Motor');

  rung.addElement(new Contact({ contactType: ContactType.NO, tag: '%I1.1', label: 'PB1' }));
  rung.addElement(new Coil({ coilType: CoilType.NORMAL, tag: '%Q0.0', label: 'MotorA' }));

  assert.equal(diagram.rungs.length, 1);
  assert.equal(diagram.rungs[0].elements.length, 2);
  assert.equal(diagram.rungs[0].elements[0].type, 'contact');
  assert.equal(diagram.rungs[0].elements[1].type, 'coil');

  const validation = diagram.validate();
  assert.equal(validation.valid, true);
  assert.equal(validation.errors.length, 0);
});

test('KnexLdModel: evaluates Normally Open (NO) and Normally Closed (NC) contacts', () => {
  const diagram = new LadderDiagram({ title: 'NO and NC Contacts' });

  // Rung 0: NO contact -> MotorA
  const rung0 = diagram.addRung('Rung 0');
  rung0.addElement(new Contact({ contactType: ContactType.NO, tag: 'PB_NO' }));
  rung0.addElement(new Coil({ coilType: CoilType.NORMAL, tag: 'MotorA' }));

  // Rung 1: NC contact -> MotorB
  const rung1 = diagram.addRung('Rung 1');
  rung1.addElement(new Contact({ contactType: ContactType.NC, tag: 'PB_NC' }));
  rung1.addElement(new Coil({ coilType: CoilType.NORMAL, tag: 'MotorB' }));

  // Case 1: PB_NO = false, PB_NC = false
  let state = { PB_NO: false, PB_NC: false };
  let result = evaluateScanCycle(diagram, state);
  assert.equal(result.state.MotorA, false, 'MotorA should be OFF when NO contact input is false');
  assert.equal(result.state.MotorB, true, 'MotorB should be ON when NC contact input is false');
  assert.equal(result.telemetry.rungs[rung0.id].active, false);
  assert.equal(result.telemetry.rungs[rung1.id].active, true);

  // Case 2: PB_NO = true, PB_NC = true
  state = { PB_NO: true, PB_NC: true };
  result = evaluateScanCycle(diagram, state);
  assert.equal(result.state.MotorA, true, 'MotorA should be ON when NO contact input is true');
  assert.equal(result.state.MotorB, false, 'MotorB should be OFF when NC contact input is true');
  assert.equal(result.telemetry.rungs[rung0.id].active, true);
  assert.equal(result.telemetry.rungs[rung1.id].active, false);
});

test('KnexLdModel: evaluates Negated Coil', () => {
  const diagram = new LadderDiagram();
  const rung = diagram.addRung('Negated Coil Test');
  rung.addElement(new Contact({ contactType: ContactType.NO, tag: 'Switch' }));
  rung.addElement(new Coil({ coilType: CoilType.NEGATED, tag: 'Indicator' }));

  // Switch OFF -> Coil receives FALSE -> sets Indicator to TRUE
  let res = evaluateScanCycle(diagram, { Switch: false });
  assert.equal(res.state.Indicator, true);

  // Switch ON -> Coil receives TRUE -> sets Indicator to FALSE
  res = evaluateScanCycle(diagram, { Switch: true });
  assert.equal(res.state.Indicator, false);
});

test('KnexLdModel: evaluates classical 3-wire motor start/stop seal-in latch circuit', () => {
  const diagram = create3WireMotorStarter({
    startTag: 'StartPB',
    stopTag: 'StopPB',
    motorTag: 'MotorA'
  });

  // Cycle 1: Idle state (Start=0, Stop=0 [Stop button is unpressed, NC contact conducts])
  let state = { StartPB: false, StopPB: false, MotorA: false };
  let res = evaluateScanCycle(diagram, state);
  assert.equal(res.state.MotorA, false, 'Motor should initially be stopped');

  // Cycle 2: Press StartPB (Start=1, Stop=0)
  state = Object.assign({}, res.state, { StartPB: true, StopPB: false });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state.MotorA, true, 'Motor should energize when Start is pressed');

  // Cycle 3: Release StartPB (Start=0, Stop=0) -> Seal-In latch keeps Motor ON!
  state = Object.assign({}, res.state, { StartPB: false, StopPB: false });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state.MotorA, true, 'Motor should stay sealed in and energized after Start release');

  // Cycle 4: Another cycle with Start=0, Stop=0 -> Still sealed in
  state = Object.assign({}, res.state);
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state.MotorA, true, 'Motor continues running');

  // Cycle 5: Press StopPB (StopPB = true -> NC contact opens, breaks power)
  state = Object.assign({}, res.state, { StartPB: false, StopPB: true });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state.MotorA, false, 'Motor should de-energize when Stop is pressed');

  // Cycle 6: Release StopPB (Start=0, Stop=0) -> Motor stays OFF (seal-in broken)
  state = Object.assign({}, res.state, { StartPB: false, StopPB: false });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state.MotorA, false, 'Motor should remain OFF after Stop is released');
});

test('KnexLdModel: evaluates SET (latch) and RESET (unlatch) coils', () => {
  const diagram = new LadderDiagram();

  // Rung 0: SetCondition -> (S) LatchBit
  const rung0 = diagram.addRung('Rung 0: Latch');
  rung0.addElement(new Contact({ contactType: ContactType.NO, tag: 'SetCmd' }));
  rung0.addElement(new Coil({ coilType: CoilType.SET, tag: 'MemoryBit' }));

  // Rung 1: ResetCondition -> (R) LatchBit
  const rung1 = diagram.addRung('Rung 1: Unlatch');
  rung1.addElement(new Contact({ contactType: ContactType.NO, tag: 'ResetCmd' }));
  rung1.addElement(new Coil({ coilType: CoilType.RESET, tag: 'MemoryBit' }));

  // Cycle 1: Both 0 -> MemoryBit false
  let state = { SetCmd: false, ResetCmd: false, MemoryBit: false };
  let res = evaluateScanCycle(diagram, state);
  assert.equal(res.state.MemoryBit, false);

  // Cycle 2: SetCmd = true -> MemoryBit latched true
  state = Object.assign({}, res.state, { SetCmd: true, ResetCmd: false });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state.MemoryBit, true);

  // Cycle 3: SetCmd = false -> MemoryBit REMAINS true
  state = Object.assign({}, res.state, { SetCmd: false, ResetCmd: false });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state.MemoryBit, true, 'Set coil must retain state when rung power drops');

  // Cycle 4: ResetCmd = true -> MemoryBit unlatched to false
  state = Object.assign({}, res.state, { SetCmd: false, ResetCmd: true });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state.MemoryBit, false, 'Reset coil must unlatch state');

  // Cycle 5: ResetCmd = false -> MemoryBit REMAINS false
  state = Object.assign({}, res.state, { SetCmd: false, ResetCmd: false });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state.MemoryBit, false);
});

test('KnexLdModel: evaluates edge detection contacts (RISING and FALLING)', () => {
  const diagram = new LadderDiagram();

  // Rung 0: Rising edge on Pushbutton -> PulseUp
  const rung0 = diagram.addRung('Rising edge');
  rung0.addElement(new Contact({ contactType: ContactType.RISING, tag: 'PB' }));
  rung0.addElement(new Coil({ coilType: CoilType.NORMAL, tag: 'PulseUp' }));

  // Rung 1: Falling edge on Pushbutton -> PulseDown
  const rung1 = diagram.addRung('Falling edge');
  rung1.addElement(new Contact({ contactType: ContactType.FALLING, tag: 'PB' }));
  rung1.addElement(new Coil({ coilType: CoilType.NORMAL, tag: 'PulseDown' }));

  // Cycle 1: PB starts at false
  let prevState = { PB: false };
  let currState = { PB: false };
  let res = evaluateScanCycle(diagram, currState, 20, prevState);
  assert.equal(res.state.PulseUp, false);
  assert.equal(res.state.PulseDown, false);

  // Cycle 2: PB transitions 0 -> 1 (Rising edge!)
  prevState = currState;
  currState = { PB: true };
  res = evaluateScanCycle(diagram, currState, 20, prevState);
  assert.equal(res.state.PulseUp, true, 'PulseUp should fire on 0 -> 1 transition');
  assert.equal(res.state.PulseDown, false);

  // Cycle 3: PB stays at 1 (Steady high, not an edge)
  prevState = currState;
  currState = { PB: true };
  res = evaluateScanCycle(diagram, currState, 20, prevState);
  assert.equal(res.state.PulseUp, false, 'PulseUp should drop out after 1 cycle');
  assert.equal(res.state.PulseDown, false);

  // Cycle 4: PB transitions 1 -> 0 (Falling edge!)
  prevState = currState;
  currState = { PB: false };
  res = evaluateScanCycle(diagram, currState, 20, prevState);
  assert.equal(res.state.PulseUp, false);
  assert.equal(res.state.PulseDown, true, 'PulseDown should fire on 1 -> 0 transition');

  // Cycle 5: PB stays at 0 (Steady low)
  prevState = currState;
  currState = { PB: false };
  res = evaluateScanCycle(diagram, currState, 20, prevState);
  assert.equal(res.state.PulseUp, false);
  assert.equal(res.state.PulseDown, false, 'PulseDown should drop out after 1 cycle');
});

test('KnexLdModel: evaluates TON (Timer On-Delay) function block', () => {
  const diagram = createTimerDelayedStart({
    startTag: 'Enable',
    timerTag: 'T1',
    delayMs: 100,
    motorTag: 'MotorA'
  });

  let state = { Enable: true };
  let prevState = {};

  // Scan cycle 1: delta = 40 ms -> ET = 40 ms < 100 ms -> Q = false, Motor = false
  let res = evaluateScanCycle(diagram, state, 40, prevState);
  assert.equal(res.state['T1.ET'], 40);
  assert.equal(res.state['T1.Q'], false);
  assert.equal(res.state.MotorA, false);

  // Scan cycle 2: delta = 40 ms -> ET = 80 ms < 100 ms -> Q = false
  prevState = res.state;
  res = evaluateScanCycle(diagram, state, 40, prevState);
  assert.equal(res.state['T1.ET'], 80);
  assert.equal(res.state['T1.Q'], false);
  assert.equal(res.state.MotorA, false);

  // Scan cycle 3: delta = 40 ms -> ET = 100 ms (capped) -> Q = true, Motor = true!
  prevState = res.state;
  res = evaluateScanCycle(diagram, state, 40, prevState);
  assert.equal(res.state['T1.ET'], 100);
  assert.equal(res.state['T1.Q'], true);
  assert.equal(res.state.MotorA, true, 'Motor should energize when TON finishes');

  // Scan cycle 4: Enable dropped to false -> Timer resets immediately
  state.Enable = false;
  prevState = res.state;
  res = evaluateScanCycle(diagram, state, 20, prevState);
  assert.equal(res.state['T1.ET'], 0);
  assert.equal(res.state['T1.Q'], false);
  assert.equal(res.state.MotorA, false);
});

test('KnexLdModel: evaluates CTU (Count-Up Counter) function block', () => {
  const diagram = new LadderDiagram();
  const rung = diagram.addRung('Part Counter Rung');

  rung.addElement(new Contact({ contactType: ContactType.NO, tag: 'PartSensor' }));
  rung.addElement(new FunctionBlock({
    blockType: BlockType.CTU,
    tag: 'C1',
    parameters: { PV: 3, resetTag: 'ResetPB' }
  }));
  rung.addElement(new Coil({ coilType: CoilType.NORMAL, tag: 'BatchDone' }));

  let state = { PartSensor: false, ResetPB: false };
  let prevState = {};

  // Pulse 1: 0 -> 1 -> CV = 1
  state.PartSensor = true;
  let res = evaluateScanCycle(diagram, state, 20, prevState);
  assert.equal(res.state['C1.CV'], 1);
  assert.equal(res.state['C1.Q'], false);

  // Release sensor: 1 -> 0
  prevState = res.state;
  state.PartSensor = false;
  res = evaluateScanCycle(diagram, state, 20, prevState);
  assert.equal(res.state['C1.CV'], 1);

  // Pulse 2: 0 -> 1 -> CV = 2
  prevState = res.state;
  state.PartSensor = true;
  res = evaluateScanCycle(diagram, state, 20, prevState);
  assert.equal(res.state['C1.CV'], 2);
  assert.equal(res.state['C1.Q'], false);

  // Release sensor
  prevState = res.state;
  state.PartSensor = false;
  res = evaluateScanCycle(diagram, state, 20, prevState);

  // Pulse 3: 0 -> 1 -> CV = 3 -> Q = true! BatchDone = true!
  prevState = res.state;
  state.PartSensor = true;
  res = evaluateScanCycle(diagram, state, 20, prevState);
  assert.equal(res.state['C1.CV'], 3);
  assert.equal(res.state['C1.Q'], true);
  assert.equal(res.state.BatchDone, true, 'BatchDone should be energized when CV >= PV');

  // Reset counter: ResetPB = true -> CV resets to 0
  prevState = res.state;
  state.ResetPB = true;
  res = evaluateScanCycle(diagram, state, 20, prevState);
  assert.equal(res.state['C1.CV'], 0);
  assert.equal(res.state['C1.Q'], false);
  assert.equal(res.state.BatchDone, false);
});

test('KnexLdModel: evaluates CMP (Comparison) function block', () => {
  const diagram = new LadderDiagram();
  const rung = diagram.addRung('Ultrasonic Distance Threshold');

  // If Distance < 150 mm, energize NearWarning
  rung.addElement(new FunctionBlock({
    blockType: BlockType.CMP,
    tag: 'CMP1',
    parameters: { op: '<', in1: '%I1', in2: 150 }
  }));
  rung.addElement(new Coil({ coilType: CoilType.NORMAL, tag: 'NearWarning' }));

  // Case 1: Distance = 200 mm (> 150 mm) -> NearWarning = false
  let res = evaluateScanCycle(diagram, { '%I1': 200 });
  assert.equal(res.state.NearWarning, false);

  // Case 2: Distance = 120 mm (< 150 mm) -> NearWarning = true
  res = evaluateScanCycle(diagram, { '%I1': 120 });
  assert.equal(res.state.NearWarning, true);
});

test('KnexLdModel: round-trips serialization and deserialization via JSON', () => {
  const original = create3WireMotorStarter({
    startTag: '%I1.1',
    stopTag: '%I1.2',
    motorTag: '%Q0.0',
    title: 'Roundtrip Test'
  });

  const jsonStr = original.serialize(2);
  assert.ok(jsonStr.includes('Roundtrip Test'));

  const parsed = LadderDiagram.fromJSON(jsonStr);
  assert.equal(parsed.title, 'Roundtrip Test');
  assert.equal(parsed.rungs.length, 1);
  assert.equal(parsed.rungs[0].elements.length, 3);
  assert.equal(parsed.rungs[0].elements[0].type, 'branch');
  assert.equal(parsed.rungs[0].elements[0].branches.length, 2);

  const cloned = original.clone();
  assert.deepEqual(cloned.toJSON(), original.toJSON());
});

test('KnexLdModel: creates and evaluates conveyor part counter preset', () => {
  const diagram = createConveyorCounter({ targetCount: 3 });
  assert.equal(diagram.rungs.length, 3);

  // Initial state: part count 0, diverter gate OFF
  let state = { '%I1.1': false, '%I1.2': false, '%Q0.1': false };
  let res = evaluateScanCycle(diagram, state);
  assert.equal(res.state['%Q0.1'], false, 'Diverter gate initially inactive');

  // Pulse part sensor 3 times
  for (let i = 0; i < 3; i++) {
    state = Object.assign({}, res.state, { '%I1.1': true });
    res = evaluateScanCycle(diagram, state);
    state = Object.assign({}, res.state, { '%I1.1': false });
    res = evaluateScanCycle(diagram, state);
  }

  // Diverter gate should be energized by Set coil
  assert.equal(res.state['%Q0.1'], true, 'Diverter gate energizes when target count reached');

  // Pulse reset PB
  state = Object.assign({}, res.state, { '%I1.2': true });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state['%Q0.1'], false, 'Diverter gate resets on reset PB');
});

test('KnexLdModel: creates and evaluates Lab 06 sorting cell interlock preset', () => {
  const diagram = createSortingCellInterlock();
  assert.equal(diagram.rungs.length, 2);

  // Normal idle state: StopPB is unpressed (false), EStop is unpressed (false) -> NC contacts conduct!
  // Press StartPB (true)
  let state = { '%I1.1': true, '%I1.2': false, '%I1.3': false, '%I2.1': false, '%Q0.0': false, '%Q0.2': false };
  let res = evaluateScanCycle(diagram, state);
  assert.equal(res.state['%Q0.0'], true, 'Conveyor starts on StartPB when Stop and EStop are unpressed');

  // Release StartPB -> Seal-in keeps conveyor running
  state = Object.assign({}, res.state, { '%I1.1': false });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state['%Q0.0'], true, 'Conveyor remains sealed-in');

  // Bin full proximity sensor detects bin -> Diverter C activates
  state = Object.assign({}, res.state, { '%I2.1': true });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state['%Q0.2'], true, 'Diverter C activates on bin full while conveyor is active');

  // Safety E-Stop is pressed / tripped (estopTag = true) -> NC contact opens, conveyor stops immediately!
  state = Object.assign({}, res.state, { '%I1.3': true });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state['%Q0.0'], false, 'Conveyor immediately halts on E-Stop trip');
  assert.equal(res.state['%Q0.2'], false, 'Diverter also de-energizes when conveyor halts');
});

test('KnexLdModel: creates and evaluates two-hand safety press preset', () => {
  const diagram = createTwoHandSafety();
  assert.equal(diagram.rungs.length, 1);

  // Both hands pressed simultaneously
  let state = { '%I1.1': true, '%I1.2': true, '%Q0.0': false };
  let res = evaluateScanCycle(diagram, state);
  assert.equal(res.state['%Q0.0'], true, 'Press motor energizes when both buttons pressed');

  // One hand released -> press stops immediately
  state = Object.assign({}, res.state, { '%I1.1': false });
  res = evaluateScanCycle(diagram, state);
  assert.equal(res.state['%Q0.0'], false, 'Press motor halts if either hand is released');
});
