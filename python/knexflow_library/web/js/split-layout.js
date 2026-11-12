'use strict';

/**
 * K'NEX Flow Studio — Split Layout (resizable 2D Arena pane)
 *
 * Drag handle between the code editor and the 2D arena. Pointer events cover
 * mouse, pen and touch; the handle is keyboard accessible (ArrowLeft/Right,
 * Home/End, double-click to reset). The chosen width is persisted.
 *
 * The handle is only shown at >= 1280px (see css/custom.css); below that the
 * arena stacks under the editor at full width and this module does nothing.
 * Vanilla JS, no dependencies.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexSplitLayout = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  const STORAGE_KEY = 'knexflow.arenaPaneWidth';
  const DEFAULT_WIDTH = 384; // 24rem
  const MIN_WIDTH = 240;
  const MAX_FRACTION = 0.6;
  const KEY_STEP = 24;

  function clampWidth(width, min, max) {
    const safeMax = Math.max(min, max);
    return Math.min(safeMax, Math.max(min, Math.round(width)));
  }

  class SplitResizer {
    /**
     * @param {object} options
     * @param {HTMLElement} options.handle   Separator element.
     * @param {HTMLElement} options.pane     Pane whose width is controlled (to the right of the handle).
     * @param {HTMLElement} options.container Element used to derive the maximum width.
     * @param {Function} [options.onResize]  Called (with the new width) after every width change.
     * @param {Storage} [options.storage]
     */
    constructor({ handle, pane, container, onResize, storage, minWidth, defaultWidth, maxFraction }) {
      this.handle = handle;
      this.pane = pane;
      this.container = container;
      this.onResize = typeof onResize === 'function' ? onResize : () => {};
      this.storage = storage !== undefined ? storage : this._defaultStorage();
      this.minWidth = minWidth || MIN_WIDTH;
      this.defaultWidth = defaultWidth || DEFAULT_WIDTH;
      this.maxFraction = maxFraction || MAX_FRACTION;
      this.dragging = false;
      this.startX = 0;
      this.startWidth = 0;
      this.width = this._loadWidth();
      this._apply(false);
    }

    _defaultStorage() {
      try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
      } catch {
        return null;
      }
    }

    _loadWidth() {
      try {
        const stored = this.storage ? Number(this.storage.getItem(STORAGE_KEY)) : NaN;
        if (Number.isFinite(stored) && stored > 0) return stored;
      } catch {
        // ignore unavailable storage
      }
      return this.defaultWidth;
    }

    maxWidth() {
      const rect = this.container && typeof this.container.getBoundingClientRect === 'function'
        ? this.container.getBoundingClientRect()
        : null;
      const available = rect && rect.width ? rect.width : 1600;
      return Math.floor(available * this.maxFraction);
    }

    setWidth(width, { persist = true } = {}) {
      this.width = clampWidth(width, this.minWidth, this.maxWidth());
      this._apply(true);
      if (persist) this._save();
    }

    reset() {
      this.setWidth(this.defaultWidth);
    }

    _apply(notify) {
      const px = `${this.width}px`;
      if (this.pane && this.pane.style) {
        this.pane.style.flexBasis = px;
        this.pane.style.width = px;
      }
      if (this.handle && typeof this.handle.setAttribute === 'function') {
        const max = this.maxWidth();
        this.handle.setAttribute('aria-valuemin', String(this.minWidth));
        this.handle.setAttribute('aria-valuemax', String(max));
        this.handle.setAttribute('aria-valuenow', String(this.width));
      }
      if (notify) this.onResize(this.width);
    }

    _save() {
      try {
        if (this.storage) this.storage.setItem(STORAGE_KEY, String(this.width));
      } catch {
        // ignore unavailable storage
      }
    }

    startDrag(clientX) {
      this.dragging = true;
      this.startX = clientX;
      this.startWidth = this.width;
      if (this.handle && this.handle.classList) this.handle.classList.add('dragging');
    }

    dragTo(clientX) {
      if (!this.dragging) return;
      // The pane sits to the right of the handle: dragging left grows it.
      this.setWidth(this.startWidth + (this.startX - clientX), { persist: false });
    }

    endDrag() {
      if (!this.dragging) return;
      this.dragging = false;
      if (this.handle && this.handle.classList) this.handle.classList.remove('dragging');
      this._save();
    }

    handleKeydown(event) {
      let handled = true;
      switch (event.key) {
        case 'ArrowLeft': this.setWidth(this.width + KEY_STEP); break;
        case 'ArrowRight': this.setWidth(this.width - KEY_STEP); break;
        case 'Home': this.setWidth(this.minWidth); break;
        case 'End': this.setWidth(this.maxWidth()); break;
        default: handled = false;
      }
      if (handled && typeof event.preventDefault === 'function') event.preventDefault();
      return handled;
    }

    bind() {
      const handle = this.handle;
      if (!handle || typeof handle.addEventListener !== 'function') return;
      handle.addEventListener('pointerdown', (event) => {
        if (typeof event.button === 'number' && event.button !== 0) return;
        if (typeof handle.setPointerCapture === 'function' && event.pointerId !== undefined) {
          try { handle.setPointerCapture(event.pointerId); } catch { /* pointer already released */ }
        }
        this.startDrag(event.clientX);
        if (typeof event.preventDefault === 'function') event.preventDefault();
      });
      handle.addEventListener('pointermove', (event) => this.dragTo(event.clientX));
      handle.addEventListener('pointerup', () => this.endDrag());
      handle.addEventListener('pointercancel', () => this.endDrag());
      handle.addEventListener('keydown', (event) => this.handleKeydown(event));
      handle.addEventListener('dblclick', () => this.reset());
    }
  }

  // Browser bootstrap
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const init = () => {
      const handle = document.getElementById('arenaSplitHandle');
      const pane = document.getElementById('arenaSplitPane');
      const container = document.getElementById('programmingPanel');
      if (!handle || !pane || !container) return;
      const resizer = new SplitResizer({
        handle,
        pane,
        container,
        onResize: () => {
          // Blockly clips its SVG unless it is told the editor area changed (js/programming.js listens).
          window.dispatchEvent(new Event('knex:layout-resize'));
          const arena = window.__knexArenaController;
          if (arena && typeof arena.onArenaResize === 'function') arena.onArenaResize();
        }
      });
      resizer.bind();
      window.__knexSplitResizer = resizer;
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  return { SplitResizer, clampWidth, STORAGE_KEY, DEFAULT_WIDTH, MIN_WIDTH, MAX_FRACTION };
});

