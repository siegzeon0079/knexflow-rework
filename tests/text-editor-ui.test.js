const test = require('node:test');
const assert = require('node:assert/strict');

const KnexTextEditorUi = require('../js/text-editor-ui.js');

function createMockElement(initial = {}) {
  const listeners = new Map();
  return {
    value: '',
    innerHTML: '',
    textContent: '',
    scrollTop: 0,
    scrollLeft: 0,
    selectionStart: 0,
    selectionEnd: 0,
    ...initial,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, event) {
      for (const fn of (listeners.get(type) || [])) {
        fn(event);
      }
    },
    dispatchEvent(ev) {
      this.dispatchedEvents = this.dispatchedEvents || [];
      this.dispatchedEvents.push(ev.type);
    },
    focus() {
      this.focused = true;
    },
    setSelectionRange(start, end) {
      this.selectionStart = start;
      this.selectionEnd = end;
    }
  };
}

test('KnexTextEditorUi renders gutter diagnostics, highlights code, and syncs scroll', () => {
  const textEditor = createMockElement({
    value: 'MOTOR A FORWARD 50\nBAD LINE\nWAIT 100',
    scrollTop: 42,
    scrollLeft: 8
  });
  const textCodeGutter = createMockElement();
  const textCodeHighlight = createMockElement();
  const textCodeHighlightInner = createMockElement();

  let capturedErrorLines = null;
  const ui = KnexTextEditorUi.create({
    elements: {
      textEditor,
      textCodeGutter,
      textCodeHighlight,
      textCodeHighlightInner
    },
    getFormatter: () => ({
      lintKinexBasic: () => [
        { line: 2, severity: 'error', message: 'Unknown command' },
        { line: 3, severity: 'warning', message: 'Short delay' }
      ],
      highlightKinexBasic: (src, errorLines) => {
        capturedErrorLines = errorLines;
        return `<pre>${src}</pre>`;
      }
    })
  });

  ui.updateCodeGutter();

  assert.match(textCodeGutter.innerHTML, /data-line="1"/);
  assert.match(textCodeGutter.innerHTML, /gutter-error" data-line="2"/);
  assert.match(textCodeGutter.innerHTML, /gutter-warning" data-line="3"/);
  assert.equal(capturedErrorLines.has(2), true);
  assert.equal(capturedErrorLines.has(3), false);
  assert.equal(textCodeGutter.scrollTop, 42);
  assert.equal(textCodeHighlight.scrollTop, 42);
  assert.equal(textCodeHighlight.scrollLeft, 8);
});

test('KnexTextEditorUi formats code and dispatches input only when changed', () => {
  const textEditor = createMockElement({
    value: 'motor a forward 50',
    selectionStart: 4,
    selectionEnd: 4,
    scrollTop: 10
  });
  const originalEvent = global.Event;
  global.Event = function (type, init) {
    this.type = type;
    this.init = init;
  };

  try {
    const ui = KnexTextEditorUi.create({
      elements: { textEditor },
      getFormatter: () => ({
        formatKinexBasic: (src) => src.toUpperCase()
      })
    });

    const changed = ui.formatEditorCode();
    assert.equal(changed, true);
    assert.equal(textEditor.value, 'MOTOR A FORWARD 50');
    assert.deepEqual(textEditor.dispatchedEvents, ['input']);

    const unchanged = ui.formatEditorCode();
    assert.equal(unchanged, false);
    assert.deepEqual(textEditor.dispatchedEvents, ['input']);
  } finally {
    global.Event = originalEvent;
  }
});

test('KnexTextEditorUi handles compiler errors and clears highlights on null detail', () => {
  const textEditor = createMockElement({
    value: 'MOTOR A FORWARD 50\nWAIT BAD\nSTOP'
  });
  const statuses = [];
  const workspaceCalls = [];
  const workspace = {
    highlightBlock: (id) => workspaceCalls.push(['highlight', id]),
    centerOnBlock: (id) => workspaceCalls.push(['center', id])
  };
  const win = createMockElement();
  const doc = createMockElement();

  const ui = KnexTextEditorUi.create({
    elements: { textEditor },
    window: win,
    document: doc,
    getWorkspace: () => workspace,
    setProgramStatus: (message, tone) => statuses.push({ message, tone }),
    getFormatter: () => ({
      formatKinexBasic: (src) => src.trim()
    })
  });
  ui.bind();

  win.dispatch('knex:compiler-error', {
    detail: { line: 2, blockId: 'blk-42', message: 'Expected numeric duration' }
  });

  assert.deepEqual(statuses[0], {
    message: 'Compile error — Line 2: Expected numeric duration',
    tone: 'error'
  });
  assert.deepEqual(workspaceCalls, [
    ['highlight', 'blk-42'],
    ['center', 'blk-42']
  ]);
  assert.equal(textEditor.focused, true);
  assert.equal(textEditor.selectionStart, 19);
  assert.equal(textEditor.selectionEnd, 27);

  win.dispatch('knex:compiler-error', { detail: null });
  assert.deepEqual(workspaceCalls.at(-1), ['highlight', null]);
});

test('KnexTextEditorUi renders gutter audition button for sound lines and previews current line', () => {
  const prevSoundAudition = global.KnexSoundAudition;
  const KnexSoundAudition = require('../js/sound-audition.js');
  global.KnexSoundAudition = KnexSoundAudition;

  try {
    const textEditor = createMockElement({
      value: 'motor A forward 50\nplay note C4 0.5s\nstop',
      selectionStart: 22,
      selectionEnd: 22
    });
    const textCodeGutter = createMockElement();
    const auditionLineBtn = createMockElement();
    const statuses = [];
    const auditionCalls = [];
    const mockAudition = {
      auditionTextLine(line, opts) {
        auditionCalls.push({ line, opts });
        return Promise.resolve({ ok: true });
      }
    };

    const ui = KnexTextEditorUi.create({
      elements: { textEditor, textCodeGutter, auditionLineBtn },
      setProgramStatus: (message, tone) => statuses.push({ message, tone }),
      getSoundAudition: () => mockAudition
    });

    ui.updateCodeGutter();
    assert.equal(textCodeGutter.innerHTML.includes('data-audition-line="1"'), false);
    assert.equal(textCodeGutter.innerHTML.includes('data-audition-line="2"'), true);

    assert.equal(ui.auditionCurrentLine(), true);
    assert.deepEqual(auditionCalls, [
      { line: 'play note C4 0.5s', opts: { lineNumber: 2, textProgramming: null } }
    ]);

    textEditor.selectionStart = 0;
    assert.equal(ui.auditionCurrentLine(), false);
    assert.equal(statuses.at(-1).tone, 'warning');
  } finally {
    global.KnexSoundAudition = prevSoundAudition;
  }
});
