'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexFirmwareUi = require('../js/firmware-ui.js');
const KnexProtocolEngine = require('../js/protocol-knex.js');
const { createMockElement } = require('./helpers/mock-dom.js');

test('KnexFirmwareUi renders resource profile pills and high-usage warnings', () => {
  const resourceRamPill = createMockElement('span');
  const resourceThreadsPill = createMockElement('span');
  const resourceFlashPill = createMockElement('span');
  const resourceAudioPill = createMockElement('span');
  const resourceProfileWarning = createMockElement('span');
  resourceProfileWarning.classList.add('hidden');

  const fwUi = new KnexFirmwareUi({
    elements: {
      resourceRamPill,
      resourceThreadsPill,
      resourceFlashPill,
      resourceAudioPill,
      resourceProfileWarning
    }
  });

  // Nominal usage
  fwUi.renderResourceProfileBar({
    registersUsed: 4,
    registersMax: 16,
    threadsUsed: 2,
    threadsMax: 16,
    bytecodeBytes: 240,
    bytecodeMax: 16384,
    soundBytesUsed: 6656,
    soundBytesMax: 131072,
    warnings: []
  });

  assert.equal(resourceRamPill.textContent, 'RAM: 4/16');
  assert.equal(resourceThreadsPill.textContent, 'Threads: 2/16');
  assert.equal(resourceFlashPill.textContent, 'Flash: 240/16384 B (1.5%)');
  assert.equal(resourceAudioPill.textContent, 'Audio: 6.5/128.0 KB');
  assert.equal(resourceProfileWarning.classList.contains('hidden'), true);

  // High register pressure (>=14) and warning banner
  fwUi.renderResourceProfileBar({
    registersUsed: 15,
    registersMax: 16,
    threadsUsed: 1,
    threadsMax: 16,
    bytecodeBytes: 14000,
    bytecodeMax: 16384,
    soundBytesUsed: 0,
    soundBytesMax: 131072,
    warnings: ['Approaching 16-register hardware limit']
  });

  assert.match(resourceRamPill.className, /bg-amber-950/);
  assert.match(resourceFlashPill.className, /bg-amber-950/);
  assert.equal(resourceProfileWarning.classList.contains('hidden'), false);
  assert.match(resourceProfileWarning.textContent, /Approaching 16-register/);
});

test('KnexFirmwareUi prepares compiled program packages and handles 1-click header flash', async () => {
  const logs = [];
  const statuses = [];
  const uploaded = [];

  const mockStudio = {
    isConnected: true,
    async compile(payload) {
      return {
        name: payload.programName,
        controlProgramLength: 148,
        controlProgram: Buffer.alloc(32768).toString('base64')
      };
    },
    async upload(slot, manifest) {
      uploaded.push({ slot, manifest });
      return { success: true, slot, programName: manifest.name };
    }
  };

  const headerFlashBtn = createMockElement('button');
  const headerFlashBtnText = createMockElement('span');
  const headerFlashStatus = createMockElement('span');
  const textProgramEditor = createMockElement('textarea');
  textProgramEditor.value = 'motor A forward 40\nwait 1\nstop\n';
  const programNameInput = createMockElement('input');
  programNameInput.value = 'RoverFlashTest';

  const fwUi = new KnexFirmwareUi({
    studio: mockStudio,
    protocolClass: KnexProtocolEngine,
    callbacks: { onLog: (type, text) => logs.push({ type, text }) },
    elements: {
      headerFlashBtn,
      headerFlashBtnText,
      headerFlashStatus,
      textProgramEditor,
      programNameInput
    }
  });

  // 1. Prepare a valid 32KB controlProgram manifest
  const manifest = {
    name: 'PkgTest',
    slot: 255,
    controlProgramLength: 148,
    controlProgram: Buffer.alloc(32768).toString('base64')
  };
  const prepared = fwUi.prepareCompiledProgramPackage(manifest);
  assert.equal(prepared.slot, -1);
  assert.equal(prepared.name, 'PkgTest');
  assert.equal(prepared.compiledProgram.controlProgram.length, 32768);

  // 2. Execute 1-click header flash to Slot 2
  await fwUi.handleHeaderFlash(2, (label, level) => statuses.push({ label, level }));
  assert.equal(uploaded.length, 1);
  assert.equal(uploaded[0].slot, 2);
  assert.equal(uploaded[0].manifest.name, 'RoverFlashTest');
  assert.equal(statuses[statuses.length - 1].label, 'SLOT 2 OK');
  assert.equal(headerFlashBtn.disabled, false);
  assert.equal(headerFlashBtnText.textContent, 'FLASH');
});

test('KnexFirmwareUi handles 1-click header flash in standalone desktop mode with window.knexRobot', async () => {
  const logs = [];
  const statuses = [];
  let compiledWorkspace = null;
  let preparedSlot = null;
  let uploadedSlot = null;
  let uploadedProgram = null;

  global.window = {
    getCurrentWorkspaceXml: () => '<xml><block type="knex_motor_forward"></block></xml>',
    playBrowserTone: () => {},
    setTimeout: (fn) => fn(),
    knexRobot: {
      isPhysicalControllerConnected: () => true,
      compileBlocklyWorkspace: async (xml, name) => {
        compiledWorkspace = { xml, name };
        return {
          name,
          controlProgramLength: 128,
          controlProgram: Buffer.alloc(32768).toString('base64')
        };
      },
      prepareCompiledProgramPackage: (manifest, slot) => {
        preparedSlot = slot;
        return {
          name: manifest.name,
          slot,
          compiledProgram: {
            controlProgram: Buffer.alloc(32768),
            controlProgramLength: 128
          }
        };
      },
      uploadCompiledProgram: async (slot, compiledProgram) => {
        uploadedSlot = slot;
        uploadedProgram = compiledProgram;
        return { success: true, slot, programName: 'DesktopProgram' };
      }
    }
  };

  const headerFlashBtn = createMockElement('button');
  const headerFlashBtnText = createMockElement('span');
  const headerFlashStatus = createMockElement('span');
  const programNameInput = createMockElement('input');
  programNameInput.value = 'DesktopProgram';

  try {
    const fwUi = new KnexFirmwareUi({
      callbacks: { onLog: (type, text) => logs.push({ type, text }) },
      elements: {
        headerFlashBtn,
        headerFlashBtnText,
        headerFlashStatus,
        programNameInput
      }
    });

    await fwUi.handleHeaderFlash(2, (label, level) => statuses.push({ label, level }));

    assert.equal(compiledWorkspace.name, 'DesktopProgram');
    assert.match(compiledWorkspace.xml, /knex_motor_forward/);
    assert.equal(preparedSlot, 2);
    assert.equal(uploadedSlot, 2);
    assert.notEqual(uploadedProgram, null);
    assert.equal(statuses[statuses.length - 1].label, 'SLOT 2 OK');
    assert.equal(headerFlashBtn.disabled, false);
    assert.equal(headerFlashBtnText.textContent, 'FLASH');
  } finally {
    delete global.window;
  }
});

test('KnexFirmwareUi formats flash progress phases and parses compiler diagnostics', () => {
  const fwUi = new KnexFirmwareUi({});

  assert.equal(fwUi.formatFlashPhaseStatus(2, 0, 'preflight'), 'S2 PREP...');
  assert.equal(fwUi.formatFlashPhaseStatus(2, 25, 'program'), 'S2 25%');
  assert.equal(fwUi.formatFlashPhaseStatus(2, 60, 'image'), 'S2 LCD 60%');
  assert.equal(fwUi.formatFlashPhaseStatus(2, 85, 'sound'), 'S2 SFX 85%');
  assert.equal(fwUi.formatFlashPhaseStatus(2, 96, 'finalize'), 'VERIFYING...');
  assert.equal(fwUi.formatFlashPhaseStatus(2, 100, 'complete'), 'SLOT 2 OK');

  const d1 = fwUi.parseCompilerDiagnostic(new Error('Line 12, col 4: Unknown command "foo"'));
  assert.equal(d1.line, 12);
  assert.equal(d1.column, 4);

  const d2 = fwUi.parseCompilerDiagnostic(new Error('Invalid motor port on block id "blk_99"'));
  assert.equal(d2.blockId, 'blk_99');
});

test('KnexHidEngine.uploadCompiledProgram emits incremental onProgress callbacks', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const hidUploaderSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'hid-uploader.js'), 'utf8');
  const hidSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'hid-engine.js'), 'utf8');
  const hidContext = {
    window: {},
    KnexProtocolEngine,
    Uint8Array,
    Number,
    Math,
    Promise,
    RangeError,
    Error,
    Set,
    Date,
    String,
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(hidUploaderSource, hidContext);
  vm.runInNewContext(hidSource, hidContext);
  const KnexHidEngine = hidContext.window.KnexHidEngine;

  const hid = new KnexHidEngine({ protocol: new KnexProtocolEngine() });
  hid.isConnected = true;
  hid.device = {
    sendReport: async () => {},
  };
  hid.sendCommandAndWaitForAck = async (packet) => {
    // Return valid slot metadata when queried (CMD 0x10 / query slot metadata)
    const meta = new Uint8Array(24);
    meta[2] = 1; // program present
    meta[9] = 0; // 0-char name
    return meta;
  };

  const progressEvents = [];
  const cp = new Uint8Array(32768);
  const img = new Uint8Array(32768);
  const snd = new Uint8Array(131072);

  await hid.uploadCompiledProgram(1, {
    controlProgram: cp,
    controlProgramLength: 512,
    imageArea: img,
    imageLength: 256,
    soundArea: snd,
    soundLength: 512,
    onProgress: (percent, phase) => progressEvents.push({ percent, phase }),
  });

  assert.ok(progressEvents.length >= 6);
  assert.equal(progressEvents[0].phase, 'preflight');
  assert.ok(progressEvents.some((e) => e.phase === 'program' && e.percent > 5 && e.percent < 95));
  assert.ok(progressEvents.some((e) => e.phase === 'image'));
  assert.ok(progressEvents.some((e) => e.phase === 'sound'));
  assert.ok(progressEvents.some((e) => e.phase === 'finalize' && e.percent === 96));
  const last = progressEvents[progressEvents.length - 1];
  assert.equal(last.phase, 'complete');
  assert.equal(last.percent, 100);

  // Also verify Slot 255 stageDevelopmentProgram emits incremental onProgress callbacks
  hid.interpreter.state = 0;
  hid.interpreter.stateReceivedAt = Date.now();
  const devProgressEvents = [];
  const devResult = await hid.stageDevelopmentProgram({
    controlProgram: cp,
    controlProgramLength: 512,
    imageArea: img,
    imageLength: 256,
    soundArea: snd,
    soundLength: 512,
    programName: 'DevAudioTest',
    onProgress: (percent, phase) => devProgressEvents.push({ percent, phase }),
  });

  assert.equal(devResult.slot, 255);
  assert.equal(devResult.soundSkipped, false);
  assert.ok(devProgressEvents.length >= 6);
  assert.equal(devProgressEvents[0].phase, 'preflight');
  assert.ok(devProgressEvents.some((e) => e.phase === 'program'));
  assert.ok(devProgressEvents.some((e) => e.phase === 'image'));
  assert.ok(devProgressEvents.some((e) => e.phase === 'sound'));
  assert.ok(devProgressEvents.some((e) => e.phase === 'finalize' && e.percent === 96));
  assert.equal(devProgressEvents[devProgressEvents.length - 1].phase, 'complete');
  assert.equal(devProgressEvents[devProgressEvents.length - 1].percent, 100);
});

test('KnexFirmwareUi.compileBlocklyWorkspace compiles in-process via KnexBytecodeCompiler in standalone Tauri mode without calling tauriInvoke', async () => {
  const prevWindow = global.window;
  let ipcCalled = false;

  global.window = {
    __TAURI__: {
      core: {
        invoke: async () => {
          ipcCalled = true;
          throw new Error('tauriInvoke should not be called when KnexBytecodeCompiler is loaded');
        }
      }
    },
    KnexBytecodeCompiler: require('../js/bytecode-compiler.js')
  };

  try {
    const fwUi = new KnexFirmwareUi({});
    const xml = '<xml><block type="knex_start"><statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement></block></xml>';
    const result = await fwUi.compileBlocklyWorkspace(xml, 'TauriOfflineTest');
    assert.equal(ipcCalled, false);
    assert.equal(result.name, 'TauriOfflineTest');
    assert.ok(result.controlProgramLength >= 136);
    assert.equal(typeof result.controlProgram, 'string');
  } finally {
    if (prevWindow === undefined) {
      delete global.window;
    } else {
      global.window = prevWindow;
    }
  }
});

test('KnexStudioClient.compile compiles in-process via KnexBytecodeCompiler in standalone Tauri mode without calling tauriInvoke', async () => {
  const prevWindow = global.window;
  let ipcCalled = false;

  global.window = {
    __TAURI__: {
      core: {
        invoke: async () => {
          ipcCalled = true;
          throw new Error('tauriInvoke should not be called when KnexBytecodeCompiler is loaded');
        }
      }
    },
    KnexBytecodeCompiler: require('../js/bytecode-compiler.js')
  };

  try {
    const KnexStudioClient = require('../js/studio-client.js');
    const client = new KnexStudioClient();
    const xml = '<xml><block type="knex_start"><statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement></block></xml>';
    const result = await client.compile({ workspaceXml: xml, programName: 'ClientOfflineTest' });
    assert.equal(ipcCalled, false);
    assert.equal(result.name, 'ClientOfflineTest');
    assert.ok(result.controlProgramLength >= 136);
    assert.equal(typeof result.controlProgram, 'string');
  } finally {
    if (prevWindow === undefined) {
      delete global.window;
    } else {
      global.window = prevWindow;
    }
  }
});
