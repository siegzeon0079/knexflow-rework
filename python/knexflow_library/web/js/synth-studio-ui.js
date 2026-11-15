/**
 * K'NEX Flow - Visual Waveform Synthesizer & Sound Effect Studio UI Module (Phase 8 Stage 8.2)
 * Manages the procedural 8-bit audio synthesizer modal, waveform/spectrogram canvas visualizers,
 * ADSR & frequency parameter bindings, WAV/.knexsound exports, and 1-click controller slot flashing.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexSynthStudioUi = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  function getDocElement(id) {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      return document.getElementById(id);
    }
    return null;
  }

  function queryDocAll(selector) {
    if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
      return Array.from(document.querySelectorAll(selector));
    }
    return [];
  }

  function decodeBase64Bytes(b64) {
    if (typeof atob === 'function') {
      const binaryStr = atob(b64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      return bytes;
    }
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    return new Uint8Array();
  }

  class KnexSynthStudioUi {
    constructor(options = {}) {
      this.audioSynthClass = options.audioSynthClass || (typeof KnexAudioSynth !== 'undefined' ? KnexAudioSynth : null);
      this.presets = options.presets || (typeof RETRO_PRESETS !== 'undefined' ? RETRO_PRESETS : {});
      this.synth = options.synth || (this.audioSynthClass ? new this.audioSynthClass() : null);

      const defaultPreset = (this.presets && this.presets.jump) ? this.presets.jump : {
        name: 'Jump',
        waveform: 'square',
        slideType: 'exponential',
        bitDepth: 16,
        startFreq: 150,
        endFreq: 600,
        duration: 0.16,
        attack: 0.005,
        decay: 0.12,
        sustainLevel: 0.2,
        release: 0.035,
        description: ''
      };
      this.currentParams = Object.assign({}, defaultPreset);

      const els = options.elements || {};
      this.elements = {
        synthStudioBtn: els.synthStudioBtn !== undefined ? els.synthStudioBtn : getDocElement('synthStudioBtn'),
        synthStudioModal: els.synthStudioModal !== undefined ? els.synthStudioModal : getDocElement('synthStudioModal'),
        synthStudioCloseBtn: els.synthStudioCloseBtn !== undefined ? els.synthStudioCloseBtn : getDocElement('synthStudioCloseBtn'),
        waveCanvas: els.waveCanvas !== undefined ? els.waveCanvas : getDocElement('synthWaveCanvas'),
        specCanvas: els.specCanvas !== undefined ? els.specCanvas : getDocElement('synthSpecCanvas'),
        synthPresetDesc: els.synthPresetDesc !== undefined ? els.synthPresetDesc : getDocElement('synthPresetDesc'),
        synthStatusBadge: els.synthStatusBadge !== undefined ? els.synthStatusBadge : getDocElement('synthStatusBadge'),
        waveformSelect: els.waveformSelect !== undefined ? els.waveformSelect : getDocElement('synthWaveformSelect'),
        slideSelect: els.slideSelect !== undefined ? els.slideSelect : getDocElement('synthSlideSelect'),
        bitDepthSelect: els.bitDepthSelect !== undefined ? els.bitDepthSelect : getDocElement('synthBitDepthSelect'),
        startFreqSlider: els.startFreqSlider !== undefined ? els.startFreqSlider : getDocElement('synthStartFreqSlider'),
        startFreqVal: els.startFreqVal !== undefined ? els.startFreqVal : getDocElement('synthStartFreqVal'),
        endFreqSlider: els.endFreqSlider !== undefined ? els.endFreqSlider : getDocElement('synthEndFreqSlider'),
        endFreqVal: els.endFreqVal !== undefined ? els.endFreqVal : getDocElement('synthEndFreqVal'),
        durationSlider: els.durationSlider !== undefined ? els.durationSlider : getDocElement('synthDurationSlider'),
        durationVal: els.durationVal !== undefined ? els.durationVal : getDocElement('synthDurationVal'),
        attackSlider: els.attackSlider !== undefined ? els.attackSlider : getDocElement('synthAttackSlider'),
        attackVal: els.attackVal !== undefined ? els.attackVal : getDocElement('synthAttackVal'),
        decaySlider: els.decaySlider !== undefined ? els.decaySlider : getDocElement('synthDecaySlider'),
        decayVal: els.decayVal !== undefined ? els.decayVal : getDocElement('synthDecayVal'),
        sustainSlider: els.sustainSlider !== undefined ? els.sustainSlider : getDocElement('synthSustainSlider'),
        sustainVal: els.sustainVal !== undefined ? els.sustainVal : getDocElement('synthSustainVal'),
        releaseSlider: els.releaseSlider !== undefined ? els.releaseSlider : getDocElement('synthReleaseSlider'),
        releaseVal: els.releaseVal !== undefined ? els.releaseVal : getDocElement('synthReleaseVal'),
        synthPlayBtn: els.synthPlayBtn !== undefined ? els.synthPlayBtn : getDocElement('synthPlayBtn'),
        synthExportWavBtn: els.synthExportWavBtn !== undefined ? els.synthExportWavBtn : getDocElement('synthExportWavBtn'),
        synthExportBankBtn: els.synthExportBankBtn !== undefined ? els.synthExportBankBtn : getDocElement('synthExportBankBtn'),
        synthFlashBtn: els.synthFlashBtn !== undefined ? els.synthFlashBtn : getDocElement('synthFlashBtn'),
        synthSlotSelect: els.synthSlotSelect !== undefined ? els.synthSlotSelect : getDocElement('synthSlotSelect'),
        presetPills: els.presetPills !== undefined ? els.presetPills : queryDocAll('.synth-preset-pill')
      };

      this.callbacks = Object.assign({
        onLog: () => {}
      }, options.callbacks || {});

      if (this.audioSynthClass && this.elements.synthStudioModal) {
        this.bindEvents();
        this.syncFormWithParams();
      }
    }

    updateVisualizers() {
      if (!this.audioSynthClass || typeof this.audioSynthClass.synthesizeWav !== 'function') return;
      const wav = this.audioSynthClass.synthesizeWav(this.currentParams, 8000);
      if (this.elements.waveCanvas && typeof this.audioSynthClass.drawWaveform === 'function') {
        this.audioSynthClass.drawWaveform(this.elements.waveCanvas, wav, '#a78bfa');
      }
      if (this.elements.specCanvas && typeof this.audioSynthClass.drawSpectrogram === 'function') {
        this.audioSynthClass.drawSpectrogram(this.elements.specCanvas, wav, '#38bdf8');
      }
    }

    syncFormWithParams() {
      const p = this.currentParams;
      const {
        waveformSelect, slideSelect, bitDepthSelect,
        startFreqSlider, startFreqVal, endFreqSlider, endFreqVal,
        durationSlider, durationVal, attackSlider, attackVal,
        decaySlider, decayVal, sustainSlider, sustainVal,
        releaseSlider, releaseVal, synthPresetDesc
      } = this.elements;

      if (waveformSelect) waveformSelect.value = p.waveform || 'square';
      if (slideSelect) slideSelect.value = p.slideType || 'exponential';
      if (bitDepthSelect) bitDepthSelect.value = String(p.bitDepth || 16);
      if (startFreqSlider) {
        startFreqSlider.value = p.startFreq || 150;
        if (startFreqVal) startFreqVal.textContent = `${Math.round(p.startFreq || 150)} Hz`;
      }
      if (endFreqSlider) {
        endFreqSlider.value = p.endFreq !== null && p.endFreq !== undefined ? p.endFreq : p.startFreq;
        if (endFreqVal) endFreqVal.textContent = `${Math.round(Number(endFreqSlider.value))} Hz`;
      }
      if (durationSlider) {
        durationSlider.value = p.duration || 0.16;
        if (durationVal) durationVal.textContent = `${Number(p.duration || 0.16).toFixed(2)} s`;
      }
      if (attackSlider) {
        attackSlider.value = p.attack || 0.005;
        if (attackVal) attackVal.textContent = `${Math.round((p.attack || 0.005) * 1000)}ms`;
      }
      if (decaySlider) {
        decaySlider.value = p.decay || 0.12;
        if (decayVal) decayVal.textContent = `${Math.round((p.decay || 0.12) * 1000)}ms`;
      }
      if (sustainSlider) {
        sustainSlider.value = p.sustainLevel !== undefined ? p.sustainLevel : 0.2;
        if (sustainVal) sustainVal.textContent = `${Math.round(Number(sustainSlider.value) * 100)}%`;
      }
      if (releaseSlider) {
        releaseSlider.value = p.release || 0.035;
        if (releaseVal) releaseVal.textContent = `${Math.round((p.release || 0.035) * 1000)}ms`;
      }
      if (synthPresetDesc) synthPresetDesc.textContent = p.description || '';
      this.updateVisualizers();
    }

    onParamChange() {
      const p = this.currentParams;
      const {
        waveformSelect, slideSelect, bitDepthSelect,
        startFreqSlider, startFreqVal, endFreqSlider, endFreqVal,
        durationSlider, durationVal, attackSlider, attackVal,
        decaySlider, decayVal, sustainSlider, sustainVal,
        releaseSlider, releaseVal
      } = this.elements;

      if (waveformSelect) p.waveform = waveformSelect.value;
      if (slideSelect) p.slideType = slideSelect.value;
      if (bitDepthSelect) p.bitDepth = Number(bitDepthSelect.value);
      if (startFreqSlider) {
        p.startFreq = Number(startFreqSlider.value);
        if (startFreqVal) startFreqVal.textContent = `${Math.round(p.startFreq)} Hz`;
      }
      if (endFreqSlider) {
        p.endFreq = Number(endFreqSlider.value);
        if (endFreqVal) endFreqVal.textContent = `${Math.round(p.endFreq)} Hz`;
      }
      if (durationSlider) {
        p.duration = Number(durationSlider.value);
        if (durationVal) durationVal.textContent = `${p.duration.toFixed(2)} s`;
      }
      if (attackSlider) {
        p.attack = Number(attackSlider.value);
        if (attackVal) attackVal.textContent = `${Math.round(p.attack * 1000)}ms`;
      }
      if (decaySlider) {
        p.decay = Number(decaySlider.value);
        if (decayVal) decayVal.textContent = `${Math.round(p.decay * 1000)}ms`;
      }
      if (sustainSlider) {
        p.sustainLevel = Number(sustainSlider.value);
        if (sustainVal) sustainVal.textContent = `${Math.round(p.sustainLevel * 100)}%`;
      }
      if (releaseSlider) {
        p.release = Number(releaseSlider.value);
        if (releaseVal) releaseVal.textContent = `${Math.round(p.release * 1000)}ms`;
      }
      this.updateVisualizers();
    }

    selectPreset(presetName, activePill = null, playPreview = true) {
      if (!this.presets || !this.presets[presetName]) return false;
      this.currentParams = Object.assign({}, this.presets[presetName]);
      const pills = this.elements.presetPills || [];
      pills.forEach((p) => {
        p.className = 'synth-preset-pill px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs border border-slate-700 transition';
      });
      if (activePill) {
        activePill.className = 'synth-preset-pill active px-2.5 py-1 rounded bg-violet-600 text-white font-bold text-xs border border-violet-400 shadow-sm transition';
      }
      this.syncFormWithParams();
      if (playPreview && this.synth && typeof this.synth.play === 'function') {
        this.synth.play(this.currentParams).catch(() => {});
      }
      return true;
    }

    async playPreview() {
      const { synthStatusBadge } = this.elements;
      try {
        if (synthStatusBadge) {
          synthStatusBadge.textContent = 'PLAYING';
          synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-violet-950 text-violet-300 border border-violet-700 animate-pulse font-semibold';
        }
        if (this.synth && typeof this.synth.play === 'function') {
          await this.synth.play(this.currentParams);
        }
        const previewTimer = setTimeout(() => {
          if (synthStatusBadge) {
            synthStatusBadge.textContent = 'READY';
            synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 font-semibold';
          }
        }, Math.max(300, (this.currentParams.duration || 0.25) * 1000));
        if (previewTimer && typeof previewTimer.unref === 'function') previewTimer.unref();
      } catch (err) {
        this.callbacks.onLog('warn', `Audio preview notice: ${err.message}`);
      }
    }

    exportWav() {
      try {
        const wavBytes = this.audioSynthClass.synthesizeWav(this.currentParams, 8000);
        const name = (this.currentParams.name || 'retro_sfx').toLowerCase().replace(/\s+/g, '_');
        this.audioSynthClass.triggerDownload(wavBytes, `${name}.wav`, 'audio/wav');
        this.callbacks.onLog('success', `Exported "${name}.wav" (${wavBytes.length} bytes, 8kHz 16-bit mono).`);
      } catch (err) {
        this.callbacks.onLog('err', `WAV export failed: ${err.message}`);
      }
    }

    async exportSoundBank() {
      const { synthStatusBadge } = this.elements;
      try {
        if (synthStatusBadge) {
          synthStatusBadge.textContent = 'EXPORTING...';
          synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-700 font-semibold';
        }
        this.callbacks.onLog('sys', 'Building 8-bit retro sound bank (.knexsound)...');
        const data = await this.synth.exportSoundBank();
        const bytes = decodeBase64Bytes(data.soundBundleBase64);
        this.audioSynthClass.triggerDownload(bytes, data.filename || 'retro_sfx.knexsound');
        this.callbacks.onLog('success', `Exported .knexsound sound bank (${data.sizeBytes} bytes, ${data.assetCount} assets).`);

        if (synthStatusBadge) {
          synthStatusBadge.textContent = 'EXPORTED';
          synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700 font-bold';
          const exportTimer = setTimeout(() => {
            synthStatusBadge.textContent = 'READY';
            synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 font-semibold';
          }, 3000);
          if (exportTimer && typeof exportTimer.unref === 'function') exportTimer.unref();
        }
      } catch (err) {
        this.callbacks.onLog('err', `Sound bank export failed: ${err.message}`);
        if (synthStatusBadge) {
          synthStatusBadge.textContent = 'ERROR';
          synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-700 font-bold';
        }
      }
    }

    async flashSoundBank() {
      const { synthFlashBtn, synthSlotSelect, synthStatusBadge } = this.elements;
      const slot = Number(synthSlotSelect ? synthSlotSelect.value : 0);
      try {
        if (synthFlashBtn) synthFlashBtn.disabled = true;
        if (synthStatusBadge) {
          synthStatusBadge.textContent = `FLASHING S${slot}...`;
          synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-violet-950 text-violet-300 border border-violet-700 font-bold animate-pulse';
        }
        this.callbacks.onLog('sys', `Flashing retro sound bank to controller Slot ${slot}...`);

        const res = await this.synth.flashSoundBank(slot);
        this.callbacks.onLog('success', `Sound bank flashed! ${res.message || `Slot ${slot} updated.`}`);

        if (synthStatusBadge) {
          synthStatusBadge.textContent = `SLOT ${slot} FLASHED`;
          synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700 font-bold';
          const flashTimer = setTimeout(() => {
            synthStatusBadge.textContent = 'READY';
            synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 font-semibold';
          }, 4000);
          if (flashTimer && typeof flashTimer.unref === 'function') flashTimer.unref();
        }
      } catch (err) {
        this.callbacks.onLog('err', `Flash sound bank failed: ${err.message}`);
        if (synthStatusBadge) {
          synthStatusBadge.textContent = 'FLASH ERROR';
          synthStatusBadge.className = 'text-[10px] font-mono px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-700 font-bold';
        }
      } finally {
        if (synthFlashBtn) synthFlashBtn.disabled = false;
      }
    }

    bindEvents() {
      const {
        synthStudioBtn, synthStudioModal, synthStudioCloseBtn,
        waveformSelect, slideSelect, bitDepthSelect,
        startFreqSlider, endFreqSlider, durationSlider,
        attackSlider, decaySlider, sustainSlider, releaseSlider,
        synthPlayBtn, synthExportWavBtn, synthExportBankBtn, synthFlashBtn,
        presetPills
      } = this.elements;

      if (synthStudioBtn && synthStudioModal && typeof synthStudioBtn.addEventListener === 'function') {
        synthStudioBtn.addEventListener('click', () => {
          const isHidden = synthStudioModal.classList.contains('hidden');
          if (isHidden) {
            synthStudioModal.classList.remove('hidden');
            this.syncFormWithParams();
          } else {
            synthStudioModal.classList.add('hidden');
          }
        });
      }

      if (synthStudioCloseBtn && synthStudioModal && typeof synthStudioCloseBtn.addEventListener === 'function') {
        synthStudioCloseBtn.addEventListener('click', () => {
          synthStudioModal.classList.add('hidden');
        });
      }

      (presetPills || []).forEach((pill) => {
        if (pill && typeof pill.addEventListener === 'function') {
          pill.addEventListener('click', () => {
            const presetName = pill.getAttribute('data-preset');
            this.selectPreset(presetName, pill, true);
          });
        }
      });

      const boundChange = () => this.onParamChange();
      [waveformSelect, slideSelect, bitDepthSelect].forEach((el) => {
        if (el && typeof el.addEventListener === 'function') el.addEventListener('change', boundChange);
      });
      [startFreqSlider, endFreqSlider, durationSlider, attackSlider, decaySlider, sustainSlider, releaseSlider].forEach((el) => {
        if (el && typeof el.addEventListener === 'function') el.addEventListener('input', boundChange);
      });

      if (synthPlayBtn && typeof synthPlayBtn.addEventListener === 'function') {
        synthPlayBtn.addEventListener('click', () => this.playPreview());
      }
      if (synthExportWavBtn && typeof synthExportWavBtn.addEventListener === 'function') {
        synthExportWavBtn.addEventListener('click', () => this.exportWav());
      }
      if (synthExportBankBtn && typeof synthExportBankBtn.addEventListener === 'function') {
        synthExportBankBtn.addEventListener('click', () => this.exportSoundBank());
      }
      if (synthFlashBtn && typeof synthFlashBtn.addEventListener === 'function') {
        synthFlashBtn.addEventListener('click', () => this.flashSoundBank());
      }
    }
  }

  return KnexSynthStudioUi;
});
