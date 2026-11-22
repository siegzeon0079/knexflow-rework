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

test('styles.css defines 4 WIS Houses primary tokens and data-house selectors', () => {
  assert.ok(stylesContent.includes('--house-amikoob-primary'), 'defines --house-amikoob-primary');
  assert.ok(stylesContent.includes('--house-lita-primary'), 'defines --house-lita-primary');
  assert.ok(stylesContent.includes('--house-reveurs-primary'), 'defines --house-reveurs-primary');
  assert.ok(stylesContent.includes('--house-isibindi-primary'), 'defines --house-isibindi-primary');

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

test('index.html contains themeModeBtn, houseSelectorBar, and all 4 Casas de Valores', () => {
  assert.ok(htmlContent.includes('<body data-house="red">'), 'body defaults to data-house="red"');
  assert.ok(htmlContent.includes('id="themeModeBtn"'), 'contains themeModeBtn in topbar');
  assert.ok(htmlContent.includes('id="houseSelectorBar"'), 'contains houseSelectorBar');
  assert.ok(htmlContent.includes('class="house-selector-bar"'), 'contains house-selector-bar class');
  assert.ok(htmlContent.includes('id="houseChipRed"'), 'contains houseChipRed id');
  assert.ok(htmlContent.includes('id="houseChipWis"'), 'contains houseChipWis id');

  assert.ok(htmlContent.includes('Amikoób'), 'contains Amikoób (Red House)');
  assert.ok(htmlContent.includes('Lì Tā Zhǔ Yì'), 'contains Lì Tā Zhǔ Yì (Green House)');
  assert.ok(htmlContent.includes('Rêveurs'), 'contains Rêveurs (Blue House)');
  assert.ok(htmlContent.includes('Isibindi'), 'contains Isibindi (Yellow House)');
  assert.ok(htmlContent.includes('WIS Lions'), 'contains WIS Lions');

  assert.ok(htmlContent.includes('data-house-color="wis"'), 'contains data-house-color="wis"');
  assert.ok(htmlContent.includes('data-house-color="red"'), 'contains data-house-color="red"');
  assert.ok(htmlContent.includes('data-house-color="green"'), 'contains data-house-color="green"');
  assert.ok(htmlContent.includes('data-house-color="blue"'), 'contains data-house-color="blue"');
  assert.ok(htmlContent.includes('data-house-color="yellow"'), 'contains data-house-color="yellow"');
});

test('viewer.js wires themeModeBtn and houseSelectorBar with localStorage persistence', () => {
  assert.ok(viewerJsContent.includes('themeModeBtn: document.getElementById(\'themeModeBtn\')'), 'binds themeModeBtn in el');
  assert.ok(viewerJsContent.includes('houseSelectorBar: document.getElementById(\'houseSelectorBar\')'), 'binds houseSelectorBar in el');
  assert.ok(viewerJsContent.includes('knexflow.theme'), 'uses localStorage key knexflow.theme');
  assert.ok(viewerJsContent.includes('knexflow.house'), 'uses localStorage key knexflow.house');
  assert.ok(viewerJsContent.includes('document.documentElement.dataset.theme = currentTheme'), 'sets dataset.theme');
  assert.ok(viewerJsContent.includes('document.body.dataset.house = currentHouse'), 'sets body dataset.house');
  assert.ok(viewerJsContent.includes('aria-pressed'), 'manages aria-pressed state on chips');
});
