'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexSynthStudioUi = require('../js/synth-studio-ui.js');
const { createMockElement } = require('./helpers/mock-dom.js');

function buildMockSynthEnv() {
  const logs = [];
  const downloads = [];
  const played = [];
  const flashed = [];

  class MockAudioSynth {
    static synthesizeWav(params) {
      return new Uint8Array(Math.round((params.duration || 0.16) * 8000));
    }
    static drawWaveform(canvas) {
      canvas._drawnWave = true;
    }
    static drawSpectrogram(canvas) {
      canvas._drawnSpec = true;
    }
    static triggerDownload(bytes, filename, mime) {
      downloads.push({ bytes, filename, mime });
    }
    async play(params) {
      played.push(Object.assign({}, params));
    }
    async exportSoundBank() {
      return {
        filename: 'custom_bank.knexsound',
        sizeBytes: 4,
        assetCount: 2,
        soundBundleBase64: Buffer.from([1, 2, 3, 4]).toString('base64')
      };
    }
    async flashSoundBank(slot) {
      flashed.push(slot);
      return { message: `Slot ${slot} flashed OK.` };
    }
  }

  const presets = {
    jump: {
      name: 'Retro Jump',
      waveform: 'square',
      slideType: 'exponential',
      bitDepth: 8,
      startFreq: 180,
      endFreq: 720,
      duration: 0.2,
      attack: 0.01,
      decay: 0.1,
      sustainLevel: 0.3,
      release: 0.04,
      description: 'Classic platformer jump'
    },
    laser: {
      name: 'Pew Laser',
      waveform: 'sawtooth',
      slideType: 'linear',
      bitDepth: 16,
      startFreq: 900,
      endFreq: 120,
      duration: 0.15,
      attack: 0.005,
      decay: 0.08,
      sustainLevel: 0.1,
      release: 0.02,
      description: 'Sci-fi laser beam'
    }
  };

  return { logs, downloads, played, flashed, MockAudioSynth, presets };
}

test('KnexSynthStudioUi synchronizes form controls, presets, and visualizers', () => {
  const { logs, played, MockAudioSynth, presets } = buildMockSynthEnv();

  const synthStudioBtn = createMockElement('button');
  const synthStudioModal = createMockElement('div');
  synthStudioModal.classList.add('hidden');
  const synthStudioCloseBtn = createMockElement('button');
  const waveCanvas = createMockElement('canvas');
  const specCanvas = createMockElement('canvas');
  const synthPresetDesc = createMockElement('div');
  const waveformSelect = createMockElement('select');
  const startFreqSlider = createMockElement('input');
  const startFreqVal = createMockElement('span');

  const pillJump = createMockElement('button');
  pillJump.setAttribute('data-preset', 'jump');
  const pillLaser = createMockElement('button');
  pillLaser.setAttribute('data-preset', 'laser');

  const ui = new KnexSynthStudioUi({
    audioSynthClass: MockAudioSynth,
    presets,
    callbacks: { onLog: (type, text) => logs.push({ type, text }) },
    elements: {
      synthStudioBtn,
      synthStudioModal,
      synthStudioCloseBtn,
      waveCanvas,
      specCanvas,
      synthPresetDesc,
      waveformSelect,
      startFreqSlider,
      startFreqVal,
      presetPills: [pillJump, pillLaser]
    }
  });

  // Initial sync loaded 'jump' preset and drew canvases
  assert.equal(waveformSelect.value, 'square');
  assert.equal(startFreqVal.textContent, '180 Hz');
  assert.equal(synthPresetDesc.textContent, 'Classic platformer jump');
  assert.equal(waveCanvas._drawnWave, true);
  assert.equal(specCanvas._drawnSpec, true);

  // Toggle modal open and closed
  synthStudioBtn.dispatchEvent({ type: 'click' });
  assert.equal(synthStudioModal.classList.contains('hidden'), false);
  synthStudioCloseBtn.dispatchEvent({ type: 'click' });
  assert.equal(synthStudioModal.classList.contains('hidden'), true);

  // Clicking laser preset pill updates params and plays preview
  pillLaser.dispatchEvent({ type: 'click' });
  assert.equal(ui.currentParams.name, 'Pew Laser');
  assert.equal(waveformSelect.value, 'sawtooth');
  assert.equal(startFreqVal.textContent, '900 Hz');
  assert.equal(played.length, 1);
  assert.equal(played[0].name, 'Pew Laser');

  // Modifying slider updates currentParams and label
  startFreqSlider.value = '440';
  startFreqSlider.dispatchEvent({ type: 'input' });
  assert.equal(ui.currentParams.startFreq, 440);
  assert.equal(startFreqVal.textContent, '440 Hz');
});

test('KnexSynthStudioUi exports WAV, exports .knexsound bundle, and flashes controller slot', async () => {
  const { logs, downloads, flashed, MockAudioSynth, presets } = buildMockSynthEnv();

  const synthStudioModal = createMockElement('div');
  const synthStatusBadge = createMockElement('span');
  const synthExportWavBtn = createMockElement('button');
  const synthExportBankBtn = createMockElement('button');
  const synthFlashBtn = createMockElement('button');
  const synthSlotSelect = createMockElement('select');
  synthSlotSelect.value = '3';

  const ui = new KnexSynthStudioUi({
    audioSynthClass: MockAudioSynth,
    presets,
    callbacks: { onLog: (type, text) => logs.push({ type, text }) },
    elements: {
      synthStudioModal,
      synthStatusBadge,
      synthExportWavBtn,
      synthExportBankBtn,
      synthFlashBtn,
      synthSlotSelect
    }
  });

  // 1. Export WAV
  synthExportWavBtn.dispatchEvent({ type: 'click' });
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].filename, 'retro_jump.wav');
  assert.equal(downloads[0].mime, 'audio/wav');

  // 2. Export .knexsound bank
  await ui.exportSoundBank();
  assert.equal(downloads.length, 2);
  assert.equal(downloads[1].filename, 'custom_bank.knexsound');
  assert.deepEqual(Array.from(downloads[1].bytes), [1, 2, 3, 4]);

  // 3. Flash sound bank to Slot 3
  await ui.flashSoundBank();
  assert.deepEqual(flashed, [3]);
  assert.equal(synthFlashBtn.disabled, false);
  assert.ok(logs.some(l => l.type === 'success' && /Slot 3 flashed OK/.test(l.text)));
});
