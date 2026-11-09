'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexDebuggerUi = require('../js/debugger-ui.js');

test('KnexDebuggerUi initialization and element binding', () => {
  const dummyPill = { textContent: '', className: '' };
  const dummyBadge = { textContent: '', className: '' };
  const dummyStatus = { textContent: '', hidden: false };
  const dummyTbody = { innerHTML: '', addEventListener: () => {} };

  const dbg = new KnexDebuggerUi({
    elements: {
      headerInterpreterStatePill: dummyPill,
      debuggerInterpreterStateBadge: dummyBadge,
      controllerInterpreterStatus: dummyStatus,
      variableWatchTbody: dummyTbody
    },
    callbacks: {
      isConnected: () => true,
      isSimulated: () => false
    }
  });

  assert.ok(dbg);
  assert.equal(typeof dbg.renderInterpreterStatus, 'function');
  assert.equal(typeof dbg.handleVariableInject, 'function');

  // Verify variable watch table HTML generation
  assert.match(dummyTbody.innerHTML, /var5/);
  assert.match(dummyTbody.innerHTML, /var15/);
  assert.match(dummyTbody.innerHTML, /Inject \(CG\)/);

  // Render interpreter running state
  dbg.renderInterpreterStatus({
    state: 1,
    programNumber: 255,
    errorCode: 0,
    threadIndices: [0x0040, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    variables: [{ index: 5, value: 42.5 }]
  });

  assert.equal(dummyPill.textContent, 'RUNNING');
  assert.match(dummyStatus.textContent, /development program/);
});

test('KnexDebuggerUi disconnected state rendering', () => {
  const dummyPill = { textContent: '', className: '' };
  const dummyStatus = { textContent: '', hidden: false };

  const dbg = new KnexDebuggerUi({
    elements: {
      headerInterpreterStatePill: dummyPill,
      controllerInterpreterStatus: dummyStatus
    },
    callbacks: {
      isConnected: () => false,
      isSimulated: () => false
    }
  });

  dbg.renderInterpreterStatus(null);
  assert.equal(dummyPill.textContent, 'OFFLINE');
  assert.match(dummyStatus.textContent, /disconnected/i);
});

