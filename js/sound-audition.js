/**
 * K'NEX Flow - Instant Sound-Block & KinexBasic Auditioning (Web Audio API)
 * Provides zero-hardware browser previewing for Blockly sound blocks and
 * KinexBasic text lines before flashing to the ISD2130 controller sound bank.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexSoundAudition = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  const AUDITIONABLE_BLOCK_TYPES = Object.freeze([
    'knex_play_synth',
    'knex_synth_custom',
    'knex_play_note',
    'knex_tone',
    'knex_play_melody',
    'knex_audio_cue',
    'knex_voice_say'
  ]);

  const PLAY_ICON_DATA_URI =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">' +
      '<circle cx="8" cy="8" r="7" fill="#1e293b" stroke="#c084fc" stroke-width="1.2"/>' +
      '<polygon points="6.2,4.5 11.8,8 6.2,11.5" fill="#f8fafc"/>' +
      '</svg>'
    );

  const STOP_ICON_DATA_URI =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">' +
      '<circle cx="8" cy="8" r="7" fill="#be123c" stroke="#fda4af" stroke-width="1.2"/>' +
      '<rect x="5.2" y="5.2" width="5.6" height="5.6" rx="0.8" fill="#ffffff"/>' +
      '</svg>'
    );

  function clampNumber(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function getRuntimeClass() {
    if (typeof KnexWebAudioRuntime !== 'undefined') return KnexWebAudioRuntime;
    if (typeof require === 'function') {
      try { return require('./web-audio-runtime.js'); } catch (_) {}
    }
    return null;
  }

  function getTextProgrammingModule(explicitMod) {
    if (explicitMod && typeof explicitMod.parse === 'function') return explicitMod;
    if (typeof KnexTextProgramming !== 'undefined' && typeof KnexTextProgramming.parse === 'function') {
      return KnexTextProgramming;
    }
    return null;
  }

  function descriptorFromAstNode(node) {
    if (!node || typeof node !== 'object') return null;
    switch (node.type) {
      case 'play-synth': {
        const effect = String(node.effect || 'lion_roar').trim().toLowerCase();
        const volume = clampNumber(node.volume, 0, 100, 100);
        return { kind: 'synth', effect, volume, label: `synth ${effect}` };
      }
      case 'synth-custom': {
        const waveform = String(node.waveform || 'square').trim().toLowerCase();
        const startFreq = clampNumber(node.startFreq, 20, 20000, 150);
        const endFreq = clampNumber(node.endFreq, 20, 20000, 600);
        const duration = clampNumber(node.duration, 0.01, 30, 0.25);
        const volume = clampNumber(node.volume, 0, 100, 100);
        return {
          kind: 'synth-custom',
          params: { waveform, startFreq, endFreq, duration },
          volume,
          label: `${waveform} ${startFreq}→${endFreq} Hz`
        };
      }
      case 'play-note': {
        const note = String(node.note || 'C4').trim().toUpperCase();
        const duration = clampNumber(node.duration, 0.01, 30, 0.5);
        const volume = clampNumber(node.volume, 0, 100, 100);
        return { kind: 'note', note, duration, volume, label: `note ${note}` };
      }
      case 'tone': {
        const freq = clampNumber(node.frequency, 20, 20000, 440);
        const duration = clampNumber(node.duration, 0.01, 30, 0.5);
        const volume = clampNumber(node.volume, 0, 100, 100);
        return { kind: 'tone', freq, duration, volume, label: `tone ${freq} Hz` };
      }
      case 'play-melody': {
        const melody = String(node.melody || 'lion_fanfare').trim().toLowerCase();
        const volume = clampNumber(node.volume, 0, 100, 100);
        return { kind: 'melody', melody, volume, label: `melody ${melody}` };
      }
      case 'audio-cue': {
        const cue = String(node.cue || 'ready').trim().toLowerCase();
        const volume = clampNumber(node.volume, 0, 100, 100);
        return { kind: 'cue', cue, volume, label: `cue ${cue}` };
      }
      case 'voice-say': {
        const prompt = String(node.prompt || 'ready').trim().toLowerCase();
        const volume = clampNumber(node.volume, 0, 100, 100);
        return { kind: 'voice', prompt, volume, label: `voice "${prompt}"` };
      }
      default:
        return null;
    }
  }

  function parseKinexBasicSoundLineFallback(trimmed) {
    let m;
    if ((m = /^(?:play\s+)?note\s+([A-Ga-g][#bB]?\d|REST|SILENT|P|R)(?:\s+(?:for\s+)?(\d+(?:\.\d+)?)(?:\s*(?:s|sec|seconds?))?)?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(trimmed))) {
      return descriptorFromAstNode({
        type: 'play-note',
        note: m[1],
        duration: m[2] !== undefined ? Number(m[2]) : 0.5,
        volume: m[3] !== undefined ? Number(m[3]) : 100
      });
    }
    if ((m = /^(?:play\s+)?synth\s+(square|sawtooth|triangle|sine|noise)\s+from\s+(\d+(?:\.\d+)?)\s+to\s+(\d+(?:\.\d+)?)(?:\s*Hz)?\s+for\s+(\d+(?:\.\d+)?)(?:\s*(?:s|sec|seconds?))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(trimmed))) {
      return descriptorFromAstNode({
        type: 'synth-custom',
        waveform: m[1],
        startFreq: Number(m[2]),
        endFreq: Number(m[3]),
        duration: Number(m[4]),
        volume: m[5] !== undefined ? Number(m[5]) : 100
      });
    }
    if ((m = /^(?:play\s+)?(?:synth|effect)\s+([A-Za-z0-9_]+)(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(trimmed))) {
      return descriptorFromAstNode({
        type: 'play-synth',
        effect: m[1],
        volume: m[2] !== undefined ? Number(m[2]) : 100
      });
    }
    if ((m = /^(?:play\s+)?tone\s+(\d+(?:\.\d+)?)(?:\s*Hz)?(?:\s+for|\s+)\s*(\d+(?:\.\d+)?)(?:\s*(?:s|sec|seconds?))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(trimmed))) {
      return descriptorFromAstNode({
        type: 'tone',
        frequency: Number(m[1]),
        duration: Number(m[2]),
        volume: m[3] !== undefined ? Number(m[3]) : 100
      });
    }
    if ((m = /^(?:play\s+)?melody\s+(?:"(.*?)"|([A-Za-z0-9_]+))(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(trimmed))) {
      return descriptorFromAstNode({
        type: 'play-melody',
        melody: m[1] !== undefined ? m[1] : m[2],
        volume: m[3] !== undefined ? Number(m[3]) : 100
      });
    }
    if ((m = /^(?:play\s+)?cue(?:\s+([A-Za-z0-9_]+)|\s*\(\s*["']?([A-Za-z0-9_]+)["']?\s*\))(?:\s+(?:nowait|wait|once))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(trimmed))) {
      return descriptorFromAstNode({
        type: 'audio-cue',
        cue: m[1] || m[2],
        volume: m[3] !== undefined ? Number(m[3]) : 100
      });
    }
    if ((m = /^(?:say|speak)(?:\s+(?:"(.*?)"|([A-Za-z0-9_]+))|\s*\(\s*["'](.*?)["']\s*\))(?:\s+(?:nowait|wait|once))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(trimmed))) {
      return descriptorFromAstNode({
        type: 'voice-say',
        prompt: m[1] || m[2] || m[3],
        volume: m[4] !== undefined ? Number(m[4]) : 100
      });
    }
    return null;
  }

  let defaultInstance = null;

  class KnexSoundAudition {
    constructor(options = {}) {
      this._audioRuntime = options.audioRuntime || null;
      this._onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;
      this._activeController = null;
      this._activeKey = null;
      this._activeField = null;
      this._activeLabel = null;
    }

    static isAuditionableBlockType(type) {
      return AUDITIONABLE_BLOCK_TYPES.includes(type);
    }

    static describeBlock(block) {
      if (!block || !KnexSoundAudition.isAuditionableBlockType(block.type) || typeof block.getFieldValue !== 'function') {
        return null;
      }
      const field = (name, fallback) => {
        const val = block.getFieldValue(name);
        return val !== null && val !== undefined && val !== '' ? val : fallback;
      };

      switch (block.type) {
        case 'knex_play_synth': {
          const effect = String(field('EFFECT', 'lion_roar')).toLowerCase();
          const volume = clampNumber(field('VOLUME', 100), 0, 100, 100);
          return { kind: 'synth', effect, volume, label: `synth ${effect}` };
        }
        case 'knex_synth_custom': {
          const waveform = String(field('WAVEFORM', 'square')).toLowerCase();
          const startFreq = clampNumber(field('START_FREQ', 150), 20, 20000, 150);
          const endFreq = clampNumber(field('END_FREQ', 600), 20, 20000, 600);
          const duration = clampNumber(field('DURATION', 0.25), 0.01, 30, 0.25);
          const volume = clampNumber(field('VOLUME', 100), 0, 100, 100);
          return {
            kind: 'synth-custom',
            params: { waveform, startFreq, endFreq, duration },
            volume,
            label: `${waveform} ${startFreq}→${endFreq} Hz`
          };
        }
        case 'knex_play_note': {
          const note = String(field('NOTE', 'C4')).toUpperCase();
          const duration = clampNumber(field('DURATION', 0.5), 0.01, 30, 0.5);
          const volume = clampNumber(field('VOLUME', 100), 0, 100, 100);
          return { kind: 'note', note, duration, volume, label: `note ${note}` };
        }
        case 'knex_tone': {
          const freq = clampNumber(field('FREQ', 440), 20, 20000, 440);
          const duration = clampNumber(field('DURATION', 0.5), 0.01, 30, 0.5);
          const volume = clampNumber(field('VOLUME', 100), 0, 100, 100);
          return { kind: 'tone', freq, duration, volume, label: `tone ${freq} Hz` };
        }
        case 'knex_play_melody': {
          const melody = String(field('MELODY', 'lion_fanfare')).toLowerCase();
          const volume = clampNumber(field('VOLUME', 100), 0, 100, 100);
          return { kind: 'melody', melody, volume, label: `melody ${melody}` };
        }
        case 'knex_audio_cue': {
          const cue = String(field('CUE', 'ready')).toLowerCase();
          const volume = clampNumber(field('VOLUME', 100), 0, 100, 100);
          return { kind: 'cue', cue, volume, label: `cue ${cue}` };
        }
        case 'knex_voice_say': {
          const prompt = String(field('PROMPT', 'ready')).toLowerCase();
          const volume = clampNumber(field('VOLUME', 100), 0, 100, 100);
          return { kind: 'voice', prompt, volume, label: `voice "${prompt}"` };
        }
        default:
          return null;
      }
    }

    static describeKinexBasicLine(line, textProgramming = null) {
      if (typeof line !== 'string') return null;
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) {
        return null;
      }
      const parser = getTextProgrammingModule(textProgramming);
      if (parser) {
        try {
          const nodes = parser.parse(trimmed);
          if (Array.isArray(nodes) && nodes.length === 1) {
            return descriptorFromAstNode(nodes[0]);
          }
        } catch (_) {
          // Fall through to lightweight line matcher for incomplete/dynamic lines
        }
      }
      return parseKinexBasicSoundLineFallback(trimmed);
    }

    static getDefault() {
      if (!defaultInstance) {
        defaultInstance = new KnexSoundAudition();
      }
      return defaultInstance;
    }

    static resetDefault() {
      if (defaultInstance) {
        defaultInstance.stop();
      }
      defaultInstance = null;
    }

    setStateChangeListener(fn) {
      this._onStateChange = typeof fn === 'function' ? fn : null;
    }

    getAudioRuntime() {
      if (!this._audioRuntime) {
        const RuntimeClass = getRuntimeClass();
        if (RuntimeClass) {
          // Browser-only Web Audio preview; never transmits USB HID hardware commands.
          this._audioRuntime = new RuntimeClass({ onHardwareSound: null });
        }
      }
      return this._audioRuntime;
    }

    isPlaying(key = null) {
      if (!this._activeController) return false;
      if (key === null || key === undefined) return true;
      return this._activeKey === key;
    }

    _emitState(payload) {
      if (this._onStateChange) {
        try { this._onStateChange(payload); } catch (_) {}
      }
    }

    stop() {
      const controller = this._activeController;
      const field = this._activeField;
      const label = this._activeLabel;
      this._activeController = null;
      this._activeKey = null;
      this._activeField = null;
      this._activeLabel = null;

      if (field && typeof field.setValue === 'function') {
        try { field.setValue(PLAY_ICON_DATA_URI); } catch (_) {}
      }
      if (controller) {
        try { controller.abort(); } catch (_) {}
        this._emitState({ playing: false, key: null, label, aborted: true });
      }
    }

    async auditionDescriptor(descriptor, options = {}) {
      if (!descriptor) {
        return { ok: false, reason: 'unsupported' };
      }
      const key = options.key !== undefined ? options.key : null;
      const field = options.field || null;

      if (key !== null && this._activeKey === key && this._activeController) {
        this.stop();
        return { ok: true, stopped: true };
      }

      this.stop();

      const runtime = this.getAudioRuntime();
      if (!runtime) {
        return { ok: false, reason: 'no_runtime' };
      }

      const controller = new AbortController();
      const signal = controller.signal;
      this._activeController = controller;
      this._activeKey = key;
      this._activeField = field;
      this._activeLabel = descriptor.label || descriptor.kind;

      if (field && typeof field.setValue === 'function') {
        try { field.setValue(STOP_ICON_DATA_URI); } catch (_) {}
      }
      this._emitState({ playing: true, key, label: this._activeLabel });

      try {
        switch (descriptor.kind) {
          case 'synth':
            await runtime.playSynthEffect(descriptor.effect, descriptor.volume, signal);
            break;
          case 'synth-custom':
            await runtime.playCustomSynth(descriptor.params, descriptor.volume, signal);
            break;
          case 'note':
            await runtime.playNote(descriptor.note, descriptor.duration, descriptor.volume, signal);
            break;
          case 'tone':
            await runtime.playTone(descriptor.freq, descriptor.duration, descriptor.volume, signal);
            break;
          case 'melody':
            await runtime.playMelody(descriptor.melody, descriptor.volume, signal);
            break;
          case 'cue':
            await runtime.playAudioCue(descriptor.cue, true, descriptor.volume, signal);
            break;
          case 'voice':
            await runtime.sayVoicePrompt(descriptor.prompt, true, descriptor.volume, signal);
            break;
          default:
            return { ok: false, reason: 'unsupported' };
        }
        return { ok: true, completed: true, label: descriptor.label };
      } catch (err) {
        if (signal.aborted || (err && /Program stopped/i.test(err.message))) {
          return { ok: false, aborted: true };
        }
        throw err;
      } finally {
        if (this._activeController === controller) {
          this._activeController = null;
          this._activeKey = null;
          this._activeField = null;
          const finishedLabel = this._activeLabel;
          this._activeLabel = null;
          if (field && typeof field.setValue === 'function') {
            try { field.setValue(PLAY_ICON_DATA_URI); } catch (_) {}
          }
          this._emitState({
            playing: false,
            key: null,
            label: finishedLabel,
            completed: !signal.aborted
          });
        }
      }
    }

    auditionBlock(block, field = null) {
      const descriptor = KnexSoundAudition.describeBlock(block);
      if (!descriptor) {
        return Promise.resolve({ ok: false, reason: 'unsupported' });
      }
      const targetField = field || (typeof block.getField === 'function' ? block.getField('AUDITION_BTN') : null);
      const key = block.id || block.type;
      return this.auditionDescriptor(descriptor, { key, field: targetField });
    }

    auditionTextLine(line, options = {}) {
      const descriptor = KnexSoundAudition.describeKinexBasicLine(line, options.textProgramming || null);
      if (!descriptor) {
        return Promise.resolve({ ok: false, reason: 'unsupported' });
      }
      const lineNumber = options.lineNumber !== undefined && options.lineNumber !== null
        ? options.lineNumber
        : null;
      const key = lineNumber !== null ? `line:${lineNumber}` : 'line';
      return this.auditionDescriptor(descriptor, { key });
    }

    registerBlocklyContextMenu(Blockly) {
      if (!Blockly || !Blockly.ContextMenuRegistry || !Blockly.ContextMenuRegistry.registry) {
        return false;
      }
      const registry = Blockly.ContextMenuRegistry.registry;
      const itemId = 'knex_audition_sound_block';
      if (typeof registry.getItem === 'function' && registry.getItem(itemId)) {
        return true;
      }
      const scopeType = Blockly.ContextMenuRegistry.ScopeType
        ? Blockly.ContextMenuRegistry.ScopeType.BLOCK
        : 'block';
      registry.register({
        id: itemId,
        scopeType,
        weight: 2,
        displayText: (scope) => {
          const block = scope && scope.block;
          const key = block ? (block.id || block.type) : null;
          return this.isPlaying(key) ? 'Stop Sound Preview' : 'Preview Sound (Web Audio)';
        },
        preconditionFn: (scope) => {
          const block = scope && scope.block;
          if (!block || block.isInFlyout) return 'hidden';
          return KnexSoundAudition.isAuditionableBlockType(block.type) ? 'enabled' : 'hidden';
        },
        callback: (scope) => {
          if (scope && scope.block) {
            this.auditionBlock(scope.block);
          }
        }
      });
      return true;
    }
  }

  KnexSoundAudition.AUDITIONABLE_BLOCK_TYPES = AUDITIONABLE_BLOCK_TYPES;
  KnexSoundAudition.PLAY_ICON_DATA_URI = PLAY_ICON_DATA_URI;
  KnexSoundAudition.STOP_ICON_DATA_URI = STOP_ICON_DATA_URI;

  return KnexSoundAudition;
});
