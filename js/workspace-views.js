'use strict';

/**
 * K'NEX Flow Studio — Workspace Perspectives Manager
 *
 * Controls which Studio panels are shown for the selected perspective:
 *   - simplified  : distraction-free student mode (Blockly editor + minimal dock, no 2D arena)
 *   - programming : code editor + SFC + 2D arena + essential hardware dock
 *   - debugging   : programming + in-flight debugger + full hardware dock
 *   - advanced    : full lab console (the original Studio layout)
 *
 * The active view is exposed as `data-workspace-view` on <html>, persisted in
 * localStorage, and can be overridden with the `?view=` URL parameter.
 * Vanilla JS, no dependencies.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexViewManager = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  const VIEWS = Object.freeze(['simplified', 'programming', 'debugging', 'advanced']);
  const DEFAULT_VIEW = 'advanced';
  const STORAGE_KEY = 'knexflow.workspaceView';
  const HIDDEN_CLASS = 'workspace-view-hidden';
  const SHORTCUTS = Object.freeze({
    F1: 'simplified',
    F2: 'programming',
    F3: 'debugging',
    F4: 'advanced'
  });

  const DEFAULT_PANELS = Object.freeze([
    // Arena and resizer: hidden in simplified to avoid distractions
    { id: 'arenaSplitPane', allowedViews: ['programming', 'debugging', 'advanced'] },
    { id: 'arenaSplitHandle', allowedViews: ['programming', 'debugging', 'advanced'] },

    // Advanced-only lab tools and direct control tab
    { id: 'directTab', allowedViews: ['advanced'] },
    { id: 'toneBtn', allowedViews: ['advanced'] },
    { id: 'uploadPackageBtn', allowedViews: ['advanced'] },
    { id: 'teleopToggleBtn', allowedViews: ['advanced'] },
    { id: 'synthStudioBtn', allowedViews: ['advanced'] },
    { id: 'lcdModeBtn', allowedViews: ['advanced'] },

    // Debugging and Advanced diagnostics
    { id: 'toggleSettingsBtn', allowedViews: ['debugging', 'advanced'] },
    { id: 'resourceProfileBar', allowedViews: ['debugging', 'advanced'] },
    { id: 'debuggerModeBtn', allowedViews: ['debugging', 'advanced'] },

    // Student/simplified exclusions: hide complex language modes & package tools
    { id: 'textModeBtn', allowedViews: ['programming', 'debugging', 'advanced'] },
    { id: 'sfcModeBtn', allowedViews: ['programming', 'debugging', 'advanced'] },
    { id: 'sfcPinBtn', allowedViews: ['programming', 'debugging', 'advanced'] },
    { id: 'packageDropdownBtn', allowedViews: ['programming', 'debugging', 'advanced'] },
    { id: 'tetheredModeToggle', allowedViews: ['programming', 'debugging', 'advanced'] }
  ]);

  function triggerClick(el) {
    if (!el) return;
    if (typeof el.click === 'function') {
      el.click();
    } else if (typeof el.dispatchEvent === 'function') {
      el.dispatchEvent({ type: 'click' });
    }
  }

  function isValidView(view) {
    return VIEWS.includes(view);
  }

  class ViewManager {
    /**
     * @param {object} [options] Injectable environment (used by tests).
     * @param {Document} [options.document]
     * @param {Storage} [options.storage]
     * @param {string} [options.search] URL query string, e.g. '?view=programming'.
     * @param {boolean} [options.registerDefaults] Whether to register DEFAULT_PANELS.
     */
    constructor(options = {}) {
      this.document = options.document !== undefined ? options.document : (typeof document !== 'undefined' ? document : null);
      this.storage = options.storage !== undefined ? options.storage : this._defaultStorage();
      this.search = options.search !== undefined ? options.search : (typeof location !== 'undefined' ? location.search : '');
      this.panels = new Map();
      this.listeners = new Set();
      if (options.registerDefaults !== false) {
        this.registerDefaultPanels();
      }
      this.view = this._resolveInitialView();
      this._apply();
    }

    _defaultStorage() {
      try {
        return typeof localStorage !== 'undefined' ? localStorage : null;
      } catch {
        return null;
      }
    }

    _resolveInitialView() {
      const fromUrl = this._readUrlView();
      if (fromUrl) return fromUrl;
      const stored = this._readStoredView();
      return stored || DEFAULT_VIEW;
    }

    _readUrlView() {
      try {
        const value = new URLSearchParams(this.search || '').get('view');
        return isValidView(value) ? value : null;
      } catch {
        return null;
      }
    }

    _readStoredView() {
      try {
        const value = this.storage ? this.storage.getItem(STORAGE_KEY) : null;
        return isValidView(value) ? value : null;
      } catch {
        return null;
      }
    }

    getView() {
      return this.view;
    }

    getViews() {
      return VIEWS.slice();
    }

    /** Switch perspective. Returns true when the view actually changed. */
    setView(view) {
      if (!isValidView(view)) return false;
      const changed = view !== this.view;
      this.view = view;
      try {
        if (this.storage) this.storage.setItem(STORAGE_KEY, view);
      } catch {
        // Storage unavailable (private mode / quota); the view still applies for this session.
      }
      this._apply();
      if (changed) this.listeners.forEach((listener) => listener(view));
      return changed;
    }

    /** Subscribe to view changes. Returns an unsubscribe function. */
    onChange(listener) {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    }

    /** Register standard studio panels according to the Phase 1 spec. */
    registerDefaultPanels() {
      DEFAULT_PANELS.forEach((entry) => this.registerPanel(entry));
    }

    /**
     * Register a panel so it is hidden outside its allowed views. Uses a dedicated
     * class so it never conflicts with the existing `hidden` toggles of each panel.
     */
    registerPanel({ id, allowedViews }) {
      const allowed = (Array.isArray(allowedViews) ? allowedViews : VIEWS).filter(isValidView);
      this.panels.set(id, allowed);
      this._applyPanels();
    }

    _apply() {
      const doc = this.document;
      if (doc && doc.documentElement && typeof doc.documentElement.setAttribute === 'function') {
        doc.documentElement.setAttribute('data-workspace-view', this.view);
        // Density: simplified uses minimal, programming uses essential, debugging/advanced use full
        let density = 'full';
        if (this.view === 'simplified') {
          density = 'minimal';
        } else if (this.view === 'programming') {
          density = 'essential';
        }
        doc.documentElement.setAttribute('data-dock-density', density);
      }
      this._applyPanels();
      this._syncSelector();
      this._applyPerspectiveBehaviors();
    }

    _applyPerspectiveBehaviors() {
      const doc = this.document;
      if (!doc || typeof doc.getElementById !== 'function') return;

      // When switching to simplified, programming, or debugging, ensure we leave Direct Control
      if (this.view === 'simplified' || this.view === 'programming' || this.view === 'debugging') {
        const programmingTab = doc.getElementById('programmingTab');
        if (programmingTab && programmingTab.getAttribute('aria-selected') !== 'true') {
          triggerClick(programmingTab);
        }
      }

      // In simplified perspective, force Blocks mode
      if (this.view === 'simplified') {
        const blocksBtn = doc.getElementById('blocksModeBtn');
        if (blocksBtn) triggerClick(blocksBtn);
      }

      // In debugging perspective, activate the in-flight debugger workbench
      if (this.view === 'debugging') {
        const debuggerBtn = doc.getElementById('debuggerModeBtn');
        if (debuggerBtn && !debuggerBtn.classList.contains('active')) {
          triggerClick(debuggerBtn);
        }
      } else if (this.view === 'programming' || this.view === 'simplified') {
        // Return to blocks if previously on debugger
        const debuggerBtn = doc.getElementById('debuggerModeBtn');
        if (debuggerBtn && debuggerBtn.classList.contains('active')) {
          const blocksBtn = doc.getElementById('blocksModeBtn');
          if (blocksBtn) triggerClick(blocksBtn);
        }
      }

      // Signal layout resizers (Blockly, 2D Arena, Telemetry canvases)
      if (typeof window !== 'undefined') {
        if (typeof window.dispatchEvent === 'function') {
          try {
            window.dispatchEvent(new Event('knex:layout-resize'));
          } catch {
            // Synthetic / test window
          }
        }
        if (window.Blockly && window.__knexWorkspace && typeof window.Blockly.svgResize === 'function') {
          try {
            window.Blockly.svgResize(window.__knexWorkspace);
          } catch {
            // Blockly not rendered yet
          }
        }
        if (window.__knexTelemetryUi && typeof window.__knexTelemetryUi.invalidateCanvases === 'function') {
          try {
            window.__knexTelemetryUi.invalidateCanvases();
          } catch {
            // Telemetry UI not rendered yet
          }
        }
      }
    }

    _applyPanels() {
      const doc = this.document;
      if (!doc || typeof doc.getElementById !== 'function') return;
      this.panels.forEach((allowed, id) => {
        const el = doc.getElementById(id);
        if (el && el.classList) el.classList.toggle(HIDDEN_CLASS, !allowed.includes(this.view));
      });
    }

    _selectorButtons() {
      const doc = this.document;
      if (!doc || typeof doc.querySelectorAll !== 'function') return [];
      return Array.from(doc.querySelectorAll('[data-view-option]'));
    }

    _syncSelector() {
      this._selectorButtons().forEach((button) => {
        const selected = button.getAttribute('data-view-option') === this.view;
        if (button.classList) button.classList.toggle('active', selected);
        if (typeof button.setAttribute === 'function') button.setAttribute('aria-pressed', String(selected));
      });
    }

    /** Wire the header selector buttons and F1-F3 keyboard shortcuts. */
    bindUi() {
      this._selectorButtons().forEach((button) => {
        button.addEventListener('click', () => this.setView(button.getAttribute('data-view-option')));
      });
      if (this.document && typeof this.document.addEventListener === 'function') {
        this.document.addEventListener('keydown', (event) => this.handleKeydown(event));
      }
      this._syncSelector();
      this._apply();
    }

    handleKeydown(event) {
      if (!event || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
      const view = SHORTCUTS[event.key];
      if (!view) return false;
      if (typeof event.preventDefault === 'function') event.preventDefault();
      this.setView(view);
      return true;
    }
  }

  const api = {
    ViewManager,
    VIEWS,
    DEFAULT_VIEW,
    STORAGE_KEY,
    HIDDEN_CLASS,
    isValidView
  };

  // Browser bootstrap: one shared manager on window.
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const manager = new ViewManager();
    const init = () => {
      manager.bindUi();
      manager._apply();
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('load', () => manager._apply());
    }
    window.__knexViewManager = manager;
  }

  return api;
});

