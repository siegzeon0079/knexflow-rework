'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ProgramLibraryBackup = require('../js/program-library-backup.js');

test('creates and parses a versioned backup without changing saved program data', () => {
  const programs = [
    { name: 'Blocks', xml: '<xml><block type="knex_start"></block></xml>', updatedAt: '2026-11-02T00:00:00.000Z' },
    { name: 'Text draft', xml: '', sourceText: 'motor A forward', editorMode: 'text', updatedAt: '2026-11-02T00:00:00.000Z' }
  ];
  const backup = ProgramLibraryBackup.createBackup(programs, '2026-11-02T01:00:00.000Z');

  assert.equal(backup.format, 'knexflow-program-library');
  assert.equal(backup.version, 1);
  assert.equal(backup.exportedAt, '2026-11-02T01:00:00.000Z');
  assert.deepEqual(ProgramLibraryBackup.parseBackup(backup), programs);
});

test('rejects unsupported backup versions and malformed program records', () => {
  assert.throws(
    () => ProgramLibraryBackup.parseBackup({ format: 'knexflow-program-library', version: 2, exportedAt: '', programs: [] }),
    /not a supported/
  );
  assert.throws(
    () => ProgramLibraryBackup.parseBackup({
      format: 'knexflow-program-library',
      version: 1,
      exportedAt: '',
      programs: [{ name: 'Broken', xml: '', updatedAt: 'now' }]
    }),
    /no restorable/
  );
});

test('rejects duplicate names while allowing invalid text drafts to be preserved', () => {
  const draft = { name: 'Draft', xml: '', sourceText: 'invalid syntax', editorMode: 'text', updatedAt: 'now' };
  assert.deepEqual(ProgramLibraryBackup.parseBackup(ProgramLibraryBackup.createBackup([draft])), [draft]);
  assert.throws(
    () => ProgramLibraryBackup.createBackup([draft, { ...draft }]),
    /more than one program named/
  );
});

test('creates a unique duplicate name within the saved-program name limit', () => {
  assert.equal(ProgramLibraryBackup.createDuplicateName('Drive', ['Drive']), 'Drive copy');
  assert.equal(
    ProgramLibraryBackup.createDuplicateName('Drive', ['Drive copy', 'Drive copy 2']),
    'Drive copy 3'
  );
  assert.equal(ProgramLibraryBackup.createDuplicateName('A'.repeat(70), []), `${'A'.repeat(55)} copy`);
  assert.throws(() => ProgramLibraryBackup.createDuplicateName('', []), /name and list/);
});
