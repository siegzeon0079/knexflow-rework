import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const cadViewerDir = join(__dirname, '..');

const stylesPath = join(cadViewerDir, 'styles.css');
const htmlPath = join(cadViewerDir, 'index.html');
const viewerJsPath = join(cadViewerDir, 'src', 'viewer.js');

const stylesContent = readFileSync(stylesPath, 'utf-8');
const htmlContent = readFileSync(htmlPath, 'utf-8');
const viewerJsContent = readFileSync(viewerJsPath, 'utf-8');

test('styles.css contains institutional anchors and M3 dark surfaces', () => {
  assert.ok(stylesContent.includes('--wis-royal-blue: #294a99'), 'defines --wis-royal-blue');
  assert.ok(stylesContent.includes('--wis-lion-gold: #ffdc0e'), 'defines --wis-lion-gold');
  assert.ok(stylesContent.includes('--md-sys-color-background: #0b101b'), 'defines M3 dark background');
  assert.ok(stylesContent.includes('--md-sys-color-surface: #0f1624'), 'defines M3 dark surface');
  assert.ok(stylesContent.includes('--md-sys-color-surface-container: #182338'), 'defines M3 dark surface container');
  assert.ok(stylesContent.includes('--md-sys-color-surface-container-lowest: #080c15'), 'defines lowest container');
  assert.ok(stylesContent.includes('--md-sys-color-surface-container-low: #131c2e'), 'defines low container');
  assert.ok(stylesContent.includes('--md-sys-color-surface-container-high: #1f2d47'), 'defines high container');
  assert.ok(stylesContent.includes('--md-sys-color-surface-container-highest: #283856'), 'defines highest container');
  assert.ok(stylesContent.includes('--md-sys-color-on-surface: #e4e9f4'), 'defines on-surface');
  assert.ok(stylesContent.includes('--md-sys-color-on-surface-variant: #9aa8c2'), 'defines on-surface-variant');
  assert.ok(stylesContent.includes('--md-sys-color-outline: #4b5c7b'), 'defines outline');
  assert.ok(stylesContent.includes('--md-sys-color-outline-variant: #29364f'), 'defines outline-variant');
  assert.ok(stylesContent.includes('--md-sys-color-error: #ff545d'), 'defines error token');
  assert.ok(stylesContent.includes('--md-sys-color-success: #2ad178'), 'defines success token');
});

test('styles.css contains M3 light surfaces under [data-theme="light"]', () => {
  assert.ok(stylesContent.includes(':root[data-theme="light"]'), 'defines light root selector');
  assert.ok(stylesContent.includes('--md-sys-color-background: #f4f6fb'), 'defines M3 light background');
  assert.ok(stylesContent.includes('--md-sys-color-surface: #ffffff'), 'defines M3 light surface');
  assert.ok(stylesContent.includes('--md-sys-color-surface-container: #eaedf5'), 'defines M3 light surface container');
  assert.ok(stylesContent.includes('--md-sys-color-on-surface: #171c26'), 'defines M3 light on-surface');
  assert.ok(stylesContent.includes('--md-sys-color-error: #ba1a22'), 'defines M3 light error');
  assert.ok(stylesContent.includes('--md-sys-color-success: #0d7a3e'), 'defines M3 light success');
});

test('styles.css defines 4 accent color primary tokens and data-house selectors', () => {
  assert.ok(stylesContent.includes('--house-red-primary'), 'defines --house-red-primary');
  assert.ok(stylesContent.includes('--house-green-primary'), 'defines --house-green-primary');
  assert.ok(stylesContent.includes('--house-blue-primary'), 'defines --house-blue-primary');
  assert.ok(stylesContent.includes('--house-yellow-primary'), 'defines --house-yellow-primary');

  assert.ok(stylesContent.includes('body[data-house="wis"]'), 'defines body[data-house="wis"]');
  assert.ok(stylesContent.includes('body[data-house="red"]'), 'defines body[data-house="red"]');
  assert.ok(stylesContent.includes('body[data-house="green"]'), 'defines body[data-house="green"]');
  assert.ok(stylesContent.includes('body[data-house="blue"]'), 'defines body[data-house="blue"]');
  assert.ok(stylesContent.includes('body[data-house="yellow"]'), 'defines body[data-house="yellow"]');
});

test('styles.css contains house-selector-bar and light theme surface overrides', () => {
  assert.ok(stylesContent.includes('border-top: 3px solid var(--wis-royal-blue)'), 'topbar defines 3px royal blue top border');
  assert.ok(stylesContent.includes('.sidebar .card'), 'defines .sidebar .card');
  assert.ok(stylesContent.includes('border-top: 3px solid var(--md-sys-color-primary)'), 'sidebar card defines 3px primary top border');
  assert.ok(stylesContent.includes('border-radius: 9999px'), 'defines pill controls');
  assert.ok(stylesContent.includes('accent-color: var(--md-sys-color-primary)'), 'defines range accent-color');
  assert.ok(stylesContent.includes('.house-selector-bar'), 'defines .house-selector-bar');
  assert.ok(stylesContent.includes('.house-chip'), 'defines .house-chip');
  assert.ok(stylesContent.includes('.house-chip[data-house-color="red"].active'), 'defines red house chip active tokens');
  assert.ok(stylesContent.includes('[data-theme="light"] .viewport-wrap'), 'overrides viewport-wrap for light mode');
  assert.ok(stylesContent.includes('[data-theme="light"] .viewport-hud'), 'overrides viewport-hud for light mode');
  assert.ok(stylesContent.includes('[data-theme="light"] .drop-overlay'), 'overrides drop-overlay for light mode');
  assert.ok(stylesContent.includes('[data-theme="light"] .modal-backdrop'), 'overrides modal-backdrop for light mode');
  assert.ok(stylesContent.includes('[data-theme="light"] .modal-dialog'), 'overrides modal-dialog for light mode');
  assert.ok(stylesContent.includes('[data-theme="light"] .btn-danger'), 'overrides btn-danger for light mode');
  assert.ok(stylesContent.includes('[data-theme="light"] .badge'), 'overrides badge for light mode');
});

test('index.html contains themeModeBtn without unneeded houseSelectorBar and defaults to WIS Blue', () => {
  assert.ok(htmlContent.includes('<body data-house="blue">'), 'body defaults to data-house="blue"');
  assert.ok(htmlContent.includes('id="themeModeBtn"'), 'contains themeModeBtn in topbar');
  assert.equal(htmlContent.includes('id="houseSelectorBar"'), false, 'omits unneeded houseSelectorBar from CAD Viewer');
});

test('viewer.js wires themeModeBtn with localStorage persistence', () => {
  assert.ok(viewerJsContent.includes('themeModeBtn: document.getElementById(\'themeModeBtn\')'), 'binds themeModeBtn in el');
  assert.ok(viewerJsContent.includes('knexflow.theme'), 'uses localStorage key knexflow.theme');
  assert.ok(viewerJsContent.includes('document.documentElement.dataset.theme = currentTheme'), 'sets dataset.theme');
  assert.ok(viewerJsContent.includes('document.body.dataset.house = currentHouse'), 'sets body dataset.house');
});

test('viewer.js renders HUD summary safely via textContent without innerHTML interpolation', () => {
  assert.equal(viewerJsContent.includes('el.hud.innerHTML'), false, 'never assigns activeModel.name via el.hud.innerHTML');
  assert.ok(viewerJsContent.includes('function renderHudSummary('), 'defines renderHudSummary helper');
  assert.ok(viewerJsContent.includes('titleEl.textContent = modelName || \'Untitled\''), 'sets model name via textContent');
  assert.ok(viewerJsContent.includes('document.createTextNode('), 'appends summary stats via createTextNode');
});
