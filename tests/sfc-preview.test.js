const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const KnexTextProgramming = require('../js/text-programming.js');
const KnexSfcModel = require('../js/sfc-model.js');
const KnexSfcView = require('../js/sfc-view.js');
const KnexBlocks = require('../js/blocks.js');
const KnexGenerators = require('../js/generators.js');
const KnexProgramRepository = require('../js/program-repository.js');
const {
  createMockElement,
  flattenText,
  findElementsByClass,
  findElementsByTag
} = require('./helpers/mock-dom.js');

function createMockBlock(type, fields = {}, inputs = {}, nextBlock = null) {
  return {
    type,
    getFieldValue: (name) => fields[name] || '',
    getField: (name) => ({ getText: () => fields[name] || '' }),
    getInputTargetBlock: (name) => inputs[name] || null,
    getNextBlock: () => nextBlock,
    inputList: Object.keys(inputs).map(name => ({ name }))
  };
}

function setupSfcPreviewHarness() {
  const code = fs.readFileSync(path.join(__dirname, '..', 'js', 'programming.js'), 'utf8');

  const elements = {};
  const mockDocument = {
    addEventListener: (evt, handler) => {
      if (evt === 'DOMContentLoaded') domContentLoadedHandler = handler;
    },
    getElementById: id => getEl(id),
    createElement: tag => createMockElement(tag, mockDocument)
  };

  const getEl = id => {
    if (!elements[id]) elements[id] = createMockElement('div', mockDocument);
    return elements[id];
  };

  let domContentLoadedHandler = null;
  let topBlocks = [];

  const storageWrites = {};
  const mockStorage = {
    getItem: () => null,
    setItem: (key, value) => { storageWrites[key] = value; },
    removeItem: () => {}
  };

  const mockWindow = {
    addEventListener: () => {},
    requestAnimationFrame: fn => fn(),
    localStorage: mockStorage,
    clearTimeout: () => {},
    setTimeout: () => 1
  };

  const mockWorkspace = {
    getTopBlocks: () => topBlocks,
    clear: () => {},
    addChangeListener: () => {}
  };

  const mockBlockly = {
    Blocks: {},
    Workspace: function () {
      this.dispose = () => {};
      this.getTopBlocks = () => topBlocks;
    },
    svgResize: () => {},
    JavaScript: {
      ORDER_NONE: 99,
      forBlock: {},
      valueToCode: () => ''
    },
    inject: () => mockWorkspace,
    Xml: {
      domToWorkspace: () => {},
      workspaceToDom: () => createMockElement('xml'),
      domToText: () => '<xml></xml>'
    },
    utils: {
      xml: {
        textToDom: () => createMockElement('xml')
      }
    }
  };

  mockWindow.Blockly = mockBlockly;
  mockWindow.KnexTextProgramming = KnexTextProgramming;
  mockWindow.KnexSfcModel = KnexSfcModel;
  mockWindow.KnexSfcView = KnexSfcView;
  mockWindow.KnexBlocks = KnexBlocks;
  mockWindow.KnexGenerators = KnexGenerators;
  mockWindow.KnexProgramRepository = KnexProgramRepository;

  const sandbox = {
    document: mockDocument,
    window: mockWindow,
    Blockly: mockBlockly,
    Event: globalThis.Event || function (type) { this.type = type; },
    console,
    setTimeout: () => 1,
    clearTimeout: () => {},
    KnexTextProgramming,
    KnexSfcModel,
    KnexSfcView,
    KnexBlocks,
    KnexGenerators,
    KnexProgramRepository
  };

  vm.createContext(sandbox);
  try {
    vm.runInContext(code, sandbox);
  } catch (e) {
    console.error('runInContext error:', e);
  }

  if (domContentLoadedHandler) {
    try {
      domContentLoadedHandler();
    } catch (e) {
      console.error('DOMContentLoaded error:', e);
    }
  }

  return {
    render: mockWindow.__knexSfcPreview,
    setTopBlocks: (blocks) => { topBlocks = blocks; },
    flow: elements.sfcPreviewFlow,
    status: elements.sfcPreviewStatus,
    storageWrites,
    elements
  };
}

test('SFC Preview renders loop structures with loopback and exit transitions', () => {
  const harness = setupSfcPreviewHarness();
  assert.equal(typeof harness.render, 'function', '__knexSfcPreview should be defined');

  // Build: when program starts -> repeat 3 times [ motor A fwd 40 -> continue ] -> while x < 10 [ break ]
  const contBlock = createMockBlock('knex_loop_continue');
  const motorInRepeat = createMockBlock('knex_motor_run', { MOTOR: 'A', DIRECTION: 'fwd', SPEED: '40' }, {}, contBlock);
  const breakBlock = createMockBlock('knex_loop_break');
  const whileBlock = createMockBlock('knex_while', { CONDITION: 'x < 10', MAX_ITERATIONS: '5' }, { DO: breakBlock });
  const repeatBlock = createMockBlock('knex_repeat', { TIMES: '3' }, { DO: motorInRepeat }, whileBlock);
  const startBlock = createMockBlock('knex_start', {}, { DO: repeatBlock });

  harness.setTopBlocks([startBlock]);
  harness.render();

  // Verify loop elements rendered
  const loops = findElementsByClass(harness.flow, 'sfc-preview-loop');
  assert.equal(loops.length, 2, 'Should render 2 loop containers (repeat and while)');

  // Verify loopback indicators exist
  const loopbacks = findElementsByClass(harness.flow, 'sfc-loopback-indicator');
  assert.equal(loopbacks.length, 2, 'Both loops should have a loopback indicator');
  assert.ok(flattenText(loopbacks[0]).includes('⮌'), 'Loopback indicator should contain the loopback arrow ⮌');
  assert.ok(flattenText(loopbacks[0]).includes('L1'), 'Loopback indicator should reference loop L1');
  assert.ok(flattenText(loopbacks[1]).includes('L2'), 'Loopback indicator should reference loop L2');

  // Verify continue and break steps have their styling
  const continueSteps = findElementsByClass(harness.flow, 'sfc-step-continue');
  assert.equal(continueSteps.length, 1, 'Should render a continue step with sfc-step-continue');
  assert.ok(flattenText(continueSteps[0]).includes('Continue next iteration'), 'Continue step text');

  const breakSteps = findElementsByClass(harness.flow, 'sfc-step-break');
  assert.equal(breakSteps.length, 1, 'Should render a break step with sfc-step-break');
  assert.ok(flattenText(breakSteps[0]).includes('Break out of loop'), 'Break step text');
});

test('SFC Preview renders continuous infinite loop', () => {
  const harness = setupSfcPreviewHarness();

  const motorBlock = createMockBlock('knex_motor_run', { MOTOR: 'B', DIRECTION: 'fwd', SPEED: '100' });
  const infiniteLoop = createMockBlock('knex_loop_forever', {}, { DO: motorBlock });
  const startBlock = createMockBlock('knex_start', {}, { DO: infiniteLoop });

  harness.setTopBlocks([startBlock]);
  harness.render();

  const loops = findElementsByClass(harness.flow, 'sfc-preview-loop');
  assert.equal(loops.length, 1, 'Should render 1 loop container for knex_loop_forever');

  const loopText = flattenText(loops[0]);
  assert.ok(loopText.includes('INFINITE') || loopText.includes('Loop continuously'), 'Loop header should denote infinite loop');

  const loopbacks = findElementsByClass(harness.flow, 'sfc-loopback-indicator');
  assert.equal(loopbacks.length, 1, 'Infinite loop should have loopback indicator');
});

test('SFC Preview renders concurrent background threads with IEC 61131-3 AND-Divergence', () => {
  const harness = setupSfcPreviewHarness();

  // Main thread: drive 20 cm
  const driveBlock = createMockBlock('knex_drive_distance', { DIRECTION: 'forward', DISTANCE: '20', UNIT: 'cm', SPEED: '50' });
  const startBlock = createMockBlock('knex_start', {}, { DO: driveBlock });

  // Thread 1: synth lion roar -> stop thread
  const stopThreadBlock = createMockBlock('knex_stop_thread');
  const synthBlock = createMockBlock('knex_play_synth', { EFFECT: 'lion_roar' }, {}, stopThreadBlock);
  const thread1 = createMockBlock('knex_thread_def', { NAME: 'sound_fx' }, { DO: synthBlock });

  // Thread 2: display image
  const imageBlock = createMockBlock('knex_display_image', { IMAGE: '1' });
  const thread2 = createMockBlock('knex_thread_def', { NAME: 'screen_anim' }, { DO: imageBlock });

  harness.setTopBlocks([startBlock, thread1, thread2]);
  harness.render();

  // Verify IEC 61131-3 Simultaneous Divergence (double horizontal bar)
  const divergences = findElementsByClass(harness.flow, 'sfc-parallel-divergence');
  assert.equal(divergences.length, 1, 'Should render parallel divergence section for concurrent threads');

  const parallelBars = findElementsByClass(divergences[0], 'sfc-parallel-bar');
  assert.equal(parallelBars.length, 2, 'IEC 61131-3 divergence must have double parallel horizontal bars');

  // Verify parallel threads grid and columns
  const grids = findElementsByClass(harness.flow, 'sfc-parallel-threads-grid');
  assert.equal(grids.length, 1, 'Should render parallel threads grid');

  const columns = findElementsByClass(harness.flow, 'sfc-thread-column');
  assert.equal(columns.length, 3, 'Should render 3 columns: Main sequence + 2 background threads');

  // Verify thread titles
  const gridText = flattenText(grids[0]);
  assert.ok(gridText.includes('Main Sequence'), 'Should include Main Sequence column');
  assert.ok(gridText.includes('Thread: sound_fx'), 'Should include sound_fx thread column');
  assert.ok(gridText.includes('Thread: screen_anim'), 'Should include screen_anim thread column');

  // Verify convergence bar
  const convergences = findElementsByClass(harness.flow, 'sfc-parallel-convergence');
  assert.equal(convergences.length, 1, 'Should render parallel convergence section at end of concurrent execution');
});

test('SFC Preview renders newly added Sound & Kinematics features with category badges', () => {
  const harness = setupSfcPreviewHarness();

  // Program with:
  // 1. knex_turn_degrees (Drivetrain)
  // 2. knex_play_note (Sound)
  // 3. knex_tone (Sound)
  // 4. knex_play_melody (Sound)
  // 5. knex_synth_custom (Sound)
  // 6. knex_stop_all_threads (Thread)
  const stopAll = createMockBlock('knex_stop_all_threads');
  const customSynth = createMockBlock('knex_synth_custom', { WAVEFORM: 'sawtooth', START_FREQ: '200', END_FREQ: '800', DURATION: '0.3' }, {}, stopAll);
  const melody = createMockBlock('knex_play_melody', { MELODY: 'victory_jingle' }, {}, customSynth);
  const tone = createMockBlock('knex_tone', { FREQ: '880', DURATION: '0.2' }, {}, melody);
  const note = createMockBlock('knex_play_note', { NOTE: 'E4', DURATION: '0.5' }, {}, tone);
  const turn = createMockBlock('knex_turn_degrees', { DIRECTION: 'left', DEGREES: '45', SPEED: '30' }, {}, note);
  const startBlock = createMockBlock('knex_start', {}, { DO: turn });

  harness.setTopBlocks([startBlock]);
  harness.render();

  const motorSteps = findElementsByClass(harness.flow, 'sfc-step-motor');
  assert.ok(motorSteps.length >= 1, 'Should have motor/kinematics category step');
  assert.ok(flattenText(motorSteps[0]).includes('Turn left 45°'), 'Turn degrees step title');

  const soundSteps = findElementsByClass(harness.flow, 'sfc-step-sound');
  assert.equal(soundSteps.length, 4, 'Should have 4 sound category steps (note, tone, melody, custom synth)');

  const threadSteps = findElementsByClass(harness.flow, 'sfc-step-thread');
  assert.ok(threadSteps.length >= 1, 'Should have thread category step for stop all threads');
  assert.ok(flattenText(threadSteps[0]).includes('Stop all threads'), 'Stop all threads title');
});

test('Possible commands list remains visible, unhidden, and options are clickable', () => {
  const harness = setupSfcPreviewHarness();
  const completionList = harness.elements.textProgramCompletions;
  const textEditor = harness.elements.textProgramEditor;
  const blocksBtn = harness.elements.blocksModeBtn;
  const textBtn = harness.elements.textModeBtn;
  const clearBtn = harness.elements.clearProgramBtn;

  // 1. Initial state: completionList must not be hidden
  assert.equal(completionList.classList.contains('hidden'), false, 'completionList should not have hidden class');
  assert.ok(completionList.children.length > 0, 'completionList should contain initial suggestions');

  // 2. Switch to Blocks, then back to Text: completionList must not stay hidden
  blocksBtn.dispatchEvent('click');
  assert.equal(completionList.classList.contains('hidden'), true, 'completionList hidden in blocks mode');
  textBtn.dispatchEvent('click');
  assert.equal(completionList.classList.contains('hidden'), false, 'completionList unhidden in text mode');

  // 3. Clicking Clear in text mode must keep completionList visible with suggestions
  clearBtn.dispatchEvent('click');
  assert.equal(completionList.classList.contains('hidden'), false, 'completionList visible after clear');
  assert.ok(completionList.children.length > 0, 'completionList should show suggestions on empty text editor');

  // 4. Clicking a command option inserts the command into textEditor
  const optionButton = completionList.children.find(child => child.getAttribute && child.getAttribute('role') === 'option');
  assert.ok(optionButton, 'Should have at least one role=option button in completionList');
  const suggestionText = optionButton.textContent;
  optionButton.dispatchEvent('click');
  assert.ok(textEditor.value.includes(suggestionText), 'textEditor value should include clicked suggestion');
});

test('Pin SFC toggles a live companion chart below the editor and persists the choice', () => {
  const harness = setupSfcPreviewHarness();
  const panel = harness.elements.sfcPreviewPanel;
  const pinButton = harness.elements.sfcPinBtn;

  // Default editor mode is KinexBasic text, SFC hidden until pinned
  assert.equal(panel.classList.contains('hidden'), true);

  pinButton.dispatchEvent({ type: 'click' });
  assert.equal(panel.classList.contains('hidden'), false);
  assert.equal(panel.classList.contains('sfc-companion'), true);
  assert.equal(pinButton.getAttribute('aria-pressed'), 'true');
  assert.equal(harness.storageWrites['knexflow.sfcPinned'], '1');

  pinButton.dispatchEvent({ type: 'click' });
  assert.equal(panel.classList.contains('hidden'), true);
  assert.equal(panel.classList.contains('sfc-companion'), false);
  assert.equal(pinButton.getAttribute('aria-pressed'), 'false');
  assert.equal(harness.storageWrites['knexflow.sfcPinned'], '0');
});

test('Pinned SFC companion builds its chart from KinexBasic text, not the stale block workspace', () => {
  const harness = setupSfcPreviewHarness();
  const motor = createMockBlock('knex_motor_run', { MOTOR: 'A', DIRECTION: 'fwd', SPEED: '40' });
  const startBlock = createMockBlock('knex_start', {}, { DO: motor });
  harness.setTopBlocks([startBlock]);
  harness.elements.textProgramEditor.value = 'drive forward 20 cm';

  harness.elements.sfcPinBtn.dispatchEvent({ type: 'click' });
  assert.ok(harness.flow.children.length > 0, 'chart renders from the staged text program');
});

test('Pinned SFC companion shows a hint instead of a chart for empty or unparseable text', () => {
  const harness = setupSfcPreviewHarness();
  harness.setTopBlocks([createMockBlock('knex_start')]);
  harness.elements.textProgramEditor.value = '';

  harness.elements.sfcPinBtn.dispatchEvent({ type: 'click' });
  assert.equal(harness.flow.children.length, 0);
  assert.match(harness.status.textContent, /KinexBasic program/);
});

test('SFC model renders drivetrain_config, thread_join, and procedure_return steps', () => {
  const joinBlock = createMockBlock('knex_thread_join', { NAME: 'beacon' });
  const returnBlock = createMockBlock('knex_procedure_return');
  const dtBlock = createMockBlock('knex_drivetrain_config', { LEFT: 'A', RIGHT: 'D', WHEEL_DIAMETER: '54', TRACK_WIDTH: '135' });
  assert.equal(KnexSfcModel.actionFor(dtBlock).title, 'Configure Drivetrain (A/D)');
  assert.equal(KnexSfcModel.actionFor(returnBlock).title, 'Return from procedure');
  assert.equal(KnexSfcModel.actionFor(joinBlock).title, 'Wait for thread beacon');
});

test('Floating KinexBasic completion popup stays open across input + keyup typing events', () => {
  const harness = setupSfcPreviewHarness();
  const textEditor = harness.elements.textProgramEditor;
  const popup = harness.elements.textCompletionPopup;

  textEditor.value = 'but';
  textEditor.selectionStart = 3;
  textEditor.selectionEnd = 3;
  textEditor.dispatchEvent({ type: 'input' });
  assert.equal(popup.classList.contains('hidden'), false, 'Popup should open on input');

  // Typing keyup must NOT immediately close the popup
  textEditor.dispatchEvent({ type: 'keyup', key: 't' });
  assert.equal(popup.classList.contains('hidden'), false, 'Popup must remain open after typing keyup');
});
