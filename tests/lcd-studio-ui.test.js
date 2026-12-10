const test = require('node:test');
const assert = require('node:assert/strict');

const KnexLcdStudioUi = require('../js/lcd-studio-ui.js');
const KnexImageEditor = require('../js/image-editor.js');

test('KnexLcdStudioUi returns distinct theme palettes for green, amber, and mono', () => {
  const ui = new KnexLcdStudioUi({ imageEditorClass: KnexImageEditor });
  assert.equal(ui.getThemePalette('green').dotOn, '#22c55e');
  assert.equal(ui.getThemePalette('amber').dotOn, '#f59e0b');
  assert.equal(ui.getThemePalette('mono').dotOn, '#f8fafc');
});

test('KnexLcdStudioUi initializes editor and exports bridge with base64 imageArea', () => {
  const ui = new KnexLcdStudioUi({ imageEditorClass: KnexImageEditor });
  ui.init();
  assert.ok(ui.getEditor(), 'expected KnexImageEditor instance');

  const bridge = ui.exportBridge();
  assert.equal(bridge.getEditor(), ui.getEditor());
  const area = bridge.buildImageArea();
  assert.ok(area && area.usableLength > 0);

  const b64 = bridge.getImageAreaBase64();
  assert.ok(b64 && typeof b64.imageArea === 'string' && b64.imageLength === area.usableLength);
});

test('KnexLcdStudioUi wires Text tool button, contextual options bar, and Center stamp action', () => {
  function makeClassList(initial = []) {
    const set = new Set(initial);
    return {
      add: (...cls) => cls.forEach((c) => set.add(c)),
      remove: (...cls) => cls.forEach((c) => set.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return Boolean(force);
      },
      contains: (c) => set.has(c),
    };
  }

  function makeEl(id, extra = {}) {
    const listeners = {};
    return {
      id,
      value: extra.value ?? '',
      dataset: extra.dataset || {},
      classList: makeClassList(extra.classes || []),
      addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn); },
      trigger: (ev, payload = {}) => (listeners[ev] || []).forEach((fn) => fn(payload)),
      focus: () => {},
      select: () => {},
    };
  }

  const pencilBtn = makeEl('lcdToolPencil', { dataset: { tool: 'pencil' }, classes: ['lcd-tool-btn', 'active'] });
  const textBtn = makeEl('lcdToolText', { dataset: { tool: 'text' }, classes: ['lcd-tool-btn'] });
  const textBar = makeEl('lcdTextOptionsBar', { classes: ['hidden'] });
  const textInput = makeEl('lcdTextInput', { value: 'BOT' });
  const textScaleSelect = makeEl('lcdTextScaleSelect', { value: '2' });
  const textModeSelect = makeEl('lcdTextModeSelect', { value: '1' });
  const textCenterBtn = makeEl('lcdTextCenterBtn');
  const statusEl = makeEl('lcdStudioStatus');

  const elements = {
    lcdToolPencil: pencilBtn,
    lcdToolText: textBtn,
    lcdTextOptionsBar: textBar,
    lcdTextInput: textInput,
    lcdTextScaleSelect: textScaleSelect,
    lcdTextModeSelect: textModeSelect,
    lcdTextCenterBtn: textCenterBtn,
    lcdStudioStatus: statusEl,
  };

  const origDoc = global.document;
  global.document = {
    getElementById: (id) => elements[id] || null,
    querySelectorAll: (sel) => (sel === '.lcd-tool-btn' ? [pencilBtn, textBtn] : []),
  };

  try {
    const ui = new KnexLcdStudioUi({ imageEditorClass: KnexImageEditor });
    ui.init();
    ui.getEditor().clear(0);

    assert.equal(textBar.classList.contains('hidden'), true);
    textBtn.trigger('click');
    assert.equal(ui.getEditor().currentTool, 'text');
    assert.equal(textBar.classList.contains('hidden'), false);
    assert.equal(textBtn.classList.contains('active'), true);

    textCenterBtn.trigger('click');
    const compGrid = ui.getEditor().getCompositeGrid();
    const hasFloatingPixels = compGrid.some((row) => row.some((px) => px === 1));
    assert.equal(hasFloatingPixels, true, 'Center button must position floating text pixels on the composite LCD');
    assert.ok(statusEl.textContent.includes('BOT'));
    ui.getEditor().commitFloatingText();
    const activeHasPixels = ui.getEditor().getActiveGrid().some((row) => row.some((px) => px === 1));
    assert.equal(activeHasPixels, true, 'Committing floating text stamps pixels onto the active LCD frame');
  } finally {
    global.document = origDoc;
  }
});

test('KnexLcdStudioUi exports PNG via KnexPlatformBridge and copies frames via inline bar without window.prompt', async () => {
  function makeClassList(initial = []) {
    const set = new Set(initial);
    return {
      add: (...cls) => cls.forEach((c) => set.add(c)),
      remove: (...cls) => cls.forEach((c) => set.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return Boolean(force);
      },
      contains: (c) => set.has(c),
    };
  }

  function makeEl(id, extra = {}) {
    const listeners = {};
    return {
      id,
      value: extra.value ?? '',
      textContent: '',
      width: extra.width || 0,
      height: extra.height || 0,
      options: extra.options || [],
      appendChild: (opt) => { if (extra.options) extra.options.push(opt); },
      dataset: extra.dataset || {},
      classList: makeClassList(extra.classes || []),
      addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn); },
      trigger: async (ev, payload = {}) => {
        for (const fn of (listeners[ev] || [])) await fn(payload);
      },
      getContext: extra.getContext,
      toDataURL: extra.toDataURL,
      getBoundingClientRect: extra.getBoundingClientRect,
    };
  }

  const savedCalls = [];
  const copyFrameBtn = makeEl('lcdCopyFrameBtn');
  const copyFrameBar = makeEl('lcdCopyFrameBar', { classes: ['hidden'] });
  const copyTargetSelect = makeEl('lcdCopyTargetSelect', { options: [] });
  const copyPromptLabel = makeEl('lcdCopyFramePromptLabel');
  const copyConfirmBtn = makeEl('lcdCopyFrameConfirmBtn');
  const downloadPngBtn = makeEl('lcdDownloadPngBtn');
  const statusEl = makeEl('lcdStudioStatus');
  const canvasEl = makeEl('lcdPixelCanvas', {
    width: 512,
    height: 256,
    getContext: () => ({ fillStyle: '', fillRect: () => {} }),
    toDataURL: () => 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4E, 0x47]).toString('base64'),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
  });

  const elements = {
    lcdCopyFrameBtn: copyFrameBtn,
    lcdCopyFrameBar: copyFrameBar,
    lcdCopyTargetSelect: copyTargetSelect,
    lcdCopyFramePromptLabel: copyPromptLabel,
    lcdCopyFrameConfirmBtn: copyConfirmBtn,
    lcdDownloadPngBtn: downloadPngBtn,
    lcdStudioStatus: statusEl,
    lcdPixelCanvas: canvasEl,
  };

  const origDoc = global.document;
  const origWin = global.window;
  const origOption = global.Option;
  const origBridge = global.KnexPlatformBridge;
  global.Option = function (text, value) { return { text, value }; };
  global.document = {
    getElementById: (id) => elements[id] || null,
    querySelectorAll: () => [],
  };
  global.window = {
    prompt: () => { throw new Error('window.prompt must not be called'); },
  };
  global.KnexPlatformBridge = {
    saveExportFile: async (fileName, bytes, mimeType) => {
      savedCalls.push({ fileName, bytes, mimeType });
      return { saved: true, method: 'tauri-fs', path: 'C:\\Downloads\\' + fileName };
    },
  };

  try {
    const ui = new KnexLcdStudioUi({ imageEditorClass: KnexImageEditor });
    ui.init();
    ui.getEditor().clear(0);
    ui.getEditor().setPixel(4, 4, 1);

    await downloadPngBtn.trigger('click');
    assert.equal(savedCalls.length, 1);
    assert.equal(savedCalls[0].fileName, 'knex_lcd_frame_0.png');
    assert.equal(savedCalls[0].mimeType, 'image/png');
    assert.deepEqual(Array.from(savedCalls[0].bytes), [0x89, 0x50, 0x4E, 0x47]);
    assert.ok(statusEl.textContent.includes('C:\\Downloads\\knex_lcd_frame_0.png'));

    // Copy frame opens inline bar and copies to selected target without window.prompt
    await copyFrameBtn.trigger('click');
    assert.equal(copyFrameBar.classList.contains('hidden'), false);
    copyTargetSelect.value = '5';
    await copyConfirmBtn.trigger('click');
    assert.equal(copyFrameBar.classList.contains('hidden'), true);
    ui.getEditor().setActiveFrame(5);
    assert.equal(ui.getEditor().getPixel(4, 4), 1);

    // Zero-width canvas pointermove must not trigger NaN or crash
    await canvasEl.trigger('pointermove', { clientX: 10, clientY: 10 });
  } finally {
    global.document = origDoc;
    global.window = origWin;
    global.Option = origOption;
    global.KnexPlatformBridge = origBridge;
  }
});

test('KnexLcdStudioUi wires Floating Text Box controls, Select & Move controls, and overlay drawing', async () => {
  function makeEl(id, extra = {}) {
    const listeners = {};
    const classSet = new Set(extra.classes || []);
    return {
      id,
      value: extra.value !== undefined ? extra.value : '',
      checked: extra.checked !== undefined ? extra.checked : false,
      textContent: '',
      innerHTML: '',
      style: {},
      dataset: extra.dataset || {},
      options: extra.options || [],
      width: extra.width || 0,
      height: extra.height || 0,
      appendChild(opt) { this.options.push(opt); },
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      async trigger(type, evt = {}) {
        for (const fn of listeners[type] || []) await fn(evt);
      },
      classList: {
        add(...cls) { cls.forEach((c) => classSet.add(c)); },
        remove(...cls) { cls.forEach((c) => classSet.delete(c)); },
        toggle(c, force) {
          if (force === undefined) {
            if (classSet.has(c)) classSet.delete(c); else classSet.add(c);
          } else if (force) classSet.add(c);
          else classSet.delete(c);
        },
        contains(c) { return classSet.has(c); },
      },
      getContext: extra.getContext,
      toDataURL: extra.toDataURL,
      getBoundingClientRect: extra.getBoundingClientRect,
    };
  }

  const strokeCalls = [];
  const canvasEl = makeEl('lcdPixelCanvas', {
    width: 512,
    height: 256,
    getContext: () => ({
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      fillRect: () => {},
      strokeRect: (x, y, w, h) => strokeCalls.push({ x, y, w, h }),
      setLineDash: () => {},
      save: () => {},
      restore: () => {},
    }),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 512, height: 256 }),
  });

  const elements = {
    lcdPixelCanvas: canvasEl,
    lcdStudioStatus: makeEl('lcdStudioStatus'),
    lcdTextOptionsBar: makeEl('lcdTextOptionsBar', { classes: ['hidden'] }),
    lcdSelectOptionsBar: makeEl('lcdSelectOptionsBar', { classes: ['hidden'] }),
    lcdTextInput: makeEl('lcdTextInput', { value: 'HI' }),
    lcdTextScaleSelect: makeEl('lcdTextScaleSelect', { value: '1' }),
    lcdTextModeSelect: makeEl('lcdTextModeSelect', { value: '1' }),
    lcdTextCenterBtn: makeEl('lcdTextCenterBtn'),
    lcdTextCommitBtn: makeEl('lcdTextCommitBtn'),
    lcdTextCancelBtn: makeEl('lcdTextCancelBtn'),
    lcdSelCopyBtn: makeEl('lcdSelCopyBtn'),
    lcdSelCutBtn: makeEl('lcdSelCutBtn'),
    lcdSelPasteBtn: makeEl('lcdSelPasteBtn'),
    lcdSelFlipHBtn: makeEl('lcdSelFlipHBtn'),
    lcdSelFlipVBtn: makeEl('lcdSelFlipVBtn'),
    lcdSelDeleteBtn: makeEl('lcdSelDeleteBtn'),
    lcdSelTransparentToggle: makeEl('lcdSelTransparentToggle', { checked: true }),
    lcdSelCommitBtn: makeEl('lcdSelCommitBtn'),
    lcdSelCancelBtn: makeEl('lcdSelCancelBtn'),
  };

  const selectToolBtn = makeEl('lcdToolSelect', { dataset: { tool: 'select' } });
  const textToolBtn = makeEl('lcdToolText', { dataset: { tool: 'text' } });
  const toolBtns = [selectToolBtn, textToolBtn];

  const origDoc = global.document;
  const origOption = global.Option;
  global.Option = function (text, value) { return { text, value }; };
  global.document = {
    getElementById: (id) => elements[id] || null,
    querySelectorAll: (sel) => (sel === '.lcd-tool-btn' ? toolBtns : []),
  };

  try {
    const ui = new KnexLcdStudioUi({ imageEditorClass: KnexImageEditor });
    ui.init();
    ui.getEditor().clear(0);

    // Switching to Text tool spawns a centered floating text box and draws an overlay box
    await textToolBtn.trigger('click');
    ui.renderCanvas();
    assert.equal(elements.lcdTextOptionsBar.classList.contains('hidden'), false);
    assert.equal(elements.lcdSelectOptionsBar.classList.contains('hidden'), true);
    assert.equal(ui.getEditor().hasFloatingText(), true);
    assert.ok(strokeCalls.length > 0, 'Expected floating text overlay strokeRect');

    // Editing text input updates floating text live; Apply commits it to the frame
    elements.lcdTextInput.value = 'A';
    await elements.lcdTextInput.trigger('input');
    assert.equal(ui.getEditor().floatingText.text, 'A');
    const fx = ui.getEditor().floatingText.x;
    const fy = ui.getEditor().floatingText.y;
    await elements.lcdTextCommitBtn.trigger('click');
    assert.equal(ui.getEditor().hasFloatingText(), false);
    assert.equal(ui.getEditor().getPixel(fx + 1, fy), 1);

    // Select tool copy & paste
    await selectToolBtn.trigger('click');
    assert.equal(elements.lcdSelectOptionsBar.classList.contains('hidden'), false);
    ui.getEditor().setSelectionRect(fx, fy, 5, 7);
    await elements.lcdSelCopyBtn.trigger('click');
    await elements.lcdSelPasteBtn.trigger('click');
    assert.equal(ui.getEditor().hasSelection(), true);
    await elements.lcdSelCommitBtn.trigger('click');
    assert.equal(ui.getEditor().hasSelection(), false);

    // Regression: onCanvasUpdated -> scheduleRender(grid) must still render Select marquee & floating shape overlays
    strokeCalls.length = 0;
    ui.getEditor().startPointerDraw(8, 8);
    ui.getEditor().movePointerDraw(24, 20);
    assert.ok(strokeCalls.length > 0, 'Select marquee must draw strokeRect via onCanvasUpdated -> scheduleRender');
    ui.getEditor().endPointerDraw(24, 20);
    strokeCalls.length = 0;
    ui.renderCanvas(ui.getEditor().getCompositeGrid(), true);
    assert.equal(strokeCalls.length, 0, 'suppressOverlay=true must suppress overlay strokeRect');

    // Shape tool wires floating shape overlay & lcdShapeOptionsBar
    ui.setActiveToolUi('rect');
    strokeCalls.length = 0;
    ui.getEditor().startPointerDraw(10, 10);
    ui.getEditor().movePointerDraw(22, 18);
    ui.getEditor().endPointerDraw(22, 18);
    assert.equal(ui.getEditor().hasFloatingShape(), true);
    assert.ok(strokeCalls.length > 0, 'Floating shape must draw strokeRect via onCanvasUpdated -> scheduleRender');

    // Regression: renderCanvas(null, true) (used during PNG export) must suppress overlays while active
    strokeCalls.length = 0;
    ui.renderCanvas(null, true);
    assert.equal(strokeCalls.length, 0, 'PNG export renderCanvas(null, true) must suppress floating overlays');
  } finally {
    global.document = origDoc;
    global.Option = origOption;
  }
});
