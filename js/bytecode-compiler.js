/**
 * Pure-JavaScript Blockly XML -> K'NEX Control Box Bytecode Compiler.
 *
 * Enables 100% offline on-device compilation on Android WebView and WebHID
 * browsers without requiring a Python backend. Coexists with the Python
 * compiler (used by Tauri desktop and `knexflow studio`).
 */
(function (root) {
  'use strict';

  const Opcode = Object.freeze({
    THREAD_START: 0x01,
    PROCEDURE_START: 0x02,
    STOP_THREAD: 0x03,
    STOP_ALL_THREADS: 0x04,
    GOSUB: 0x05,
    RETURN: 0x06,
    NOP: 0x07,
    SET_OUTPUTS: 0x08,
    SET_MOTORS: 0x09,
    OUTPUT_SOUND: 0x0A,
    OUTPUT_IMAGE: 0x0B,
    WAIT: 0x0C,
    MAKE: 0x0D,
    DECISION: 0x0E,
    OUTPUT_TEXT: 0x0F,
  });

  const GOTO_FLAG = 0x80;
  const PROGRAM_HEADER_LENGTH = 136;
  const CONTROL_PROGRAM_CAPACITY = 0x8000; // 32 KB
  const IMAGE_AREA_CAPACITY = 0x8000; // 32 KB
  const SOUND_AREA_CAPACITY = 0x20000; // 128 KB (131072 bytes)
  const MAX_COMPILER_NAME_LENGTH = 25;
  const MAX_WORKSPACE_XML_LENGTH = 1048576;

  // ---------------------------------------------------------------------------
  // Offline Audio / ISD2130 Synthesis & Sound Area Packing
  // ---------------------------------------------------------------------------

  const AUDIO_SAMPLE_RATE = 8000;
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
    chirp: { startFreq: 600, endFreq: 1400, duration: 0.15, waveform: 'sine' },
    laser: { startFreq: 1400, endFreq: 260, duration: 0.22, waveform: 'sawtooth' },
    powerup: { startFreq: 330, endFreq: 990, duration: 0.35, waveform: 'square' },
    alert: { startFreq: 950, endFreq: 480, duration: 0.28, waveform: 'square' },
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

  function synthesizeSegmentPcm(startFreq, endFreq, durationSec, waveform = 'square') {
    const numSamples = Math.max(64, Math.min(AUDIO_SAMPLE_RATE * 6, Math.round(durationSec * AUDIO_SAMPLE_RATE)));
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
      phase += (2 * Math.PI * freq) / AUDIO_SAMPLE_RATE;
      let raw;
      if (waveform === 'sine') {
        raw = Math.sin(phase);
      } else if (waveform === 'sawtooth') {
        const cyc = (phase / (2 * Math.PI)) % 1;
        raw = 2 * cyc - 1;
      } else if (waveform === 'triangle') {
        const cyc = (phase / (2 * Math.PI)) % 1;
        raw = 1 - 4 * Math.abs(Math.round(cyc - 0.25) - (cyc - 0.25));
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

  function synthesizeMelodyPcm(notes) {
    const chunks = notes.map(([noteOrFreq, dur]) => {
      const freq = typeof noteOrFreq === 'number'
        ? noteOrFreq
        : (NOTE_FREQS[String(noteOrFreq).trim().toUpperCase()] ?? 440);
      return synthesizeSegmentPcm(freq, freq, Math.max(0.05, Number(dur) || 0.2), 'square');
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

  function preprocessAudioBlocks(xmlRoot) {
    const encoder = getIsd2130Encoder();
    const audioCues = getAudioCues();
    const keyToIndex = new Map();
    const payloads = [];
    const AUDIO_BLOCK_TYPES = [
      'knex_play_melody',
      'knex_play_note',
      'knex_tone',
      'knex_play_synth',
      'knex_synth_custom',
      'knex_audio_cue',
      'knex_voice_say',
    ];

    for (const block of iterBlocks(xmlRoot)) {
      const btype = block.attrs.type || '';
      if (!AUDIO_BLOCK_TYPES.includes(btype)) {
        continue;
      }
      if (!encoder) {
        throw new Error('ISD2130 audio encoder (isd2130-encoder.js) is required to compile audio blocks offline.');
      }

      const vol = Math.max(0, Math.min(100, parseInt(fieldValue(block, 'VOLUME', '100'), 10) || 100));
      let action = 1;
      let key;
      let pcm;

      if (btype === 'knex_play_melody') {
        const melody = fieldValue(block, 'MELODY', 'lion_fanfare').toLowerCase();
        key = `melody:${melody}`;
        if (!keyToIndex.has(key)) {
          const notes = MELODY_PRESETS[melody] || MELODY_PRESETS.lion_fanfare;
          pcm = synthesizeMelodyPcm(notes);
        }
      } else if (btype === 'knex_play_note') {
        const note = fieldValue(block, 'NOTE', 'C4').toUpperCase();
        const dur = Math.max(0.05, Math.min(5.0, parseFloat(fieldValue(block, 'DURATION', '0.5')) || 0.5));
        key = `note:${note}:${dur.toFixed(3)}`;
        if (!keyToIndex.has(key)) {
          const freq = NOTE_FREQS[note] ?? 261.63;
          pcm = synthesizeSegmentPcm(freq, freq, dur, 'square');
        }
      } else if (btype === 'knex_tone') {
        const freq = Math.max(50, Math.min(4000, parseFloat(fieldValue(block, 'FREQ', '440')) || 440));
        const dur = Math.max(0.05, Math.min(5.0, parseFloat(fieldValue(block, 'DURATION', '0.5')) || 0.5));
        key = `tone:${freq.toFixed(1)}:${dur.toFixed(3)}`;
        if (!keyToIndex.has(key)) {
          pcm = synthesizeSegmentPcm(freq, freq, dur, 'square');
        }
      } else if (btype === 'knex_play_synth') {
        const presetName = fieldValue(block, 'PRESET', 'beep').toLowerCase();
        key = `synth:${presetName}`;
        if (!keyToIndex.has(key)) {
          const p = SYNTH_PRESETS[presetName] || SYNTH_PRESETS.beep;
          pcm = synthesizeSegmentPcm(p.startFreq, p.endFreq, p.duration, p.waveform);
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
            pcm = Int16Array.from(audioCues.synthesizeCuePcm(cueName, AUDIO_SAMPLE_RATE));
          }
        } else {
          const prompt = audioCues.canonicalVoicePrompt(fieldValue(block, 'PROMPT', 'ready'));
          key = `voice:${prompt}`;
          if (!keyToIndex.has(key)) {
            pcm = Int16Array.from(audioCues.synthesizeVoicePcm(prompt, AUDIO_SAMPLE_RATE));
          }
        }
      } else {
        const wf = fieldValue(block, 'WAVEFORM', 'square').toLowerCase();
        const sf = Math.max(20, Math.min(4000, parseFloat(fieldValue(block, 'START_FREQ', '150')) || 150));
        const ef = Math.max(20, Math.min(4000, parseFloat(fieldValue(block, 'END_FREQ', '600')) || 600));
        const dur = Math.max(0.05, Math.min(5.0, parseFloat(fieldValue(block, 'DURATION', '0.25')) || 0.25));
        key = `custom:${wf}:${sf.toFixed(1)}:${ef.toFixed(1)}:${dur.toFixed(3)}`;
        if (!keyToIndex.has(key)) {
          pcm = synthesizeSegmentPcm(sf, ef, dur, wf);
        }
      }

      if (!keyToIndex.has(key)) {
        keyToIndex.set(key, payloads.length);
        const compressed = encoder.isd2130Encode(pcm, AUDIO_SAMPLE_RATE, 'high');
        payloads.push(compressed instanceof Uint8Array ? compressed : new Uint8Array(compressed));
      }
      rewriteToSoundOutput(block, keyToIndex.get(key), vol, action);
    }

    if (payloads.length === 0) {
      return null;
    }

    const { area, usableLength, checksum } = buildSoundArea(payloads);
    return {
      soundArea: bytesToBase64(area),
      soundLength: usableLength,
      soundChecksum: checksum,
      sounds: payloads.map((p) => bytesToBase64(p)),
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

  const SUPPORTED_BLOCKS = Object.freeze([
    'knex_motor_run',
    'knex_motor_rotations',
    'knex_motor_pair',
    'knex_wait',
    'knex_repeat',
    'knex_stop_motors',
    'knex_output_value',
    'knex_sensor_led',
    'knex_sensor_gain',
    'knex_display_text',
    'knex_display_clear',
    'knex_display_image',
    'knex_while',
    'knex_procedure_call',
    'knex_procedure_def',
  ]);

  // ---------------------------------------------------------------------------
  // Lightweight XML Parser (works identically in Browser & Node.js)
  // ---------------------------------------------------------------------------

  function decodeXmlEntities(str) {
    return str
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }

  function parseXmlTree(xmlString) {
    if (typeof xmlString !== 'string' || !xmlString.trim()) {
      throw new Error('Workspace XML must be present.');
    }
    if (xmlString.length > MAX_WORKSPACE_XML_LENGTH) {
      throw new Error('Workspace XML must be smaller than 1 MB.');
    }
    const upper = xmlString.toUpperCase();
    if (upper.includes('<!DOCTYPE') || upper.includes('<!ENTITY')) {
      throw new Error('Workspace XML must not contain a DTD or entity declaration.');
    }

    const stripped = xmlString
      .replace(/<\?[\s\S]*?\?>/g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .trim();

    const stack = [];
    let rootNode = null;
    const tokenRe = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    let match;

    while ((match = tokenRe.exec(stripped)) !== null) {
      if (match[5] !== undefined) {
        if (stack.length > 0) {
          stack[stack.length - 1].text += decodeXmlEntities(match[5]);
        }
        continue;
      }

      const isClosing = match[1] === '/';
      const rawTag = match[2];
      const tag = rawTag.includes(':') ? rawTag.split(':').pop() : rawTag;
      const attrStr = match[3] || '';
      const selfClosing = match[4] === '/';

      if (isClosing) {
        if (stack.length === 0 || stack[stack.length - 1].tag !== tag) {
          throw new Error(`Invalid Blockly workspace XML: mismatched closing tag </${rawTag}>.`);
        }
        stack.pop();
        continue;
      }

      const attrs = {};
      const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let aMatch;
      while ((aMatch = attrRe.exec(attrStr)) !== null) {
        attrs[aMatch[1]] = decodeXmlEntities(aMatch[2] !== undefined ? aMatch[2] : aMatch[3]);
      }

      const node = { tag, attrs, children: [], text: '' };
      if (stack.length === 0) {
        if (rootNode !== null) {
          throw new Error('Invalid Blockly workspace XML: multiple root elements.');
        }
        rootNode = node;
      } else {
        stack[stack.length - 1].children.push(node);
      }

      if (!selfClosing) {
        stack.push(node);
      }
    }

    if (stack.length > 0 || !rootNode) {
      throw new Error('Invalid Blockly workspace XML.');
    }
    if (rootNode.tag !== 'xml') {
      throw new Error('Request must contain Blockly workspace XML.');
    }
    return rootNode;
  }

  function childElements(node, tagName) {
    return (node.children || []).filter((c) => !tagName || c.tag === tagName);
  }

  function fieldValue(block, name, defaultVal) {
    for (const f of childElements(block, 'field')) {
      if (f.attrs.name === name) {
        return (f.text || '').trim();
      }
    }
    return defaultVal;
  }

  function firstStatementBlock(block, name) {
    const matches = (block.children || []).filter(
      (c) => (c.tag === 'statement' || c.tag === 'value') && c.attrs.name === name
    );
    if (matches.length > 1) {
      throw new Error(`Block has more than one "${name}" input.`);
    }
    if (matches.length === 0) return null;
    const nested = (matches[0].children || []).filter(
      (c) => c.tag === 'block' || c.tag === 'shadow'
    );
    if (nested.length > 1) {
      throw new Error(`Block input "${name}" contains multiple blocks.`);
    }
    return nested[0] || null;
  }

  function makeBlockNode(type, fields) {
    const children = Object.entries(fields).map(([name, val]) => ({
      tag: 'field',
      attrs: { name },
      children: [],
      text: String(val),
    }));
    return { tag: 'block', attrs: { type }, children, text: '' };
  }

  function* iterBlocks(node) {
    if (node.tag === 'block') yield node;
    for (const c of node.children || []) {
      yield* iterBlocks(c);
    }
  }

  // ---------------------------------------------------------------------------
  // Binary Helpers & Two-Pass Symbolic Assembler (IR -> Bytecode)
  // ---------------------------------------------------------------------------

  function float32Be(value) {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setFloat32(0, value, false);
    return Array.from(new Uint8Array(buf));
  }

  function u16Be(value) {
    return [(value >> 8) & 0xFF, value & 0xFF];
  }

  function encodeUtf16Be(str) {
    const out = [];
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      out.push((code >> 8) & 0xFF, code & 0xFF);
    }
    return out;
  }

  function bytesToBase64(bytes) {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes).toString('base64');
    }
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray ? bytes.subarray(i, i + chunk) : bytes.slice(i, i + chunk));
    }
    return btoa(binary);
  }

  class Label {
    constructor(name) {
      this.kind = 'label';
      this.name = name;
    }
  }

  class Instruction {
    constructor(opcode, compileId, operands = [], gotoTarget = null, comment = '') {
      this.kind = 'instruction';
      this.opcode = opcode;
      this.compileId = compileId;
      this.operands = operands;
      this.gotoTarget = gotoTarget;
      this.comment = comment;
    }
  }

  class ProgramIR {
    constructor(programName = 'Blockly Program') {
      this.items = [];
      this.programName = programName;
      this.requiredMotors = new Set();
      this.requiredOutputs = new Set();
      this.requiredSensors = new Map();
      this.configuredSensorLeds = new Map();
      this.configuredSensorGains = new Map();
      this.threadEntries = [];
    }

    addInstruction(instr) {
      this.items.push(instr);
      return instr;
    }

    addLabel(nameOrLabel) {
      const lbl = nameOrLabel instanceof Label ? nameOrLabel : new Label(nameOrLabel);
      this.items.push(lbl);
      return lbl;
    }
  }

  function assembleIR(ir, baseAddress = PROGRAM_HEADER_LENGTH) {
    const labelAddresses = new Map();
    let currentAddress = baseAddress;

    // Pass 1: compute byte offsets
    for (const item of ir.items) {
      if (item.kind === 'label') {
        if (labelAddresses.has(item.name)) {
          throw new Error(`Duplicate label definition: ${item.name}`);
        }
        labelAddresses.set(item.name, currentAddress);
        continue;
      }
      let instrLen = 3; // 1 byte header + 2 bytes compileId
      for (const op of item.operands) {
        if (Array.isArray(op) || op instanceof Uint8Array) {
          instrLen += op.length;
        } else if (typeof op === 'number') {
          instrLen += 1;
        } else if (op instanceof Label) {
          instrLen += 2;
        } else {
          throw new Error(`Unsupported operand in instruction: ${op}`);
        }
      }
      if (item.gotoTarget !== null) {
        instrLen += 2;
      }
      currentAddress += instrLen;
    }

    // Pass 2: emit bytes
    const code = [];
    for (const item of ir.items) {
      if (item.kind === 'label') continue;
      let header = item.opcode & 0x7F;
      if (item.gotoTarget !== null) {
        header |= GOTO_FLAG;
      }
      code.push(header, ...u16Be(item.compileId));

      for (const op of item.operands) {
        if (Array.isArray(op) || op instanceof Uint8Array) {
          for (let i = 0; i < op.length; i++) code.push(op[i] & 0xFF);
        } else if (typeof op === 'number') {
          code.push(op & 0xFF);
        } else if (op instanceof Label) {
          if (!labelAddresses.has(op.name)) {
            throw new Error(`Undefined label referenced in operand: ${op.name}`);
          }
          code.push(...u16Be(labelAddresses.get(op.name)));
        }
      }

      if (item.gotoTarget !== null) {
        if (!labelAddresses.has(item.gotoTarget.name)) {
          throw new Error(`Undefined goto target label: ${item.gotoTarget.name}`);
        }
        code.push(...u16Be(labelAddresses.get(item.gotoTarget.name)));
      }
    }

    return { code: new Uint8Array(code), labelAddresses };
  }

  // ---------------------------------------------------------------------------
  // RPN Expression Compiler & Condition Parser
  // ---------------------------------------------------------------------------

  function compileExpression(expression, name, minimum = null, maximum = null, variables = null, requiredSensors = null) {
    if (typeof expression !== 'string' || !expression || expression.length > 128 || /[\x00-\x1f]/.test(expression)) {
      throw new Error(`${name} must be present, at most 128 characters, and contain no control characters.`);
    }

    let pos = 0;
    const peek = () => {
      while (pos < expression.length && /\s/.test(expression[pos])) pos++;
      return pos < expression.length ? expression[pos] : '';
    };
    const consume = () => {
      const ch = peek();
      if (ch) pos++;
      return ch;
    };

    function parseExpr(depth = 0) {
      if (depth > 32) throw new Error(`${name} expression is nested too deeply.`);
      let { code, constants } = parseTerm(depth);
      while (peek() === '+' || peek() === '-') {
        const op = consume();
        const right = parseTerm(depth);
        code = code.concat(right.code, [op === '+' ? 0x01 : 0x02]);
        constants = constants.concat(right.constants);
      }
      return { code, constants };
    }

    function parseTerm(depth) {
      let { code, constants } = parseFactor(depth);
      while (peek() === '*' || peek() === '/' || peek() === '%') {
        const op = consume();
        const right = parseFactor(depth);
        if (op === '%') {
          if (constants.length === 1 && right.constants.length === 1 && code[0] === 0x07 && right.code[0] === 0x07) {
            if (right.constants[0] === 0) throw new Error('Modulo by zero is not allowed.');
            const modVal = constants[0] % right.constants[0];
            return { code: [0x07, ...float32Be(modVal)], constants: [modVal] };
          }
          throw new Error(`${name} with runtime variables does not support modulo opcode in RPN.`);
        }
        code = code.concat(right.code, [op === '*' ? 0x03 : 0x04]);
        constants = constants.concat(right.constants);
      }
      return { code, constants };
    }

    function parseFactor(depth) {
      const unaryMinus = peek() === '-';
      if (unaryMinus) consume();
      const atom = parseAtom(depth);
      if (unaryMinus) atom.code.push(0x05);
      return atom;
    }

    function parseAtom(depth) {
      if (peek() === '(') {
        consume();
        const inner = parseExpr(depth + 1);
        if (consume() !== ')') throw new Error(`${name} expression has unmatched parentheses.`);
        return inner;
      }

      if (/[A-Za-z_]/.test(peek())) {
        let token = '';
        while (peek() && /[A-Za-z0-9_]/.test(peek())) token += consume();
        const lower = token.toLowerCase();

        // Constant-folded math functions
        if (peek() === '(' && ['abs', 'sin', 'cos', 'sqrt', 'log2', 'min', 'max', 'clamp', 'pow'].includes(lower)) {
          consume();
          const args = [parseExpr(depth + 1)];
          while (peek() === ',') {
            consume();
            args.push(parseExpr(depth + 1));
          }
          if (consume() !== ')') throw new Error(`Expected ')' in ${lower}() in ${name} expression.`);
          if (args.every((a) => a.constants.length === 1 && a.code[0] === 0x07)) {
            const vals = args.map((a) => a.constants[0]);
            let res = 0;
            if (lower === 'abs') res = Math.abs(vals[0]);
            else if (lower === 'sin') res = Number(Math.sin((vals[0] * Math.PI) / 180).toFixed(6));
            else if (lower === 'cos') res = Number(Math.cos((vals[0] * Math.PI) / 180).toFixed(6));
            else if (lower === 'sqrt') {
              if (vals[0] < 0) throw new Error('sqrt() domain error.');
              res = Number(Math.sqrt(vals[0]).toFixed(6));
            } else if (lower === 'log2') {
              if (vals[0] <= 0) throw new Error('log2() domain error.');
              res = Number(Math.log2(vals[0]).toFixed(6));
            } else if (lower === 'min') res = Math.min(vals[0], vals[1]);
            else if (lower === 'max') res = Math.max(vals[0], vals[1]);
            else if (lower === 'clamp') res = Math.min(Math.max(vals[0], vals[1]), vals[2]);
            else if (lower === 'pow') res = Number(Math.pow(vals[0], vals[1]).toFixed(6));
            return { code: [0x07, ...float32Be(res)], constants: [res] };
          }
          throw new Error(`${lower}() with runtime variables must be assigned via 'set var = ${lower}(...)'.`);
        }

        const sensorFns = new Set([
          'distance', 'sensor', 'button', 'switch',
          'light', 'light1', 'light2', 'lightdiff', 'light_diff',
          'color', 'colour', 'color1', 'colour1', 'color2', 'colour2',
          'colorrange', 'colourrange', 'color_range', 'colour_range', 'sound',
        ]);
        if (peek() === '(' && sensorFns.has(lower)) {
          consume();
          let portStr = '';
          while (/\d/.test(peek())) portStr += consume();
          if (!portStr) throw new Error(`Sensor port number expected in ${name} expression.`);
          if (consume() !== ')') throw new Error(`Expected ')' after sensor port in ${name} expression.`);
          const port = parseInt(portStr, 10);
          if (lower === 'sound' && port === 7) return { code: [0x08, 0x76], constants: [] };
          if (port < 1 || port > 6) throw new Error(`Sensor port ${port} must be from 1 to 6.`);

          const regSensor = (sid) => {
            if (requiredSensors) {
              if (requiredSensors.has(port) && requiredSensors.get(port) !== sid && !(sid === 1 && requiredSensors.get(port) === 2)) {
                throw new Error(`Port ${port} has conflicting sensor types.`);
              }
              if (!requiredSensors.has(port)) requiredSensors.set(port, sid);
            }
          };

          if (lower === 'distance' || lower === 'sensor') {
            regSensor(1);
            return { code: [0x08, port - 1], constants: [] };
          }
          if (['color1', 'colour1', 'color', 'colour'].includes(lower)) {
            regSensor(2);
            return { code: [0x08, 0x10 | (port - 1)], constants: [] };
          }
          if (['color2', 'colour2'].includes(lower)) {
            regSensor(2);
            return { code: [0x08, 0x20 | (port - 1)], constants: [] };
          }
          if (lower === 'light' || lower === 'light1') {
            regSensor(2);
            return { code: [0x08, 0x30 | (port - 1)], constants: [] };
          }
          if (lower === 'light2') {
            regSensor(2);
            return { code: [0x08, 0x40 | (port - 1)], constants: [] };
          }
          if (lower === 'lightdiff' || lower === 'light_diff') {
            regSensor(2);
            return { code: [0x08, 0x50 | (port - 1)], constants: [] };
          }
          if (lower === 'button' || lower === 'switch') {
            regSensor(3);
            return { code: [0x08, 0x60 | (port - 1)], constants: [] };
          }
          if (lower === 'sound') {
            return { code: [0x08, 0x70 | (port - 1)], constants: [] };
          }
          regSensor(2);
          return { code: [0x08, 0xC0 | (port - 1)], constants: [] };
        }

        if (lower === 'mic' || lower === 'microphone') {
          if (peek() === '(') {
            consume();
            if (consume() !== ')') throw new Error(`Expected '()' after ${token}.`);
          }
          return { code: [0x08, 0x76], constants: [] };
        }

        if (['elapsed_time', 'timer', 'time', 'elapsed_seconds'].includes(lower)) {
          if (peek() === '(') {
            consume();
            if (consume() !== ')') throw new Error(`Expected '()' after ${token}.`);
          }
          return { code: [0x06, 0xFA], constants: [] };
        }

        if (lower === 'random' || lower === 'rand') {
          if (peek() === '(') {
            consume();
            if (consume() !== ')') throw new Error(`Expected '()' after ${token}.`);
          }
          return { code: [0x06, 0xFB], constants: [] };
        }

        if (variables && Object.prototype.hasOwnProperty.call(variables, lower)) {
          return { code: [0x06, variables[lower]], constants: [] };
        }

        throw new Error(`Unsupported symbol '${token}' in ${name} expression.`);
      }

      let numStr = '';
      while (peek() && /[\d.]/.test(peek())) numStr += consume();
      if (!numStr) {
        throw new Error(`${name} expression supports numeric literals, variables, sensors, and arithmetic only.`);
      }
      const val = Number(numStr);
      if (!Number.isFinite(val)) throw new Error(`${name} expression contains an invalid number.`);
      return { code: [0x07, ...float32Be(val)], constants: [val] };
    }

    const { code, constants } = parseExpr(0);
    if (peek()) throw new Error(`${name} expression has invalid syntax near '${peek()}'.`);
    if (constants.length === 1 && minimum !== null && maximum !== null) {
      if (constants[0] < minimum || constants[0] > maximum) {
        throw new Error(`${name} must be from ${minimum} to ${maximum}.`);
      }
    }
    return [...code, 0x10];
  }

  function compileSimpleNumber(expr, name, min, max) {
    return compileExpression(String(expr), name, min, max);
  }

  function parseCondition(expression) {
    if (typeof expression !== 'string' || !expression.trim() || expression.length > 512 || /[\x00-\x1f]/.test(expression)) {
      throw new Error('Boolean condition must be present and 512 characters or fewer.');
    }
    let expr = expression.trim();
    while (expr.startsWith('(') && expr.endsWith(')')) {
      let depth = 0;
      let wrapsAll = true;
      for (let i = 0; i < expr.length; i++) {
        if (expr[i] === '(') depth++;
        else if (expr[i] === ')') {
          depth--;
          if (depth === 0 && i < expr.length - 1) {
            wrapsAll = false;
            break;
          }
        }
      }
      if (wrapsAll) expr = expr.slice(1, -1).trim();
      else break;
    }

    const splitOp = (s, opStr) => {
      let depth = 0;
      const parts = [];
      let last = 0;
      for (let i = 0; i < s.length; i++) {
        if (s[i] === '(') depth++;
        else if (s[i] === ')') depth--;
        else if (
          depth === 0 &&
          s.slice(i, i + opStr.length).toLowerCase() === opStr &&
          (i === 0 || /\s/.test(s[i - 1])) &&
          (i + opStr.length === s.length || /\s/.test(s[i + opStr.length]))
        ) {
          parts.push(s.slice(last, i).trim());
          i += opStr.length - 1;
          last = i + 1;
        }
      }
      if (parts.length > 0) {
        parts.push(s.slice(last).trim());
        return parts;
      }
      return null;
    };

    const orParts = splitOp(expr, 'or');
    if (orParts) return { type: 'or', children: orParts.map(parseCondition) };
    const andParts = splitOp(expr, 'and');
    if (andParts) return { type: 'and', children: andParts.map(parseCondition) };
    if (/^not\b/i.test(expr)) {
      const rest = expr.slice(3).trim();
      if (!rest) throw new Error('Expected a condition after "not".');
      return { type: 'not', child: parseCondition(rest) };
    }

    const m = expr.match(/^(.*?)\s*(==|!=|<=|>=|<|>)\s*(.*?)$/);
    if (!m || !m[1].trim() || !m[3].trim()) {
      throw new Error('Conditions must compare numeric expressions using ==, !=, <, <=, >, or >=.');
    }
    return {
      type: 'compare',
      left: m[1].trim().toLowerCase(),
      op: m[2],
      right: m[3].trim().toLowerCase(),
    };
  }

  // ---------------------------------------------------------------------------
  // Block Helpers & Navigation Expansion
  // ---------------------------------------------------------------------------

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

  const CMP_MAP = Object.freeze({ '==': 0, '!=': 1, '>': 2, '>=': 3, '<': 4, '<=': 5 });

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

  function compileBlockSequence(ir, blocks, ctx, nextLabel, onDoneGoto) {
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
        const varName = fieldValue(block, 'VAR', 'x').toLowerCase();
        const varId = ctx.allocVar(varName);
        const valExpr = fieldValue(block, 'VALUE', '0');
        const rpn = compileExpression(valExpr, 'Variable expression', null, null, ctx.variables, ir.requiredSensors);
        ir.addInstruction(new Instruction(Opcode.MAKE, ctx.nextId(), [0x01, varId, rpn], gotoTarget));
      } else if (btype === 'knex_procedure_call') {
        const procName = fieldValue(block, 'NAME', '').trim();
        const procLbl = ctx.procLabels.get(procName);
        if (!procLbl) throw new Error(`Undefined procedure: ${procName}`);
        ir.addInstruction(new Instruction(Opcode.GOSUB, ctx.nextId(), [procLbl], gotoTarget));
      } else if (btype === 'knex_loop_forever') {
        const loopLbl = ctx.newLabel('forever');
        ir.addLabel(loopLbl);
        const body = expandChain(firstStatementBlock(block, 'DO'), ctx.navContext);
        if (body.length === 0) {
          ir.addInstruction(new Instruction(Opcode.WAIT, ctx.nextId(), [compileSimpleNumber('0.05', 'Loop tick', 0, 60)], loopLbl));
        } else {
          compileBlockSequence(ir, body, ctx, loopLbl, true);
        }
        if (!isLast) {
          // unreachable after forever loop, emit next label cleanly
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
            compileBlockSequence(ir, body, ctx, loopCheckLbl, true);
          }
        }
        if (!isLast) ir.addLabel(afterLbl);
        i++;
        continue;
      } else if (['knex_if_condition', 'knex_if_variable', 'knex_if_sensor_distance', 'knex_if_boolean'].includes(btype)) {
        let condText;
        if (btype === 'knex_if_variable') {
          condText = `${fieldValue(block, 'VAR', 'x')} ${fieldValue(block, 'OP', '==')} ${fieldValue(block, 'VALUE', '0')}`;
        } else if (btype === 'knex_if_sensor_distance') {
          condText = `distance(${fieldValue(block, 'PORT', '1')}) ${fieldValue(block, 'OP', '<')} ${fieldValue(block, 'VALUE', '150')}`;
        } else if (btype === 'knex_if_boolean') {
          condText = `button(${fieldValue(block, 'PORT', '1')}) ${fieldValue(block, 'OP', '==')} ${fieldValue(block, 'VALUE', '1')}`;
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
        const thenBlocks = expandChain(firstStatementBlock(block, 'DO'), ctx.navContext);
        if (thenBlocks.length === 0) {
          ir.addInstruction(new Instruction(Opcode.NOP, ctx.nextId(), [], afterLbl));
        } else {
          compileBlockSequence(ir, thenBlocks, ctx, afterLbl, true);
        }

        if (hasElse) {
          ir.addLabel(elseLbl);
          compileBlockSequence(ir, elseBlocks, ctx, afterLbl, true);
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
    const audioData = preprocessAudioBlocks(xmlRoot);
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
    let idCounter = 1;
    let labelCounter = 1;
    let nextVarId = 5; // 5..15 user registers
    const variables = {};

    const ctx = {
      variables,
      procLabels: new Map(),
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
    for (const tDef of threadDefs) {
      const tLbl = ctx.newLabel('thread_start');
      const tEndLbl = ctx.newLabel('thread_end');
      ir.threadEntries.push(tLbl);
      ir.addLabel(tLbl);
      ir.addInstruction(new Instruction(Opcode.THREAD_START, 0));
      const tBlocks = expandChain(firstStatementBlock(tDef, 'DO'), ctx.navContext);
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
