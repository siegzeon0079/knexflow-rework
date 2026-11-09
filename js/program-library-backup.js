(function (root) {
  const FORMAT = 'knexflow-program-library';
  const VERSION = 1;

  function validatePrograms(programs) {
    if (!Array.isArray(programs)) {
      throw new Error('Backup programs must be an array.');
    }

    const names = new Set();
    for (const program of programs) {
      if (!program || typeof program !== 'object' || Array.isArray(program) ||
          typeof program.name !== 'string' || !program.name.trim() ||
          typeof program.updatedAt !== 'string' ||
          (program.sourceText !== undefined && typeof program.sourceText !== 'string') ||
          (program.editorMode !== undefined && !['blocks', 'text'].includes(program.editorMode))) {
        throw new Error('Backup contains an invalid saved program.');
      }

      const textDraft = program.editorMode === 'text' && typeof program.sourceText === 'string';
      if (typeof program.xml !== 'string' || (program.xml.length === 0 && !textDraft)) {
        throw new Error(`Saved program "${program.name}" has no restorable Blockly XML or text draft.`);
      }
      if (names.has(program.name)) {
        throw new Error(`Backup contains more than one program named "${program.name}".`);
      }
      names.add(program.name);
    }
    return programs;
  }

  function createBackup(programs, exportedAt = new Date().toISOString()) {
    return {
      format: FORMAT,
      version: VERSION,
      exportedAt,
      programs: validatePrograms(programs)
    };
  }

  function parseBackup(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        value.format !== FORMAT || value.version !== VERSION ||
        typeof value.exportedAt !== 'string') {
      throw new Error("This is not a supported K'NEX Flow library backup.");
    }
    return validatePrograms(value.programs);
  }

  function createDuplicateName(name, existingNames) {
    if (typeof name !== 'string' || !name.trim() ||
        !Array.isArray(existingNames) || existingNames.some(item => typeof item !== 'string')) {
      throw new Error('A program name and list of existing names are required.');
    }

    const baseName = name.trim();
    const existing = new Set(existingNames);
    for (let copyNumber = 1; ; copyNumber++) {
      const suffix = copyNumber === 1 ? ' copy' : ` copy ${copyNumber}`;
      const candidate = `${baseName.slice(0, 60 - suffix.length).trimEnd()}${suffix}`;
      if (!existing.has(candidate)) return candidate;
    }
  }

  const api = { createBackup, parseBackup, createDuplicateName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KnexProgramLibraryBackup = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
