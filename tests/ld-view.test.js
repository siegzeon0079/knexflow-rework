const assert = require('node:assert/strict');
const test = require('node:test');

const KnexLdModel = require('../js/ld-model.js');
const KnexLdView = require('../js/ld-view.js');
const { createMockDocument, createMockElement } = require('./helpers/mock-dom.js');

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
  createTimerDelayedStart
} = KnexLdModel;

test('KnexLdView: renders dual power rails and rungs in container', () => {
  const doc = createMockDocument();
  const container = doc.createElement('div');

  const diagram = create3WireMotorStarter();
  KnexLdView.render(diagram, container, { doc });

  const wrapper = container.querySelector('.ld-schematic-wrapper');
  assert.ok(wrapper, 'Should render schematic wrapper');

  const leftRail = container.querySelector('.ld-rail-left');
  const rightRail = container.querySelector('.ld-rail-right');
  assert.ok(leftRail, 'Should render L1 left rail');
  assert.ok(rightRail, 'Should render L2 right rail');

  const rungs = container.querySelectorAll('.ld-rung');
  assert.equal(rungs.length, 1, 'Should render 1 rung');

  const rungBadge = container.querySelector('.ld-rung-badge');
  assert.equal(rungBadge.textContent, 'Rung 0');
});

test('KnexLdView: renders contacts, coils, and parallel branches', () => {
  const doc = createMockDocument();
  const container = doc.createElement('div');

  const diagram = create3WireMotorStarter();
  KnexLdView.render(diagram, container, { doc });

  const branch = container.querySelector('.ld-branch');
  assert.ok(branch, 'Should render parallel branch');

  const paths = container.querySelectorAll('.ld-branch-path');
  assert.equal(paths.length, 2, 'Should render 2 parallel branch paths');

  const contacts = container.querySelectorAll('.ld-contact');
  assert.equal(contacts.length, 3, 'Should render 3 contacts (StartPB, MotorAux, StopPB)');

  const coils = container.querySelectorAll('.ld-coil');
  assert.equal(coils.length, 1, 'Should render 1 coil (MotorA)');
});

test('KnexLdView: renders function block with pinouts', () => {
  const doc = createMockDocument();
  const container = doc.createElement('div');

  const diagram = createTimerDelayedStart({ delayMs: 2500 });
  KnexLdView.render(diagram, container, { doc });

  const block = container.querySelector('.ld-function-block');
  assert.ok(block, 'Should render function block');
  assert.equal(block.getAttribute('data-block-type'), 'TON');

  const rungs = container.querySelectorAll('.ld-rung');
  assert.equal(rungs.length, 2, 'Timer circuit should have 2 rungs');
});

test('KnexLdView: updates live telemetry without recreating DOM', () => {
  const doc = createMockDocument();
  const container = doc.createElement('div');

  const diagram = create3WireMotorStarter();
  KnexLdView.render(diagram, container, { doc });

  // Evaluate scan cycle with StartPB=true
  const scanResult = evaluateScanCycle(diagram, { StartPB: true, StopPB: false });
  assert.equal(scanResult.state.MotorA, true);

  // Apply telemetry
  KnexLdView.updateTelemetry(container, scanResult.telemetry, scanResult.state);

  const rungNode = container.querySelector('.ld-rung');
  assert.ok(rungNode.classList.contains('ld-rung-active'), 'Rung should receive active class');

  const coilNode = container.querySelector('.ld-coil');
  assert.ok(coilNode.classList.contains('ld-energized'), 'Coil should receive energized class');
});

test('KnexLdView: handles interactive click to toggle tag callback', () => {
  const doc = createMockDocument();
  const container = doc.createElement('div');

  let toggledTag = null;
  const diagram = create3WireMotorStarter();

  KnexLdView.render(diagram, container, {
    doc,
    onToggleTag: (tag) => {
      toggledTag = tag;
    }
  });

  const startContact = container.querySelector('[data-tag="%I1.1"]');
  assert.ok(startContact, 'Should find Start contact');

  // Trigger click
  startContact.dispatchEvent({ type: 'click', preventDefault: () => {} });
  assert.equal(toggledTag, '%I1.1');
});

test('KnexLdView: renders IO process image table', () => {
  const doc = createMockDocument();
  const container = doc.createElement('div');

  const diagram = create3WireMotorStarter();
  const state = { StartPB: true, StopPB: false, MotorA: true };

  KnexLdView.renderIoTable(diagram, state, container, { doc });

  const table = container.querySelector('table');
  assert.ok(table, 'Should render table');

  const rows = container.querySelectorAll('tr');
  // 1 header row + 3 tag rows = 4 rows
  assert.equal(rows.length, 4, 'Should render 1 header row and 3 tag rows');
});

test('KnexLdView: triggers onDeleteRung, onCycleContactType, and onCycleCoilType callbacks', () => {
  const doc = createMockDocument();
  const container = doc.createElement('div');

  let deletedRung = null;
  let deletedIdx = null;
  let cycledContact = null;
  let cycledCoil = null;

  const diagram = create3WireMotorStarter();
  KnexLdView.render(diagram, container, {
    doc,
    onDeleteRung: (rung, idx) => {
      deletedRung = rung;
      deletedIdx = idx;
    },
    onCycleContactType: (contact) => {
      cycledContact = contact;
    },
    onCycleCoilType: (coil) => {
      cycledCoil = coil;
    }
  });

  const deleteBtn = container.querySelector('.ld-rung-delete');
  assert.ok(deleteBtn, 'Should render delete rung button');
  deleteBtn.dispatchEvent({ type: 'click', preventDefault: () => {} });
  assert.equal(deletedIdx, 0);
  assert.ok(deletedRung);

  const contactEl = container.querySelector('.ld-contact');
  assert.ok(contactEl, 'Should find contact element');
  contactEl.dispatchEvent({ type: 'contextmenu', preventDefault: () => {} });
  assert.ok(cycledContact);

  const coilEl = container.querySelector('.ld-coil');
  assert.ok(coilEl, 'Should find coil element');
  coilEl.dispatchEvent({ type: 'contextmenu', preventDefault: () => {} });
  assert.ok(cycledCoil);
});
