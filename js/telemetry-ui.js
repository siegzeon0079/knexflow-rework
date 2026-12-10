/**
 * K'NEX Flow - Telemetry & Oscilloscope UI Module
 * High-rate 50 Hz sensor card rendering, microphone VU meter, keypad matrix,
 * battery power band badges, and live oscilloscope canvas plotting.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexTelemetryUi = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  const DEFAULT_SENSOR_NAMES = {
    0: 'None / Empty',
    1: 'Ultrasonic Distance',
    2: 'Colour / Light Sensor',
    3: 'Push Button',
    4: 'Light Sensor',
    5: 'Sound / Mic Sensor',
    6: 'Angle / Rotation Sensor',
    7: 'Potentiometer / Analog'
  };

  class KnexTelemetryUi {
    constructor(options = {}) {
      this.canvas = options.canvas || (typeof document !== 'undefined' ? document.getElementById('telemetryCanvas') : null);
      this.ctx = this.canvas && this.canvas.getContext ? this.canvas.getContext('2d') : null;
      this.virtualLcdCanvas = options.virtualLcdCanvas || (typeof document !== 'undefined' ? document.getElementById('virtualLcdCanvas') : null);
      this.virtualLcdCtx = this.virtualLcdCanvas && this.virtualLcdCanvas.getContext ? this.virtualLcdCanvas.getContext('2d') : null;
      this.dockMiniCanvas = options.dockMiniCanvas || (typeof document !== 'undefined' ? document.getElementById('dockMiniScopeCanvas') : null);
      this.dockMiniCtx = this.dockMiniCanvas && this.dockMiniCanvas.getContext ? this.dockMiniCanvas.getContext('2d') : null;
      this.lcdLines = { 1: '', 2: '', 3: '', 4: '' };

      this.elements = Object.assign({
        batteryVoltageVal: null,
        powerBandBadge: null,
        fpsCounter: null,
        scopeCurrentValEl: null,
        sensorsContainer: null
      }, options.elements || {});

      this.sensorNames = Object.assign({}, DEFAULT_SENSOR_NAMES, options.sensorNames || {});
      this.callbacks = Object.assign({
        onCalibrateSensor: null,
        onToggleColorLed: null,
        getAutoDetect: () => true,
        getSensorConfigs: () => ({}),
        setSensorConfig: () => {}
      }, options.callbacks || {});

      this.scopeBuffer = new Array(100).fill(35);
      this.frameCount = 0;
      this.lastFpsTime = Date.now();
      this.latestTelemetry = null;
      this.telemetryRenderScheduled = false;
      this.isLiveHardwareConnected = false;

      // Element & Selector Cache to avoid DOM thrashing at 50 Hz
      this._elemCache = new Map();
      this._selectorCache = new Map();

      // Canvas dirty-checking & layout cache to eliminate redundant GPU 3D rasterization
      this._lastLcdRenderKey = null;
      this._lcdDirty = true;
      this._lcdSizeDirty = true;
      this._hasRenderedScopeOnce = false;
      this._scopeDirty = true;
      this._scopeSizeDirty = true;
      this._lastFlatScopeVal = null;
      this._hasRenderedDockScopeOnce = false;
      this._dockScopeDirty = true;
      this._dockScopeSizeDirty = true;
      this._lastFlatDockScopeVal = null;

      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('resize', () => {
          this._lcdSizeDirty = true;
          this._lcdDirty = true;
          this._scopeSizeDirty = true;
          this._scopeDirty = true;
          this._dockScopeSizeDirty = true;
          this._dockScopeDirty = true;
        }, { passive: true });
      }

      this.initOscilloscope();
    }

    clearDomCache() {
      if (this._elemCache) this._elemCache.clear();
      if (this._selectorCache) this._selectorCache.clear();
      this._lcdSizeDirty = true;
      this._scopeSizeDirty = true;
      this._dockScopeSizeDirty = true;
    }

    invalidateCanvases() {
      this._lcdDirty = true;
      this._lcdSizeDirty = true;
      this._scopeDirty = true;
      this._scopeSizeDirty = true;
      this._dockScopeDirty = true;
      this._dockScopeSizeDirty = true;
      if (this.virtualLcdCanvas && this.virtualLcdCtx) {
        this.renderVirtualLcd(this.latestTelemetry);
      }
      const lastVal = this.scopeBuffer.length > 0 ? this.scopeBuffer[this.scopeBuffer.length - 1] : 0;
      if (this.canvas && this.ctx) {
        this._drawMainOscilloscope();
        this._hasRenderedScopeOnce = true;
        this._scopeDirty = false;
        this._lastFlatScopeVal = this._isScopeBufferFlat(lastVal) ? lastVal : null;
      }
      if (this.dockMiniCanvas && this.dockMiniCtx) {
        this.renderDockMiniOscilloscope(lastVal);
      }
    }

    _isDocHidden() {
      return typeof document !== 'undefined' && Boolean(document.hidden);
    }

    _isPanelHidden(id) {
      const el = this._getElement(id);
      return Boolean(el && el.classList && typeof el.classList.contains === 'function' && el.classList.contains('hidden'));
    }

    _isScopeBufferFlat(val) {
      for (let i = 0; i < this.scopeBuffer.length; i++) {
        if (this.scopeBuffer[i] !== val) return false;
      }
      return true;
    }

    _setHtmlIfChanged(el, key, html) {
      if (!el) return;
      if (el._knexHtmlKey !== key) {
        el._knexHtmlKey = key;
        el.innerHTML = html;
      }
    }

    _getElement(id) {
      if (!this._elemCache) this._elemCache = new Map();
      let el = this._elemCache.get(id);
      if (!el || (el.isConnected !== undefined && !el.isConnected)) {
        if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
          el = document.getElementById(id);
          if (el) this._elemCache.set(id, el);
        }
      }
      return el;
    }

    _query(selector) {
      if (!this._selectorCache) this._selectorCache = new Map();
      let el = this._selectorCache.get(selector);
      if (!el || (el.isConnected !== undefined && !el.isConnected)) {
        if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
          el = document.querySelector(selector);
          if (el) this._selectorCache.set(selector, el);
        }
      }
      return el;
    }

    initOscilloscope() {
      if (this.canvas && this.ctx) {
        this.renderOscilloscope(0);
      }
      if (this.virtualLcdCanvas && this.virtualLcdCtx) {
        this.renderVirtualLcd();
      }
      if (this.dockMiniCanvas && this.dockMiniCtx) {
        this.renderDockMiniOscilloscope(0);
      }
    }

    setLcdLine(line, text) {
      if (line >= 1 && line <= 4) {
        this.lcdLines[line] = String(text || '');
        this.renderVirtualLcd(this.latestTelemetry);
      }
    }

    clearLcd() {
      this.lcdLines = { 1: '', 2: '', 3: '', 4: '' };
      this.renderVirtualLcd(this.latestTelemetry);
    }

    renderVirtualLcd(data) {
      if (!this.virtualLcdCanvas || !this.virtualLcdCtx) return;

      if (
        this._lastLcdRenderKey !== null &&
        (this._isDocHidden() ||
          this._isPanelHidden('programmingPanel') ||
          this._isPanelHidden('liveHardwareDock') ||
          this._isPanelHidden('dockBrickView'))
      ) {
        this._lcdDirty = true;
        return;
      }

      // HiDPI / Retina native resolution buffer alignment (cached between window resizes)
      if (this._lcdSizeDirty && typeof window !== 'undefined' && this.virtualLcdCanvas.getBoundingClientRect) {
        const rect = this.virtualLcdCanvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        if (rect.width > 0 && rect.height > 0) {
          const targetW = Math.round(rect.width * dpr);
          const targetH = Math.round(rect.height * dpr);
          if (this.virtualLcdCanvas.width !== targetW || this.virtualLcdCanvas.height !== targetH) {
            this.virtualLcdCanvas.width = targetW;
            this.virtualLcdCanvas.height = targetH;
          }
          this._lcdSizeDirty = false;
        }
      }

      const w = this.virtualLcdCanvas.width;
      const h = this.virtualLcdCanvas.height;

      const line1 = ((this.lcdLines && this.lcdLines[1]) || "K'NEX FLOW 2.0").slice(0, 20);
      const line2 = ((this.lcdLines && this.lcdLines[2]) || (data && data.interpreterState ? `STATE: ${data.interpreterState}` : "STUDIO READY")).slice(0, 20);
      const line3 = ((this.lcdLines && this.lcdLines[3]) || (data && typeof data.batteryVoltage === 'number' ? `BATT: ${data.batteryVoltage.toFixed(1)}V [OK]` : "PWR: STANDBY")).slice(0, 20);
      const activeMotors = data && Array.isArray(data.motors) ? data.motors.filter(m => m.present).length : 0;
      const line4 = ((this.lcdLines && this.lcdLines[4]) || `MOTORS: ${activeMotors}/4 ACTIVE`).slice(0, 20);

      const renderKey = `${w}x${h}|${line1}|${line2}|${line3}|${line4}`;
      if (!this._lcdDirty && this._lastLcdRenderKey === renderKey) {
        return;
      }

      const ctx = this.virtualLcdCtx;

      // Authentic deep-matrix LCD dark green background
      ctx.fillStyle = '#041007';
      ctx.fillRect(0, 0, w, h);

      // Subtle bezel border outline
      if (typeof ctx.strokeRect === 'function') {
        ctx.strokeStyle = '#0f2e18';
        ctx.lineWidth = Math.max(1, Math.round(h * 0.008));
        ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
      }

      // Crisp phosphor green typography without GPU shadowBlur shader passes
      const fontSize = Math.max(10, Math.round(h * 0.125));
      ctx.font = `700 ${fontSize}px "JetBrains Mono", Consolas, "Liberation Mono", monospace`;
      ctx.fillStyle = '#22c55e';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;

      if (typeof ctx.fillText === 'function') {
        const padX = Math.round(w * 0.05);
        const lineStep = (h - (h * 0.12)) / 4;
        const startY = (h * 0.06) + lineStep * 0.5;

        ctx.fillText(line1, padX, startY);
        ctx.fillText(line2, padX, startY + lineStep);
        ctx.fillText(line3, padX, startY + lineStep * 2);
        ctx.fillText(line4, padX, startY + lineStep * 3);
      }

      this._lastLcdRenderKey = renderKey;
      this._lcdDirty = false;
    }

    syncScopeCanvasDpi(canvas, explicitDpr) {
      if (!canvas || typeof canvas.getBoundingClientRect !== 'function') {
        return false;
      }
      const dpr = explicitDpr !== undefined
        ? explicitDpr
        : (typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 0);
      if (!(dpr > 0)) return false;

      const rect = canvas.getBoundingClientRect();
      if (!(rect && rect.width > 0 && rect.height > 0)) return false;

      const clampedDpr = Math.min(3, Math.max(1, dpr));
      const targetW = Math.round(rect.width * clampedDpr);
      const targetH = Math.round(rect.height * clampedDpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      return true;
    }

    _isLightTheme() {
      return typeof document !== 'undefined' &&
        document.documentElement &&
        typeof document.documentElement.getAttribute === 'function' &&
        document.documentElement.getAttribute('data-theme') === 'light';
    }

    renderDockMiniOscilloscope(val) {
      if (!this.dockMiniCanvas || !this.dockMiniCtx) return;
      if (
        this._hasRenderedDockScopeOnce &&
        (this._isDocHidden() ||
          this._isPanelHidden('programmingPanel') ||
          this._isPanelHidden('liveHardwareDock') ||
          this._isPanelHidden('dockBrickView'))
      ) {
        this._dockScopeDirty = true;
        return;
      }
      const isFlat = this._isScopeBufferFlat(val);
      if (this._hasRenderedDockScopeOnce && !this._dockScopeDirty && isFlat && this._lastFlatDockScopeVal === val) {
        return;
      }

      if (this._dockScopeSizeDirty && this.syncScopeCanvasDpi(this.dockMiniCanvas)) {
        this._dockScopeSizeDirty = false;
      }

      const w = this.dockMiniCanvas.width;
      const h = this.dockMiniCanvas.height;
      const ctx = this.dockMiniCtx;
      const isLightTheme = this._isLightTheme();

      ctx.fillStyle = isLightTheme ? '#eef2f9' : '#020617';
      ctx.fillRect(0, 0, w, h);

      const maxVal = 200;
      const getCanvasY = (v) => {
        const clamped = Math.max(0, Math.min(maxVal, v));
        return h - (clamped / maxVal) * (h - 6) - 3;
      };

      ctx.beginPath();
      for (let i = 0; i < this.scopeBuffer.length; i++) {
        const x = (i / (this.scopeBuffer.length - 1)) * w;
        const y = getCanvasY(this.scopeBuffer[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = isLightTheme ? '#294a99' : '#22d3ee';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      this._hasRenderedDockScopeOnce = true;
      this._dockScopeDirty = false;
      this._lastFlatDockScopeVal = isFlat ? val : null;
    }

    _drawMainOscilloscope() {
      if (this._scopeSizeDirty && this.syncScopeCanvasDpi(this.canvas)) {
        this._scopeSizeDirty = false;
      }
      const w = this.canvas.width;
      const h = this.canvas.height;
      const ctx = this.ctx;
      const isLightTheme = this._isLightTheme();

      // Grid background
      ctx.fillStyle = isLightTheme ? '#eef2f9' : '#020617';
      ctx.fillRect(0, 0, w, h);

      // Subtle Grid Lines
      ctx.strokeStyle = isLightTheme ? '#c8d0e0' : '#1e293b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let y = 15; y < h; y += 20) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      for (let x = 0; x < w; x += 40) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      ctx.stroke();

      // Map 0..250 cm to canvas height
      const maxVal = 250;
      const minVal = 0;
      const getCanvasY = (v) => {
        const clamped = Math.max(minVal, Math.min(maxVal, v));
        return h - 8 - ((clamped - minVal) / (maxVal - minVal)) * (h - 16);
      };

      // Draw gradient area underneath waveform
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < this.scopeBuffer.length; i++) {
        const x = (i / (this.scopeBuffer.length - 1)) * w;
        const y = getCanvasY(this.scopeBuffer[i]);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, isLightTheme ? 'rgba(41, 74, 153, 0.25)' : 'rgba(6, 182, 212, 0.3)');
      grad.addColorStop(1, isLightTheme ? 'rgba(41, 74, 153, 0.0)' : 'rgba(6, 182, 212, 0.0)');
      ctx.fillStyle = grad;
      ctx.fill();

      // Draw waveform stroke
      ctx.beginPath();
      for (let i = 0; i < this.scopeBuffer.length; i++) {
        const x = (i / (this.scopeBuffer.length - 1)) * w;
        const y = getCanvasY(this.scopeBuffer[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = isLightTheme ? '#294a99' : '#22d3ee'; // royal blue (light) / cyan-400 (dark)
      ctx.lineWidth = 2;
      ctx.stroke();

      // Current Value Dot Indicator
      const lastX = w;
      const lastY = getCanvasY(this.scopeBuffer[this.scopeBuffer.length - 1]);
      ctx.fillStyle = isLightTheme ? '#294a99' : '#ffffff';
      ctx.beginPath();
      ctx.arc(lastX - 2, lastY, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    renderOscilloscope(val) {
      if (!this.canvas || !this.ctx) return;
      this.scopeBuffer.push(val);
      if (this.scopeBuffer.length > 100) this.scopeBuffer.shift();

      const isFlat = this._isScopeBufferFlat(val);
      if (this._hasRenderedScopeOnce && (this._isDocHidden() || this._isPanelHidden('directControlPanel'))) {
        this._scopeDirty = true;
      } else if (this._hasRenderedScopeOnce && !this._scopeDirty && isFlat && this._lastFlatScopeVal === val) {
        // Flatline unchanged — skip redundant GPU gradient + 200-vertex path redraw
      } else {
        this._drawMainOscilloscope();
        this._hasRenderedScopeOnce = true;
        this._scopeDirty = false;
        this._lastFlatScopeVal = isFlat ? val : null;
      }

      if (this.elements.scopeCurrentValEl) {
        const text = `${Number(val || 0).toFixed(1)} cm`;
        if (this.elements.scopeCurrentValEl.textContent !== text) {
          this.elements.scopeCurrentValEl.textContent = text;
        }
      }
      this.renderDockMiniOscilloscope(val);
    }

    scheduleTelemetryRender(data, countPacket = false) {
      if (data && data.connected === false) {
        this.isLiveHardwareConnected = false;
      } else if (countPacket) {
        this.isLiveHardwareConnected = true;
      }
      if (countPacket) this.frameCount++;
      this.latestTelemetry = data;
      if (this.telemetryRenderScheduled) return;

      this.telemetryRenderScheduled = true;
      const scheduleFn = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (cb) => setTimeout(cb, 16);
      scheduleFn(() => {
        this.telemetryRenderScheduled = false;
        if (this.latestTelemetry) {
          this.renderTelemetry(this.latestTelemetry);
        }
      });
    }

    renderTelemetry(data) {
      if (!data) return;
      const now = Date.now();
      if (this.elements.fpsCounter && now - this.lastFpsTime >= 1000) {
        this.elements.fpsCounter.textContent = `${this.frameCount} Hz`;
        this.frameCount = 0;
        this.lastFpsTime = now;
      }

      // 1. Update Battery & Power Supply status
      if (this.elements.batteryVoltageVal && typeof data.batteryVoltage === 'number') {
        this.elements.batteryVoltageVal.textContent = `${data.batteryVoltage.toFixed(2)} V`;
      }
      if (this.elements.powerBandBadge) {
        if (data.isHighPower) {
          this.elements.powerBandBadge.textContent = 'HIGH POWER (AC / 9V)';
          this.elements.powerBandBadge.className = 'text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-700 font-bold';
        } else {
          this.elements.powerBandBadge.textContent = 'LOW POWER (USB ONLY)';
          this.elements.powerBandBadge.className = 'text-[10px] px-1.5 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-700 font-bold';
        }
      }

      if (typeof document === 'undefined') return;

      // 2. Update Motor Presence Badges
      if (Array.isArray(data.motors)) {
        const motorKeys = ['A', 'B', 'C', 'D'];
        data.motors.forEach((m, idx) => {
          const key = motorKeys[idx];
          const card = this._query(`.motor-card[data-motor="${key}"]`);
          if (card) {
            const presenceBadge = card.querySelector('.motor-presence-badge');
            if (presenceBadge) {
              if (m.present) {
                this._setHtmlIfChanged(
                  presenceBadge,
                  'present',
                  '<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block"></span> CONNECTED'
                );
                presenceBadge.className = 'motor-presence-badge text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-700 font-bold flex items-center gap-1';
              } else {
                if (presenceBadge._knexHtmlKey !== 'absent') {
                  presenceBadge._knexHtmlKey = 'absent';
                  presenceBadge.textContent = 'NO MOTOR';
                }
                presenceBadge.className = 'motor-presence-badge text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-500 font-semibold';
              }
            }
          }
        });
      }

      // 3. Update Sensor Rows (Ports 1 to 6)
      if (Array.isArray(data.sensors)) {
        data.sensors.forEach((s) => {
          const row = this._query(`.sensor-row[data-port="${s.port}"]`);
          if (row) {
            // Sensor Type Badge
            const typeBadge = row.querySelector('.sensor-type-badge');
            if (typeBadge) {
              if (s.connected) {
                if (s.id === 1) { // Ultrasonic Distance
                  typeBadge.className = 'sensor-type-badge text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-950/80 text-cyan-300 border border-cyan-700 font-bold flex items-center gap-1';
                  this._setHtmlIfChanged(typeBadge, 's1', '<span class="w-1.5 h-1.5 rounded-full bg-cyan-400"></span> ULTRASONIC DISTANCE');
                } else if (s.id === 3) { // Push Button
                  typeBadge.className = 'sensor-type-badge text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-700 font-bold flex items-center gap-1';
                  this._setHtmlIfChanged(typeBadge, 's3', '<span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span> PUSH BUTTON');
                } else if (s.id === 2) { // Colour / Light
                  typeBadge.className = 'sensor-type-badge text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-700 font-bold flex items-center gap-1';
                  this._setHtmlIfChanged(typeBadge, 's2', '<span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span> LIGHT / COLOUR');
                } else {
                  const label = (s.name || this.sensorNames[s.id] || 'SENSOR').toUpperCase();
                  typeBadge.className = 'sensor-type-badge text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-950/80 text-blue-300 border border-blue-700 font-bold';
                  if (typeBadge._knexHtmlKey !== `other:${label}`) {
                    typeBadge._knexHtmlKey = `other:${label}`;
                    typeBadge.textContent = label;
                  }
                }
              } else {
                typeBadge.className = 'sensor-type-badge text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-900 border border-slate-800 text-slate-500 font-semibold';
                if (typeBadge._knexHtmlKey !== 'none') {
                  typeBadge._knexHtmlKey = 'none';
                  typeBadge.textContent = 'NO SENSOR';
                }
              }
            }

            // Port 5 Proximity Warning Badge
            const proxBadge = row.querySelector('.sensor-proximity-badge');
            if (proxBadge) {
              if (s.connected && s.id === 1) {
                if (proxBadge.classList) proxBadge.classList.remove('hidden');
                if (s.value < 15) {
                  proxBadge.className = 'sensor-proximity-badge text-[9px] font-mono px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-700 font-bold';
                  proxBadge.textContent = 'CLOSE (<15cm)';
                } else if (s.value < 30) {
                  proxBadge.className = 'sensor-proximity-badge text-[9px] font-mono px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700 font-bold';
                  proxBadge.textContent = 'WARN (<30cm)';
                } else {
                  proxBadge.className = 'sensor-proximity-badge text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-400 border border-emerald-700/80 font-bold';
                  proxBadge.textContent = 'SAFE';
                }
              } else {
                if (proxBadge.classList) proxBadge.classList.add('hidden');
              }
            }

            // Sensor Measurement Value Text
            const valText = row.querySelector('.sensor-value-text');
            if (valText) {
              if (s.connected) {
                if (s.id === 1) { // Ultrasonic Distance
                  const cm = Number(s.value || 0);
                  const mm = s.mm !== undefined ? s.mm : Math.round(cm * 10);
                  const colorClass = cm < 15 ? 'text-rose-400' : cm < 30 ? 'text-amber-400' : 'text-cyan-300';
                  valText.className = `sensor-value-text text-sm font-mono font-extrabold ${colorClass}`;
                  valText.innerHTML = `${cm.toFixed(1)} cm <span class="text-[11px] font-normal text-slate-400">(${mm} mm)</span>`;
                } else if (s.id === 3) { // Button
                  const pressed = s.pressed !== undefined ? Boolean(s.pressed) : (Array.isArray(s.raw) ? s.raw[0] < 100 : s.raw < 100);
                  valText.className = 'sensor-value-text text-[11px] font-mono font-semibold';
                  valText.innerHTML = pressed
                    ? '<span class="text-emerald-400 font-bold">PRESSED (ACTIVE)</span>'
                    : '<span class="text-slate-400">RELEASED (OFF)</span>';
                } else if (s.id === 2) { // Light / Colour
                  valText.className = 'sensor-value-text text-[11px] font-mono text-amber-400 font-semibold';
                  valText.textContent = `${s.value}% LUX`;
                } else {
                  valText.className = 'sensor-value-text text-[11px] font-mono text-slate-300';
                  valText.textContent = s.displayVal !== undefined ? String(s.displayVal) : String(s.value ?? '--');
                }
              } else {
                valText.className = 'sensor-value-text text-[11px] font-mono text-slate-400 font-semibold';
                valText.textContent = 'DISCONNECTED';
              }
            }

            // Raw ADC Readout
            const rawText = row.querySelector('.sensor-raw-text');
            if (rawText) {
              const rawVal = s.rawBase !== undefined ? s.rawBase : (Array.isArray(s.raw) ? s.raw[0] : (s.raw ?? 0));
              rawText.textContent = `RAW: ${rawVal}`;
            }

            // Indicator Bar Fill
            const barFill = row.querySelector('.sensor-bar-fill');
            if (barFill) {
              const pct = s.pct !== undefined ? s.pct : (s.id === 1 ? Math.min(100, Math.max(0, (Number(s.value || 0) / 200) * 100)) : 0);
              barFill.style.width = `${s.connected ? pct : 0}%`;
              if (s.id === 1) {
                barFill.className = s.value < 15
                  ? 'sensor-bar-fill h-full bg-rose-500 rounded-full transition-all duration-75'
                  : s.value < 30
                  ? 'sensor-bar-fill h-full bg-amber-400 rounded-full transition-all duration-75'
                  : 'sensor-bar-fill h-full bg-gradient-to-r from-cyan-500 to-emerald-400 rounded-full transition-all duration-75';
              }
            }

            // Glowing State LED
            const led = row.querySelector('.sensor-led');
            if (led) {
              if (s.connected) {
                if (s.id === 1) {
                  const ledColor = s.value < 15
                    ? 'bg-rose-500 border-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.7)]'
                    : 'bg-cyan-400 border-cyan-400 shadow-[0_0_8px_rgba(6,182,212,0.7)]';
                  led.className = `sensor-led w-4 h-4 rounded-full border transition-all ${ledColor}`;
                } else if (s.id === 3) {
                  const pressed = s.pressed !== undefined ? Boolean(s.pressed) : false;
                  led.className = pressed
                    ? 'sensor-led w-3.5 h-3.5 rounded-full border border-emerald-400 bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)] transition-all'
                    : 'sensor-led w-3.5 h-3.5 rounded-full border border-slate-700 bg-slate-800 transition-all';
                } else {
                  led.className = 'sensor-led w-3.5 h-3.5 rounded-full border border-cyan-500 bg-cyan-500/40 shadow-sm transition-all';
                }
              } else {
                led.className = 'sensor-led w-3.5 h-3.5 rounded-full border border-slate-700 bg-slate-800 transition-all shadow-sm';
              }
            }
          }

          // Update Port 7 Sound Row
          if (s.port === 7) {
            const p7Row = this._query('div[data-port="7"]');
            if (p7Row) {
              const valText = p7Row.querySelector('.sensor-value-text');
              const rawText = p7Row.querySelector('.sensor-raw-text');
              const barFill = p7Row.querySelector('.sensor-bar-fill');
              if (valText) valText.textContent = `${s.value}% SOUND`;
              if (rawText) rawText.textContent = `RAW: ${s.rawBase !== undefined ? s.rawBase : (Array.isArray(s.raw) ? s.raw[0] : (s.raw ?? 0))}`;
              if (barFill) barFill.style.width = `${s.pct ?? s.value ?? 0}%`;
            }
          }

          // Colour Sensor Controls & Dual-Chip Telemetry
          const colorTemplateRow = this._query('.sensor-row[data-port="6"]');
          const colorTemplateButton = colorTemplateRow && colorTemplateRow.querySelector('.toggle-color-sensor-led-btn');
          const colorTemplatePanel = colorTemplateRow && colorTemplateRow.querySelector('.sensor-color-panel');
          const colorTemplateBadge = colorTemplateRow && colorTemplateRow.querySelector('.sensor-color-badge');
          const colorRow = this._query(`.sensor-row[data-port="${s.port}"]`);
          if (colorRow) {
            const isColorSensor = s.connected && s.id === 2;
            const typeBadge = colorRow.querySelector('.sensor-type-badge');
            let colorBadge = colorRow.querySelector('.sensor-color-badge');
            if (isColorSensor && !colorBadge && typeBadge && colorTemplateBadge) {
              colorBadge = colorTemplateBadge.cloneNode(true);
              typeBadge.insertAdjacentElement('afterend', colorBadge);
            }
            if (colorBadge) {
              colorBadge.classList.toggle('hidden', !isColorSensor);
              if (isColorSensor && s.color) {
                colorBadge.className = `sensor-color-badge text-[9px] font-mono px-2 py-0.5 rounded font-extrabold border flex items-center gap-1.5 ${s.color.badgeClass}`;
                const colorDot = colorBadge.querySelector('.sensor-color-dot');
                const colorName = colorBadge.querySelector('.sensor-color-name');
                if (colorDot) colorDot.className = `sensor-color-dot w-2 h-2 rounded-full inline-block shadow-sm ${s.color.bgClass}`;
                if (colorName) colorName.textContent = s.color.name.toUpperCase();
              }
            }

            let colorPanel = colorRow.querySelector('.sensor-color-panel');
            let ledButton = colorRow.querySelector('.toggle-color-sensor-led-btn');
            if (isColorSensor && !colorPanel && colorTemplatePanel && colorTemplateButton) {
              const controls = document.createElement('div');
              controls.className = 'sensor-color-controls mt-2 space-y-2';
              ledButton = colorTemplateButton.cloneNode(true);
              ledButton.removeAttribute('id');
              colorPanel = colorTemplatePanel.cloneNode(true);
              controls.append(ledButton, colorPanel);
              const content = colorRow.firstElementChild && colorRow.firstElementChild.lastElementChild;
              (content || colorRow).append(controls);
            }
            if (colorPanel) colorPanel.classList.toggle('hidden', !isColorSensor);
            if (ledButton) {
              ledButton.disabled = !isColorSensor;
              ledButton.classList.toggle('hidden', !isColorSensor);
              const enabled = ledButton.dataset ? ledButton.dataset.enabled === 'true' : false;
              const dot = ledButton.querySelector('.led-state-dot');
              const text = ledButton.querySelector('.led-btn-text');
              if (text) text.textContent = `WHITE LED: ${enabled ? 'ON' : 'OFF'}`;
              if (dot) dot.className = `led-state-dot w-2 h-2 rounded-full ${enabled ? 'bg-emerald-400' : 'bg-slate-600'} inline-block`;
            }

            if (isColorSensor) {
              const valText = colorRow.querySelector('.sensor-value-text');
              if (valText && s.color) {
                valText.className = `sensor-value-text font-bold ${s.color.textClass}`;
                valText.textContent = `${s.color.name.toUpperCase()} (Hue: ${s.hue}°)`;
              }
              const rawText = colorRow.querySelector('.sensor-raw-text');
              if (rawText && s.rgb) rawText.textContent = `HUE: ${s.hue}° (R:${s.rgb.r} G:${s.rgb.g} B:${s.rgb.b})`;
              const lightMetrics = [
                ['.chip1-light-val', '.chip1-light-fill', s.light1],
                ['.chip2-light-val', '.chip2-light-fill', s.light2],
                ['.chip-diff-val', '.chip-diff-fill', s.lightDiff]
              ];
              for (const [valueSelector, fillSelector, value] of lightMetrics) {
                const valueElement = colorRow.querySelector(valueSelector);
                const fillElement = colorRow.querySelector(fillSelector);
                if (valueElement && value !== undefined) valueElement.textContent = `${value}%`;
                if (fillElement && value !== undefined) fillElement.style.width = `${value}%`;
              }
            }
          }
        });

        const ultrasonic = data.sensors.find(s => s.port >= 1 && s.port <= 6 && s.id === 1 && s.connected);
        this.renderOscilloscope(ultrasonic && typeof ultrasonic.value === 'number' ? ultrasonic.value : 0);
        if (this.elements.scopeCurrentValEl) {
          this.elements.scopeCurrentValEl.textContent = ultrasonic && typeof ultrasonic.value === 'number'
            ? `PORT ${ultrasonic.port}: ${ultrasonic.value.toFixed(1)} cm (${ultrasonic.mm !== undefined ? ultrasonic.mm : Math.round(ultrasonic.value * 10)} mm)`
            : '-- cm';
        }
      }

      // 4. Update Virtual Control Box & Live Dock (Studio 2.0)
      this.renderVirtualLcd(data);

      const dockBattery = this._getElement('dockBatteryText');
      if (dockBattery && typeof data.batteryVoltage === 'number') {
        dockBattery.textContent = `${data.batteryVoltage.toFixed(2)}V`;
      }

      const dockEssentialVal = this._getElement('dockEssentialBatteryVal');
      if (dockEssentialVal && typeof data.batteryVoltage === 'number') {
        dockEssentialVal.textContent = `${data.batteryVoltage.toFixed(1)}V`;
      }

      // Motor Power Warning: USB active, but motor voltage < 6.5V
      const motorPowerWarn = this._getElement('dockMotorPowerWarning');
      if (motorPowerWarn) {
        const isOffline = typeof data.batteryVoltage === 'number' && data.batteryVoltage < 6.5;
        motorPowerWarn.classList.toggle('hidden', !isOffline);
      }

      const powerBanner = this._getElement('powerWarningBanner');
      if (powerBanner && powerBanner.classList) {
        const lowRail = typeof data.batteryVoltage === 'number' && data.batteryVoltage < 6.5;
        const isLive = data.connected !== false && (this.isLiveHardwareConnected || data.connected === true);
        const dismissed = typeof powerBanner.getAttribute === 'function' && powerBanner.getAttribute('data-dismissed') === '1';
        powerBanner.classList.toggle('hidden', !(isLive && lowRail && !dismissed));
      }

      if (typeof data.keyboardState === 'number') {
        const kb = data.keyboardState;
        for (let k = 1; k <= 4; k++) {
          const keyEl = this._getElement(`membraneKey${k}`);
          if (keyEl) {
            const isPressed = (kb & (1 << (k - 1))) !== 0;
            keyEl.className = isPressed
              ? 'membrane-key p-1 rounded bg-emerald-600 text-white font-bold text-center font-mono text-[10px] shadow-sm ring-1 ring-emerald-400 select-none transition'
              : 'membrane-key p-1 rounded bg-slate-900 border border-slate-800 text-center font-mono text-[10px] text-slate-400 hover:border-slate-700 select-none transition';
          }
        }
      }

      if (Array.isArray(data.motors)) {
        const motorTheme = {
          A: { activeBg: 'bg-orange-950', activeText: 'text-orange-300', barBg: '#f97316' },
          B: { activeBg: 'bg-amber-950', activeText: 'text-amber-300', barBg: '#f59e0b' },
          C: { activeBg: 'bg-blue-950', activeText: 'text-blue-300', barBg: '#3b82f6' },
          D: { activeBg: 'bg-cyan-950', activeText: 'text-cyan-300', barBg: '#06b6d4' }
        };

        ['A', 'B', 'C', 'D'].forEach((key, idx) => {
          const m = data.motors[idx];
          const dockMotorRow = this._query(`.dock-motor-item[data-motor="${key}"]`);
          if (dockMotorRow && m) {
            const statusBadge = dockMotorRow.querySelector('.dock-motor-status');
            const bar = dockMotorRow.querySelector('.dock-motor-bar');
            const rawSpeed = typeof m.speed === 'number' ? m.speed : 0;
            const absSpeed = Math.min(100, Math.max(0, Math.abs(rawSpeed)));
            const isMoving = absSpeed > 0;
            const isRev = (m.dir === 'rev' || m.dir === 2 || rawSpeed < 0);
            const theme = motorTheme[key] || motorTheme.A;

            if (statusBadge) {
              if (m.present) {
                if (isMoving) {
                  if (isRev) {
                    statusBadge.textContent = `◄ REV ${absSpeed}%`;
                    statusBadge.className = 'dock-motor-status text-[9px] font-mono px-1 rounded bg-cyan-950 text-cyan-300 font-bold border border-cyan-800/80';
                  } else {
                    statusBadge.textContent = `FWD ${absSpeed}% ►`;
                    statusBadge.className = `dock-motor-status text-[9px] font-mono px-1 rounded ${theme.activeBg} ${theme.activeText} font-bold`;
                  }
                } else {
                  statusBadge.textContent = 'STOP';
                  statusBadge.className = 'dock-motor-status text-[9px] font-mono px-1 rounded bg-slate-800 text-slate-300';
                }
              } else {
                statusBadge.textContent = 'DISC';
                statusBadge.className = 'dock-motor-status text-[9px] font-mono px-1 rounded bg-slate-900 text-slate-600';
              }
            }
            if (bar) {
              if (m.present && isMoving) {
                const halfWidth = +(absSpeed * 0.5).toFixed(2);
                if (isRev) {
                  bar.style.left = `${+(50 - halfWidth).toFixed(2)}%`;
                  bar.style.width = `${halfWidth}%`;
                  if (bar.classList && bar.classList.add) bar.classList.add('is-reverse');
                } else {
                  bar.style.left = '50%';
                  bar.style.width = `${halfWidth}%`;
                  if (bar.classList && bar.classList.remove) bar.classList.remove('is-reverse');
                }
                if (theme.barBg && !bar.style.backgroundColor) {
                  bar.style.backgroundColor = theme.barBg;
                }
              } else {
                bar.style.left = '50%';
                bar.style.width = '0%';
                if (bar.classList && bar.classList.remove) bar.classList.remove('is-reverse');
              }
            }
          }
        });
      }

      if (Array.isArray(data.sensors)) {
        data.sensors.forEach(s => {
          const dockSensorItem = this._query(`.dock-sensor-item[data-port="${s.port}"]`);
          if (dockSensorItem) {
            const valEl = dockSensorItem.querySelector('.dock-sensor-val');
            if (valEl) {
              if (s.connected) {
                if (s.id === 1) valEl.textContent = `${Number(s.value || 0).toFixed(1)}cm`;
                else if (s.id === 3) valEl.textContent = s.pressed ? 'PRESSED' : 'RELEASED';
                else if (s.id === 2) valEl.textContent = `${s.value}%`;
                else valEl.textContent = String(s.value ?? '--');
              } else {
                valEl.textContent = '--';
              }
            }
          }
        });
      }
    }
  }

  return KnexTelemetryUi;
});
