'use strict';

/**
 * K'NEX Flow Studio — Portable Project Bundler (.knexproj)
 *
 * Provides single-file archive serialization, schema validation, checksum integrity,
 * and workspace state restoration for classroom computer lab transfers and student project sharing.
 *
 * Bundles:
 * - Program Source: KinexBasic (.kbas) source text & Blockly XML workspace DOM
 * - Active Editor Mode: 'text' or 'blocks'
 * - Hardware Media: 128x64 Graphic LCD frames (0..31) and RTTTL musical audio tracks
 * - Digital Twin Environment: Arena map preset, robot pose, drivetrain geometry, obstacle layouts
 * - Metadata & Integrity: Author, timestamp, knexflow version, and CRC32 payload checksum
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexProjectBundler = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  const BUNDLE_FORMAT = 'knexflow-project';
  const BUNDLE_VERSION = 1;
  const KNEXFLOW_VERSION = '2.0';

  /**
   * Fast standard CRC32 calculation table for payload integrity verification.
   */
  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(str) {
    let crc = 0xFFFFFFFF;
    const bytes = new TextEncoder().encode(String(str));
    for (let i = 0; i < bytes.length; i++) {
      crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xFF];
    }
    return ((crc ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0');
  }

  /**
   * Validates and sanitizes project metadata.
   */
  function sanitizeMetadata(meta = {}) {
    const name = typeof meta.name === 'string' && meta.name.trim()
      ? meta.name.trim().slice(0, 80)
      : 'Untitled Project';
    const author = typeof meta.author === 'string'
      ? meta.author.trim().slice(0, 80)
      : '';
    const description = typeof meta.description === 'string'
      ? meta.description.trim().slice(0, 500)
      : '';
    const targetSlot = Number.isInteger(meta.targetSlot) && meta.targetSlot >= 0 && meta.targetSlot <= 255
      ? meta.targetSlot
      : 0;
    const targetDevice = typeof meta.targetDevice === 'string' && meta.targetDevice.trim()
      ? meta.targetDevice.trim()
      : 'KNEX-ControlBox-PIC16F1527';

    return { name, author, description, targetSlot, targetDevice };
  }

  /**
   * Validates program representation.
   */
  function sanitizeProgram(program = {}) {
    const editorMode = ['text', 'blocks'].includes(program.editorMode)
      ? program.editorMode
      : 'text';
    const kinexbasic = typeof program.kinexbasic === 'string'
      ? program.kinexbasic
      : '';
    const blocklyXml = typeof program.blocklyXml === 'string'
      ? program.blocklyXml
      : '';

    return { editorMode, kinexbasic, blocklyXml };
  }

  /**
   * Validates media assets (LCD frames & audio tracks).
   */
  function sanitizeAssets(assets = {}) {
    const lcdFrames = [];
    if (Array.isArray(assets.lcdFrames)) {
      for (const item of assets.lcdFrames) {
        if (item && typeof item === 'object') {
          const frame = Number.isInteger(item.frame) && item.frame >= 0 && item.frame < 32 ? item.frame : 0;
          const hex = typeof item.hex === 'string' ? item.hex.trim().toLowerCase() : '';
          if (hex.length > 0) {
            lcdFrames.push({ frame, hex });
          }
        }
      }
    }

    const audioTracks = [];
    if (Array.isArray(assets.audioTracks)) {
      for (const item of assets.audioTracks) {
        if (item && typeof item === 'object') {
          const index = Number.isInteger(item.index) ? item.index : audioTracks.length;
          const title = typeof item.title === 'string' ? item.title.trim().slice(0, 40) : `Track ${index}`;
          const rtttl = typeof item.rtttl === 'string' ? item.rtttl.trim() : '';
          if (rtttl.length > 0) {
            audioTracks.push({ index, title, rtttl });
          }
        }
      }
    }

    return { lcdFrames, audioTracks };
  }

  /**
   * Validates arena physics digital twin configuration.
   */
  function sanitizeArena(arena = {}) {
    const preset = typeof arena.preset === 'string' && arena.preset.trim()
      ? arena.preset.trim()
      : 'slalom';

    const drivetrain = {
      wheelDiameterMm: (arena.drivetrain && typeof arena.drivetrain.wheelDiameterMm === 'number')
        ? Math.max(10, Math.min(200, arena.drivetrain.wheelDiameterMm))
        : 54,
      trackWidthMm: (arena.drivetrain && typeof arena.drivetrain.trackWidthMm === 'number')
        ? Math.max(20, Math.min(400, arena.drivetrain.trackWidthMm))
        : 135,
      driveMode: (arena.drivetrain && ['differential', 'quad'].includes(arena.drivetrain.driveMode))
        ? arena.drivetrain.driveMode
        : 'differential'
    };

    const robotPose = {
      x: (arena.robotPose && typeof arena.robotPose.x === 'number') ? arena.robotPose.x : 200,
      y: (arena.robotPose && typeof arena.robotPose.y === 'number') ? arena.robotPose.y : 150,
      heading: (arena.robotPose && typeof arena.robotPose.heading === 'number') ? arena.robotPose.heading : 0
    };

    const obstacles = Array.isArray(arena.obstacles)
      ? arena.obstacles.map(o => ({
          x: typeof o.x === 'number' ? o.x : 0,
          y: typeof o.y === 'number' ? o.y : 0,
          width: typeof o.width === 'number' ? o.width : 20,
          height: typeof o.height === 'number' ? o.height : 20,
          type: typeof o.type === 'string' ? o.type : 'box'
        }))
      : [];

    return { preset, drivetrain, robotPose, obstacles };
  }

  /**
   * Builds a canonical JSON string of payload content for deterministic checksum hashing.
   */
  function computePayloadString(meta, program, assets, arena) {
    return JSON.stringify({
      metadata: meta,
      program: program,
      assets: assets,
      arena: arena
    });
  }

  /**
   * Constructs a fully qualified .knexproj bundle object.
   */
  function createProjectBundle(options = {}) {
    const metadata = sanitizeMetadata(options.metadata || options);
    const program = sanitizeProgram(options.program || options);
    const assets = sanitizeAssets(options.assets || options);
    const arena = sanitizeArena(options.arena || options);

    const exportedAt = typeof options.exportedAt === 'string'
      ? options.exportedAt
      : new Date().toISOString();

    const payloadStr = computePayloadString(metadata, program, assets, arena);
    const checksum = crc32(payloadStr);

    return {
      format: BUNDLE_FORMAT,
      version: BUNDLE_VERSION,
      knexflowVersion: KNEXFLOW_VERSION,
      exportedAt,
      metadata,
      program,
      assets,
      arena,
      checksum
    };
  }

  /**
   * Serializes a project bundle into a JSON string formatted for disk or download.
   */
  function serializeProjectBundle(bundle, pretty = true) {
    const normalized = createProjectBundle(bundle);
    return JSON.stringify(normalized, null, pretty ? 2 : 0);
  }

  /**
   * Parses and validates a .knexproj bundle string or object.
   * Throws an Error with descriptive diagnostic text if validation fails.
   */
  function parseProjectBundle(rawInput, options = {}) {
    const verifyChecksum = options.verifyChecksum !== false;

    let obj = rawInput;
    if (typeof rawInput === 'string') {
      try {
        obj = JSON.parse(rawInput);
      } catch (err) {
        throw new Error(`Invalid .knexproj file: JSON parse failed (${err.message})`);
      }
    }

    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      throw new Error('Invalid .knexproj bundle: Root must be a JSON object.');
    }

    if (obj.format !== BUNDLE_FORMAT) {
      throw new Error(`Unsupported project format: expected "${BUNDLE_FORMAT}", got "${obj.format}".`);
    }

    if (obj.version !== BUNDLE_VERSION) {
      throw new Error(`Unsupported bundle version: expected ${BUNDLE_VERSION}, got ${obj.version}.`);
    }

    const metadata = sanitizeMetadata(obj.metadata);
    const program = sanitizeProgram(obj.program);
    const assets = sanitizeAssets(obj.assets);
    const arena = sanitizeArena(obj.arena);

    if (verifyChecksum && typeof obj.checksum === 'string') {
      const payloadStr = computePayloadString(metadata, program, assets, arena);
      const expectedChecksum = crc32(payloadStr);
      if (obj.checksum !== expectedChecksum) {
        throw new Error(`Project bundle integrity error: Checksum mismatch (expected ${expectedChecksum}, got ${obj.checksum}). The file may be truncated or corrupted.`);
      }
    }

    return {
      format: BUNDLE_FORMAT,
      version: BUNDLE_VERSION,
      knexflowVersion: obj.knexflowVersion || KNEXFLOW_VERSION,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      metadata,
      program,
      assets,
      arena,
      checksum: obj.checksum || crc32(computePayloadString(metadata, program, assets, arena))
    };
  }

  return {
    BUNDLE_FORMAT,
    BUNDLE_VERSION,
    KNEXFLOW_VERSION,
    crc32,
    createProjectBundle,
    serializeProjectBundle,
    parseProjectBundle
  };
});
