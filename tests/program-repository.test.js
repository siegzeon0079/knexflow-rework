'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ProgramRepository = require('../js/program-repository.js');

function createMockStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    }
  };
}

test('readSavedPrograms returns empty array when storage is empty', () => {
  const storage = createMockStorage();
  assert.deepEqual(ProgramRepository.readSavedPrograms(storage), []);
});

test('saveProgram saves a new block program and updates storage', () => {
  const storage = createMockStorage();
  const ok = ProgramRepository.saveProgram('Test1', '<xml></xml>', false, null, storage);
  assert.equal(ok, true);

  const programs = ProgramRepository.readSavedPrograms(storage);
  assert.equal(programs.length, 1);
  assert.equal(programs[0].name, 'Test1');
  assert.equal(programs[0].xml, '<xml></xml>');
  assert.equal(programs[0].editorMode, 'blocks');
  assert.ok(programs[0].updatedAt);
});

test('saveProgram saves a text draft program correctly', () => {
  const storage = createMockStorage();
  const ok = ProgramRepository.saveProgram('Draft1', '', false, 'motor A forward', storage);
  assert.equal(ok, true);

  const programs = ProgramRepository.readSavedPrograms(storage);
  assert.equal(programs.length, 1);
  assert.equal(programs[0].name, 'Draft1');
  assert.equal(programs[0].editorMode, 'text');
  assert.equal(programs[0].sourceText, 'motor A forward');
});

test('saveProgram overwrites existing program when overwrite=true', () => {
  const storage = createMockStorage();
  ProgramRepository.saveProgram('P1', '<xml>v1</xml>', false, null, storage);
  ProgramRepository.saveProgram('P1', '<xml>v2</xml>', true, null, storage);

  const programs = ProgramRepository.readSavedPrograms(storage);
  assert.equal(programs.length, 1);
  assert.equal(programs[0].xml, '<xml>v2</xml>');
});

test('deleteProgram deletes existing program by name', () => {
  const storage = createMockStorage();
  ProgramRepository.saveProgram('P1', '<xml></xml>', false, null, storage);
  ProgramRepository.saveProgram('P2', '<xml></xml>', false, null, storage);

  const deleted = ProgramRepository.deleteProgram('P1', storage);
  assert.equal(deleted, true);

  const programs = ProgramRepository.readSavedPrograms(storage);
  assert.equal(programs.length, 1);
  assert.equal(programs[0].name, 'P2');

  const deletedAgain = ProgramRepository.deleteProgram('P1', storage);
  assert.equal(deletedAgain, false);
});

test('duplicateProgram creates a unique duplicate copy', () => {
  const storage = createMockStorage();
  ProgramRepository.saveProgram('Demo', '<xml></xml>', false, null, storage);

  const copy1 = ProgramRepository.duplicateProgram('Demo', storage);
  assert.equal(copy1.name, 'Demo copy');

  const copy2 = ProgramRepository.duplicateProgram('Demo', storage);
  assert.equal(copy2.name, 'Demo copy 2');

  const programs = ProgramRepository.readSavedPrograms(storage);
  assert.equal(programs.length, 3);
});

test('readSavedPrograms throws descriptive error on malformed storage', () => {
  const storage = createMockStorage({
    [ProgramRepository.STORAGE_KEY]: 'not-valid-json'
  });
  assert.throws(() => ProgramRepository.readSavedPrograms(storage), /Saved program data is invalid/);

  const storageInvalidArray = createMockStorage({
    [ProgramRepository.STORAGE_KEY]: JSON.stringify([{ invalid: true }])
  });
  assert.throws(() => ProgramRepository.readSavedPrograms(storageInvalidArray), /Saved program data is invalid/);
});

test('restorePrograms replaces stored programs array', () => {
  const storage = createMockStorage();
  ProgramRepository.saveProgram('Old', '<xml></xml>', false, null, storage);

  const newBackup = [
    { name: 'Restored1', xml: '<xml></xml>', updatedAt: new Date().toISOString() }
  ];
  ProgramRepository.restorePrograms(newBackup, storage);

  const programs = ProgramRepository.readSavedPrograms(storage);
  assert.equal(programs.length, 1);
  assert.equal(programs[0].name, 'Restored1');
});

