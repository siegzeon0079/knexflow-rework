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
