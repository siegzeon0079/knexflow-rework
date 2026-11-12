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

