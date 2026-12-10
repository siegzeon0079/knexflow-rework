/**
 * K'NEX Flow - KinexBasic Lexer & Preprocessor Module
 * Tokenizer, constant resolution, array lowering, expression evaluator,
 * condition parser, and BASIC terminator normalization.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexTextLexer = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {

  const colorNames = new Set(['red', 'orange', 'yellow', 'green', 'blue', 'violet']);

  const reservedNames = new Set([
    'abs', 'and', 'array', 'at', 'break', 'button', 'call', 'case', 'clamp', 'clear', 'color', 'colour', 'continue', 'cos', 'def', 'default', 'deg', 'degrees',
    'display', 'distance', 'drive', 'drivetrain', 'effect', 'else', 'elseif', 'endevery', 'endfor', 'endif', 'endloop', 'endprocedure', 'endrepeat',
    'endswitch', 'endthread', 'endwaituntil', 'endwhen', 'endwhile', 'every', 'for', 'forward', 'if', 'image', 'led', 'let', 'light', 'light2',
    'lightdiff', 'line', 'log2', 'loop', 'max', 'melody', 'min', 'motor', 'motors', 'not', 'note', 'on', 'or', 'output', 'play', 'pow', 'pressed', 'procedure', 'random',
    'released', 'repeat', 'return', 'reverse', 'rotations', 'sensor-gain', 'sensor-led', 'set', 'sin', 'sound', 'sqrt', 'stop', 'switch', 'synth',
    'then', 'thread', 'timer', 'times', 'to', 'tone', 'turn', 'until', 'wait', 'when', 'while'
  ]);

  const compilerReservedVariableNames = ['v', 'w', 'x', 'y', 'z'];
  const compilerReservedVariables = new Set(compilerReservedVariableNames);
  const maxUserVariables = 59;

  function fail(message, line, column = 1) {
    const error = new SyntaxError(`${message} (line ${line}, column ${column})`);
    error.line = line;
    error.column = column;
    throw error;
  }

  function normalizeExpression(expression) {
    return expression.replace(/[A-Za-z_][A-Za-z0-9_]*/g, name => name.toLowerCase()).trim();
  }

  function evaluateExpression(expression, line, variables, sourceLine, sensorValue = null) {
    if (expression.length > 128) fail('Expressions are limited to 128 characters', line, sourceLine.indexOf(expression) + 1);
    const tokens = [];
    const pattern = /\s*(?:(\d+(?:\.\d*)?|\.\d+)|([A-Za-z_][A-Za-z0-9_]*)|([(),+\-*/%]))/y;
    let position = 0;
    while (position < expression.length) {
      pattern.lastIndex = position;
      const match = pattern.exec(expression);
      if (!match) {
        fail(`Invalid expression near "${expression.slice(position)}"`, line, sourceLine.indexOf(expression) + position + 1);
      }
      tokens.push(match[1] !== undefined
        ? { type: 'number', value: Number(match[1]) }
        : match[2] !== undefined
          ? { type: 'variable', value: match[2].toLowerCase() }
          : { type: match[3], value: match[3] });
      position = pattern.lastIndex;
    }

    let index = 0;
    function primary() {
      const token = tokens[index++];
      if (!token) fail('Expected a number or variable in expression', line, sourceLine.indexOf(expression) + expression.length + 1);
      if (token.type === 'number') return token.value;
      if (token.type === 'variable') {
        const varName = token.value.toLowerCase();
        if (varName === 'abs') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            const innerVal = sum();
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after abs argument', line, sourceLine.indexOf(expression) + 1);
            index++;
            return innerVal === null ? null : Math.abs(innerVal);
          }
        }
        if (varName === 'sin' || varName === 'cos') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            const innerVal = sum();
            if (!tokens[index] || tokens[index].type !== ')') fail(`Expected ")" after ${varName} argument`, line, sourceLine.indexOf(expression) + 1);
            index++;
            if (innerVal === null) return null;
            const rad = (innerVal * Math.PI) / 180;
            const rawTrig = varName === 'sin' ? Math.sin(rad) : Math.cos(rad);
            const rounded = Math.round(rawTrig * 1e6) / 1e6;
            return Object.is(rounded, -0) ? 0 : rounded;
          }
        }
        if (varName === 'min') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            const v1 = sum();
            if (!tokens[index] || tokens[index].type !== ',') fail('Expected "," between arguments in min()', line, sourceLine.indexOf(expression) + 1);
            index++;
            const v2 = sum();
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after min arguments', line, sourceLine.indexOf(expression) + 1);
            index++;
            return (v1 === null || v2 === null) ? null : Math.min(v1, v2);
          }
        }
        if (varName === 'max') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            const v1 = sum();
            if (!tokens[index] || tokens[index].type !== ',') fail('Expected "," between arguments in max()', line, sourceLine.indexOf(expression) + 1);
            index++;
            const v2 = sum();
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after max arguments', line, sourceLine.indexOf(expression) + 1);
            index++;
            return (v1 === null || v2 === null) ? null : Math.max(v1, v2);
          }
        }
        if (varName === 'clamp') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            const val = sum();
            if (!tokens[index] || tokens[index].type !== ',') fail('Expected "," after first argument in clamp()', line, sourceLine.indexOf(expression) + 1);
            index++;
            const minVal = sum();
            if (!tokens[index] || tokens[index].type !== ',') fail('Expected "," after second argument in clamp()', line, sourceLine.indexOf(expression) + 1);
            index++;
            const maxVal = sum();
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after clamp arguments', line, sourceLine.indexOf(expression) + 1);
            index++;
            return (val === null || minVal === null || maxVal === null) ? null : Math.min(Math.max(val, minVal), maxVal);
          }
        }
        if (varName === 'sqrt') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            const innerVal = sum();
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after sqrt argument', line, sourceLine.indexOf(expression) + 1);
            index++;
            if (innerVal === null) return null;
            if (innerVal < 0) fail('sqrt() domain error: argument must be non-negative', line, sourceLine.indexOf(expression) + 1);
            return Math.round(Math.sqrt(innerVal) * 1e6) / 1e6;
          }
        }
        if (varName === 'log2') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            const innerVal = sum();
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after log2 argument', line, sourceLine.indexOf(expression) + 1);
            index++;
            if (innerVal === null) return null;
            if (innerVal <= 0) fail('log2() domain error: argument must be positive', line, sourceLine.indexOf(expression) + 1);
            const rounded = Math.round(Math.log2(innerVal) * 1e6) / 1e6;
            return Object.is(rounded, -0) ? 0 : rounded;
          }
        }
        if (varName === 'pow') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            const v1 = sum();
            if (!tokens[index] || tokens[index].type !== ',') fail('Expected "," between arguments in pow()', line, sourceLine.indexOf(expression) + 1);
            index++;
            const v2 = sum();
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after pow arguments', line, sourceLine.indexOf(expression) + 1);
            index++;
            if (v1 === null || v2 === null) return null;
            return Math.round(Math.pow(v1, v2) * 1e6) / 1e6;
          }
        }
        if (varName === 'timer' || varName === 'elapsed_time' || varName === 'time' || varName === 'elapsed_seconds') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after timer(', line, sourceLine.indexOf(expression) + 1);
            index++;
            return null;
          }
          if (!variables.has(token.value)) return null;
        }
        if (varName === 'random' || varName === 'rand') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after random(', line, sourceLine.indexOf(expression) + 1);
            index++;
            return null;
          }
          if (!variables.has(token.value)) return null;
        }
        if (varName === 'mic' || varName === 'microphone') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after mic(', line, sourceLine.indexOf(expression) + 1);
            index++;
            return null;
          }
          if (!variables.has(token.value)) return null;
        }
        if (varName === 'sound') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            if (!tokens[index] || tokens[index].type !== 'number') fail('Expected port number inside sound() call', line, sourceLine.indexOf(expression) + 1);
            const port = tokens[index++].value;
            if (port < 1 || port > 7) fail('Sound port must be from 1 to 7', line, sourceLine.indexOf(expression) + 1);
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after sound port', line, sourceLine.indexOf(expression) + 1);
            index++;
            return null;
          }
        }
        if (varName === 'motor_speed' || varName === 'motorspeed' || varName === 'motor_dir' || varName === 'motordir' || varName === 'motor_direction') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            const mTok = tokens[index++];
            if (!mTok) fail('Expected motor identifier inside call', line, sourceLine.indexOf(expression) + 1);
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after motor identifier', line, sourceLine.indexOf(expression) + 1);
            index++;
            return null;
          }
        }
        if (varName === 'output_color' || varName === 'output_colour' || varName === 'triled') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            if (!tokens[index] || tokens[index].type !== 'number') fail('Expected output index inside call', line, sourceLine.indexOf(expression) + 1);
            tokens[index++];
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after output index', line, sourceLine.indexOf(expression) + 1);
            index++;
            return null;
          }
        }
        if (varName === 'distance' || varName === 'button' || varName === 'switch' || varName === 'sensor' || varName === 'analog' ||
            varName === 'light' || varName === 'light1' || varName === 'light2' || varName === 'lightdiff' || varName === 'light_diff' ||
            varName === 'color' || varName === 'colour' || varName === 'color1' || varName === 'colour1' ||
            varName === 'color2' || varName === 'colour2' || varName === 'color_range' || varName === 'colour_range') {
          if (tokens[index] && tokens[index].type === '(') {
            index++;
            if (!tokens[index] || tokens[index].type !== 'number') fail('Expected port number inside sensor call', line, sourceLine.indexOf(expression) + 1);
            const port = tokens[index++].value;
            if (port < 1 || port > 6) fail('Sensor port must be from 1 to 6', line, sourceLine.indexOf(expression) + 1);
            if (!tokens[index] || tokens[index].type !== ')') fail('Expected ")" after sensor port', line, sourceLine.indexOf(expression) + 1);
            index++;
            if (typeof sensorValue === 'function') {
              const mappedType = varName === 'light1'
                ? 'light'
                : (varName === 'light_diff' || varName === 'lightdiff')
                  ? 'lightdiff'
                  : (varName === 'button' || varName === 'switch')
                    ? 'button'
                    : (varName === 'distance' || varName === 'sensor' || varName === 'analog')
                      ? 'distance'
                      : varName;
              const val = Number(sensorValue(port, mappedType));
              return Number.isFinite(val) ? val : null;
            }
            return null;
          }
        }
        if (!variables.has(token.value)) {
          fail(`Variable "${token.value}" has not been assigned`, line, sourceLine.indexOf(expression) + 1);
        }
        if (variables.get(token.value) === undefined) {
          fail(`Variable "${token.value}" has not been assigned`, line, sourceLine.indexOf(expression) + 1);
        }
        return variables.get(token.value);
      }
      if (token.type === '-') {
        if (!tokens[index] || tokens[index].type === '+' || tokens[index].type === '-') {
          fail('The native compiler supports unary minus only before a number, variable, or parenthesized expression', line, sourceLine.indexOf(expression) + 1);
        }
        const value = primary();
        return value === null ? null : -value;
      }
      if (token.type === '+') {
        fail('The native compiler does not support unary plus', line, sourceLine.indexOf(expression) + 1);
      }
      if (token.type === '(') {
        const value = sum();
        if (!tokens[index] || tokens[index].type !== ')') {
          fail('Expected ")" in expression', line, sourceLine.indexOf(expression) + expression.length + 1);
        }
        index++;
        return value;
      }
      fail('Expected a number or variable in expression', line, sourceLine.indexOf(expression) + 1);
    }
    function product() {
      let value = primary();
      if (tokens[index] && (tokens[index].type === '*' || tokens[index].type === '/' || tokens[index].type === '%')) {
        const operator = tokens[index++].type;
        const right = primary();
        if ((operator === '/' || operator === '%') && right === 0) {
          fail(operator === '/' ? 'Division by zero is not allowed' : 'Modulo by zero is not allowed', line, sourceLine.indexOf(expression) + 1);
        }
        value = value === null || right === null ? null : operator === '*' ? value * right : operator === '/' ? value / right : value % right;
        if (tokens[index] && (tokens[index].type === '*' || tokens[index].type === '/' || tokens[index].type === '%')) {
          fail('The native compiler supports at most one multiplication or division per expression group; use parentheses', line, sourceLine.indexOf(expression) + 1);
        }
      }
      return value;
    }
    function sum() {
      let value = product();
      if (tokens[index] && (tokens[index].type === '+' || tokens[index].type === '-')) {
        const operator = tokens[index++].type;
        const right = product();
        value = value === null || right === null ? null : operator === '+' ? value + right : value - right;
        if (tokens[index] && (tokens[index].type === '+' || tokens[index].type === '-')) {
          fail('The native compiler supports at most one addition or subtraction per expression group; use parentheses', line, sourceLine.indexOf(expression) + 1);
        }
      }
      return value;
    }

    const value = sum();
    if (index !== tokens.length) fail('Unexpected token in expression', line, sourceLine.indexOf(expression) + 1);
    if (value !== null && !Number.isFinite(value)) fail('Expression result must be a finite number', line, sourceLine.indexOf(expression) + 1);
    return value === null ? null : Number(value.toPrecision(12));
  }

  function stripConditionGrouping(expression) {
    let value = expression.trim();
    while (value.startsWith('(') && value.endsWith(')')) {
      let depth = 0;
      let wrapsAll = true;
      for (let index = 0; index < value.length; index++) {
        if (value[index] === '(') depth++;
        if (value[index] === ')') depth--;
        if (depth === 0 && index < value.length - 1) {
          wrapsAll = false;
          break;
        }
        if (depth < 0) return value;
      }
      if (!wrapsAll || depth !== 0) break;
      value = value.slice(1, -1).trim();
    }
    return value;
  }

  function splitConditionOperator(expression, operator) {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let index = 0; index < expression.length; index++) {
      if (expression[index] === '(') depth++;
      else if (expression[index] === ')') depth--;
      if (depth !== 0) continue;
      const end = index + operator.length;
      if (expression.slice(index, end).toLowerCase() !== operator) continue;
      const before = index === 0 ? ' ' : expression[index - 1];
      const after = end === expression.length ? ' ' : expression[end];
      if (/[A-Za-z0-9_]/.test(before) || /[A-Za-z0-9_]/.test(after)) continue;
      parts.push(expression.slice(start, index).trim());
      start = end;
      index = end - 1;
    }
    if (!parts.length) return null;
    parts.push(expression.slice(start).trim());
    if (parts.some(part => !part)) return null;
    return parts;
  }

  const FLIPPED_COMPARISON_OP = Object.freeze({
    '==': '==',
    '!=': '!=',
    '<': '>',
    '<=': '>=',
    '>': '<',
    '>=': '<='
  });

  function normalizeBinaryButtonOp(operator, right) {
    if ((operator === '==' || operator === '!=') && (right === '0' || right === '1')) {
      return { operator, right };
    }
    if ((operator === '>' && right === '0') || (operator === '>=' && right === '1')) {
      return { operator: '==', right: '1' };
    }
    if ((operator === '<' && right === '1') || (operator === '<=' && right === '0')) {
      return { operator: '==', right: '0' };
    }
    return null;
  }

  function normalizeButtonConditionSource(expression) {
    if (typeof expression !== 'string') return expression;
    let result = expression.replace(
      /\bbutton\s*\(\s*(\d+)\s*\)\s*(==|!=|<=|>=|<|>)\s*([01])(?![\d.])/gi,
      (full, port, op, val) => {
        const norm = normalizeBinaryButtonOp(op, val);
        return norm ? `button(${port}) ${norm.operator} ${norm.right}` : full;
      }
    );
    result = result.replace(
      /(?<![\d.])([01])\s*(==|!=|<=|>=|<|>)\s*button\s*\(\s*(\d+)\s*\)/gi,
      (full, val, op, port) => {
        const norm = normalizeBinaryButtonOp(FLIPPED_COMPARISON_OP[op], val);
        return norm ? `button(${port}) ${norm.operator} ${norm.right}` : full;
      }
    );
    return result;
  }

  function parseCondition(expression, line, variables, sourceLine) {
    const normalized = stripConditionGrouping(expression);
    if (normalized.length > 512) fail('Conditions are limited to 512 characters', line, sourceLine.indexOf(expression) + 1);
    const orParts = splitConditionOperator(normalized, 'or');
    if (orParts) {
      const children = orParts.map(part => parseCondition(part, line, variables, sourceLine));
      const value = children.some(child => child.value === true)
        ? true
        : children.every(child => child.value === false) ? false : null;
      return { type: 'or', children, value };
    }
    const andParts = splitConditionOperator(normalized, 'and');
    if (andParts) {
      const children = andParts.map(part => parseCondition(part, line, variables, sourceLine));
      const value = children.some(child => child.value === false)
        ? false
        : children.every(child => child.value === true) ? true : null;
      return { type: 'and', children, value };
    }
    if (/^not\b/i.test(normalized)) {
      const child = parseCondition(normalized.replace(/^not\b/i, '').trim(), line, variables, sourceLine);
      if (!child) fail('Expected a condition after "not"', line, sourceLine.indexOf(expression) + 1);
      return { type: 'not', child, value: child.value === null ? null : !child.value };
    }

    const comparison = /^(.*?)\s*(==|!=|<=|>=|<|>)\s*(.*?)$/.exec(normalized);
    if (!comparison || !comparison[1].trim() || !comparison[3].trim()) {
      fail('Conditions must compare numeric expressions using ==, !=, <, <=, >, or >=', line, sourceLine.indexOf(expression) + 1);
    }
    const operator = comparison[2];
    const left = comparison[1].trim();
    const right = normalizeExpression(comparison[3]);
    const light = /^(light|light2|lightdiff)\s*\(\s*(\d+)\s*\)$/i.exec(left);
    if (light) {
      const channel = light[1].toLowerCase();
      const port = Number(light[2]);
      if (port < 1 || port > 6) fail('Light sensor port must be from 1 to 6', line, sourceLine.indexOf(light[2]) + 1);
      const threshold = evaluateExpression(right, line, variables, sourceLine);
      if (threshold !== null && (threshold < 0 || threshold > 100)) {
        fail('Light thresholds must be from 0 to 100 percent', line, sourceLine.indexOf(comparison[3]) + 1);
      }
      return { type: 'light', channel, port, operator, right, value: null };
    }
    const color = /^(?:color|colour)\s*\(\s*(\d+)\s*\)$/i.exec(left);
    if (color) {
      const port = Number(color[1]);
      if (port < 1 || port > 6) fail('Colour sensor port must be from 1 to 6', line, sourceLine.indexOf(color[1]) + 1);
      if (operator !== '==' && operator !== '!=') {
        fail('Named-colour conditions support only == and != comparisons', line, sourceLine.indexOf(left) + 1);
      }
      if (!colorNames.has(right)) {
        fail('Colour conditions must compare against red, orange, yellow, green, blue, or violet', line, sourceLine.indexOf(comparison[3]) + 1);
      }
      return { type: 'color', port, operator, color: right, value: null };
    }
    const buttonLeft = /^button\s*\(\s*(\d+)\s*\)$/i.exec(left);
    const buttonRight = !buttonLeft ? /^button\s*\(\s*(\d+)\s*\)$/i.exec(right) : null;
    if (buttonLeft || (buttonRight && (left === '0' || left === '1'))) {
      const btnMatch = buttonLeft || buttonRight;
      const port = Number(btnMatch[1]);
      if (port < 1 || port > 6) fail('Button sensor port must be from 1 to 6', line, sourceLine.indexOf(btnMatch[1]) + 1);
      const cmpVal = buttonLeft ? right : left;
      const cmpOp = buttonLeft ? operator : FLIPPED_COMPARISON_OP[operator];
      if (cmpVal !== '0' && cmpVal !== '1') {
        fail('Button conditions must compare against 0 or 1', line, sourceLine.indexOf(buttonLeft ? comparison[3] : comparison[1]) + 1);
      }
      const normalizedButton = normalizeBinaryButtonOp(cmpOp, cmpVal);
      if (!normalizedButton) {
        fail('Button conditions only return 0 or 1; use == 1, == 0, != 1, != 0, > 0, or <= 0', line, sourceLine.indexOf(btnMatch[0]) + 1);
      }
      return { type: 'button', port, operator: normalizedButton.operator, right: normalizedButton.right, value: null };
    }
    const distance = /^distance\s*\(\s*(\d+)\s*\)$/i.exec(left);
    if (distance) {
      const port = Number(distance[1]);
      if (port < 1 || port > 6) fail('Distance sensor port must be from 1 to 6', line, sourceLine.indexOf(distance[1]) + 1);
      const threshold = evaluateExpression(right, line, variables, sourceLine);
      if (threshold !== null && (threshold < 0 || threshold > 2500)) {
        fail('Distance thresholds must be from 0 to 2500 mm', line, sourceLine.indexOf(comparison[3]) + 1);
      }
      return { type: 'distance', port, operator, right, value: null };
    }
    const normalizedLeft = normalizeExpression(left);
    const leftValue = evaluateExpression(normalizedLeft, line, variables, sourceLine);
    const rightValue = evaluateExpression(right, line, variables, sourceLine);
    let value = null;
    if (leftValue !== null && rightValue !== null) {
      value = operator === '==' ? leftValue === rightValue
        : operator === '!=' ? leftValue !== rightValue
          : operator === '<' ? leftValue < rightValue
            : operator === '<=' ? leftValue <= rightValue
              : operator === '>' ? leftValue > rightValue
                : leftValue >= rightValue;
    }
    return { type: 'compare', left: normalizedLeft, operator, right, value };
  }

  function countConditionComparisons(condition) {
    if (condition.type === 'compare' || condition.type === 'distance' || condition.type === 'button' ||
        condition.type === 'color' || condition.type === 'light') return 1;
    if (condition.type === 'not') return countConditionComparisons(condition.child);
    return condition.children.reduce((total, child) => total + countConditionComparisons(child), 0);
  }

  return {
    colorNames,
    reservedNames,
    compilerReservedVariableNames,
    compilerReservedVariables,
    maxUserVariables,
    fail,
    normalizeExpression,
    evaluateExpression,
    stripConditionGrouping,
    splitConditionOperator,
    normalizeButtonConditionSource,
    parseCondition,
    countConditionComparisons
  };
});
