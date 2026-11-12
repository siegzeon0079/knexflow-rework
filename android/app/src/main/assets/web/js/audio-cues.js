/**
 * K'NEX Education Robotics - Autonomous Audio Telemetry & Voice Cues
 * Zero-dependency procedural synthesis of standard acoustic telemetry
 * cues and robotic formant voice prompts for ISD2130 ADPCM sound partitions.
 */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexAudioCues = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CUE_ALIASES = {
    boot: 'ready',
    ready: 'ready',
    alert: 'obstacle',
    warning: 'obstacle',
    obstacle: 'obstacle',
    stall: 'error',
    fail: 'error',
    error: 'error',
    goal: 'success',
    complete: 'success',
    fanfare: 'success',
    success: 'success',
    ping: 'scan',
    sonar: 'scan',
    scan: 'scan',
    tick: 'click',
    ack: 'click',
    click: 'click',
    battery: 'low_battery',
    low_battery: 'low_battery'
  };

  const VOICE_ALIASES = {
    ready: 'ready',
    boot: 'ready',
    go: 'go',
    start: 'go',
    obstacle: 'obstacle',
    warning: 'warning',
    alert: 'warning',
    stop: 'stop',
    halt: 'stop',
    error: 'error',
    fail: 'error',
    stall: 'error',
    complete: 'complete',
    goal: 'complete',
    done: 'complete',
    success: 'complete'
  };

  const VOICE_PHONEMES = {
    ready: [
      [60, 350.0, 1100.0, 1600.0, true, 0.0, 0.8],
      [110, 530.0, 1840.0, 2480.0, true, 0.0, 1.0],
      [20, 250.0, 1600.0, 2400.0, false, 0.0, 0.0],
      [30, 350.0, 1700.0, 2600.0, true, 0.2, 0.9],
      [140, 270.0, 2290.0, 3010.0, true, 0.0, 0.9]
    ],
    go: [
      [35, 300.0, 1800.0, 2600.0, true, 0.15, 0.85],
      [220, 550.0, 900.0, 2400.0, true, 0.0, 1.0]
    ],
    obstacle: [
      [80, 730.0, 1100.0, 2440.0, true, 0.0, 0.9],
      [30, 250.0, 900.0, 2200.0, true, 0.0, 0.4],
      [70, 300.0, 1800.0, 3200.0, false, 0.8, 0.85],
      [30, 350.0, 1800.0, 2800.0, false, 0.6, 0.8],
      [60, 400.0, 1900.0, 2550.0, true, 0.0, 0.9],
      [25, 300.0, 2000.0, 2600.0, false, 0.5, 0.8],
      [90, 380.0, 1100.0, 2600.0, true, 0.0, 0.85]
    ],
    warning: [
      [60, 320.0, 700.0, 2400.0, true, 0.0, 0.8],
      [130, 580.0, 920.0, 2400.0, true, 0.0, 1.0],
      [50, 280.0, 1450.0, 2500.0, true, 0.0, 0.65],
      [50, 390.0, 1950.0, 2550.0, true, 0.0, 0.85],
      [90, 280.0, 2100.0, 2700.0, true, 0.0, 0.75]
    ],
    stop: [
      [80, 300.0, 1800.0, 3200.0, false, 0.85, 0.9],
      [30, 350.0, 1800.0, 2800.0, false, 0.6, 0.8],
      [130, 730.0, 1100.0, 2440.0, true, 0.0, 1.0],
      [30, 300.0, 1000.0, 2200.0, false, 0.5, 0.7]
    ],
    error: [
      [100, 530.0, 1840.0, 2480.0, true, 0.0, 1.0],
      [80, 380.0, 1300.0, 1650.0, true, 0.0, 0.85],
      [120, 490.0, 1350.0, 1690.0, true, 0.0, 0.9]
    ],
    complete: [
      [25, 300.0, 2000.0, 2600.0, false, 0.55, 0.8],
      [50, 500.0, 1150.0, 2500.0, true, 0.0, 0.8],
      [45, 280.0, 1100.0, 2500.0, true, 0.0, 0.65],
      [25, 300.0, 1000.0, 2200.0, false, 0.5, 0.75],
      [50, 380.0, 1200.0, 2600.0, true, 0.0, 0.85],
      [130, 270.0, 2290.0, 3010.0, true, 0.0, 1.0],
      [30, 350.0, 1800.0, 2800.0, false, 0.6, 0.75]
    ]
  };

  function canonicalCueName(name) {
    const clean = String(name || '').trim().toLowerCase();
    return CUE_ALIASES[clean] || clean;
  }

  function canonicalVoicePrompt(prompt) {
    const clean = String(prompt || '').trim().toLowerCase().replace(/^["']|["']$/g, '');
    return VOICE_ALIASES[clean] || clean;
  }

  function getCueNames() {
    return ['ready', 'obstacle', 'error', 'success', 'scan', 'click', 'low_battery'];
  }

  function getVoicePrompts() {
    return ['ready', 'go', 'obstacle', 'warning', 'stop', 'error', 'complete'];
  }

  function synthesizeCuePcm(name, sampleRate = 8000) {
    const cue = canonicalCueName(name);
    const samples = [];

    if (cue === 'ready') {
      const freqs = [523.25, 659.25, 783.99, 1046.50];
      const noteDur = 0.075;
      const nSamples = Math.floor(sampleRate * noteDur);
      for (let f of freqs) {
        for (let i = 0; i < nSamples; i++) {
          const t = i / nSamples;
          const env = t < 0.2 ? Math.pow(Math.sin(Math.PI * t), 0.5) : (1.0 - 0.7 * (t - 0.2) / 0.8);
          samples.push(Math.sin(2.0 * Math.PI * f * i / sampleRate) * env);
        }
      }
    } else if (cue === 'obstacle') {
      const pattern = [
        [1200.0, 0.06], [0.0, 0.02], [900.0, 0.06],
        [0.0, 0.04],
        [1200.0, 0.06], [0.0, 0.02], [900.0, 0.06]
      ];
      for (let [f, dur] of pattern) {
        const nSamples = Math.floor(sampleRate * dur);
        for (let i = 0; i < nSamples; i++) {
          if (f <= 0.0) {
            samples.push(0.0);
          } else {
            const t = i / nSamples;
            const env = t < 0.3 ? Math.sin(Math.PI * t) : (1.0 - (t - 0.3) / 0.7);
            samples.push(Math.sin(2.0 * Math.PI * f * i / sampleRate) * env);
          }
        }
      }
    } else if (cue === 'error') {
      const dur = 0.35;
      const nSamples = Math.floor(sampleRate * dur);
      let phase = 0.0;
      for (let i = 0; i < nSamples; i++) {
        const t = i / nSamples;
        const freq = 180.0 - 100.0 * Math.pow(t, 0.7);
        phase += 2.0 * Math.PI * freq / sampleRate;
        if (phase >= 2.0 * Math.PI) phase %= 2.0 * Math.PI;
        const saw = (phase / Math.PI) - 1.0;
        const sub = phase < Math.PI ? 1.0 : -1.0;
        const env = Math.pow(1.0 - t, 1.2);
        samples.push((0.7 * saw + 0.3 * sub) * env);
      }
    } else if (cue === 'success') {
      const notes = [
        [523.25, 0.07, 0.8],
        [783.99, 0.07, 0.9],
        [1046.50, 0.25, 1.0]
      ];
      for (let [f, dur, amp] of notes) {
        const nSamples = Math.floor(sampleRate * dur);
        for (let i = 0; i < nSamples; i++) {
          const t = i / nSamples;
          const env = t < 0.15 ? Math.sin(Math.PI * t * 0.5) : Math.pow(1.0 - (t - 0.15) / 0.85, 1.3);
          const val = (0.75 * Math.sin(2.0 * Math.PI * f * i / sampleRate) +
                       0.25 * Math.sin(4.0 * Math.PI * f * i / sampleRate)) * env * amp;
          samples.push(val);
        }
      }
    } else if (cue === 'scan') {
      const dur = 0.13;
      const nSamples = Math.floor(sampleRate * dur);
      let phase = 0.0;
      for (let i = 0; i < nSamples; i++) {
        const t = i / nSamples;
        const freq = 1800.0 * Math.pow(2600.0 / 1800.0, t);
        phase += 2.0 * Math.PI * freq / sampleRate;
        const env = Math.exp(-3.5 * t);
        samples.push(Math.sin(phase) * env);
      }
    } else if (cue === 'click') {
      const dur = 0.025;
      const nSamples = Math.floor(sampleRate * dur);
      for (let i = 0; i < nSamples; i++) {
        const t = i / nSamples;
        const env = Math.pow(1.0 - t, 4);
        samples.push(Math.sin(2.0 * Math.PI * 2200.0 * i / sampleRate) * env);
      }
    } else if (cue === 'low_battery') {
      const pattern = [
        [440.0, 0.10], [220.0, 0.12], [0.0, 0.04], [440.0, 0.10], [220.0, 0.12]
      ];
      for (let [f, dur] of pattern) {
        const nSamples = Math.floor(sampleRate * dur);
        for (let i = 0; i < nSamples; i++) {
          if (f <= 0.0) {
            samples.push(0.0);
          } else {
            const t = i / nSamples;
            const env = t > 0.1 ? (1.0 - 0.4 * t) : (t / 0.1);
            samples.push(Math.sin(2.0 * Math.PI * f * i / sampleRate) * env);
          }
        }
      }
    } else {
      const dur = 0.15;
      const nSamples = Math.floor(sampleRate * dur);
      for (let i = 0; i < nSamples; i++) {
        samples.push(Math.sin(2.0 * Math.PI * 440.0 * i / sampleRate));
      }
    }

    let maxAmp = 0.001;
    for (let s of samples) {
      const a = Math.abs(s);
      if (a > maxAmp) maxAmp = a;
    }
    const scale = 28000.0 / maxAmp;
    return samples.map(s => Math.max(-32768, Math.min(32767, Math.round(s * scale))));
  }

  function synthesizeVoicePcm(prompt, sampleRate = 8000, pitch = 130.0) {
    const word = canonicalVoicePrompt(prompt);
    const phonemes = VOICE_PHONEMES[word] || VOICE_PHONEMES.ready;

    const samples = [];
    let y1_1 = 0.0, y1_2 = 0.0;
    let y2_1 = 0.0, y2_2 = 0.0;
    let y3_1 = 0.0, y3_2 = 0.0;
    let glotPhase = 0.0;

    // Deterministic pseudo-random generator
    let seed = 42;
    function rand() {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return (seed / 4294967296) * 2.0 - 1.0;
    }

    for (let ph of phonemes) {
      const [durMs, f1, f2, f3, isVoiced, noiseGain, amp] = ph;
      const nSamples = Math.max(1, Math.floor(sampleRate * (durMs / 1000.0)));

      const r1 = Math.exp(-Math.PI * 80.0 / sampleRate);
      const c1 = 2.0 * r1 * Math.cos(2.0 * Math.PI * f1 / sampleRate);
      const c1_2 = -r1 * r1;
      const g1 = 1.0 - r1;

      const r2 = Math.exp(-Math.PI * 100.0 / sampleRate);
      const c2 = 2.0 * r2 * Math.cos(2.0 * Math.PI * f2 / sampleRate);
      const c2_2 = -r2 * r2;
      const g2 = 1.0 - r2;

      const r3 = Math.exp(-Math.PI * 120.0 / sampleRate);
      const c3 = 2.0 * r3 * Math.cos(2.0 * Math.PI * f3 / sampleRate);
      const c3_2 = -r3 * r3;
      const g3 = 1.0 - r3;

      for (let i = 0; i < nSamples; i++) {
        let glotIn = 0.0;
        if (isVoiced) {
          glotPhase += pitch / sampleRate;
          if (glotPhase >= 1.0) glotPhase -= 1.0;
          if (glotPhase < 0.4) {
            glotIn = Math.pow(Math.sin(Math.PI * glotPhase / 0.4), 2);
          } else if (glotPhase < 0.56) {
            glotIn = Math.cos(Math.PI * (glotPhase - 0.4) / 0.32);
          } else {
            glotIn = 0.0;
          }
        }

        const noiseIn = rand() * noiseGain;

        const x1 = glotIn * 1.0;
        const y1 = c1 * y1_1 + c1_2 * y1_2 + g1 * x1;
        y1_2 = y1_1; y1_1 = y1;

        const x2 = glotIn * 0.7;
        const y2 = c2 * y2_1 + c2_2 * y2_2 + g2 * x2;
        y2_2 = y2_1; y2_1 = y2;

        const x3 = glotIn * 0.4;
        const y3 = c3 * y3_1 + c3_2 * y3_2 + g3 * x3;
        y3_2 = y3_1; y3_1 = y3;

        const outVal = (y1 + y2 + y3) * amp + noiseIn * amp;
        samples.push(outVal);
      }
    }

    let maxAmp = 0.001;
    for (let s of samples) {
      const a = Math.abs(s);
      if (a > maxAmp) maxAmp = a;
    }
    const scale = 28000.0 / maxAmp;
    return samples.map(s => Math.max(-32768, Math.min(32767, Math.round(s * scale))));
  }

  function pcmToWav(pcmSamples, sampleRate = 8000) {
    const numSamples = pcmSamples.length;
    const byteRate = sampleRate * 2;
    const blockAlign = 2;
    const dataSize = numSamples * 2;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    function writeString(offset, str) {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    }

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true); // 16-bit
    writeString(36, 'data');
    view.setUint32(40, dataSize, true);

    for (let i = 0; i < numSamples; i++) {
      view.setInt16(44 + i * 2, pcmSamples[i], true);
    }
    return new Uint8Array(buffer);
  }

  function synthesizeCueWav(name, sampleRate = 8000) {
    const pcm = synthesizeCuePcm(name, sampleRate);
    return pcmToWav(pcm, sampleRate);
  }

  function synthesizeVoiceWav(prompt, sampleRate = 8000, pitch = 130.0) {
    const pcm = synthesizeVoicePcm(prompt, sampleRate, pitch);
    return pcmToWav(pcm, sampleRate);
  }

  return {
    CUE_ALIASES,
    VOICE_ALIASES,
    VOICE_PHONEMES,
    canonicalCueName,
    canonicalVoicePrompt,
    getCueNames,
    getVoicePrompts,
    synthesizeCuePcm,
    synthesizeVoicePcm,
    pcmToWav,
    synthesizeCueWav,
    synthesizeVoiceWav
  };
});

