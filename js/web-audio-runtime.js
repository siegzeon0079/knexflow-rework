/**
 * K'NEX Flow - Web Audio Runtime Module
 * Procedural Web Audio playback, 12-TET frequency mapping, melody sequencer,
 * and procedural sound synthesizer integration.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexWebAudioRuntime = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  const NOTE_MAP = {
    'C4': 261.63, 'C#4': 277.18, 'DB4': 277.18, 'D4': 293.66, 'D#4': 311.13, 'EB4': 311.13,
    'E4': 329.63, 'F4': 349.23, 'F#4': 369.99, 'GB4': 369.99, 'G4': 392.00, 'G#4': 415.30,
    'AB4': 415.30, 'A4': 440.00, 'A#4': 466.16, 'BB4': 466.16, 'B4': 493.88,
    'C5': 523.25, 'C#5': 554.37, 'DB5': 554.37, 'D5': 587.33, 'D#5': 622.25, 'EB5': 622.25,
    'E5': 659.25, 'F5': 698.46, 'F#5': 739.99, 'GB5': 739.99, 'G5': 783.99, 'G#5': 830.61,
    'AB5': 830.61, 'A5': 880.00, 'A#5': 932.33, 'BB5': 932.33, 'B5': 987.77,
    'C6': 1046.50,
    'REST': 0, 'SILENT': 0, 'P': 0, 'R': 0
  };

  const MELODIES = {
    lion_fanfare: [['C4', 0.2], ['E4', 0.2], ['G4', 0.2], ['C5', 0.5], ['G4', 0.2], ['C5', 0.2], ['E5', 0.5], ['D5', 0.2], ['C5', 0.2], ['D5', 0.2], ['C5', 0.7]],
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
    axel_f: [['F#4', 0.12], ['A4', 0.24], ['F#4', 0.12], ['F#4', 0.12], ['B4', 0.12], ['F#4', 0.12], ['E4', 0.12], ['F#4', 0.12], ['C#5', 0.24], ['F#4', 0.12], ['F#4', 0.12], ['D5', 0.12], ['C#5', 0.12], ['A4', 0.12], ['F#4', 0.12], ['C#5', 0.12], ['F#5', 0.12], ['F#4', 0.12], ['E4', 0.12], ['E4', 0.12], ['C#4', 0.12], ['G#4', 0.12], ['F#4', 0.5]]
  };

  function getCuesModule() {
    if (typeof KnexAudioCues !== 'undefined') return KnexAudioCues;
    if (typeof require === 'function') {
      try { return require('./audio-cues.js'); } catch (_) {}
    }
    return null;
  }

  class KnexWebAudioRuntime {
    constructor(options = {}) {
      this._window = options.window !== undefined ? options.window : (typeof window !== 'undefined' ? window : null);
      this._audioCtx = options.audioContext || null;
      this._synth = options.synthInstance || null;
      this._onHardwareSound = typeof options.onHardwareSound === 'function' ? options.onHardwareSound : null;
    }

    getAudioContext() {
      const win = this._window;
      if (!this._audioCtx && win) {
        const AudioCtx = win.AudioContext || win.webkitAudioContext;
        if (AudioCtx) {
          if (!win._knexAudioCtx) {
            win._knexAudioCtx = new AudioCtx();
          }
          this._audioCtx = win._knexAudioCtx;
        }
      }
      return this._audioCtx;
    }

    async ensureAudioUnlocked() {
      const ctx = this.getAudioContext();
      if (!ctx) return null;
      if ((ctx.state === 'suspended' || ctx.state === 'interrupted') && typeof ctx.resume === 'function') {
        await ctx.resume();
      }
      return ctx;
    }

    bindUserGestureUnlock(doc = (typeof document !== 'undefined' ? document : null)) {
      if (!doc || typeof doc.addEventListener !== 'function') {
        return () => {};
      }
      const events = ['pointerdown', 'keydown', 'touchstart'];
      const cleanup = () => {
        if (typeof doc.removeEventListener === 'function') {
          for (const evt of events) {
            doc.removeEventListener(evt, onGesture);
          }
        }
      };
      const onGesture = () => {
        cleanup();
        Promise.resolve(this.ensureAudioUnlocked()).catch(() => {});
      };
      for (const evt of events) {
        doc.addEventListener(evt, onGesture, { once: true, passive: true });
      }
      return cleanup;
    }

    getSynth() {
      if (!this._synth) {
        if (typeof window !== 'undefined') {
          if (!window._knexAudioSynthInstance && typeof KnexAudioSynth !== 'undefined') {
            window._knexAudioSynthInstance = new KnexAudioSynth();
          }
          this._synth = window._knexAudioSynthInstance || null;
        }
      }
      return this._synth;
    }

    static getNoteFrequency(noteName) {
      if (typeof noteName === 'number') {
        return noteName;
      }
      const key = String(noteName || 'C4').trim().toUpperCase();
      if (NOTE_MAP[key] !== undefined) {
        return NOTE_MAP[key];
      }
      const match = key.match(/^([A-G][#B]?)([1-8])?$/);
      if (match) {
        const baseOffsets = {
          'C': -9, 'C#': -8, 'DB': -8,
          'D': -7, 'D#': -6, 'EB': -6,
          'E': -5,
          'F': -4, 'F#': -3, 'GB': -3,
          'G': -2, 'G#': -1, 'AB': -1,
          'A': 0, 'A#': 1, 'BB': 1,
          'B': 2
        };
        const base = match[1];
        const oct = match[2] ? parseInt(match[2], 10) : 4;
        if (baseOffsets[base] !== undefined) {
          const offset = (oct - 4) * 12 + baseOffsets[base];
          return Math.round(440.0 * Math.pow(2.0, offset / 12.0) * 100) / 100;
        }
      }
      const parsed = parseFloat(key);
      return Number.isFinite(parsed) ? parsed : 440.0;
    }

    static getMelody(melodyName) {
      const key = String(melodyName || 'lion_fanfare').toLowerCase();
      return MELODIES[key] || MELODIES.lion_fanfare;
    }

    async playTone(freq, durationSec = 0.5, volume = 100, signal = null) {
      if (volume && typeof volume === 'object' && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      const dur = Math.max(0.01, Number(durationSec) || 0.5);
      const f = Math.max(20, Math.min(20000, Number(freq) || 440));
      const volScale = Math.max(0, Math.min(100, Number(volume) !== null && !isNaN(Number(volume)) ? Number(volume) : 100)) / 100.0;

      const ctx = this.getAudioContext();
      let activeOsc = null;
      if (ctx) {
        try {
          await this.ensureAudioUnlocked();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          const peakGain = Math.max(0.0001, 0.25 * volScale);
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, ctx.currentTime);
          gain.gain.setValueAtTime(0.001, ctx.currentTime);
          gain.gain.linearRampToValueAtTime(peakGain, ctx.currentTime + 0.02);
          gain.gain.setValueAtTime(peakGain, ctx.currentTime + Math.max(0.02, dur - 0.03));
          gain.gain.linearRampToValueAtTime(0.001, ctx.currentTime + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          activeOsc = osc;
          osc.start();
          osc.stop(ctx.currentTime + dur);
        } catch (err) {
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('KnexWebAudioRuntime playTone:', err);
          }
        }
      }

      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, Math.round(dur * 1000));
        if (signal) {
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            try { if (activeOsc && activeOsc.stop) activeOsc.stop(); } catch (_) {}
            reject(new Error('Program stopped.'));
          }, { once: true });
        }
      });

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return true;
    }

    async playNote(noteName, durationSec = 0.5, volume = 100, signal = null) {
      if (volume && typeof volume === 'object' && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      const freq = KnexWebAudioRuntime.getNoteFrequency(noteName);
      if (freq <= 0) {
        const dur = Math.max(0.01, Number(durationSec) || 0.5);
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, Math.round(dur * 1000));
          if (signal) {
            signal.addEventListener('abort', () => {
              clearTimeout(timer);
              reject(new Error('Program stopped.'));
            }, { once: true });
          }
        });
        if (signal && signal.aborted) throw new Error('Program stopped.');
        return true;
      }
      return this.playTone(freq, durationSec, volume, signal);
    }

    async playMelody(melodyName, volume = 100, signal = null) {
      if (volume && typeof volume === 'object' && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      const key = String(melodyName || 'lion_fanfare').toLowerCase();
      if (key === 'lion_roar') {
        return this.playSynthEffect('lion_roar', volume, signal);
      }
      const sequence = KnexWebAudioRuntime.getMelody(key);
      for (const [note, dur] of sequence) {
        if (signal && signal.aborted) throw new Error('Program stopped.');
        await this.playNote(note, dur, volume, signal);
      }
      return true;
    }

    async playSynthEffect(effectName, volume = 100, signal = null) {
      if (volume && typeof volume === 'object' && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (this._onHardwareSound) {
        try { await this._onHardwareSound(); } catch (_) {}
      }

      const synth = this.getSynth();
      if (synth) {
        try {
          const key = String(effectName || 'lion_roar').toLowerCase();
          const presets = typeof RETRO_PRESETS !== 'undefined' ? RETRO_PRESETS : {};
          const preset = presets[key] || presets[key.replace('-', '_')] || presets.lion_roar;
          const volScale = Math.max(0, Math.min(100, Number(volume) !== null && !isNaN(Number(volume)) ? Number(volume) : 100)) / 100.0;
          const params = Object.assign({}, preset, { volume: (preset && preset.volume ? preset.volume : 0.85) * volScale });
          const source = await synth.play(params);
          const durMs = Math.round((preset && preset.duration ? preset.duration : 0.35) * 1000);
          await new Promise((resolve, reject) => {
            const timer = setTimeout(resolve, durMs);
            if (signal) {
              signal.addEventListener('abort', () => {
                clearTimeout(timer);
                try { if (source && source.stop) source.stop(); } catch (_) {}
                reject(new Error('Program stopped.'));
              }, { once: true });
            }
          });
        } catch (err) {
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('KnexWebAudioRuntime playSynthEffect:', err);
          }
        }
      }

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return true;
    }

    async playCustomSynth(params, volume = 100, signal = null) {
      if (volume && typeof volume === 'object' && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      const volScale = Math.max(0, Math.min(100, Number(volume) !== null && !isNaN(Number(volume)) ? Number(volume) : 100)) / 100.0;
      const p = Object.assign({
        waveform: 'square',
        startFreq: 150,
        endFreq: 600,
        slideType: 'exponential',
        duration: 0.25,
        attack: 0.005,
        decay: 0.18,
        sustainLevel: 0.3,
        release: 0.04,
        dutyCycle: 0.5,
        volume: 0.85,
        bitDepth: 16
      }, params || {});
      p.volume = (p.volume || 0.85) * volScale;

      const synth = this.getSynth();
      if (synth) {
        try {
          const source = await synth.play(p);
          const durMs = Math.round(Math.max(0.05, Number(p.duration) || 0.25) * 1000);
          await new Promise((resolve, reject) => {
            const timer = setTimeout(resolve, durMs);
            if (signal) {
              signal.addEventListener('abort', () => {
                clearTimeout(timer);
                try { if (source && source.stop) source.stop(); } catch (_) {}
                reject(new Error('Program stopped.'));
              }, { once: true });
            }
          });
        } catch (err) {
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('KnexWebAudioRuntime playCustomSynth:', err);
          }
        }
      }

      if (signal && signal.aborted) throw new Error('Program stopped.');
      return true;
    }

    async playAudioCue(cueName, wait = true, volume = 100, signal = null) {
      if (typeof wait === 'object' && wait && ('aborted' in wait || 'addEventListener' in wait)) {
        signal = wait;
        wait = true;
        volume = 100;
      } else if (typeof volume === 'object' && volume && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (this._onHardwareSound) {
        try { await this._onHardwareSound(); } catch (_) {}
      }

      const cues = getCuesModule();
      const synthCue = cues && (cues.synthesizeCuePcm || cues.generateCuePcm);
      if (typeof synthCue === 'function') {
        try {
          const pcm = synthCue(cueName, 8000);
          return await this._playRawPcm(pcm, 8000, volume, wait, signal);
        } catch (err) {
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('KnexWebAudioRuntime playAudioCue:', err);
          }
        }
      }
      return true;
    }

    async sayVoicePrompt(promptText, wait = true, volume = 100, signal = null) {
      if (typeof wait === 'object' && wait && ('aborted' in wait || 'addEventListener' in wait)) {
        signal = wait;
        wait = true;
        volume = 100;
      } else if (typeof volume === 'object' && volume && ('aborted' in volume || 'addEventListener' in volume)) {
        signal = volume;
        volume = 100;
      }
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (this._onHardwareSound) {
        try { await this._onHardwareSound(); } catch (_) {}
      }

      const cues = getCuesModule();
      const synthVoice = cues && (cues.synthesizeVoicePcm || cues.generateVoicePcm);
      if (typeof synthVoice === 'function') {
        try {
          const pcm = synthVoice(promptText, 8000);
          return await this._playRawPcm(pcm, 8000, volume, wait, signal);
        } catch (err) {
          if (typeof console !== 'undefined' && console.warn) {
            console.warn('KnexWebAudioRuntime sayVoicePrompt:', err);
          }
        }
      }
      return true;
    }

    async _playRawPcm(samples, sampleRate = 8000, volume = 100, wait = true, signal = null) {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      const ctx = this.getAudioContext();
      if (!ctx || !samples || samples.length === 0) return true;
      try { await this.ensureAudioUnlocked(); } catch (_) {}

      const numFrames = samples.length;
      const buffer = ctx.createBuffer(1, numFrames, sampleRate);
      const channelData = buffer.getChannelData(0);
      for (let i = 0; i < numFrames; i++) {
        channelData[i] = samples[i] / 32768.0;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gainNode = ctx.createGain();
      const volScale = Math.max(0, Math.min(100, Number(volume) !== null && !isNaN(Number(volume)) ? Number(volume) : 100)) / 100.0;
      gainNode.gain.setValueAtTime(volScale, ctx.currentTime);

      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      source.start();

      const durationMs = Math.ceil((numFrames / sampleRate) * 1000);
      if (!wait) {
        return true;
      }

      return new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, durationMs);
        if (signal) {
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            try { source.stop(); } catch (_) {}
            reject(new Error('Program stopped.'));
          }, { once: true });
        }
      });
    }
  }

  KnexWebAudioRuntime.NOTE_MAP = NOTE_MAP;
  KnexWebAudioRuntime.MELODIES = MELODIES;

  return KnexWebAudioRuntime;
});

