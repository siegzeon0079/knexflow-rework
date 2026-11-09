'use strict';

const test = require('node:test');
const assert = require('node:assert');
const KnexProjectBundler = require('../js/project-bundler.js');

test('KnexProjectBundler creates valid project bundle with defaults', () => {
  const bundle = KnexProjectBundler.createProjectBundle();
  assert.strictEqual(bundle.format, 'knexflow-project');
  assert.strictEqual(bundle.version, 1);
  assert.strictEqual(bundle.knexflowVersion, '2.0');
  assert.strictEqual(bundle.metadata.name, 'Untitled Project');
  assert.strictEqual(bundle.metadata.targetSlot, 0);
  assert.strictEqual(bundle.program.editorMode, 'text');
  assert.strictEqual(bundle.program.kinexbasic, '');
  assert.strictEqual(typeof bundle.checksum, 'string');
  assert.strictEqual(bundle.checksum.length, 8);
});

test('KnexProjectBundler roundtrip serialization and parsing', () => {
  const original = {
    metadata: {
      name: 'Rover Lab 03',
      author: 'Class Team B',
      description: 'Autonomous obstacle avoidance and radar display',
      targetSlot: 2
    },
    program: {
      editorMode: 'text',
      kinexbasic: 'motor A forward 50\nmotor B forward 50\nwait 2\nstop all',
      blocklyXml: '<xml xmlns="https://developers.google.com/blockly/xml"></xml>'
    },
    assets: {
      lcdFrames: [
        { frame: 0, hex: '00'.repeat(1024) },
        { frame: 1, hex: 'ff'.repeat(1024) }
      ],
      audioTracks: [
        { index: 0, title: 'Victory Jingle', rtttl: 'Victory:d=4,o=5,b=120:c,e,g,c6' }
      ]
    },
    arena: {
      preset: 'slalom',
      drivetrain: { wheelDiameterMm: 54, trackWidthMm: 135, driveMode: 'differential' },
      robotPose: { x: 220, y: 160, heading: 1.57 },
      obstacles: [
        { x: 300, y: 150, width: 30, height: 30, type: 'box' }
      ]
    }
  };

  const serialized = KnexProjectBundler.serializeProjectBundle(original);
  assert.strictEqual(typeof serialized, 'string');

  const parsed = KnexProjectBundler.parseProjectBundle(serialized);
  assert.strictEqual(parsed.metadata.name, 'Rover Lab 03');
  assert.strictEqual(parsed.metadata.author, 'Class Team B');
  assert.strictEqual(parsed.program.editorMode, 'text');
  assert.strictEqual(parsed.program.kinexbasic, original.program.kinexbasic);
  assert.strictEqual(parsed.assets.lcdFrames.length, 2);
  assert.strictEqual(parsed.assets.audioTracks.length, 1);
  assert.strictEqual(parsed.assets.audioTracks[0].title, 'Victory Jingle');
  assert.strictEqual(parsed.arena.drivetrain.trackWidthMm, 135);
  assert.strictEqual(parsed.arena.obstacles.length, 1);
});

test('KnexProjectBundler detects tampered payload via checksum verification', () => {
  const bundle = KnexProjectBundler.createProjectBundle({
    metadata: { name: 'Secure Project' },
    program: { kinexbasic: 'set x = 10' }
  });

  const parsedValid = KnexProjectBundler.parseProjectBundle(bundle);
  assert.strictEqual(parsedValid.metadata.name, 'Secure Project');

  // Tamper with the program code without updating checksum
  const tampered = JSON.parse(JSON.stringify(bundle));
  tampered.program.kinexbasic = 'set x = 999999';

  assert.throws(() => {
    KnexProjectBundler.parseProjectBundle(tampered);
  }, /Checksum mismatch/);

  // If verifyChecksum option is false, it should parse without throwing
  const bypassed = KnexProjectBundler.parseProjectBundle(tampered, { verifyChecksum: false });
  assert.strictEqual(bypassed.program.kinexbasic, 'set x = 999999');
});

test('KnexProjectBundler throws on invalid format or version', () => {
  assert.throws(() => {
    KnexProjectBundler.parseProjectBundle({ format: 'wrong-format', version: 1 });
  }, /Unsupported project format/);

  assert.throws(() => {
    KnexProjectBundler.parseProjectBundle({ format: 'knexflow-project', version: 99 });
  }, /Unsupported bundle version/);

  assert.throws(() => {
    KnexProjectBundler.parseProjectBundle("definitely not json");
  }, /JSON parse failed/);
});

test('KnexProjectBundler CRC32 deterministic hashing', () => {
  const h1 = KnexProjectBundler.crc32("hello world");
  const h2 = KnexProjectBundler.crc32("hello world");
  const h3 = KnexProjectBundler.crc32("hello world!");

  assert.strictEqual(h1, h2);
  assert.notStrictEqual(h1, h3);
  assert.strictEqual(typeof h1, 'string');
  assert.strictEqual(h1.length, 8);
});
