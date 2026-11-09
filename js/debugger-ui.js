/**
 * K'NEX Flow - In-Flight Debugger & Variable Watch UI Module
 * Renders interpreter execution state, 16-thread PC tracker (Packet 3),
 * live PIC RAM variable watch (var5..var15), and variable injection ('CG').
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexDebuggerUi = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  class KnexDebuggerUi {
    constructor(options = {}) {
      this.elements = Object.assign({
        headerInterpreterStatePill: null,
        debuggerInterpreterStateBadge: null,
        controllerInterpreterStatus: null,
        controllerInterpreterDiagnostics: null,
        threadTrackerGrid: null,
        threadTrackerFreshness: null,
        variableWatchTbody: null,
        variableInjectStatus: null,
        sfcThreadTracker: null,
        sfcActiveThreadCount: null,
        sfcThreadBadges: null,
        pauseButtons: [],
        resumeButtons: [],
        stepButtons: [],
        stopButtons: [],
        startButtons: []
      }, options.elements || {});

      this.callbacks = Object.assign({
        onInjectVariable: null,
        onStart: null,
        onPause: null,
        onResume: null,
        onStep: null,
        onStop: null,
        onLog: null,
        isConnected: () => false,
        isSimulated: () => false
      }, options.callbacks || {});

      this.state = {
        initializedTable: false,
        variables: {},
        lastInterpreter: null
      };

      this._init();
    }

    _init() {
      this.initVariableWatchTable();
      this.bindControls();
    }

    log(type, msg) {
      if (typeof this.callbacks.onLog === 'function') {
        this.callbacks.onLog(type, msg);
      }
    }

    initVariableWatchTable() {
      const tbody = this.elements.variableWatchTbody;
      if (!tbody || this.state.initializedTable) return;
      this.state.initializedTable = true;

      let html = '';
      for (let i = 5; i <= 15; i++) {
        html += `<tr class="hover:bg-slate-900/40 transition-colors">
          <td class="p-1.5 font-bold text-amber-300">var${i}</td>
          <td class="p-1.5 font-mono text-cyan-300" id="varVal_${i}">--</td>
          <td class="p-1.5">
            <input type="number" step="any" id="varInput_${i}" placeholder="Float val" class="w-24 px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-xs text-slate-100 font-mono focus:border-amber-400 focus:outline-none">
          </td>
          <td class="p-1.5 text-right">
            <button type="button" class="var-inject-btn px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[10px] font-mono font-bold transition active:scale-95" data-var-index="${i}">
              Inject (CG)
            </button>
          </td>
        </tr>`;
      }
      tbody.innerHTML = html;

      tbody.addEventListener('click', (e) => {
        const btn = e.target.closest('.var-inject-btn');
        if (!btn) return;
        const idx = parseInt(btn.dataset.varIndex, 10);
        this.handleVariableInject(idx);
      });

      tbody.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.matches('input[type="number"]')) {
          e.preventDefault();
          const idParts = e.target.id.split('_');
          const idx = parseInt(idParts[1], 10);
          this.handleVariableInject(idx);
        }
      });
    }

    async handleVariableInject(varIndex) {
      if (typeof document === 'undefined') return;
      const input = document.getElementById(`varInput_${varIndex}`);
      if (!input) return;
      const rawVal = input.value.trim();
      const statusEl = this.elements.variableInjectStatus;

      if (!rawVal) {
        if (statusEl) {
          statusEl.textContent = `Please enter a value for var${varIndex}.`;
          statusEl.className = 'text-[10px] font-mono text-amber-400';
        }
        return;
      }
      const val = parseFloat(rawVal);
      if (!Number.isFinite(val)) {
        if (statusEl) {
          statusEl.textContent = `Invalid float: "${rawVal}"`;
          statusEl.className = 'text-[10px] font-mono text-rose-400';
        }
        return;
      }

      if (statusEl) {
        statusEl.textContent = `Injecting var${varIndex} = ${val} ('CG')...`;
        statusEl.className = 'text-[10px] font-mono text-cyan-300';
      }

      try {
        if (typeof this.callbacks.onInjectVariable === 'function') {
          await this.callbacks.onInjectVariable(varIndex, val);
        }
        this.state.variables[varIndex] = val;
        const valEl = document.getElementById(`varVal_${varIndex}`);
        if (valEl) {
          valEl.textContent = Number.isInteger(val) ? val.toString() : val.toFixed(2);
        }
        if (statusEl) {
          statusEl.textContent = `Injected var${varIndex} = ${val} (ACK received)`;
          statusEl.className = 'text-[10px] font-mono text-emerald-400 font-bold';
        }
        this.log('success', `Injected var${varIndex} = ${val} ('CG') into controller PIC RAM.`);
      } catch (err) {
        if (statusEl) {
          statusEl.textContent = `Injection failed: ${err.message}`;
          statusEl.className = 'text-[10px] font-mono text-rose-400';
        }
        this.log('err', `Variable injection failed: ${err.message}`);
      }
    }

    bindControls() {
      const addClickListener = (btns, handler) => {
        const list = Array.isArray(btns) ? btns : [btns];
        list.forEach(btn => {
          if (btn && typeof btn.addEventListener === 'function') {
            btn.addEventListener('click', handler);
          }
        });
      };

      addClickListener(this.elements.startButtons, async () => {
        if (typeof this.callbacks.onStart === 'function') {
          try {
            await this.callbacks.onStart();
            this.log('success', 'Control program start command sent.');
          } catch (err) {
            this.log('warn', err.message);
          }
        }
      });

      addClickListener(this.elements.pauseButtons, async () => {
        if (typeof this.callbacks.onPause === 'function') {
          try {
            await this.callbacks.onPause();
            this.log('success', 'Control program pause command sent.');
          } catch (err) {
            this.log('err', `Pause program failed: ${err.message}`);
          }
        }
      });

      addClickListener(this.elements.resumeButtons, async () => {
        if (typeof this.callbacks.onResume === 'function') {
          try {
            await this.callbacks.onResume();
            this.log('success', 'Control program resume command sent.');
          } catch (err) {
            this.log('err', `Resume program failed: ${err.message}`);
          }
        }
      });

      addClickListener(this.elements.stepButtons, async () => {
        if (typeof this.callbacks.onStep === 'function') {
          try {
            await this.callbacks.onStep();
            this.log('success', 'Control program single step command sent.');
          } catch (err) {
            this.log('err', `Single step failed: ${err.message}`);
          }
        }
      });

      addClickListener(this.elements.stopButtons, async () => {
        if (typeof this.callbacks.onStop === 'function') {
          try {
            await this.callbacks.onStop();
          } catch (err) {
            this.log('err', `Stop failed: ${err.message}`);
          }
        }
      });
    }

    renderInterpreterStatus(interpreter) {
      this.state.lastInterpreter = interpreter;
      if (this.elements.variableWatchTbody && !this.state.initializedTable) {
        this.initVariableWatchTable();
      }

      let stateLabel = 'OFFLINE';
      let stateClass = 'text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-900 text-slate-500 border border-slate-800';

      const connected = this.callbacks.isConnected();
      if (connected && interpreter) {
        if (interpreter.state === 1) {
          stateLabel = 'RUNNING';
          stateClass = 'text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-400 border border-emerald-500/50 animate-pulse';
        } else if (interpreter.state === 2) {
          stateLabel = 'PAUSED';
          stateClass = 'text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-500/50';
        } else {
          stateLabel = 'STOPPED';
          stateClass = 'text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800';
        }
      }

      if (this.elements.headerInterpreterStatePill) {
        this.elements.headerInterpreterStatePill.textContent = stateLabel;
        this.elements.headerInterpreterStatePill.className = stateClass;
      }
      if (typeof document !== 'undefined') {
        const ribbonPill = document.getElementById('ribbonInterpreterStatePill');
        if (ribbonPill) {
          ribbonPill.textContent = stateLabel;
          ribbonPill.className = stateClass;
        }
      }
      if (this.elements.debuggerInterpreterStateBadge) {
        this.elements.debuggerInterpreterStateBadge.textContent = stateLabel;
        this.elements.debuggerInterpreterStateBadge.className = stateClass;
      }

      const statusEl = this.elements.controllerInterpreterStatus;
      if (!statusEl) return;

      if (!connected) {
        statusEl.textContent = this.callbacks.isSimulated()
          ? 'Controller interpreter telemetry is unavailable in the simulator.'
          : 'Controller interpreter telemetry is unavailable while WebHID is disconnected.';
        if (this.elements.controllerInterpreterDiagnostics) {
          this.elements.controllerInterpreterDiagnostics.hidden = true;
        }
        if (this.elements.threadTrackerFreshness) {
          this.elements.threadTrackerFreshness.textContent = 'Disconnected';
        }
        return;
      }

      if (!interpreter) {
        statusEl.textContent = 'Waiting for controller interpreter telemetry.';
        if (this.elements.controllerInterpreterDiagnostics) {
          this.elements.controllerInterpreterDiagnostics.hidden = true;
        }
        return;
      }

      const program = interpreter.programNumber === 255
        ? 'development program'
        : `program ${interpreter.programNumber}`;

      const protoClass = typeof KnexProtocolEngine !== 'undefined' ? KnexProtocolEngine : null;
      const stopCodeName = protoClass && protoClass.interpreterStopCodeName
        ? protoClass.interpreterStopCodeName(interpreter.errorCode)
        : `Code ${interpreter.errorCode}`;
      const stateName = protoClass && protoClass.interpreterStateName
        ? protoClass.interpreterStateName(interpreter.state)
        : `State ${interpreter.state}`;

      const details = interpreter.errorCode === 0
        ? ''
        : ` · stop code ${stopCodeName} (${interpreter.errorCode}), parameter ${interpreter.errorParameter}, index ${interpreter.errorIndex}`;

      statusEl.textContent =
        `Controller-reported interpreter: ${stateName} · ${program}${details} · state packet received ${interpreter.stateReceivedAt ? new Date(interpreter.stateReceivedAt).toLocaleTimeString() : 'not yet received'}`;

      if (this.elements.controllerInterpreterDiagnostics) {
        this.elements.controllerInterpreterDiagnostics.hidden = !interpreter.threadIndicesReceivedAt;
        if (interpreter.threadIndicesReceivedAt && interpreter.threadIndices) {
          const indices = interpreter.threadIndices
            .map((index, thread) => `${thread}:0x${index.toString(16).padStart(4, '0')}`)
            .join('  ');
          this.elements.controllerInterpreterDiagnostics.textContent =
            `Raw thread indices (packet received ${new Date(interpreter.threadIndicesReceivedAt).toLocaleTimeString()}): ${indices}`;
        }
      }

      // Multi-Thread PC Tracker (Packet 3)
      if (interpreter.threadIndices) {
        const activeThreads = [];
        if (this.elements.threadTrackerGrid) {
          let gridHtml = '';
          for (let t = 0; t < 16; t++) {
            const pc = interpreter.threadIndices[t] || 0;
            const isActive = pc > 0;
            if (isActive) activeThreads.push({ thread: t, pc });
            const hex = '0x' + pc.toString(16).padStart(4, '0').toUpperCase();
            const borderClass = isActive
              ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-300'
              : 'border-slate-800/80 bg-slate-900/40 text-slate-500';
            gridHtml += `<div class="rounded border ${borderClass} p-1 text-[10px] transition-colors" title="Thread ${t}: PC = ${hex}">
              <div class="text-[9px] text-slate-400 font-bold">T${t}</div>
              <div class="font-mono ${isActive ? 'font-bold text-cyan-300' : ''}">${hex}</div>
            </div>`;
          }
          this.elements.threadTrackerGrid.innerHTML = gridHtml;
        }
        if (this.elements.threadTrackerFreshness) {
          this.elements.threadTrackerFreshness.textContent = interpreter.threadIndicesReceivedAt
            ? `Packet 3: ${new Date(interpreter.threadIndicesReceivedAt).toLocaleTimeString()}`
            : 'Waiting for packet 3';
        }

        // Update SFC thread tracker preview
        if (this.elements.sfcThreadTracker) {
          if (activeThreads.length > 0) {
            this.elements.sfcThreadTracker.classList.remove('hidden');
            if (this.elements.sfcActiveThreadCount) {
              this.elements.sfcActiveThreadCount.textContent = `${activeThreads.length} active thread${activeThreads.length > 1 ? 's' : ''}`;
            }
            if (this.elements.sfcThreadBadges) {
              this.elements.sfcThreadBadges.innerHTML = activeThreads.map(at => {
                const hex = '0x' + at.pc.toString(16).padStart(4, '0').toUpperCase();
                return `<span class="inline-flex items-center gap-1 rounded bg-cyan-900/60 border border-cyan-500/50 px-2 py-0.5 text-[10px] text-cyan-200 font-bold">
                  <span class="text-emerald-400">T${at.thread}</span>: ${hex}
                </span>`;
              }).join(' ');
            }
          } else {
            if (this.elements.sfcActiveThreadCount) {
              this.elements.sfcActiveThreadCount.textContent = '0 active threads (idle)';
            }
            if (this.elements.sfcThreadBadges) {
              this.elements.sfcThreadBadges.innerHTML = '<span class="text-[10px] text-slate-500 italic">No running threads</span>';
            }
          }
        }
      }

      // Live Variable Watch Table (var5..var15)
      if (Array.isArray(interpreter.variables)) {
        interpreter.variables.forEach(v => {
          if (typeof v.index === 'number') {
            this.state.variables[v.index] = v.value;
            if (typeof document !== 'undefined') {
              const valEl = document.getElementById(`varVal_${v.index}`);
              if (valEl) {
                valEl.textContent = Number.isInteger(v.value) ? v.value.toString() : v.value.toFixed(2);
              }
            }
          }
        });
      }
    }
  }

  return KnexDebuggerUi;
});
