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
