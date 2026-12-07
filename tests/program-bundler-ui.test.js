const test = require('node:test');
const assert = require('node:assert/strict');

const KnexProgramBundlerUi = require('../js/program-bundler-ui.js');
const KnexProjectBundler = require('../js/project-bundler.js');
const KnexProgramLibraryBackup = require('../js/program-library-backup.js');

function createHarness(overrides = {}) {
  const savedFiles = [];
  const statuses = [];
  const savedPrograms = [];
  const editorStates = [];
  let restoredPrograms = null;
  let refreshedQuery = null;

  let currentState = overrides.initialState || {
    name: 'My Robot: Test',
    editorMode: 'text',
    text: 'MOTOR A FORWARD 50\nWAIT 1000',
    blocklyXml: '<xml xmlns="https://developers.google.com/blockly/xml"></xml>',
    slot: 1
  };

  const ui = KnexProgramBundlerUi.create({
    elements: overrides.elements || {},
    document: overrides.document || null,
    window: overrides.window || {},
    getBundler: () => KnexProjectBundler,
    getLibraryBackup: () => KnexProgramLibraryBackup,
    getTextProgramming: () => overrides.textProgramming || null,
    getBlockly: () => overrides.blockly || {
      Xml: { domToText: (dom) => dom.raw || '<xml></xml>' },
      utils: { xml: { textToDom: (xml) => ({ raw: xml }) } }
    },
    getEditorState: () => currentState,
    setEditorState: (next) => {
      editorStates.push(next);
      currentState = { ...currentState, ...next };
    },
    saveProgram: (name, xml, overwrite, text) => {
      savedPrograms.push({ name, xml, overwrite, text });
      return overrides.saveProgramResult !== undefined ? overrides.saveProgramResult : true;
    },
    refreshSavedPrograms: (query) => {
      refreshedQuery = query;
    },
    setProgramStatus: (message, tone) => {
      statuses.push({ message, tone });
    },
    validateProgramXml: overrides.validateProgramXml || ((xml) => ({ raw: xml })),
    readSavedPrograms: () => overrides.existingPrograms || [
      { name: 'SavedOne', xml: '<xml></xml>', sourceText: 'WAIT 500', updatedAt: '2026-11-13T00:00:00.000Z' }
    ],
    restorePrograms: (programs) => {
      restoredPrograms = programs;
    },
    workspaceXmlToText: overrides.workspaceXmlToText || (() => 'WAIT 500'),
    hasExecutableCode: overrides.hasExecutableCode || ((src) => Boolean(src && src.trim())),
    confirm: overrides.confirm || (() => true),
    saveFile: async (fileName, content, mimeType) => {
      savedFiles.push({ fileName, content, mimeType });
      return { saved: true, method: 'mock', fileName };
    }
  });

  return {
    ui,
    savedFiles,
    statuses,
    savedPrograms,
    editorStates,
    getRestoredPrograms: () => restoredPrograms,
    getRefreshedQuery: () => refreshedQuery
  };
}

test('KnexProgramBundlerUi exports .knexproj with sanitized filename and metadata', async () => {
  const h = createHarness();
  const bundle = await h.ui.exportProject();

  assert.ok(bundle);
  assert.equal(h.savedFiles.length, 1);
  assert.equal(h.savedFiles[0].fileName, 'My Robot- Test.knexproj');
  assert.equal(h.savedFiles[0].mimeType, 'application/json');

  const parsed = JSON.parse(h.savedFiles[0].content);
  assert.equal(parsed.metadata.name, 'My Robot: Test');
  assert.equal(parsed.metadata.targetSlot, 1);
  assert.equal(parsed.program.editorMode, 'text');
  assert.equal(parsed.program.kinexbasic, 'MOTOR A FORWARD 50\nWAIT 1000');
  assert.deepEqual(h.statuses.at(-1), {
    message: 'Exported project "My Robot- Test.knexproj".',
    tone: 'success'
  });
});

test('KnexProgramBundlerUi imports .knexproj file and restores editor state', async () => {
  const h = createHarness();
  const bundle = KnexProjectBundler.createProjectBundle({
    metadata: { name: 'Slalom Bot', targetSlot: 2, targetDevice: 'KNEX-ControlBox-PIC16F1527' },
    program: { editorMode: 'text', kinexbasic: 'WAIT 250', blocklyXml: '<xml id="b"></xml>' },
    assets: { lcdFrames: [], audioTracks: [] }
  });

  const ok = await h.ui.importProjectFromFile({
    name: 'slalom.knexproj',
    text: async () => JSON.stringify(bundle)
  });

  assert.equal(ok, true);
  assert.equal(h.savedPrograms.length, 1);
  assert.equal(h.savedPrograms[0].name, 'Slalom Bot');
  assert.equal(h.savedPrograms[0].text, 'WAIT 250');
  assert.equal(h.editorStates.length, 1);
  assert.equal(h.editorStates[0].editorMode, 'text');
  assert.equal(h.editorStates[0].dispatchTextInput, true);
  assert.deepEqual(h.statuses.at(-1), {
    message: 'Opened project "Slalom Bot.knexproj" successfully.',
    tone: 'success'
  });
});

test('KnexProgramBundlerUi.extractLcdFrames exports only non-empty frames', async () => {
  const KnexImageEditor = require('../js/image-editor.js');
  const prevGlobal = global.KnexImageEditor;
  global.KnexImageEditor = KnexImageEditor;
  try {
    const editor = new KnexImageEditor({ preset: 'blank' });
    editor.setActiveFrame(2);
    editor.setPixel(0, 0, 1);

    const h = KnexProgramBundlerUi.create({
      getBundler: () => KnexProjectBundler,
      getEditorState: () => ({ name: 'LcdCheck', editorMode: 'text', text: 'wait 1', blocklyXml: '', slot: 0 }),
      setEditorState: () => {},
      saveProgram: () => true,
      refreshSavedPrograms: () => {},
      setProgramStatus: () => {},
      validateProgramXml: () => ({}),
      readSavedPrograms: () => [],
      restorePrograms: () => {},
      getLcdStudioUi: () => ({ getEditor: () => editor }),
      saveFile: async () => ({ saved: true }),
    });

    const bundle = await h.exportProject();
    assert.equal(bundle.assets.lcdFrames.length, 1);
    assert.equal(bundle.assets.lcdFrames[0].frame, 2);
  } finally {
    global.KnexImageEditor = prevGlobal;
  }
});

test('KnexProgramBundlerUi exports and imports .xml programs with fallback to Blocks mode', async () => {
  const hExport = createHarness();
  const exported = await hExport.ui.exportProgramXml();
  assert.equal(exported, true);
  assert.equal(hExport.savedFiles[0].fileName, 'My Robot- Test.xml');
  assert.equal(hExport.savedFiles[0].mimeType, 'application/xml');

  const hImportFallback = createHarness({
    initialState: { name: '', editorMode: 'blocks', text: '', blocklyXml: '', slot: 0 },
    workspaceXmlToText: () => {
      throw new Error('unsupported block');
    }
  });

  const imported = await hImportFallback.ui.importProgramFromFile({
    name: 'LegacyBlocks.xml',
    text: async () => '<xml><block type="custom"/></xml>'
  });

  assert.equal(imported, true);
  assert.equal(hImportFallback.savedPrograms[0].name, 'LegacyBlocks');
  assert.equal(hImportFallback.editorStates[0].editorMode, 'blocks');
  assert.equal(hImportFallback.editorStates[0].clearText, true);
  assert.equal(hImportFallback.statuses.at(-1).tone, 'warning');
});

test('KnexProgramBundlerUi backs up and restores program library with size and cancel guards', async () => {
  const h = createHarness();
  const backup = await h.ui.backupLibrary();
  assert.ok(backup);
  assert.equal(h.savedFiles[0].mimeType, 'application/json');
  assert.match(h.savedFiles[0].fileName, /^knexflow-library-\d{4}-\d{2}-\d{2}\.json$/);
  assert.equal(h.statuses.at(-1).tone, 'success');

  const oversized = await h.ui.restoreLibraryFromFile({
    name: 'huge.json',
    size: 11 * 1024 * 1024,
    text: async () => '{}'
  });
  assert.equal(oversized, false);
  assert.match(h.statuses.at(-1).message, /smaller than 10 MB/);

  const cancelledHarness = createHarness({ confirm: () => false });
  const cancelled = await cancelledHarness.ui.restoreLibraryFromFile({
    name: 'backup.json',
    size: 200,
    text: async () => h.savedFiles[0].content
  });
  assert.equal(cancelled, false);
  assert.equal(cancelledHarness.getRestoredPrograms(), null);

  const restored = await h.ui.restoreLibraryFromFile({
    name: 'backup.json',
    size: 200,
    text: async () => h.savedFiles[0].content
  });
  assert.equal(restored, true);
  assert.equal(h.getRestoredPrograms().length, 1);
  assert.equal(h.getRefreshedQuery(), '');
  assert.equal(h.statuses.at(-1).tone, 'success');
});
