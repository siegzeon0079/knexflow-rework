'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const TextEditorHelpers = require('../js/text-editor-helpers.js');

test('preserves indentation and adds one level after colon-style block headers', () => {
  const source = 'if speed > 50:\n    repeat 3:';
  assert.equal(TextEditorHelpers.getNewlineIndent(source, source.length), '        ');
  assert.equal(TextEditorHelpers.getNewlineIndent('    motor A forward 20', 22), '    ');
});

test('adds indentation after explicit block headers and branch clauses', () => {
  for (const header of [
    'If speed > 50 Then',
    'ElseIf speed < 10 Then',
    'Else',
    'For index = 1 To 5 Step 2',
    'While count > 0 Max 10',
    'Repeat Until button(1) == 1 Max 20',
    'Switch state',
    'Case 1, 3',
    'Default',
    'Procedure routine'
  ]) {
    assert.equal(TextEditorHelpers.getNewlineIndent(header, header.length), '    ', header);
  }
});

test('matches explicit block headers with their closing terminators', () => {
  const headers = new Map([
    ['If speed > 50 Then', 'EndIf'],
    ['For index = 1 To 5 Step 2', 'EndFor'],
    ['For 3 Times', 'EndFor'],
    ['While count > 0 Max 10', 'EndWhile'],
    ['Repeat Until button(1) == 1 Max 20', 'EndRepeat'],
    ['Switch state', 'EndSwitch'],
    ['Procedure routine', 'EndProcedure'],
    ['Wait Until button(1) == 1 Max 20', 'EndWaitUntil']
  ]);
  for (const [header, terminator] of headers) {
    assert.equal(TextEditorHelpers.getExplicitBlockTerminator(header), terminator);
  }
});

test('does not auto-close colon-style or branch headers', () => {
  for (const header of [
    'if speed > 50:',
    'for 3 times:',
    'while count > 0 max 10:',
    'ElseIf speed < 10 Then',
    'Else',
    'Case 1',
    'Default'
  ]) {
    assert.equal(TextEditorHelpers.getExplicitBlockTerminator(header), null, header);
  }
});

test('does not indent after ordinary commands or blank lines', () => {
  assert.equal(TextEditorHelpers.getNewlineIndent('    wait 1', 10), '    ');
  assert.equal(TextEditorHelpers.getNewlineIndent('  \n  ', 5), '  ');
});

test('dedents after explicit block terminators, including nested blocks', () => {
  for (const terminator of ['EndIf', 'EndFor', 'EndWhile', 'EndRepeat', 'EndSwitch', 'EndProcedure', 'EndWaitUntil']) {
    assert.equal(TextEditorHelpers.getNewlineIndent(`        ${terminator}`, 8 + terminator.length), '    ', terminator);
    assert.equal(TextEditorHelpers.getNewlineIndent(`    ${terminator}`, 4 + terminator.length), '', terminator);
  }
});

test('rejects invalid editor cursor positions', () => {
  assert.throws(() => TextEditorHelpers.getNewlineIndent('wait 1', -1), /invalid/);
  assert.throws(() => TextEditorHelpers.getNewlineIndent('wait 1', 8), /invalid/);
});

test('comments selected lines while preserving indentation and selection', () => {
  const source = 'if ready:\n    motor A forward 20\n    wait 1\n';
  const selectionStart = source.indexOf('motor');
  const selectionEnd = source.indexOf('\n', source.indexOf('wait')) ;
  const result = TextEditorHelpers.toggleLineComments(source, selectionStart, selectionEnd);

  assert.equal(result.text, 'if ready:\n    # motor A forward 20\n    # wait 1\n');
  assert.equal(result.text.slice(result.selectionStart, result.selectionEnd), 'motor A forward 20\n    # wait 1');
});

test('uncomments fully commented selections and handles a single line', () => {
  const source = '    # motor A forward 20\n    # wait 1';
  const result = TextEditorHelpers.toggleLineComments(source, 0, source.length);
  assert.equal(result.text, '    motor A forward 20\n    wait 1');

  const singleLine = TextEditorHelpers.toggleLineComments('wait 1', 2, 2);
  assert.equal(singleLine.text, '# wait 1');
  assert.equal(singleLine.selectionStart, 4);
});

test('comments only uncommented lines in a mixed selection', () => {
  const source = '    # wait 1\n    motor A forward 20';
  const result = TextEditorHelpers.toggleLineComments(source, 0, source.length);
  assert.equal(result.text, '    # wait 1\n    # motor A forward 20');
});

test('does not alter blank lines and rejects invalid comment selections', () => {
  assert.equal(TextEditorHelpers.toggleLineComments('\n  \n', 0, 3).text, '\n  \n');
  assert.throws(() => TextEditorHelpers.toggleLineComments('wait 1', 5, 2), /invalid/);
});

test('indents selected lines while preserving their text selection', () => {
  const source = 'if ready:\n    motor A forward 20\n    wait 1\nstop';
  const start = source.indexOf('motor');
  const end = source.indexOf('\nstop');
  const result = TextEditorHelpers.changeLineIndentation(source, start, end);

  assert.equal(result.text, 'if ready:\n        motor A forward 20\n        wait 1\nstop');
  assert.equal(result.text.slice(result.selectionStart, result.selectionEnd), 'motor A forward 20\n        wait 1');
});

test('outdents selected lines by one indentation level and preserves blank lines', () => {
  const source = '        motor A forward 20\n    \n\twait 1';
  const result = TextEditorHelpers.changeLineIndentation(source, 0, source.length, true);

  assert.equal(result.text, '    motor A forward 20\n\nwait 1');
});

test('outdents the current line when no text is selected and validates inputs', () => {
  const source = '    wait 1';
  const result = TextEditorHelpers.changeLineIndentation(source, 6, 6, true);
  assert.equal(result.text, 'wait 1');
  assert.equal(result.selectionStart, 2);
  assert.throws(() => TextEditorHelpers.changeLineIndentation(source, 0, source.length, 'yes'), /invalid/);
});

test('moves a selected line block up and down while preserving the selection', () => {
  const source = 'first\nsecond\nthird\nfourth';
  const start = source.indexOf('second');
  const end = source.indexOf('fourth') - 1;
  const down = TextEditorHelpers.moveSelectedLines(source, start, end, 1);
  assert.equal(down.text, 'first\nfourth\nsecond\nthird');
  assert.equal(down.text.slice(down.selectionStart, down.selectionEnd), 'second\nthird');

  const up = TextEditorHelpers.moveSelectedLines(down.text, down.selectionStart, down.selectionEnd, -1);
  assert.equal(up.text, source);
  assert.equal(up.text.slice(up.selectionStart, up.selectionEnd), 'second\nthird');
});

test('moves a single cursor line and leaves boundary moves unchanged', () => {
  const source = 'first\nsecond\nthird';
  const cursor = source.indexOf('second') + 3;
  const moved = TextEditorHelpers.moveSelectedLines(source, cursor, cursor, -1);
  assert.equal(moved.text, 'second\nfirst\nthird');
  assert.equal(moved.selectionStart, 3);
  assert.equal(moved.selectionEnd, 3);

  assert.deepEqual(TextEditorHelpers.moveSelectedLines(source, 0, 0, -1), {
    text: source,
    selectionStart: 0,
    selectionEnd: 0
  });
  assert.deepEqual(TextEditorHelpers.moveSelectedLines(source, source.length, source.length, 1), {
    text: source,
    selectionStart: source.length,
    selectionEnd: source.length
  });
});

test('rejects invalid line-move arguments', () => {
  assert.throws(() => TextEditorHelpers.moveSelectedLines('a\nb', 2, 1, 1), /invalid/);
  assert.throws(() => TextEditorHelpers.moveSelectedLines('a\nb', 0, 1, 0), /invalid/);
});
