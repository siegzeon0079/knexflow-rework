'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexTextLexer = require('../js/text-lexer.js');

test('KnexTextLexer constants and helpers', () => {
  assert.ok(KnexTextLexer.colorNames.has('red'));
  assert.ok(KnexTextLexer.reservedNames.has('motor'));
  assert.ok(KnexTextLexer.compilerReservedVariables.has('v'));
  assert.equal(KnexTextLexer.maxUserVariables, 59);

  // Expression normalization
  assert.equal(KnexTextLexer.normalizeExpression('Speed * 2 + Limit'), 'speed * 2 + limit');
});

test('KnexTextLexer evaluateExpression arithmetic', () => {
  const vars = new Map([['speed', 50], ['step', 5], ['runtime_var', null]]);

  // Simple math
  assert.equal(KnexTextLexer.evaluateExpression('10 + 20', 1, vars, '10 + 20'), 30);
  assert.equal(KnexTextLexer.evaluateExpression('(10 + 20) * 2', 1, vars, '(10 + 20) * 2'), 60);

  // Variable evaluation
  assert.equal(KnexTextLexer.evaluateExpression('speed - step', 1, vars, 'speed - step'), 45);

  // Runtime variable (set to null) returns null
  assert.equal(KnexTextLexer.evaluateExpression('speed + runtime_var', 1, vars, 'speed + runtime_var'), null);

  // Unassigned variable throws
  assert.throws(
    () => KnexTextLexer.evaluateExpression('speed + unknown', 1, vars, 'speed + unknown'),
    /has not been assigned/
  );

  // Division by zero throws
  assert.throws(
    () => KnexTextLexer.evaluateExpression('10 / 0', 1, vars, '10 / 0'),
    /Division by zero/
  );

  // Modulo operator (%)
  assert.equal(KnexTextLexer.evaluateExpression('17 % 5', 1, vars, '17 % 5'), 2);
  assert.equal(KnexTextLexer.evaluateExpression('speed % 15', 1, vars, 'speed % 15'), 5);

  // Modulo by zero throws
  assert.throws(
    () => KnexTextLexer.evaluateExpression('10 % 0', 1, vars, '10 % 0'),
    /Modulo by zero/
  );

  // Math built-ins: abs, min, max, clamp
  assert.equal(KnexTextLexer.evaluateExpression('abs(-42)', 1, vars, 'abs(-42)'), 42);
  assert.equal(KnexTextLexer.evaluateExpression('abs(step)', 1, vars, 'abs(step)'), 5);
  assert.equal(KnexTextLexer.evaluateExpression('min(10, 20)', 1, vars, 'min(10, 20)'), 10);
  assert.equal(KnexTextLexer.evaluateExpression('min(speed, 25)', 1, vars, 'min(speed, 25)'), 25);
  assert.equal(KnexTextLexer.evaluateExpression('max(10, 20)', 1, vars, 'max(10, 20)'), 20);
  assert.equal(KnexTextLexer.evaluateExpression('max(speed, 100)', 1, vars, 'max(speed, 100)'), 100);
  assert.equal(KnexTextLexer.evaluateExpression('clamp(-5, 0, 100)', 1, vars, 'clamp(-5, 0, 100)'), 0);
  assert.equal(KnexTextLexer.evaluateExpression('clamp(150, 0, 100)', 1, vars, 'clamp(150, 0, 100)'), 100);
  assert.equal(KnexTextLexer.evaluateExpression('clamp(speed, 0, 40)', 1, vars, 'clamp(speed, 0, 40)'), 40);

  // Trig built-ins: sin(deg), cos(deg)
  assert.equal(KnexTextLexer.evaluateExpression('sin(0)', 1, vars, 'sin(0)'), 0);
  assert.equal(KnexTextLexer.evaluateExpression('sin(30)', 1, vars, 'sin(30)'), 0.5);
  assert.equal(KnexTextLexer.evaluateExpression('sin(90)', 1, vars, 'sin(90)'), 1);
  assert.equal(KnexTextLexer.evaluateExpression('cos(0)', 1, vars, 'cos(0)'), 1);
  assert.equal(KnexTextLexer.evaluateExpression('cos(60)', 1, vars, 'cos(60)'), 0.5);
  assert.equal(KnexTextLexer.evaluateExpression('cos(90)', 1, vars, 'cos(90)'), 0);
  assert.equal(KnexTextLexer.evaluateExpression('cos(180)', 1, vars, 'cos(180)'), -1);
  assert.equal(KnexTextLexer.evaluateExpression('sin(runtime_var)', 1, vars, 'sin(runtime_var)'), null);
  assert.equal(KnexTextLexer.evaluateExpression('cos(runtime_var)', 1, vars, 'cos(runtime_var)'), null);

  // Dynamic variable in math built-in returns null
  assert.equal(KnexTextLexer.evaluateExpression('abs(runtime_var)', 1, vars, 'abs(runtime_var)'), null);
  assert.equal(KnexTextLexer.evaluateExpression('min(speed, runtime_var)', 1, vars, 'min(speed, runtime_var)'), null);

  // Math built-ins: sqrt(x), log2(x), pow(b, e)
  assert.equal(KnexTextLexer.evaluateExpression('sqrt(144)', 1, vars, 'sqrt(144)'), 12);
  assert.equal(KnexTextLexer.evaluateExpression('sqrt(0)', 1, vars, 'sqrt(0)'), 0);
  assert.equal(KnexTextLexer.evaluateExpression('log2(64)', 1, vars, 'log2(64)'), 6);
  assert.equal(KnexTextLexer.evaluateExpression('log2(1)', 1, vars, 'log2(1)'), 0);
  assert.equal(KnexTextLexer.evaluateExpression('pow(2, 5)', 1, vars, 'pow(2, 5)'), 32);
  assert.equal(KnexTextLexer.evaluateExpression('pow(step, 3)', 1, vars, 'pow(step, 3)'), 125);
  assert.equal(KnexTextLexer.evaluateExpression('sqrt(runtime_var)', 1, vars, 'sqrt(runtime_var)'), null);
  assert.equal(KnexTextLexer.evaluateExpression('log2(runtime_var)', 1, vars, 'log2(runtime_var)'), null);
  assert.equal(KnexTextLexer.evaluateExpression('pow(runtime_var, 2)', 1, vars, 'pow(runtime_var, 2)'), null);

  // Expression grouping limit enforcement
  assert.throws(
    () => KnexTextLexer.evaluateExpression('1 + 2 + 3', 1, vars, '1 + 2 + 3'),
    /at most one addition or subtraction/
  );
});

test('KnexTextLexer parseCondition logical and comparisons', () => {
  const vars = new Map([['speed', 50], ['limit', 100]]);

  // Numeric comparison
  const c1 = KnexTextLexer.parseCondition('speed > limit', 1, vars, 'speed > limit');
  assert.equal(c1.type, 'compare');
  assert.equal(c1.operator, '>');
  assert.equal(c1.left, 'speed');
  assert.equal(c1.right, 'limit');
  assert.equal(c1.value, false);

  // Distance comparison
  const c2 = KnexTextLexer.parseCondition('distance(2) <= 15', 1, vars, 'distance(2) <= 15');
  assert.equal(c2.type, 'distance');
  assert.equal(c2.port, 2);
  assert.equal(c2.operator, '<=');
  assert.equal(c2.right, '15');

  // Compound logical OR / AND
  const c3 = KnexTextLexer.parseCondition('speed > 50 and distance(1) < 100', 1, vars, 'speed > 50 and distance(1) < 100');
  assert.equal(c3.type, 'and');
  assert.equal(c3.children.length, 2);
  assert.equal(KnexTextLexer.countConditionComparisons(c3), 2);
});
