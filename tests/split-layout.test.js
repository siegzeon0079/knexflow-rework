'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SplitResizer, clampWidth, STORAGE_KEY, DEFAULT_WIDTH, MIN_WIDTH } = require('../js/split-layout.js');
const { createMockElement } = require('./helpers/mock-dom.js');

function build({ stored = null, containerWidth = 1500 } = {}) {
  const store = new Map();
  if (stored !== null) store.set(STORAGE_KEY, String(stored));
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v))
  };
  const handle = createMockElement('div');
  const pane = createMockElement('aside');
  const container = createMockElement('main');
  container.getBoundingClientRect = () => ({ left: 0, top: 0, width: containerWidth, height: 800 });
  const resizes = [];
  const resizer = new SplitResizer({ handle, pane, container, storage, onResize: (w) => resizes.push(w) });
  return { resizer, handle, pane, store, resizes };
}

test('clampWidth enforces min and max (and tolerates max < min)', () => {
  assert.equal(clampWidth(100, 240, 900), 240);
  assert.equal(clampWidth(5000, 240, 900), 900);
  assert.equal(clampWidth(500.6, 240, 900), 501);
  assert.equal(clampWidth(500, 240, 100), 240);
});

test('starts at default width, applies it to the pane, and exposes ARIA values', () => {
  const { resizer, pane, handle } = build();
  assert.equal(resizer.width, DEFAULT_WIDTH);
  assert.equal(pane.style.flexBasis, `${DEFAULT_WIDTH}px`);
  assert.equal(handle.getAttribute('aria-valuenow'), String(DEFAULT_WIDTH));
  assert.equal(handle.getAttribute('aria-valuemin'), String(MIN_WIDTH));
  assert.equal(handle.getAttribute('aria-valuemax'), String(Math.floor(1500 * 0.6)));
});

test('restores a persisted width', () => {
  assert.equal(build({ stored: 520 }).resizer.width, 520);
  assert.equal(build({ stored: 'garbage' }).resizer.width, DEFAULT_WIDTH);
});

test('dragging left grows the pane, right shrinks it, clamped, persisted on release', () => {
  const { resizer, pane, store, resizes, handle } = build();
  resizer.startDrag(1000);
  assert.equal(handle.classList.contains('dragging'), true);

  resizer.dragTo(900); // 100px left -> +100
  assert.equal(resizer.width, DEFAULT_WIDTH + 100);
  assert.equal(pane.style.width, `${DEFAULT_WIDTH + 100}px`);
  assert.equal(store.has(STORAGE_KEY), false, 'width is only saved when the drag ends');

  resizer.dragTo(-5000); // huge left drag -> clamped to 60% of 1500
  assert.equal(resizer.width, 900);
  resizer.dragTo(5000); // huge right drag -> clamped to min
  assert.equal(resizer.width, MIN_WIDTH);

  resizer.endDrag();
  assert.equal(handle.classList.contains('dragging'), false);
  assert.equal(store.get(STORAGE_KEY), String(MIN_WIDTH));
  assert.ok(resizes.length >= 3, 'onResize fires on every change so Blockly and the arena can resize');
});

test('dragTo is ignored when no drag is active', () => {
  const { resizer, resizes } = build();
  resizer.dragTo(100);
  assert.equal(resizer.width, DEFAULT_WIDTH);
  assert.equal(resizes.length, 0);
});

test('keyboard: arrows resize, Home/End jump, other keys ignored', () => {
  const { resizer } = build();
  const key = (k) => resizer.handleKeydown({ key: k, preventDefault() {} });

  assert.equal(key('ArrowLeft'), true);
  assert.equal(resizer.width, DEFAULT_WIDTH + 24);
  assert.equal(key('ArrowRight'), true);
  assert.equal(resizer.width, DEFAULT_WIDTH);
  key('Home');
  assert.equal(resizer.width, MIN_WIDTH);
  key('End');
  assert.equal(resizer.width, 900);
  assert.equal(key('a'), false);
});

test('bind(): pointer events drive a drag and double-click resets', () => {
  const { resizer, handle } = build({ stored: 600 });
  resizer.bind();

  handle.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 800, preventDefault() {} });
  handle.dispatchEvent({ type: 'pointermove', clientX: 750 });
  assert.equal(resizer.width, 650);
  handle.dispatchEvent({ type: 'pointerup' });
  assert.equal(resizer.dragging, false);

  handle.dispatchEvent({ type: 'dblclick' });
  assert.equal(resizer.width, DEFAULT_WIDTH);
});

test('non-primary mouse buttons do not start a drag', () => {
  const { resizer, handle } = build();
  resizer.bind();
  handle.dispatchEvent({ type: 'pointerdown', button: 2, clientX: 800, preventDefault() {} });
  assert.equal(resizer.dragging, false);
});

