'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ViewManager, STORAGE_KEY, HIDDEN_CLASS, DEFAULT_VIEW } = require('../js/workspace-views.js');
const { createMockElement } = require('./helpers/mock-dom.js');

function buildEnv({ stored = null, search = '', panelIds = [], buttons = [] } = {}) {
  const store = new Map();
  if (stored) store.set(STORAGE_KEY, stored);
  const storage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value))
  };
  const root = createMockElement('html');
  const panels = Object.fromEntries(panelIds.map((id) => [id, createMockElement('div')]));
  const buttonEls = buttons.map((view) => {
    const el = createMockElement('button');
    el.setAttribute('data-view-option', view);
    return el;
  });
  const keyListeners = [];
  const document = {
    documentElement: root,
    getElementById: (id) => panels[id] || null,
    querySelectorAll: (selector) => (selector === '[data-view-option]' ? buttonEls : []),
    addEventListener: (type, handler) => { if (type === 'keydown') keyListeners.push(handler); }
  };
  return { storage, store, document, root, panels, buttonEls, keyListeners, search };
}

test('defaults to advanced view and sets data-workspace-view and data-dock-density', () => {
  const env = buildEnv();
  const manager = new ViewManager(env);
  assert.equal(manager.getView(), DEFAULT_VIEW);
  assert.equal(env.root.getAttribute('data-workspace-view'), 'advanced');
  assert.equal(env.root.getAttribute('data-dock-density'), 'full');
});

test('restores a stored view and ignores invalid stored values', () => {
  assert.equal(new ViewManager(buildEnv({ stored: 'debugging' })).getView(), 'debugging');
  assert.equal(new ViewManager(buildEnv({ stored: 'bogus' })).getView(), DEFAULT_VIEW);
});

test('URL ?view= overrides stored view', () => {
  const manager = new ViewManager(buildEnv({ stored: 'advanced', search: '?view=programming' }));
  assert.equal(manager.getView(), 'programming');
});

test('setView persists, updates attribute, notifies listeners, rejects invalid', () => {
  const env = buildEnv();
  const manager = new ViewManager(env);
  const seen = [];
  manager.onChange((view) => seen.push(view));

  assert.equal(manager.setView('programming'), true);
  assert.equal(env.store.get(STORAGE_KEY), 'programming');
  assert.equal(env.root.getAttribute('data-workspace-view'), 'programming');
  assert.equal(env.root.getAttribute('data-dock-density'), 'essential');
  assert.deepEqual(seen, ['programming']);

  assert.equal(manager.setView('programming'), false);
  assert.equal(manager.setView('nope'), false);
  assert.equal(manager.getView(), 'programming');
  assert.deepEqual(seen, ['programming']);
});

test('registerPanel hides panels outside their allowed views', () => {
  const env = buildEnv({ panelIds: ['debuggerPanel'] });
  const manager = new ViewManager(env);
  manager.registerPanel({ id: 'debuggerPanel', allowedViews: ['debugging', 'advanced'] });
  const panel = env.panels.debuggerPanel;

  assert.equal(panel.classList.contains(HIDDEN_CLASS), false);
  manager.setView('programming');
  assert.equal(panel.classList.contains(HIDDEN_CLASS), true);
  manager.setView('debugging');
  assert.equal(panel.classList.contains(HIDDEN_CLASS), false);
});

test('selector buttons reflect state and switch views on click', () => {
  const env = buildEnv({ buttons: ['programming', 'debugging', 'advanced'] });
  const manager = new ViewManager(env);
  manager.bindUi();
  const [programmingBtn, , advancedBtn] = env.buttonEls;

  assert.equal(advancedBtn.getAttribute('aria-pressed'), 'true');
  programmingBtn.dispatchEvent({ type: 'click' });
  assert.equal(manager.getView(), 'programming');
  assert.equal(programmingBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(advancedBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(programmingBtn.classList.contains('active'), true);
});

test('F1/F2/F3/F4 switch views and modified keys are ignored', () => {
  const env = buildEnv();
  const manager = new ViewManager(env);
  let prevented = 0;
  const press = (key, extra = {}) => manager.handleKeydown({ key, preventDefault: () => { prevented += 1; }, ...extra });

  assert.equal(press('F1'), true);
  assert.equal(manager.getView(), 'simplified');
  assert.equal(press('F2'), true);
  assert.equal(manager.getView(), 'programming');
  assert.equal(press('F3'), true);
  assert.equal(manager.getView(), 'debugging');
  assert.equal(press('F4'), true);
  assert.equal(manager.getView(), 'advanced');
  assert.equal(press('F3', { ctrlKey: true }), false);
  assert.equal(press('a'), false);
  assert.equal(manager.getView(), 'advanced');
  assert.equal(prevented, 4);
});

test('storage failures do not break view switching', () => {
  const env = buildEnv();
  env.storage.setItem = () => { throw new Error('quota'); };
  const manager = new ViewManager(env);
  assert.equal(manager.setView('programming'), true);
  assert.equal(manager.getView(), 'programming');
});

test('registers default panels and applies visibility rules in simplified, programming and debugging views', () => {
  const panelIds = [
    'arenaSplitPane', 'arenaSplitHandle',
    'directTab', 'toneBtn', 'uploadPackageBtn', 'teleopToggleBtn',
    'synthStudioBtn', 'lcdModeBtn', 'toggleSettingsBtn',
    'resourceProfileBar', 'debuggerModeBtn',
    'textModeBtn', 'sfcModeBtn', 'sfcPinBtn',
    'packageDropdownBtn', 'tetheredModeToggle'
  ];
  const env = buildEnv({ panelIds });
  const manager = new ViewManager(env);

  // In Advanced view (default), all panels are shown
  panelIds.forEach((id) => {
    assert.equal(env.panels[id].classList.contains(HIDDEN_CLASS), false, `${id} should be visible in advanced`);
  });

  // Switch to Simplified student view
  manager.setView('simplified');
  assert.equal(env.root.getAttribute('data-dock-density'), 'minimal');
  // In simplified view, 2D arena and complex controls are hidden to avoid distractions
  assert.equal(env.panels.arenaSplitPane.classList.contains(HIDDEN_CLASS), true, 'arenaSplitPane must be hidden in simplified');
  assert.equal(env.panels.arenaSplitHandle.classList.contains(HIDDEN_CLASS), true, 'arenaSplitHandle must be hidden in simplified');
  assert.equal(env.panels.textModeBtn.classList.contains(HIDDEN_CLASS), true, 'textModeBtn must be hidden in simplified');
  assert.equal(env.panels.sfcModeBtn.classList.contains(HIDDEN_CLASS), true, 'sfcModeBtn must be hidden in simplified');
  assert.equal(env.panels.debuggerModeBtn.classList.contains(HIDDEN_CLASS), true, 'debuggerModeBtn must be hidden in simplified');

  // Switch to Programming view
  manager.setView('programming');
  assert.equal(env.root.getAttribute('data-dock-density'), 'essential');
  // In programming view, 2D arena and text/sfc are available
  assert.equal(env.panels.arenaSplitPane.classList.contains(HIDDEN_CLASS), false, 'arenaSplitPane must be visible in programming');
  assert.equal(env.panels.arenaSplitHandle.classList.contains(HIDDEN_CLASS), false, 'arenaSplitHandle must be visible in programming');
  assert.equal(env.panels.textModeBtn.classList.contains(HIDDEN_CLASS), false, 'textModeBtn must be visible in programming');
  assert.equal(env.panels.sfcModeBtn.classList.contains(HIDDEN_CLASS), false, 'sfcModeBtn must be visible in programming');

  const programmingHidden = [
    'directTab', 'toneBtn', 'uploadPackageBtn', 'teleopToggleBtn',
    'synthStudioBtn', 'lcdModeBtn', 'toggleSettingsBtn',
    'resourceProfileBar', 'debuggerModeBtn'
  ];
  programmingHidden.forEach((id) => {
    assert.equal(env.panels[id].classList.contains(HIDDEN_CLASS), true, `${id} should be hidden in programming`);
  });

  // Switch to Debugging view
  manager.setView('debugging');
  // directTab and lab toys remain hidden
  ['directTab', 'toneBtn', 'uploadPackageBtn', 'teleopToggleBtn', 'synthStudioBtn', 'lcdModeBtn'].forEach((id) => {
    assert.equal(env.panels[id].classList.contains(HIDDEN_CLASS), true, `${id} should be hidden in debugging`);
  });
  // Diagnostics & Debugger button are visible
  ['toggleSettingsBtn', 'resourceProfileBar', 'debuggerModeBtn'].forEach((id) => {
    assert.equal(env.panels[id].classList.contains(HIDDEN_CLASS), false, `${id} should be visible in debugging`);
  });
});

test('automatically switches to programming tab and handles debugger mode transitions', () => {
  const panelIds = ['programmingTab', 'debuggerModeBtn', 'blocksModeBtn'];
  const env = buildEnv({ panelIds });
  let programmingTabClicked = 0;
  let debuggerBtnClicked = 0;
  let blocksBtnClicked = 0;

  env.panels.programmingTab.addEventListener('click', () => {
    programmingTabClicked += 1;
    env.panels.programmingTab.setAttribute('aria-selected', 'true');
  });
  env.panels.debuggerModeBtn.addEventListener('click', () => {
    debuggerBtnClicked += 1;
    env.panels.debuggerModeBtn.classList.add('active');
  });
  env.panels.blocksModeBtn.addEventListener('click', () => {
    blocksBtnClicked += 1;
    env.panels.debuggerModeBtn.classList.remove('active');
  });

  const manager = new ViewManager(env);

  // Switching to programming triggers programmingTab click
  manager.setView('programming');
  assert.equal(programmingTabClicked, 1);

  // Switching to debugging triggers debuggerModeBtn click
  manager.setView('debugging');
  assert.equal(debuggerBtnClicked, 1);
  assert.equal(env.panels.debuggerModeBtn.classList.contains('active'), true);

  // Switching back to programming triggers blocksModeBtn to exit debugger mode
  manager.setView('programming');
  assert.equal(blocksBtnClicked, 1);
  assert.equal(env.panels.debuggerModeBtn.classList.contains('active'), false);

  // Switching to simplified also triggers blocksModeBtn and ensures blocks active
  manager.setView('simplified');
  assert.equal(blocksBtnClicked, 2);
  assert.equal(env.panels.debuggerModeBtn.classList.contains('active'), false);
});

