/**
 * K'NEX Education Robotics - Visual Waveform Synthesizer & Sound Effect Studio
 * Procedural retro 8-bit sound effect generator, browser Web Audio preview,
 * real-time waveform/spectrogram canvas visualizers, and 1-click ISD2130 ADPCM sound bank export.
 */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    const exports = factory();
    root.KnexAudioSynth = exports.KnexAudioSynth;
    root.RETRO_PRESETS = exports.RETRO_PRESETS;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const RETRO_PRESETS = {
    jump: {
      name: 'jump',
      waveform: 'square',
      startFreq: 150,
      endFreq: 600,
      slideType: 'exponential',
      duration: 0.16,
      attack: 0.005,
      decay: 0.12,
      sustainLevel: 0.2,
      release: 0.035,
      dutyCycle: 0.5,
      vibratoFreq: 0,
      vibratoDepth: 0,
      jumpTime: 0,
      jumpFreq: 0,
      volume: 0.85,
      bitDepth: 16,
      description: 'Classic 8-bit platformer jump sound'
    },
    laser: {
      name: 'laser',
      waveform: 'sawtooth',
      startFreq: 980,
      endFreq: 110,
      slideType: 'exponential',
      duration: 0.14,
      attack: 0.002,
      decay: 0.11,
      sustainLevel: 0.1,
      release: 0.028,
      dutyCycle: 0.5,
      vibratoFreq: 0,
      vibratoDepth: 0,
      jumpTime: 0,
      jumpFreq: 0,
      volume: 0.85,
      bitDepth: 16,
      description: 'Rapid downward frequency zap'
    },
    coin: {
      name: 'coin',
      waveform: 'square',
      startFreq: 987.77,
      endFreq: null,
      slideType: 'exponential',
      duration: 0.24,
      attack: 0.005,
      decay: 0.18,
      sustainLevel: 0.4,
      release: 0.055,
      dutyCycle: 0.5,
      vibratoFreq: 0,
      vibratoDepth: 0,
      jumpTime: 0.28,
      jumpFreq: 1318.51,
      volume: 0.85,
      bitDepth: 16,
      description: 'Iconic pickup chime (B5 jumping to E6)'
    },
    alarm: {
      name: 'alarm',
      waveform: 'square',
      startFreq: 440,
      endFreq: 880,
      slideType: 'linear',
      duration: 0.35,
      attack: 0.01,
      decay: 0.28,
      sustainLevel: 0.5,
      release: 0.06,
      dutyCycle: 0.5,
      vibratoFreq: 8,
      vibratoDepth: 40,
      jumpTime: 0,
      jumpFreq: 0,
      volume: 0.85,
      bitDepth: 16,
      description: 'Pulsing warning tone with vibrato modulation'
    },
    siren: {
      name: 'siren',
      waveform: 'triangle',
      startFreq: 350,
      endFreq: 850,
      slideType: 'linear',
      duration: 0.50,
      attack: 0.02,
      decay: 0.42,
      sustainLevel: 0.6,
      release: 0.06,
      dutyCycle: 0.5,
      vibratoFreq: 4,
      vibratoDepth: 80,
      jumpTime: 0,
      jumpFreq: 0,
      volume: 0.85,
      bitDepth: 16,
      description: 'Alternating emergency siren sweep'
    },
    robot_chirp: {
      name: 'robot_chirp',
      waveform: 'square',
      startFreq: 300,
      endFreq: 1200,
      slideType: 'exponential',
      duration: 0.22,
      attack: 0.005,
      decay: 0.16,
      sustainLevel: 0.3,
      release: 0.055,
      dutyCycle: 0.25,
      vibratoFreq: 24,
      vibratoDepth: 90,
      jumpTime: 0.35,
      jumpFreq: 750,
      volume: 0.85,
      bitDepth: 16,
      description: 'High-speed frequency modulations and pitch hops'
    },
    powerup: {
      name: 'powerup',
      waveform: 'sawtooth',
      startFreq: 220,
      endFreq: 880,
      slideType: 'exponential',
      duration: 0.32,
      attack: 0.01,
      decay: 0.25,
      sustainLevel: 0.4,
      release: 0.06,
      dutyCycle: 0.5,
      vibratoFreq: 0,
      vibratoDepth: 0,
      jumpTime: 0.5,
      jumpFreq: 660,
      volume: 0.85,
      bitDepth: 16,
      description: 'Ascending triumphant arpeggio'
    },
    explosion: {
      name: 'explosion',
      waveform: 'noise',
      startFreq: 200,
      endFreq: 40,
      slideType: 'exponential',
      duration: 0.45,
      attack: 0.005,
      decay: 0.35,
      sustainLevel: 0.2,
      release: 0.095,
      dutyCycle: 0.5,
      vibratoFreq: 0,
      vibratoDepth: 0,
      jumpTime: 0,
      jumpFreq: 0,
      volume: 0.90,
      bitDepth: 8,
      description: 'Crushed white-noise explosion rumble'
    },
    lion_roar: {
      name: 'lion_roar',
      waveform: 'sawtooth',
      startFreq: 95,
      endFreq: 180,
      slideType: 'exponential',
      duration: 0.65,
      attack: 0.08,
      decay: 0.45,
      sustainLevel: 0.4,
      release: 0.12,
      dutyCycle: 0.5,
      vibratoFreq: 12,
      vibratoDepth: 18,
      jumpTime: 0,
      jumpFreq: 0,
      volume: 0.95,
      bitDepth: 16,
      description: "Mighty lion roar of the official K'NEX Flow feline mascot"
    },
    hit: {
      name: 'hit',
      waveform: 'noise',
      startFreq: 260,
      endFreq: 70,
      slideType: 'exponential',
      duration: 0.14,
      attack: 0.002,
      decay: 0.11,
      sustainLevel: 0.1,
      release: 0.028,
      dutyCycle: 0.5,
      vibratoFreq: 0,
      vibratoDepth: 0,
      jumpTime: 0,
      jumpFreq: 0,
      volume: 0.85,
      bitDepth: 8,
      description: 'Punchy 8-bit impact / collision hit'
    },
    beep: {
      name: 'beep',
      waveform: 'square',
      startFreq: 880,
      endFreq: 880,
      slideType: 'linear',
      duration: 0.18,
      attack: 0.005,
      decay: 0.14,
      sustainLevel: 0.5,
      release: 0.035,
      dutyCycle: 0.5,
      vibratoFreq: 0,
      vibratoDepth: 0,
      jumpTime: 0,
      jumpFreq: 0,
      volume: 0.80,
      bitDepth: 16,
      description: 'Crisp 880 Hz confirmation beep'
    },
    chirp: {
      name: 'chirp',
      waveform: 'sine',
      startFreq: 600,
      endFreq: 1400,
      slideType: 'exponential',
      duration: 0.15,
      attack: 0.005,
      decay: 0.11,
      sustainLevel: 0.3,
      release: 0.035,
      dutyCycle: 0.5,
      vibratoFreq: 0,
      vibratoDepth: 0,
      jumpTime: 0,
      jumpFreq: 0,
      volume: 0.85,
      bitDepth: 16,
      description: 'Quick upward sine chirp'
    },
    alert: {
      name: 'alert',
      waveform: 'square',
      startFreq: 950,
      endFreq: 480,
      slideType: 'linear',
      duration: 0.28,
      attack: 0.005,
      decay: 0.22,
      sustainLevel: 0.4,
      release: 0.055,
      dutyCycle: 0.5,
      vibratoFreq: 0,
      vibratoDepth: 0,
      jumpTime: 0,
      jumpFreq: 0,
      volume: 0.85,
      bitDepth: 16,
      description: 'Short two-step warning alert tone'
    },
    click: {
      name: 'click',
      waveform: 'triangle',
      startFreq: 1200,
      endFreq: 400,
      slideType: 'exponential',
      duration: 0.06,
      attack: 0.001,
      decay: 0.045,
      sustainLevel: 0.1,
      release: 0.014,
      dutyCycle: 0.5,
      vibratoFreq: 0,
      vibratoDepth: 0,
      jumpTime: 0,
      jumpFreq: 0,
      volume: 0.80,
      bitDepth: 16,
      description: 'Snappy UI / tactile relay click'
    }
  };

  class KnexAudioSynth {
    constructor(options = {}) {
      this.baseUrl = (options.baseUrl || '').replace(/\/+$/, '');
      this.audioContext = null;
      this.currentPreset = 'jump';
      this.activeParams = Object.assign({}, RETRO_PRESETS.jump);
      this.analyser = null;
      this.animFrameId = null;
      this.onStatus = options.onStatus || null;
    }

    getAudioContext() {
      if (!this.audioContext && typeof window !== 'undefined') {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.audioContext = new AudioCtx();
        }
      }
      return this.audioContext;
    }

    /**
     * Synthesize 16-bit mono PCM sample buffer matching python synth.py
     */
    static synthesizePcm(params, sampleRate = 8000) {
      const p = Object.assign({}, params);
      const duration = Math.max(0.01, Number(p.duration || 0.25));
      const totalSamples = Math.floor(duration * sampleRate);
      const startFreq = Number(p.startFreq || 440);
      const endFreq = p.endFreq !== null && p.endFreq !== undefined ? Number(p.endFreq) : startFreq;
      const slideType = p.slideType || 'exponential';
      const attack = Number(p.attack || 0.005);
      const decay = Number(p.decay || 0.15);
      const sustain = Math.max(0, Math.min(1, Number(p.sustainLevel !== undefined ? p.sustainLevel : 0.3)));
      const release = Number(p.release || 0.05);
      const dutyCycle = Math.max(0.05, Math.min(0.95, Number(p.dutyCycle !== undefined ? p.dutyCycle : 0.5)));
      const vibratoFreq = Number(p.vibratoFreq || 0);
      const vibratoDepth = Number(p.vibratoDepth || 0);
      const jumpTime = Number(p.jumpTime || 0);
      const jumpFreq = Number(p.jumpFreq || 0);
      const volume = Math.max(0, Math.min(1, Number(p.volume !== undefined ? p.volume : 0.85)));
      const bitDepth = Number(p.bitDepth || 16);
      const waveform = (p.waveform || 'square').toLowerCase();

      const pcmBytes = new Uint8Array(totalSamples * 2);
      let phase = 0.0;
      let lastNoiseSample = 0.0;

      for (let n = 0; n < totalSamples; n++) {
        const t = n / sampleRate;
        const progress = Math.min(1.0, t / duration);

        // Frequency trajectory
        let fInst;
        if (jumpTime > 0 && progress >= jumpTime && jumpFreq > 0) {
          fInst = jumpFreq;
        } else if (slideType === 'linear') {
          fInst = startFreq + (endFreq - startFreq) * progress;
        } else {
          // Exponential slide
          const ratio = Math.max(1.0, endFreq) / Math.max(1.0, startFreq);
          fInst = startFreq * Math.pow(ratio, progress);
        }

        // Vibrato modulation
        if (vibratoFreq > 0 && vibratoDepth > 0) {
          fInst += Math.sin(2.0 * Math.PI * vibratoFreq * t) * vibratoDepth;
        }
        fInst = Math.max(20.0, Math.min(sampleRate * 0.48, fInst));

        // Advance phase
        phase += (2.0 * Math.PI * fInst) / sampleRate;
        if (phase > 100000.0) {
          phase = phase % (2.0 * Math.PI);
        }

        // Oscillator waveform
        const normPhase = ((phase % (2.0 * Math.PI)) + 2.0 * Math.PI) % (2.0 * Math.PI);
        let s = 0.0;
        if (waveform === 'square') {
          s = normPhase < (2.0 * Math.PI * dutyCycle) ? 1.0 : -1.0;
        } else if (waveform === 'sine') {
          s = Math.sin(normPhase);
        } else if (waveform === 'triangle') {
          s = (normPhase / Math.PI) - 1.0;
          s = 2.0 * Math.abs(s) - 1.0;
        } else if (waveform === 'sawtooth') {
          s = (normPhase / Math.PI) - 1.0;
        } else if (waveform === 'noise') {
          // Sample & hold noise rate-matched to fInst
          if (n % Math.max(1, Math.floor(sampleRate / Math.max(20.0, fInst))) === 0) {
            lastNoiseSample = Math.random() * 2.0 - 1.0;
          }
          s = lastNoiseSample;
        } else {
          s = normPhase < Math.PI ? 1.0 : -1.0;
        }

        // ADSR Envelope
        let env = 0.0;
        const sustainStart = attack + decay;
        const releaseStart = Math.max(sustainStart, duration - release);

        if (t < attack) {
          env = attack > 0 ? (t / attack) : 1.0;
        } else if (t < sustainStart) {
          const decProgress = decay > 0 ? ((t - attack) / decay) : 1.0;
          env = 1.0 - (1.0 - sustain) * decProgress;
        } else if (t < releaseStart) {
          env = sustain;
        } else {
          const relDuration = duration - releaseStart;
          const relProgress = relDuration > 0 ? ((t - releaseStart) / relDuration) : 1.0;
          env = sustain * (1.0 - Math.min(1.0, relProgress));
        }

        let sampleVal = s * env * volume;

        // Bitcrush effect (e.g. 8-bit or 4-bit quantization)
        if (bitDepth < 16) {
          const steps = Math.pow(2, bitDepth - 1);
          sampleVal = Math.round(sampleVal * steps) / steps;
        }

        // 16-bit signed PCM integer
        sampleVal = Math.max(-1.0, Math.min(1.0, sampleVal));
        const intSample = Math.floor(sampleVal * 32767.0);

        // Little endian 16-bit
        const byteOffset = n * 2;
        pcmBytes[byteOffset] = intSample & 0xff;
        pcmBytes[byteOffset + 1] = (intSample >> 8) & 0xff;
      }

      return pcmBytes;
    }

    /**
     * Synthesize standard RIFF/WAVE container
     */
    static synthesizeWav(params, sampleRate = 8000) {
      const pcm = KnexAudioSynth.synthesizePcm(params, sampleRate);
      const pcmLength = pcm.length;
      const totalLength = 44 + pcmLength;
      const buffer = new ArrayBuffer(totalLength);
      const view = new DataView(buffer);

      function writeString(offset, str) {
        for (let i = 0; i < str.length; i++) {
          view.setUint8(offset + i, str.charCodeAt(i));
        }
      }

      // RIFF header
      writeString(0, 'RIFF');
      view.setUint32(4, 36 + pcmLength, true);
      writeString(8, 'WAVE');

      // fmt chunk (PCM 16-bit mono)
      writeString(12, 'fmt ');
      view.setUint32(16, 16, true); // Subchunk1Size
      view.setUint16(20, 1, true);  // AudioFormat (PCM = 1)
      view.setUint16(22, 1, true);  // NumChannels (mono)
      view.setUint32(24, sampleRate, true); // SampleRate
      view.setUint32(28, sampleRate * 2, true); // ByteRate
      view.setUint16(32, 2, true);  // BlockAlign (16-bit mono = 2)
      view.setUint16(34, 16, true); // BitsPerSample

      // data chunk
      writeString(36, 'data');
      view.setUint32(40, pcmLength, true);

      // Copy PCM data
      const uint8 = new Uint8Array(buffer);
      uint8.set(pcm, 44);

      return uint8;
    }

    /**
     * Convert Uint8Array WAV to Base64 data URI
     */
    static wavToDataUri(wavBytes) {
      let binary = '';
      const len = wavBytes.byteLength;
      for (let i = 0; i < len; i++) {
        binary += String.fromCharCode(wavBytes[i]);
      }
      return 'data:audio/wav;base64,' + (typeof btoa !== 'undefined' ? btoa(binary) : Buffer.from(binary, 'binary').toString('base64'));
    }

    /**
     * Synthesize sound effect and compress directly into Nuvoton ISD2130 ADPCM payload
     *
     * @param {Object|string} paramsOrPresetName - Synth parameter configuration or preset key
     * @param {number} [sampleRate=8000] - Audio sample rate in Hz (default 8000 Hz)
     * @param {'high'|'fast'} [quality='high'] - Encoding quality level
     * @returns {Uint8Array} Compressed ISD2130 ADPCM payload bytes
     */
    static synthesizeIsd2130(paramsOrPresetName, sampleRate = 8000, quality = 'high') {
      const isdEncoder = typeof KnexISD2130 !== 'undefined'
        ? KnexISD2130
        : (typeof require !== 'undefined' ? require('./isd2130-encoder.js') : null);
      if (!isdEncoder) {
        throw new Error('KnexISD2130 codec is not loaded.');
      }
      let params;
      if (typeof paramsOrPresetName === 'string') {
        const key = paramsOrPresetName.toLowerCase();
        params = RETRO_PRESETS[key] || RETRO_PRESETS[key.replace('-', '_')];
        if (!params) throw new Error(`Unknown preset '${paramsOrPresetName}'`);
      } else {
        params = paramsOrPresetName;
      }
      const pcm = KnexAudioSynth.synthesizePcm(params, sampleRate);
      return isdEncoder.isd2130Encode(pcm, sampleRate, quality);
    }

    /**
     * Compile an array of retro sound presets into a full 131,072-byte K'NEX soundArea
     * completely in the browser without server communication.
     *
     * @param {string[]|Object[]} [presets=null] - Array of preset keys or param objects (defaults to all RETRO_PRESETS)
     * @param {number} [sampleRate=8000] - Sample rate in Hz
     * @param {'high'|'fast'} [quality='high'] - Encoder optimization level
     * @returns {{ bytes: Uint8Array, usableLength: number, checksum: number, soundCount: number, sounds: Uint8Array[] }}
     */
    static buildClientSoundArea(presets = null, sampleRate = 8000, quality = 'high') {
      const protocolEngine = typeof KnexProtocolEngine !== 'undefined'
        ? KnexProtocolEngine
        : (typeof require !== 'undefined' ? require('./protocol-knex.js') : null);
      if (!protocolEngine || typeof protocolEngine.buildSoundArea !== 'function') {
        throw new Error('KnexProtocolEngine is not loaded.');
      }
      const list = presets || Object.keys(RETRO_PRESETS);
      const compressedSounds = list.map(item => KnexAudioSynth.synthesizeIsd2130(item, sampleRate, quality));
      const soundArea = protocolEngine.buildSoundArea(compressedSounds);
      return {
        ...soundArea,
        sounds: compressedSounds
      };
    }

    /**
     * Play synthesized sound effect through Web Audio API
     */
    async play(paramsOrPresetName) {
      const ctx = this.getAudioContext();
      if (!ctx) {
        throw new Error('Web Audio API is not supported in this environment.');
      }

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      let params;
      if (typeof paramsOrPresetName === 'string') {
        const key = paramsOrPresetName.toLowerCase();
        params = RETRO_PRESETS[key] || RETRO_PRESETS[key.replace('-', '_')];
        if (!params) throw new Error(`Unknown preset '${paramsOrPresetName}'`);
      } else {
        params = paramsOrPresetName;
      }

      // Generate WAV and decode into audio buffer
      const wav = KnexAudioSynth.synthesizeWav(params, 22050);
      const audioBuffer = await ctx.decodeAudioData(wav.buffer.slice(0));

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;

      // Connect through AnalyserNode for real-time visualization
      if (!this.analyser) {
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 256;
      }

      source.connect(this.analyser);
      this.analyser.connect(ctx.destination);

      source.start();
      return source;
    }

    /**
     * Render static or real-time oscilloscope waveform to HTML5 canvas
     */
    static drawWaveform(canvas, wavOrPcmBytes, color = '#a78bfa') {
      if (!canvas || !canvas.getContext) return;
      const ctx = canvas.getContext('2d');
      const width = canvas.width;
      const height = canvas.height;

      // Clear dark background with grid
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, width, height);

      // Grid lines
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.moveTo(width / 2, 0);
      ctx.lineTo(width / 2, height);
      ctx.stroke();

      if (!wavOrPcmBytes || wavOrPcmBytes.length < 2) return;

      // Extract 16-bit samples (skip 44 bytes if RIFF WAV)
      const offset = (wavOrPcmBytes.length > 44 &&
        wavOrPcmBytes[0] === 0x52 && wavOrPcmBytes[1] === 0x49) ? 44 : 0;
      const sampleCount = Math.floor((wavOrPcmBytes.length - offset) / 2);
      if (sampleCount <= 0) return;

      const step = Math.max(1, Math.floor(sampleCount / width));

      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.shadowColor = color;
      ctx.shadowBlur = 4;
      ctx.beginPath();

      for (let x = 0; x < width; x++) {
        const sampleIdx = Math.min(sampleCount - 1, x * step);
        const byteIdx = offset + sampleIdx * 2;
        let s = wavOrPcmBytes[byteIdx] | (wavOrPcmBytes[byteIdx + 1] << 8);
        if (s >= 32768) s -= 65536; // signed 16-bit
        const norm = s / 32768.0;
        const y = (height / 2) - (norm * (height / 2) * 0.88);

        if (x === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }

      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    /**
     * Render static or real-time spectrogram frequency bars to HTML5 canvas
     */
    static drawSpectrogram(canvas, wavOrPcmBytes, color = '#38bdf8') {
      if (!canvas || !canvas.getContext) return;
      const ctx = canvas.getContext('2d');
      const width = canvas.width;
      const height = canvas.height;

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, width, height);

      if (!wavOrPcmBytes || wavOrPcmBytes.length < 2) return;

      // Simple pseudo-spectral estimation across time slices
      const offset = (wavOrPcmBytes.length > 44 &&
        wavOrPcmBytes[0] === 0x52 && wavOrPcmBytes[1] === 0x49) ? 44 : 0;
      const sampleCount = Math.floor((wavOrPcmBytes.length - offset) / 2);
      if (sampleCount <= 0) return;

      const numBars = 32;
      const barWidth = Math.max(2, (width / numBars) - 2);
      const sliceSize = Math.floor(sampleCount / numBars);

      for (let i = 0; i < numBars; i++) {
        let energy = 0;
        const start = offset + (i * sliceSize * 2);
        const end = Math.min(wavOrPcmBytes.length, start + sliceSize * 2);
        for (let j = start; j < end; j += 2) {
          let s = wavOrPcmBytes[j] | (wavOrPcmBytes[j + 1] << 8);
          if (s >= 32768) s -= 65536;
          energy += Math.abs(s / 32768.0);
        }
        const avg = sliceSize > 0 ? (energy / sliceSize) : 0;
        const barHeight = Math.min(height - 4, avg * (height - 4) * 1.5);
        const x = i * (barWidth + 2) + 2;
        const y = height - barHeight;

        // Gradient from cyan to purple
        const grad = ctx.createLinearGradient(0, height, 0, y);
        grad.addColorStop(0, '#06b6d4');
        grad.addColorStop(1, '#a855f7');

        ctx.fillStyle = grad;
        ctx.fillRect(x, y, barWidth, barHeight);
      }
    }

    /**
     * Call Studio server to export .knexsound bundle archive
     */
    async exportSoundBank(presets = null, bundleName = 'Retro SFX') {
      const payload = {
        name: bundleName,
        presets: presets || Object.keys(RETRO_PRESETS)
      };

      const res = await fetch(`${this.baseUrl}/api/synth/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Export failed' }));
        throw new Error(err.error || `HTTP ${res.status}`);
      }

      const data = await res.json();
      return data;
    }

    /**
     * Call Studio server to flash sound bank directly to controller slot
     */
    async flashSoundBank(slot = 0, presets = null, bundleName = 'Retro SFX') {
      const payload = {
        slot: Number(slot),
        name: bundleName,
        presets: presets || Object.keys(RETRO_PRESETS)
      };

      const res = await fetch(`${this.baseUrl}/api/synth/flash`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Flash failed' }));
        throw new Error(err.error || `HTTP ${res.status}`);
      }

      const data = await res.json();
      return data;
    }

    /**
     * Download bytes in browser
     */
    static triggerDownload(blobOrBytes, filename, mimeType = 'application/octet-stream') {
      if (typeof document === 'undefined') return;
      const blob = blobOrBytes instanceof Blob ? blobOrBytes : new Blob([blobOrBytes], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 200);
    }
  }

  return { KnexAudioSynth, RETRO_PRESETS };
});

