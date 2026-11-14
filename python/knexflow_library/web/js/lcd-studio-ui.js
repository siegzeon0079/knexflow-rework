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
            this.renderCanvas(grid);
            this.mirrorToVirtualLcd(grid);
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

    renderCanvas(gridOverride = null) {
      if (!this.editor) return;
      const canvas = getEl('lcdPixelCanvas');
      if (!canvas || !canvas.getContext) return;
      const ctx = canvas.getContext('2d');
      const grid = gridOverride || this.editor.getActiveGrid();
      if (!grid) return;

      const palette = this.getThemePalette(this.theme);
      const pixelSize = 4; // 128 * 4 = 512, 64 * 4 = 256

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
    }

    mirrorToVirtualLcd(gridOverride = null) {
      if (!this.editor || this.callbacks.getEditorMode() !== 'lcd') return;
      const virtualCanvas = getEl('virtualLcdCanvas');
      if (!virtualCanvas || !virtualCanvas.getContext) return;
      const ctx = virtualCanvas.getContext('2d');
      const grid = gridOverride || this.editor.getActiveGrid();
      if (!grid) return;

      const palette = this.getThemePalette(this.theme);
      const w = virtualCanvas.width;
      const h = virtualCanvas.height;
      const pixelW = w / 128;
      const pixelH = h / 64;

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
      if (copyFrameBtn) {
        copyFrameBtn.addEventListener('click', () => {
          if (!this.editor) return;
          const cur = this.editor.activeFrameIndex;
          const targetStr = window.prompt(`Copy Frame ${cur} to destination frame (0..31):`, String((cur + 1) % 32));
          if (targetStr === null) return;
          const target = parseInt(targetStr, 10);
          if (!isNaN(target) && target >= 0 && target < 32) {
            this.editor.copyFrame(cur, target);
            this.setStatus(`Copied Frame ${cur} to Frame ${target}.`);
          } else {
            this.setStatus('Invalid target frame: must be between 0 and 31.', 'warning');
          }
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
            this.editor.currentTool = tool;
            toolButtons.forEach((b) => b.classList.toggle('active', b === btn));
            this.setStatus(`Selected tool: ${tool}.`);
          });
        });
      }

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
            this.editor.stopAnimation();
            playAnimBtn.classList.remove('bg-amber-800', 'text-amber-100');
            playAnimBtn.classList.add('bg-emerald-950/70', 'text-emerald-200');
            playAnimBtn.innerHTML = '<i data-lucide="play" class="w-3.5 h-3.5"></i><span>PLAY ANIMATION</span>';
            if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
            this.setStatus('Animation stopped.');
          } else {
            const fps = fpsInput ? Math.max(1, Math.min(15, parseInt(fpsInput.value, 10) || 4)) : 4;
            this.editor.fps = fps;
            this.editor.startAnimation(() => {
              this.updateFrameUi(this.editor.activeFrameIndex);
            });
            playAnimBtn.classList.remove('bg-emerald-950/70', 'text-emerald-200');
            playAnimBtn.classList.add('bg-amber-800', 'text-amber-100');
            playAnimBtn.innerHTML = '<i data-lucide="square" class="w-3.5 h-3.5"></i><span>STOP ANIMATION</span>';
            if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
            this.setStatus(`Animation running at ${fps} FPS.`);
          }
        });
      }

      const canvas = getEl('lcdPixelCanvas');
      const coordsBadge = getEl('lcdCoordinatesBadge');
      if (canvas) {
        const getPixelCoords = (e) => {
          const rect = canvas.getBoundingClientRect();
          const scaleX = canvas.width / rect.width;
          const scaleY = canvas.height / rect.height;
          const clientX = e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
          const clientY = e.clientY !== undefined ? e.clientY : (e.touches && e.touches[0] ? e.touches[0].clientY : 0);
          const x = Math.max(0, Math.min(127, Math.floor(((clientX - rect.left) * scaleX) / 4)));
          const y = Math.max(0, Math.min(63, Math.floor(((clientY - rect.top) * scaleY) / 4)));
          return { x, y };
        };

        canvas.addEventListener('pointerdown', (e) => {
          if (!this.editor) return;
          try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
          const { x, y } = getPixelCoords(e);
          this.editor.startPointerDraw(x, y);
        });

        canvas.addEventListener('pointermove', (e) => {
          const { x, y } = getPixelCoords(e);
          if (coordsBadge) coordsBadge.textContent = `X: ${x}, Y: ${y}`;
          if (this.editor && this.editor.isDrawing) {
            this.editor.movePointerDraw(x, y);
          }
        });

        const handlePointerEnd = (e) => {
          if (this.editor && this.editor.isDrawing) {
            const { x, y } = getPixelCoords(e);
            this.editor.endPointerDraw(x, y);
          }
          try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
        };
        canvas.addEventListener('pointerup', handlePointerEnd);
        canvas.addEventListener('pointercancel', handlePointerEnd);
        canvas.addEventListener('pointerleave', () => {
          if (coordsBadge) coordsBadge.textContent = 'X: --, Y: --';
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
        downloadPngBtn.addEventListener('click', () => {
          if (!this.editor) return;
          const canvasEl = getEl('lcdPixelCanvas');
          if (!canvasEl) return;
          const dataUrl = canvasEl.toDataURL('image/png');
          const a = document.createElement('a');
          a.href = dataUrl;
          a.download = `knex_lcd_frame_${this.editor.activeFrameIndex}.png`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          this.setStatus(`Exported Frame ${this.editor.activeFrameIndex} as PNG.`);
        });
      }

      const importImageInput = getEl('lcdImportImageInput');
      if (importImageInput) {
        importImageInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file || !this.editor) return;
          const reader = new FileReader();
          reader.onload = (event) => {
            const img = new Image();
            img.onload = () => {
              const tempCanvas = document.createElement('canvas');
              tempCanvas.width = 128;
              tempCanvas.height = 64;
              const tempCtx = tempCanvas.getContext('2d');
              tempCtx.fillStyle = '#ffffff';
              tempCtx.fillRect(0, 0, 128, 64);
              tempCtx.drawImage(img, 0, 0, 128, 64);
              const imageData = tempCtx.getImageData(0, 0, 128, 64);
              this.editor.loadFromImageData(imageData, 128, 'floyd-steinberg');
              this.setStatus(`Imported and dithered image into Frame ${this.editor.activeFrameIndex}.`);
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
