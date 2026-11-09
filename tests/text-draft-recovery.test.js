'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const TextDraftRecovery = require('../js/text-draft-recovery.js');

test('creates and parses a versioned recovery draft without changing its text', () => {
  const draft = TextDraftRecovery.createDraft(
    'motor A forward 30\nwait 1\nstop',
    'My program',
    '2026-11-02T18:00:00.000Z'
  );

  assert.equal(draft.format, 'knexflow-text-draft');
  assert.equal(draft.version, 1);
  assert.deepEqual(TextDraftRecovery.parseDraft(JSON.stringify(draft)), draft);
});

test('rejects malformed, unsupported, or invalid recovery drafts', () => {
  assert.throws(() => TextDraftRecovery.parseDraft('{'), /not valid JSON/);
  assert.throws(() => TextDraftRecovery.parseDraft(JSON.stringify({
    format: 'knexflow-text-draft',
    version: 2,
    sourceText: '',
    programName: '',
    updatedAt: '2026-11-02T18:00:00.000Z'
  })), /unsupported format/);
  assert.throws(() => TextDraftRecovery.createDraft(42), /data is invalid/);
});
