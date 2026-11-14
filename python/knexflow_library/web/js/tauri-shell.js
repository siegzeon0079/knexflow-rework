(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexTauriShell = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function normalizeConnectionLabel(connected, rawLabel) {
    if (!connected) return 'Disconnected';
    const text = String(rawLabel || '').trim();
    if (!text) return 'USB Active';
    const upper = text.toUpperCase();
    if (upper.includes('STUDIO')) return 'Studio Proxy';
    if (upper.includes('SIMULATOR')) return 'Simulator';
    if (upper.includes('SERIAL')) return 'Serial';
    if (upper.includes('ANDROID')) return 'USB-OTG';
    return 'USB Active';
  }

  function formatSlotLabel(slot) {
    const num = Number(slot);
    if (num === 255 || num === -1) return 'Dev Slot';
    if (Number.isInteger(num) && num >= 0 && num <= 9) return `Slot ${num}`;
    return 'Slot 0';
  }

  function formatWindowTitle(options = {}) {
    const rawProject = typeof options.projectName === 'string' ? options.projectName.trim() : '';
    const project = rawProject ? rawProject.slice(0, 60) : 'Untitled';
    const slotLabel = formatSlotLabel(options.slot);
    const statusLabel = normalizeConnectionLabel(Boolean(options.connected), options.connectionLabel);
    return `K'NEX Flow — ${project} (${slotLabel}) [${statusLabel}]`;
  }

  function getPlatformBridge() {
    if (typeof KnexPlatformBridge !== 'undefined') return KnexPlatformBridge;
    if (typeof require === 'function') {
      try { return require('./platform-bridge.js'); } catch (_) {}
    }
    return null;
  }

  function getTauriInvoke() {
    const bridge = getPlatformBridge();
    if (bridge && typeof bridge.getTauriInvoke === 'function') {
      return bridge.getTauriInvoke();
    }
    if (typeof window === 'undefined') return null;
    const fn = window.__TAURI__?.core?.invoke
      || window.__TAURI__?.invoke
      || window.__TAURI_INTERNALS__?.invoke;
    return typeof fn === 'function' ? fn : null;
  }

  function getTauriListen() {
    const bridge = getPlatformBridge();
    if (bridge && typeof bridge.getTauriListen === 'function') {
      return bridge.getTauriListen();
    }
    if (typeof window === 'undefined') return null;
    const fn = window.__TAURI__?.event?.listen;
    return typeof fn === 'function' ? fn : null;
  }

  const state = {
    projectName: 'Untitled',
    slot: 0,
    connected: false,
    connectionLabel: 'DISCONNECTED',
    initialized: false,
    lastTitle: '',
    lastStatusLabel: '',
  };

  async function pushShellState() {
    if (typeof document === 'undefined') return;
    const title = formatWindowTitle(state);
    const statusLabel = normalizeConnectionLabel(state.connected, state.connectionLabel);

    if (title !== state.lastTitle) {
      document.title = title;
    }

    const invoke = getTauriInvoke();
    if (invoke && (title !== state.lastTitle || statusLabel !== state.lastStatusLabel)) {
      state.lastTitle = title;
      state.lastStatusLabel = statusLabel;
      try {
        await invoke('update_shell_state', {
          title,
          connected: Boolean(state.connected),
          statusLabel,
        });
      } catch (_) {
        // Ignore when running outside Tauri or before window is ready
      }
    } else {
      state.lastTitle = title;
      state.lastStatusLabel = statusLabel;
    }
  }

  function updateState(partial = {}) {
    if (Object.prototype.hasOwnProperty.call(partial, 'projectName')) {
      state.projectName = partial.projectName || 'Untitled';
    }
    if (Object.prototype.hasOwnProperty.call(partial, 'slot')) {
      state.slot = partial.slot;
    }
    if (Object.prototype.hasOwnProperty.call(partial, 'connected')) {
      state.connected = Boolean(partial.connected);
    }
    if (Object.prototype.hasOwnProperty.call(partial, 'connectionLabel')) {
      state.connectionLabel = partial.connectionLabel || '';
    }
    return pushShellState();
  }

  function triggerTrayEmergencyStop() {
    if (typeof document === 'undefined') return false;
    const eStopBtn = document.getElementById('eStopBtn');
    if (eStopBtn) {
      eStopBtn.click();
      return true;
    }
    if (typeof window !== 'undefined' && window.knexRobot && typeof window.knexRobot.stopAll === 'function') {
      window.knexRobot.stopAll();
      return true;
    }
    return false;
  }

  function init() {
    if (state.initialized || typeof document === 'undefined') return;
    state.initialized = true;

    const programNameInput = document.getElementById('programNameInput');
    if (programNameInput) {
      if (programNameInput.value && programNameInput.value.trim()) {
        state.projectName = programNameInput.value.trim();
      }
      const onNameChange = () => updateState({ projectName: programNameInput.value });
      programNameInput.addEventListener('input', onNameChange);
      programNameInput.addEventListener('change', onNameChange);
    }

    const slotSelect = document.getElementById('headerFlashSlotSelect');
    if (slotSelect) {
      state.slot = slotSelect.value;
      slotSelect.addEventListener('change', () => updateState({ slot: slotSelect.value }));
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('knex:connection-status', (ev) => {
        const detail = ev && ev.detail ? ev.detail : {};
        updateState({
          connected: Boolean(detail.connected),
          connectionLabel: detail.label || '',
        });
      });

      const listen = getTauriListen();
      if (listen) {
        Promise.resolve(listen('knex:tray-estop', () => {
          triggerTrayEmergencyStop();
        })).catch(() => {});
      }
    }

    pushShellState();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  return {
    normalizeConnectionLabel,
    formatSlotLabel,
    formatWindowTitle,
    updateState,
    triggerTrayEmergencyStop,
    init,
  };
}));
