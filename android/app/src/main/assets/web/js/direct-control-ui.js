/**
 * K'NEX Flow - Direct Control UI Module
 * Motor speed sliders, directional buttons, synchronized motor drive,
 * rotation requests, TriLED controls, diagnostic motor probe, and 1-click flash.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexDirectControlUi = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  class KnexDirectControlUi {
    constructor(options = {}) {
      this.elements = Object.assign({
        rotationMotorSelect: null,
        rotationDirectionSelect: null,
        rotationCountInput: null,
        rotationPowerInput: null,
        sendRotationRequestBtn: null,
        rotationRequestStatus: null,
        probeMotorBtn: null,
        syncMotorsToggle: null,
        allStopBtn: null,
        allFwdBtn: null,
        eStopBtn: null,
        headerFlashBtn: null,
        headerFlashBtnText: null,
        headerFlashSlotSelect: null,
        headerFlashStatus: null,
        macroStepForward: null,
        macroStepRev: null,
        macroOscillate: null,
        macroRampSpeed: null
      }, options.elements || {});

      this.callbacks = Object.assign({
        onMotorUpdate: null,
        onEmergencyStop: null,
        onLog: null,
        isHidConnected: () => false,
        isStudioConnected: () => false,
        isSimulated: () => false
      }, options.callbacks || {});

      this.externalState = options.state || null;
      this.activeMacroId = 0;
      this.state = {
        syncMotors: this.externalState ? Boolean(this.externalState.syncMotors) : false,
        motors: (this.externalState && this.externalState.motors) || {
          A: { dir: 'stop', speed: 0, present: false },
          B: { dir: 'stop', speed: 0, present: false },
          C: { dir: 'stop', speed: 0, present: false },
          D: { dir: 'stop', speed: 0, present: false }
        }
      };

      this._init();
    }

    _init() {
      this.bindMotorCards();
      this.bindRotationControls();
      this.bindDiagnosticControls();
      this.bindHeaderFlash();
      this.bindMotionMacros();
    }

    log(type, msg) {
      if (typeof this.callbacks.onLog === 'function') {
        this.callbacks.onLog(type, msg);
      }
    }

    async updateMotor(motorId, dir, speed, transmit = true) {
      if (!this.state.motors[motorId]) return;
      this.state.motors[motorId] = Object.assign({}, this.state.motors[motorId], { dir, speed });
      if (this.externalState && this.externalState.motors) {
        this.externalState.motors[motorId] = this.state.motors[motorId];
      }

      if (typeof document !== 'undefined') {
        const card = document.querySelector(`.motor-card[data-motor="${motorId}"]`);
        if (card) {
          const dirButtons = card.querySelectorAll('.dir-btn');
          const slider = card.querySelector('.motor-speed-slider');
          const speedVal = card.querySelector('.speed-val');
          const statusLabel = card.querySelector('.motor-status-label');
          const spinner = card.querySelector('.motor-spin-indicator');

          if (slider) slider.value = speed;
          if (speedVal) speedVal.textContent = `${speed}%`;

          if (dirButtons) {
            dirButtons.forEach(btn => {
              btn.classList.remove('active-fwd', 'active-rev', 'active-stop', 'active-coast');
              if (btn.getAttribute('data-dir') === dir) {
                btn.classList.add(`active-${dir}`);
              }
            });
          }

          if (statusLabel && spinner) {
            spinner.classList.remove('motor-spinning-cw', 'motor-spinning-ccw');
            if (dir === 'fwd' && speed > 0) {
              statusLabel.textContent = `FORWARD (${speed}%)`;
              statusLabel.className = 'motor-status-label text-[11px] font-mono text-orange-400 font-bold';
              spinner.classList.add('motor-spinning-cw');
              spinner.style.animationDuration = `${Math.max(0.2, 1.5 - (speed / 100))}s`;
            } else if (dir === 'rev' && speed > 0) {
              statusLabel.textContent = `REVERSE (${speed}%)`;
              statusLabel.className = 'motor-status-label text-[11px] font-mono text-cyan-400 font-bold';
              spinner.classList.add('motor-spinning-ccw');
              spinner.style.animationDuration = `${Math.max(0.2, 1.5 - (speed / 100))}s`;
            } else {
              statusLabel.textContent = `STOPPED (0%)`;
              statusLabel.className = 'motor-status-label text-[11px] font-mono text-slate-500';
            }
          }
        }
      }

      if (transmit && typeof this.callbacks.onMotorUpdate === 'function') {
        await this.callbacks.onMotorUpdate(motorId, dir, speed);
      }
    }

    async allForward(speed = 60) {
      for (const m of ['A', 'B', 'C', 'D']) {
        await this.updateMotor(m, 'fwd', speed);
      }
    }

    async triggerEmergencyStop() {
      this.activeMacroId++;
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        try { window.dispatchEvent(new Event('knex:emergency-stop')); } catch (_) {}
      }

      const isTransmitting = Boolean(
        this.callbacks.isHidConnected() ||
        this.callbacks.isStudioConnected() ||
        this.callbacks.isSimulated()
      );
      for (const m of ['A', 'B', 'C', 'D']) {
        await this.updateMotor(m, 'stop', 0, isTransmitting);
      }

      if (typeof this.callbacks.onEmergencyStop === 'function') {
        await this.callbacks.onEmergencyStop();
      }

      this.log('warn', 'Stop requested. Verify the motors have physically stopped.');
    }

    bindMotorCards() {
      if (typeof document === 'undefined') return;

      const motorCards = document.querySelectorAll('.motor-card');
      motorCards.forEach(card => {
        const motorId = card.getAttribute('data-motor');
        const dirButtons = card.querySelectorAll('.dir-btn');
        const slider = card.querySelector('.motor-speed-slider');

        dirButtons.forEach(btn => {
          btn.addEventListener('click', () => {
            const dir = btn.getAttribute('data-dir');
            let currentSpeed = (this.state.motors[motorId] && this.state.motors[motorId].speed) || 60;
            if (dir === 'stop' || dir === 'coast') {
              currentSpeed = 0;
            }
            this.updateMotor(motorId, dir, currentSpeed);

            if (this.state.syncMotors) {
              ['A', 'B', 'C', 'D'].forEach(m => {
                if (m !== motorId) this.updateMotor(m, dir, currentSpeed);
              });
            }
          });
        });

        if (slider) {
          slider.addEventListener('input', (e) => {
            const speed = parseInt(e.target.value, 10);
            let dir = (this.state.motors[motorId] && this.state.motors[motorId].dir) || 'stop';
            if (speed === 0) {
              dir = 'stop';
            } else if (dir === 'stop') {
              dir = 'fwd';
            }
            this.updateMotor(motorId, dir, speed);

            if (this.state.syncMotors) {
              ['A', 'B', 'C', 'D'].forEach(m => {
                if (m !== motorId) this.updateMotor(m, dir, speed);
              });
            }
          });
        }
      });

      if (this.elements.syncMotorsToggle) {
        this.elements.syncMotorsToggle.addEventListener('change', (e) => {
          this.state.syncMotors = e.target.checked;
          if (this.externalState) this.externalState.syncMotors = this.state.syncMotors;
          this.log('sys', `Master Motor Sync: ${this.state.syncMotors ? 'ENABLED' : 'DISABLED'}`);
        });
      }

      if (this.elements.allFwdBtn) {
        this.elements.allFwdBtn.addEventListener('click', () => this.allForward(60));
      }

      if (this.elements.allStopBtn) {
        this.elements.allStopBtn.addEventListener('click', () => this.triggerEmergencyStop());
      }

      if (this.elements.eStopBtn) {
        this.elements.eStopBtn.addEventListener('click', () => this.triggerEmergencyStop());
      }
    }

    bindRotationControls() {
      const btn = this.elements.sendRotationRequestBtn;
      if (!btn) return;

      btn.addEventListener('click', async () => {
        const motorSelect = this.elements.rotationMotorSelect;
        const dirSelect = this.elements.rotationDirectionSelect;
        const countInput = this.elements.rotationCountInput;
        const powerInput = this.elements.rotationPowerInput;
        const statusEl = this.elements.rotationRequestStatus;

        const motorId = motorSelect ? motorSelect.value : 'A';
        const direction = dirSelect ? dirSelect.value : 'fwd';
        const rotations = Number(countInput ? countInput.value : 0);
        const speed = Number(powerInput ? powerInput.value : 0);

        if (!this.state.motors[motorId]) {
          if (statusEl) {
            statusEl.textContent = 'Choose a valid motor port.';
            statusEl.className = 'mt-3 text-xs text-rose-300';
          }
          return;
        }
        if (!['fwd', 'rev'].includes(direction)) {
          if (statusEl) {
            statusEl.textContent = 'Choose forward or reverse direction.';
            statusEl.className = 'mt-3 text-xs text-rose-300';
          }
          return;
        }
        if (!Number.isFinite(rotations) || rotations < 0.1 || rotations > 1000) {
          if (statusEl) {
            statusEl.textContent = 'Rotation target must be from 0.1 to 1000.';
            statusEl.className = 'mt-3 text-xs text-rose-300';
          }
          return;
        }
        if (!Number.isInteger(speed) || speed < 1 || speed > 100) {
          if (statusEl) {
            statusEl.textContent = 'Power must be a whole number from 1 to 100%.';
            statusEl.className = 'mt-3 text-xs text-rose-300';
          }
          return;
        }
        if (!this.callbacks.isHidConnected()) {
          if (statusEl) {
            statusEl.textContent = 'Connect the physical controller to send a rotation target. Live rotation actions are not simulated.';
            statusEl.className = 'mt-3 text-xs text-amber-300';
          }
          return;
        }

        btn.disabled = true;
        if (statusEl) {
          statusEl.textContent = `Sending ${rotations} rotation target to Port ${motorId}...`;
          statusEl.className = 'mt-3 text-xs text-cyan-200';
        }

        const signedSpeed = direction === 'rev' ? -speed : speed;
        try {
          if (typeof this.callbacks.onRotationRequest === 'function') {
            await this.callbacks.onRotationRequest(motorId, rotations, signedSpeed);
          }
          if (statusEl) {
            statusEl.textContent = `Port ${motorId}: ${rotations} rotations requested ${direction === 'rev' ? 'in reverse' : 'forward'} at ${speed}% power. Remaining rotations are not reported by the controller.`;
            statusEl.className = 'mt-3 text-xs text-emerald-300';
          }
          this.log('success', `Port ${motorId} rotation target sent: ${rotations} rotations ${direction} at ${speed}% power; remaining count is unavailable.`);
        } catch (error) {
          if (statusEl) {
            statusEl.textContent = `Could not send rotation target: ${error.message}`;
            statusEl.className = 'mt-3 text-xs text-rose-300';
          }
          this.log('err', `Port ${motorId} rotation target failed: ${error.message}`);
        } finally {
          btn.disabled = false;
        }
      });
    }

    bindDiagnosticControls() {
      const probeBtn = this.elements.probeMotorBtn;
      if (!probeBtn) return;

      probeBtn.addEventListener('click', async () => {
        if (!this.callbacks.isHidConnected() && !this.callbacks.isSimulated()) {
          this.log('warn', 'Please click "CONNECT CONTROLLER" before running probe!');
          return;
        }

        this.log('sys', '================================================');
        this.log('sys', '>>> EXECUTING HARDWARE MOTOR A DIAGNOSTIC <<<');
        this.log('sys', 'Command: SetMotorValue(Motor 0, Action=Time, Param=2.5s, Speed=+60)');

        try {
          await this.updateMotor('A', 'fwd', 60);
          if (typeof this.callbacks.onTimedMotorProbe === 'function') {
            await this.callbacks.onTimedMotorProbe(0, 2.5, 60);
          }
          this.log('success', 'Motor A forward command accepted by controller!');
          await new Promise(r => { const t = setTimeout(r, 2600); if (t && typeof t.unref === 'function') t.unref(); });
          await this.updateMotor('A', 'stop', 0);
          this.log('sys', 'Motor A completed timed run. Returned to STOP.');
        } catch (err) {
          this.log('err', `Motor A diagnostic error: ${err.message}`);
        }
        this.log('sys', '================================================');
      });
    }

    bindHeaderFlash() {
      const flashBtn = this.elements.headerFlashBtn;
      if (!flashBtn) return;

      flashBtn.addEventListener('click', async () => {
        const slotSelect = this.elements.headerFlashSlotSelect;
        const statusEl = this.elements.headerFlashStatus;
        const slot = Number(slotSelect ? slotSelect.value : 0);

        const setFlashStatus = (text, statusType = 'info') => {
          if (!statusEl) return;
          statusEl.classList.remove('hidden');
          statusEl.textContent = text;
          const baseClasses = 'absolute top-full right-0 mt-1 z-50 whitespace-nowrap pointer-events-none shadow-lg tabular-nums text-[10px] font-mono px-2 py-0.5 rounded';
          if (statusType === 'success') {
            statusEl.className = `${baseClasses} bg-emerald-950/95 text-emerald-300 border border-emerald-700 font-bold`;
          } else if (statusType === 'error') {
            statusEl.className = `${baseClasses} bg-rose-950/95 text-rose-300 border border-rose-700 font-bold`;
          } else if (statusType === 'warning') {
            statusEl.className = `${baseClasses} bg-amber-950/95 text-amber-300 border border-amber-700 font-bold`;
          } else {
            statusEl.className = `${baseClasses} bg-violet-950/95 text-violet-300 border border-violet-800 animate-pulse`;
          }
        };

        if (typeof this.callbacks.onHeaderFlash === 'function') {
          await this.callbacks.onHeaderFlash(slot, setFlashStatus);
        }
      });
    }

    bindMotionMacros() {
      const sleep = (ms) => new Promise(r => { const t = setTimeout(r, ms); if (t && typeof t.unref === 'function') t.unref(); });
      const isConnectedOrSim = () => (
        this.callbacks.isHidConnected() ||
        this.callbacks.isStudioConnected() ||
        this.callbacks.isSimulated()
      );

      const isMacroValid = (id) => this.activeMacroId === id;

      const runGuardedMacro = async (name, sequenceFn) => {
        if (!isConnectedOrSim()) {
          this.log('warn', 'Connect controller or enable simulation before running motion macro.');
          return;
        }
        const macroId = ++this.activeMacroId;
        this.log('sys', `=== STARTING MOTION MACRO: ${name} ===`);
        try {
          await sequenceFn(macroId);
          if (isMacroValid(macroId)) {
            this.log('success', `=== MOTION MACRO FINISHED: ${name} ===`);
          }
        } catch (err) {
          this.log('err', `Motion macro ${name} error: ${err.message}`);
        } finally {
          if (isMacroValid(macroId)) {
            for (const m of ['A', 'B', 'C', 'D']) {
              await this.updateMotor(m, 'stop', 0);
            }
          }
        }
      };

      const macroStepForward = this.elements.macroStepForward || (typeof document !== 'undefined' ? document.getElementById('macroStepForward') : null);
      const macroStepRev = this.elements.macroStepRev || (typeof document !== 'undefined' ? document.getElementById('macroStepRev') : null);
      const macroOscillate = this.elements.macroOscillate || (typeof document !== 'undefined' ? document.getElementById('macroOscillate') : null);
      const macroRampSpeed = this.elements.macroRampSpeed || (typeof document !== 'undefined' ? document.getElementById('macroRampSpeed') : null);

      if (macroStepForward) {
        macroStepForward.addEventListener('click', () => {
          runGuardedMacro('STEP 1.0s (All Motors Fwd)', async (macroId) => {
            await this.allForward(50);
            await sleep(1000);
          });
        });
      }

      if (macroStepRev) {
        macroStepRev.addEventListener('click', () => {
          runGuardedMacro('PULSE REV (A & B Backwards)', async (macroId) => {
            await this.updateMotor('A', 'rev', 50);
            await this.updateMotor('B', 'rev', 50);
            await sleep(800);
          });
        });
      }

      if (macroOscillate) {
        macroOscillate.addEventListener('click', () => {
          runGuardedMacro('CYCLE A/B/C/D (Round-Robin)', async (macroId) => {
            for (const m of ['A', 'B', 'C', 'D']) {
              if (!isMacroValid(macroId)) break;
              await this.updateMotor(m, 'fwd', 50);
              await sleep(350);
              await this.updateMotor(m, 'stop', 0);
              await sleep(100);
            }
          });
        });
      }

      if (macroRampSpeed) {
        macroRampSpeed.addEventListener('click', () => {
          runGuardedMacro('RAMP 0→255 (Speed Sweep)', async (macroId) => {
            const steps = [20, 40, 60, 80, 60, 40, 20];
            const targetMotors = ['A', 'B'];
            for (const spd of steps) {
              if (!isMacroValid(macroId)) break;
              for (const m of targetMotors) {
                await this.updateMotor(m, 'fwd', spd);
              }
              await sleep(200);
            }
          });
        });
      }
    }
  }

  return KnexDirectControlUi;
});

