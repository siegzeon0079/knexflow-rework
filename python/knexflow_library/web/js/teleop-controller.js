/**
 * K'NEX Education Robotics - HTML5 Gamepad & Keyboard Live Teleop Controller
 * Enables real-time driving of Motors A and B using standard HTML5 Gamepad API,
 * keyboard controls (WASD / Arrows), and touchscreen / mouse D-pad buttons.
 */

class KnexTeleopController {
  constructor(options = {}) {
    this.driveCallback = options.onDrive || null;
    this.stopCallback = options.onStop || null;
    this.logCallback = options.onLog || null;

    this.enabled = false;
    this.speed = 50; // Base speed % (10 to 100)
    this.boost = false;
    this.gamepadIndex = null;
    this.pollTimer = null;
    this.lastMotorA = 0;
    this.lastMotorB = 0;
    this.lastSentTime = 0;
    this.minSendIntervalMs = 50; // 20 Hz maximum command rate

    // Keyboard state
    this.keys = {
      w: false,
      s: false,
      a: false,
      d: false,
      q: false,
      e: false,
      ArrowUp: false,
      ArrowDown: false,
      ArrowLeft: false,
      ArrowRight: false,
      Space: false
    };

    // Virtual D-pad / touch state
    this.virtualInput = { forward: false, reverse: false, left: false, right: false };

    this.bindEvents();
  }

  log(msg, type = 'info') {
    if (this.logCallback) this.logCallback(msg, type);
    console.log(`[Teleop] [${type}]`, msg);
  }

  bindEvents() {
    if (typeof window === 'undefined') return;

    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadIndex = e.gamepad.index;
      this.log(`Gamepad connected: ${e.gamepad.id} (Index: ${e.gamepad.index})`, 'info');
      this.updateGamepadStatus(true, e.gamepad.id);
    });

    window.addEventListener('gamepaddisconnected', (e) => {
      if (this.gamepadIndex === e.gamepad.index) {
        this.gamepadIndex = null;
        this.log(`Gamepad disconnected: ${e.gamepad.id}`, 'warning');
        this.updateGamepadStatus(false);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      // Don't intercept typing in inputs or textareas
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const key = e.key;
      if (key in this.keys || key.toLowerCase() in this.keys) {
        this.keys[key.toLowerCase()] = true;
        this.keys[key] = true;
        e.preventDefault();
        this.processInputs();
      } else if (key >= '1' && key <= '9') {
        this.setSpeed(Number(key) * 10);
      } else if (key === '0') {
        this.setSpeed(100);
      } else if (key === ' ' || key === 'Spacebar') {
        e.preventDefault();
        this.emergencyHalt();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (!this.enabled) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const key = e.key;
      if (key in this.keys || key.toLowerCase() in this.keys) {
        this.keys[key.toLowerCase()] = false;
        this.keys[key] = false;
        e.preventDefault();
        this.processInputs();
      }
    });
  }

  start() {
    this.enabled = true;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => this.pollLoop(), 30);
    this.log("Teleop driving system activated. Use Gamepad or WASD to drive.", "info");
    this.updateUI();
  }

  stop() {
    this.enabled = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.sendDrive(0, 0, true);
    this.log("Teleop driving system deactivated.", "info");
    this.updateUI();
  }

  emergencyHalt() {
    this.sendDrive(0, 0, true);
    if (this.stopCallback) this.stopCallback();
  }

  setSpeed(val) {
    this.speed = Math.max(10, Math.min(100, Math.round(val)));
    const badge = document.getElementById('teleopSpeedBadge');
    if (badge) badge.textContent = `${this.speed}%`;
    const slider = document.getElementById('teleopSpeedSlider');
    if (slider) slider.value = String(this.speed);
  }

  pollLoop() {
    if (!this.enabled) return;
    this.pollGamepad();
    this.processInputs();
  }

  pollGamepad() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const gamepads = navigator.getGamepads();
    let pad = null;
    if (this.gamepadIndex !== null && gamepads[this.gamepadIndex]) {
      pad = gamepads[this.gamepadIndex];
    } else {
      for (let i = 0; i < gamepads.length; i++) {
        if (gamepads[i]) {
          pad = gamepads[i];
          this.gamepadIndex = i;
          break;
        }
      }
    }

    if (!pad) return;

    // Apply 0.1 deadband
    const deadband = (v) => Math.abs(v) < 0.12 ? 0 : v;

    const stickY = deadband(pad.axes[1] || 0); // -1 (up) to +1 (down)
    const stickX = deadband(pad.axes[0] || (pad.axes[2] || 0)); // -1 (left) to +1 (right)

    // D-Pad buttons
    const btnUp = pad.buttons[12] && pad.buttons[12].pressed;
    const btnDown = pad.buttons[13] && pad.buttons[13].pressed;
    const btnLeft = pad.buttons[14] && pad.buttons[14].pressed;
    const btnRight = pad.buttons[15] && pad.buttons[15].pressed;

    // Throttle: -1 to +1 (inverted stick Y)
    let throttle = -stickY;
    if (btnUp) throttle = 1.0;
    else if (btnDown) throttle = -1.0;

    // Steering: -1 (left) to +1 (right)
    let steer = stickX;
    if (btnLeft) steer = -1.0;
    else if (btnRight) steer = 1.0;

    // Turbo boost (Button 0: A/Cross or Button 7: Right Trigger)
    const btnBoost = (pad.buttons[0] && pad.buttons[0].pressed) || (pad.buttons[7] && pad.buttons[7].pressed);
    // Brake (Button 1: B/Circle or Button 6: Left Trigger)
    const btnBrake = (pad.buttons[1] && pad.buttons[1].pressed) || (pad.buttons[6] && pad.buttons[6].pressed);

    if (btnBrake) {
      throttle = 0;
      steer = 0;
    }

    this.boost = !!btnBoost;

    // Update visual crosshair in DOM if present
    const stickIndicator = document.getElementById('teleopStickVisual');
    if (stickIndicator) {
      const pxX = Math.round(steer * 35);
      const pxY = Math.round(-throttle * 35);
      stickIndicator.style.transform = `translate(${pxX}px, ${pxY}px)`;
    }

    this.gamepadInput = { throttle, steer, brake: btnBrake };
  }

  processInputs() {
    let throttle = 0;
    let steer = 0;

    // 1. Keyboard checks
    const k = this.keys;
    if (k.w || k.ArrowUp) throttle += 1;
    if (k.s || k.ArrowDown) throttle -= 1;
    if (k.a || k.ArrowLeft) steer -= 1;
    if (k.d || k.ArrowRight) steer += 1;
    if (k.q) { throttle += 0.7; steer -= 0.6; }
    if (k.e) { throttle += 0.7; steer += 0.6; }

    // 2. Touch / Virtual D-pad
    const v = this.virtualInput;
    if (v.forward) throttle += 1;
    if (v.reverse) throttle -= 1;
    if (v.left) steer -= 1;
    if (v.right) steer += 1;

    // 3. Merge with Gamepad if active
    if (this.gamepadInput && (Math.abs(this.gamepadInput.throttle) > 0.05 || Math.abs(this.gamepadInput.steer) > 0.05 || this.gamepadInput.brake)) {
      throttle = this.gamepadInput.throttle;
      steer = this.gamepadInput.steer;
    }

    // Clamp throttle and steer to [-1, 1]
    throttle = Math.max(-1, Math.min(1, throttle));
    steer = Math.max(-1, Math.min(1, steer));

    // Calculate differential drive for Motors A and B
    const maxPower = this.boost ? 100 : this.speed;
    let motorA = 0;
    let motorB = 0;

    if (Math.abs(throttle) < 0.05 && Math.abs(steer) < 0.05) {
      motorA = 0;
      motorB = 0;
    } else if (Math.abs(throttle) < 0.05) {
      // Pure in-place pivot spin
      motorA = Math.round(-steer * maxPower);
      motorB = Math.round(steer * maxPower);
    } else {
      // Linear drive with steering mix
      const leftMix = throttle + (steer * 0.75);
      const rightMix = throttle - (steer * 0.75);
      const norm = Math.max(1, Math.max(Math.abs(leftMix), Math.abs(rightMix)));
      motorA = Math.round((leftMix / norm) * maxPower);
      motorB = Math.round((rightMix / norm) * maxPower);
    }

    this.sendDrive(motorA, motorB);
  }

  sendDrive(motorA, motorB, force = false) {
    const now = Date.now();
    const changed = (motorA !== this.lastMotorA) || (motorB !== this.lastMotorB);

    if (!force && !changed) return;
    if (!force && (now - this.lastSentTime < this.minSendIntervalMs)) return;

    this.lastMotorA = motorA;
    this.lastMotorB = motorB;
    this.lastSentTime = now;

    // Update Teleop Gauge UI
    const gaugeA = document.getElementById('teleopMotorAGauge');
    const gaugeB = document.getElementById('teleopMotorBGauge');
    const labelA = document.getElementById('teleopMotorAVal');
    const labelB = document.getElementById('teleopMotorBVal');

    if (gaugeA) gaugeA.style.width = `${Math.abs(motorA)}%`;
    if (gaugeB) gaugeB.style.width = `${Math.abs(motorB)}%`;
    if (labelA) labelA.textContent = `${motorA > 0 ? '+' : ''}${motorA}%`;
    if (labelB) labelB.textContent = `${motorB > 0 ? '+' : ''}${motorB}%`;

    if (this.driveCallback) {
      this.driveCallback(motorA, motorB);
    }
  }

  updateGamepadStatus(connected, name = '') {
    const el = document.getElementById('teleopGamepadBadge');
    if (!el) return;
    if (connected) {
      el.textContent = name ? `CONNECTED: ${name.slice(0, 24)}` : 'GAMEPAD CONNECTED';
      el.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-700 font-bold';
    } else {
      el.textContent = 'NO GAMEPAD (USE WASD)';
      el.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 font-semibold';
    }
  }

  updateUI() {
    const overlay = document.getElementById('teleopOverlayPanel');
    const toggleBtn = document.getElementById('teleopToggleBtn');
    if (overlay) {
      overlay.classList.toggle('hidden', !this.enabled);
    }
    if (toggleBtn) {
      if (this.enabled) {
        toggleBtn.classList.add('bg-emerald-600', 'text-white', 'border-emerald-400');
        toggleBtn.classList.remove('bg-slate-800', 'text-slate-300');
      } else {
        toggleBtn.classList.remove('bg-emerald-600', 'text-white', 'border-emerald-400');
        toggleBtn.classList.add('bg-slate-800', 'text-slate-300');
      }
    }
  }
}

// Global and CommonJS Export
if (typeof window !== 'undefined') {
  window.KnexTeleopController = KnexTeleopController;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = KnexTeleopController;
}

