'use strict';

const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const test = require('node:test');
const PackageInspector = require('../js/program-package-inspector.js');

test('summarizes validated package metadata and hashes usable control-program bytes', async () => {
  const controlProgram = Uint8Array.of(1, 2, 3, 0, 0);
  const summary = await PackageInspector.inspectPackage({
    compiler: 'official compiler',
    motorPorts: ['A', 'B']
  }, {
    name: 'Motor pulse',
    soundCount: 0,
    compiledProgram: {
      controlProgram,
      controlProgramLength: 3,
      imageLength: 4,
      soundLength: 5
    }
  }, webcrypto);

  assert.deepEqual(summary, {
    name: 'Motor pulse',
    motorPorts: 'A, B',
    compiler: 'official compiler',
    controlProgramLength: 3,
    controlProgramSha256: '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81',
    imageLength: 4,
    soundLength: 5,
    soundCount: 0
  });
});

test('requires a valid manifest, validated program, and Web Crypto', async () => {
  await assert.rejects(
    PackageInspector.inspectPackage(null, {}, webcrypto),
    /must be a JSON object/
  );
  await assert.rejects(
    PackageInspector.inspectPackage({}, {}, webcrypto),
    /validated compiled program/
  );
  await assert.rejects(
    PackageInspector.inspectPackage({}, {
      compiledProgram: { controlProgram: Uint8Array.of(1), controlProgramLength: 1 }
    }, null),
    /Web Crypto is required/
  );
});
