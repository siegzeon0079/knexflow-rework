(function (root) {
  'use strict';

  const STORAGE_KEY = 'knexflow.savedPrograms.v1';

  function getStorage(customStorage) {
    if (customStorage) return customStorage;
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage;
    return null;
  }

  function readSavedPrograms(storage) {
    const store = getStorage(storage);
    if (!store) return [];
    const stored = store.getItem(STORAGE_KEY);
    if (!stored) return [];
    let programs;
    try {
      programs = JSON.parse(stored);
    } catch (_) {
      throw new Error('Saved program data is invalid. Export anything important before clearing browser storage.');
    }
    if (!Array.isArray(programs) || programs.some(program => {
      if (!program || typeof program.name !== 'string' ||
          typeof program.updatedAt !== 'string' ||
          (program.sourceText !== undefined && typeof program.sourceText !== 'string') ||
          (program.editorMode !== undefined && !['blocks', 'text'].includes(program.editorMode))) {
        return true;
      }
      const textDraft = program.editorMode === 'text' && typeof program.sourceText === 'string';
      return typeof program.xml !== 'string' && !textDraft;
    })) {
      throw new Error('Saved program data is invalid. Export anything important before clearing browser storage.');
    }
    return programs;
  }

  function saveProgram(name, xml, overwrite = false, source = null, storage) {
    const store = getStorage(storage);
    if (!store) throw new Error('Local storage is not available.');
    const programs = readSavedPrograms(store);
    const existingIndex = programs.findIndex(program => program.name === name);
    if (existingIndex !== -1 && !overwrite) {
      if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
        if (!window.confirm(`Replace saved program "${name}"?`)) {
          return false;
        }
      } else {
        return false;
      }
    }
    const entry = {
      name,
      xml,
      updatedAt: new Date().toISOString(),
      editorMode: source === null ? 'blocks' : 'text',
      ...(source === null ? {} : { sourceText: source })
    };
    if (existingIndex === -1) programs.push(entry);
    else programs[existingIndex] = entry;
    store.setItem(STORAGE_KEY, JSON.stringify(programs));
    return true;
  }

  function deleteProgram(name, storage) {
    const store = getStorage(storage);
    if (!store) throw new Error('Local storage is not available.');
    const programs = readSavedPrograms(store);
    const filtered = programs.filter(program => program.name !== name);
    if (filtered.length === programs.length) return false;
    store.setItem(STORAGE_KEY, JSON.stringify(filtered));
    return true;
  }

  function duplicateProgram(name, storage) {
    const store = getStorage(storage);
    if (!store) throw new Error('Local storage is not available.');
    const programs = readSavedPrograms(store);
    const program = programs.find(item => item.name === name);
    if (!program) throw new Error('The selected saved program was not found.');

    let duplicateName;
    const backupHelper = (typeof KnexProgramLibraryBackup !== 'undefined' && KnexProgramLibraryBackup) ||
                         (typeof require === 'function' ? (() => { try { return require('./program-library-backup.js'); } catch (_) { return null; } })() : null);
    if (backupHelper && typeof backupHelper.createDuplicateName === 'function') {
      duplicateName = backupHelper.createDuplicateName(program.name, programs.map(item => item.name));
    } else {
      const baseName = program.name.trim();
      const existing = new Set(programs.map(item => item.name));
      for (let copyNumber = 1; ; copyNumber++) {
        const suffix = copyNumber === 1 ? ' copy' : ` copy ${copyNumber}`;
        const candidate = `${baseName.slice(0, 60 - suffix.length).trimEnd()}${suffix}`;
        if (!existing.has(candidate)) {
          duplicateName = candidate;
          break;
        }
      }
    }

    const duplicateEntry = { ...program, name: duplicateName, updatedAt: new Date().toISOString() };
    programs.push(duplicateEntry);
    store.setItem(STORAGE_KEY, JSON.stringify(programs));
    return duplicateEntry;
  }

  function restorePrograms(backupPrograms, storage) {
    const store = getStorage(storage);
    if (!store) throw new Error('Local storage is not available.');
    if (!Array.isArray(backupPrograms)) throw new Error('Backup programs must be an array.');
    store.setItem(STORAGE_KEY, JSON.stringify(backupPrograms));
    return true;
  }

  const api = {
    STORAGE_KEY,
    readSavedPrograms,
    saveProgram,
    deleteProgram,
    duplicateProgram,
    restorePrograms
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KnexProgramRepository = api;
})(typeof globalThis === 'undefined' ? window : globalThis);

