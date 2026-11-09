/**
 * Test suite for KinexBasic Code Auto-Formatter and Semantic Linter.
 */

'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const KnexTextFormatter = require('../js/text-formatter');

describe('KinexBasic Code Auto-Formatter', () => {
  test('formats canonical 4-space indentation in Pythonic block mode', () => {
    const raw = [
      'when started:',
      '  motor A forward 50',
      '  if distance(1) < 150:',
      '    motors A forward 20 and B reverse 20',
      '  else:',
      '    motor A forward 80',
      '  stop all'
    ].join('\n');

    const formatted = KnexTextFormatter.formatKinexBasic(raw);
    const expected = [
      'when started:',
      '    motor A forward 50',
      '    if distance(1) < 150:',
      '        motors A forward 20 and B reverse 20',
      '    else:',
      '        motor A forward 80',
      '    stop all',
      ''
    ].join('\n');

    assert.equal(formatted, expected);
  });

  test('formats BASIC explicit block mode with correct indent and unindent', () => {
    const raw = [
      'if button(1) == 1 then',
      'motor A forward 60',
      'else',
      'stop motor A',
      'endif'
    ].join('\n');

    const formatted = KnexTextFormatter.formatKinexBasic(raw);
    const expected = [
      'if button(1) == 1 then',
      '    motor A forward 60',
      'else',
      '    stop motor A',
      'endif',
      ''
    ].join('\n');

    assert.equal(formatted, expected);
  });

  test('normalizes operator spacing, commas, and collapses multiple spaces', () => {
    const raw = 'set  x=1+2*3 , y=4\nif x==y:\nmotor A forward 50\n';
    const formatted = KnexTextFormatter.formatKinexBasic(raw);
    assert.match(formatted, /set x = 1 \+ 2 \* 3, y = 4/);
    assert.match(formatted, /if x == y:/);
  });

  test('preserves strings and comments intact', () => {
    const raw = 'display line 1 "hello   world == test"  # keep comment\n';
    const formatted = KnexTextFormatter.formatKinexBasic(raw);
    assert.match(formatted, /"hello   world == test"/);
    assert.match(formatted, /# keep comment/);
  });
});

describe('KinexBasic In-Editor Semantic Linter', () => {
  test('warns on motor speed exceeding [-100, 100]', () => {
    const code = 'motor A forward 125\n';
    const diags = KnexTextFormatter.lintKinexBasic(code);
    assert.equal(diags.length, 1);
    assert.equal(diags[0].severity, 'warning');
    assert.match(diags[0].message, /exceeds standard range/);
  });

  test('errors on invalid motor port', () => {
    const code = 'motor E forward 50\n';
    const diags = KnexTextFormatter.lintKinexBasic(code);
    assert.ok(diags.some(d => d.severity === 'error' && d.message.includes("Invalid motor port 'E'")));
  });

  test('errors on invalid sensor port', () => {
    const code = 'if distance(7) < 100:\n    stop all\n';
    const diags = KnexTextFormatter.lintKinexBasic(code);
    assert.ok(diags.some(d => d.severity === 'error' && d.message.includes('uses invalid port 7')));
  });

  test('errors on invalid TriLED output channel', () => {
    const code = 'output 2 green\n';
    const diags = KnexTextFormatter.lintKinexBasic(code);
    assert.ok(diags.some(d => d.severity === 'error' && d.message.includes('Output channel 2 is out of bounds')));
  });

  test('errors on mixed colon and BASIC terminators in same file', () => {
    const code = 'if x == 1:\n    motor A forward 50\nendif\n';
    const diags = KnexTextFormatter.lintKinexBasic(code);
    assert.ok(diags.some(d => d.severity === 'error' && d.message.includes('Do not mix colon-and-indentation blocks')));
  });

  test('errors on undeclared procedure calls and argument count mismatch', () => {
    const code = [
      'def my_proc(a, b):',
      '    motor A forward a',
      '',
      'call unknown_proc(1)',
      'call my_proc(10)'
    ].join('\n');

    const diags = KnexTextFormatter.lintKinexBasic(code);
    assert.ok(diags.some(d => d.severity === 'error' && d.message.includes("Procedure 'unknown_proc' is called but not declared.")));
    assert.ok(diags.some(d => d.severity === 'error' && d.message.includes("Procedure 'my_proc' expects 2 arguments, but got 1.")));
  });

  test('warns on high register pressure (>= 14 registers)', () => {
    const vars = Array.from({ length: 15 }, (_, i) => `set var_${i} = ${i}`).join('\n');
    const diags = KnexTextFormatter.lintKinexBasic(vars);
    assert.ok(diags.some(d => d.severity === 'warning' && d.message.includes('High register allocation pressure')));
  });
});

describe('KinexBasic Syntax Highlighting Overlay', () => {
  test('tags keywords, actuators, sensors, outputs, math, ports, and numbers', () => {
    const code = 'when started:\n    motor A forward 50\n    if distance(1) < 150:\n        output 0 green\n        set x = abs(-5)\n';
    const html = KnexTextFormatter.highlightKinexBasic(code);

    assert.ok(html.includes('<span class="token-keyword">when</span>'));
    assert.ok(html.includes('<span class="token-keyword">started</span>'));
    assert.ok(html.includes('<span class="token-actuator">motor</span>'));
    assert.ok(html.includes('<span class="token-port">A</span>'));
    assert.ok(html.includes('<span class="token-actuator">forward</span>'));
    assert.ok(html.includes('<span class="token-number">50</span>'));
    assert.ok(html.includes('<span class="token-sensor">distance</span>'));
    assert.ok(html.includes('<span class="token-output">output</span>'));
    assert.ok(html.includes('<span class="token-output">green</span>'));
    assert.ok(html.includes('<span class="token-math">abs</span>'));
  });

  test('tags comments and strings with HTML escaping', () => {
    const code = 'print "Hello <World> & Robots" # comment <tag>\n';
    const html = KnexTextFormatter.highlightKinexBasic(code);

    assert.ok(html.includes('<span class="token-string">&quot;Hello &lt;World&gt; &amp; Robots&quot;</span>') ||
              html.includes('<span class="token-string">"Hello &lt;World&gt; &amp; Robots"</span>'));
    assert.ok(html.includes('<span class="token-comment"># comment &lt;tag&gt;</span>'));
  });

  test('wraps error lines in token-error-line span', () => {
    const code = 'motor A forward 50\nmotor E forward 50\nstop all\n';
    const errorLines = new Set([2]);
    const html = KnexTextFormatter.highlightKinexBasic(code, errorLines);

    const lines = html.split('\n');
    assert.ok(!lines[0].includes('token-error-line'));
    assert.ok(lines[1].includes('<span class="token-error-line">'));
    assert.ok(lines[1].includes('<span class="token-actuator">forward</span>'));
    assert.ok(!lines[2].includes('token-error-line'));
  });

  test('handles empty or trailing newline source gracefully', () => {
    assert.equal(KnexTextFormatter.highlightKinexBasic(''), '');
    const trailing = KnexTextFormatter.highlightKinexBasic('stop all\n');
    assert.ok(trailing.endsWith('\n '));
  });
});

