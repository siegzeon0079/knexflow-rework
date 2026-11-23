'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Blockly = require('../vendor/blockly/blockly_compressed.js');
const KnexBlocks = require('../js/blocks.js');
const KnexTextProgramming = require('../js/text-programming.js');
const KnexSoundAudition = require('../js/sound-audition.js');

test('KnexSoundAudition.describeBlock extracts descriptors for all 7 sound blocks and ignores others', () => {
  const makeBlock = (type, fields = {}) => ({
    type,
    getFieldValue: (k) => fields[k]
  });

  assert.deepEqual(
    KnexSoundAudition.describeBlock(makeBlock('knex_play_synth', { EFFECT: 'laser', VOLUME: 80 })),
    { kind: 'synth', effect: 'laser', volume: 80, label: 'synth laser' }
  );

  assert.deepEqual(
    KnexSoundAudition.describeBlock(makeBlock('knex_synth_custom', {
      WAVEFORM: 'sawtooth', START_FREQ: 200, END_FREQ: 900, DURATION: 0.4, VOLUME: 75
    })),
    {
      kind: 'synth-custom',
      params: { waveform: 'sawtooth', startFreq: 200, endFreq: 900, duration: 0.4 },
      volume: 75,
      label: 'sawtooth 200→900 Hz'
    }
  );

  assert.deepEqual(
    KnexSoundAudition.describeBlock(makeBlock('knex_play_note', { NOTE: 'E5', DURATION: 0.25, VOLUME: 90 })),
    { kind: 'note', note: 'E5', duration: 0.25, volume: 90, label: 'note E5' }
  );

  assert.deepEqual(
    KnexSoundAudition.describeBlock(makeBlock('knex_tone', { FREQ: 880, DURATION: 0.3, VOLUME: 60 })),
    { kind: 'tone', freq: 880, duration: 0.3, volume: 60, label: 'tone 880 Hz' }
  );

  assert.deepEqual(
    KnexSoundAudition.describeBlock(makeBlock('knex_play_melody', { MELODY: 'tetris', VOLUME: 85 })),
    { kind: 'melody', melody: 'tetris', volume: 85, label: 'melody tetris' }
  );

  assert.deepEqual(
    KnexSoundAudition.describeBlock(makeBlock('knex_audio_cue', { CUE: 'scan', VOLUME: 70 })),
    { kind: 'cue', cue: 'scan', volume: 70, label: 'cue scan' }
  );

  assert.deepEqual(
    KnexSoundAudition.describeBlock(makeBlock('knex_voice_say', { PROMPT: 'obstacle', VOLUME: 95 })),
    { kind: 'voice', prompt: 'obstacle', volume: 95, label: 'voice "obstacle"' }
  );

  for (const ignored of ['knex_motor_run', 'knex_play_sound', 'knex_sound_output', 'knex_stop_sound']) {
    assert.equal(KnexSoundAudition.describeBlock(makeBlock(ignored, {})), null);
  }
});

test('KnexSoundAudition.describeKinexBasicLine parses all 7 KinexBasic sound commands', () => {
  assert.deepEqual(
    KnexSoundAudition.describeKinexBasicLine('  play note C4 0.5s at 30%', KnexTextProgramming),
    { kind: 'note', note: 'C4', duration: 0.5, volume: 30, label: 'note C4' }
  );
  assert.deepEqual(
    KnexSoundAudition.describeKinexBasicLine('play tone 660 Hz for 0.4s at 80%', KnexTextProgramming),
    { kind: 'tone', freq: 660, duration: 0.4, volume: 80, label: 'tone 660 Hz' }
  );
  assert.deepEqual(
    KnexSoundAudition.describeKinexBasicLine('play melody charge at 75%', KnexTextProgramming),
    { kind: 'melody', melody: 'charge', volume: 75, label: 'melody charge' }
  );
  assert.deepEqual(
    KnexSoundAudition.describeKinexBasicLine('play synth powerup at 90%', KnexTextProgramming),
    { kind: 'synth', effect: 'powerup', volume: 90, label: 'synth powerup' }
  );
  assert.deepEqual(
    KnexSoundAudition.describeKinexBasicLine('synth sine from 220 to 880 Hz for 0.5s at 60%', KnexTextProgramming),
    {
      kind: 'synth-custom',
      params: { waveform: 'sine', startFreq: 220, endFreq: 880, duration: 0.5 },
      volume: 60,
      label: 'sine 220→880 Hz'
    }
  );
  assert.deepEqual(
    KnexSoundAudition.describeKinexBasicLine('play cue ready at 85%', KnexTextProgramming),
    { kind: 'cue', cue: 'ready', volume: 85, label: 'cue ready' }
  );
  assert.deepEqual(
    KnexSoundAudition.describeKinexBasicLine('say "complete" at 95%', KnexTextProgramming),
    { kind: 'voice', prompt: 'complete', volume: 95, label: 'voice "complete"' }
  );

  assert.equal(KnexSoundAudition.describeKinexBasicLine('motor A forward 50', KnexTextProgramming), null);
  assert.equal(KnexSoundAudition.describeKinexBasicLine('# play note C4 0.5s', KnexTextProgramming), null);
  assert.equal(KnexSoundAudition.describeKinexBasicLine('', KnexTextProgramming), null);
});

test('KnexSoundAudition playback lifecycle, icon toggle, and non-overlapping abort', async () => {
  const calls = [];
  let pendingResolve = null;
  let pendingSignal = null;

  const mockRuntime = {
    playSynthEffect: async (effect, vol, signal) => { calls.push(['synth', effect, vol, signal]); return true; },
    playCustomSynth: async (params, vol, signal) => { calls.push(['synth-custom', params, vol, signal]); return true; },
    playNote: async (note, dur, vol, signal) => { calls.push(['note', note, dur, vol, signal]); return true; },
    playTone: (freq, dur, vol, signal) => {
      calls.push(['tone', freq, dur, vol, signal]);
      return new Promise((resolve, reject) => {
        pendingResolve = resolve;
        pendingSignal = signal;
        signal.addEventListener('abort', () => reject(new Error('Program stopped.')), { once: true });
      });
    },
    playMelody: async (melody, vol, signal) => { calls.push(['melody', melody, vol, signal]); return true; },
    playAudioCue: async (cue, wait, vol, signal) => { calls.push(['cue', cue, wait, vol, signal]); return true; },
    sayVoicePrompt: async (prompt, wait, vol, signal) => { calls.push(['voice', prompt, wait, vol, signal]); return true; }
  };

  const stateEvents = [];
  const audition = new KnexSoundAudition({
    audioRuntime: mockRuntime,
    onStateChange: (ev) => stateEvents.push(ev)
  });

  // 1. Verify default runtime has no hardware sound hook
  const defaultAudition = new KnexSoundAudition();
  const defaultRuntime = defaultAudition.getAudioRuntime();
  assert.equal(defaultRuntime._onHardwareSound, null);

  // 2. Audition a block and toggle-stop it while active
  const fieldA = { value: KnexSoundAudition.PLAY_ICON_DATA_URI, setValue(v) { this.value = v; } };
  const blockA = {
    id: 'blk_tone_1',
    type: 'knex_tone',
    getFieldValue: (f) => ({ FREQ: 523, DURATION: 1, VOLUME: 80 }[f]),
    getField: (name) => (name === 'AUDITION_BTN' ? fieldA : null)
  };

  const p1 = audition.auditionBlock(blockA);
  assert.equal(audition.isPlaying('blk_tone_1'), true);
  assert.equal(fieldA.value, KnexSoundAudition.STOP_ICON_DATA_URI);

  // Clicking same block again stops it cleanly
  const toggleRes = await audition.auditionBlock(blockA);
  assert.deepEqual(toggleRes, { ok: true, stopped: true });
  assert.equal(pendingSignal.aborted, true);
  assert.equal(fieldA.value, KnexSoundAudition.PLAY_ICON_DATA_URI);
  assert.equal(audition.isPlaying(), false);
  const p1Res = await p1;
  assert.equal(p1Res.aborted, true);

  // 3. Starting block B while block A is playing aborts A and plays B
  const p2 = audition.auditionBlock(blockA);
  assert.equal(fieldA.value, KnexSoundAudition.STOP_ICON_DATA_URI);
  const fieldB = { value: KnexSoundAudition.PLAY_ICON_DATA_URI, setValue(v) { this.value = v; } };
  const blockB = {
    id: 'blk_note_2',
    type: 'knex_play_note',
    getFieldValue: (f) => ({ NOTE: 'A4', DURATION: 0.2, VOLUME: 100 }[f]),
    getField: (name) => (name === 'AUDITION_BTN' ? fieldB : null)
  };
  const resB = await audition.auditionBlock(blockB);
  assert.equal(resB.ok, true);
  assert.equal(fieldA.value, KnexSoundAudition.PLAY_ICON_DATA_URI);
  assert.equal(fieldB.value, KnexSoundAudition.PLAY_ICON_DATA_URI);
  assert.equal(calls.at(-1)[0], 'note');
  assert.equal(calls.at(-1)[1], 'A4');
  await p2;
  assert.ok(stateEvents.some(e => e.playing === true && e.key === 'blk_tone_1'));
  assert.ok(stateEvents.some(e => e.playing === false));
});

test('KnexSoundAudition registers Blockly context menu with flyout and block-type guards', () => {
  const registered = new Map();
  const mockBlockly = {
    ContextMenuRegistry: {
      ScopeType: { BLOCK: 'block' },
      registry: {
        getItem: (id) => registered.get(id) || null,
        register: (item) => registered.set(item.id, item)
      }
    }
  };

  const audition = new KnexSoundAudition();
  assert.equal(audition.registerBlocklyContextMenu(mockBlockly), true);
  assert.equal(audition.registerBlocklyContextMenu(mockBlockly), true);

  const item = registered.get('knex_audition_sound_block');
  assert.ok(item);
  assert.equal(item.preconditionFn({ block: { type: 'knex_play_note', isInFlyout: false } }), 'enabled');
  assert.equal(item.preconditionFn({ block: { type: 'knex_play_note', isInFlyout: true } }), 'hidden');
  assert.equal(item.preconditionFn({ block: { type: 'knex_motor_run', isInFlyout: false } }), 'hidden');
  assert.equal(item.displayText({ block: { id: 'x', type: 'knex_play_note' } }), 'Preview Sound (Web Audio)');
});

test('Real Blockly workspace sound blocks include non-serializable AUDITION_BTN FieldImage', () => {
  KnexBlocks.registerBlocks(Blockly);
  const ws = new Blockly.Workspace();
  Blockly.Events.disable();
  try {
    for (const type of KnexSoundAudition.AUDITIONABLE_BLOCK_TYPES) {
      const blk = ws.newBlock(type);
      const field = blk.getField('AUDITION_BTN');
      assert.ok(field, `Block ${type} should have AUDITION_BTN field`);
      assert.ok(field instanceof Blockly.FieldImage, `AUDITION_BTN on ${type} should be Blockly.FieldImage`);
      assert.equal(field.SERIALIZABLE, false, `AUDITION_BTN on ${type} must not pollute serialized XML`);
    }

    const motorBlk = ws.newBlock('knex_motor_run');
    assert.equal(motorBlk.getField('AUDITION_BTN'), null);
  } finally {
    ws.dispose();
    Blockly.Events.enable();
  }
});
