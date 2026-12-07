/**
 * K'NEX Flow - Firmware Flashing, Package Inspector & Resource Profile UI Module (Phase 8 Stage 8.4)
 * Manages 1-click header slot compilation & flashing, .knexpackage preparation/upload/inspection,
 * Blockly workspace server compilation, and hardware resource profile bar rendering.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexFirmwareUi = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  function getPlatformBridge() {
    if (typeof KnexPlatformBridge !== 'undefined') return KnexPlatformBridge;
    if (typeof require === 'function') {
      try { return require('./platform-bridge.js'); } catch (_) {}
    }
    return null;
  }

  function getDocElement(id) {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      return document.getElementById(id);
    }
    return null;
  }

  function decodeBase64(value, name) {
    if (typeof value !== 'string') throw new TypeError(`${name} must be base64 text.`);
    let decoded;
    try {
      if (typeof atob === 'function') {
        decoded = atob(value);
      } else if (typeof Buffer !== 'undefined') {
        decoded = Buffer.from(value, 'base64').toString('binary');
      } else {
        throw new Error('Base64 decoder unavailable.');
      }
    } catch {
      throw new TypeError(`${name} contains invalid base64 data.`);
    }
    return Uint8Array.from(decoded, character => character.charCodeAt(0));
  }

  function encodeBase64(arr) {
    if (!arr || arr.length === 0) return '';
    const bytes = arr instanceof Uint8Array ? arr : new Uint8Array(arr);
    if (typeof btoa === 'function') {
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      return btoa(binary);
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes).toString('base64');
    }
    return '';
  }

  class KnexFirmwareUi {
    constructor(options = {}) {
      this.hid = options.hid || null;
      this.studio = options.studio || null;
      this.protocolClass = options.protocolClass || (typeof KnexProtocolEngine !== 'undefined' ? KnexProtocolEngine : null);
      this.inspectorClass = options.inspectorClass || (typeof KnexProgramPackageInspector !== 'undefined' ? KnexProgramPackageInspector : null);
      this.studioClientClass = options.studioClientClass || (typeof KnexStudioClient !== 'undefined' ? KnexStudioClient : null);

      const els = options.elements || {};
      this.elements = {
        headerFlashBtn: els.headerFlashBtn !== undefined ? els.headerFlashBtn : getDocElement('headerFlashBtn'),
        headerFlashBtnText: els.headerFlashBtnText !== undefined ? els.headerFlashBtnText : getDocElement('headerFlashBtnText'),
        headerFlashStatus: els.headerFlashStatus !== undefined ? els.headerFlashStatus : getDocElement('headerFlashStatus'),
        textProgramEditor: els.textProgramEditor !== undefined ? els.textProgramEditor : getDocElement('textProgramEditor'),
        programNameInput: els.programNameInput !== undefined ? els.programNameInput : getDocElement('programNameInput'),
        resourceRamPill: els.resourceRamPill !== undefined ? els.resourceRamPill : getDocElement('resourceRamPill'),
        resourceThreadsPill: els.resourceThreadsPill !== undefined ? els.resourceThreadsPill : getDocElement('resourceThreadsPill'),
        resourceFlashPill: els.resourceFlashPill !== undefined ? els.resourceFlashPill : getDocElement('resourceFlashPill'),
        resourceAudioPill: els.resourceAudioPill !== undefined ? els.resourceAudioPill : getDocElement('resourceAudioPill'),
        resourceProfileWarning: els.resourceProfileWarning !== undefined ? els.resourceProfileWarning : getDocElement('resourceProfileWarning'),
        uploadPackageBtn: els.uploadPackageBtn !== undefined ? els.uploadPackageBtn : getDocElement('uploadPackageBtn'),
        soundPackageInput: els.soundPackageInput !== undefined ? els.soundPackageInput : getDocElement('soundPackageInput'),
        inspectProgramPackageButton: els.inspectProgramPackageButton !== undefined ? els.inspectProgramPackageButton : getDocElement('inspectProgramPackageBtn'),
        inspectProgramPackageFile: els.inspectProgramPackageFile !== undefined ? els.inspectProgramPackageFile : getDocElement('inspectProgramPackageFile'),
        packageInspectionPanel: els.packageInspectionPanel !== undefined ? els.packageInspectionPanel : getDocElement('packageInspectionPanel'),
        packageInspectionStatus: els.packageInspectionStatus !== undefined ? els.packageInspectionStatus : getDocElement('packageInspectionStatus'),
        packageInspectionDetails: els.packageInspectionDetails !== undefined ? els.packageInspectionDetails : getDocElement('packageInspectionDetails')
      };

      this.callbacks = Object.assign({
        onLog: () => {},
        onUploadCompiledProgram: async (slot, compiledProgram) => this.storeCompiledProgram(slot, compiledProgram)
      }, options.callbacks || {});

      this.bindEvents();
    }

    renderResourceProfileBar(profile) {
      if (!profile || typeof profile !== 'object') return;
      const regsUsed = Number(profile.registersUsed ?? 0);
      const regsMax = Number(profile.registersMax ?? 16);
      const threadsUsed = Number(profile.threadsUsed ?? 1);
      const threadsMax = Number(profile.threadsMax ?? 16);
      const flashUsed = Number(profile.bytecodeBytes ?? 136);
      const flashMax = Number(profile.bytecodeMax ?? 16384);
      const flashPct = ((flashUsed / Math.max(1, flashMax)) * 100).toFixed(1);
      const audioKb = (Number(profile.soundBytesUsed ?? 0) / 1024).toFixed(1);
      const audioMaxKb = (Number(profile.soundBytesMax ?? 131072) / 1024).toFixed(1);
      const warnings = Array.isArray(profile.warnings) ? profile.warnings : [];

      const {
        resourceRamPill,
        resourceThreadsPill,
        resourceFlashPill,
        resourceAudioPill,
        resourceProfileWarning
      } = this.elements;

      if (resourceRamPill) {
        resourceRamPill.textContent = `RAM: ${regsUsed}/${regsMax}`;
        resourceRamPill.className = regsUsed >= 14
          ? 'rounded bg-amber-950/80 text-amber-300 px-2 py-0.5 border border-amber-700 font-bold'
          : 'rounded bg-slate-900 px-2 py-0.5 border border-slate-800';
      }
      if (resourceThreadsPill) {
        resourceThreadsPill.textContent = `Threads: ${threadsUsed}/${threadsMax}`;
      }
      if (resourceFlashPill) {
        resourceFlashPill.textContent = `Flash: ${flashUsed}/${flashMax} B (${flashPct}%)`;
        resourceFlashPill.className = flashUsed >= flashMax * 0.8
          ? 'rounded bg-amber-950/80 text-amber-300 px-2 py-0.5 border border-amber-700 font-bold'
          : 'rounded bg-slate-900 px-2 py-0.5 border border-slate-800';
      }
      if (resourceAudioPill) {
        resourceAudioPill.textContent = `Audio: ${audioKb}/${audioMaxKb} KB`;
      }
      if (resourceProfileWarning) {
        if (warnings.length > 0) {
          resourceProfileWarning.textContent = `⚠ ${warnings[0]}`;
          if (resourceProfileWarning.classList) resourceProfileWarning.classList.remove('hidden');
        } else {
          resourceProfileWarning.textContent = '';
          if (resourceProfileWarning.classList) resourceProfileWarning.classList.add('hidden');
        }
      }
    }

    async storeCompiledProgram(slot, compiledProgram, signal, onProgress = null) {
      if (signal && signal.aborted) throw new Error('Program stopped.');
      const hidConnected = Boolean(this.hid && this.hid.isConnected);
      const studioConnected = Boolean(this.studio && this.studio.isConnected);
      if (!hidConnected && !studioConnected) {
        throw new Error('Connect the physical controller before storing a compiled program.');
      }

      if (hidConnected) {
        const upload = await this.hid.uploadCompiledProgram(slot, {
          ...compiledProgram,
          onProgress: typeof onProgress === 'function' ? onProgress : compiledProgram.onProgress,
        });
        if (signal && signal.aborted) throw new Error('Program stopped.');
        return upload;
      }

      if (typeof onProgress === 'function') onProgress(10, 'program');
      const soundLength = Number(compiledProgram.soundLength || 0);
      const imageLength = Number(compiledProgram.imageLength || 0);
      const manifest = {
        name: compiledProgram.programName || compiledProgram.name || 'Studio Program',
        slot,
        controlProgramLength: compiledProgram.controlProgramLength,
        controlProgram: encodeBase64(compiledProgram.controlProgram),
        imageLength,
        soundLength,
        soundChecksum: soundLength > 0 ? (compiledProgram.soundChecksum || 0) : 0
      };
      if (compiledProgram.imageArea && compiledProgram.imageArea.byteLength === 32768) {
        manifest.imageArea = encodeBase64(compiledProgram.imageArea);
      }
      if (soundLength > 0 && compiledProgram.soundArea && compiledProgram.soundArea.byteLength === 131072) {
        manifest.soundArea = encodeBase64(compiledProgram.soundArea);
      }
      const res = await this.studio.upload(slot, manifest);
      if (signal && signal.aborted) throw new Error('Program stopped.');
      if (typeof onProgress === 'function') onProgress(100, 'complete');
      return {
        slot: res.slot !== undefined ? res.slot : slot,
        nameVerified: true,
        programName: res.programName || compiledProgram.name || 'Studio Program'
      };
    }

    prepareCompiledProgramPackage(manifest, slotOverride) {
      if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
        throw new TypeError('Compiler package must be a JSON object.');
      }
      const controlProgram = decodeBase64(manifest.controlProgram, 'controlProgram');
      if (controlProgram.length !== 32768) {
        throw new RangeError('controlProgram must decode to exactly 32768 bytes.');
      }

      let soundArea = { bytes: new Uint8Array(), usableLength: 0, checksum: 0, soundCount: 0 };
      if (manifest.soundArea !== undefined) {
        if (manifest.compressedSounds !== undefined) {
          throw new TypeError('Provide either a compiler soundArea or compressedSounds, not both.');
        }
        soundArea = this.protocolClass.validateCompiledSoundArea(
          decodeBase64(manifest.soundArea, 'soundArea'),
          manifest.soundLength,
          manifest.soundChecksum
        );
      } else if (manifest.compressedSounds !== undefined) {
        if (!Array.isArray(manifest.compressedSounds) || manifest.compressedSounds.length === 0) {
          throw new TypeError('compressedSounds must contain one or more compiler-compressed sound files in sound-ID order.');
        }
        soundArea = this.protocolClass.buildSoundArea(
          manifest.compressedSounds.map((value, index) => decodeBase64(value, `compressedSounds[${index}]`))
        );
      }

      let imageArea = manifest.imageArea === undefined
        ? new Uint8Array()
        : decodeBase64(manifest.imageArea, 'imageArea');
      let imageLength = Number(manifest.imageLength || 0);

      if ((!imageArea || imageArea.length === 0 || imageLength === 0) && typeof window !== 'undefined' && window.__knexLcdStudio && typeof window.__knexLcdStudio.buildImageArea === 'function') {
        const studioImg = window.__knexLcdStudio.buildImageArea();
        if (studioImg && studioImg.usableLength > 0) {
          imageArea = studioImg.area;
          imageLength = studioImg.usableLength;
        }
      }

      if (imageArea.length !== 0 && imageArea.length !== 32768) {
        throw new RangeError('imageArea must decode to exactly 32768 bytes when provided.');
      }

      const rawSlot = Number(slotOverride === undefined ? manifest.slot : slotOverride);
      if (!Number.isInteger(rawSlot) || (rawSlot !== -1 && rawSlot !== 255 && (rawSlot < 0 || rawSlot > 9))) {
        throw new RangeError('Program slot must be an integer from 0 to 9, or 255 for development slot.');
      }
      const slot = rawSlot === 255 ? -1 : rawSlot;
      const controlProgramLength = Number(manifest.controlProgramLength);
      if (!Number.isInteger(controlProgramLength) || controlProgramLength < 1 || controlProgramLength > 32768) {
        throw new RangeError('controlProgramLength must be an integer from 1 to 32768.');
      }
      if (!Number.isInteger(imageLength) || imageLength < 0 || imageLength > imageArea.length) {
        throw new RangeError('imageLength must be an integer within the supplied image area.');
      }

      const preparedResult = {
        slot,
        name: typeof manifest.name === 'string' ? manifest.name : 'Compiled Blockly program',
        soundCount: soundArea.soundCount,
        compiledProgram: {
          controlProgram,
          controlProgramLength,
          imageArea,
          imageLength,
          soundArea: soundArea.bytes,
          soundLength: soundArea.usableLength,
          soundChecksum: soundArea.checksum,
          ...(Array.isArray(manifest.soundDescriptors) ? { soundDescriptors: manifest.soundDescriptors } : {}),
          ...(Number.isFinite(Number(manifest.soundSampleRate)) ? { soundSampleRate: Number(manifest.soundSampleRate) } : {}),
          programName: typeof manifest.name === 'string' ? manifest.name : 'Compiled Blockly program'
        }
      };

      if (this.inspectorClass && typeof this.inspectorClass.profilePackage === 'function') {
        this.renderResourceProfileBar(this.inspectorClass.profilePackage(manifest, preparedResult));
      } else if (manifest.resourceProfile) {
        this.renderResourceProfileBar(manifest.resourceProfile);
      }
      return preparedResult;
    }

    async compileBlocklyWorkspace(workspaceXml, programName, options = {}) {
      if (typeof workspaceXml !== 'string' || workspaceXml.length === 0 || workspaceXml.length > 1024 * 1024) {
        throw new TypeError('Blockly workspace XML must be present and smaller than 1 MB.');
      }
      let imageArea = options && options.imageArea;
      let imageLength = options && options.imageLength;
      if (!imageArea && typeof window !== 'undefined' && window.__knexLcdStudio && typeof window.__knexLcdStudio.getImageAreaBase64 === 'function') {
        const studioImg = window.__knexLcdStudio.getImageAreaBase64();
        if (studioImg) {
          imageArea = studioImg.imageArea;
          imageLength = studioImg.imageLength;
        }
      }
      const requestPayload = { workspaceXml, programName };
      if (imageArea) {
        requestPayload.imageArea = imageArea;
        requestPayload.imageLength = imageLength;
      }

      // Check for native Tauri IPC (v1 or v2 withGlobalTauri or internal IPC bridge)
      const bridge = getPlatformBridge();
      const tauriInvoke = bridge && typeof bridge.getTauriInvoke === 'function'
        ? bridge.getTauriInvoke()
        : ((typeof window !== 'undefined')
          ? (window.__TAURI__?.core?.invoke || window.__TAURI__?.invoke || window.__TAURI_INTERNALS__?.invoke)
          : null);

      const isStandalone = bridge && typeof bridge.isStandalone === 'function'
        ? bridge.isStandalone()
        : (typeof window !== 'undefined' && (
          Boolean(tauriInvoke) ||
          Boolean(window.__TAURI__) ||
          Boolean(window.__TAURI_INTERNALS__) ||
          (window.location && (
            window.location.protocol === 'tauri:' ||
            window.location.hostname === 'tauri.localhost' ||
            window.location.protocol === 'file:'
          ))
        ));

      const jsCompiler = (typeof window !== 'undefined' && window.KnexBytecodeCompiler)
        ? window.KnexBytecodeCompiler
        : null;
      const isAndroidWebView = bridge && typeof bridge.isAndroidWebView === 'function'
        ? bridge.isAndroidWebView()
        : (typeof document !== 'undefined' && (
          document.documentElement?.getAttribute('data-env') === 'android-webview' ||
          (typeof window !== 'undefined' && Boolean(window.KnexAndroidNative))
        ));
      const isEsp32SoftAp = Boolean(
        bridge && typeof bridge.isEsp32SoftApHost === 'function' && bridge.isEsp32SoftApHost()
      );
      const isEsp32BridgeOnly = Boolean(
        this.hid && this.hid.isConnected && this.hid.device && this.hid.device._esp32Client &&
        !(this.studio && this.studio.isConnected)
      );

      const compileOfflineWithJs = () => {
        const result = jsCompiler.compileWorkspace(workspaceXml, programName);
        if (imageArea && (!result.imageArea || result.imageLength === 0)) {
          result.imageArea = imageArea;
          result.imageLength = imageLength || 32768;
        }
        if (result && result.resourceProfile) {
          this.renderResourceProfileBar(result.resourceProfile);
        }
        return result;
      };

      // On Standalone Desktop (Tauri), Android WebView, or ESP32-S3 On-Chip Web Studio / Bridge,
      // compile 100% in-process via pure-JS bytecode compiler with zero Python dependency
      if ((isStandalone || isAndroidWebView || isEsp32SoftAp || isEsp32BridgeOnly) && jsCompiler) {
        return compileOfflineWithJs();
      }

      // In standalone desktop mode, fall back to native Tauri IPC only if JS compiler is unavailable
      if (typeof tauriInvoke === 'function') {
        try {
          const result = await tauriInvoke('compile_program', { payload: requestPayload });
          if (imageArea && (!result.imageArea || result.imageLength === 0)) {
            result.imageArea = imageArea;
            result.imageLength = imageLength || 32768;
          }
          if (result && result.resourceProfile) {
            this.renderResourceProfileBar(result.resourceProfile);
          }
          return result;
        } catch (ipcErr) {
          if (jsCompiler) {
            return compileOfflineWithJs();
          }
          const message = (ipcErr && typeof ipcErr === 'object') ? (ipcErr.message || JSON.stringify(ipcErr)) : String(ipcErr);
          throw new Error(`Compiler error: ${message}`);
        }
      }

      if (isStandalone) {
        throw new Error('Native compiler bridge is not initialized in standalone desktop mode.');
      }

      // Web mode: use configured studio baseUrl or standard API endpoint,
      // falling back to offline JS compiler if backend is unreachable or static-hosted (e.g. HTTP 404).
      const targetUrl = (this.studio && this.studio.baseUrl)
        ? `${this.studio.baseUrl}/api/compile`
        : '/api/compile';

      let response;
      try {
        response = await fetch(targetUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestPayload)
        });
      } catch (err) {
        if (jsCompiler) {
          return compileOfflineWithJs();
        }
        throw new Error(`Compiler service unreachable (${err.message}). Ensure K'NEX Studio backend is active.`);
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        if (jsCompiler && (response.status === 404 || response.status === 405 || response.status === 501)) {
          return compileOfflineWithJs();
        }
        throw new Error(`Compiler service returned an invalid response (HTTP ${response.status}). Expected JSON.`);
      }

      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error(`Compiler service returned an invalid response (HTTP ${response.status}).`);
      }
      if (!response.ok) {
        throw new Error(result && typeof result.error === 'string'
          ? result.error
          : `Compiler service failed (HTTP ${response.status}).`);
      }
      if (imageArea && (!result.imageArea || result.imageLength === 0)) {
        result.imageArea = imageArea;
        result.imageLength = imageLength || 32768;
      }
      if (result && result.resourceProfile) {
        this.renderResourceProfileBar(result.resourceProfile);
      }
      return result;
    }

    parseCompilerDiagnostic(err) {
      const message = (err && err.message) ? String(err.message) : String(err || 'Compilation failed.');
      let line = err && Number.isInteger(err.line) ? err.line : null;
      let column = err && Number.isInteger(err.column) ? err.column : null;
      let blockId = err && err.blockId ? String(err.blockId) : null;

      if (line === null) {
        const lineMatch = message.match(/\bline\s+(\d+)(?:(?:\s*,\s*|\s+)(?:col(?:umn)?\s+)?(\d+))?/i)
          || message.match(/:(\d+):(\d+)\b/);
        if (lineMatch) {
          line = Number(lineMatch[1]);
          if (lineMatch[2]) column = Number(lineMatch[2]);
        }
      }

      if (!blockId) {
        const blockMatch = message.match(/\bblock(?:\s+id)?\s+["']([^"']+)["']/i);
        if (blockMatch) blockId = blockMatch[1];
      }

      return { message, line, column, blockId };
    }

    emitCompilerDiagnostic(diagnostic) {
      if (typeof window !== 'undefined' && typeof CustomEvent === 'function' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('knex:compiler-error', { detail: diagnostic || null }));
      }
    }

    formatFlashPhaseStatus(slot, percent, phase) {
      const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
      if (phase === 'preflight') return `S${slot} PREP...`;
      if (phase === 'image') return `S${slot} LCD ${pct}%`;
      if (phase === 'sound') return `S${slot} SFX ${pct}%`;
      if (phase === 'finalize') return `VERIFYING...`;
      if (phase === 'complete') return `SLOT ${slot} OK`;
      return `S${slot} ${pct}%`;
    }

    async handleHeaderFlash(slot, setFlashStatus) {
      const textEditor = this.elements.textProgramEditor || getDocElement('textProgramEditor');
      const programNameInput = this.elements.programNameInput || getDocElement('programNameInput');
      const { headerFlashBtn, headerFlashBtnText, headerFlashStatus } = this.elements;
      const headerFlashProgressFill = this.elements.headerFlashProgressFill || getDocElement('headerFlashProgressFill');
      const progName = (programNameInput && programNameInput.value && programNameInput.value.trim()) || 'Studio Program';
      const targetSlot = Number.isInteger(Number(slot)) ? Number(slot) : 0;

      let workspaceXml = null;
      let sourceText = null;
      let textParseError = null;

      if (typeof window !== 'undefined' && typeof window.getCurrentWorkspaceXml === 'function') {
        try {
          workspaceXml = window.getCurrentWorkspaceXml();
        } catch (_) {}
      }

      if (!workspaceXml && textEditor && textEditor.value && textEditor.value.trim().length > 0) {
        sourceText = textEditor.value.trim();
        if (typeof KnexTextProgramming !== 'undefined' && typeof KnexTextProgramming.toBlocklyXml === 'function' && typeof KnexTextProgramming.parse === 'function') {
          try {
            workspaceXml = KnexTextProgramming.toBlocklyXml(KnexTextProgramming.parse(sourceText));
          } catch (parseErr) {
            textParseError = parseErr;
          }
        }
      }

      if (textParseError && !workspaceXml) {
        const diagnostic = this.parseCompilerDiagnostic(textParseError);
        this.emitCompilerDiagnostic(diagnostic);
        if (typeof setFlashStatus === 'function') setFlashStatus('SYNTAX ERR', 'error');
        this.callbacks.onLog('err', `KinexBasic syntax error: ${diagnostic.message}`);
        return;
      }

      if (!workspaceXml && !sourceText) {
        if (typeof setFlashStatus === 'function') setFlashStatus('NO CODE', 'warning');
        this.callbacks.onLog('warn', 'No program text or Blockly blocks found to compile.');
        return;
      }

      this.emitCompilerDiagnostic(null);
      if (headerFlashBtn) headerFlashBtn.disabled = true;
      if (headerFlashBtnText) headerFlashBtnText.textContent = '...';
      if (headerFlashProgressFill && headerFlashProgressFill.style) headerFlashProgressFill.style.width = '0%';
      if (typeof setFlashStatus === 'function') setFlashStatus('COMPILING...', 'info');
      this.callbacks.onLog('sys', `Compiling "${progName}" via Studio compiler...`);

      const onProgress = (percent, phase) => {
        const pct = Math.max(0, Math.min(100, Math.round(percent)));
        if (headerFlashProgressFill && headerFlashProgressFill.style) {
          headerFlashProgressFill.style.width = `${pct}%`;
        }
        if (headerFlashBtnText && phase !== 'complete') {
          headerFlashBtnText.textContent = `${pct}%`;
        }
        if (typeof setFlashStatus === 'function') {
          setFlashStatus(this.formatFlashPhaseStatus(targetSlot, percent, phase), phase === 'complete' ? 'success' : 'info');
        }
      };

      try {
        let manifest = null;
        if (workspaceXml) {
          const compiler = (typeof window !== 'undefined' && window.knexRobot && typeof window.knexRobot.compileBlocklyWorkspace === 'function')
            ? window.knexRobot.compileBlocklyWorkspace.bind(window.knexRobot)
            : this.compileBlocklyWorkspace.bind(this);
          manifest = await compiler(workspaceXml, progName);
        } else {
          const client = this.studio || (this.studioClientClass ? new this.studioClientClass() : null);
          if (!client) throw new Error('Studio client unavailable for raw text compilation.');
          manifest = await client.compile({
            workspaceXml: null,
            sourceText,
            programName: progName
          });
        }

        this.callbacks.onLog('success', `Compilation succeeded (${manifest.controlProgramLength} bytes). Flashing to slot ${targetSlot}...`);
        if (typeof setFlashStatus === 'function') setFlashStatus(`S${targetSlot} 0%`, 'info');

        let result;
        const hasDirectUploader = typeof window !== 'undefined' && window.knexRobot && typeof window.knexRobot.uploadCompiledProgram === 'function';
        const isHidActive = (this.hid && this.hid.isConnected) || (typeof window !== 'undefined' && window.knexRobot && typeof window.knexRobot.isPhysicalControllerConnected === 'function' && window.knexRobot.isPhysicalControllerConnected());

        if (hasDirectUploader && isHidActive) {
          const prepared = (typeof window.knexRobot.prepareCompiledProgramPackage === 'function')
            ? window.knexRobot.prepareCompiledProgramPackage(manifest, targetSlot)
            : this.prepareCompiledProgramPackage(manifest, targetSlot);
          result = await window.knexRobot.uploadCompiledProgram(targetSlot, prepared.compiledProgram, null, onProgress);
        } else if (this.hid && this.hid.isConnected) {
          const prepared = this.prepareCompiledProgramPackage(manifest, targetSlot);
          result = await this.hid.uploadCompiledProgram(targetSlot, {
            ...prepared.compiledProgram,
            onProgress,
          });
        } else {
          const client = this.studio || (this.studioClientClass ? new this.studioClientClass() : null);
          if (!client || typeof client.upload !== 'function') {
            throw new Error('Connect the physical controller before flashing a program.');
          }
          onProgress(15, 'program');
          result = await client.upload(targetSlot, manifest);
          onProgress(100, 'complete');
        }

        if (result && result.success !== false) {
          if (typeof setFlashStatus === 'function') setFlashStatus(`SLOT ${targetSlot} OK`, 'success');
          this.callbacks.onLog('success', `Flash verified! "${manifest.name || progName}" successfully stored in Slot ${targetSlot}.`);
          if (typeof window !== 'undefined' && typeof window.playBrowserTone === 'function') {
            try { window.playBrowserTone(659, 150); } catch (_) {}
          }
        } else {
          if (typeof setFlashStatus === 'function') setFlashStatus('FLASH ERR', 'error');
          this.callbacks.onLog('err', `Flash error: ${(result && (result.error || result.message)) || 'Unknown upload error'}`);
        }
      } catch (err) {
        const diagnostic = this.parseCompilerDiagnostic(err);
        this.emitCompilerDiagnostic(diagnostic);
        if (typeof setFlashStatus === 'function') setFlashStatus('FAILED', 'error');
        this.callbacks.onLog('err', `Studio compilation / flash failed: ${diagnostic.message}`);
      } finally {
        if (headerFlashBtn) headerFlashBtn.disabled = false;
        if (headerFlashBtnText) headerFlashBtnText.textContent = 'FLASH';
        if (headerFlashProgressFill && headerFlashProgressFill.style) headerFlashProgressFill.style.width = '0%';
        const setTo = (typeof window !== 'undefined' && typeof window.setTimeout === 'function')
          ? window.setTimeout.bind(window)
          : setTimeout;
        const hideTimer = setTo(() => {
          if (headerFlashStatus && headerFlashStatus.classList) headerFlashStatus.classList.add('hidden');
        }, 5000);
        if (hideTimer && typeof hideTimer.unref === 'function') hideTimer.unref();
      }
    }

    bindEvents() {
      const {
        uploadPackageBtn,
        soundPackageInput,
        inspectProgramPackageButton,
        inspectProgramPackageFile,
        packageInspectionPanel,
        packageInspectionStatus,
        packageInspectionDetails
      } = this.elements;

      if (uploadPackageBtn && soundPackageInput && typeof uploadPackageBtn.addEventListener === 'function') {
        uploadPackageBtn.addEventListener('click', () => {
          soundPackageInput.click();
        });
      }

      if (soundPackageInput && typeof soundPackageInput.addEventListener === 'function') {
        soundPackageInput.addEventListener('change', async () => {
          const file = soundPackageInput.files && soundPackageInput.files[0];
          if (!file) return;
          const { headerFlashBtnText, headerFlashStatus } = this.elements;

          try {
            const manifest = JSON.parse(await file.text());
            const prepared = (typeof window !== 'undefined' && window.knexRobot && typeof window.knexRobot.prepareCompiledProgramPackage === 'function')
              ? window.knexRobot.prepareCompiledProgramPackage(manifest)
              : this.prepareCompiledProgramPackage(manifest);
            const uploader = (typeof window !== 'undefined' && window.knexRobot && typeof window.knexRobot.uploadCompiledProgram === 'function')
              ? window.knexRobot.uploadCompiledProgram.bind(window.knexRobot)
              : this.callbacks.onUploadCompiledProgram;
            const onProgress = (percent, phase) => {
              if (headerFlashStatus) {
                headerFlashStatus.classList.remove('hidden');
                headerFlashStatus.textContent = this.formatFlashPhaseStatus(prepared.slot, percent, phase);
              }
              if (headerFlashBtnText && phase !== 'complete') {
                headerFlashBtnText.textContent = `${Math.max(0, Math.min(100, Math.round(percent)))}%`;
              }
            };
            const result = await uploader(prepared.slot, {
              ...prepared.compiledProgram,
              onProgress,
            }, null, onProgress);
            this.callbacks.onLog('success', `Uploaded compiled program to slot ${result.slot} (${prepared.soundCount} sound asset(s)); it was not started.`);
          } catch (err) {
            this.callbacks.onLog('err', `Compiled program load failed: ${err.message}`);
          } finally {
            if (headerFlashBtnText) headerFlashBtnText.textContent = 'FLASH';
            soundPackageInput.value = '';
          }
        });
      }

      if (inspectProgramPackageButton && inspectProgramPackageFile && typeof inspectProgramPackageButton.addEventListener === 'function') {
        inspectProgramPackageButton.addEventListener('click', () => inspectProgramPackageFile.click());
        inspectProgramPackageFile.addEventListener('change', async () => {
          const file = inspectProgramPackageFile.files && inspectProgramPackageFile.files[0];
          inspectProgramPackageFile.value = '';
          if (!file) return;

          if (packageInspectionPanel) packageInspectionPanel.hidden = false;
          if (packageInspectionStatus) packageInspectionStatus.textContent = `Validating "${file.name}" locally...`;
          if (packageInspectionDetails) packageInspectionDetails.textContent = '';
          try {
            const manifest = JSON.parse(await file.text());
            const prepared = (typeof window !== 'undefined' && window.knexRobot && typeof window.knexRobot.prepareCompiledProgramPackage === 'function')
              ? window.knexRobot.prepareCompiledProgramPackage(manifest, 0)
              : this.prepareCompiledProgramPackage(manifest, 0);
            const summary = await this.inspectorClass.inspectPackage(manifest, prepared);
            if (packageInspectionStatus) packageInspectionStatus.textContent = `Inspected "${file.name}". No controller command was sent.`;
            if (packageInspectionDetails) {
              packageInspectionDetails.textContent = [
                `Program: ${summary.name}`,
                `Declared motor ports: ${summary.motorPorts}`,
                `Compiler: ${summary.compiler}`,
                `Control program: ${summary.controlProgramLength} usable bytes`,
                `Control-program SHA-256: ${summary.controlProgramSha256}`,
                `Image data: ${summary.imageLength} usable bytes`,
                `Sound data: ${summary.soundLength} usable bytes (${summary.soundCount} asset(s))`
              ].join('\n');
            }
          } catch (error) {
            if (packageInspectionStatus) packageInspectionStatus.textContent = `Package inspection failed: ${error.message}`;
            this.callbacks.onLog('err', `Package inspection failed: ${error.message}`);
          }
        });
      }
    }
  }

  return KnexFirmwareUi;
});
