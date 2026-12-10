/**
 * Pure-JavaScript Blockly XML -> K'NEX Control Box Bytecode Compiler.
 *
 * Enables 100% offline on-device compilation on Android WebView and WebHID
 * browsers without requiring a Python backend. Coexists with the Python
 * compiler (used by Tauri desktop and `knexflow studio`).
 */
(function (root) {
  'use strict';

  const irModule = (typeof KnexBytecodeIr !== 'undefined')
    ? KnexBytecodeIr
    : (typeof require === 'function' ? require('./bytecode-ir.js') : null);
  if (!irModule) {
    throw new Error('KnexBytecodeIr (bytecode-ir.js) must be loaded before KnexBytecodeCompiler.');
  }

  const {
    Opcode,
    PROGRAM_HEADER_LENGTH,
    CONTROL_PROGRAM_CAPACITY,
    IMAGE_AREA_CAPACITY,
    SOUND_AREA_CAPACITY,
    MAX_COMPILER_NAME_LENGTH,
    CMP_MAP,
    parseXmlTree,
    childElements,
    fieldValue,
    firstStatementBlock,
    makeBlockNode,
    iterBlocks,
    u16Be,
    encodeUtf16Be,
    bytesToBase64,
    Label,
    Instruction,
    ProgramIR,
    assembleIR,
    compileExpression,
    compileSimpleNumber,
    parseCondition,
  } = irModule;

  // ---------------------------------------------------------------------------
  // Offline Audio / ISD2130 Synthesis & Sound Area Packing
  // ---------------------------------------------------------------------------

  const FALLBACK_AUDIO_SAMPLE_RATE = 5333;
  const AUDIO_SAMPLE_RATE = 8000;
  const HIGH_QUALITY_AUDIO_SAMPLE_RATE = 16000;
  const NOTE_FREQS = Object.freeze({
    C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.00, A3: 220.00, B3: 246.94,
    C4: 261.63, 'C#4': 277.18, DB4: 277.18, D4: 293.66, 'D#4': 311.13, EB4: 311.13,
    E4: 329.63, F4: 349.23, 'F#4': 369.99, GB4: 369.99, G4: 392.00, 'G#4': 415.30,
    AB4: 415.30, A4: 440.00, 'A#4': 466.16, BB4: 466.16, B4: 493.88,
    C5: 523.25, 'C#5': 554.37, DB5: 554.37, D5: 587.33, 'D#5': 622.25, EB5: 622.25,
    E5: 659.25, F5: 698.46, 'F#5': 739.99, GB5: 739.99, G5: 783.99, 'G#5': 830.61,
    AB5: 830.61, A5: 880.00, 'A#5': 932.33, BB5: 932.33, B5: 987.77,
    C6: 1046.50, 'C#6': 1108.73, D6: 1174.66, E6: 1318.51, F6: 1396.91, G6: 1567.98,
    REST: 0, SILENT: 0, P: 0, R: 0,
  });

  const MELODY_PRESETS = Object.freeze({
    lion_fanfare: [['C4', 0.2], ['E4', 0.2], ['G4', 0.2], ['C5', 0.5], ['G4', 0.2], ['C5', 0.2], ['E5', 0.5], ['D5', 0.2], ['C5', 0.2], ['D5', 0.2], ['C5', 0.7]],
    lion_roar: [['G3', 0.15], ['F3', 0.2], ['E3', 0.25], ['D3', 0.35], ['C3', 0.45]],
    fanfare: [['G4', 0.12], ['G4', 0.12], ['G4', 0.12], ['C5', 0.5], ['G4', 0.2], ['C5', 0.2], ['E5', 0.5], ['C5', 0.2], ['E5', 0.2], ['G5', 0.7]],
    star_wars: [['D4', 0.3], ['D4', 0.3], ['D4', 0.3], ['G4', 0.7], ['D5', 0.7], ['C5', 0.2], ['B4', 0.2], ['A4', 0.2], ['G5', 0.7], ['D5', 0.4]],
    imperial_march: [['E4', 0.4], ['E4', 0.4], ['E4', 0.4], ['C4', 0.25], ['G4', 0.15], ['E4', 0.4], ['C4', 0.25], ['G4', 0.15], ['E4', 0.7]],
    tetris: [['E5', 0.3], ['B4', 0.15], ['C5', 0.15], ['D5', 0.3], ['C5', 0.15], ['B4', 0.15], ['A4', 0.3], ['A4', 0.15], ['C5', 0.15], ['E5', 0.3], ['D5', 0.15], ['C5', 0.15], ['B4', 0.45]],
    mario: [['E5', 0.12], ['E5', 0.12], ['REST', 0.12], ['E5', 0.12], ['REST', 0.12], ['C5', 0.12], ['E5', 0.25], ['G5', 0.4], ['REST', 0.15], ['G4', 0.4]],
    pacman: [['B4', 0.12], ['B5', 0.12], ['F#5', 0.12], ['D#5', 0.12], ['B5', 0.18], ['F#5', 0.12], ['D#5', 0.18], ['C5', 0.12], ['C6', 0.12], ['G5', 0.12], ['E5', 0.12], ['C6', 0.18]],
    beethoven: [['E4', 0.25], ['E4', 0.25], ['F4', 0.25], ['G4', 0.25], ['G4', 0.25], ['F4', 0.25], ['E4', 0.25], ['D4', 0.25], ['C4', 0.25], ['C4', 0.25], ['D4', 0.25], ['E4', 0.25], ['E4', 0.35], ['D4', 0.12], ['D4', 0.5]],
    siren: [['C5', 0.2], ['G5', 0.2], ['C5', 0.2], ['G5', 0.2], ['C5', 0.2], ['G5', 0.2]],
    charge: [['G4', 0.12], ['C5', 0.12], ['E5', 0.12], ['G5', 0.25], ['E5', 0.12], ['G5', 0.5]],
    oiia_oiia: [['E4', 0.12], ['E4', 0.12], ['E4', 0.12], ['F4', 0.2], ['E4', 0.2], ['D4', 0.2], ['D4', 0.2], ['E4', 0.12], ['E4', 0.12], ['E4', 0.12], ['F4', 0.2], ['E4', 0.4]],
    zelda_secret: [['G5', 0.11], ['F#5', 0.11], ['D#5', 0.11], ['A4', 0.11], ['G#4', 0.11], ['E5', 0.11], ['G#5', 0.11], ['C6', 0.6]],
    megalovania: [['D4', 0.12], ['D4', 0.12], ['D5', 0.12], ['A4', 0.24], ['G#4', 0.24], ['G4', 0.24], ['F4', 0.24], ['D4', 0.12], ['F4', 0.12], ['G4', 0.12]],
    pink_panther: [['D#4', 0.12], ['E4', 0.12], ['REST', 0.1], ['F#4', 0.12], ['G4', 0.12], ['REST', 0.1], ['D#4', 0.12], ['E4', 0.12], ['F#4', 0.12], ['G4', 0.12], ['C5', 0.12], ['B4', 0.12], ['D#4', 0.12], ['E4', 0.12], ['B4', 0.15], ['A#4', 0.6]],
    happy_birthday: [['D4', 0.2], ['D4', 0.2], ['E4', 0.4], ['D4', 0.4], ['G4', 0.4], ['F#4', 0.7], ['D4', 0.2], ['D4', 0.2], ['E4', 0.4], ['D4', 0.4], ['A4', 0.4], ['G4', 0.7], ['D4', 0.2], ['D4', 0.2], ['D5', 0.4], ['B4', 0.4], ['G4', 0.4], ['F#4', 0.4], ['E4', 0.4], ['C5', 0.2], ['C5', 0.2], ['B4', 0.4], ['G4', 0.4], ['A4', 0.4], ['G4', 0.7]],
    axel_f: [['F#4', 0.12], ['A4', 0.24], ['F#4', 0.12], ['F#4', 0.12], ['B4', 0.12], ['F#4', 0.12], ['E4', 0.12], ['F#4', 0.12], ['C#5', 0.24], ['F#4', 0.12], ['F#4', 0.12], ['D5', 0.12], ['C#5', 0.12], ['A4', 0.12], ['F#4', 0.12], ['C#5', 0.12], ['F#5', 0.12], ['F#4', 0.12], ['E4', 0.12], ['E4', 0.12], ['C#4', 0.12], ['G#4', 0.12], ['F#4', 0.5]],
  });

  const SYNTH_PRESETS = Object.freeze({
    beep: { startFreq: 880, endFreq: 880, duration: 0.18, waveform: 'square' },
    jump: { startFreq: 220, endFreq: 880, duration: 0.22, waveform: 'square' },
    chirp: { startFreq: 600, endFreq: 1400, duration: 0.15, waveform: 'sine' },
    robot_chirp: { startFreq: 600, endFreq: 1400, duration: 0.16, waveform: 'sine' },
    coin: { startFreq: 988, endFreq: 1319, duration: 0.25, waveform: 'square' },
    laser: { startFreq: 1400, endFreq: 260, duration: 0.22, waveform: 'sawtooth' },
    powerup: { startFreq: 330, endFreq: 990, duration: 0.35, waveform: 'square' },
    alarm: { startFreq: 950, endFreq: 480, duration: 0.32, waveform: 'square' },
    alert: { startFreq: 950, endFreq: 480, duration: 0.28, waveform: 'square' },
    siren: { startFreq: 520, endFreq: 1040, duration: 0.45, waveform: 'sine' },
    explosion: { startFreq: 320, endFreq: 65, duration: 0.45, waveform: 'noise' },
    hit: { startFreq: 260, endFreq: 70, duration: 0.14, waveform: 'noise' },
    lion_roar: { startFreq: 196, endFreq: 110, duration: 0.65, waveform: 'sawtooth' },
    click: { startFreq: 1200, endFreq: 400, duration: 0.06, waveform: 'triangle' },
  });

  function getProtocolEngine() {
    if (typeof KnexProtocolEngine !== 'undefined' && typeof KnexProtocolEngine.buildSoundArea === 'function') {
      return KnexProtocolEngine;
    }
    if (typeof require === 'function') {
      try {
        const mod = require('./protocol-knex.js');
        if (mod && typeof mod.buildSoundArea === 'function') return mod;
      } catch (_) {}
    }
    return null;
  }

  function getAudioCues() {
    if (typeof KnexAudioCues !== 'undefined' && typeof KnexAudioCues.synthesizeCuePcm === 'function') {
      return KnexAudioCues;
    }
    if (typeof require === 'function') {
      try {
        const mod = require('./audio-cues.js');
        if (mod && typeof mod.synthesizeCuePcm === 'function') return mod;
      } catch (_) {}
    }
    return null;
  }

  function getIsd2130Encoder() {
    if (typeof KnexISD2130 !== 'undefined' && typeof KnexISD2130.isd2130Encode === 'function') {
      return KnexISD2130;
    }
    if (typeof require === 'function') {
      try {
        return require('./isd2130-encoder.js');
      } catch (_) {}
    }
    return null;
  }

  function synthesizeSegmentPcm(startFreq, endFreq, durationSec, waveform = 'square', sampleRate = AUDIO_SAMPLE_RATE) {
    const rate = Number(sampleRate) || AUDIO_SAMPLE_RATE;
    const numSamples = Math.max(64, Math.min(rate * 6, Math.round(durationSec * rate)));
    const samples = new Int16Array(numSamples);
    const fadeSamples = Math.min(80, Math.floor(numSamples / 6));
    let phase = 0;

    for (let i = 0; i < numSamples; i++) {
      const t = numSamples > 1 ? i / (numSamples - 1) : 0;
      const freq = startFreq + (endFreq - startFreq) * t;
      if (freq <= 0) {
        samples[i] = 0;
        continue;
      }
      phase += (2 * Math.PI * freq) / rate;
      let raw;
      if (waveform === 'sine') {
        raw = Math.sin(phase);
      } else if (waveform === 'sawtooth') {
        const cyc = (phase / (2 * Math.PI)) % 1;
        raw = 2 * cyc - 1;
      } else if (waveform === 'triangle') {
        const cyc = (phase / (2 * Math.PI)) % 1;
        raw = 1 - 4 * Math.abs(Math.round(cyc - 0.25) - (cyc - 0.25));
      } else if (waveform === 'noise') {
        raw = Math.sin(i * 12.9898 + phase) * 43758.5453;
        raw = 2 * (raw - Math.floor(raw)) - 1;
      } else {
        raw = Math.sin(phase) >= 0 ? 0.75 : -0.75;
      }

      let env = 1.0;
      if (fadeSamples > 0) {
        if (i < fadeSamples) env = i / fadeSamples;
        else if (i >= numSamples - fadeSamples) env = (numSamples - 1 - i) / fadeSamples;
      }
      samples[i] = Math.max(-32767, Math.min(32767, Math.round(raw * env * 18000)));
    }
    return samples;
  }

  function synthesizeMelodyPcm(notes, sampleRate = AUDIO_SAMPLE_RATE) {
    const chunks = notes.map(([noteOrFreq, dur]) => {
      const freq = typeof noteOrFreq === 'number'
        ? noteOrFreq
        : (NOTE_FREQS[String(noteOrFreq).trim().toUpperCase()] ?? 440);
      return synthesizeSegmentPcm(freq, freq, Math.max(0.05, Number(dur) || 0.2), 'square', sampleRate);
    });
    const total = chunks.reduce((acc, c) => acc + c.length, 0);
    const merged = new Int16Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    return merged;
  }

  function buildSoundArea(compressedSounds) {
    if (!compressedSounds || compressedSounds.length === 0) {
      return { area: new Uint8Array(SOUND_AREA_CAPACITY), usableLength: 0, checksum: 0 };
    }
    const protocol = getProtocolEngine();
    if (protocol) {
      const { bytes, usableLength, checksum } = protocol.buildSoundArea(compressedSounds);
      return { area: bytes, usableLength, checksum };
    }
    throw new Error('KnexProtocolEngine (protocol-knex.js) is required to pack ISD2130 soundArea.');
  }

  function rewriteToSoundOutput(blockNode, soundIndex, volume, action = 1) {
    blockNode.attrs.type = 'knex_sound_output';
    const nonFields = (blockNode.children || []).filter((c) => c.tag !== 'field');
    blockNode.children = [
      { tag: 'field', attrs: { name: 'SOUND_INDEX' }, children: [], text: String(soundIndex) },
      { tag: 'field', attrs: { name: 'ACTION' }, children: [], text: String(action) },
      { tag: 'field', attrs: { name: 'VOLUME' }, children: [], text: String(volume) },
      ...nonFields,
    ];
  }

  function preprocessAudioBlocks(xmlRoot, preferredSampleRate = AUDIO_SAMPLE_RATE) {
    const encoder = getIsd2130Encoder();
    const audioCues = getAudioCues();
    const AUDIO_BLOCK_TYPES = [
      'knex_play_melody',
      'knex_play_note',
      'knex_tone',
      'knex_play_synth',
      'knex_synth_effect',
      'knex_synth_custom',
      'knex_audio_cue',
      'knex_voice_say',
    ];

    const audioBlocks = [];
    for (const block of iterBlocks(xmlRoot)) {
      const btype = block.attrs.type || '';
      if (AUDIO_BLOCK_TYPES.includes(btype)) {
        audioBlocks.push(block);
      }
    }
    if (audioBlocks.length === 0) {
      return null;
    }
    if (!encoder) {
      throw new Error('ISD2130 audio encoder (isd2130-encoder.js) is required to compile audio blocks offline.');
    }

    const encodeAtRate = (sampleRate) => {
      const keyToIndex = new Map();
      const payloads = [];
      const descriptors = [];
      const rewrites = [];

      for (const block of audioBlocks) {
        const btype = block.attrs.type || '';
        const vol = Math.max(0, Math.min(100, parseInt(fieldValue(block, 'VOLUME', '100'), 10) || 100));
        let action = 1;
        let key;
        let pcm;
        let descriptor = null;

        if (btype === 'knex_play_melody') {
          const melody = fieldValue(block, 'MELODY', 'lion_fanfare').toLowerCase();
          key = `melody:${melody}`;
          if (!keyToIndex.has(key)) {
            const notes = MELODY_PRESETS[melody] || MELODY_PRESETS.lion_fanfare;
            pcm = synthesizeMelodyPcm(notes, sampleRate);
            descriptor = MELODY_PRESETS[melody]
              ? { type: 'melody', name: melody, offloadable: true }
              : { type: 'melody', name: 'lion_fanfare', offloadable: true };
          }
        } else if (btype === 'knex_play_note') {
          const note = fieldValue(block, 'NOTE', 'C4').toUpperCase();
          const dur = Math.max(0.05, Math.min(5.0, parseFloat(fieldValue(block, 'DURATION', '0.5')) || 0.5));
          key = `note:${note}:${dur.toFixed(3)}`;
          if (!keyToIndex.has(key)) {
            const freq = NOTE_FREQS[note] ?? 261.63;
            pcm = synthesizeSegmentPcm(freq, freq, dur, 'square', sampleRate);
            descriptor = { type: 'note', freq, durationMs: Math.round(dur * 1000), offloadable: true };
          }
        } else if (btype === 'knex_tone') {
          const freq = Math.max(50, Math.min(4000, parseFloat(fieldValue(block, 'FREQ', '440')) || 440));
          const dur = Math.max(0.05, Math.min(5.0, parseFloat(fieldValue(block, 'DURATION', '0.5')) || 0.5));
          key = `tone:${freq.toFixed(1)}:${dur.toFixed(3)}`;
          if (!keyToIndex.has(key)) {
            pcm = synthesizeSegmentPcm(freq, freq, dur, 'square', sampleRate);
            descriptor = { type: 'tone', freq, durationMs: Math.round(dur * 1000), offloadable: true };
          }
        } else if (btype === 'knex_play_synth' || btype === 'knex_synth_effect') {
          const presetName = fieldValue(block, 'EFFECT', fieldValue(block, 'PRESET', 'beep')).toLowerCase();
          key = `synth:${presetName}`;
          if (!keyToIndex.has(key)) {
            const p = SYNTH_PRESETS[presetName] || SYNTH_PRESETS.beep;
            pcm = synthesizeSegmentPcm(p.startFreq, p.endFreq, p.duration, p.waveform, sampleRate);
            descriptor = {
              type: 'synth',
              startFreq: p.startFreq,
              endFreq: p.endFreq,
              durationMs: Math.round(p.duration * 1000),
              waveform: p.waveform,
              offloadable: true,
            };
          }
        } else if (btype === 'knex_audio_cue' || btype === 'knex_voice_say') {
          if (!audioCues) {
            throw new Error('KnexAudioCues (audio-cues.js) is required to compile cue/say blocks offline.');
          }
          const w = fieldValue(block, 'WAIT', 'TRUE').toUpperCase();
          action = ['FALSE', '0', 'NOWAIT', 'ONCE'].includes(w) ? 0 : 1;
          if (btype === 'knex_audio_cue') {
            const cueName = audioCues.canonicalCueName(fieldValue(block, 'CUE', 'ready'));
            key = `cue:${cueName}`;
            if (!keyToIndex.has(key)) {
              pcm = Int16Array.from(audioCues.synthesizeCuePcm(cueName, sampleRate));
              descriptor = { type: 'cue', name: cueName, offloadable: false };
            }
          } else {
            const prompt = audioCues.canonicalVoicePrompt(fieldValue(block, 'PROMPT', 'ready'));
            key = `voice:${prompt}`;
            if (!keyToIndex.has(key)) {
              pcm = Int16Array.from(audioCues.synthesizeVoicePcm(prompt, sampleRate));
              descriptor = { type: 'voice', name: prompt, offloadable: false };
            }
          }
        } else {
          const wf = fieldValue(block, 'WAVEFORM', 'square').toLowerCase();
          const sf = Math.max(20, Math.min(4000, parseFloat(fieldValue(block, 'START_FREQ', '150')) || 150));
          const ef = Math.max(20, Math.min(4000, parseFloat(fieldValue(block, 'END_FREQ', '600')) || 600));
          const dur = Math.max(0.05, Math.min(5.0, parseFloat(fieldValue(block, 'DURATION', '0.25')) || 0.25));
          key = `custom:${wf}:${sf.toFixed(1)}:${ef.toFixed(1)}:${dur.toFixed(3)}`;
          if (!keyToIndex.has(key)) {
            pcm = synthesizeSegmentPcm(sf, ef, dur, wf, sampleRate);
            descriptor = {
              type: 'synth',
              startFreq: sf,
              endFreq: ef,
              durationMs: Math.round(dur * 1000),
              waveform: wf,
              offloadable: true,
            };
          }
        }

        if (!keyToIndex.has(key)) {
          keyToIndex.set(key, payloads.length);
          const compressed = encoder.isd2130Encode(pcm, sampleRate, 'high');
          payloads.push(compressed instanceof Uint8Array ? compressed : new Uint8Array(compressed));
          descriptors.push(descriptor || { type: 'unknown', offloadable: false });
        }
        rewrites.push({ block, soundIndex: keyToIndex.get(key), vol, action });
      }

      const { area, usableLength, checksum } = buildSoundArea(payloads);
      return { area, usableLength, checksum, payloads, descriptors, rewrites, sampleRate };
    };

    const requestedRate = Number(preferredSampleRate) || AUDIO_SAMPLE_RATE;
    const candidateRates = [];
    for (const rate of [
      requestedRate,
      ...(requestedRate > AUDIO_SAMPLE_RATE ? [AUDIO_SAMPLE_RATE] : []),
      ...(requestedRate > FALLBACK_AUDIO_SAMPLE_RATE ? [FALLBACK_AUDIO_SAMPLE_RATE] : []),
    ]) {
      if (!candidateRates.includes(rate)) {
        candidateRates.push(rate);
      }
    }

    let encoded;
    let lastError;
    for (const rate of candidateRates) {
      try {
        encoded = encodeAtRate(rate);
        lastError = null;
        break;
      } catch (err) {
        if (err instanceof RangeError) {
          lastError = err;
        } else {
          throw err;
        }
      }
    }
    if (!encoded) {
      throw lastError;
    }

    for (const rw of encoded.rewrites) {
      rewriteToSoundOutput(rw.block, rw.soundIndex, rw.vol, rw.action);
    }

    return {
      soundArea: bytesToBase64(encoded.area),
      soundLength: encoded.usableLength,
      soundChecksum: encoded.checksum,
      sounds: encoded.payloads.map((p) => bytesToBase64(p)),
      soundDescriptors: encoded.descriptors,
      soundSampleRate: encoded.sampleRate,
    };
  }

  const OUTPUT_COLORS = Object.freeze({
    off: 0,
    red: 1,
    green: 4,
    yellow: 5,
    notset: 128,
  });

  const NAMED_IMAGE_PRESETS = Object.freeze({
    neutral: 0,
    happy: 1,
    blink: 2,
    alert: 3,
    sad: 4,
    sleep: 5,
  });

  const COLOR_IDS = Object.freeze({
    red: 1,
    orange: 2,
    yellow: 3,
    green: 4,
    blue: 5,
    violet: 6,
  });

  const SUPPORTED_BLOCKS = Object.freeze([
    'knex_start',
    'knex_thread_def',
    'knex_procedure_def',
    'knex_procedure_call',
    'knex_procedure_return',
    'knex_motor_run',
    'knex_motor_rotations',
    'knex_motor_pair',
    'knex_stop_motors',
    'knex_drivetrain_config',
    'knex_drive_distance',
    'knex_turn_degrees',
    'knex_navigate_waypoint',
    'knex_wait',
    'knex_wait_until',
    'knex_repeat',
    'knex_while',
    'knex_loop_forever',
    'knex_loop_break',
    'knex_loop_continue',
    'knex_if_condition',
    'knex_if_variable',
    'knex_if_sensor_distance',
    'knex_if_sensor_light',
    'knex_if_sensor_color',
    'knex_if_boolean',
    'knex_switch_case',
    'knex_variable_set',
    'knex_array_decl',
    'knex_array_set',
    'knex_output_value',
    'knex_beacon',
    'knex_sensor_led',
    'knex_sensor_gain',
    'knex_optical_tare',
    'knex_follow_line_diff',
    'knex_display_text',
    'knex_display_clear',
    'knex_display_image',
    'knex_image_bank',
    'knex_sound_output',
    'knex_play_sound',
    'knex_stop_sound',
    'knex_play_melody',
    'knex_synth_effect',
    'knex_synth_custom',
    'knex_audio_cue',
    'knex_voice_say',
    'knex_stop_thread',
    'knex_stop_all_threads',
    'knex_thread_join',
  ]);

  // ---------------------------------------------------------------------------
  // Block Helpers & Navigation Expansion
  // ---------------------------------------------------------------------------

  const LOGIC_COMPARE_OPS = Object.freeze({
    EQ: '==',
    NEQ: '!=',
    LT: '<',
    LTE: '<=',
    GT: '>',
    GTE: '>=',
  });

  const MATH_ARITH_OPS = Object.freeze({
    ADD: '+',
    MINUS: '-',
    MULTIPLY: '*',
    DIVIDE: '/',
  });

  function firstValueBlock(block, name) {
    const values = (block.children || []).filter(
      (c) => c.tag === 'value' && c.attrs && c.attrs.name === name
    );
    if (values.length === 0) return null;
    const real = (values[0].children || []).filter((c) => c.tag === 'block');
    if (real.length > 0) return real[0];
    const shadows = (values[0].children || []).filter((c) => c.tag === 'shadow');
    return shadows[0] || null;
  }

  function valueBlockToExpr(valBlock, asCondition = false) {
    if (!valBlock) return asCondition ? '1 == 0' : '0';
    const btype = (valBlock.attrs && valBlock.attrs.type) || '';
    if (btype === 'logic_compare') {
      const op = LOGIC_COMPARE_OPS[fieldValue(valBlock, 'OP', 'EQ')] || '==';
      const left = valueBlockToExpr(firstValueBlock(valBlock, 'A'), false);
      const right = valueBlockToExpr(firstValueBlock(valBlock, 'B'), false);
      return `${left} ${op} ${right}`
        .replace(/\bbutton\s*\(\s*(\d+)\s*\)\s*(>|>=|<|<=)\s*([01])(?![\d.])/gi, (full, port, cmpOp, val) => {
          if ((cmpOp === '>' && val === '0') || (cmpOp === '>=' && val === '1')) return `button(${port}) == 1`;
          if ((cmpOp === '<' && val === '1') || (cmpOp === '<=' && val === '0')) return `button(${port}) == 0`;
          return full;
        })
        .replace(/(?<![\d.])([01])\s*(>|>=|<|<=)\s*button\s*\(\s*(\d+)\s*\)/gi, (full, val, cmpOp, port) => {
          if ((cmpOp === '<' && val === '0') || (cmpOp === '<=' && val === '1')) return `button(${port}) == 1`;
          if ((cmpOp === '>' && val === '1') || (cmpOp === '>=' && val === '0')) return `button(${port}) == 0`;
          return full;
        });
    }
    if (btype === 'logic_operation') {
      const op = fieldValue(valBlock, 'OP', 'AND').toUpperCase() === 'AND' ? 'and' : 'or';
      const left = valueBlockToExpr(firstValueBlock(valBlock, 'A'), true);
      const right = valueBlockToExpr(firstValueBlock(valBlock, 'B'), true);
      return `(${left}) ${op} (${right})`;
    }
    if (btype === 'logic_negate') {
      const inner = valueBlockToExpr(firstValueBlock(valBlock, 'BOOL'), true);
      return `not (${inner})`;
    }
    if (btype === 'logic_boolean') {
      const isTrue = fieldValue(valBlock, 'BOOL', 'TRUE').toUpperCase() === 'TRUE';
      if (asCondition) return isTrue ? '1 == 1' : '1 == 0';
      return isTrue ? '1' : '0';
    }

    let expr;
    if (btype === 'math_number') {
      expr = fieldValue(valBlock, 'NUM', '0') || '0';
    } else if (btype === 'math_arithmetic') {
      const rawOp = fieldValue(valBlock, 'OP', 'ADD');
      const op = MATH_ARITH_OPS[rawOp];
      if (!op) throw new Error(`Unsupported math operator "${rawOp}" in controls_if.`);
      const left = valueBlockToExpr(firstValueBlock(valBlock, 'A'), false);
      const right = valueBlockToExpr(firstValueBlock(valBlock, 'B'), false);
      expr = `(${left} ${op} ${right})`;
    } else if (btype === 'variables_get') {
      expr = fieldValue(valBlock, 'VAR', 'x') || 'x';
    } else if (btype === 'knex_button_value') {
      expr = `button(${fieldValue(valBlock, 'PORT', '1')})`;
    } else if (btype === 'knex_sensor_value') {
      expr = `distance(${fieldValue(valBlock, 'PORT', '1')})`;
    } else if (btype === 'knex_light_value') {
      const ch = fieldValue(valBlock, 'CHANNEL', 'light').toLowerCase();
      expr = `${ch}(${fieldValue(valBlock, 'PORT', '1')})`;
    } else if (btype === 'knex_timer_value') {
      expr = 'timer()';
    } else if (btype === 'knex_random_value') {
      expr = 'random()';
    } else if (btype === 'knex_array_get' || btype === 'knex_array_get_dyn') {
      expr = `${fieldValue(valBlock, 'NAME', 'scores')}[${fieldValue(valBlock, 'INDEX', '0')}]`;
    } else {
      throw new Error(`Unsupported value block "${btype}" inside "controls_if".`);
    }
    return asCondition ? `${expr} != 0` : expr;
  }

  function desugarControlsIf(block) {
    const indices = new Set();
    for (const child of block.children || []) {
      const name = (child.attrs && child.attrs.name) || '';
      if (child.tag === 'value' && /^IF\d+$/.test(name)) {
        indices.add(parseInt(name.slice(2), 10));
      } else if (child.tag === 'statement' && /^DO\d+$/.test(name)) {
        indices.add(parseInt(name.slice(2), 10));
      }
    }
    const sortedIndices = indices.size > 0 ? Array.from(indices).sort((a, b) => a - b) : [0];

    let currentElse = firstStatementBlock(block, 'ELSE');
    for (let k = sortedIndices.length - 1; k >= 0; k--) {
      const idx = sortedIndices[k];
      const ifVal = firstValueBlock(block, `IF${idx}`);
      if (!ifVal) {
        throw new Error(`Block "controls_if" is missing a condition in IF${idx}.`);
      }
      const condStr = valueBlockToExpr(ifVal, true);
      const ifNode = makeBlockNode('knex_if_condition', { CONDITION: condStr });
      const doHead = firstStatementBlock(block, `DO${idx}`);
      if (doHead) {
        ifNode.children.push({ tag: 'statement', attrs: { name: 'THEN' }, children: [doHead], text: '' });
      }
      if (currentElse) {
        ifNode.children.push({ tag: 'statement', attrs: { name: 'ELSE' }, children: [currentElse], text: '' });
      }
      currentElse = ifNode;
    }
    return currentElse;
  }

  function expandChain(startBlock, context) {
    const out = [];
    let cur = startBlock;
    while (cur) {
      const btype = cur.attrs.type || '';
      if (btype === 'knex_image_bank') {
        // metadata only
      } else if (btype === 'knex_drivetrain_config') {
        context.left = fieldValue(cur, 'LEFT', 'A').toUpperCase();
        context.right = fieldValue(cur, 'RIGHT', 'B').toUpperCase();
        context.wheelDiameter = parseFloat(fieldValue(cur, 'WHEEL_DIAMETER', '54.0')) || 54.0;
        context.trackWidth = parseFloat(fieldValue(cur, 'TRACK_WIDTH', '135.0')) || 135.0;
      } else if (btype === 'knex_drive_distance') {
        const dir = fieldValue(cur, 'DIRECTION', 'forward').toLowerCase();
        const distVal = parseFloat(fieldValue(cur, 'DISTANCE', '20')) || 20.0;
        const unit = fieldValue(cur, 'UNIT', 'cm').toLowerCase();
        const speed = fieldValue(cur, 'SPEED', '40');
        const distCm = unit === 'mm' ? distVal / 10.0 : (unit === 'inches' || unit === 'in' ? distVal * 2.54 : distVal);
        const rots = Math.max(0.01, distCm / (Math.PI * (context.wheelDiameter / 10.0)));
        const df = (dir === 'forward' || dir === 'fwd') ? 'fwd' : 'rev';
        out.push(makeBlockNode('knex_motor_pair', {
          MOTOR1: context.left, DIRECTION1: df, SPEED1: speed,
          MOTOR2: context.right, DIRECTION2: df, SPEED2: speed,
          ACTION: 'rotations', ROTATIONS: rots.toFixed(3),
        }));
      } else if (btype === 'knex_turn_degrees') {
        const dir = fieldValue(cur, 'DIRECTION', 'right').toLowerCase();
        const deg = parseFloat(fieldValue(cur, 'DEGREES', '90')) || 90.0;
        const speed = fieldValue(cur, 'SPEED', '35');
        const isRight = dir === 'right' || dir === 'cw';
        const rots = Math.max(0.01, (deg / 360.0) * (context.trackWidth / context.wheelDiameter));
        out.push(makeBlockNode('knex_motor_pair', {
          MOTOR1: context.left, DIRECTION1: isRight ? 'fwd' : 'rev', SPEED1: speed,
          MOTOR2: context.right, DIRECTION2: isRight ? 'rev' : 'fwd', SPEED2: speed,
          ACTION: 'rotations', ROTATIONS: rots.toFixed(3),
        }));
      } else if (btype === 'knex_navigate_waypoint') {
        const xVal = parseFloat(fieldValue(cur, 'X', '50'));
        const yVal = parseFloat(fieldValue(cur, 'Y', '30'));
        const xCm = Number.isFinite(xVal) ? xVal : 50.0;
        const yCm = Number.isFinite(yVal) ? yVal : 30.0;
        const speed = fieldValue(cur, 'SPEED', '40');
        const distCm = Math.hypot(xCm, yCm);
        if (distCm >= 0.5) {
          const desiredDeg = Math.atan2(yCm, xCm) * (180.0 / Math.PI);
          let turnDeg = ((desiredDeg + 180.0) % 360.0 + 360.0) % 360.0 - 180.0;
          turnDeg = Math.round(turnDeg * 10) / 10;
          if (Math.abs(turnDeg) >= 1.0) {
            const isRight = turnDeg >= 0;
            const turnRots = Math.max(0.01, (Math.abs(turnDeg) / 360.0) * (context.trackWidth / context.wheelDiameter));
            out.push(makeBlockNode('knex_motor_pair', {
              MOTOR1: context.left, DIRECTION1: isRight ? 'fwd' : 'rev', SPEED1: '35',
              MOTOR2: context.right, DIRECTION2: isRight ? 'rev' : 'fwd', SPEED2: '35',
              ACTION: 'rotations', ROTATIONS: turnRots.toFixed(3),
            }));
          }
          const driveRots = Math.max(0.01, (Math.round(distCm * 10) / 10) / (Math.PI * (context.wheelDiameter / 10.0)));
          out.push(makeBlockNode('knex_motor_pair', {
            MOTOR1: context.left, DIRECTION1: 'fwd', SPEED1: speed,
            MOTOR2: context.right, DIRECTION2: 'fwd', SPEED2: speed,
            ACTION: 'rotations', ROTATIONS: driveRots.toFixed(3),
          }));
        }
      } else if (btype === 'knex_optical_tare') {
        const port = Math.max(1, Math.min(6, parseInt(fieldValue(cur, 'PORT', '1'), 10) || 1));
        const rawCh = fieldValue(cur, 'CHANNEL', 'light').trim().toLowerCase();
        const ch = rawCh === 'light2' ? 'light2' : (rawCh === 'lightdiff' || rawCh === 'light_diff') ? 'lightdiff' : 'light';
        const varName = (fieldValue(cur, 'VAR', 'baseline').trim().toLowerCase()) || 'baseline';
        const led = fieldValue(cur, 'LED', 'ON').trim().toUpperCase() === 'OFF' ? 'OFF' : 'ON';
        out.push(makeBlockNode('knex_sensor_led', { PORT: String(port), STATE: led }));
        out.push(makeBlockNode('knex_wait', { SECONDS: '0.1' }));
        out.push(makeBlockNode('knex_variable_set', { NAME: varName, VALUE: `${ch}(${port})` }));
      } else if (btype === 'knex_follow_line_diff') {
        const port = Math.max(1, Math.min(6, parseInt(fieldValue(cur, 'PORT', '1'), 10) || 1));
        const margin = Math.max(1, Math.min(80, Math.round(parseFloat(fieldValue(cur, 'MARGIN', '15')) || 15)));
        const speed = String(Math.max(10, Math.min(100, Math.round(parseFloat(fieldValue(cur, 'SPEED', '40')) || 40))));
        const turnSpeed = String(Math.max(5, Math.min(90, Math.round(parseFloat(fieldValue(cur, 'TURN_SPEED', '15')) || 15))));
        const maxIter = String(Math.max(1, Math.min(100, Math.round(parseFloat(fieldValue(cur, 'MAX_ITERATIONS', '20')) || 20))));

        const makePair = (spd1, spd2) => makeBlockNode('knex_motor_pair', {
          MOTOR1: context.left, DIRECTION1: 'fwd', SPEED1: spd1,
          MOTOR2: context.right, DIRECTION2: 'fwd', SPEED2: spd2,
          ACTION: 'indefinite',
        });
        const makeChain = (items) => {
          for (let k = 0; k < items.length - 1; k++) {
            items[k].children.push({ tag: 'next', attrs: {}, children: [items[k + 1]], text: '' });
          }
          return items[0];
        };

        out.push(makeBlockNode('knex_sensor_led', { PORT: String(port), STATE: 'ON' }));
        out.push(makeBlockNode('knex_wait', { SECONDS: '0.1' }));
        out.push(makeBlockNode('knex_variable_set', { NAME: '__diff_base', VALUE: `lightdiff(${port})` }));

        const sampleDiff = makeBlockNode('knex_variable_set', { NAME: '__opt_tmp', VALUE: `lightdiff(${port})` });
        const sampleLr = makeBlockNode('knex_variable_set', { NAME: '__opt_tmp', VALUE: `light(${port}) - light2(${port})` });

        const ifLr = makeBlockNode('knex_if_condition', { CONDITION: '__opt_tmp < 0' });
        ifLr.children.push({ tag: 'statement', attrs: { name: 'THEN' }, children: [makePair(turnSpeed, speed)], text: '' });
        ifLr.children.push({ tag: 'statement', attrs: { name: 'ELSE' }, children: [makePair(speed, turnSpeed)], text: '' });

        const ifDiff = makeBlockNode('knex_if_condition', {
          CONDITION: `__opt_tmp > __diff_base + ${margin} or __opt_tmp < __diff_base - ${margin}`,
        });
        ifDiff.children.push({ tag: 'statement', attrs: { name: 'THEN' }, children: [makeChain([sampleLr, ifLr])], text: '' });
        ifDiff.children.push({ tag: 'statement', attrs: { name: 'ELSE' }, children: [makePair(speed, speed)], text: '' });

        const waitStep = makeBlockNode('knex_wait', { SECONDS: '0.05' });
        const whileNode = makeBlockNode('knex_while', { CONDITION: '1 == 1', MAX_ITERATIONS: maxIter });
        whileNode.children.push({ tag: 'statement', attrs: { name: 'DO' }, children: [makeChain([sampleDiff, ifDiff, waitStep])], text: '' });
        out.push(whileNode);
      } else if (btype === 'knex_thread_join') {
        const tName = fieldValue(cur, 'NAME', '').trim();
        if (!tName) throw new Error('Thread join block requires a thread NAME.');
        const flagVar = `__th_${tName}_done`;
        const waitNode = makeBlockNode('knex_wait', { SECONDS: '0.05' });
        const whileNode = makeBlockNode('knex_while', { CONDITION: `${flagVar} != 1` });
        whileNode.children.push({ tag: 'statement', attrs: { name: 'DO' }, children: [waitNode], text: '' });
        out.push(whileNode);
      } else if (btype === 'controls_if') {
        out.push(desugarControlsIf(cur));
      } else if (btype === 'knex_repeat') {
        const times = parseInt(fieldValue(cur, 'TIMES', '1'), 10);
        if (!Number.isFinite(times) || times < 1 || times > 100) {
          throw new Error('Repeat count must be an integer from 1 to 100.');
        }
        const bodyStart = firstStatementBlock(cur, 'DO');
        const body = expandChain(bodyStart, context);
        for (let i = 0; i < times; i++) {
          for (const b of body) out.push(b);
        }
      } else {
        out.push(cur);
      }

      const nextNodes = childElements(cur, 'next');
      if (nextNodes.length > 0) {
        const nextBlocks = (nextNodes[0].children || []).filter((c) => c.tag === 'block' || c.tag === 'shadow');
        cur = nextBlocks[0] || null;
      } else {
        cur = null;
      }
      if (out.length > 250) {
        throw new Error('The expanded program is limited to 250 blocks.');
      }
    }
    return out;
  }

  function normalizeStopTarget(raw) {
    const clean = (raw || 'all').trim();
    if (clean.toLowerCase() === 'all') return 'all';
    const up = clean.toUpperCase();
    if (['A', 'B', 'C', 'D'].includes(up)) return up;
    throw new Error('Stop motor target must be all, A, B, C, or D.');
  }

  function parseMotorIndex(name) {
    const idx = ['A', 'B', 'C', 'D'].indexOf((name || '').toUpperCase());
    if (idx < 0) throw new Error('Motor port must be A, B, C, or D.');
    return idx;
  }

  function compileDisplayTextBytes(line, text) {
    if (![0, 1, 2, 3].includes(line)) throw new Error('LCD line must be 0, 1, 2, or 3.');
    if (text.length > 120 || /[\x00-\x1f]/.test(text)) {
      throw new Error('LCD text must be 120 characters or fewer without control characters.');
    }
    const payload = [0x04];
    for (let idx = 0; idx < 4; idx++) {
      if (idx === line) {
        payload.push(1, (text.length & 0xFF) | 0x80, ...encodeUtf16Be(text));
      } else {
        payload.push(0);
      }
    }
    return payload;
  }

  // ---------------------------------------------------------------------------
  // IR Lowering for Control Flow, Threads, and Procedures
  // ---------------------------------------------------------------------------

  function buildManifestFromIR(ir, compilerLabel, timestamp, variablesObj, audioData) {
    const { code, labelAddresses } = assembleIR(ir, PROGRAM_HEADER_LENGTH);
    const totalLen = PROGRAM_HEADER_LENGTH + code.length;
    if (totalLen > CONTROL_PROGRAM_CAPACITY) {
      throw new Error(`Compiled control program exceeds controller capacity (${totalLen} > ${CONTROL_PROGRAM_CAPACITY}).`);
    }

    const safeName = (ir.programName.trim() || 'Blockly Program').slice(0, MAX_COMPILER_NAME_LENGTH);
    const control = new Uint8Array(CONTROL_PROGRAM_CAPACITY);

    if (ir.threadEntries.length > 0) {
      ir.threadEntries.forEach((lbl, i) => {
        if (i < 16) {
          const addr = labelAddresses.get(lbl.name) || 0;
          control[i * 2] = (addr >> 8) & 0xFF;
          control[i * 2 + 1] = addr & 0xFF;
        }
      });
    } else {
      control[0] = (PROGRAM_HEADER_LENGTH >> 8) & 0xFF;
      control[1] = PROGRAM_HEADER_LENGTH & 0xFF;
    }

    control[65] = timestamp.getFullYear() % 100;
    control[66] = timestamp.getMonth() + 1;
    control[67] = timestamp.getDate();
    control[68] = timestamp.getHours();
    control[69] = timestamp.getMinutes();
    control[70] = timestamp.getSeconds();

    const nameBytes = encodeUtf16Be(safeName);
    control[71] = safeName.length;
    control.set(nameBytes, 72);
    control.set(code, PROGRAM_HEADER_LENGTH);

    for (const m of ir.requiredMotors) {
      if (m >= 0 && m < 4) control[40 + m] = 16;
    }
    for (const o of ir.requiredOutputs) {
      if (o >= 0 && o < 4) control[48 + o] = 32;
    }
    for (const [port, sid] of ir.requiredSensors.entries()) {
      if (port >= 1 && port <= 6) control[31 + port] = sid;
    }
    for (let port = 1; port <= 6; port++) {
      let val = 0;
      if (ir.configuredSensorLeds.get(port)) val |= 0x80;
      val |= ir.configuredSensorGains.get(port) || 0;
      control[56 + (port - 1)] = val;
    }

    const sensorPorts = Array.from(ir.requiredSensors.keys()).sort((a, b) => a - b);
    const sensorRequirements = sensorPorts.map((port) => {
      const sid = ir.requiredSensors.get(port);
      return {
        port,
        sensorId: sid,
        type: sid === 2 ? 'colour-light' : (sid === 1 ? 'distance' : 'push-button'),
        units: sid === 1 ? 'mm' : null,
      };
    });

    const threadsUsed = Math.max(1, ir.threadEntries.length || 1);
    const varNames = Object.keys(variablesObj || {});
    const regsUsed = varNames.length;
    const warnings = [];
    if (totalLen >= Math.floor(0.8 * 16384)) {
      warnings.push(`High bytecode flash utilization: ${totalLen}/16384 bytes.`);
    }

    const soundLength = audioData ? audioData.soundLength : 0;
    const soundChecksum = audioData ? audioData.soundChecksum : 0;
    const sounds = audioData ? audioData.sounds : [];
    const soundDescriptors = audioData ? audioData.soundDescriptors : [];
    const soundSampleRate = audioData ? audioData.soundSampleRate : AUDIO_SAMPLE_RATE;

    return {
      name: safeName,
      compiler: compilerLabel,
      controlProgram: bytesToBase64(control),
      controlProgramLength: totalLen,
      imageArea: bytesToBase64(new Uint8Array(IMAGE_AREA_CAPACITY)),
      imageLength: 0,
      ...(audioData ? { soundArea: audioData.soundArea } : {}),
      soundLength,
      soundChecksum,
      sounds,
      soundDescriptors,
      soundSampleRate,
      supportedBlocks: Array.from(SUPPORTED_BLOCKS),
      motorPorts: [0, 1, 2, 3].filter((i) => ir.requiredMotors.has(i)).map((i) => 'ABCD'[i]),
      outputChannels: Array.from(ir.requiredOutputs).sort((a, b) => a - b),
      sensorPorts,
      sensorRequirements,
      variables: { ...(variablesObj || {}) },
      resourceProfile: {
        registersUsed: regsUsed,
        registersMax: 16,
        userRegistersUsed: regsUsed,
        userRegistersMax: 11,
        reservedRegistersUsed: 0,
        reservedRegistersMax: 5,
        registerList: Object.values(variablesObj || {}).map((id) => `var${id}`),
        threadsUsed,
        threadsMax: 16,
        proceduresCount: 0,
        instructionCount: ir.items.filter((x) => x.kind === 'instruction').length,
        headerBytes: PROGRAM_HEADER_LENGTH,
        bytecodeBytes: totalLen,
        bytecodeMax: 16384,
        controlProgramLength: totalLen,
        soundClipsUsed: sounds.length,
        soundBytesUsed: soundLength,
        soundBytesMax: SOUND_AREA_CAPACITY,
        imageFramesUsed: 0,
        imageBytesUsed: 0,
        imageBytesMax: 32768,
        warnings,
      },
    };
  }

  function compileArrayDispatch(ir, ctx, slots, idxExpr, onMatch, afterLbl) {
    for (let k = 0; k < slots.length; k++) {
      const matchLbl = ctx.newLabel('arr_match');
      const isLastIdx = k === slots.length - 1;
      const nextChkLbl = isLastIdx ? afterLbl : ctx.newLabel('arr_next');
      const condAst = parseCondition(`${idxExpr} == ${k}`);
      emitConditionJump(ir, condAst, ctx, matchLbl, nextChkLbl);
      ir.addLabel(matchLbl);
      onMatch(slots[k], afterLbl);
      if (!isLastIdx) ir.addLabel(nextChkLbl);
    }
  }

  function compileBlockSequence(ir, blocks, ctx, nextLabel, onDoneGoto, loopCtx = null) {
    let i = 0;
    while (i < blocks.length) {
      const block = blocks[i];
      const btype = block.attrs.type || '';
      const isLast = i === blocks.length - 1;
      const fallthroughLabel = isLast ? nextLabel : ctx.newLabel('step');
      const gotoTarget = isLast && onDoneGoto ? nextLabel : null;

      if (btype === 'knex_sensor_led') {
        const port = parseInt(fieldValue(block, 'PORT', '1'), 10);
        const state = fieldValue(block, 'STATE', 'OFF').toUpperCase() === 'ON';
        ir.requiredSensors.set(port, 2);
        ir.configuredSensorLeds.set(port, state);
        i++;
        continue;
      }

      if (btype === 'knex_sensor_gain') {
        const port = parseInt(fieldValue(block, 'PORT', '1'), 10);
        const gain = parseInt(fieldValue(block, 'GAIN', '0'), 10);
        ir.requiredSensors.set(port, 2);
        ir.configuredSensorGains.set(port, gain);
        i++;
        continue;
      }

      if (btype === 'knex_output_value') {
        const ch = parseInt(fieldValue(block, 'OUTPUT', '0'), 10);
        const val = OUTPUT_COLORS[fieldValue(block, 'VALUE', 'off').toLowerCase()];
        if (val === undefined) throw new Error('Invalid output color.');
        ir.requiredOutputs.add(ch);
        const ops = ch === 0 ? [val, 128] : [128, val];
        ir.addInstruction(new Instruction(Opcode.SET_OUTPUTS, ctx.nextId(), ops, gotoTarget));
      } else if (btype === 'knex_beacon') {
        const raw = fieldValue(block, 'VALUE', fieldValue(block, 'COLOR', 'green')).toLowerCase();
        const norm = ({ ok: 'green', caution: 'yellow', alert: 'red', off: 'off' })[raw] || raw;
        const val = OUTPUT_COLORS[norm];
        if (val === undefined || norm === 'notset') throw new Error('Invalid beacon color.');
        ir.requiredOutputs.add(0);
        ir.requiredOutputs.add(1);
        ir.addInstruction(new Instruction(Opcode.SET_OUTPUTS, ctx.nextId(), [val, val], gotoTarget));
      } else if (btype === 'knex_display_clear') {
        ir.addInstruction(new Instruction(Opcode.OUTPUT_TEXT, ctx.nextId(), [0x00], gotoTarget));
      } else if (btype === 'knex_display_text') {
        const line = parseInt(fieldValue(block, 'LINE', '0'), 10);
        const text = fieldValue(block, 'TEXT', '');
        ir.addInstruction(new Instruction(Opcode.OUTPUT_TEXT, ctx.nextId(), compileDisplayTextBytes(line, text), gotoTarget));
      } else if (btype === 'knex_display_image') {
        const raw = fieldValue(block, 'IMAGE_INDEX', '0').toLowerCase();
        const idx = raw === 'clear' || raw === '255'
          ? 0xFF
          : (NAMED_IMAGE_PRESETS[raw] !== undefined ? NAMED_IMAGE_PRESETS[raw] : parseInt(raw, 10));
        ir.addInstruction(new Instruction(Opcode.OUTPUT_IMAGE, ctx.nextId(), [idx], gotoTarget));
      } else if (['knex_sound_output', 'knex_play_sound', 'knex_stop_sound', 'knex_audio_cue', 'knex_voice_say'].includes(btype)) {
        let sIdx = 0;
        let sAct = 1;
        let sVol = 100;
        if (btype === 'knex_stop_sound') {
          sAct = 3;
          sVol = 0;
        } else {
          sIdx = parseInt(fieldValue(block, 'SOUND_INDEX', '') || fieldValue(block, 'SOUND_ID', '0'), 10) || 0;
          sVol = parseInt(fieldValue(block, 'VOLUME', '100'), 10) || 100;
          if (btype === 'knex_audio_cue' || btype === 'knex_voice_say') {
            const w = fieldValue(block, 'WAIT', 'TRUE').toUpperCase();
            sAct = ['FALSE', '0', 'NOWAIT', 'ONCE'].includes(w) ? 0 : 1;
          } else {
            sAct = parseInt(fieldValue(block, 'ACTION', '1'), 10);
          }
        }
        ir.addInstruction(new Instruction(Opcode.OUTPUT_SOUND, ctx.nextId(), [sIdx, sAct, sVol], gotoTarget));
      } else if (btype === 'knex_wait') {
        const secs = fieldValue(block, 'SECONDS', '1');
        ir.addInstruction(new Instruction(Opcode.WAIT, ctx.nextId(), [compileSimpleNumber(secs, 'Wait duration', 0, 60)], gotoTarget));
      } else if (btype === 'knex_motor_run' || btype === 'knex_motor_rotations') {
        const mIdx = parseMotorIndex(fieldValue(block, 'MOTOR', 'A'));
        const dir = fieldValue(block, 'DIRECTION', 'fwd') === 'fwd' ? 1 : 2;
        const speed = fieldValue(block, 'SPEED', '40');
        ir.requiredMotors.add(mIdx);
        const isRot = btype === 'knex_motor_rotations';
        const action = isRot ? 3 : 1;
        const actionExpr = isRot ? fieldValue(block, 'ROTATIONS', '1') : '0';
        const waitMask = isRot ? (1 << mIdx) : 0;
        const ops = [
          action,
          compileSimpleNumber(actionExpr, 'Motor action', isRot ? 0.1 : 0, isRot ? 1000 : 0),
          waitMask,
          1,
          mIdx,
          dir,
          compileSimpleNumber(speed, 'Motor speed', 1, 100),
        ];
        ir.addInstruction(new Instruction(Opcode.SET_MOTORS, ctx.nextId(), ops, gotoTarget));
      } else if (btype === 'knex_motor_pair') {
        const m1 = parseMotorIndex(fieldValue(block, 'MOTOR1', 'A'));
        const m2 = parseMotorIndex(fieldValue(block, 'MOTOR2', 'D'));
        if (m1 === m2) throw new Error('Coordinated motor pair must use two different motor ports.');
        const d1 = fieldValue(block, 'DIRECTION1', 'fwd') === 'fwd' ? 1 : 2;
        const d2 = fieldValue(block, 'DIRECTION2', 'fwd') === 'fwd' ? 1 : 2;
        const s1 = fieldValue(block, 'SPEED1', '40');
        const s2 = fieldValue(block, 'SPEED2', '40');
        ir.requiredMotors.add(m1);
        ir.requiredMotors.add(m2);
        const isRot = fieldValue(block, 'ACTION', 'indefinite') === 'rotations';
        const action = isRot ? 3 : 1;
        const actionExpr = isRot ? fieldValue(block, 'ROTATIONS', '1') : '0';
        const waitMask = isRot ? ((1 << m1) | (1 << m2)) : 0;
        const ops = [
          action,
          compileSimpleNumber(actionExpr, 'Motor action', isRot ? 0.1 : 0, isRot ? 1000 : 0),
          waitMask,
          2,
          m1, d1, compileSimpleNumber(s1, 'Motor 1 speed', 1, 100),
          m2, d2, compileSimpleNumber(s2, 'Motor 2 speed', 1, 100),
        ];
        ir.addInstruction(new Instruction(Opcode.SET_MOTORS, ctx.nextId(), ops, gotoTarget));
      } else if (btype === 'knex_stop_motors') {
        const target = normalizeStopTarget(fieldValue(block, 'MOTOR', 'all'));
        const zeroRpn = compileSimpleNumber('0', 'Motor power', 0, 0);
        const ops = [0x01, compileSimpleNumber('0', 'Motor action', 0, 0), 0x00];
        if (target === 'all') {
          ops.push(4);
          for (let m = 0; m < 4; m++) ops.push(m, 0, zeroRpn);
        } else {
          const m = parseMotorIndex(target);
          ir.requiredMotors.add(m);
          ops.push(1, m, 0, zeroRpn);
        }
        ir.addInstruction(new Instruction(Opcode.SET_MOTORS, ctx.nextId(), ops, gotoTarget));
      } else if (btype === 'knex_variable_set') {
        const varName = fieldValue(block, 'NAME', fieldValue(block, 'VAR', 'count')).toLowerCase();
        const varId = ctx.allocVar(varName);
        const valExpr = fieldValue(block, 'VALUE', '0').trim();
        const dynArrMatch = /^([A-Za-z_]\w*)\s*\[(.+)\]$/.exec(valExpr);
        if (dynArrMatch && !/^\d+$/.test(dynArrMatch[2].trim())) {
          const arrName = dynArrMatch[1].toLowerCase();
          const idxExpr = dynArrMatch[2].trim();
          const slots = ctx.arrays.get(arrName);
          if (!slots) throw new Error(`Array "${arrName}" must be declared before runtime indexing.`);
          compileArrayDispatch(ir, ctx, slots, idxExpr, (slot, doneLbl) => {
            const elemId = ctx.allocVar(slot);
            ir.addInstruction(new Instruction(Opcode.MAKE, ctx.nextId(), [0x01, varId, [0x06, elemId]], doneLbl));
          }, fallthroughLabel);
          if (!isLast) ir.addLabel(fallthroughLabel);
          i++;
          continue;
        }
        const rpn = compileExpression(valExpr, 'Variable expression', null, null, ctx.variables, ir.requiredSensors);
        ir.addInstruction(new Instruction(Opcode.MAKE, ctx.nextId(), [0x01, varId, rpn], gotoTarget));
      } else if (btype === 'knex_array_decl') {
        const arrName = fieldValue(block, 'NAME', 'scores').trim().toLowerCase();
        const size = parseInt(fieldValue(block, 'SIZE', '3'), 10);
        if (!Number.isFinite(size) || size < 1 || size > 8) {
          throw new Error(`Array "${arrName}" size must be an integer from 1 to 8.`);
        }
        const slots = [];
        for (let el = 0; el < size; el++) {
          const slot = `_arr_${arrName}_${el}`;
          ctx.allocVar(slot);
          slots.push(slot);
        }
        ctx.arrays.set(arrName, slots);
        const initRaw = fieldValue(block, 'VALUES', '').trim();
        if (initRaw) {
          const initVals = initRaw.split(',').map((s) => s.trim()).filter(Boolean);
          for (let el = 0; el < Math.min(size, initVals.length); el++) {
            const varId = ctx.allocVar(slots[el]);
            const rpn = compileExpression(initVals[el], 'Array initializer', null, null, ctx.variables, ir.requiredSensors);
            const isLastInit = el === Math.min(size, initVals.length) - 1;
            ir.addInstruction(new Instruction(Opcode.MAKE, ctx.nextId(), [0x01, varId, rpn], isLastInit ? gotoTarget : null));
          }
        } else {
          i++;
          continue;
        }
      } else if (btype === 'knex_array_set') {
        const arrName = fieldValue(block, 'NAME', 'scores').trim().toLowerCase();
        const idxExpr = fieldValue(block, 'INDEX', '0').trim();
        const valExpr = fieldValue(block, 'VALUE', '0').trim();
        const slots = ctx.arrays.get(arrName);
        if (/^\d+$/.test(idxExpr)) {
          const idx = parseInt(idxExpr, 10);
          if (slots && (idx < 0 || idx >= slots.length)) {
            throw new Error(`Array "${arrName}" index ${idx} out of bounds (0..${slots.length - 1}).`);
          }
          const slot = slots ? slots[idx] : `_arr_${arrName}_${idx}`;
          const varId = ctx.allocVar(slot);
          const rpn = compileExpression(valExpr, 'Array element value', null, null, ctx.variables, ir.requiredSensors);
          ir.addInstruction(new Instruction(Opcode.MAKE, ctx.nextId(), [0x01, varId, rpn], gotoTarget));
        } else {
          if (!slots) throw new Error(`Array "${arrName}" must be declared before runtime indexing.`);
          const rpn = compileExpression(valExpr, 'Array element value', null, null, ctx.variables, ir.requiredSensors);
          compileArrayDispatch(ir, ctx, slots, idxExpr, (slot, doneLbl) => {
            const varId = ctx.allocVar(slot);
            ir.addInstruction(new Instruction(Opcode.MAKE, ctx.nextId(), [0x01, varId, rpn], doneLbl));
          }, fallthroughLabel);
          if (!isLast) ir.addLabel(fallthroughLabel);
          i++;
          continue;
        }
      } else if (btype === 'knex_procedure_call') {
        const procName = fieldValue(block, 'NAME', '').trim();
        const procLbl = ctx.procLabels.get(procName);
        if (!procLbl) throw new Error(`Undefined procedure: ${procName}`);
        const argsRaw = fieldValue(block, 'ARGS', '').trim();
        if (argsRaw) {
          let argEntries = [];
          if (argsRaw.startsWith('{') || argsRaw.startsWith('[')) {
            const parsed = JSON.parse(argsRaw);
            if (Array.isArray(parsed)) {
              const pNames = ctx.procParams.get(procName) || [];
              argEntries = parsed.map((v, idx) => [pNames[idx] || `arg${idx}`, String(v)]);
            } else if (parsed && typeof parsed === 'object') {
              argEntries = Object.entries(parsed).map(([k, v]) => [k, String(v)]);
            }
          } else {
            const pNames = ctx.procParams.get(procName) || [];
            argEntries = argsRaw.split(',').map((part, idx) => {
              const eq = part.indexOf('=');
              if (eq >= 0) return [part.slice(0, eq).trim(), part.slice(eq + 1).trim()];
              return [pNames[idx] || `arg${idx}`, part.trim()];
            }).filter(([, v]) => v !== '');
          }
          for (const [pName, pExpr] of argEntries) {
            const varId = ctx.allocVar(pName.toLowerCase());
            const argRpn = compileExpression(pExpr, `Procedure arg ${pName}`, null, null, ctx.variables, ir.requiredSensors);
            ir.addInstruction(new Instruction(Opcode.MAKE, ctx.nextId(), [0x01, varId, argRpn], null));
          }
        }
        const timesExpr = fieldValue(block, 'TIMES', '1').trim() || '1';
        const timesRpn = compileExpression(timesExpr, 'Procedure call count', 1, 100, ctx.variables, ir.requiredSensors);
        ir.addInstruction(new Instruction(Opcode.GOSUB, ctx.nextId(), [procLbl, timesRpn], gotoTarget));
      } else if (btype === 'knex_procedure_return') {
        ir.addInstruction(new Instruction(Opcode.RETURN, ctx.nextId(), []));
        if (!isLast) ir.addLabel(fallthroughLabel);
        i++;
        continue;
      } else if (btype === 'knex_stop_thread') {
        ir.addInstruction(new Instruction(Opcode.STOP_THREAD, ctx.nextId(), []));
        if (!isLast) ir.addLabel(fallthroughLabel);
        i++;
        continue;
      } else if (btype === 'knex_stop_all_threads') {
        ir.addInstruction(new Instruction(Opcode.STOP_ALL_THREADS, ctx.nextId(), []));
        if (!isLast) ir.addLabel(fallthroughLabel);
        i++;
        continue;
      } else if (btype === 'knex_loop_break') {
        if (!loopCtx) throw new Error('knex_loop_break cannot be used outside a loop.');
        ir.addInstruction(new Instruction(Opcode.WAIT, ctx.nextId(), [compileSimpleNumber('0', 'Loop break', 0, 0)], loopCtx.exit));
        if (!isLast) ir.addLabel(fallthroughLabel);
        i++;
        continue;
      } else if (btype === 'knex_loop_continue') {
        if (!loopCtx) throw new Error('knex_loop_continue cannot be used outside a loop.');
        ir.addInstruction(new Instruction(Opcode.WAIT, ctx.nextId(), [compileSimpleNumber('0', 'Loop continue', 0, 0)], loopCtx.header));
        if (!isLast) ir.addLabel(fallthroughLabel);
        i++;
        continue;
      } else if (btype === 'knex_loop_forever') {
        const loopLbl = ctx.newLabel('forever');
        ir.addLabel(loopLbl);
        const body = expandChain(firstStatementBlock(block, 'DO'), ctx.navContext);
        if (body.length === 0) {
          ir.addInstruction(new Instruction(Opcode.WAIT, ctx.nextId(), [compileSimpleNumber('0.05', 'Loop tick', 0, 60)], loopLbl));
        } else {
          compileBlockSequence(ir, body, ctx, loopLbl, true, { header: loopLbl, exit: fallthroughLabel });
        }
        if (!isLast) {
          ir.addLabel(fallthroughLabel);
        }
        i++;
        continue;
      } else if (btype === 'knex_while' || btype === 'knex_wait_until') {
        const condText = fieldValue(block, 'CONDITION', btype === 'knex_wait_until' ? 'button(1) == 1' : 'distance(1) > 0');
        const condAst = parseCondition(condText);
        const loopCheckLbl = ctx.newLabel('while_chk');
        const loopBodyLbl = ctx.newLabel('while_body');
        const afterLbl = fallthroughLabel;
        ir.addLabel(loopCheckLbl);
        if (btype === 'knex_wait_until') {
          emitConditionJump(ir, condAst, ctx, afterLbl, loopBodyLbl);
          ir.addLabel(loopBodyLbl);
          ir.addInstruction(new Instruction(Opcode.WAIT, ctx.nextId(), [compileSimpleNumber('0.05', 'Wait poll', 0, 60)], loopCheckLbl));
        } else {
          emitConditionJump(ir, condAst, ctx, loopBodyLbl, afterLbl);
          ir.addLabel(loopBodyLbl);
          const body = expandChain(firstStatementBlock(block, 'DO'), ctx.navContext);
          if (body.length === 0) {
            ir.addInstruction(new Instruction(Opcode.WAIT, ctx.nextId(), [compileSimpleNumber('0.05', 'Loop tick', 0, 60)], loopCheckLbl));
          } else {
            compileBlockSequence(ir, body, ctx, loopCheckLbl, true, { header: loopCheckLbl, exit: afterLbl });
          }
        }
        if (!isLast) ir.addLabel(afterLbl);
        i++;
        continue;
      } else if (btype === 'knex_switch_case') {
        const expr = fieldValue(block, 'EXPRESSION', fieldValue(block, 'VARIABLE', 'state')).trim();
        const cases = [];
        const casesJsonRaw = fieldValue(block, 'CASES', '').trim();
        if (casesJsonRaw) {
          const parsedCases = JSON.parse(casesJsonRaw);
          if (Array.isArray(parsedCases)) {
            parsedCases.forEach((entry, idx) => {
              const val = (entry && typeof entry === 'object') ? String(entry.value ?? entry.case ?? idx) : String(entry);
              const stmtName = (entry && typeof entry === 'object' && entry.input)
                ? entry.input
                : (firstStatementBlock(block, `CASE${idx}`) ? `CASE${idx}` : `DO${idx + 1}`);
              cases.push({ val, blocks: expandChain(firstStatementBlock(block, stmtName), ctx.navContext) });
            });
          }
        } else {
          for (let cIdx = 1; cIdx <= 10; cIdx++) {
            const cVal = fieldValue(block, `CASE${cIdx}`, '').trim();
            const cStmt = firstStatementBlock(block, `DO${cIdx}`);
            if (cVal || cStmt) {
              cases.push({ val: cVal || String(cIdx), blocks: expandChain(cStmt, ctx.navContext) });
            }
          }
        }
        const defaultBlocks = expandChain(firstStatementBlock(block, 'DEFAULT'), ctx.navContext);
        const afterLbl = fallthroughLabel;
        if (cases.length === 0) {
          if (defaultBlocks.length > 0) {
            compileBlockSequence(ir, defaultBlocks, ctx, afterLbl, true, loopCtx);
          } else if (isLast && onDoneGoto) {
            ir.addInstruction(new Instruction(Opcode.NOP, ctx.nextId(), [], afterLbl));
          }
        } else {
          for (let cIdx = 0; cIdx < cases.length; cIdx++) {
            const c = cases[cIdx];
            const isLastCase = cIdx === cases.length - 1;
            const thenLbl = ctx.newLabel('case_then');
            const nextCaseLbl = isLastCase ? (defaultBlocks.length > 0 ? ctx.newLabel('case_default') : afterLbl) : ctx.newLabel('case_next');
            const condAst = parseCondition(`${expr} == ${c.val}`);
            emitConditionJump(ir, condAst, ctx, thenLbl, nextCaseLbl);
            ir.addLabel(thenLbl);
            if (c.blocks.length === 0) {
              ir.addInstruction(new Instruction(Opcode.NOP, ctx.nextId(), [], afterLbl));
            } else {
              compileBlockSequence(ir, c.blocks, ctx, afterLbl, true, loopCtx);
            }
            if (!isLastCase || defaultBlocks.length > 0) {
              ir.addLabel(nextCaseLbl);
            }
          }
          if (defaultBlocks.length > 0) {
            compileBlockSequence(ir, defaultBlocks, ctx, afterLbl, true, loopCtx);
          }
        }
        if (!isLast) ir.addLabel(afterLbl);
        i++;
        continue;
      } else if ([
        'knex_if_condition',
        'knex_if_variable',
        'knex_if_sensor_distance',
        'knex_if_sensor_light',
        'knex_if_sensor_color',
        'knex_if_boolean',
      ].includes(btype)) {
        let condText;
        if (btype === 'knex_if_variable') {
          const left = fieldValue(block, 'LEFT', fieldValue(block, 'VAR', 'count'));
          const op = fieldValue(block, 'OPERATOR', fieldValue(block, 'OP', '<'));
          const right = fieldValue(block, 'RIGHT', fieldValue(block, 'VALUE', '3'));
          condText = `${left} ${op} ${right}`;
        } else if (btype === 'knex_if_sensor_distance') {
          const port = fieldValue(block, 'PORT', '1');
          const op = fieldValue(block, 'OPERATOR', fieldValue(block, 'OP', '<'));
          const thresh = fieldValue(block, 'THRESHOLD', fieldValue(block, 'VALUE', '150'));
          condText = `distance(${port}) ${op} ${thresh}`;
        } else if (btype === 'knex_if_sensor_light') {
          const channel = fieldValue(block, 'CHANNEL', 'light').trim().toLowerCase();
          const port = fieldValue(block, 'PORT', '1');
          const op = fieldValue(block, 'OPERATOR', fieldValue(block, 'OP', '>'));
          const thresh = fieldValue(block, 'THRESHOLD', fieldValue(block, 'VALUE', '50'));
          condText = `${channel}(${port}) ${op} ${thresh}`;
        } else if (btype === 'knex_if_sensor_color') {
          const port = fieldValue(block, 'PORT', '1');
          const op = fieldValue(block, 'OPERATOR', fieldValue(block, 'OP', '=='));
          const rawColor = fieldValue(block, 'COLOR', 'red').trim().toLowerCase();
          const colorVal = COLOR_IDS[rawColor] !== undefined ? COLOR_IDS[rawColor] : rawColor;
          condText = `color(${port}) ${op} ${colorVal}`;
        } else if (btype === 'knex_if_boolean') {
          const explicitCond = fieldValue(block, 'CONDITION', '');
          if (explicitCond) {
            condText = explicitCond;
          } else {
            condText = `button(${fieldValue(block, 'PORT', '1')}) ${fieldValue(block, 'OP', '==')} ${fieldValue(block, 'VALUE', '1')}`;
          }
        } else {
          condText = fieldValue(block, 'CONDITION', '1 == 1');
        }
        const condAst = parseCondition(condText);
        const thenLbl = ctx.newLabel('if_then');
        const elseLbl = ctx.newLabel('if_else');
        const afterLbl = fallthroughLabel;
        const elseBlocks = expandChain(firstStatementBlock(block, 'ELSE'), ctx.navContext);
        const hasElse = elseBlocks.length > 0;
        emitConditionJump(ir, condAst, ctx, thenLbl, hasElse ? elseLbl : afterLbl);

        ir.addLabel(thenLbl);
        const thenHead = firstStatementBlock(block, 'THEN') || firstStatementBlock(block, 'DO');
        const thenBlocks = expandChain(thenHead, ctx.navContext);
        if (thenBlocks.length === 0) {
          ir.addInstruction(new Instruction(Opcode.NOP, ctx.nextId(), [], afterLbl));
        } else {
          compileBlockSequence(ir, thenBlocks, ctx, afterLbl, true, loopCtx);
        }

        if (hasElse) {
          ir.addLabel(elseLbl);
          compileBlockSequence(ir, elseBlocks, ctx, afterLbl, true, loopCtx);
        }
        if (!isLast) ir.addLabel(afterLbl);
        i++;
        continue;
      } else {
        throw new Error(`Block "${btype}" is not supported by the offline JS compiler yet.`);
      }

      if (!isLast) {
        ir.addLabel(fallthroughLabel);
      }
      i++;
    }
  }

  function emitConditionJump(ir, condAst, ctx, trueLabel, falseLabel) {
    if (condAst.type === 'compare') {
      const cmp = CMP_MAP[condAst.op];
      if (cmp === undefined) throw new Error(`Unsupported comparison operator: ${condAst.op}`);
      const leftRpn = compileExpression(condAst.left, 'Condition left', null, null, ctx.variables, ir.requiredSensors);
      const rightRpn = compileExpression(condAst.right, 'Condition right', null, null, ctx.variables, ir.requiredSensors);
      ir.addInstruction(new Instruction(Opcode.DECISION, ctx.nextId(), [cmp, leftRpn, rightRpn, falseLabel], trueLabel));
      return;
    }
    if (condAst.type === 'not') {
      emitConditionJump(ir, condAst.child, ctx, falseLabel, trueLabel);
      return;
    }
    if (condAst.type === 'and') {
      for (let idx = 0; idx < condAst.children.length; idx++) {
        const isLast = idx === condAst.children.length - 1;
        const nextCheck = isLast ? trueLabel : ctx.newLabel('and_next');
        emitConditionJump(ir, condAst.children[idx], ctx, nextCheck, falseLabel);
        if (!isLast) ir.addLabel(nextCheck);
      }
      return;
    }
    if (condAst.type === 'or') {
      for (let idx = 0; idx < condAst.children.length; idx++) {
        const isLast = idx === condAst.children.length - 1;
        const nextCheck = isLast ? falseLabel : ctx.newLabel('or_next');
        emitConditionJump(ir, condAst.children[idx], ctx, trueLabel, nextCheck);
        if (!isLast) ir.addLabel(nextCheck);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Public Entrypoint: compileWorkspace(workspaceXml, programName, options)
  // ---------------------------------------------------------------------------

  function compileWorkspace(workspaceXml, programName = 'Blockly Program', options = {}) {
    if (programName && typeof programName === 'object') {
      options = programName;
      programName = options.programName || 'Blockly Program';
    }
    if (typeof programName !== 'string') {
      throw new Error('Program name must be a string.');
    }

    const xmlRoot = parseXmlTree(workspaceXml);
    const audioData = preprocessAudioBlocks(xmlRoot, options && options.soundSampleRate);
    const topBlocks = (xmlRoot.children || []).filter((c) => c.tag === 'block');
    const starts = topBlocks.filter((b) => b.attrs.type === 'knex_start');
    if (starts.length !== 1) {
      throw new Error('Workspace must contain exactly one "when program starts" block.');
    }

    const threadDefs = topBlocks.filter((b) => b.attrs.type === 'knex_thread_def');
    if (1 + threadDefs.length > 16) {
      throw new Error(`K'NEX controller supports at most 16 threads (got ${1 + threadDefs.length}).`);
    }

    const procDefs = topBlocks.filter((b) => b.attrs.type === 'knex_procedure_def');
    const otherTop = topBlocks.filter((b) => !['knex_start', 'knex_thread_def', 'knex_procedure_def'].includes(b.attrs.type));
    if (otherTop.length > 0) {
      throw new Error('Top-level blocks must be the program start chart, a thread definition, or a named procedure definition.');
    }

    const ir = new ProgramIR(programName);
    let idCounter = 2;
    let labelCounter = 1;
    let nextVarId = 5; // 5..15 user registers
    const variables = {};

    const ctx = {
      variables,
      procLabels: new Map(),
      procParams: new Map(),
      arrays: new Map(),
      navContext: { left: 'A', right: 'B', wheelDiameter: 54.0, trackWidth: 135.0 },
      nextId: () => idCounter++,
      newLabel: (prefix) => new Label(`${prefix}_${labelCounter++}`),
      allocVar: (name) => {
        const key = name.toLowerCase();
        if (Object.prototype.hasOwnProperty.call(variables, key)) return variables[key];
        if (nextVarId > 15) throw new Error('Exceeded maximum of 11 user variables (registers 5..15).');
        variables[key] = nextVarId++;
        return variables[key];
      },
    };

    for (const pDef of procDefs) {
      const pName = fieldValue(pDef, 'NAME', '').trim();
      if (!pName) throw new Error('Procedure definition must have a name.');
      ctx.procLabels.set(pName, ctx.newLabel(`proc_${pName.replace(/\W+/g, '_')}`));
      const paramsRaw = fieldValue(pDef, 'PARAMS', '').trim();
      if (paramsRaw) {
        let pList = [];
        if (paramsRaw.startsWith('[')) {
          const parsed = JSON.parse(paramsRaw);
          if (Array.isArray(parsed)) pList = parsed.map((x) => String(x).trim()).filter(Boolean);
        } else {
          pList = paramsRaw.split(',').map((s) => s.trim()).filter(Boolean);
        }
        ctx.procParams.set(pName, pList);
      }
    }

    const joinedThreads = new Set();
    for (const blk of iterBlocks(xmlRoot)) {
      if (blk.attrs && blk.attrs.type === 'knex_thread_join') {
        const jt = fieldValue(blk, 'NAME', '').trim();
        if (jt) joinedThreads.add(jt);
      }
    }
    const threadNames = threadDefs.map((tDef, idx) => fieldValue(tDef, 'NAME', `thread_${idx + 1}`).trim());
    if (joinedThreads.size > 0) {
      const known = new Set(threadNames);
      for (const jt of joinedThreads) {
        if (!known.has(jt)) {
          throw new Error(`Thread '${jt}' not found for join.`);
        }
        ctx.allocVar(`__th_${jt}_done`);
      }
    }

    // Main thread
    const mainStartLbl = ctx.newLabel('main_start');
    const mainEndLbl = ctx.newLabel('main_end');
    ir.threadEntries.push(mainStartLbl);
    ir.addLabel(mainStartLbl);
    ir.addInstruction(new Instruction(Opcode.THREAD_START, 0));

    const startBlocks = expandChain(firstStatementBlock(starts[0], 'DO'), ctx.navContext);
    if (startBlocks.length === 0) {
      throw new Error('Connect at least one supported block beneath "when program starts".');
    }

    const hasMotorRun = startBlocks.some((b) => ['knex_motor_run', 'knex_motor_rotations', 'knex_motor_pair'].includes(b.attrs.type));
    const lastBlock = startBlocks[startBlocks.length - 1];
    const lastStopAll = lastBlock && lastBlock.attrs.type === 'knex_stop_motors' && normalizeStopTarget(fieldValue(lastBlock, 'MOTOR', 'all')) === 'all';
    if (hasMotorRun && !lastStopAll) {
      startBlocks.push(makeBlockNode('knex_stop_motors', { MOTOR: 'all' }));
    }

    compileBlockSequence(ir, startBlocks, ctx, mainEndLbl, false);
    ir.addLabel(mainEndLbl);
    ir.addInstruction(new Instruction(Opcode.STOP_THREAD, 1));

    // Background threads
    for (let tIdx = 0; tIdx < threadDefs.length; tIdx++) {
      const tDef = threadDefs[tIdx];
      const tName = threadNames[tIdx];
      const tLbl = ctx.newLabel('thread_start');
      const tEndLbl = ctx.newLabel('thread_end');
      ir.threadEntries.push(tLbl);
      ir.addLabel(tLbl);
      ir.addInstruction(new Instruction(Opcode.THREAD_START, 0));
      const tBlocks = expandChain(firstStatementBlock(tDef, 'DO'), ctx.navContext);
      if (joinedThreads.has(tName)) {
        tBlocks.push(makeBlockNode('knex_variable_set', { NAME: `__th_${tName}_done`, VALUE: '1' }));
      }
      if (tBlocks.length > 0) {
        compileBlockSequence(ir, tBlocks, ctx, tEndLbl, false);
      }
      ir.addLabel(tEndLbl);
      ir.addInstruction(new Instruction(Opcode.STOP_THREAD, 1));
    }

    // Procedures
    for (const pDef of procDefs) {
      const pName = fieldValue(pDef, 'NAME', '').trim();
      const pLbl = ctx.procLabels.get(pName);
      const pRetLbl = ctx.newLabel('proc_ret');
      ir.addLabel(pLbl);
      ir.addInstruction(new Instruction(Opcode.PROCEDURE_START, ctx.nextId()));
      const pBlocks = expandChain(firstStatementBlock(pDef, 'DO'), ctx.navContext);
      if (pBlocks.length > 0) {
        compileBlockSequence(ir, pBlocks, ctx, pRetLbl, false);
      }
      ir.addLabel(pRetLbl);
      ir.addInstruction(new Instruction(Opcode.RETURN, ctx.nextId()));
    }

    const ts = options.compiledAt instanceof Date ? options.compiledAt : new Date();
    return buildManifestFromIR(ir, 'knexflow-js (offline bytecode compiler)', ts, variables, audioData);
  }

  const api = {
    Opcode,
    PROGRAM_HEADER_LENGTH,
    CONTROL_PROGRAM_CAPACITY,
    compileExpression,
    compileSimpleNumber,
    parseCondition,
    compileWorkspace,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.KnexBytecodeCompiler = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
