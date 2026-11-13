'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const tauriShell = require('../js/tauri-shell.js');

test('formatWindowTitle formats project, slot, and connection state', () => {
  assert.equal(
    tauriShell.formatWindowTitle({
      projectName: 'LineFollower',
      slot: 2,
      connected: true,
      connectionLabel: "K'NEX Control Box",
    }),
    "K'NEX Flow — LineFollower (Slot 2) [USB Active]"
  );

  assert.equal(
    tauriShell.formatWindowTitle({
      projectName: '',
      slot: 255,
      connected: false,
    }),
    "K'NEX Flow — Untitled (Dev Slot) [Disconnected]"
  );

  assert.equal(
    tauriShell.formatWindowTitle({
      projectName: 'LabBot',
      slot: 0,
      connected: true,
      connectionLabel: "K'NEX BOX (STUDIO PROXY)",
    }),
    "K'NEX Flow — LabBot (Slot 0) [Studio Proxy]"
  );

  assert.equal(
    tauriShell.formatWindowTitle({
      projectName: 'ArenaTest',
      slot: 4,
      connected: true,
      connectionLabel: 'VIRTUAL SIMULATOR',
    }),
    "K'NEX Flow — ArenaTest (Slot 4) [Simulator]"
  );
});

test('updateState updates document.title and invokes Tauri update_shell_state', async () => {
  const calls = [];
  const prevWindow = global.window;
  const prevDocument = global.document;

  global.document = {
    title: '',
    readyState: 'complete',
    getElementById: () => null,
  };
  global.window = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          calls.push({ cmd, args });
        },
      },
    },
    addEventListener: () => {},
  };

  try {
    await tauriShell.updateState({
      projectName: 'ClassroomBot',
      slot: 3,
      connected: true,
      connectionLabel: "K'NEX Control Box",
    });

    assert.equal(global.document.title, "K'NEX Flow — ClassroomBot (Slot 3) [USB Active]");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'update_shell_state');
    assert.deepEqual(calls[0].args, {
      title: "K'NEX Flow — ClassroomBot (Slot 3) [USB Active]",
      connected: true,
      statusLabel: 'USB Active',
    });
  } finally {
    global.window = prevWindow;
    global.document = prevDocument;
  }
});

test('triggerTrayEmergencyStop clicks #eStopBtn or falls back to knexRobot.stopAll', () => {
  const prevWindow = global.window;
  const prevDocument = global.document;

  let clicked = false;
  global.document = {
    getElementById: (id) => (id === 'eStopBtn' ? { click: () => { clicked = true; } } : null),
  };
  global.window = {};

  try {
    assert.equal(tauriShell.triggerTrayEmergencyStop(), true);
    assert.equal(clicked, true);

    let stopped = false;
    global.document = { getElementById: () => null };
    global.window = { knexRobot: { stopAll: () => { stopped = true; } } };
    assert.equal(tauriShell.triggerTrayEmergencyStop(), true);
    assert.equal(stopped, true);
  } finally {
    global.window = prevWindow;
    global.document = prevDocument;
  }
});
