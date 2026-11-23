'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexWebAudioRuntime = require('../js/web-audio-runtime.js');

test('KnexWebAudioRuntime exports and constants', () => {
  assert.equal(typeof KnexWebAudioRuntime, 'function');
  assert.ok(KnexWebAudioRuntime.NOTE_MAP);
  assert.equal(KnexWebAudioRuntime.getNoteFrequency('A4'), 440.0);
  assert.equal(KnexWebAudioRuntime.getNoteFrequency('C4'), 261.63);
  assert.equal(KnexWebAudioRuntime.getNoteFrequency('REST'), 0);
  assert.equal(KnexWebAudioRuntime.getNoteFrequency(880), 880);

  const seq = KnexWebAudioRuntime.getMelody('lion_fanfare');
  assert.ok(Array.isArray(seq));
  assert.ok(seq.length > 5);

  const expectedMelodies = [
    'lion_fanfare', 'fanfare', 'star_wars', 'imperial_march', 'tetris',
    'mario', 'pacman', 'beethoven', 'siren', 'charge', 'oiia_oiia',
    'zelda_secret', 'megalovania', 'pink_panther', 'happy_birthday', 'axel_f'
  ];
  for (const m of expectedMelodies) {
    const melodySeq = KnexWebAudioRuntime.getMelody(m);
    assert.ok(Array.isArray(melodySeq), `Melody ${m} should be an array`);
    assert.ok(melodySeq.length > 0, `Melody ${m} should contain notes`);
  }
});

test('KnexWebAudioRuntime note playback timing and abortion', async () => {
  const runtime = new KnexWebAudioRuntime();

  // Play a very short note (10ms)
  const start = Date.now();
  await runtime.playNote('REST', 0.01);
  const elapsed = Date.now() - start;
  assert.ok(elapsed >= 8, `Elapsed ${elapsed}ms should be at least 8ms`);

  // Test cancellation signal
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 10);

  await assert.rejects(
    async () => {
      await runtime.playNote('C4', 0.5, controller.signal);
    },
    /Program stopped/
  );
});

test('KnexWebAudioRuntime melody playback and cancellation', async () => {
  const runtime = new KnexWebAudioRuntime();
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 15);

  await assert.rejects(
    async () => {
      await runtime.playMelody('charge', controller.signal);
    },
    /Program stopped/
  );
});

test('KnexWebAudioRuntime playAudioCue and sayVoicePrompt execution and cancellation', async () => {
  const runtime = new KnexWebAudioRuntime();

  // Test graceful execution without audio context in Node.js
  const cueRes = await runtime.playAudioCue('ready', true, 100);
  assert.equal(cueRes, true);

  const voiceRes = await runtime.sayVoicePrompt('ready', true, 100);
  assert.equal(voiceRes, true);

  // Test cancellation signal
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    async () => {
      await runtime.playAudioCue('ready', true, 100, controller.signal);
    },
    /Program stopped/
  );

  await assert.rejects(
    async () => {
      await runtime.sayVoicePrompt('ready', true, 100, controller.signal);
    },
    /Program stopped/
  );
});

test('KnexWebAudioRuntime supports webkitAudioContext, suspended/interrupted resume, and user-gesture unlock', async () => {
  let resumeCalls = 0;
  class MockWebkitAudioContext {
    constructor() {
      this.state = 'suspended';
    }
    async resume() {
      resumeCalls++;
      this.state = 'running';
    }
  }

  const mockWin = { webkitAudioContext: MockWebkitAudioContext };
  const runtime = new KnexWebAudioRuntime({ window: mockWin });

  const ctx = runtime.getAudioContext();
  assert.ok(ctx instanceof MockWebkitAudioContext);
  assert.equal(mockWin._knexAudioCtx, ctx);

  // Resume from 'suspended'
  await runtime.ensureAudioUnlocked();
  assert.equal(resumeCalls, 1);
  assert.equal(ctx.state, 'running');

  // Resume from Safari/iPadOS 'interrupted' state
  ctx.state = 'interrupted';
  await runtime.ensureAudioUnlocked();
  assert.equal(resumeCalls, 2);
  assert.equal(ctx.state, 'running');

  // bindUserGestureUnlock attaches one-shot listeners and cleans up on first gesture
  ctx.state = 'suspended';
  const listeners = new Map();
  const mockDoc = {
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    removeEventListener(type, fn) {
      if (listeners.get(type) === fn) listeners.delete(type);
    }
  };

  runtime.bindUserGestureUnlock(mockDoc);
  assert.deepEqual([...listeners.keys()].sort(), ['keydown', 'pointerdown', 'touchstart']);

  // Trigger first gesture
  listeners.get('touchstart')();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(listeners.size, 0);
  assert.equal(resumeCalls, 3);
  assert.equal(ctx.state, 'running');
});

test('KnexWebAudioRuntime playAudioCue & sayVoicePrompt synthesize PCM and playTone stops oscillator on abort', async () => {
  const KnexAudioCues = require('../js/audio-cues.js');
  global.KnexAudioCues = KnexAudioCues;

  let bufferSourcesStarted = 0;
  let oscStopped = 0;
  const mockAudioCtx = {
    state: 'running',
    currentTime: 0,
    destination: {},
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length);
      return {
        length,
        sampleRate,
        getChannelData: () => data
      };
    },
    createBufferSource() {
      return {
        buffer: null,
        connect() {},
        start() { bufferSourcesStarted++; },
        stop() {}
      };
    },
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {}
        },
        connect() {}
      };
    },
    createOscillator() {
      return {
        type: 'triangle',
        frequency: { setValueAtTime() {} },
        connect() {},
        start() {},
        stop() { oscStopped++; }
      };
    }
  };

  try {
    const runtime = new KnexWebAudioRuntime({ audioContext: mockAudioCtx });
    await runtime.playAudioCue('ready', false, 80);
    await runtime.sayVoicePrompt('obstacle', false, 90);
    assert.equal(bufferSourcesStarted, 2);

    const controller = new AbortController();
    setTimeout(() => controller.abort(), 10);
    await assert.rejects(
      async () => runtime.playTone(440, 1.0, 100, controller.signal),
      /Program stopped/
    );
    assert.ok(oscStopped >= 1, 'osc.stop() should be called when playTone is aborted');
  } finally {
    delete global.KnexAudioCues;
  }
});

