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

test('F1/F2/F3 switch views and modified keys are ignored', () => {
  const env = buildEnv();
  const manager = new ViewManager(env);
  let prevented = 0;
  const press = (key, extra = {}) => manager.handleKeydown({ key, preventDefault: () => { prevented += 1; }, ...extra });

  assert.equal(press('F1'), true);
  assert.equal(manager.getView(), 'programming');
  assert.equal(press('F2'), true);
  assert.equal(manager.getView(), 'debugging');
  assert.equal(press('F3', { ctrlKey: true }), false);
  assert.equal(press('a'), false);
  assert.equal(manager.getView(), 'debugging');
  assert.equal(prevented, 2);
});

test('storage failures do not break view switching', () => {
  const env = buildEnv();
  env.storage.setItem = () => { throw new Error('quota'); };
  const manager = new ViewManager(env);
  assert.equal(manager.setView('programming'), true);
  assert.equal(manager.getView(), 'programming');
});

