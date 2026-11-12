(function (root) {
  const FORMAT = 'knexflow-text-draft';
  const VERSION = 1;

  function createDraft(sourceText, programName = '', updatedAt = new Date().toISOString()) {
    if (typeof sourceText !== 'string' || typeof programName !== 'string' ||
        typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))) {
      throw new Error('Text recovery draft data is invalid.');
    }
    return { format: FORMAT, version: VERSION, sourceText, programName, updatedAt };
  }

  function parseDraft(serialized) {
    let value;
    try {
      value = JSON.parse(serialized);
    } catch (error) {
      throw new Error(`Text recovery draft is not valid JSON: ${error.message}`);
    }
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        value.format !== FORMAT || value.version !== VERSION ||
        typeof value.sourceText !== 'string' ||
        typeof value.programName !== 'string' ||
        typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt))) {
      throw new Error('Text recovery draft has an unsupported format or invalid data.');
    }
    return value;
  }

  const api = { createDraft, parseDraft };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KnexTextDraftRecovery = api;
})(typeof globalThis === 'undefined' ? window : globalThis);
