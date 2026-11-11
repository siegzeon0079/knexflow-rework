const assert = require('node:assert/strict');
const test = require('node:test');
const { KnexAudioSynth, RETRO_PRESETS } = require('../js/audio-synth.js');

test('KnexAudioSynth includes all retro sound presets', () => {
  const expectedPresets = ['jump', 'laser', 'coin', 'alarm', 'siren', 'robot_chirp', 'powerup', 'explosion', 'lion_roar'];
  for (const name of expectedPresets) {
    assert.ok(RETRO_PRESETS[name], `Preset ${name} should exist`);
    assert.ok(RETRO_PRESETS[name].duration > 0, `Duration of ${name} should be > 0`);
    assert.ok(RETRO_PRESETS[name].startFreq > 0, `Start frequency of ${name} should be > 0`);
    assert.ok(RETRO_PRESETS[name].waveform, `Waveform of ${name} should be defined`);
  }
});

test('synthesizePcm produces correct byte length and 16-bit format', () => {
  const preset = RETRO_PRESETS.jump;
  const sampleRate = 8000;
  const pcm = KnexAudioSynth.synthesizePcm(preset, sampleRate);
  const expectedSamples = Math.floor(preset.duration * sampleRate);
  const expectedBytes = expectedSamples * 2;

  assert.equal(pcm.length, expectedBytes);
  assert.ok(pcm instanceof Uint8Array);

  // Verify non-zero data
  let nonZeroCount = 0;
  for (let i = 0; i < pcm.length; i++) {
    if (pcm[i] !== 0) nonZeroCount++;
  }
  assert.ok(nonZeroCount > 0, 'PCM should contain audio data');
});

test('synthesizeWav generates valid standard RIFF WAV header', () => {
  const preset = RETRO_PRESETS.coin;
  const sampleRate = 8000;
  const wav = KnexAudioSynth.synthesizeWav(preset, sampleRate);

  assert.ok(wav instanceof Uint8Array);
  assert.ok(wav.length > 44);

  // Check RIFF header
  const headerStr = String.fromCharCode(...wav.slice(0, 4));
  assert.equal(headerStr, 'RIFF');

  const waveStr = String.fromCharCode(...wav.slice(8, 12));
  assert.equal(waveStr, 'WAVE');

  const fmtStr = String.fromCharCode(...wav.slice(12, 16));
  assert.equal(fmtStr, 'fmt ');

  const dataStr = String.fromCharCode(...wav.slice(36, 40));
  assert.equal(dataStr, 'data');
});

test('wavToDataUri generates valid base64 data URI', () => {
  const wav = KnexAudioSynth.synthesizeWav(RETRO_PRESETS.laser, 8000);
  const uri = KnexAudioSynth.wavToDataUri(wav);

  assert.ok(uri.startsWith('data:audio/wav;base64,'));
  assert.ok(uri.length > 50);
});

test('drawWaveform and drawSpectrogram handle canvas without throwing', () => {
  const calls = [];
  const mockContext = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    shadowColor: '',
    shadowBlur: 0,
    fillRect: (x, y, w, h) => calls.push(['fillRect', x, y, w, h]),
    beginPath: () => calls.push(['beginPath']),
    moveTo: (x, y) => calls.push(['moveTo', x, y]),
    lineTo: (x, y) => calls.push(['lineTo', x, y]),
    stroke: () => calls.push(['stroke']),
    createLinearGradient: () => ({
      addColorStop: () => {}
    })
  };

  const mockCanvas = {
    width: 200,
    height: 100,
    getContext: (type) => (type === '2d' ? mockContext : null)
  };

  const wav = KnexAudioSynth.synthesizeWav(RETRO_PRESETS.alarm, 8000);

  // Draw waveform
  KnexAudioSynth.drawWaveform(mockCanvas, wav);
  assert.ok(calls.some(c => c[0] === 'stroke'), 'Waveform should stroke lines');

  // Draw spectrogram
  KnexAudioSynth.drawSpectrogram(mockCanvas, wav);
  assert.ok(calls.some(c => c[0] === 'fillRect'), 'Spectrogram should draw bars');
});

test('exportSoundBank sends POST request to /api/synth/export', async () => {
  let capturedUrl = null;
  let capturedBody = null;

  global.fetch = async (url, options) => {
    capturedUrl = url;
    capturedBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        success: true,
        filename: 'retro_sfx.knexsound',
        soundBundleBase64: 'UEsDBAoAAAAAA...',
        sizeBytes: 10400,
        assetCount: 6
      })
    };
  };

  const synth = new KnexAudioSynth({ baseUrl: 'http://127.0.0.1:8000' });
  const result = await synth.exportSoundBank(['jump', 'laser'], 'My Custom SFX');

  assert.equal(capturedUrl, 'http://127.0.0.1:8000/api/synth/export');
  assert.equal(capturedBody.name, 'My Custom SFX');
  assert.deepEqual(capturedBody.presets, ['jump', 'laser']);
  assert.equal(result.success, true);
  assert.equal(result.assetCount, 6);
});

test('flashSoundBank sends POST request to /api/synth/flash', async () => {
  let capturedUrl = null;
  let capturedBody = null;

  global.fetch = async (url, options) => {
    capturedUrl = url;
    capturedBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        success: true,
        slot: 3,
        programName: 'My Sound Bank',
        message: 'Successfully flashed'
      })
    };
  };

  const synth = new KnexAudioSynth({ baseUrl: 'http://127.0.0.1:8000' });
  const result = await synth.flashSoundBank(3, ['coin', 'jump'], 'My Sound Bank');

  assert.equal(capturedUrl, 'http://127.0.0.1:8000/api/synth/flash');
  assert.equal(capturedBody.slot, 3);
  assert.equal(capturedBody.name, 'My Sound Bank');
  assert.equal(result.slot, 3);
  assert.equal(result.success, true);
});

test('synthesizeIsd2130 produces valid compressed ISD2130 ADPCM byte stream', () => {
  const isd = KnexAudioSynth.synthesizeIsd2130('coin', 8000, 'fast');
  assert.ok(isd instanceof Uint8Array);
  assert.ok(isd.length > 2);
  assert.equal(isd[0], 0x6C); // SRCode 3 (8000Hz), CompType 12
});

test('buildClientSoundArea compiles full 131072-byte sound area in browser/node', () => {
  const soundArea = KnexAudioSynth.buildClientSoundArea(['jump', 'coin'], 8000, 'fast');
  assert.ok(soundArea.bytes instanceof Uint8Array);
  assert.equal(soundArea.bytes.length, 131072);
  assert.equal(soundArea.soundCount, 2);
  assert.ok(soundArea.usableLength > 34);
  assert.ok(soundArea.usableLength <= 131072);
  assert.ok(typeof soundArea.checksum === 'number');
  assert.equal(soundArea.sounds.length, 2);
});

