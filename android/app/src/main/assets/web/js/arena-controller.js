/**
 * K'NEX Flow - 2D Virtual Robot Arena & Physics Digital Twin UI Controller (Phase 8 Stage 8.1)
 * Manages dock tab switching (Brick vs. Arena), HUD sensor readouts, preset/challenge selectors,
 * pointer/touch drag-and-drop manipulation, and the 60 Hz visibility-throttled physics loop.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexArenaController = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  function getDocElement(id) {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      return document.getElementById(id);
    }
    return null;
  }

  class KnexArenaController {
    constructor(options = {}) {
      this.virtualArena = options.virtualArena || null;
      const els = options.elements || {};

      this.elements = {
        arenaSplitPane: els.arenaSplitPane !== undefined ? els.arenaSplitPane : getDocElement('arenaSplitPane'),
        programmingPanel: els.programmingPanel !== undefined ? els.programmingPanel : getDocElement('programmingPanel'),
        arenaPresetSelect: els.arenaPresetSelect !== undefined ? els.arenaPresetSelect : getDocElement('arenaPresetSelect'),
        arenaChallengeSelect: els.arenaChallengeSelect !== undefined ? els.arenaChallengeSelect : getDocElement('arenaChallengeSelect'),
        arenaChallengeStatus: els.arenaChallengeStatus !== undefined ? els.arenaChallengeStatus : getDocElement('arenaChallengeStatus'),
        arenaResetBtn: els.arenaResetBtn !== undefined ? els.arenaResetBtn : getDocElement('arenaResetBtn'),
        arenaClearTrailBtn: els.arenaClearTrailBtn !== undefined ? els.arenaClearTrailBtn : getDocElement('arenaClearTrailBtn'),
        virtualArenaCanvas: els.virtualArenaCanvas !== undefined ? els.virtualArenaCanvas : getDocElement('virtualArenaCanvas'),
        arenaUltrasonicText: els.arenaUltrasonicText !== undefined ? els.arenaUltrasonicText : getDocElement('arenaUltrasonicText'),
        arenaOpticalText: els.arenaOpticalText !== undefined ? els.arenaOpticalText : getDocElement('arenaOpticalText'),
        arenaBumperText: els.arenaBumperText !== undefined ? els.arenaBumperText : getDocElement('arenaBumperText'),
        arenaColorText: els.arenaColorText !== undefined ? els.arenaColorText : getDocElement('arenaColorText')
      };

      this.callbacks = Object.assign({
        isSimulated: () => false
      }, options.callbacks || {});

      const canvas = this.elements.virtualArenaCanvas;
      this.arenaCtx = options.arenaCtx || (canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null);
      this.lastPhysicsTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.arenaLoopDepth = 0;
      this.isLoopRunning = false;
      this.loopState = 'IDLE_SLEEP';
      this._rafId = null;

      this._boundPhysicsLoop = () => this.arenaPhysicsLoop();
      if (this.virtualArena && typeof this.virtualArena.setWakeHandler === 'function') {
        this.virtualArena.setWakeHandler(() => this.wakePhysicsLoop());
      }
      this.bindEvents();

      if (options.autoStartLoop !== false) {
        this.startPhysicsLoop();
      }
    }

    /**
     * The arena lives in its own always-on pane (#arenaSplitPane), independent of the hardware dock.
     * It counts as open unless the pane, its view perspective, or the Programming tab hides it.
     */
    _isArenaPaneOpen() {
      const hiddenClasses = ['hidden', 'workspace-view-hidden'];
      const isHidden = (el) => Boolean(el && el.classList && hiddenClasses.some((c) => el.classList.contains(c)));
      return !isHidden(this.elements.arenaSplitPane) && !isHidden(this.elements.programmingPanel);
    }

    _hasActiveMotion() {
      if (!this.virtualArena) return false;
      if (typeof this.virtualArena.hasActiveMotion === 'function') {
        return this.virtualArena.hasActiveMotion();
      }
      const robot = this.virtualArena.robot;
      if (!robot) return false;
      if (robot.motors) {
        for (const port of ['A', 'B', 'C', 'D']) {
          const m = robot.motors[port];
          if (m && m.dir !== 0 && (m.speed === undefined || m.speed > 0)) {
            return true;
          }
        }
      }
      return Boolean(
        (robot.leftMotor && robot.leftMotor.dir !== 0 && (robot.leftMotor.speed === undefined || robot.leftMotor.speed > 0)) ||
        (robot.rightMotor && robot.rightMotor.dir !== 0 && (robot.rightMotor.speed === undefined || robot.rightMotor.speed > 0))
      );
    }

    _hasActiveChallenge() {
      if (!this.virtualArena) return false;
      const ch = typeof this.virtualArena.getChallengeStatus === 'function'
        ? this.virtualArena.getChallengeStatus()
        : this.virtualArena.challenge;
      return Boolean(ch && ch.state === 'ACTIVE');
    }

    _shouldContinueLoop() {
      const isDocHidden = typeof document !== 'undefined' && Boolean(document.hidden);
      if (isDocHidden) {
        this.loopState = 'SUSPENDED';
        return false;
      }
      const isInteracting = Boolean(
        this.virtualArena && (this.virtualArena.isDraggingRobot || this.virtualArena.selectedObstacle)
      );
      if (this._hasActiveMotion() || isInteracting || this._hasActiveChallenge()) {
        this.loopState = 'RUNNING';
        return true;
      }
      this.loopState = 'IDLE_SLEEP';
      return false;
    }

    /** Call when the arena pane is shown/hidden (Programming tab, perspective switch). */
    onArenaVisibilityChange(isOpen) {
      if (isOpen && this.virtualArena) {
        if (typeof this.virtualArena.requestRender === 'function') {
          this.virtualArena.requestRender();
        }
        this.renderArena();
      }
      if (isOpen && this._shouldContinueLoop()) {
        this.wakePhysicsLoop();
      }
    }

    /**
     * Aligns virtualArenaCanvas backing store with CSS bounding rect × DPR.
     * Leaves dimensions untouched when window/DPR is unavailable (e.g. headless Node tests).
     */
    syncCanvasDpi(explicitDpr) {
      const { virtualArenaCanvas } = this.elements;
      if (!virtualArenaCanvas || typeof virtualArenaCanvas.getBoundingClientRect !== 'function') {
        return false;
      }
      const dpr = explicitDpr !== undefined
        ? explicitDpr
        : (typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 0);
      if (!(dpr > 0)) return false;

      const rect = virtualArenaCanvas.getBoundingClientRect();
      if (!(rect && rect.width > 0 && rect.height > 0)) return false;

      const clampedDpr = Math.min(3, Math.max(1, dpr));
      const targetW = Math.round(rect.width * clampedDpr);
      const targetH = Math.round(rect.height * clampedDpr);
      if (virtualArenaCanvas.width !== targetW || virtualArenaCanvas.height !== targetH) {
        virtualArenaCanvas.width = targetW;
        virtualArenaCanvas.height = targetH;
      }
      return true;
    }

    /** Call after the arena pane is resized; updates HiDPI backing store and repaints. */
    onArenaResize() {
      if (!this._isArenaPaneOpen() || !this.virtualArena) return;
      this.syncCanvasDpi();
      if (typeof this.virtualArena.requestRender === 'function') {
        this.virtualArena.requestRender();
      }
      this.renderArena();
    }

    renderArena() {
      const {
        virtualArenaCanvas,
        arenaUltrasonicText,
        arenaOpticalText,
        arenaBumperText,
        arenaColorText,
        arenaChallengeStatus
      } = this.elements;

      if (!this.virtualArena || !virtualArenaCanvas || !this.arenaCtx) return;
      this.virtualArena.render(virtualArenaCanvas, this.arenaCtx);

      const sensors = this.virtualArena.sensors || {};
      if (arenaUltrasonicText) {
        arenaUltrasonicText.textContent = `${((sensors.ultrasonicMm || 0) / 10).toFixed(1)} cm`;
      }
      if (arenaOpticalText) {
        arenaOpticalText.textContent = `L: ${sensors.light1 ?? 0} | R: ${sensors.light2 ?? 0}`;
      }
      if (arenaBumperText) {
        const bLeft = Boolean(sensors.bumperLeft);
        const bRight = Boolean(sensors.bumperRight);
        if (bLeft && bRight) arenaBumperText.textContent = 'COLLISION (P1+P2)';
        else if (bLeft) arenaBumperText.textContent = 'HIT LEFT (P1)';
        else if (bRight) arenaBumperText.textContent = 'HIT RIGHT (P2)';
        else arenaBumperText.textContent = 'RELEASED';
        arenaBumperText.className = (bLeft || bRight) ? 'text-rose-400 font-bold text-xs' : 'text-slate-300 font-bold text-xs';
      }
      if (arenaColorText && sensors.color) {
        arenaColorText.textContent = String(sensors.color).toUpperCase();
      }
      if (arenaChallengeStatus && typeof this.virtualArena.getChallengeStatus === 'function') {
        const ch = this.virtualArena.getChallengeStatus();
        if (ch.state === 'IDLE') {
          arenaChallengeStatus.textContent = 'Select a classroom mission to activate auto-grading.';
          arenaChallengeStatus.className = 'text-[10px] text-slate-400 font-mono truncate';
        } else {
          arenaChallengeStatus.textContent = ch.summaryText || `${ch.title}: ${ch.state}`;
          arenaChallengeStatus.className = ch.state === 'PASSED'
            ? 'text-[10px] text-emerald-400 font-mono font-bold truncate'
            : ch.state === 'FAILED'
              ? 'text-[10px] text-rose-400 font-mono font-bold truncate'
              : 'text-[10px] text-amber-300 font-mono truncate';
        }
      }
    }

    bindEvents() {
      const {
        arenaPresetSelect,
        arenaChallengeSelect,
        arenaResetBtn,
        arenaClearTrailBtn,
        virtualArenaCanvas
      } = this.elements;

      if (arenaPresetSelect && this.virtualArena && typeof arenaPresetSelect.addEventListener === 'function') {
        arenaPresetSelect.addEventListener('change', () => {
          if (arenaChallengeSelect && arenaChallengeSelect.value) {
            arenaChallengeSelect.value = '';
            if (typeof this.virtualArena.stopChallenge === 'function') this.virtualArena.stopChallenge();
          }
          this.virtualArena.loadPreset(arenaPresetSelect.value);
          this.renderArena();
        });
      }

      if (arenaChallengeSelect && this.virtualArena && typeof arenaChallengeSelect.addEventListener === 'function') {
        arenaChallengeSelect.addEventListener('change', () => {
          const cid = arenaChallengeSelect.value;
          if (cid && typeof this.virtualArena.startChallenge === 'function') {
            this.virtualArena.startChallenge(cid);
            if (arenaPresetSelect) arenaPresetSelect.value = this.virtualArena.preset;
          } else if (typeof this.virtualArena.stopChallenge === 'function') {
            this.virtualArena.stopChallenge();
          }
          this.renderArena();
          if (this._shouldContinueLoop()) this.wakePhysicsLoop();
        });
      }

      if (arenaResetBtn && this.virtualArena && typeof arenaResetBtn.addEventListener === 'function') {
        arenaResetBtn.addEventListener('click', () => {
          if (arenaChallengeSelect && arenaChallengeSelect.value && typeof this.virtualArena.startChallenge === 'function') {
            this.virtualArena.startChallenge(arenaChallengeSelect.value);
          } else {
            this.virtualArena.resetRobot();
          }
          this.renderArena();
          if (this._shouldContinueLoop()) this.wakePhysicsLoop();
        });
      }

      if (arenaClearTrailBtn && this.virtualArena && typeof arenaClearTrailBtn.addEventListener === 'function') {
        arenaClearTrailBtn.addEventListener('click', () => {
          if (this.virtualArena.robot) {
            this.virtualArena.robot.trail = [];
          }
          this.renderArena();
        });
      }

      if (virtualArenaCanvas && this.virtualArena && typeof virtualArenaCanvas.addEventListener === 'function') {
        const getCanvasPos = (evt) => {
          const rect = typeof virtualArenaCanvas.getBoundingClientRect === 'function'
            ? virtualArenaCanvas.getBoundingClientRect()
            : { left: 0, top: 0, width: virtualArenaCanvas.width || 1, height: virtualArenaCanvas.height || 1 };
          const clientX = evt.touches && evt.touches[0] ? evt.touches[0].clientX : evt.clientX;
          const clientY = evt.touches && evt.touches[0] ? evt.touches[0].clientY : evt.clientY;
          return {
            x: (clientX - rect.left) * ((virtualArenaCanvas.width || 1) / (rect.width || 1)),
            y: (clientY - rect.top) * ((virtualArenaCanvas.height || 1) / (rect.height || 1))
          };
        };

        const onPointerDown = (evt) => {
          const pos = getCanvasPos(evt);
          this.virtualArena.handlePointerDown(pos.x, pos.y, virtualArenaCanvas.width, virtualArenaCanvas.height);
          this.renderArena();
          if (this._shouldContinueLoop()) {
            this.wakePhysicsLoop();
          }
        };

        const onPointerMove = (evt) => {
          if (this.virtualArena.isDraggingRobot || this.virtualArena.selectedObstacle) {
            const pos = getCanvasPos(evt);
            this.virtualArena.handlePointerMove(pos.x, pos.y, virtualArenaCanvas.width, virtualArenaCanvas.height);
            this.renderArena();
          }
        };

        const onPointerUp = () => {
          this.virtualArena.handlePointerUp();
          this.renderArena();
          this._shouldContinueLoop();
        };

        virtualArenaCanvas.addEventListener('mousedown', onPointerDown);
        virtualArenaCanvas.addEventListener('touchstart', onPointerDown, { passive: true });

        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('mousemove', onPointerMove);
          window.addEventListener('mouseup', onPointerUp);
          window.addEventListener('touchmove', onPointerMove, { passive: true });
          window.addEventListener('touchend', onPointerUp);
        }
      }

      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', () => {
          this.lastPhysicsTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
          if (document.hidden) {
            this.stopPhysicsLoop('SUSPENDED');
          } else if (this.virtualArena) {
            if (typeof this.virtualArena.requestRender === 'function') {
              this.virtualArena.requestRender();
            }
            if (this._isArenaPaneOpen()) {
              this.renderArena();
            }
            if (this._shouldContinueLoop()) {
              this.wakePhysicsLoop();
            }
          }
        });
      }
    }

    stopPhysicsLoop(nextState = 'IDLE_SLEEP') {
      if (this._rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._rafId);
      }
      this._rafId = null;
      this.isLoopRunning = false;
      this.loopState = nextState;
    }

    wakePhysicsLoop() {
      const isDocHidden = typeof document !== 'undefined' && Boolean(document.hidden);
      if (isDocHidden) {
        this.stopPhysicsLoop('SUSPENDED');
        return false;
      }
      if (!this._shouldContinueLoop()) {
        if (this._isArenaPaneOpen() && this.virtualArena && this.virtualArena.needsRender) {
          this.renderArena();
        }
        return false;
      }
      if (this.isLoopRunning) return true;
      this.lastPhysicsTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (typeof requestAnimationFrame === 'function') {
        this.isLoopRunning = true;
        this.loopState = 'RUNNING';
        this._rafId = requestAnimationFrame(this._boundPhysicsLoop);
        return true;
      }
      return false;
    }

    startPhysicsLoop() {
      if (this._shouldContinueLoop()) {
        this.wakePhysicsLoop();
      } else if (this._isArenaPaneOpen()) {
        this.renderArena();
      }
    }

    arenaPhysicsLoop() {
      if (this.arenaLoopDepth > 0) return;
      this.arenaLoopDepth++;
      this.isLoopRunning = false;
      this._rafId = null;
      try {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const rawDt = (now - this.lastPhysicsTime) / 1000.0;
        const dt = Math.min(0.1, Math.max(0.001, rawDt));
        this.lastPhysicsTime = now;

        const isDocHidden = typeof document !== 'undefined' && Boolean(document.hidden);
        const isArenaOpen = this._isArenaPaneOpen();

        if (this.virtualArena && !isDocHidden) {
          const hasMotorMotion = this._hasActiveMotion();
          const isInteracting = Boolean(
            this.virtualArena.isDraggingRobot || this.virtualArena.selectedObstacle
          );
          const hasActiveChallenge = this._hasActiveChallenge();
          const isSimulated = Boolean(this.callbacks.isSimulated && this.callbacks.isSimulated());

          if (isSimulated || hasMotorMotion || isInteracting || hasActiveChallenge) {
            this.virtualArena.update(dt);
            if (isArenaOpen && this.virtualArena.needsRender !== false) {
              this.renderArena();
            }
          } else if (isArenaOpen && this.virtualArena.needsRender) {
            this.renderArena();
          }
        }

        if (this._shouldContinueLoop() && typeof requestAnimationFrame === 'function') {
          this.isLoopRunning = true;
          this._rafId = requestAnimationFrame(this._boundPhysicsLoop);
        }
      } finally {
        this.arenaLoopDepth--;
      }
    }
  }

  return KnexArenaController;
});
