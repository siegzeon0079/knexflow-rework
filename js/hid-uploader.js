(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexHidUploader = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function toUint8Array(data) {
    if (data === undefined || data === null) return new Uint8Array(0);
    if (data instanceof Uint8Array) return data;
    if (ArrayBuffer.isView(data)) {
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (Array.isArray(data)) return Uint8Array.from(data);
    throw new TypeError('Program area data must be a byte array or ArrayBuffer.');
  }

  function checksum24(bytes) {
    let total = 0;
    for (const value of bytes) {
      total = (total + value) & 0xFFFFFF;
    }
    return total;
  }

  function fixedArea(data, capacity, name, usableLength) {
    const source = toUint8Array(data);
    if (source.length > capacity) {
      throw new RangeError(`${name} exceeds its ${capacity}-byte area capacity.`);
    }
    if (!Number.isInteger(usableLength) || usableLength < 0 || usableLength > source.length) {
      throw new RangeError(`${name} usable length must be between 0 and ${source.length}.`);
    }
    const bytes = new Uint8Array(capacity);
    bytes.set(source);
    return { bytes: bytes, usableLength: usableLength };
  }

  function getEngineClass(engine) {
    if (engine && engine.constructor) return engine.constructor;
    if (typeof KnexHidEngine !== 'undefined') return KnexHidEngine;
    return null;
  }

  function computeChecksum24(engine, bytes) {
    const cls = getEngineClass(engine);
    if (cls && typeof cls.checksum24 === 'function') {
      return cls.checksum24(bytes);
    }
    return checksum24(bytes);
  }

  async function resolveStartProfile(engine, params) {
    const cls = getEngineClass(engine);
    if (cls && typeof cls.getDevelopmentProgramStartProfile === 'function') {
      return cls.getDevelopmentProgramStartProfile(params);
    }
    return 'motors-disconnected';
  }

  async function sendChunkAndWaitForAck(engine, headerPacket, dataBytes, offset, ackLabel) {
    if (typeof engine.device.sendReportNowait === 'function') {
      const sendStreamReport = (pkt) => engine.device.sendReportNowait(0x00, pkt);
      await Promise.all([
        sendStreamReport(headerPacket),
        sendStreamReport(dataBytes.subarray(offset, offset + 64)),
        sendStreamReport(dataBytes.subarray(offset + 64, offset + 128)),
        sendStreamReport(dataBytes.subarray(offset + 128, offset + 192)),
        engine.sendCommandAndWaitForAck(dataBytes.subarray(offset + 192, offset + 256), ackLabel)
      ]);
      return;
    }

    await engine.device.sendReport(0x00, headerPacket);
    await engine.device.sendReport(0x00, dataBytes.subarray(offset, offset + 64));
    await engine.device.sendReport(0x00, dataBytes.subarray(offset + 64, offset + 128));
    await engine.device.sendReport(0x00, dataBytes.subarray(offset + 128, offset + 192));
    await engine.sendCommandAndWaitForAck(dataBytes.subarray(offset + 192, offset + 256), ackLabel);
  }

  async function transferProgramArea(engine, area, slot, bytes, usableLength, onChunkProgress = null) {
    const chunkSize = 256;
    const paddedLength = Math.ceil(usableLength / chunkSize) * chunkSize;
    if (paddedLength > bytes.length) {
      throw new RangeError(`Area ${area} does not contain the padding required for its final 256-byte transfer.`);
    }

    for (let offset = 0; offset < paddedLength; offset += chunkSize) {
      if (offset % 4096 === 0) {
        await engine.sendCommandAndWaitForAck(
          engine.protocol.buildDataTransferPacket(area, slot, 0, offset),
          `Area ${area} transfer for slot ${slot} at ${offset}`
        );
      }
      await sendChunkAndWaitForAck(
        engine,
        engine.protocol.buildDataTransferPacket(area, slot, 2, offset),
        bytes,
        offset,
        `Area ${area} chunk for slot ${slot} at ${offset}`
      );
      if (typeof onChunkProgress === 'function') {
        onChunkProgress(Math.min(offset + chunkSize, paddedLength), paddedLength);
      }
    }
  }

  function resolveEsp32AudioOffload(engine, soundDescriptors, soundLength, options = {}) {
    if (options && options.audioOffload === false) return null;
    if (engine && engine.audioOffloadEnabled === false) return null;
    if (!soundLength || !Array.isArray(soundDescriptors) || soundDescriptors.length === 0) return null;
    const client = engine && engine.device ? engine.device._esp32Client : null;
    if (!client || typeof client.stageAudioOffload !== 'function') return null;
    const formatter = client.constructor && typeof client.constructor.formatAudioOffloadSpec === 'function'
      ? client.constructor.formatAudioOffloadSpec
      : null;
    if (!formatter) return null;
    const spec = formatter(soundDescriptors);
    if (!spec) return null;
    return { client, spec };
  }

  async function uploadCompiledProgram(engine, slot, {
    controlProgram,
    controlProgramLength,
    imageArea = new Uint8Array(),
    imageLength = 0,
    soundArea,
    soundLength,
    soundChecksum,
    soundDescriptors = null,
    soundSampleRate = 8000,
    programName,
    onProgress = null
  }, options = {}) {
    if (!engine.isConnected || !engine.device) {
      throw new Error('Controller is not connected.');
    }
    const slotValue = Number(slot);
    if (!Number.isInteger(slotValue) || slotValue < 0 || slotValue > 9) {
      throw new RangeError('Program slot must be between 0 and 9.');
    }

    const progressCb = typeof onProgress === 'function'
      ? onProgress
      : (options && typeof options.onProgress === 'function' ? options.onProgress : null);
    const emitProgress = (percent, phase) => {
      if (progressCb) {
        try {
          progressCb(Math.max(0, Math.min(100, Math.round(percent))), phase);
        } catch (_) {}
      }
    };

    const cp = fixedArea(controlProgram, 32768, 'Control program', controlProgramLength);
    const image = fixedArea(imageArea, 32768, 'Image area', imageLength);
    const sound = fixedArea(soundArea, 131072, 'Sound area', soundLength);
    if (cp.usableLength === 0) {
      throw new RangeError('A compiled control-program area is required.');
    }

    const offloadInfo = resolveEsp32AudioOffload(engine, soundDescriptors, sound.usableLength, options);
    const cpPadded = Math.ceil(cp.usableLength / 256) * 256;
    const imagePadded = Math.ceil(image.usableLength / 256) * 256;
    const soundPadded = offloadInfo ? 256 : Math.ceil(sound.usableLength / 256) * 256;
    const totalPaddedBytes = Math.max(1, cpPadded + imagePadded + soundPadded);
    let completedBytes = 0;
    let finalSoundLength = sound.usableLength;

    const checksums = {
      controlProgram: computeChecksum24(engine, cp.bytes),
      image: computeChecksum24(engine, image.bytes),
      sound: soundChecksum === undefined ? computeChecksum24(engine, sound.bytes) : soundChecksum
    };
    if (!Number.isInteger(checksums.sound) || checksums.sound < 0 || checksums.sound > 0xFFFFFF) {
      throw new RangeError('Sound checksum must be a 24-bit unsigned integer.');
    }
    engine.unverifiedProgramSlots.add(slotValue);
    let result;
    try {
      emitProgress(2, 'preflight');
      await engine.device.sendReport(0x00, engine.protocol.buildTelemetryStreamPacket(false));
      if (engine.device && engine.device._bridge) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await engine.sendCommandAndWaitForAck(
        engine.protocol.buildDownloadPreflightPacket(slotValue),
        `Program download preflight for slot ${slotValue}`
      );
      emitProgress(5, 'program');

      if (cp.usableLength > 0) {
        await transferProgramArea(engine, 0, slotValue, cp.bytes, cp.usableLength, (doneBytes) => {
          emitProgress(5 + ((completedBytes + doneBytes) / totalPaddedBytes) * 90, 'program');
        });
        completedBytes += cpPadded;
      }
      if (image.usableLength > 0) {
        await transferProgramArea(engine, 1, slotValue, image.bytes, image.usableLength, (doneBytes) => {
          emitProgress(5 + ((completedBytes + doneBytes) / totalPaddedBytes) * 90, 'image');
        });
        completedBytes += imagePadded;
      }
      if (sound.usableLength > 0) {
        if (offloadInfo) {
          emitProgress(5 + (completedBytes / totalPaddedBytes) * 90, 'sound');
          const offloaded = await offloadInfo.client.stageAudioOffload(slotValue, soundDescriptors, {
            sampleRate: soundSampleRate || 8000
          });
          checksums.sound = offloaded.soundChecksum;
          finalSoundLength = offloaded.soundLength;
          completedBytes += soundPadded;
          emitProgress(5 + (completedBytes / totalPaddedBytes) * 90, 'sound');
          engine.log(
            `Offloaded sound synthesis & ISD2130 encoding to ESP32-S3 for slot ${slotValue} (${finalSoundLength} bytes).`,
            'info'
          );
        } else {
          await transferProgramArea(engine, 2, slotValue, sound.bytes, sound.usableLength, (doneBytes) => {
            emitProgress(5 + ((completedBytes + doneBytes) / totalPaddedBytes) * 90, 'sound');
          });
          completedBytes += soundPadded;
        }
      }

      emitProgress(96, 'finalize');
      await engine.sendCommandAndWaitForAck(
        engine.protocol.buildDownloadFinalizePacket(
          slotValue,
          checksums.controlProgram,
          checksums.image,
          checksums.sound,
          finalSoundLength
        ),
        `Program download finalize for slot ${slotValue}`
      );
      if (engine.device && engine.device._bridge) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      const slotMetadata = await engine.sendCommandAndWaitForAck(
        engine.protocol.buildSlotMetadataQueryPacket(slotValue),
        `Program slot ${slotValue} verification`
      );
      if (slotMetadata.length < 3) {
        throw new Error(`Controller returned incomplete metadata for slot ${slotValue} after upload.`);
      }
      if (slotMetadata[2] === 0) {
        throw new Error(`Controller did not report a program stored in slot ${slotValue} after upload.`);
      }
      let nameLength = 0;
      let availableNameLength = 0;
      let storedName = '';
      if (slotMetadata.length >= 10) {
        nameLength = slotMetadata[9];
        availableNameLength = Math.min(nameLength, Math.floor((slotMetadata.length - 10) / 2));
        for (let index = 0; index < availableNameLength; index += 1) {
          storedName += String.fromCharCode((slotMetadata[10 + index * 2] << 8) | slotMetadata[11 + index * 2]);
        }
      }
      if (typeof programName === 'string' && programName.length > 0
        && storedName.length > 0
        && (!programName.startsWith(storedName)
          || (availableNameLength === nameLength && storedName !== programName))) {
        throw new Error(
          `Controller reports "${storedName}" in slot ${slotValue}, not the uploaded program "${programName}".`
        );
      }
      const resolvedName = storedName || (typeof programName === 'string' ? programName : '');
      engine.log(`Uploaded compiled program and assets to slot ${slotValue}.`, 'success');
      emitProgress(100, 'complete');
      result = {
        slot: slotValue,
        name: resolvedName,
        nameVerified: storedName.length > 0 && availableNameLength === nameLength && storedName === programName,
        ...checksums,
        soundLength: finalSoundLength,
        audioOffloaded: Boolean(offloadInfo && sound.usableLength > 0)
      };
    } finally {
      await engine.device.sendReport(0x00, engine.protocol.buildTelemetryStreamPacket(true));
    }
    engine.unverifiedProgramSlots.delete(slotValue);
    return result;
  }

  async function stageDevelopmentProgram(engine, {
    controlProgram,
    controlProgramLength,
    imageArea = new Uint8Array(),
    imageLength = 0,
    soundArea,
    soundLength,
    soundChecksum,
    soundDescriptors = null,
    soundSampleRate = 8000,
    audioOffload,
    programName,
    forceSoundReload = false,
    onProgress = null
  }) {
    if (!engine.isConnected || !engine.device) {
      throw new Error('Controller is not connected.');
    }
    if (engine.interpreter.state !== 0
      || !Number.isFinite(engine.interpreter.stateReceivedAt)
      || Date.now() - engine.interpreter.stateReceivedAt > 5000) {
      throw new Error('A fresh controller status must confirm the interpreter is stopped before staging a development program.');
    }

    const developmentSlot = 0xFF;
    const cp = fixedArea(controlProgram, 32768, 'Control program', controlProgramLength);
    const image = fixedArea(imageArea, 32768, 'Image area', imageLength);
    const sound = fixedArea(soundArea, 131072, 'Sound area', soundLength);
    if (cp.usableLength === 0) {
      throw new RangeError('A compiled control-program area is required.');
    }
    const checksums = {
      controlProgram: computeChecksum24(engine, cp.bytes),
      image: computeChecksum24(engine, image.bytes),
      sound: soundChecksum === undefined ? computeChecksum24(engine, sound.bytes) : soundChecksum
    };
    if (!Number.isInteger(checksums.sound) || checksums.sound < 0 || checksums.sound > 0xFFFFFF) {
      throw new RangeError('Sound checksum must be a 24-bit unsigned integer.');
    }
    const startProfile = await resolveStartProfile(engine, {
      programName: programName,
      controlProgram: cp.bytes,
      controlProgramLength: cp.usableLength,
      imageLength: image.usableLength,
      soundLength: sound.usableLength
    });

    const offloadInfo = resolveEsp32AudioOffload(engine, soundDescriptors, sound.usableLength, { audioOffload });
    const canSkipSound = sound.usableLength > 0
      && !forceSoundReload
      && (
        (engine.stagedSoundChecksum === checksums.sound && engine.stagedSoundLength === sound.usableLength)
        || (offloadInfo
          && engine.stagedOffloadKey === offloadInfo.spec
          && Number.isInteger(engine.stagedSoundChecksum)
          && Number.isInteger(engine.stagedSoundLength))
      );
    const paddedSoundBytes = (sound.usableLength > 0 && !canSkipSound)
      ? (offloadInfo ? 256 : Math.ceil(sound.usableLength / 256) * 256)
      : 0;
    let effectiveSoundLength = sound.usableLength;
    let audioOffloaded = false;
    const totalTransferBytes = Math.max(
      1,
      cp.usableLength + image.usableLength + paddedSoundBytes
    );
    let transferredBytes = 0;
    const emitProgress = (percent, phase) => {
      if (typeof onProgress === 'function') {
        try {
          onProgress(Math.max(0, Math.min(100, Math.round(percent))), phase);
        } catch (_) {}
      }
    };

    engine.unverifiedProgramSlots.add(developmentSlot);
    engine.stagedDevelopmentProgram = null;
    let soundSkipped = false;
    let result;
    try {
      emitProgress(2, 'preflight');
      await engine.device.sendReport(0x00, engine.protocol.buildTelemetryStreamPacket(false));
      await engine.sendCommandAndWaitForAck(
        engine.protocol.buildDownloadPreflightPacket(developmentSlot),
        'Development-program download preflight'
      );
      await transferProgramArea(engine, 0, developmentSlot, cp.bytes, cp.usableLength, (chunkBytes) => {
        transferredBytes += chunkBytes;
        emitProgress(5 + (transferredBytes / totalTransferBytes) * 88, 'program');
      });
      if (image.usableLength > 0) {
        await transferProgramArea(engine, 1, developmentSlot, image.bytes, image.usableLength, (chunkBytes) => {
          transferredBytes += chunkBytes;
          emitProgress(5 + (transferredBytes / totalTransferBytes) * 88, 'image');
        });
      }

      if (sound.usableLength > 0) {
        if (canSkipSound) {
          soundSkipped = true;
          if (offloadInfo && engine.stagedOffloadKey === offloadInfo.spec) {
            checksums.sound = engine.stagedSoundChecksum;
            effectiveSoundLength = engine.stagedSoundLength;
          }
          engine.log(
            `Skipped redundant sound transfer for Slot 255 (cached ${effectiveSoundLength} bytes, checksum 0x${checksums.sound.toString(16)}).`,
            'info'
          );
        } else if (offloadInfo) {
          engine.stagedSoundChecksum = null;
          engine.stagedSoundLength = null;
          engine.stagedOffloadKey = null;
          emitProgress(5 + (transferredBytes / totalTransferBytes) * 88, 'sound');
          const offloaded = await offloadInfo.client.stageAudioOffload(developmentSlot, soundDescriptors, {
            sampleRate: soundSampleRate || 8000
          });
          checksums.sound = offloaded.soundChecksum;
          effectiveSoundLength = offloaded.soundLength;
          audioOffloaded = true;
          transferredBytes += 256;
          emitProgress(5 + (transferredBytes / totalTransferBytes) * 88, 'sound');
          engine.stagedSoundChecksum = offloaded.soundChecksum;
          engine.stagedSoundLength = offloaded.soundLength;
          engine.stagedOffloadKey = offloadInfo.spec;
          engine.log(
            `Offloaded melody synthesis & ISD2130 encoding to ESP32-S3 (${effectiveSoundLength} bytes).`,
            'info'
          );
        } else {
          engine.stagedSoundChecksum = null;
          engine.stagedSoundLength = null;
          engine.stagedOffloadKey = null;
          const paddedLength = Math.ceil(sound.usableLength / 256) * 256;
          if (paddedLength > sound.bytes.length) {
            throw new RangeError('Development sound area does not contain final 256-byte transfer padding.');
          }
          let soundByteSum = 0;
          for (let index = 0; index < sound.usableLength; index += 1) {
            soundByteSum = (soundByteSum + sound.bytes[index]) >>> 0;
          }

          await engine.sendCommandAndWaitForAck(
            engine.protocol.buildDevelopmentSoundStartPacket(),
            'Development sound upload setup'
          );
          for (let offset = 0; offset < paddedLength; offset += 256) {
            await sendChunkAndWaitForAck(
              engine,
              engine.protocol.buildDevelopmentSoundChunkPacket(offset),
              sound.bytes,
              offset,
              `Development sound data at ${offset}`
            );
            transferredBytes += 256;
            emitProgress(5 + (transferredBytes / totalTransferBytes) * 88, 'sound');
          }
          await engine.sendCommandAndWaitForAck(
            engine.protocol.buildDevelopmentSoundFinalizePacket(sound.usableLength, soundByteSum),
            'Development sound upload finalize'
          );
          engine.stagedSoundChecksum = checksums.sound;
          engine.stagedSoundLength = sound.usableLength;
        }
      }

      emitProgress(96, 'finalize');
      await engine.sendCommandAndWaitForAck(
        engine.protocol.buildDownloadFinalizePacket(
          developmentSlot,
          checksums.controlProgram,
          checksums.image,
          checksums.sound,
          effectiveSoundLength
        ),
        'Development-program download finalize'
      );
      result = {
        slot: developmentSlot,
        developmentProgram: true,
        staged: true,
        soundSkipped: soundSkipped,
        audioOffloaded: audioOffloaded,
        name: typeof programName === 'string' ? programName : '',
        startProfile: startProfile,
        ...checksums,
        soundLength: effectiveSoundLength
      };
    } catch (error) {
      engine.stagedSoundChecksum = null;
      engine.stagedSoundLength = null;
      engine.stagedOffloadKey = null;
      throw error;
    } finally {
      await engine.device.sendReport(0x00, engine.protocol.buildTelemetryStreamPacket(true));
    }
    engine.unverifiedProgramSlots.delete(developmentSlot);
    engine.stagedDevelopmentProgram = {
      name: result.name,
      startProfile: result.startProfile,
      stagedAt: Date.now()
    };
    emitProgress(100, 'complete');
    engine.log(
      `Staged ${result.name || 'compiled program'} in the development-program area; it was not started or read back.`,
      'success'
    );
    return result;
  }

  async function runDevelopmentProgram(engine, compiledProgram, { singleStep = false, forceSoundReload = false, onProgress = null } = {}) {
    if (!engine.isConnected || !engine.device) {
      throw new Error('Controller is not connected.');
    }
    const progressCallback = typeof onProgress === 'function'
      ? onProgress
      : (compiledProgram && typeof compiledProgram.onProgress === 'function' ? compiledProgram.onProgress : null);
    const staged = typeof engine.stageDevelopmentProgram === 'function'
      ? await engine.stageDevelopmentProgram({ ...compiledProgram, forceSoundReload: forceSoundReload, onProgress: progressCallback })
      : await stageDevelopmentProgram(engine, { ...compiledProgram, forceSoundReload: forceSoundReload, onProgress: progressCallback });
    await engine.startControlProgram({ force: true, singleStep: singleStep });
    engine.log(`Started ${staged.name || 'development program'} on Control Box via Slot 255.`, 'success');
    return { ...staged, started: true };
  }

  async function startStagedDevelopmentProgramOnce(engine) {
    if (!engine.isConnected || !engine.device) {
      throw new Error('Controller is not connected.');
    }
    if (!engine.stagedDevelopmentProgram) {
      throw new Error('No development program was staged successfully during this connection.');
    }
    const stagedProgram = engine.stagedDevelopmentProgram;
    const timeoutMs = Number.isFinite(engine.preflightTimeoutMs) ? engine.preflightTimeoutMs : 1000;
    const pollMs = Number.isFinite(engine.preflightPollMs) ? engine.preflightPollMs : 50;
    const preflightDeadline = Date.now() + timeoutMs;
    while (true) {
      if (engine.interpreter.state !== 0) {
        const error = new Error('The interpreter is not stopped; no start command was sent.');
        error.startRequestSent = false;
        throw error;
      }

      const stateIsFresh = Number.isFinite(engine.interpreter.stateReceivedAt)
        && Date.now() - engine.interpreter.stateReceivedAt <= 5000;
      const motorPortsAreFresh = Number.isFinite(engine.motorPortsReceivedAt)
        && Date.now() - engine.motorPortsReceivedAt <= 5000;
      if (stateIsFresh && (stagedProgram.startProfile !== 'ab-fixture-diagnostic' || motorPortsAreFresh)) {
        break;
      }
      if (Date.now() >= preflightDeadline) {
        const error = new Error('Fresh stopped controller and motor telemetry is unavailable; no start command was sent.');
        error.startRequestSent = false;
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, pollMs));
    }

    if (stagedProgram.startProfile === 'ab-fixture-diagnostic') {
      if (!engine.motors[0].present
        || !engine.motors[1].present
        || engine.motors[2].present
        || engine.motors[3].present) {
        const error = new Error('Fresh motor telemetry does not show motors on A and B only; no start command was sent.');
        error.startRequestSent = false;
        throw error;
      }
      if (engine.motors[0].speed !== 0 || engine.motors[1].speed !== 0) {
        const error = new Error('Fresh motor telemetry does not report A and B stopped; no start command was sent.');
        error.startRequestSent = false;
        throw error;
      }
    }

    engine.stagedDevelopmentProgram = null;
    await engine.sendCommandAndWaitForAck(
      engine.protocol.buildControlProgramStartPacket(false),
      'One-time staged development-program start'
    );
    engine.log(
      `Controller acknowledged one start request for ${stagedProgram.name || 'the staged development program'}; execution was not independently verified.`,
      'warning'
    );
    return {
      started: true,
      name: stagedProgram.name,
      startProfile: stagedProgram.startProfile,
      acknowledged: true
    };
  }

  async function uploadSoundProgram(engine, slot, compiledProgram) {
    if (!compiledProgram || !compiledProgram.controlProgram || !compiledProgram.soundArea) {
      throw new TypeError('A complete compiler-generated control program and sound area are required.');
    }
    const result = typeof engine.uploadCompiledProgram === 'function'
      ? await engine.uploadCompiledProgram(slot, compiledProgram)
      : await uploadCompiledProgram(engine, slot, compiledProgram);
    engine.log(`Uploaded compiled sound program to slot ${result.slot}; it was not started.`, 'success');
    return result;
  }

  return {
    fixedArea: fixedArea,
    transferProgramArea: transferProgramArea,
    uploadCompiledProgram: uploadCompiledProgram,
    stageDevelopmentProgram: stageDevelopmentProgram,
    runDevelopmentProgram: runDevelopmentProgram,
    startStagedDevelopmentProgramOnce: startStagedDevelopmentProgramOnce,
    uploadSoundProgram: uploadSoundProgram
  };
});
