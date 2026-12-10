/**
 * K'NEX Flow — Visual 128×64 LCD Pixel Canvas & Sprite Studio UI Controller
 * Manages the 32-frame pixel editor UI, theme palettes, animation playback,
 * virtual dock LCD mirroring, and PNG/Hex/ImageArea exports.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexLcdStudioUi = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function getEl(id) {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      return document.getElementById(id);
    }
    return null;
  }

  function getPlatformBridge() {
    if (typeof KnexPlatformBridge !== 'undefined') return KnexPlatformBridge;
    if (typeof require === 'function') {
      try { return require('./platform-bridge.js'); } catch (_) {}
    }
    return null;
  }

  function hexToAbgr32(hex) {
    const clean = String(hex || '#000000').replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) || 0;
    const g = parseInt(clean.slice(2, 4), 16) || 0;
    const b = parseInt(clean.slice(4, 6), 16) || 0;
    return ((0xFF << 24) | (b << 16) | (g << 8) | r) >>> 0;
  }

  function decodeDataUrlBytes(dataUrl) {
    const commaIdx = String(dataUrl || '').indexOf(',');
    if (commaIdx === -1) {
      throw new Error('Canvas did not produce a valid PNG data URL.');
    }
    const b64 = dataUrl.slice(commaIdx + 1);
    if (typeof atob === 'function') {
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    }
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    throw new Error('Base64 decoder unavailable.');
  }

  class KnexLcdStudioUi {
    constructor(options = {}) {
      this.imageEditorClass = options.imageEditorClass
        || (typeof KnexImageEditor !== 'undefined' ? KnexImageEditor : null);
      this.callbacks = Object.assign({
        getEditorMode: () => 'lcd',
        onInsertCode: () => {},
      }, options.callbacks || {});

      this.editor = null;
      this.theme = 'green';
      this.initialized = false;
      this._canvasImageData = null;
      this._canvasPixels32 = null;
      this._virtualImageData = null;
      this._virtualPixels32 = null;
      this._renderRafId = null;
      this._pendingGrid = null;
      this._pendingSuppressOverlay = false;
    }

    getEditor() {
      return this.editor;
    }

    getThemePalette(theme = this.theme) {
      switch (theme) {
        case 'amber':
          return { bg: '#180a01', dotOff: '#2e1403', dotOn: '#f59e0b', bezelBorder: 'border-amber-900/70', bezelBg: 'bg-amber-950/80' };
        case 'mono':
          return { bg: '#0b1120', dotOff: '#1e293b', dotOn: '#f8fafc', bezelBorder: 'border-slate-700/70', bezelBg: 'bg-slate-900/80' };
        case 'green':
        default:
          return { bg: '#041007', dotOff: '#0a2211', dotOn: '#22c55e', bezelBorder: 'border-emerald-900/70', bezelBg: 'bg-emerald-950/80' };
      }
    }

    init() {
      if (!this.imageEditorClass) return;
      if (!this.editor) {
        this.editor = new this.imageEditorClass({
          preset: 'robot_eyes_neutral',
          onFrameChanged: (frameIdx) => {
            this.updateFrameUi(frameIdx);
            this.renderCanvas();
            this.mirrorToVirtualLcd();
          },
          onCanvasUpdated: (grid) => {
            this.scheduleRender(grid);
          }
        });
      }
      if (!this.initialized) {
        this.setupUi();
        this.initialized = true;
      }
      this.updateFrameUi(this.editor.activeFrameIndex);
      this.renderCanvas();
      this.mirrorToVirtualLcd();
    }

    updateFrameUi(frameIdx) {
      const frameSelect = getEl('lcdFrameSelect');
      if (frameSelect && frameSelect.value !== String(frameIdx)) {
        frameSelect.value = String(frameIdx);
      }
    }

    scheduleRender(gridOverride = null, suppressOverlay = false) {
      if (!this.editor) return;
      this._pendingGrid = gridOverride || this.editor.getActiveGrid();
      this._pendingSuppressOverlay = Boolean(suppressOverlay);
      if (typeof requestAnimationFrame !== 'function') {
        const grid = this._pendingGrid;
        const suppress = this._pendingSuppressOverlay;
        this._pendingGrid = null;
        this._pendingSuppressOverlay = false;
        this.renderCanvas(grid, suppress);
        this.mirrorToVirtualLcd(grid);
        return;
      }
      if (this._renderRafId !== null) return;
      this._renderRafId = requestAnimationFrame(() => {
        this._renderRafId = null;
        const grid = this._pendingGrid;
        const suppress = this._pendingSuppressOverlay;
        this._pendingGrid = null;
        this._pendingSuppressOverlay = false;
        this.renderCanvas(grid, suppress);
        this.mirrorToVirtualLcd(grid);
      });
    }

    renderFloatingOverlay(ctx, suppressOverlay = false) {
      if (!this.editor || !ctx || suppressOverlay) return;
      const pixelSize = 4;

      const drawBox = (x, y, w, h, strokeColor, lineDash, fillTint = null) => {
        const px = x * pixelSize;
        const py = y * pixelSize;
        const pw = Math.max(pixelSize, w * pixelSize);
        const ph = Math.max(pixelSize, h * pixelSize);
        if (typeof ctx.save === 'function') ctx.save();
        if (fillTint && typeof ctx.fillRect === 'function') {
          ctx.fillStyle = fillTint;
          ctx.fillRect(px, py, pw, ph);
        }
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash(lineDash);
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.5;
        if (typeof ctx.strokeRect === 'function') {
          ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);
        }
        if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
        ctx.fillStyle = strokeColor;
        if (typeof ctx.fillRect === 'function') {
          const hs = 5;
          ctx.fillRect(px - 2, py - 2, hs, hs);
          ctx.fillRect(px + pw - 3, py - 2, hs, hs);
          ctx.fillRect(px - 2, py + ph - 3, hs, hs);
          ctx.fillRect(px + pw - 3, py + ph - 3, hs, hs);
        }
        if (typeof ctx.restore === 'function') ctx.restore();
      };

      if (typeof this.editor.hasSelection === 'function' && this.editor.hasSelection()) {
        const s = this.editor.selection;
        drawBox(s.x, s.y, s.w, s.h, '#38bdf8', [4, 3], 'rgba(56, 189, 248, 0.12)');
      }
      if (typeof this.editor.hasFloatingShape === 'function' && this.editor.hasFloatingShape()) {
        const fs = this.editor.floatingShape;
        drawBox(fs.x, fs.y, fs.w, fs.h, '#a78bfa', [5, 3], 'rgba(167, 139, 250, 0.10)');
      }
      if (typeof this.editor.hasFloatingText === 'function' && this.editor.hasFloatingText()) {
        const ft = this.editor.floatingText;
        drawBox(ft.x, ft.y, ft.width, ft.height, '#fbbf24', [5, 3], 'rgba(251, 191, 36, 0.08)');
      }
    }

    renderCanvas(gridOverride = null, suppressOverlay = false) {
      if (!this.editor) return;
      const canvas = getEl('lcdPixelCanvas');
      if (!canvas || !canvas.getContext) return;
      const ctx = canvas.getContext('2d');
      const grid = gridOverride
        || (typeof this.editor.getCompositeGrid === 'function' ? this.editor.getCompositeGrid() : this.editor.getActiveGrid());
      if (!grid) return;

      const palette = this.getThemePalette(this.theme);
      const pixelSize = 4; // 128 * 4 = 512, 64 * 4 = 256

      if (typeof ctx.createImageData === 'function' && typeof ctx.putImageData === 'function' && typeof Uint32Array !== 'undefined') {
        const w = canvas.width || 512;
        const h = canvas.height || 256;
        if (!this._canvasImageData || this._canvasImageData.width !== w || this._canvasImageData.height !== h) {
          this._canvasImageData = ctx.createImageData(w, h);
          this._canvasPixels32 = new Uint32Array(this._canvasImageData.data.buffer);
        }
        const buf32 = this._canvasPixels32;
        const bg32 = hexToAbgr32(palette.bg);
        const off32 = hexToAbgr32(palette.dotOff);
        const on32 = hexToAbgr32(palette.dotOn);
        buf32.fill(bg32);

        for (let y = 0; y < 64; y++) {
          const row = grid[y];
          const baseY = y * pixelSize;
          for (let x = 0; x < 128; x++) {
            const isOn = Boolean(row && row[x]);
            const col32 = isOn ? on32 : off32;
            const maxSpan = isOn ? pixelSize : pixelSize - 1;
            const baseX = x * pixelSize;
            for (let sy = 0; sy < maxSpan; sy++) {
              const rowOff = (baseY + sy) * w + baseX;
              for (let sx = 0; sx < maxSpan; sx++) {
                buf32[rowOff + sx] = col32;
              }
            }
          }
        }
        ctx.putImageData(this._canvasImageData, 0, 0);
        this.renderFloatingOverlay(ctx, suppressOverlay);
        return;
      }

      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      for (let y = 0; y < 64; y++) {
        const row = grid[y];
        for (let x = 0; x < 128; x++) {
          if (row && row[x]) {
            ctx.fillStyle = palette.dotOn;
            ctx.fillRect(x * pixelSize, y * pixelSize, pixelSize, pixelSize);
          } else {
            ctx.fillStyle = palette.dotOff;
            ctx.fillRect(x * pixelSize, y * pixelSize, pixelSize - 1, pixelSize - 1);
          }
        }
      }
      this.renderFloatingOverlay(ctx, suppressOverlay);
    }

    mirrorToVirtualLcd(gridOverride = null) {
      if (!this.editor || this.callbacks.getEditorMode() !== 'lcd') return;
      const virtualCanvas = getEl('virtualLcdCanvas');
      if (!virtualCanvas || !virtualCanvas.getContext) return;
      const ctx = virtualCanvas.getContext('2d');
      const grid = gridOverride
        || (typeof this.editor.getCompositeGrid === 'function' ? this.editor.getCompositeGrid() : this.editor.getActiveGrid());
      if (!grid) return;

      const palette = this.getThemePalette(this.theme);
      const w = virtualCanvas.width;
      const h = virtualCanvas.height;
      const pixelW = w / 128;
      const pixelH = h / 64;

      if (typeof ctx.createImageData === 'function' && typeof ctx.putImageData === 'function' && typeof Uint32Array !== 'undefined') {
        if (!this._virtualImageData || this._virtualImageData.width !== w || this._virtualImageData.height !== h) {
          this._virtualImageData = ctx.createImageData(w, h);
          this._virtualPixels32 = new Uint32Array(this._virtualImageData.data.buffer);
        }
        const buf32 = this._virtualPixels32;
        const bg32 = hexToAbgr32(palette.bg);
        const on32 = hexToAbgr32(palette.dotOn);
        buf32.fill(bg32);

        const cellW = Math.max(1, Math.ceil(pixelW));
        const cellH = Math.max(1, Math.ceil(pixelH));
        for (let y = 0; y < 64; y++) {
          const row = grid[y];
          if (!row) continue;
          const py0 = Math.floor(y * pixelH);
          const py1 = Math.min(h, py0 + cellH);
          for (let x = 0; x < 128; x++) {
            if (!row[x]) continue;
            const px0 = Math.floor(x * pixelW);
            const px1 = Math.min(w, px0 + cellW);
            for (let py = py0; py < py1; py++) {
              const rowOff = py * w;
              for (let px = px0; px < px1; px++) {
                buf32[rowOff + px] = on32;
              }
            }
          }
        }
        ctx.putImageData(this._virtualImageData, 0, 0);
        return;
      }

      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, w, h);

      for (let y = 0; y < 64; y++) {
        const row = grid[y];
        for (let x = 0; x < 128; x++) {
          if (row && row[x]) {
            ctx.fillStyle = palette.dotOn;
            ctx.fillRect(Math.floor(x * pixelW), Math.floor(y * pixelH), Math.ceil(pixelW), Math.ceil(pixelH));
          }
        }
      }
    }

    setStatus(msg, tone = 'normal') {
      const el = getEl('lcdStudioStatus');
      if (!el) return;
      el.textContent = msg;
      el.classList.remove('text-rose-400', 'text-amber-300', 'text-emerald-300', 'text-slate-400');
      if (tone === 'warning') el.classList.add('text-amber-300');
      else if (tone === 'error') el.classList.add('text-rose-400');
      else el.classList.add('text-emerald-300');
    }

    buildImageArea() {
      if (!this.editor || typeof this.editor.buildImageArea !== 'function') return null;
      return this.editor.buildImageArea();
    }

    getImageAreaBase64() {
      const res = this.buildImageArea();
      if (!res || res.usableLength === 0) return null;
      let binary = '';
      for (let i = 0; i < res.area.byteLength; i++) binary += String.fromCharCode(res.area[i]);
      const imageArea = typeof btoa === 'function'
        ? btoa(binary)
        : Buffer.from(res.area).toString('base64');
      return { imageArea, imageLength: res.usableLength };
    }

    exportBridge() {
      return {
        getEditor: () => this.editor,
        render: (grid) => this.renderCanvas(grid),
        mirror: (grid) => this.mirrorToVirtualLcd(grid),
        init: () => this.init(),
        buildImageArea: () => this.buildImageArea(),
        getImageAreaBase64: () => this.getImageAreaBase64(),
      };
    }

    syncTextOptionsFromUi() {
      if (!this.editor || typeof this.editor.setTextOptions !== 'function') return null;
      const textInput = getEl('lcdTextInput');
      const scaleSelect = getEl('lcdTextScaleSelect');
      const modeSelect = getEl('lcdTextModeSelect');
      const modeRaw = modeSelect ? modeSelect.value : '1';
      const color = modeRaw === 'invert' ? 'invert' : (modeRaw === '0' ? 0 : 1);
      const scale = scaleSelect ? (parseInt(scaleSelect.value, 10) || 1) : 1;
      const text = textInput ? textInput.value : (this.editor.textOptions ? this.editor.textOptions.text : 'HELLO');
      this.editor.setTextOptions({ text, scale, color });
      return this.editor.textOptions;
    }

    updateToolOptionBars() {
      if (!this.editor) return;
      const textBar = getEl('lcdTextOptionsBar');
      if (textBar && textBar.classList && typeof textBar.classList.toggle === 'function') {
        textBar.classList.toggle('hidden', this.editor.currentTool !== 'text');
      }
      const selectBar = getEl('lcdSelectOptionsBar');
      if (selectBar && selectBar.classList && typeof selectBar.classList.toggle === 'function') {
        selectBar.classList.toggle('hidden', this.editor.currentTool !== 'select');
      }
      const shapeBar = getEl('lcdShapeOptionsBar');
      if (shapeBar && shapeBar.classList && typeof shapeBar.classList.toggle === 'function') {
        const isShape = ['line', 'rect', 'rect_fill', 'circle', 'circle_fill'].includes(this.editor.currentTool);
        shapeBar.classList.toggle('hidden', !isShape);
      }
    }

    updateTextToolVisibility() {
      this.updateToolOptionBars();
    }

    setActiveToolUi(tool) {
      if (!this.editor) return;
      this.editor.currentTool = tool;
      if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
        const toolButtons = document.querySelectorAll('.lcd-tool-btn');
        toolButtons.forEach((b) => b.classList.toggle('active', b.dataset && b.dataset.tool === tool));
      }
      this.updateToolOptionBars();
    }

    stopAnimation() {
      if (this.editor && this.editor.isPlaying) {
        this.editor.stopAnimation();
      }
      const playAnimBtn = getEl('lcdPlayAnimBtn');
      if (playAnimBtn) {
        if (playAnimBtn.classList) {
          playAnimBtn.classList.remove('bg-amber-800', 'text-amber-100');
          playAnimBtn.classList.add('bg-emerald-950/70', 'text-emerald-200');
        }
        playAnimBtn.innerHTML = '<span>▶ PLAY ANIMATION</span>';
      }
    }

    setupUi() {
      const frameSelect = getEl('lcdFrameSelect');
      if (frameSelect && frameSelect.options && frameSelect.options.length === 0) {
        for (let i = 0; i < 32; i++) {
          const hex = '0x' + i.toString(16).toUpperCase().padStart(2, '0');
          const opt = new Option(`Frame ${i} (${hex})`, String(i));
          frameSelect.appendChild(opt);
        }
        frameSelect.addEventListener('change', () => {
          const idx = parseInt(frameSelect.value, 10);
          if (!isNaN(idx) && this.editor) {
            this.editor.setActiveFrame(idx);
          }
        });
      }

      const prevFrameBtn = getEl('lcdPrevFrameBtn');
      if (prevFrameBtn) {
        prevFrameBtn.addEventListener('click', () => {
          if (!this.editor) return;
          this.editor.setActiveFrame((this.editor.activeFrameIndex + 31) % 32);
        });
      }

      const nextFrameBtn = getEl('lcdNextFrameBtn');
      if (nextFrameBtn) {
        nextFrameBtn.addEventListener('click', () => {
          if (!this.editor) return;
          this.editor.setActiveFrame((this.editor.activeFrameIndex + 1) % 32);
        });
      }

      const copyFrameBtn = getEl('lcdCopyFrameBtn');
      const copyFrameBar = getEl('lcdCopyFrameBar');
      const copyTargetSelect = getEl('lcdCopyTargetSelect');
      const copyPromptLabel = getEl('lcdCopyFramePromptLabel');
      const copyConfirmBtn = getEl('lcdCopyFrameConfirmBtn');
      const copyCancelBtn = getEl('lcdCopyFrameCancelBtn');
      if (copyTargetSelect && copyTargetSelect.options && copyTargetSelect.options.length === 0) {
        for (let i = 0; i < 32; i++) {
          const hex = '0x' + i.toString(16).toUpperCase().padStart(2, '0');
          copyTargetSelect.appendChild(new Option(`Frame ${i} (${hex})`, String(i)));
        }
      }
      if (copyFrameBtn) {
        copyFrameBtn.addEventListener('click', () => {
          if (!this.editor) return;
          const cur = this.editor.activeFrameIndex;
          const suggested = (cur + 1) % 32;
          if (copyFrameBar && copyTargetSelect) {
            copyTargetSelect.value = String(suggested);
            if (copyPromptLabel) copyPromptLabel.textContent = `COPY FRAME ${cur} TO:`;
            if (copyFrameBar.classList) copyFrameBar.classList.remove('hidden');
            this.setStatus(`Select destination frame to copy Frame ${cur}.`);
          } else {
            this.editor.copyFrame(cur, suggested);
            this.setStatus(`Copied Frame ${cur} to Frame ${suggested}.`);
          }
        });
      }
      if (copyConfirmBtn) {
        copyConfirmBtn.addEventListener('click', () => {
          if (!this.editor || !copyTargetSelect) return;
          const cur = this.editor.activeFrameIndex;
          const target = parseInt(copyTargetSelect.value, 10);
          if (!isNaN(target) && target >= 0 && target < 32) {
            this.editor.copyFrame(cur, target);
            this.setStatus(`Copied Frame ${cur} to Frame ${target}.`);
          } else {
            this.setStatus('Invalid target frame: must be between 0 and 31.', 'warning');
          }
          if (copyFrameBar && copyFrameBar.classList) copyFrameBar.classList.add('hidden');
        });
      }
      if (copyCancelBtn) {
        copyCancelBtn.addEventListener('click', () => {
          if (copyFrameBar && copyFrameBar.classList) copyFrameBar.classList.add('hidden');
          this.setStatus('Copy frame cancelled.');
        });
      }

      const clearFrameBtn = getEl('lcdClearFrameBtn');
      if (clearFrameBtn) {
        clearFrameBtn.addEventListener('click', () => {
          if (!this.editor) return;
          this.editor.clear(0);
          this.setStatus(`Frame ${this.editor.activeFrameIndex} cleared.`);
        });
      }

      const presetSelect = getEl('lcdPresetSelect');
      if (presetSelect) {
        presetSelect.addEventListener('change', () => {
          if (!this.editor || !presetSelect.value) return;
          const presetName = presetSelect.value;
          if (this.editor.loadPreset(presetName)) {
            this.setStatus(`Loaded preset stamp: ${presetName}.`);
          }
          presetSelect.value = '';
        });
      }

      const themeSelect = getEl('lcdThemeSelect');
      if (themeSelect) {
        themeSelect.addEventListener('change', () => {
          this.theme = themeSelect.value || 'green';
          const bezel = getEl('lcdCanvasBezel');
          if (bezel) {
            bezel.classList.remove('theme-green', 'theme-amber', 'theme-mono');
            bezel.classList.add(`theme-${this.theme}`);
          }
          this.renderCanvas();
          this.mirrorToVirtualLcd();
        });
      }

      if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
        const toolButtons = document.querySelectorAll('.lcd-tool-btn');
        toolButtons.forEach((btn) => {
          btn.addEventListener('click', () => {
            const tool = btn.dataset.tool;
            if (!tool || !this.editor) return;
            if (this.editor.currentTool !== tool && typeof this.editor.commitFloating === 'function') {
              this.editor.commitFloating();
            }
            this.setActiveToolUi(tool);
            if (tool === 'text') {
              this.syncTextOptionsFromUi();
              if (typeof this.editor.hasFloatingText === 'function' && !this.editor.hasFloatingText()) {
                this.editor.centerFloatingText();
              }
              const textInput = getEl('lcdTextInput');
              if (textInput && typeof textInput.focus === 'function') {
                textInput.focus();
                if (typeof textInput.select === 'function') textInput.select();
              }
              this.setStatus('Floating text box active: drag to move, edit text live, or click Apply.');
            } else if (tool === 'select') {
              this.renderCanvas();
              this.setStatus('Select & Move active: drag to select a region, then drag inside or use Arrow keys to move.');
            } else if (['line', 'rect', 'rect_fill', 'circle', 'circle_fill'].includes(tool)) {
              this.renderCanvas();
              this.setStatus(`Shape (${tool}) active: drag to draw, then drag or use Arrow keys to move; Enter or Apply to stamp.`);
            } else {
              this.renderCanvas();
              this.setStatus(`Selected tool: ${tool}.`);
            }
          });
        });
      }

      const textInput = getEl('lcdTextInput');
      if (textInput) {
        textInput.addEventListener('input', () => this.syncTextOptionsFromUi());
        if (typeof textInput.addEventListener === 'function') {
          textInput.addEventListener('keydown', (e) => {
            if (!this.editor) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              if (typeof this.editor.commitFloatingText === 'function' && this.editor.commitFloatingText()) {
                this.setStatus('Applied floating text to frame.');
              }
            } else if (e.key === 'Escape') {
              e.preventDefault();
              if (typeof this.editor.cancelFloatingText === 'function' && this.editor.cancelFloatingText()) {
                this.setStatus('Cancelled floating text box.');
              }
            }
          });
        }
      }
      const textScaleSelect = getEl('lcdTextScaleSelect');
      if (textScaleSelect) {
        textScaleSelect.addEventListener('change', () => this.syncTextOptionsFromUi());
      }
      const textModeSelect = getEl('lcdTextModeSelect');
      if (textModeSelect) {
        textModeSelect.addEventListener('change', () => this.syncTextOptionsFromUi());
      }
      const textCenterBtn = getEl('lcdTextCenterBtn');
      if (textCenterBtn) {
        textCenterBtn.addEventListener('click', () => {
          if (!this.editor) return;
          const opts = this.syncTextOptionsFromUi() || this.editor.textOptions || { text: 'HELLO', scale: 1, color: 1 };
          if (!opts.text) {
            this.setStatus('Enter text before placing.', 'warning');
            return;
          }
          if (typeof this.editor.centerFloatingText === 'function') {
            const ft = this.editor.centerFloatingText();
            this.setStatus(`Centered floating text "${ft.text}" at (${ft.x}, ${ft.y}). Drag to adjust or click Apply.`);
          } else {
            const measure = this.imageEditorClass && typeof this.imageEditorClass.measureText === 'function'
              ? this.imageEditorClass.measureText(opts.text, opts)
              : { width: opts.text.length * 6 * (opts.scale || 1), height: 7 * (opts.scale || 1) };
            const cx = Math.floor((128 - measure.width) / 2);
            const cy = Math.floor((64 - measure.height) / 2);
            this.editor.drawText(cx, cy, opts.text, opts);
            this.setStatus(`Stamped "${opts.text}" centered at (${cx}, ${cy}).`);
          }
        });
      }
      const textCommitBtn = getEl('lcdTextCommitBtn');
      if (textCommitBtn) {
        textCommitBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.commitFloatingText !== 'function') return;
          if (this.editor.commitFloatingText()) {
            this.setStatus('Applied floating text to frame.');
          } else {
            this.setStatus('Click on the canvas to create a floating text box first.', 'warning');
          }
        });
      }
      const textCancelBtn = getEl('lcdTextCancelBtn');
      if (textCancelBtn) {
        textCancelBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.cancelFloatingText !== 'function') return;
          if (this.editor.cancelFloatingText()) {
            this.setStatus('Discarded floating text box.');
          }
        });
      }

      const selCopyBtn = getEl('lcdSelCopyBtn');
      if (selCopyBtn) {
        selCopyBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.copySelection !== 'function') return;
          this.setStatus(this.editor.copySelection() ? 'Copied selection to clipboard.' : 'Select a region first.', this.editor.hasSelection() ? 'normal' : 'warning');
        });
      }
      const selCutBtn = getEl('lcdSelCutBtn');
      if (selCutBtn) {
        selCutBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.cutSelection !== 'function') return;
          this.setStatus(this.editor.cutSelection() ? 'Cut selection to clipboard.' : 'Select a region first.', 'normal');
        });
      }
      const selPasteBtn = getEl('lcdSelPasteBtn');
      if (selPasteBtn) {
        selPasteBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.pasteClipboard !== 'function') return;
          if (this.editor.pasteClipboard()) {
            this.setActiveToolUi('select');
            this.setStatus('Pasted floating selection. Drag or nudge to position, then click Apply.');
          } else {
            this.setStatus('Clipboard is empty — Copy or Cut a selection first.', 'warning');
          }
        });
      }
      const selFlipHBtn = getEl('lcdSelFlipHBtn');
      if (selFlipHBtn) {
        selFlipHBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.flipSelectionHorizontal !== 'function') return;
          if (this.editor.flipSelectionHorizontal()) this.setStatus('Flipped selection horizontally.');
          else this.setStatus('Select a region first.', 'warning');
        });
      }
      const selFlipVBtn = getEl('lcdSelFlipVBtn');
      if (selFlipVBtn) {
        selFlipVBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.flipSelectionVertical !== 'function') return;
          if (this.editor.flipSelectionVertical()) this.setStatus('Flipped selection vertically.');
          else this.setStatus('Select a region first.', 'warning');
        });
      }
      const selDeleteBtn = getEl('lcdSelDeleteBtn');
      if (selDeleteBtn) {
        selDeleteBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.deleteSelection !== 'function') return;
          if (this.editor.deleteSelection()) this.setStatus('Deleted selected pixels.');
          else this.setStatus('Select a region first.', 'warning');
        });
      }
      const selTransparentToggle = getEl('lcdSelTransparentToggle');
      if (selTransparentToggle) {
        selTransparentToggle.addEventListener('change', () => {
          if (!this.editor || typeof this.editor.setSelectionTransparent !== 'function') return;
          this.editor.setSelectionTransparent(Boolean(selTransparentToggle.checked));
          this.setStatus(`Selection background: ${selTransparentToggle.checked ? 'Transparent' : 'Opaque'}.`);
        });
      }
      const selCommitBtn = getEl('lcdSelCommitBtn');
      if (selCommitBtn) {
        selCommitBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.commitSelection !== 'function') return;
          if (this.editor.commitSelection()) this.setStatus('Applied selection to frame.');
        });
      }
      const selCancelBtn = getEl('lcdSelCancelBtn');
      if (selCancelBtn) {
        selCancelBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.cancelSelection !== 'function') return;
          if (this.editor.cancelSelection()) this.setStatus('Cancelled selection.');
        });
      }
      const shapeCenterBtn = getEl('lcdShapeCenterBtn');
      if (shapeCenterBtn) {
        shapeCenterBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.centerFloatingShape !== 'function') return;
          const fs = this.editor.centerFloatingShape();
          this.setStatus(fs ? `Centered floating shape at (${fs.x}, ${fs.y}).` : 'Draw a shape on the canvas first.', fs ? 'normal' : 'warning');
        });
      }
      const shapeCommitBtn = getEl('lcdShapeCommitBtn');
      if (shapeCommitBtn) {
        shapeCommitBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.commitFloatingShape !== 'function') return;
          if (this.editor.commitFloatingShape()) {
            this.setStatus('Applied floating shape to frame.');
          } else {
            this.setStatus('Draw a shape on the canvas first.', 'warning');
          }
        });
      }
      const shapeCancelBtn = getEl('lcdShapeCancelBtn');
      if (shapeCancelBtn) {
        shapeCancelBtn.addEventListener('click', () => {
          if (!this.editor || typeof this.editor.cancelFloatingShape !== 'function') return;
          if (this.editor.cancelFloatingShape()) this.setStatus('Discarded floating shape.');
        });
      }
      this.updateToolOptionBars();

      const invertBtn = getEl('lcdInvertBtn');
      if (invertBtn) {
        invertBtn.addEventListener('click', () => {
          if (this.editor) {
            this.editor.invert();
            this.setStatus('Inverted frame pixels.');
          }
        });
      }

      const bindShift = (btnId, dx, dy, desc) => {
        const btn = getEl(btnId);
        if (btn) {
          btn.addEventListener('click', () => {
            if (this.editor) {
              this.editor.shift(dx, dy, true);
              this.setStatus(`Shifted pixels ${desc}.`);
            }
          });
        }
      };
      bindShift('lcdShiftUpBtn', 0, -1, 'up');
      bindShift('lcdShiftDownBtn', 0, 1, 'down');
      bindShift('lcdShiftLeftBtn', -1, 0, 'left');
      bindShift('lcdShiftRightBtn', 1, 0, 'right');

      const undoBtn = getEl('lcdUndoBtn');
      if (undoBtn) {
        undoBtn.addEventListener('click', () => {
          if (this.editor) {
            this.setStatus(this.editor.undo() ? 'Undo successful.' : 'Nothing to undo.');
          }
        });
      }

      const redoBtn = getEl('lcdRedoBtn');
      if (redoBtn) {
        redoBtn.addEventListener('click', () => {
          if (this.editor) {
            this.setStatus(this.editor.redo() ? 'Redo successful.' : 'Nothing to redo.');
          }
        });
      }

      const playAnimBtn = getEl('lcdPlayAnimBtn');
      const fpsInput = getEl('lcdFpsInput');
      if (playAnimBtn) {
        playAnimBtn.addEventListener('click', () => {
          if (!this.editor) return;
          if (this.editor.isPlaying) {
            this.stopAnimation();
            this.setStatus('Animation stopped.');
          } else {
            const fps = fpsInput ? Math.max(1, Math.min(15, parseInt(fpsInput.value, 10) || 4)) : 4;
            this.editor.fps = fps;
            this.editor.startAnimation(() => {
              this.updateFrameUi(this.editor.activeFrameIndex);
            });
            playAnimBtn.classList.remove('bg-emerald-950/70', 'text-emerald-200');
            playAnimBtn.classList.add('bg-amber-800', 'text-amber-100');
            playAnimBtn.innerHTML = '<span>■ STOP ANIMATION</span>';
            this.setStatus(`Animation running at ${fps} FPS.`);
          }
        });
      }

      const canvas = getEl('lcdPixelCanvas');
      const coordsBadge = getEl('lcdCoordinatesBadge');
      if (canvas) {
        const getPixelCoords = (e) => {
          const rect = canvas.getBoundingClientRect();
          if (!rect || !Number.isFinite(rect.width) || !Number.isFinite(rect.height) || rect.width <= 0 || rect.height <= 0) {
            return null;
          }
          const scaleX = canvas.width / rect.width;
          const scaleY = canvas.height / rect.height;
          const clientX = e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
          const clientY = e.clientY !== undefined ? e.clientY : (e.touches && e.touches[0] ? e.touches[0].clientY : 0);
          const x = Math.max(0, Math.min(127, Math.floor(((clientX - rect.left) * scaleX) / 4)));
          const y = Math.max(0, Math.min(63, Math.floor(((clientY - rect.top) * scaleY) / 4)));
          if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
          return { x, y };
        };

        canvas.addEventListener('pointerdown', (e) => {
          if (!this.editor) return;
          const coords = getPixelCoords(e);
          if (!coords) return;
          try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
          if (this.editor.currentTool === 'text') {
            this.syncTextOptionsFromUi();
          }
          this.editor.startPointerDraw(coords.x, coords.y);
        });

        canvas.addEventListener('pointermove', (e) => {
          const coords = getPixelCoords(e);
          if (!coords) return;
          if (coordsBadge) coordsBadge.textContent = `X: ${coords.x}, Y: ${coords.y}`;
          if (this.editor && this.editor.isDrawing) {
            this.editor.movePointerDraw(coords.x, coords.y);
          } else if (this.editor) {
            const overFloatText = typeof this.editor.isPointInFloatingText === 'function'
              && this.editor.isPointInFloatingText(coords.x, coords.y, 2);
            const overFloatShape = typeof this.editor.isPointInFloatingShape === 'function'
              && this.editor.isPointInFloatingShape(coords.x, coords.y, 2);
            const overSelection = typeof this.editor.isPointInSelection === 'function'
              && this.editor.isPointInSelection(coords.x, coords.y);
            if (canvas.style) {
              canvas.style.cursor = (overFloatText || overFloatShape || overSelection) ? 'move' : 'crosshair';
            }
            if (
              this.editor.currentTool === 'text'
              && !(typeof this.editor.hasFloatingText === 'function' && this.editor.hasFloatingText())
              && typeof this.editor.previewText === 'function'
            ) {
              this.syncTextOptionsFromUi();
              this.scheduleRender(this.editor.previewText(coords.x, coords.y), true);
            }
          }
        });

        const handlePointerEnd = (e) => {
          if (this.editor && this.editor.isDrawing) {
            const coords = getPixelCoords(e);
            const x = coords ? coords.x : (this.editor.dragStart ? this.editor.dragStart.x : 0);
            const y = coords ? coords.y : (this.editor.dragStart ? this.editor.dragStart.y : 0);
            this.editor.endPointerDraw(x, y);
          }
          try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
        };
        canvas.addEventListener('pointerup', handlePointerEnd);
        canvas.addEventListener('pointercancel', handlePointerEnd);
        canvas.addEventListener('pointerleave', () => {
          if (coordsBadge) coordsBadge.textContent = 'X: --, Y: --';
          if (
            this.editor
            && !this.editor.isDrawing
            && this.editor.currentTool === 'text'
            && !(typeof this.editor.hasFloatingText === 'function' && this.editor.hasFloatingText())
          ) {
            this.renderCanvas();
          }
        });
      }

      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('keydown', (e) => {
          if (!this.editor || this.callbacks.getEditorMode() !== 'lcd') return;
          const active = document.activeElement;
          if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) {
            return;
          }
          const mod = Boolean(e.ctrlKey || e.metaKey);
          const hasText = typeof this.editor.hasFloatingText === 'function' && this.editor.hasFloatingText();
          const hasShape = typeof this.editor.hasFloatingShape === 'function' && this.editor.hasFloatingShape();
          const hasSel = typeof this.editor.hasSelection === 'function' && this.editor.hasSelection();

          if (mod && e.key.toLowerCase() === 'c' && hasSel) {
            e.preventDefault();
            if (this.editor.copySelection()) this.setStatus('Copied selection to clipboard.');
            return;
          }
          if (mod && e.key.toLowerCase() === 'x' && hasSel) {
            e.preventDefault();
            if (this.editor.cutSelection()) this.setStatus('Cut selection to clipboard.');
            return;
          }
          if (mod && e.key.toLowerCase() === 'v' && this.editor.clipboard) {
            e.preventDefault();
            if (this.editor.pasteClipboard()) {
              this.setActiveToolUi('select');
              this.setStatus('Pasted floating selection.');
            }
            return;
          }
          if (mod && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            this.editor.undo();
            return;
          }
          if (mod && e.key.toLowerCase() === 'y') {
            e.preventDefault();
            this.editor.redo();
            return;
          }

          if (hasText || hasShape || hasSel) {
            const step = e.shiftKey ? 4 : 1;
            if (e.key === 'ArrowLeft') { e.preventDefault(); this.editor.shift(-step, 0); return; }
            if (e.key === 'ArrowRight') { e.preventDefault(); this.editor.shift(step, 0); return; }
            if (e.key === 'ArrowUp') { e.preventDefault(); this.editor.shift(0, -step); return; }
            if (e.key === 'ArrowDown') { e.preventDefault(); this.editor.shift(0, step); return; }
            if (e.key === 'Enter') {
              e.preventDefault();
              this.editor.commitFloating();
              this.setStatus('Applied floating layer to frame.');
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              this.editor.cancelFloating();
              this.setStatus('Cancelled floating layer.');
              return;
            }
          }

          if (hasText && !mod && !e.altKey) {
            if (e.key === 'Backspace') {
              e.preventDefault();
              const nextText = (this.editor.floatingText.text || '').slice(0, -1);
              this.editor.updateFloatingText({ text: nextText });
              if (textInput) textInput.value = nextText;
              return;
            }
            if (e.key.length === 1) {
              e.preventDefault();
              const nextText = `${this.editor.floatingText.text || ''}${e.key}`;
              this.editor.updateFloatingText({ text: nextText });
              if (textInput) textInput.value = nextText;
              return;
            }
          }

          if (hasSel && (e.key === 'Delete' || e.key === 'Backspace')) {
            e.preventDefault();
            this.editor.deleteSelection();
            this.setStatus('Deleted selected pixels.');
          }
        });
      }

      const insertCodeBtn = getEl('lcdInsertCodeBtn');
      if (insertCodeBtn) {
        insertCodeBtn.addEventListener('click', () => {
          if (!this.editor) return;
          const frameIndex = this.editor.activeFrameIndex;
          const snippet = `\ndisplay image ${frameIndex}\n`;
          this.callbacks.onInsertCode(snippet, frameIndex);
          this.setStatus(`Inserted 'display image ${frameIndex}' into program.`);
        });
      }

      const copyHexBtn = getEl('lcdCopyHexBtn');
      if (copyHexBtn) {
        copyHexBtn.addEventListener('click', async () => {
          if (!this.editor) return;
          const hex = this.editor.toHex();
          try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              await navigator.clipboard.writeText(hex);
              this.setStatus(`Copied 1,024-byte hex array for Frame ${this.editor.activeFrameIndex} to clipboard.`);
            } else {
              this.setStatus(`Hex: ${hex.slice(0, 32)}... (copy from console)`);
              console.log(`[KnexFlow LCD Frame ${this.editor.activeFrameIndex} Hex]\n${hex}`);
            }
          } catch (_) {
            this.setStatus('Could not copy to clipboard; check console log.', 'warning');
            console.log(`[KnexFlow LCD Frame ${this.editor.activeFrameIndex} Hex]\n${hex}`);
          }
        });
      }

      const downloadPngBtn = getEl('lcdDownloadPngBtn');
      if (downloadPngBtn) {
        downloadPngBtn.addEventListener('click', async () => {
          if (!this.editor) return;
          const canvasEl = getEl('lcdPixelCanvas');
          if (!canvasEl || typeof canvasEl.toDataURL !== 'function') return;
          try {
            this.renderCanvas(null, true);
            const dataUrl = canvasEl.toDataURL('image/png');
            const pngBytes = decodeDataUrlBytes(dataUrl);
            const frameIdx = this.editor.activeFrameIndex;
            const fileName = `knex_lcd_frame_${frameIdx}.png`;
            const bridge = getPlatformBridge();
            if (bridge && typeof bridge.saveExportFile === 'function') {
              const res = await bridge.saveExportFile(fileName, pngBytes, 'image/png');
              if (res && res.path) {
                this.setStatus(`Exported Frame ${frameIdx} PNG to ${res.path}.`);
              } else {
                this.setStatus(`Exported Frame ${frameIdx} as ${fileName}.`);
              }
            } else {
              const blob = new Blob([pngBytes], { type: 'image/png' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = fileName;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 60000);
              this.setStatus(`Exported Frame ${frameIdx} as PNG.`);
            }
          } catch (err) {
            this.setStatus(`PNG export failed: ${err && err.message ? err.message : err}`, 'error');
          } finally {
            this.renderCanvas();
          }
        });
      }

      const importImageInput = getEl('lcdImportImageInput');
      if (importImageInput) {
        importImageInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file || !this.editor) return;
          const reader = new FileReader();
          reader.onerror = () => {
            this.setStatus('Failed to read selected image file.', 'error');
          };
          reader.onload = (event) => {
            const img = new Image();
            img.onerror = () => {
              this.setStatus('Could not decode selected image file.', 'error');
            };
            img.onload = () => {
              try {
                let imageData;
                if (img.width === 512 && img.height === 256) {
                  // Exact 4x LCD Studio export: sample interior pixel (x*4+1, y*4+1) to avoid 1px cell gaps
                  const srcCanvas = document.createElement('canvas');
                  srcCanvas.width = 512;
                  srcCanvas.height = 256;
                  const srcCtx = srcCanvas.getContext('2d');
                  srcCtx.imageSmoothingEnabled = false;
                  srcCtx.drawImage(img, 0, 0, 512, 256);
                  const srcData = srcCtx.getImageData(0, 0, 512, 256).data;
                  const dstCanvas = document.createElement('canvas');
                  dstCanvas.width = 128;
                  dstCanvas.height = 64;
                  const dstCtx = dstCanvas.getContext('2d');
                  imageData = dstCtx.createImageData(128, 64);
                  const dst = imageData.data;
                  for (let y = 0; y < 64; y++) {
                    for (let x = 0; x < 128; x++) {
                      const sIdx = ((y * 4 + 1) * 512 + (x * 4 + 1)) * 4;
                      const dIdx = (y * 128 + x) * 4;
                      dst[dIdx] = srcData[sIdx];
                      dst[dIdx + 1] = srcData[sIdx + 1];
                      dst[dIdx + 2] = srcData[sIdx + 2];
                      dst[dIdx + 3] = srcData[sIdx + 3];
                    }
                  }
                } else {
                  const tempCanvas = document.createElement('canvas');
                  tempCanvas.width = 128;
                  tempCanvas.height = 64;
                  const tempCtx = tempCanvas.getContext('2d');
                  if (img.width === 128 && img.height === 64) {
                    tempCtx.imageSmoothingEnabled = false;
                  } else {
                    tempCtx.fillStyle = '#ffffff';
                    tempCtx.fillRect(0, 0, 128, 64);
                  }
                  tempCtx.drawImage(img, 0, 0, 128, 64);
                  imageData = tempCtx.getImageData(0, 0, 128, 64);
                }
                const res = this.editor.loadFromImageData(imageData, 128, 'auto');
                if (res && res.mode === 'lcd-exact') {
                  this.setStatus(`Imported LCD frame losslessly into Frame ${this.editor.activeFrameIndex}.`);
                } else {
                  this.setStatus(`Imported image into Frame ${this.editor.activeFrameIndex}.`);
                }
              } catch (err) {
                this.setStatus(`Image import failed: ${err && err.message ? err.message : err}`, 'error');
              }
            };
            img.src = event.target.result;
          };
          reader.readAsDataURL(file);
          importImageInput.value = '';
        });
      }
    }
  }

  return KnexLcdStudioUi;
}));
