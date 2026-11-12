/**
 * K'NEX Flow - KinexBasic Text Programming Facade & Parser
 * Statement parser, control flow grammar, and public compiler facade.
 * Delegates lexing/arithmetic to KnexTextLexer, XML lowering/decompiling
 * to KnexTextXmlCompiler, and live evaluation to KnexTextRuntime.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define(['./text-lexer', './text-xml-compiler', './text-runtime', './text-formatter'], factory);
  } else if (typeof module === 'object' && module.exports) {
    let lexer, xmlCompiler, runtime, formatter;
    try { lexer = require('./text-lexer'); } catch { lexer = null; }
    try { xmlCompiler = require('./text-xml-compiler'); } catch { xmlCompiler = null; }
    try { runtime = require('./text-runtime'); } catch { runtime = null; }
    try { formatter = require('./text-formatter'); } catch { formatter = null; }
    module.exports = factory(lexer, xmlCompiler, runtime, formatter);
  } else {
    root.KnexTextProgramming = factory(
      root.KnexTextLexer,
      root.KnexTextXmlCompiler,
      root.KnexTextRuntime,
      root.KnexTextFormatter
    );
  }
})(typeof self !== 'undefined' ? self : this, function (KnexTextLexer, KnexTextXmlCompiler, KnexTextRuntime, KnexTextFormatter) {

  function getFormatter() {
    if (KnexTextFormatter) return KnexTextFormatter;
    if (typeof globalThis !== 'undefined' && globalThis.KnexTextFormatter) return globalThis.KnexTextFormatter;
    if (typeof window !== 'undefined' && window.KnexTextFormatter) return window.KnexTextFormatter;
    return null;
  }

  function getLexer() {
    if (KnexTextLexer) return KnexTextLexer;
    if (typeof globalThis !== 'undefined' && globalThis.KnexTextLexer) return globalThis.KnexTextLexer;
    if (typeof window !== 'undefined' && window.KnexTextLexer) return window.KnexTextLexer;
    return null;
  }

  function getXmlCompiler() {
    if (KnexTextXmlCompiler) return KnexTextXmlCompiler;
    if (typeof globalThis !== 'undefined' && globalThis.KnexTextXmlCompiler) return globalThis.KnexTextXmlCompiler;
    if (typeof window !== 'undefined' && window.KnexTextXmlCompiler) return window.KnexTextXmlCompiler;
    return null;
  }

  function getRuntime() {
    if (KnexTextRuntime) return KnexTextRuntime;
    if (typeof globalThis !== 'undefined' && globalThis.KnexTextRuntime) return globalThis.KnexTextRuntime;
    if (typeof window !== 'undefined' && window.KnexTextRuntime) return window.KnexTextRuntime;
    return null;
  }

  const lexer = getLexer() || {};
  const {
    colorNames = new Set(['red', 'orange', 'yellow', 'green', 'blue', 'violet']),
    reservedNames = new Set(),
    compilerReservedVariableNames = ['v', 'w', 'x', 'y', 'z'],
    compilerReservedVariables = new Set(compilerReservedVariableNames),
    maxUserVariables = 59,
    fail = (message, line, column = 1) => {
      const error = new SyntaxError(`${message} (line ${line}, column ${column})`);
      error.line = line;
      error.column = column;
      throw error;
    },
    normalizeExpression = (exp) => exp.replace(/[A-Za-z_][A-Za-z0-9_]*/g, name => name.toLowerCase()).trim(),
    evaluateExpression = (exp, line, vars, src) => (getLexer() || lexer).evaluateExpression(exp, line, vars, src),
    stripConditionGrouping = (exp) => (getLexer() || lexer).stripConditionGrouping(exp),
    splitConditionOperator = (exp, op) => (getLexer() || lexer).splitConditionOperator(exp, op),
    parseCondition = (exp, line, vars, src) => (getLexer() || lexer).parseCondition(exp, line, vars, src),
    countConditionComparisons = (c) => (getLexer() || lexer).countConditionComparisons(c)
  } = lexer;

  function parse(source) {
    if (typeof source !== 'string') throw new TypeError('Program text must be a string.');
    if (source.length > 20000) throw new RangeError('Program text must be 20,000 characters or fewer.');
    let lines = source.replace(/\r\n?/g, '\n').split('\n');
    const constants = new Map();
    const arrays = new Map();
    const constPattern = /^const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/i;
    const arrayPattern = /^array\s+([A-Za-z_][A-Za-z0-9_]*)\s*\[\s*(.+?)\s*\]$/i;
    let arrayElementCount = 0;
    const arraySlotOwners = new Map();

    if (lines.some(line => /(?:^|[^A-Za-z0-9_])knexarr[A-Za-z0-9_]*/i.test(
      line.replace(/"(?:\\.|[^"\\])*"/g, '').split('#')[0]
    ))) {
      fail('Names beginning with "knexarr" are reserved for lowered array elements', 1, 1);
    }

    function replaceConstantReferences(line, values = constants) {
      let output = '';
      let inString = false;
      let escaped = false;
      for (let index = 0; index < line.length;) {
        const character = line[index];
        if (inString) {
          output += character;
          if (escaped) escaped = false;
          else if (character === '\\') escaped = true;
          else if (character === '"') inString = false;
          index++;
          continue;
        }
        if (character === '"') {
          inString = true;
          output += character;
          index++;
          continue;
        }
        if (character === '#') {
          output += line.slice(index);
          break;
        }
        const identifier = /^[A-Za-z_][A-Za-z0-9_]*/.exec(line.slice(index));
        if (identifier) {
          const name = identifier[0];
          const constantValue = values.get(name.toLowerCase());
          output += constantValue === undefined ? name : String(constantValue);
          index += name.length;
          continue;
        }
        output += character;
        index++;
      }
      return output;
    }

    let constantScopeDepth = 0;
    lines = lines.map((line, index) => {
      const text = line.trim();
      const declaration = constPattern.exec(text);
      const arrayDeclaration = arrayPattern.exec(text);
      if (/^array\b/i.test(text)) {
        if (!arrayDeclaration) fail('Array declarations use "array name[size]" syntax', index + 1, 1);
        if (line.length !== line.trimStart().length || constantScopeDepth > 0) {
          fail('Arrays must be declared at the top level', index + 1, 1);
        }
        const name = arrayDeclaration[1].toLowerCase();
        if (name.length > 32) fail('Array names must be 32 characters or fewer', index + 1, 1);
        if (reservedNames.has(name)) fail(`"${arrayDeclaration[1]}" is reserved and cannot be an array name`, index + 1, 1);
        if (compilerReservedVariables.has(name)) {
          fail(`"${arrayDeclaration[1]}" is reserved by the compiler and cannot be an array name`, index + 1, 1);
        }
        if (arrays.has(name) || constants.has(name)) fail(`Array "${arrayDeclaration[1]}" is already defined or conflicts with a constant`, index + 1, 1);
        const sizeExpression = replaceConstantReferences(arrayDeclaration[2]).trim();
        if (!/^\d+$/.test(sizeExpression)) {
          fail('Array sizes must be positive whole-number constants declared before the array', index + 1, 1);
        }
        const size = Number(sizeExpression);
        if (!Number.isSafeInteger(size) || size < 1) fail('Array sizes must be positive whole numbers', index + 1, 1);
        if (arrayElementCount + size > 64) fail('Arrays may use at most 64 scalar variables', index + 1, 1);
        const id = arrays.size;
        const slots = Array.from({ length: size }, (_unused, element) => {
          const reservedIndex = arrayElementCount + element;
          const slot = reservedIndex < compilerReservedVariableNames.length
            ? compilerReservedVariableNames[reservedIndex]
            : `knexarr${id}_${element}`;
          arraySlotOwners.set(slot, `${arrayDeclaration[1]}[${element}]`);
          return slot;
        });
        arrays.set(name, { size, slots });
        arrayElementCount += size;
        return '';
      }
      if (declaration) {
        if (line.length !== line.trimStart().length || constantScopeDepth > 0) {
          fail('Constants must be declared at the top level', index + 1, 1);
        }
        const name = declaration[1].toLowerCase();
        if (reservedNames.has(name)) fail(`"${declaration[1]}" is reserved and cannot be a constant name`, index + 1, 1);
        if (arrays.has(name)) fail(`Constant "${declaration[1]}" conflicts with an array`, index + 1, 1);
        if (constants.has(name)) fail(`Constant "${declaration[1]}" is already defined`, index + 1, 1);
        if (constants.size >= 64) fail('Programs may define at most 64 constants', index + 1, 1);
        const value = evaluateExpression(declaration[2], index + 1, constants, line);
        if (value === null || !Number.isFinite(value)) {
          fail('Constants must have a numeric value known at declaration', index + 1, 1);
        }
        constants.set(name, value);
        return '';
      }
      const assignment = /^\s*set\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/i.exec(line);
      if (assignment && constants.has(assignment[1].toLowerCase())) {
        fail(`Cannot assign to constant "${assignment[1]}"`, index + 1, 1);
      }
      if (/^(?:endfor|endwhile|endrepeat|endwaituntil|endif|endprocedure|endswitch|endthread|endloop)$/i.test(text)) {
        constantScopeDepth = Math.max(0, constantScopeDepth - 1);
      }
      const opensBlock = /^(?:for\s+.+?\s+times|for\s+[a-z_][a-z0-9_]*\s*=|repeat\s+until\s+.+?\s+max\s+\d+|repeat\s+.+|while\s+.+?\s+max\s+\d+|loop\s*:|while\s+true\s*:|wait\s+until\s+.+?\s+max\s+\d+|if\s+.+?\s+then|(?:procedure|def)\s+[a-z_][a-z0-9_]*(?:\s*\(.*?\))?|thread\s+[a-z_][a-z0-9_]*|switch\s+.+)$/i.test(text);
      if (opensBlock) constantScopeDepth++;
      const replaced = replaceConstantReferences(line);
      return /^\s*display\b/i.test(line)
        ? replaced.replace(/\{([^{}]+)\}/g, (_placeholder, expression) => `{${replaceConstantReferences(expression)}}`)
        : replaced;
    });

    function replaceArrayReferences(text, lineNumber) {
      let output = '';
      let inString = false;
      let escaped = false;
      for (let index = 0; index < text.length;) {
        const character = text[index];
        if (inString) {
          output += character;
          if (escaped) escaped = false;
          else if (character === '\\') escaped = true;
          else if (character === '"') inString = false;
          index++;
          continue;
        }
        if (character === '"') {
          inString = true;
          output += character;
          index++;
          continue;
        }
        if (character === '#') {
          output += text.slice(index);
          break;
        }
        const identifier = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(index));
        if (!identifier) {
          output += character;
          index++;
          continue;
        }
        const name = identifier[0].toLowerCase();
        let bracket = index + identifier[0].length;
        while (/\s/.test(text[bracket] || '')) bracket++;
        if (text[bracket] !== '[') {
          output += identifier[0];
          index += identifier[0].length;
          continue;
        }
        const close = text.indexOf(']', bracket + 1);
        if (close < 0) fail('Array access needs a closing "]"', lineNumber, bracket + 1);
        const array = arrays.get(name);
        if (!array) fail(`Array "${identifier[0]}" is not declared`, lineNumber, index + 1);
        const indexExpression = text.slice(bracket + 1, close).trim();
        if (!/^\d+$/.test(indexExpression)) {
          fail('Array indices must be nonnegative compile-time whole-number constants; runtime indexing is not supported', lineNumber, bracket + 2);
        }
        const element = Number(indexExpression);
        if (!Number.isSafeInteger(element)) fail('Array index must be a whole number', lineNumber, bracket + 2);
        if (element >= array.size) fail(`Array index ${element} is outside "${identifier[0]}" bounds 0..${array.size - 1}`, lineNumber, bracket + 2);
        output += array.slots[element];
        index = close + 1;
      }
      return output;
    }

    function validateArraySlotAliases(text, lineNumber) {
      if (/^\s*(?:call|procedure)\b/i.test(text)) return;
      let inString = false;
      let escaped = false;
      let bracketDepth = 0;
      for (let index = 0; index < text.length;) {
        const character = text[index];
        if (inString) {
          if (escaped) escaped = false;
          else if (character === '\\') escaped = true;
          else if (character === '"') inString = false;
          index++;
          continue;
        }
        if (character === '"') {
          inString = true;
          index++;
          continue;
        }
        if (character === '#') break;
        if (character === '[') {
          bracketDepth++;
          index++;
          continue;
        }
        if (character === ']') {
          bracketDepth = Math.max(0, bracketDepth - 1);
          index++;
          continue;
        }
        const identifier = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(index));
        if (!identifier) {
          index++;
          continue;
        }
        const name = identifier[0].toLowerCase();
        if (bracketDepth === 0 && arraySlotOwners.has(name)) {
          fail(`"${name}" is reserved for array element "${arraySlotOwners.get(name)}"; use the indexed array name`, lineNumber, index + 1);
        }
        index += identifier[0].length;
      }
    }

    const dynamicallyWrittenArrays = new Set();
    function buildNestedIfLadder(indent, idxExpr, arrName, slots, valExpr, isWrite, targetVar) {
      const res = [];
      function emitLevel(s, currentIndent) {
        if (s === slots.length - 1) {
          if (isWrite) {
            res.push(`${currentIndent}set ${arrName}[${s}] = ${valExpr}`);
          } else {
            res.push(`${currentIndent}set ${targetVar} = ${arrName}[${s}]`);
          }
          return;
        }
        res.push(`${currentIndent}if ${idxExpr} == ${s}:`);
        if (isWrite) {
          res.push(`${currentIndent}    set ${arrName}[${s}] = ${valExpr}`);
        } else {
          res.push(`${currentIndent}    set ${targetVar} = ${arrName}[${s}]`);
        }
        res.push(`${currentIndent}else:`);
        emitLevel(s + 1, currentIndent + '    ');
      }
      emitLevel(0, indent);
      return res;
    }

    lines = lines.flatMap((line, index) => {
      // Dynamic array write: arr[i] = expr
      const dynWriteMatch = /^(\s*)(?:set\s+|let\s+)?([A-Za-z_][A-Za-z0-9_]*)\[\s*([^\]]+?)\s*\]\s*=\s*(.+)$/i.exec(line);
      if (dynWriteMatch && /[A-Za-z_]/.test(dynWriteMatch[3].trim())) {
        const indent = dynWriteMatch[1];
        const arrName = dynWriteMatch[2].toLowerCase();
        const idxExpr = dynWriteMatch[3].trim();
        const valExpr = dynWriteMatch[4].trim();
        if (arrays.has(arrName)) {
          const arr = arrays.get(arrName);
          if (arr.size > 8) {
            fail('Array indices must be nonnegative compile-time whole-number constants; runtime indexing is not supported for array size > 8', index + 1);
          }
          dynamicallyWrittenArrays.add(arrName);
          return buildNestedIfLadder(indent, idxExpr, arrName, arr.slots, valExpr, true, null);
        }
      }

      // Dynamic array read assignment: set x = arr[i]
      const dynReadMatch = /^(\s*)(?:set\s+|let\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Za-z_][A-Za-z0-9_]*)\[\s*([^\]]+?)\s*\]\s*$/i.exec(line);
      if (dynReadMatch && /[A-Za-z_]/.test(dynReadMatch[4].trim())) {
        const indent = dynReadMatch[1];
        const targetVar = dynReadMatch[2];
        const arrName = dynReadMatch[3].toLowerCase();
        const idxExpr = dynReadMatch[4].trim();
        if (arrays.has(arrName)) {
          const arr = arrays.get(arrName);
          if (arr.size > 8) {
            fail('Array indices must be nonnegative compile-time whole-number constants; runtime indexing is not supported for array size > 8', index + 1);
          }
          return buildNestedIfLadder(indent, idxExpr, arrName, arr.slots, null, false, targetVar);
        }
      }

      // Embedded dynamic array read inside commands/expressions
      const dynEmbeddedRegex = /\b([A-Za-z_][A-Za-z0-9_]*)\[\s*([^\]\d][^\]]*?)\s*\]/g;
      const embedded = [];
      let m;
      while ((m = dynEmbeddedRegex.exec(line)) !== null) {
        const arrName = m[1].toLowerCase();
        const idxExpr = m[2].trim();
        if (arrays.has(arrName) && /[A-Za-z_]/.test(idxExpr)) {
          embedded.push({ raw: m[0], arrName, idxExpr });
        }
      }
      if (embedded.length > 0 && !/^\s*(?:if|elseif|else)\b/i.test(line)) {
        const indent = /^(\s*)/.exec(line)[1];
        const prefixLadder = [];
        let modifiedLine = line;
        embedded.forEach((em, matchIdx) => {
          const arr = arrays.get(em.arrName);
          if (arr.size > 8) {
            fail('Array indices must be nonnegative compile-time whole-number constants; runtime indexing is not supported for array size > 8', index + 1);
          }
          const tmpVar = `__arr_${em.arrName}_${matchIdx}`;
          prefixLadder.push(...buildNestedIfLadder(indent, em.idxExpr, em.arrName, arr.slots, null, false, tmpVar));
          modifiedLine = modifiedLine.replace(em.raw, tmpVar);
        });
        return [...prefixLadder, modifiedLine];
      }

      return [line];
    });

    lines = lines.map((line, index) => {
      validateArraySlotAliases(line, index + 1);
      const replaced = replaceArrayReferences(line, index + 1);
      return /^\s*display\b/i.test(line)
        ? replaced.replace(/\{([^{}]+)\}/g, (_placeholder, expression) => {
          validateArraySlotAliases(expression, index + 1);
          return `{${replaceArrayReferences(expression, index + 1)}}`;
        })
        : replaced;
    });

    const explicitHeader = /^(?:for\s+.+?\s+times|for\s+[a-z_][a-z0-9_]*\s*=.+?\s+to\s+.+|repeat\s+until\s+.+?\s+max\s+\d+|repeat\s+.+|while\s+.+?\s+max\s+\d+|wait\s+until\s+.+?(?:\s+timeout\s+\d+(?:\.\d+)?(?:\s*(?:s|sec|seconds?))?)?(?:\s+max\s+\d+)?|if\s+.+?\s+then|elseif\s+.+?\s+then|(?:procedure|def)\s+[a-z_][a-z0-9_]*(?:\s*\(.*?\))?|switch\s+.+|case\s+.+|default|when\s+.+|on\s+.+|every\s+.+)\s*$/i;
    const explicitTerminator = /^(?:endfor|endwhile|endrepeat|endwaituntil|endif|endprocedure|endswitch|endwhen|endevery|else)\s*$/i;

    lines = lines.flatMap(line => {
      const lfMatch = /^(\s*)(?:line[_\s]+follow(?:er)?|follow[_\s]+line)(?:\s+(?:left\s+|port\s+|sensor\s+)?(\d+))?(?:\s+(?:right\s+)?(\d+))?(?:\s+threshold\s+(\d+))?(?:\s+speed\s+(\d+))?(?:\s+iterations\s+(\d+))?\s*$/i.exec(line);
      if (lfMatch) {
        const indent = lfMatch[1];
        const p1 = lfMatch[2] ? parseInt(lfMatch[2], 10) : 3;
        const p2 = lfMatch[3] ? parseInt(lfMatch[3], 10) : p1;
        const thresh = lfMatch[4] ? parseInt(lfMatch[4], 10) : 50;
        const spd = lfMatch[5] ? parseInt(lfMatch[5], 10) : 40;
        const turnSpd = Math.max(10, Math.round(spd / 2));
        const slowSpd = Math.max(5, Math.round(turnSpd / 2));
        const maxIter = lfMatch[6] ? parseInt(lfMatch[6], 10) : 15;
        const lCh = (p1 === p2) ? 'light' : 'light';
        const rCh = (p1 === p2) ? 'light2' : 'light';
        return [
          `${indent}while 1 == 1 max ${maxIter}:`,
          `${indent}    set __l_opt = ${lCh}(${p1})`,
          `${indent}    set __r_opt = ${rCh}(${p2})`,
          `${indent}    if __l_opt >= ${thresh} and __r_opt >= ${thresh}:`,
          `${indent}        motors A forward ${spd} and B forward ${spd}`,
          `${indent}    elseif __l_opt < ${thresh} and __r_opt >= ${thresh}:`,
          `${indent}        motors A forward ${spd} and B forward ${turnSpd}`,
          `${indent}    elseif __r_opt < ${thresh} and __l_opt >= ${thresh}:`,
          `${indent}        motors A forward ${turnSpd} and B forward ${spd}`,
          `${indent}    else:`,
          `${indent}        motors A forward ${slowSpd} and B forward ${slowSpd}`,
          `${indent}    wait 0.05`
        ];
      }
      return [line];
    });

    const hasExplicitBlocks = lines.some(line => {
      const text = line.trim();
      return (!text.endsWith(':') && explicitHeader.test(text)) || explicitTerminator.test(text);
    });
    if (!hasExplicitBlocks) {
      lines = lines.flatMap(line => {
        const match = /^(\s*)wait\s+until\s+(.+?)(?:\s+timeout\s+(\d+(?:\.\d+)?)(?:\s*(?:s|sec|seconds?))?)?(?:\s+max\s+(\d+))?\s*(:)?\s*$/i.exec(line);
        if (match) {
          const indent = match[1];
          const cond = match[2];
          const timeoutSec = match[3] ? Number(match[3]) : null;
          const maxCnt = match[4] ? Number(match[4]) : (timeoutSec ? Math.min(100, Math.max(1, Math.round(timeoutSec / 0.1))) : 20);
          return [`${indent}repeat until ${cond} max ${maxCnt}:`, `${indent}    wait 0.1`];
        }
        return [line];
      });
    }
    if (hasExplicitBlocks) {
      const stack = [];
      const normalized = [];
      const legacyHeader = /^(?:if\s+.+|elseif\s+.+|for\s+.+?\s+times|for\s+[a-z_][a-z0-9_]*\s*=.+|repeat\s+.+|while\s+.+?\s+max\s+\d+|wait\s+until\s+.+?\s+max\s+\d+|switch\s+.+|case\s+.+|default)\s*:\s*$/i;
      const closers = new Map([
        ['endfor', ['for']],
        ['endwhile', ['while']],
        ['endrepeat', ['repeat', 'repeat-until']],
        ['endwaituntil', ['wait-until']],
        ['endif', ['if']],
        ['endprocedure', ['procedure']],
        ['endswitch', ['switch']],
        ['endwhen', ['when']],
        ['endevery', ['every']]
      ]);
      const blockDepth = () => {
        let depth = 0;
        for (const block of stack) {
          if (block.kind === 'case') depth = block.indentDepth;
          else if (block.kind === 'if') depth += block.chainDepth + 1;
          else if (block.kind !== 'switch') depth++;
        }
        return depth;
      };

      for (let index = 0; index < lines.length; index++) {
        const raw = lines[index];
        const text = raw.trim();
        if (!text || text.startsWith('#')) {
          normalized.push(raw);
          continue;
        }
        if (legacyHeader.test(text) || /^else\s*:\s*$/i.test(text)) {
          fail('Do not mix colon-and-indentation blocks with BASIC-style block terminators', index + 1, 1);
        }

        let match;
        if ((match = /^for\s+(.+?)\s+times$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}for ${match[1]} times:`);
          stack.push({ kind: 'for', line: index + 1 });
        } else if ((match = /^for\s+([a-z_][a-z0-9_]*)\s*=\s*(.+?)\s+to\s+(.+?)(?:\s+step\s+(.+))?$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}for ${match[1]} = ${match[2]} to ${match[3]}${match[4] === undefined ? '' : ` step ${match[4]}`}:`);
          stack.push({ kind: 'for', line: index + 1 });
        } else if ((match = /^repeat\s+until\s+(.+?)\s+max\s+(\d+)$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}repeat until ${match[1]} max ${match[2]}:`);
          stack.push({ kind: 'repeat-until', line: index + 1 });
        } else if ((match = /^while\s+(.+?)\s+max\s+(\d+)$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}while ${match[1]} max ${match[2]}:`);
          stack.push({ kind: 'while', line: index + 1 });
        } else if ((match = /^wait\s+until\s+(.+?)(?:\s+timeout\s+(\d+(?:\.\d+)?)(?:\s*(?:s|sec|seconds?))?)?(?:\s+max\s+(\d+))?$/i.exec(text))) {
          const timeoutSec = match[2] ? Number(match[2]) : null;
          const maxCnt = match[3] ? Number(match[3]) : (timeoutSec ? Math.min(100, Math.max(1, Math.round(timeoutSec / 0.1))) : 20);
          normalized.push(`${'    '.repeat(blockDepth())}repeat until ${match[1]} max ${maxCnt}:`);
          normalized.push(`${'    '.repeat(blockDepth() + 1)}wait 0.1`);
          stack.push({ kind: 'wait-until', line: index + 1 });
        } else if ((match = /^repeat\s+(.+)$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}repeat ${match[1]}:`);
          stack.push({ kind: 'repeat', line: index + 1 });
        } else if ((match = /^if\s+(.+?)\s+then$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}if ${match[1]}:`);
          stack.push({ kind: 'if', line: index + 1, hasElse: false, chainDepth: 0 });
        } else if ((match = /^elseif\s+(.+?)\s+then$/i.exec(text))) {
          const current = stack[stack.length - 1];
          if (!current || current.kind !== 'if') fail('ElseIf must be inside an open If block', index + 1, 1);
          if (current.hasElse) fail('ElseIf cannot follow Else in an If block', index + 1, 1);
          normalized.push(`${'    '.repeat(blockDepth() - 1)}else:`);
          normalized.push(`${'    '.repeat(blockDepth())}if ${match[1]}:`);
          current.chainDepth++;
        } else if ((match = /^(?:procedure|def)\s+([a-z_][a-z0-9_]*)(?:\s*\((.*?)\))?$/i.exec(text))) {
          if (stack.length) fail('Procedure definitions must be top-level blocks', index + 1, 1);
          const params = match[2] !== undefined ? `(${match[2].trim()})` : '';
          normalized.push(`procedure ${match[1]}${params}:`);
          stack.push({ kind: 'procedure', line: index + 1 });
        } else if ((match = /^switch\s+(.+)$/i.exec(text))) {
          stack.push({
            kind: 'switch',
            expression: match[1],
            line: index + 1,
            caseRanges: [],
            caseCount: 0,
            hasCase: false,
            hasDefault: false,
            caseDepth: blockDepth()
          });
        } else if ((match = /^case\s+(.+)$/i.exec(text))) {
          if (stack[stack.length - 1] && stack[stack.length - 1].kind === 'case') stack.pop();
          const current = stack[stack.length - 1];
          if (!current || current.kind !== 'switch') fail('Case must be inside a Switch block', index + 1, 1);
          if (current.hasDefault) fail('Case cannot follow Default in a Switch block', index + 1, 1);
          const caseExpressions = match[1].split(',').map(value => value.trim());
          if (caseExpressions.some(value => value.length === 0)) {
            fail('Case needs a numeric value on each side of a comma', index + 1, 1);
          }
          const caseConditions = caseExpressions.map(expression => {
            if (/^to\b/i.test(expression) || /\bto\s*$/i.test(expression)) {
              fail('Case values and range endpoints must be known numeric constants', index + 1, 1);
            }
            const range = /^(.+?)\s+to\s+(.+)$/i.exec(expression);
            const first = evaluateExpression(range ? range[1] : expression, index + 1, constants, raw);
            const last = range ? evaluateExpression(range[2], index + 1, constants, raw) : first;
            if (first === null || last === null || !Number.isFinite(first) || !Number.isFinite(last)) {
              fail('Case values and range endpoints must be known numeric constants', index + 1, 1);
            }
            if (first > last) fail('Case ranges must be ascending', index + 1, 1);
            if (current.caseRanges.some(existing => first <= existing.last && last >= existing.first)) {
              fail(`Duplicate Case value or overlapping Case range "${first} To ${last}"`, index + 1, 1);
            }
            current.caseRanges.push({ first, last });
            return range
              ? `(${current.expression} >= ${first} and ${current.expression} <= ${last})`
              : `${current.expression} == ${first}`;
          });
          const previousCaseCount = current.caseCount;
          current.caseCount++;
          const caseCondition = caseConditions.join(' or ');
          if (current.hasCase) {
            normalized.push(`${'    '.repeat(current.caseDepth + previousCaseCount - 1)}else:`);
            normalized.push(`${'    '.repeat(current.caseDepth + previousCaseCount)}if ${caseCondition}:`);
          } else {
            normalized.push(`${'    '.repeat(current.caseDepth)}if ${caseCondition}:`);
          }
          current.hasCase = true;
          stack.push({ kind: 'case', line: index + 1, indentDepth: current.caseDepth + previousCaseCount + 1 });
        } else if (/^default$/i.test(text)) {
          if (stack[stack.length - 1] && stack[stack.length - 1].kind === 'case') stack.pop();
          const current = stack[stack.length - 1];
          if (!current || current.kind !== 'switch') fail('Default must be inside a Switch block', index + 1, 1);
          if (current.hasDefault) fail('A Switch block may contain only one Default', index + 1, 1);
          if (!current.hasCase) fail('Switch needs at least one Case before Default', index + 1, 1);
          current.hasDefault = true;
          normalized.push(`${'    '.repeat(current.caseDepth + current.caseCount - 1)}else:`);
          stack.push({ kind: 'case', line: index + 1, isDefault: true, indentDepth: current.caseDepth + current.caseCount });
        } else if ((match = /^(?:when|on)\s+started$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}when started:`);
          stack.push({ kind: 'when', line: index + 1 });
        } else if ((match = /^(?:when|on)\s+button\s*\(\s*(\d+)\s*\)\s+(pressed|released)$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}when button(${match[1]}) ${match[2].toLowerCase()}:`);
          stack.push({ kind: 'when', line: index + 1 });
        } else if ((match = /^(?:when|on)\s+distance\s*\(\s*(\d+)\s*\)\s*(<|<=|>|>=)\s*(\d+(?:\.\d+)?)$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}when distance(${match[1]}) ${match[2]} ${match[3]}:`);
          stack.push({ kind: 'when', line: index + 1 });
        } else if ((match = /^(?:when|on)\s+(?:sound|mic\(\))\s*(?:>|>=)\s*(\d+(?:\.\d+)?)$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}when sound > ${match[1]}:`);
          stack.push({ kind: 'when', line: index + 1 });
        } else if ((match = /^(?:when|on)\s+timer\s*(?:>|>=)\s*(\d+(?:\.\d+)?)$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}when timer > ${match[1]}:`);
          stack.push({ kind: 'when', line: index + 1 });
        } else if ((match = /^every\s+(\d+(?:\.\d+)?)(?:\s*(?:seconds?|s))?$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}every ${match[1]} seconds:`);
          stack.push({ kind: 'every', line: index + 1 });
        } else if (/^else$/i.test(text)) {
          const current = stack[stack.length - 1];
          if (!current || current.kind !== 'if') fail('Else must be inside an open If block', index + 1, 1);
          if (current.hasElse) fail('An If block may contain only one Else', index + 1, 1);
          current.hasElse = true;
          normalized.push(`${'    '.repeat(blockDepth() - 1)}else:`);
        } else if ((match = /^(endfor|endwhile|endrepeat|endwaituntil|endif|endprocedure|endswitch|endwhen|endevery)$/i.exec(text))) {
          const closer = match[1].toLowerCase();
          if (closer === 'endswitch' && stack[stack.length - 1] && stack[stack.length - 1].kind === 'case') {
            stack.pop();
          }
          const current = stack[stack.length - 1];
          const validKinds = closers.get(closer);
          if (!current) fail(`${match[1]} has no matching open block`, index + 1, 1);
          if (!validKinds.includes(current.kind)) {
            const expected = current.kind === 'repeat-until' ? 'EndRepeat' : current.kind === 'wait-until' ? 'EndWaitUntil' : current.kind === 'switch' || current.kind === 'case' ? 'EndSwitch' : current.kind === 'when' ? 'EndWhen' : current.kind === 'every' ? 'EndEvery' : `End${current.kind[0].toUpperCase()}${current.kind.slice(1)}`;
            fail(`${match[1]} cannot close this block; expected ${expected}`, index + 1, 1);
          }
          if (current.kind === 'switch' && !current.hasCase) fail('Switch needs at least one Case', current.line, 1);
          stack.pop();
          normalized.push('');
        } else if ((match = /^wait\s+until\s+(.+?)\s+max\s+(\d+)\s*:$/i.exec(text))) {
          normalized.push(`${'    '.repeat(blockDepth())}repeat until ${match[1]} max ${match[2]}:`);
          normalized.push(`${'    '.repeat(blockDepth() + 1)}wait 0.1`);
        } else {
          normalized.push(`${'    '.repeat(blockDepth())}${text}`);
        }
      }

      if (stack.length) {
        const open = stack[stack.length - 1];
        const expected = open.kind === 'repeat-until' ? 'EndRepeat' : open.kind === 'wait-until' ? 'EndWaitUntil' : open.kind === 'switch' || open.kind === 'case' ? 'EndSwitch' : `End${open.kind[0].toUpperCase()}${open.kind.slice(1)}`;
        fail(`Block opened here needs ${expected}`, lines.length, 1);
      }
      lines = normalized;
    }
    let instructionCount = 0;
    const variables = new Map();
    for (const [arrName, array] of arrays.entries()) {
      const isDyn = dynamicallyWrittenArrays.has(arrName);
      for (const slot of array.slots) variables.set(slot, isDyn ? null : undefined);
    }
    const procedureSources = [];
    const procedures = [];
    const threadSources = [];
    const threads = [];

    function countInstruction(line) {
      instructionCount++;
      if (instructionCount > 250) fail('Programs are limited to 250 instructions', line);
    }

    function replaceVariables(values) {
      variables.clear();
      for (const [name, value] of values) variables.set(name, value);
    }

    function splitArguments(argStr) {
      const parts = [];
      let depth = 0;
      let inQuote = false;
      let quoteChar = '';
      let current = '';
      for (let i = 0; i < argStr.length; i++) {
        const ch = argStr[i];
        if (ch === '"' || ch === "'") {
          if (!inQuote) {
            inQuote = true;
            quoteChar = ch;
          } else if (ch === quoteChar) {
            inQuote = false;
          }
          current += ch;
        } else if (!inQuote && (ch === '(' || ch === '[')) {
          depth++;
          current += ch;
        } else if (!inQuote && (ch === ')' || ch === ']')) {
          depth--;
          current += ch;
        } else if (!inQuote && depth === 0 && ch === ',') {
          if (current.trim()) parts.push(current.trim());
          current = '';
        } else {
          current += ch;
        }
      }
      if (current.trim()) parts.push(current.trim());
      return parts;
    }

    function parseBlock(start, indent, depth, allowAssignments = false, assignmentError = 'Variable assignments inside loops require a counted for loop') {
      if (depth > 8) fail('Control blocks may be nested at most 8 levels', start + 1, indent + 1);
      const body = [];
      let index = start;

      while (index < lines.length) {
        const raw = lines[index];
        if (!raw.trim() || raw.trimStart().startsWith('#')) {
          index++;
          continue;
        }
        if (raw.includes('\t')) fail('Use spaces, not tabs, for indentation', index + 1, raw.indexOf('\t') + 1);
        const leading = raw.length - raw.trimStart().length;
        if (leading < indent) break;
        if (leading > indent) {
          const message = indent === 0
            ? 'Unexpected indentation; top-level commands start at column 1'
            : 'Unexpected indentation; indent loop bodies by exactly 4 spaces';
          fail(message, index + 1, indent + 1);
        }
        if (/^else\s*:$/.test(raw.trim())) break;
        const text = raw.trim();
        const add = (node) => {
          countInstruction(index + 1);
          body.push(node);
        };
        let match;

        if (indent === 0 && (match = /^(?:procedure|def)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\((.*?)\))?\s*:\s*$/i.exec(text))) {
          const name = match[1];
          if (name.length > 32) fail('Procedure names must be 32 characters or fewer', index + 1);
          const rawParams = match[2];
          const params = rawParams ? rawParams.split(',').map(s => s.trim()).filter(Boolean) : [];
          for (const param of params) {
            if (!/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(param)) {
              fail(`Parameter "${param}" must start with a letter/underscore and contain at most 32 letters, digits, or underscores`, index + 1);
            }
          }
          const key = name.toLowerCase();
          if (procedureSources.some(procedure => procedure.key === key)) {
            fail(`Procedure "${name}" is already defined`, index + 1);
          }
          const bodyStart = index + 1;
          let bodyEnd = bodyStart;
          while (bodyEnd < lines.length) {
            const candidate = lines[bodyEnd];
            if (!candidate.trim() || candidate.trimStart().startsWith('#')) {
              bodyEnd++;
              continue;
            }
            if (candidate.length - candidate.trimStart().length === 0) break;
            bodyEnd++;
          }
          procedureSources.push({ name, key, params, line: index + 1, bodyStart, bodyEnd });
          index = bodyEnd;
          continue;
        } else if (indent === 0 && (match = /^thread\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*$/i.exec(text))) {
          const name = match[1];
          if (name.length > 32) fail('Thread names must be 32 characters or fewer', index + 1);
          const key = name.toLowerCase();
          if (threadSources.some(thread => thread.key === key)) {
            fail(`Thread "${name}" is already defined`, index + 1);
          }
          if (threadSources.length + 1 > 16) {
            fail('The controller supports at most 16 threads', index + 1);
          }
          const bodyStart = index + 1;
          let bodyEnd = bodyStart;
          while (bodyEnd < lines.length) {
            const candidate = lines[bodyEnd];
            if (!candidate.trim() || candidate.trimStart().startsWith('#')) {
              bodyEnd++;
              continue;
            }
            if (candidate.length - candidate.trimStart().length === 0) break;
            bodyEnd++;
          }
          threadSources.push({ name, key, line: index + 1, bodyStart, bodyEnd });
          index = bodyEnd;
          continue;
        } else if (indent === 0 && (match = /^(?:when|on)\s+started\s*:\s*$/i.exec(text))) {
          const bodyStart = index + 1;
          let bodyEnd = bodyStart;
          while (bodyEnd < lines.length) {
            const candidate = lines[bodyEnd];
            if (!candidate.trim() || candidate.trimStart().startsWith('#')) {
              bodyEnd++;
              continue;
            }
            if (candidate.length - candidate.trimStart().length === 0) break;
            bodyEnd++;
          }
          const startedParsed = parseBlock(bodyStart, 4, depth + 1, allowAssignments, assignmentError);
          for (const cmd of startedParsed.body) {
            add(cmd);
          }
          index = bodyEnd;
          continue;
        } else if (indent === 0 && (match = /^(?:when|on)\s+button\s*\(\s*(\d+)\s*\)\s+(pressed|released)\s*:\s*$/i.exec(text))) {
          const port = parseInt(match[1], 10);
          const event = match[2].toLowerCase();
          const name = `when_btn_${port}_${event}_${threadSources.length + 1}`;
          const key = name.toLowerCase();
          if (threadSources.length + 1 > 16) {
            fail('The controller supports at most 16 threads', index + 1);
          }
          const bodyStart = index + 1;
          let bodyEnd = bodyStart;
          while (bodyEnd < lines.length) {
            const candidate = lines[bodyEnd];
            if (!candidate.trim() || candidate.trimStart().startsWith('#')) {
              bodyEnd++;
              continue;
            }
            if (candidate.length - candidate.trimStart().length === 0) break;
            bodyEnd++;
          }
          threadSources.push({
            name,
            key,
            line: index + 1,
            bodyStart,
            bodyEnd,
            eventHandler: { type: 'button', port, pressed: event === 'pressed' }
          });
          index = bodyEnd;
          continue;
        } else if (indent === 0 && (match = /^(?:when|on)\s+distance\s*\(\s*(\d+)\s*\)\s*(<|<=|>|>=)\s*(\d+(?:\.\d+)?)\s*:\s*$/i.exec(text))) {
          const port = parseInt(match[1], 10);
          const op = match[2];
          const threshold = match[3];
          const name = `when_dist_${port}_${threadSources.length + 1}`;
          const key = name.toLowerCase();
          if (threadSources.length + 1 > 16) {
            fail('The controller supports at most 16 threads', index + 1);
          }
          const bodyStart = index + 1;
          let bodyEnd = bodyStart;
          while (bodyEnd < lines.length) {
            const candidate = lines[bodyEnd];
            if (!candidate.trim() || candidate.trimStart().startsWith('#')) {
              bodyEnd++;
              continue;
            }
            if (candidate.length - candidate.trimStart().length === 0) break;
            bodyEnd++;
          }
          threadSources.push({
            name,
            key,
            line: index + 1,
            bodyStart,
            bodyEnd,
            eventHandler: { type: 'distance', port, op, threshold }
          });
          index = bodyEnd;
          continue;
        } else if (indent === 0 && (match = /^(?:when|on)\s+(?:sound|mic\(\))\s*(?:>|>=)\s*(\d+(?:\.\d+)?)\s*:\s*$/i.exec(text))) {
          const threshold = parseFloat(match[1]);
          const name = `when_sound_${threadSources.length + 1}`;
          const key = name.toLowerCase();
          if (threadSources.length + 1 > 16) {
            fail('The controller supports at most 16 threads', index + 1);
          }
          const bodyStart = index + 1;
          let bodyEnd = bodyStart;
          while (bodyEnd < lines.length) {
            const candidate = lines[bodyEnd];
            if (!candidate.trim() || candidate.trimStart().startsWith('#')) {
              bodyEnd++;
              continue;
            }
            if (candidate.length - candidate.trimStart().length === 0) break;
            bodyEnd++;
          }
          threadSources.push({
            name,
            key,
            line: index + 1,
            bodyStart,
            bodyEnd,
            eventHandler: { type: 'sound', threshold }
          });
          index = bodyEnd;
          continue;
        } else if (indent === 0 && (match = /^(?:when|on)\s+timer\s*(?:>|>=)\s*(\d+(?:\.\d+)?)\s*:\s*$/i.exec(text))) {
          const seconds = parseFloat(match[1]);
          const name = `when_timer_${threadSources.length + 1}`;
          const key = name.toLowerCase();
          if (threadSources.length + 1 > 16) {
            fail('The controller supports at most 16 threads', index + 1);
          }
          const bodyStart = index + 1;
          let bodyEnd = bodyStart;
          while (bodyEnd < lines.length) {
            const candidate = lines[bodyEnd];
            if (!candidate.trim() || candidate.trimStart().startsWith('#')) {
              bodyEnd++;
              continue;
            }
            if (candidate.length - candidate.trimStart().length === 0) break;
            bodyEnd++;
          }
          threadSources.push({
            name,
            key,
            line: index + 1,
            bodyStart,
            bodyEnd,
            eventHandler: { type: 'timer', seconds }
          });
          index = bodyEnd;
          continue;
        } else if (indent === 0 && (match = /^every\s+(\d+(?:\.\d+)?)(?:\s*(?:seconds?|s))?\s*:\s*$/i.exec(text))) {
          const seconds = parseFloat(match[1]);
          const name = `every_timer_${threadSources.length + 1}`;
          const key = name.toLowerCase();
          if (threadSources.length + 1 > 16) {
            fail('The controller supports at most 16 threads', index + 1);
          }
          const bodyStart = index + 1;
          let bodyEnd = bodyStart;
          while (bodyEnd < lines.length) {
            const candidate = lines[bodyEnd];
            if (!candidate.trim() || candidate.trimStart().startsWith('#')) {
              bodyEnd++;
              continue;
            }
            if (candidate.length - candidate.trimStart().length === 0) break;
            bodyEnd++;
          }
          threadSources.push({
            name,
            key,
            line: index + 1,
            bodyStart,
            bodyEnd,
            eventHandler: { type: 'every', seconds }
          });
          index = bodyEnd;
          continue;
        } else if ((() => {
          let callMatch;
          let isCall = false;
          let callName = '';
          let callArgsRaw = '';
          let callTimesRaw = '';
          if ((callMatch = /^call\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\((.*?)\))?(?:\s+times\s+(.+))?$/i.exec(text))) {
            isCall = true;
            callName = callMatch[1];
            callArgsRaw = callMatch[2] || '';
            callTimesRaw = callMatch[3] || '';
          } else if ((callMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s*\((.*?)\)(?:\s+times\s+(.+))?$/i.exec(text))) {
            const firstWord = callMatch[1].toLowerCase();
            const reservedWords = new Set([
              'if', 'while', 'for', 'repeat', 'wait', 'switch', 'case', 'output', 'motor', 'motors',
              'stop', 'sensor', 'button', 'light', 'color', 'display', 'image', 'images', 'sound', 'note', 'tone', 'synth', 'melody', 'cue', 'say', 'speak',
              'abs', 'min', 'max', 'clamp', 'sin', 'cos', 'sqrt', 'log2', 'pow', 'timer', 'drive', 'turn', 'set', 'let', 'const'
            ]);
            if (!reservedWords.has(firstWord)) {
              isCall = true;
              callName = callMatch[1];
              callArgsRaw = callMatch[2] || '';
              callTimesRaw = callMatch[3] || '';
            }
          }
          if (isCall) {
            match = [text, callName, callArgsRaw, callTimesRaw];
            return true;
          }
          return false;
        })()) {
          const name = match[1];
          const rawArgs = match[2];
          const timesExpression = match[3] ? normalizeExpression(match[3]) : '1';
          const times = evaluateExpression(timesExpression, index + 1, variables, raw);
          if (!Number.isInteger(times) || times < 1 || times > 100) {
            fail('Procedure call count must be a whole number from 1 to 100 and known before the call', index + 1, raw.indexOf(timesExpression) + 1);
          }
          if (rawArgs) {
            const argList = splitArguments(rawArgs);
            const procDef = procedureSources.find(p => p.key === name.toLowerCase());
            for (let aIdx = 0; aIdx < argList.length; aIdx++) {
              const argStr = argList[aIdx];
              let pName = '';
              let valExpr = '';
              const eqIdx = argStr.indexOf('=');
              if (eqIdx !== -1 && !/["']/.test(argStr.substring(0, eqIdx))) {
                pName = argStr.substring(0, eqIdx).trim().toLowerCase();
                valExpr = normalizeExpression(argStr.substring(eqIdx + 1).trim());
              } else if (procDef && procDef.params && procDef.params[aIdx]) {
                pName = procDef.params[aIdx].toLowerCase();
                valExpr = normalizeExpression(argStr.trim());
              } else {
                fail(`Cannot match argument "${argStr}" to parameter for procedure "${name}"`, index + 1);
              }
              const val = evaluateExpression(valExpr, index + 1, variables, raw);
              variables.set(pName, val);
              add({ type: 'variable-set', name: pName, expression: valExpr });
            }
          }
          for (const variable of variables.keys()) {
            if (variables.get(variable) !== undefined) variables.set(variable, null);
          }
          add({ type: 'procedure-call', name, times, timesExpression });
        } else if ((match = /^(?:set|let)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/i.exec(text))) {
          if (!allowAssignments) fail(assignmentError, index + 1);
          const name = match[1].toLowerCase();
          if (arrays.has(name)) fail(`"${match[1]}" is an array; assign to an element such as ${match[1]}[0]`, index + 1);
          if (name.length > 32) fail('Variable names must be 32 characters or fewer', index + 1);
          const expression = normalizeExpression(match[2]);
          const value = evaluateExpression(expression, index + 1, variables, raw);
          const trigMatch = /^(sin|cos)\s*\(\s*(.+)\s*\)$/i.exec(expression);
          if (trigMatch) {
            const fnName = trigMatch[1].toLowerCase();
            const argExpr = trigMatch[2].trim();
            if (!/[A-Za-z_]/.test(argExpr) && value !== null) {
              variables.set(name, value);
              add({ type: 'variable-set', name, expression: String(value) });
            } else {
              variables.set(name, null);
              const lutAngles = [0, 30, 45, 60, 90, 120, 150, 180, 270];
              const buildTrigTree = (lowIdx, highIdx) => {
                if (lowIdx === highIdx) {
                  const deg = lutAngles[lowIdx];
                  const rad = (deg * Math.PI) / 180;
                  const trigVal = Math.round((fnName === 'sin' ? Math.sin(rad) : Math.cos(rad)) * 10000) / 10000;
                  const cleanVal = Object.is(trigVal, -0) ? 0 : trigVal;
                  return [{ type: 'variable-set', name, expression: String(cleanVal) }];
                }
                const midIdx = Math.floor((lowIdx + highIdx) / 2);
                const threshold = Math.round((lutAngles[midIdx] + lutAngles[midIdx + 1]) / 2);
                return [{
                  type: 'runtime-if-variable',
                  leftExpression: argExpr,
                  operator: '<=',
                  rightExpression: String(threshold),
                  thenBody: buildTrigTree(lowIdx, midIdx),
                  elseBody: buildTrigTree(midIdx + 1, highIdx)
                }];
              };
              add(buildTrigTree(0, lutAngles.length - 1)[0]);
            }
          } else {
            variables.set(name, value);
            add({ type: 'variable-set', name, expression });
          }
        } else if ((match = /^motors\s+([A-D])\s+(forward|reverse)\s+(.+?)\s+and\s+([A-D])\s+(forward|reverse)\s+(.+?)(?:\s+for\s+(.+?)\s+rotations?)?$/i.exec(text))) {
          const firstMotor = match[1].toUpperCase();
          const secondMotor = match[4].toUpperCase();
          if (firstMotor === secondMotor) fail('A coordinated motor command must use two different motor ports', index + 1);
          const firstSpeed = evaluateExpression(match[3], index + 1, variables, raw);
          const secondSpeed = evaluateExpression(match[6], index + 1, variables, raw);
          for (const [speed, expression] of [[firstSpeed, match[3]], [secondSpeed, match[6]]]) {
            if (speed !== null && (!Number.isInteger(speed) || speed < 1 || speed > 100)) {
              fail('Motor power must be a whole number from 1 to 100', index + 1, raw.indexOf(expression) + 1);
            }
          }
          const motors = [
            {
              motor: firstMotor,
              direction: match[2].toLowerCase() === 'forward' ? 'fwd' : 'rev',
              speed: firstSpeed,
              ...(/[A-Za-z_]/.test(match[3]) ? { speedExpression: normalizeExpression(match[3]) } : {})
            },
            {
              motor: secondMotor,
              direction: match[5].toLowerCase() === 'forward' ? 'fwd' : 'rev',
              speed: secondSpeed,
              ...(/[A-Za-z_]/.test(match[6]) ? { speedExpression: normalizeExpression(match[6]) } : {})
            }
          ];
          const rotationsExpression = match[7] ? normalizeExpression(match[7]) : null;
          const rotations = rotationsExpression
            ? evaluateExpression(rotationsExpression, index + 1, variables, raw)
            : null;
          if (rotations !== null && (rotations < 0.1 || rotations > 1000)) {
            fail('Rotations must be from 0.1 to 1000', index + 1, raw.indexOf(match[7]) + 1);
          }
          add({
            type: 'motor-pair',
            motors,
            action: rotationsExpression ? 'rotations' : 'indefinite',
            ...(rotationsExpression ? { rotations, ...(/[A-Za-z_]/.test(rotationsExpression) ? { rotationsExpression } : {}) } : {})
          });
        } else if ((match = /^motor\s+([A-D])\s+(forward|reverse)\s+rotations?\s+(.+)\s+at\s+(.+)$/i.exec(text))) {
          const rotations = evaluateExpression(match[3], index + 1, variables, raw);
          const speed = evaluateExpression(match[4], index + 1, variables, raw);
          if (rotations < 0.1 || rotations > 1000) fail('Rotations must be from 0.1 to 1000', index + 1, raw.indexOf(match[3]) + 1);
          if (speed !== null && (!Number.isInteger(speed) || speed < 1 || speed > 100)) fail('Motor power must be a whole number from 1 to 100', index + 1, raw.lastIndexOf(match[4]) + 1);
          add({
            type: 'rotations',
            motor: match[1].toUpperCase(),
            direction: match[2].toLowerCase() === 'forward' ? 'fwd' : 'rev',
            rotations,
            speed,
            ...(/[A-Za-z_]/.test(match[3]) ? { rotationsExpression: normalizeExpression(match[3]) } : {}),
            ...(/[A-Za-z_]/.test(match[4]) ? { speedExpression: normalizeExpression(match[4]) } : {})
          });
        } else if ((match = /^drivetrain\s+(.+)$/i.exec(text))) {
          const rawArgs = match[1].trim();
          let left = 'A';
          let right = 'B';
          let wheelDiameter = 54;
          let trackWidth = 135;
          const tokens = rawArgs.match(/[A-Za-z_]+=[^\s,]+|[^\s,]+/g) || [];
          const hasKw = tokens.some(t => t.includes('='));
          if (hasKw) {
            for (const tok of tokens) {
              if (tok.includes('=')) {
                const eqIdx = tok.indexOf('=');
                const k = tok.substring(0, eqIdx).trim().toLowerCase();
                const v = tok.substring(eqIdx + 1).trim();
                if (k === 'left' || k === 'l') left = v.toUpperCase();
                else if (k === 'right' || k === 'r') right = v.toUpperCase();
                else if (k === 'wheel_diameter' || k === 'wheel_dia' || k === 'wheel' || k === 'dia') wheelDiameter = parseFloat(v);
                else if (k === 'track_width' || k === 'track' || k === 'width') trackWidth = parseFloat(v);
              }
            }
          } else if (tokens.length > 0) {
            if (tokens.length >= 2) {
              left = tokens[0].trim().toUpperCase();
              right = tokens[1].trim().toUpperCase();
            }
            if (tokens.length >= 3) wheelDiameter = parseFloat(tokens[2].trim());
            if (tokens.length >= 4) trackWidth = parseFloat(tokens[3].trim());
          }
          add({
            type: 'drivetrain-config',
            left,
            right,
            wheelDiameter,
            trackWidth
          });
        } else if ((match = /^drive\s+(forward|reverse|fwd|rev)\s+(.+?)(?:\s*(cm|mm|inches|in))?(?:\s+at\s+(.+?))?$/i.exec(text))) {
          const dir = match[1].toLowerCase().startsWith('f') ? 'forward' : 'reverse';
          const distance = evaluateExpression(match[2], index + 1, variables, raw);
          if (distance !== null && (distance < 0.1 || distance > 10000)) fail('Drive distance must be from 0.1 to 10000', index + 1, raw.indexOf(match[2]) + 1);
          let unit = (match[3] || 'cm').toLowerCase();
          if (unit === 'in') unit = 'inches';
          const speed = match[4] ? evaluateExpression(match[4], index + 1, variables, raw) : 40;
          if (speed !== null && (!Number.isInteger(speed) || speed < 1 || speed > 100)) fail('Motor power must be a whole number from 1 to 100', index + 1, raw.indexOf(match[4]) + 1);
          add({
            type: 'drive-distance',
            direction: dir,
            distance: distance !== null ? distance : 20,
            unit,
            speed: speed !== null ? speed : 40,
            ...(/[A-Za-z_]/.test(match[2]) ? { distanceExpression: normalizeExpression(match[2]) } : {}),
            ...(match[4] && /[A-Za-z_]/.test(match[4]) ? { speedExpression: normalizeExpression(match[4]) } : {})
          });
        } else if ((match = /^turn\s+(left|right)\s+(.+?)(?:\s*(?:deg|degrees?))?(?:\s+at\s+(.+?))?$/i.exec(text))) {
          const dir = match[1].toLowerCase();
          const degrees = evaluateExpression(match[2], index + 1, variables, raw);
          if (degrees !== null && (degrees < 0.1 || degrees > 3600)) fail('Turn degrees must be from 0.1 to 3600', index + 1, raw.indexOf(match[2]) + 1);
          const speed = match[3] ? evaluateExpression(match[3], index + 1, variables, raw) : 35;
          if (speed !== null && (!Number.isInteger(speed) || speed < 1 || speed > 100)) fail('Motor power must be a whole number from 1 to 100', index + 1, raw.indexOf(match[3]) + 1);
          add({
            type: 'turn-degrees',
            direction: dir,
            degrees: degrees !== null ? degrees : 90,
            speed: speed !== null ? speed : 35,
            ...(/[A-Za-z_]/.test(match[2]) ? { degreesExpression: normalizeExpression(match[2]) } : {}),
            ...(match[3] && /[A-Za-z_]/.test(match[3]) ? { speedExpression: normalizeExpression(match[3]) } : {})
          });
        } else if ((match = /^navigate(?:\s+to)?\s+x\s+(.+?)\s+y\s+(.+?)(?:\s*(?:cm)?)?(?:\s+at\s+(.+?))?$/i.exec(text))) {
          const x = evaluateExpression(match[1], index + 1, variables, raw);
          if (x !== null && (x < -10000 || x > 10000)) fail('X coordinate must be from -10000 to 10000', index + 1, raw.indexOf(match[1]) + 1);
          const y = evaluateExpression(match[2], index + 1, variables, raw);
          if (y !== null && (y < -10000 || y > 10000)) fail('Y coordinate must be from -10000 to 10000', index + 1, raw.indexOf(match[2]) + 1);
          const speed = match[3] ? evaluateExpression(match[3], index + 1, variables, raw) : 40;
          if (speed !== null && (!Number.isInteger(speed) || speed < 1 || speed > 100)) fail('Motor power must be a whole number from 1 to 100', index + 1, raw.lastIndexOf(match[3]) + 1);
          add({
            type: 'navigate-waypoint',
            x: x !== null ? x : 50,
            y: y !== null ? y : 30,
            speed: speed !== null ? speed : 40,
            ...(/[A-Za-z_]/.test(match[1]) ? { xExpression: normalizeExpression(match[1]) } : {}),
            ...(/[A-Za-z_]/.test(match[2]) ? { yExpression: normalizeExpression(match[2]) } : {}),
            ...(match[3] && /[A-Za-z_]/.test(match[3]) ? { speedExpression: normalizeExpression(match[3]) } : {})
          });
        } else if ((match = /^motor\s+([A-D])\s+(forward|reverse)\s+(.+)$/i.exec(text))) {
          const speed = evaluateExpression(match[3], index + 1, variables, raw);
          if (speed !== null && (!Number.isInteger(speed) || speed < 1 || speed > 100)) fail('Motor power must be a whole number from 1 to 100', index + 1, raw.indexOf(match[3]) + 1);
          add({
            type: 'motor',
            motor: match[1].toUpperCase(),
            direction: match[2].toLowerCase() === 'forward' ? 'fwd' : 'rev',
            speed,
            ...(/[A-Za-z_]/.test(match[3]) ? { speedExpression: normalizeExpression(match[3]) } : {})
          });
        } else if ((match = /^(?:wait\s+for\s+thread|wait\s+for|join\s+thread|join)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+timeout\s+(\d+(?:\.\d+)?)(?:\s*(?:s|sec|seconds?))?)?$/i.exec(text)) && !/^(?:seconds?|secs?|ms)$/i.test(match[1])) {
          add({ type: 'thread-join', name: match[1], timeout: match[2] ? parseFloat(match[2]) : null });
        } else if ((match = /^wait\s+(.+)$/i.exec(text))) {
          const seconds = evaluateExpression(match[1], index + 1, variables, raw);
          if (seconds !== null && seconds > 60) fail('Wait duration must be from 0 to 60 seconds', index + 1, raw.indexOf(match[1]) + 1);
          if (seconds !== null && seconds < 0) fail('Wait duration cannot be negative', index + 1, raw.indexOf(match[1]) + 1);
          add({
            type: 'wait',
            seconds,
            ...(/[A-Za-z_]/.test(match[1]) ? { secondsExpression: normalizeExpression(match[1]) } : {})
          });
        } else if (/^stop\s+all\s+threads$/i.test(text)) {
          add({ type: 'stop-all-threads' });
        } else if (/^stop\s+thread$/i.test(text)) {
          add({ type: 'stop-thread' });
        } else if (/^stop\s+sound$/i.test(text)) {
          add({ type: 'sound-stop' });
        } else if ((match = /^(?:play\s+)?sound\s+(\d+)(?:\s+(wait|once|loop))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
          const soundId = Number(match[1]);
          if (soundId < 0 || soundId > 255) fail('Sound ID must be from 0 to 255', index + 1);
          const mode = (match[2] || 'wait').toLowerCase();
          const action = mode === 'once' ? 0 : mode === 'loop' ? 2 : 1;
          const volume = match[3] !== undefined ? Number(match[3]) : 100;
          if (volume < 0 || volume > 100) fail('Sound volume must be from 0 to 100 percent', index + 1);
          add({ type: 'sound-output', soundId, action, volume });
        } else if ((match = /^(?:play\s+)?note\s+([A-G][b#]?[0-8])(?:\s*\([^)]*\))?(?:\s+(?:for\s+(.+?)|(?!at\b)(\d+(?:\.\d+)?|[a-z_][a-z0-9_]*))(?:\s*(?:s|sec|seconds?))?)?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
          const note = match[1].toUpperCase();
          const durationRaw = match[2] !== undefined ? match[2] : match[3];
          const duration = durationRaw ? evaluateExpression(durationRaw, index + 1, variables, raw) : 0.5;
          if (duration !== null && (duration < 0.05 || duration > 60)) fail('Note duration must be from 0.05 to 60 seconds', index + 1, raw.indexOf(durationRaw) + 1);
          const volume = match[4] !== undefined ? Number(match[4]) : 100;
          if (volume < 0 || volume > 100) fail('Note volume must be from 0 to 100 percent', index + 1);
          add({
            type: 'play-note',
            note,
            duration: duration !== null ? duration : 0.5,
            volume
          });
        } else if ((match = /^(?:play\s+)?(?:synth|effect)\s+([A-Za-z0-9_]+)(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
          const effect = match[1].toLowerCase();
          const volume = match[2] !== undefined ? Number(match[2]) : 100;
          if (volume < 0 || volume > 100) fail('Synth volume must be from 0 to 100 percent', index + 1);
          add({
            type: 'play-synth',
            effect,
            volume
          });
        } else if ((match = /^(?:play\s+)?tone\s+(?:(.+?)(?:\s*Hz)?\s+for\s+(.+?)|(\d+(?:\.\d+)?|[a-z_][a-z0-9_]*)(?:\s*Hz)?\s+(\d+(?:\.\d+)?|[a-z_][a-z0-9_]*))(?:\s*(?:s|sec|seconds?))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
          const freqRaw = match[1] !== undefined ? match[1] : match[3];
          const durRaw = match[2] !== undefined ? match[2] : match[4];
          const freq = evaluateExpression(freqRaw, index + 1, variables, raw);
          if (freq !== null && (freq < 20 || freq > 20000)) fail('Tone frequency must be from 20 to 20000 Hz', index + 1, raw.indexOf(freqRaw) + 1);
          const dur = evaluateExpression(durRaw, index + 1, variables, raw);
          if (dur !== null && (dur < 0.05 || dur > 60)) fail('Tone duration must be from 0.05 to 60 seconds', index + 1, raw.indexOf(durRaw) + 1);
          const volume = match[5] !== undefined ? Number(match[5]) : 100;
          if (volume < 0 || volume > 100) fail('Tone volume must be from 0 to 100 percent', index + 1);
          add({
            type: 'tone',
            frequency: freq !== null ? freq : 440,
            duration: dur !== null ? dur : 0.5,
            volume
          });
        } else if ((match = /^(?:play\s+)?melody\s+(?:"(.*?)"|([A-Za-z0-9_]+))(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
          const melody = match[1] !== undefined ? match[1] : match[2];
          const volume = match[3] !== undefined ? Number(match[3]) : 100;
          if (volume < 0 || volume > 100) fail('Melody volume must be from 0 to 100 percent', index + 1);
          add({
            type: 'play-melody',
            melody,
            volume
          });
        } else if ((match = /^(?:play\s+)?cue(?:\s+([A-Za-z0-9_]+)|\s*\(\s*["']?([A-Za-z0-9_]+)["']?\s*\))(?:\s+(nowait|wait|once))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
          const cue = (match[1] || match[2]).toLowerCase();
          const mode = (match[3] || 'wait').toLowerCase();
          const wait = mode !== 'nowait' && mode !== 'once';
          const volume = match[4] !== undefined ? Number(match[4]) : 100;
          if (volume < 0 || volume > 100) fail('Cue volume must be from 0 to 100 percent', index + 1);
          add({
            type: 'audio-cue',
            cue,
            wait,
            volume
          });
        } else if ((match = /^(?:say|speak)(?:\s+(?:"(.*?)"|([A-Za-z0-9_]+))|\s*\(\s*["'](.*?)["']\s*\))(?:\s+(nowait|wait|once))?(?:\s+(?:at\s+)?(\d+)\s*%)?$/i.exec(text))) {
          const prompt = (match[1] || match[2] || match[3]).toLowerCase();
          const mode = (match[4] || 'wait').toLowerCase();
          const wait = mode !== 'nowait' && mode !== 'once';
          const volume = match[5] !== undefined ? Number(match[5]) : 100;
          if (volume < 0 || volume > 100) fail('Voice volume must be from 0 to 100 percent', index + 1);
          add({
            type: 'voice-say',
            prompt,
            wait,
            volume
          });
        } else if (/^stop(?:\s+all)?(?:\s+motors?)?$/i.test(text)) {
          add({ type: 'stop', motor: 'all' });
        } else if ((match = /^stop\s+motors?\s+([A-D])$/i.exec(text))) {
          add({ type: 'stop', motor: match[1].toUpperCase() });
        } else if ((match = /^(?:set\s+)?(?:led\s+output|led|output)(?:\s+(?:port|channel))?\s+(\d+)(?:\s+to|\s*=)?\s+(.+)$/i.exec(text))) {
          const portNum = Number(match[1]);
          if (portNum !== 0 && portNum !== 1 && portNum !== 2) {
            fail('Output port must be 1 or 2', index + 1, raw.indexOf(match[1]) + 1);
          }
          const outIdx = (portNum === 2 || (portNum === 1 && !/\bchannel\b/i.test(text))) ? portNum - 1 : portNum;
          const colorClean = match[2].trim().toLowerCase().replace(/\s+/g, '');
          if (!['off', 'red', 'green', 'yellow', 'notset'].includes(colorClean)) {
            fail('Output color must be off, red, green, yellow, or not set', index + 1, raw.indexOf(match[2]) + 1);
          }
          add({ type: 'output', output: outIdx, value: colorClean });
        } else if ((match = /^(?:set\s+)?sensor[-_\s]led\s+(?:port\s+)?([1-6])(?:\s+to|\s*=)?\s+(on|off)$/i.exec(text))) {
          add({ type: 'sensor-led', port: Number(match[1]), state: match[2].toUpperCase() });
        } else if ((match = /^(?:set\s+)?sensor[-_\s]gain\s+(?:port\s+)?([1-6])(?:\s+to|\s*=)?\s+(?:S([0-2])|([0-2]))$/i.exec(text))) {
          const gainVal = match[2] !== undefined ? Number(match[2]) : Number(match[3]);
          add({ type: 'sensor-gain', port: Number(match[1]), gain: gainVal });
        } else if ((match = /^images?\s+([a-z0-9_]+)$/i.exec(text))) {
          const preset = match[1].toLowerCase();
          const VALID_BANKS = ['robot_eyes', 'eyes', 'dashboard', 'dash', 'radar', 'sonar', 'mascot', 'lion', 'cat', 'oiia', 'reaction', 'timer'];
          if (!VALID_BANKS.includes(preset)) {
            fail('Unknown image bank preset: ' + preset + '. Valid presets: robot_eyes, dashboard, radar, lion, cat, timer', index + 1, raw.indexOf(match[1]) + 1);
          }
          add({ type: 'image-bank', preset: preset });
        } else if (/^display\s+clear$/i.test(text)) {
          add({ type: 'display-clear' });
        } else if ((match = /^display\s+image\s+([a-z0-9_]+)$/i.exec(text))) {
          const target = match[1].toLowerCase();
          const NAMED_PRESETS = {
            neutral: 0, center: 0, left: 1, glance_left: 1, right: 3, glance_right: 3,
            blink_down: 5, blink: 6, closed: 6, blink_up: 7, happy: 9, smile: 9, squint: 9,
            alert: 11, surprise: 11, shock: 11, wink: 12, sleepy: 13,
            system: 0, diag: 0, diagnostics: 0, radar: 1, distance: 1, motors: 2, actuators: 2, mascot: 3, lion: 3
          };
          let finalTarget = target;
          if (target === 'clear') {
            finalTarget = 'clear';
          } else if (Object.prototype.hasOwnProperty.call(NAMED_PRESETS, target)) {
            finalTarget = String(NAMED_PRESETS[target]);
          } else {
            const imageIndex = Number(target);
            if (isNaN(imageIndex) || imageIndex < 0 || imageIndex > 31) {
              fail('Image index must be from 0 to 31, a named expression (e.g. neutral, happy, blink, alert), or clear', index + 1);
            }
            finalTarget = String(imageIndex);
          }
          add({ type: 'display-image', imageIndex: finalTarget });
        } else if ((match = /^display(?:\s+line\s+([1-4]))?\s+("(?:[^"\\]|\\.)*")$/i.exec(text))) {
          let displayText;
          try {
            displayText = JSON.parse(match[2]);
          } catch {
            fail('Display text must be a quoted string with valid escapes', index + 1, raw.indexOf(match[2]) + 1);
          }
          if (/[\u0000-\u001f]/.test(displayText)) {
            fail('Display text cannot contain control characters', index + 1, raw.indexOf(match[2]) + 1);
          }
          if (/[{}]/.test(displayText.replace(/\{[^{}]+\}/g, ''))) {
            fail('Use {expression} for display values; unmatched braces are not allowed', index + 1, raw.indexOf(match[2]) + 1);
          }
          displayText = displayText.replace(/\{([^{}]+)\}/g, (_placeholder, expression) => {
            const value = evaluateExpression(expression, index + 1, variables, raw);
            if (value !== null) {
              return String(value);
            }
            return `{${normalizeExpression(expression)}}`;
          });
          if (displayText.length > 120) {
            fail('Display text is limited to 120 characters per line', index + 1, raw.indexOf(match[2]) + 1);
          }
          add({ type: 'display-text', line: Number(match[1] || 1) - 1, text: displayText });
        } else if ((match = /^if\s+(.+)\s*:$/i.exec(text))) {
          const conditionTree = parseCondition(match[1], index + 1, variables, raw);

          const originalVariables = new Map(variables);
          const originalCount = instructionCount;
          const runtimeCondition = conditionTree.value === null;
          const thenChild = parseBlock(
            index + 1,
            indent + 4,
            depth + 1,
            runtimeCondition ? true : allowAssignments,
            runtimeCondition && (conditionTree.type === 'distance' || conditionTree.type === 'light')
              ? 'Variable assignments inside runtime sensor branches are not supported'
              : assignmentError
          );
          if (thenChild.body.length === 0) {
            const nextLine = lines[index + 1] || '';
            const nextIndent = nextLine.length - nextLine.trimStart().length;
            if (nextLine.trim() && nextIndent > indent && nextIndent < indent + 4) {
              fail('Indent if/else bodies by exactly 4 spaces', index + 2, nextIndent + 1);
            }
            fail('If blocks need at least one indented command', index + 1, raw.length + 1);
          }
          const thenVariables = new Map(variables);
          const thenCount = instructionCount;
          let elseBody = null;
          let elseVariables;
          let elseCount = originalCount;
          let nextIndex = thenChild.index;
          const elseLine = lines[nextIndex];

          if (elseLine && /^else\s*:$/.test(elseLine.trim())) {
            const elseIndent = elseLine.length - elseLine.trimStart().length;
            if (elseIndent !== indent) {
              fail('else must align with its if', nextIndex + 1, elseIndent + 1);
            }
            if (!runtimeCondition) {
              replaceVariables(originalVariables);
              instructionCount = originalCount;
            }
            const elseChild = parseBlock(
              nextIndex + 1,
              indent + 4,
              depth + 1,
              runtimeCondition ? true : allowAssignments,
              runtimeCondition && (conditionTree.type === 'distance' || conditionTree.type === 'light')
                ? 'Variable assignments inside runtime sensor branches are not supported'
                : assignmentError
            );
            if (elseChild.body.length === 0) {
              const nextLine = lines[nextIndex + 1] || '';
              const nextIndent = nextLine.length - nextLine.trimStart().length;
              if (nextLine.trim() && nextIndent > indent && nextIndent < indent + 4) {
                fail('Indent if/else bodies by exactly 4 spaces', nextIndex + 2, nextIndent + 1);
              }
              fail('Else blocks need at least one indented command', nextIndex + 1, elseLine.length + 1);
            }
            elseBody = elseChild.body;
            elseVariables = new Map(variables);
            elseCount = instructionCount;
            nextIndex = elseChild.index;
          }

          if (runtimeCondition) {
            const thenState = new Map(thenVariables);
            const elseState = elseBody ? new Map(elseVariables) : originalVariables;
            const mergedVariables = new Map(originalVariables);
            for (const name of new Set([...thenState.keys(), ...elseState.keys()])) {
              if ((!originalVariables.has(name) || originalVariables.get(name) === undefined) &&
                  (!elseBody || !thenState.has(name) || !elseState.has(name))) {
                fail(`Variable "${name}" must be assigned before a runtime branch or assigned in both branches`, index + 1);
              }
              const thenValue = thenState.has(name) ? thenState.get(name) : originalVariables.get(name);
              const elseValue = elseState.has(name) ? elseState.get(name) : originalVariables.get(name);
              mergedVariables.set(name, thenValue === elseValue ? thenValue : null);
            }
            replaceVariables(mergedVariables);
            if (conditionTree.type === 'distance') {
              add({
                type: 'runtime-if-distance',
                port: conditionTree.port,
                operator: conditionTree.operator,
                threshold: evaluateExpression(conditionTree.right, index + 1, variables, raw),
                ...(/[A-Za-z_]/.test(conditionTree.right) ? { thresholdExpression: conditionTree.right } : {}),
                thenBody: thenChild.body,
                elseBody: elseBody || []
              });
            } else if (conditionTree.type === 'light') {
              add({
                type: 'runtime-if-light',
                channel: conditionTree.channel,
                port: conditionTree.port,
                operator: conditionTree.operator,
                threshold: evaluateExpression(conditionTree.right, index + 1, variables, raw),
                ...(/[A-Za-z_]/.test(conditionTree.right) ? { thresholdExpression: conditionTree.right } : {}),
                thenBody: thenChild.body,
                elseBody: elseBody || []
              });
            } else if (conditionTree.type === 'color') {
              add({
                type: 'runtime-if-color',
                port: conditionTree.port,
                operator: conditionTree.operator,
                color: conditionTree.color,
                thenBody: thenChild.body,
                elseBody: elseBody || []
              });
            } else if (conditionTree.type === 'compare') {
              add({
                type: 'runtime-if-variable',
                leftExpression: conditionTree.left,
                operator: conditionTree.operator,
                rightExpression: conditionTree.right,
                thenBody: thenChild.body,
                elseBody: elseBody || []
              });
            } else {
              const runtimeConditionTree = { ...conditionTree };
              delete runtimeConditionTree.value;
              add({
                type: 'runtime-if-boolean',
                condition: runtimeConditionTree,
                source: match[1].trim().toLowerCase(),
                thenBody: thenChild.body,
                elseBody: elseBody || []
              });
            }
          } else if (conditionTree.value) {
            replaceVariables(thenVariables);
            instructionCount = thenCount;
            body.push(...thenChild.body);
          } else if (elseBody) {
            replaceVariables(elseVariables);
            instructionCount = elseCount;
            body.push(...elseBody);
          } else {
            replaceVariables(originalVariables);
            instructionCount = originalCount;
          }
          index = nextIndex;
          continue;
        } else if ((match = /^(?:while\s+(.+?)|repeat\s+until\s+(.+?))\s+max\s+(\d+)\s*:$/i.exec(text))) {
          const repeatUntil = match[2] !== undefined;
          const sourceCondition = (match[1] || match[2]).trim();
          const conditionSource = repeatUntil ? `not (${sourceCondition})` : sourceCondition;
          const maxIterations = Number(match[3]);
          if (!Number.isInteger(maxIterations) || maxIterations < 1 || maxIterations > 100) {
            fail(`${repeatUntil ? 'Repeat-until' : 'While'} max iterations must be a whole number from 1 to 100`, index + 1, raw.indexOf(match[3]) + 1);
          }
          const condition = parseCondition(sourceCondition, index + 1, variables, raw);
          const originalVariables = new Map(variables);
          for (const name of variables.keys()) variables.set(name, null);
          const child = parseBlock(
            index + 1,
            indent + 4,
            depth + 1,
            true,
            'Variables assigned inside bounded while loops must be initialized before the loop'
          );
          if (child.body.length === 0) {
            const nextLine = lines[index + 1] || '';
            const nextIndent = nextLine.length - nextLine.trimStart().length;
            if (nextLine.trim() && nextIndent > indent && nextIndent < indent + 4) {
              fail('Indent loop bodies by exactly 4 spaces', index + 2, nextIndent + 1);
            }
            fail(`${repeatUntil ? 'Repeat-until loops' : 'While loops'} need at least one indented command`, index + 1, raw.length + 1);
          }
          const assignedVariables = new Set();
          function collectAssignedVariables(nodes) {
            for (const node of nodes) {
              if (node.type === 'variable-set') assignedVariables.add(node.name);
              if (node.body) collectAssignedVariables(node.body);
              if (node.thenBody) collectAssignedVariables(node.thenBody);
              if (node.elseBody) collectAssignedVariables(node.elseBody);
            }
          }
          collectAssignedVariables(child.body);
          for (const name of assignedVariables) {
            if (!originalVariables.has(name)) {
              fail(`Variable "${name}" must be assigned before a bounded ${repeatUntil ? 'repeat-until' : 'while'} loop`, index + 1);
            }
            variables.set(name, null);
          }
          for (const [name, value] of originalVariables) {
            if (!assignedVariables.has(name)) variables.set(name, value);
          }
          add({
            type: 'runtime-while',
            source: conditionSource.toLowerCase(),
            maxIterations,
            body: child.body,
            conditionChecks: countConditionComparisons(condition)
          });
          index = child.index;
          continue;
        } else if (/^(?:loop|while\s+true)\s*:$/i.test(text)) {
          const originalVariables = new Map(variables);
          for (const name of variables.keys()) variables.set(name, null);
          const child = parseBlock(
            index + 1,
            indent + 4,
            depth + 1,
            true,
            'Variables assigned inside loops must be initialized before the loop'
          );
          if (child.body.length === 0) {
            const nextLine = lines[index + 1] || '';
            const nextIndent = nextLine.length - nextLine.trimStart().length;
            if (nextLine.trim() && nextIndent > indent && nextIndent < indent + 4) {
              fail('Indent loop bodies by exactly 4 spaces', index + 2, nextIndent + 1);
            }
            fail('Loop blocks need at least one indented command', index + 1, raw.length + 1);
          }
          const assignedVariables = new Set();
          function collectAssignedVariables(nodes) {
            for (const node of nodes) {
              if (node.type === 'variable-set') assignedVariables.add(node.name);
              if (node.body) collectAssignedVariables(node.body);
              if (node.thenBody) collectAssignedVariables(node.thenBody);
              if (node.elseBody) collectAssignedVariables(node.elseBody);
            }
          }
          collectAssignedVariables(child.body);
          for (const name of assignedVariables) {
            variables.set(name, null);
          }
          for (const [name, value] of originalVariables) {
            if (!assignedVariables.has(name)) variables.set(name, value);
          }
          add({
            type: 'loop-forever',
            body: child.body
          });
          index = child.index;
          continue;
        } else if (/^break$/i.test(text)) {
          add({ type: 'loop-break' });
        } else if (/^continue$/i.test(text)) {
          add({ type: 'loop-continue' });
        } else if (/^return$/i.test(text)) {
          add({ type: 'procedure-return' });
        } else if ((match = /^for\s+([a-z_][a-z0-9_]*)\s*=\s*(.+?)\s+to\s+(.+?)(?:\s+step\s+(.+))?\s*:$/i.exec(text))) {
          const variableName = match[1].toLowerCase();
          if (arrays.has(variableName)) fail(`"${match[1]}" is an array; use an element as the loop variable`, index + 1);
          if (variableName.length > 32) fail('Variable names must be 32 characters or fewer', index + 1);
          const startValue = evaluateExpression(match[2], index + 1, variables, raw);
          const endValue = evaluateExpression(match[3], index + 1, variables, raw);
          const stepValue = match[4] === undefined
            ? (startValue <= endValue ? 1 : -1)
            : evaluateExpression(match[4], index + 1, variables, raw);
          if (!Number.isInteger(startValue) || !Number.isInteger(endValue) ||
              !Number.isInteger(stepValue) || stepValue === 0) {
            fail('Numeric For bounds and Step must be whole numbers, and Step cannot be zero', index + 1, 1);
          }
          const inRange = value => stepValue > 0 ? value <= endValue : value >= endValue;
          let iterationCount = 0;
          for (let value = startValue; inRange(value); value += stepValue) {
            iterationCount++;
            if (iterationCount > 100) {
              fail('Numeric For loops are limited to 100 iterations', index + 1, 1);
            }
          }

          const childStart = index + 1;
          let childEnd = childStart;
          for (let sourceIndex = childStart; sourceIndex < lines.length; sourceIndex++) {
            const sourceLine = lines[sourceIndex];
            const sourceText = sourceLine.trim();
            if (!sourceText || sourceText.startsWith('#')) continue;
            const sourceIndent = sourceLine.length - sourceLine.trimStart().length;
            if (sourceIndent < indent + 4) break;
            childEnd = sourceIndex + 1;
          }
          const originalBodyLines = lines.slice(childStart, childEnd);
          function setLoopVariableInBody(value) {
            const substitutions = new Map([[variableName, value]]);
            originalBodyLines.forEach((sourceLine, offset) => {
              let replaced = replaceConstantReferences(sourceLine, substitutions);
              if (/^\s*display\b/i.test(sourceLine)) {
                replaced = replaced.replace(
                  /\{([^{}]+)\}/g,
                  (_placeholder, expression) => `{${replaceConstantReferences(expression, substitutions)}}`
                );
              }
              lines[childStart + offset] = replaced;
            });
          }
          function restoreLoopBody() {
            originalBodyLines.forEach((sourceLine, offset) => {
              lines[childStart + offset] = sourceLine;
            });
          }
          let childIndex = childStart;
          if (iterationCount === 0) {
            const originalVariables = new Map(variables);
            const originalCount = instructionCount;
            variables.set(variableName, startValue);
            setLoopVariableInBody(startValue);
            const child = parseBlock(childStart, indent + 4, depth + 1, true);
            restoreLoopBody();
            if (child.body.length === 0) {
              fail('Loops need at least one indented command', index + 1, raw.length + 1);
            }
            childIndex = child.index;
            replaceVariables(originalVariables);
            variables.set(variableName, startValue);
            instructionCount = originalCount;
          } else {
            const expandedBody = [];
            for (let iteration = 0; iteration < iterationCount; iteration++) {
              const iterationValue = startValue + iteration * stepValue;
              variables.set(variableName, iterationValue);
              setLoopVariableInBody(iterationValue);
              const child = parseBlock(childStart, indent + 4, depth + 1, true);
              restoreLoopBody();
              if (child.body.length === 0) {
                fail('Loops need at least one indented command', index + 1, raw.length + 1);
              }
              expandedBody.push(...child.body);
              childIndex = child.index;
            }
            body.push(...expandedBody);
            variables.set(variableName, startValue + iterationCount * stepValue);
          }
          index = childIndex;
          continue;
        } else if ((match = /^(?:repeat\s+(.+)|for\s+(.+)\s+times)\s*:$/i.exec(text))) {
          const countExpression = match[1] || match[2];
          const times = evaluateExpression(countExpression, index + 1, variables, raw);
          const loopKind = match[2] ? 'For-loop' : 'Repeat';
          if (!Number.isInteger(times) || times < 1 || times > 100) fail(`${loopKind} count must be a whole number from 1 to 100`, index + 1, raw.indexOf(countExpression) + 1);
          const childStart = index + 1;
          if (match[2]) {
            const expandedBody = [];
            let childIndex = childStart;
            for (let iteration = 0; iteration < times; iteration++) {
              const child = parseBlock(childStart, indent + 4, depth + 1, true);
              if (child.body.length === 0) {
                const nextLine = lines[childStart] || '';
                const nextIndent = nextLine.length - nextLine.trimStart().length;
                if (nextLine.trim() && nextIndent > indent && nextIndent < indent + 4) {
                  fail('Indent loop bodies by exactly 4 spaces', childStart + 1, nextIndent + 1);
                }
                fail('Loops need at least one indented command', index + 1, raw.length + 1);
              }
              expandedBody.push(...child.body);
              childIndex = child.index;
            }
            body.push(...expandedBody);
            index = childIndex;
            continue;
          }
          const child = parseBlock(childStart, indent + 4, depth + 1, false);
          if (child.body.length === 0) {
            const nextLine = lines[childStart] || '';
            const nextIndent = nextLine.length - nextLine.trimStart().length;
            if (nextLine.trim() && nextIndent > indent && nextIndent < indent + 4) {
              fail('Indent loop bodies by exactly 4 spaces', childStart + 1, nextIndent + 1);
            }
            fail('Loops need at least one indented command', index + 1, raw.length + 1);
          }
          add({ type: 'repeat', times, body: child.body });
          index = child.index;
          continue;
        } else {
          fail('Unknown command. Try set, motor, drive, turn, wait, for, repeat until, while, loop, repeat, if, procedure, call, thread, note, synth, tone, melody, cue, say, sound, stop, display, images, output, sensor-led, or sensor-gain', index + 1, leading + 1);
        }
        index++;
      }

      return { body, index };
    }

    const parsed = parseBlock(0, 0, 0, true);
    if (parsed.index < lines.length) {
      const line = lines[parsed.index];
      fail('Unexpected indentation; top-level commands start at column 1', parsed.index + 1, line.length - line.trimStart().length + 1);
    }
    if (parsed.body.length === 0) {
      if (threadSources.length > 0) {
        parsed.body.push({ type: 'loop-forever', body: [{ type: 'wait', seconds: 1 }] });
      } else {
        fail('Add at least one command to the program start chart', 1);
      }
    }
    const mainVariables = new Map(variables);
    const procedureVariables = new Map(Array.from(mainVariables, ([name, value]) => [
      name, value === undefined ? undefined : null
    ]));
    for (const procedure of procedureSources) {
      const procVars = new Map(procedureVariables);
      if (procedure.params) {
        for (const p of procedure.params) {
          procVars.set(p.toLowerCase(), null);
        }
      }
      replaceVariables(procVars);
      const child = parseBlock(
        procedure.bodyStart,
        4,
        0,
        true,
        'Variable assignments inside procedures must use initialized variables'
      );
      if (child.body.length === 0 || child.index < procedure.bodyEnd) {
        fail(`Procedure "${procedure.name}" needs a nonempty body indented by exactly 4 spaces`, procedure.line);
      }
      // Self-Tail-Call Optimization (TCO): lower tail-recursive procedures with a base case into a bounded while loop
      const procKey = procedure.name.toLowerCase();
      const isSelfCallNode = n => Boolean(n && n.type === 'procedure-call' && n.name.toLowerCase() === procKey && n.times === 1);
      const isIfNode = n => Boolean(n && typeof n.type === 'string' && n.type.startsWith('runtime-if-'));
      const containsSelfCall = nodes => nodes.some(n =>
        isSelfCallNode(n) ||
        (n.body && containsSelfCall(n.body)) ||
        (n.thenBody && containsSelfCall(n.thenBody)) ||
        (n.elseBody && containsSelfCall(n.elseBody))
      );
      const containsReturn = nodes => nodes.some(n =>
        n.type === 'procedure-return' ||
        (n.body && containsReturn(n.body)) ||
        (n.thenBody && containsReturn(n.thenBody)) ||
        (n.elseBody && containsReturn(n.elseBody))
      );
      let tcoApplied = false;
      const lastNode = child.body[child.body.length - 1];
      if (isSelfCallNode(lastNode) && child.body.length > 1 && containsReturn(child.body.slice(0, -1))) {
        const prefix = child.body.slice(0, -1);
        if (!containsSelfCall(prefix)) {
          child.body = prefix;
          tcoApplied = true;
        }
      } else if (isIfNode(lastNode)) {
        const thenLast = lastNode.thenBody && lastNode.thenBody[lastNode.thenBody.length - 1];
        const elseLast = lastNode.elseBody && lastNode.elseBody[lastNode.elseBody.length - 1];
        const thenIsTail = isSelfCallNode(thenLast);
        const elseIsTail = isSelfCallNode(elseLast);
        if (thenIsTail !== elseIsTail) {
          const prefix = child.body.slice(0, -1);
          const strippedThen = thenIsTail ? lastNode.thenBody.slice(0, -1) : lastNode.thenBody;
          const strippedElse = elseIsTail ? lastNode.elseBody.slice(0, -1) : lastNode.elseBody;
          if (!containsSelfCall(prefix) && !containsSelfCall(strippedThen) && !containsSelfCall(strippedElse)) {
            if (thenIsTail) {
              lastNode.thenBody = strippedThen.length > 0 ? strippedThen : [{ type: 'wait', seconds: 0 }];
              if (!lastNode.elseBody.length || lastNode.elseBody[lastNode.elseBody.length - 1].type !== 'procedure-return') {
                lastNode.elseBody = [...lastNode.elseBody, { type: 'procedure-return' }];
              }
            } else {
              lastNode.elseBody = strippedElse.length > 0 ? strippedElse : [{ type: 'wait', seconds: 0 }];
              if (!lastNode.thenBody.length || lastNode.thenBody[lastNode.thenBody.length - 1].type !== 'procedure-return') {
                lastNode.thenBody = [...lastNode.thenBody, { type: 'procedure-return' }];
              }
            }
            tcoApplied = true;
          }
        }
      }
      if (tcoApplied) {
        const maxIter = Math.max(2, Math.min(20, Math.floor(150 / Math.max(1, child.body.length + 2))));
        child.body = [{
          type: 'runtime-while',
          source: '1 == 1',
          condition: { type: 'compare', left: '1', operator: '==', right: '1' },
          conditionChecks: 1,
          maxIterations: maxIter,
          body: child.body
        }];
      }
      const procDefNode = { type: 'procedure-definition', name: procedure.name, body: child.body };
      if (procedure.params && procedure.params.length > 0) {
        procDefNode.params = procedure.params;
      }
      procedures.push(procDefNode);
    }
    for (const thread of threadSources) {
      replaceVariables(procedureVariables);
      const child = parseBlock(
        thread.bodyStart,
        4,
        0,
        true,
        'Variable assignments inside threads must use initialized variables'
      );
      if (child.body.length === 0 || child.index < thread.bodyEnd) {
        fail(`Thread "${thread.name}" needs a nonempty body indented by exactly 4 spaces`, thread.line);
      }
      if (thread.eventHandler) {
        const ev = thread.eventHandler;
        if (ev.type === 'button') {
          const loopBody = [
            {
              type: 'runtime-if-boolean',
              source: `button(${ev.port}) == ${ev.pressed ? 1 : 0}`,
              thenBody: [...child.body, { type: 'wait', seconds: 0.2 }],
              elseBody: []
            },
            { type: 'wait', seconds: 0.05 }
          ];
          threads.push({ type: 'thread-definition', name: thread.name, body: [{ type: 'loop-forever', body: loopBody }] });
        } else if (ev.type === 'distance') {
          const loopBody = [
            {
              type: 'runtime-if-distance',
              port: ev.port,
              operator: ev.op,
              threshold: ev.threshold,
              thresholdExpression: ev.threshold,
              thenBody: [...child.body, { type: 'wait', seconds: 0.2 }],
              elseBody: []
            },
            { type: 'wait', seconds: 0.05 }
          ];
          threads.push({ type: 'thread-definition', name: thread.name, body: [{ type: 'loop-forever', body: loopBody }] });
        } else if (ev.type === 'sound') {
          const loopBody = [
            {
              type: 'runtime-if-boolean',
              source: `mic() > ${ev.threshold}`,
              thenBody: [...child.body, { type: 'wait', seconds: 0.2 }],
              elseBody: []
            },
            { type: 'wait', seconds: 0.05 }
          ];
          threads.push({ type: 'thread-definition', name: thread.name, body: [{ type: 'loop-forever', body: loopBody }] });
        } else if (ev.type === 'timer') {
          threads.push({ type: 'thread-definition', name: thread.name, body: [{ type: 'wait', seconds: ev.seconds }, ...child.body, { type: 'stop-thread' }] });
        } else if (ev.type === 'every') {
          threads.push({ type: 'thread-definition', name: thread.name, body: [{ type: 'loop-forever', body: [{ type: 'wait', seconds: ev.seconds }, ...child.body] }] });
        }
      } else {
        threads.push({ type: 'thread-definition', name: thread.name, body: child.body });
      }
    }
    replaceVariables(mainVariables);

    const assignedVariables = new Set();
    function collectAssignedVariables(nodes) {
      for (const node of nodes) {
        if (node.type === 'variable-set') assignedVariables.add(node.name);
        for (const child of [node.body, node.thenBody, node.elseBody]) {
          if (child) collectAssignedVariables(child);
        }
      }
    }
    collectAssignedVariables(parsed.body);
    for (const procedure of procedures) collectAssignedVariables(procedure.body);
    for (const thread of threads) collectAssignedVariables(thread.body);
    const arraySlots = new Set();
    for (const array of arrays.values()) for (const slot of array.slots) arraySlots.add(slot);
    const additionalArrayVariables = Math.max(0, arrayElementCount - compilerReservedVariableNames.length);
    const userScalarCount = additionalArrayVariables + Array.from(assignedVariables).filter(name =>
      !arraySlots.has(name) && !compilerReservedVariables.has(name)
    ).length;
    if (userScalarCount > maxUserVariables) {
      fail('Programs may use at most 59 user variables; the compiler reserves five of its 64 variable-map entries', 1);
    }

    const proceduresByName = new Map(procedures.map(procedure => [procedure.name.toLowerCase(), procedure]));
    function collectCalls(nodes, calls = []) {
      for (const node of nodes) {
        if (node.type === 'procedure-call') calls.push(node.name.toLowerCase());
        for (const child of [node.body, node.thenBody, node.elseBody]) {
          if (child) collectCalls(child, calls);
        }
      }
      return calls;
    }
    for (const procedure of procedures) {
      for (const calledName of collectCalls(procedure.body)) {
        if (!proceduresByName.has(calledName)) {
          fail(`Procedure "${procedure.name}" calls undefined procedure "${calledName}"`, procedureSources.find(item => item.key === procedure.name.toLowerCase()).line);
        }
      }
    }
    for (const calledName of collectCalls(parsed.body)) {
      if (!proceduresByName.has(calledName)) {
        fail(`Call to undefined procedure "${calledName}"`, 1);
      }
    }
    function hasReturn(nodes) {
      return nodes.some(n => n.type === 'procedure-return' || (n.body && hasReturn(n.body)) || (n.thenBody && hasReturn(n.thenBody)) || (n.elseBody && hasReturn(n.elseBody)));
    }
    if (hasReturn(parsed.body)) {
      fail('Return statement cannot be used outside a procedure', 1);
    }
    for (const thread of threads) {
      if (hasReturn(thread.body)) {
        fail(`Return statement cannot be used in thread "${thread.name}"`, threadSources.find(item => item.key === thread.name.toLowerCase())?.line || 1);
      }
    }
    for (const thread of threads) {
      for (const calledName of collectCalls(thread.body)) {
        if (!proceduresByName.has(calledName)) {
          fail(`Thread "${thread.name}" calls undefined procedure "${calledName}"`, threadSources.find(item => item.key === thread.name.toLowerCase()).line);
        }
      }
    }
    const visiting = new Set();
    function checkCallDepth(name, depth) {
      if (depth > 14) fail('Procedure calls may nest at most 14 levels', 1);
      if (visiting.has(name)) fail(`Recursive procedure calls are not supported ("${name}")`, 1);
      visiting.add(name);
      const procedure = proceduresByName.get(name);
      for (const calledName of collectCalls(procedure.body)) checkCallDepth(calledName, depth + 1);
      visiting.delete(name);
    }
    for (const calledName of collectCalls(parsed.body)) checkCallDepth(calledName, 1);
    for (const procedure of procedures) checkCallDepth(procedure.name.toLowerCase(), 1);
    for (const thread of threads) for (const calledName of collectCalls(thread.body)) checkCallDepth(calledName, 1);
    function countExpanded(nodes) {
      return nodes.reduce((total, node) => total + (node.type === 'repeat'
          ? node.times * countExpanded(node.body)
          : node.type === 'runtime-while'
            ? 1 + node.maxIterations * (node.conditionChecks + countExpanded(node.body))
          : node.type === 'loop-forever'
            ? 1 + countExpanded(node.body)
          : node.type === 'runtime-if-distance' || node.type === 'runtime-if-color' || node.type === 'runtime-if-light'
            ? 1 + countExpanded(node.thenBody) + countExpanded(node.elseBody)
            : node.type === 'runtime-if-variable'
              ? 1 + countExpanded(node.thenBody) + countExpanded(node.elseBody)
              : node.type === 'runtime-if-boolean'
                ? 1 + countExpanded(node.thenBody) + countExpanded(node.elseBody)
              : 1), 0);
    }
    const expandedCount = countExpanded(parsed.body) +
      threads.reduce((total, thread) => total + countExpanded(thread.body), 0) +
      procedures.reduce((total, procedure) => total + countExpanded(procedure.body), 0);
    if (expandedCount > 250) fail('Expanded programs are limited to 250 commands including thread and procedure bodies; reduce a while loop maximum or body size', 1);
    return [...parsed.body, ...threads, ...procedures];
  }

  function toBlocklyXml(program) {
    const compiler = getXmlCompiler();
    if (!compiler || typeof compiler.toBlocklyXml !== 'function') {
      throw new Error('KnexTextXmlCompiler is required for toBlocklyXml.');
    }
    return compiler.toBlocklyXml(program);
  }

  function compileToXml(source) {
    return toBlocklyXml(parse(source));
  }

  function getCompletions(line) {
    const rt = getRuntime();
    if (rt && typeof rt.getCompletions === 'function') {
      return rt.getCompletions(line);
    }
    return [];
  }

  function evaluateRuntimeExpression(expression, variables = {}) {
    const rt = getRuntime();
    if (rt && typeof rt.evaluateRuntimeExpression === 'function') {
      return rt.evaluateRuntimeExpression(expression, variables);
    }
    return evaluateExpression(String(expression), 1, variables instanceof Map ? variables : new Map(Object.entries(variables)), String(expression));
  }

  function evaluateRuntimeCondition(expression, variables = {}, sensorValue) {
    const rt = getRuntime();
    if (rt && typeof rt.evaluateRuntimeCondition === 'function') {
      return rt.evaluateRuntimeCondition(expression, variables, sensorValue);
    }
    throw new Error('KnexTextRuntime is required for evaluateRuntimeCondition.');
  }

  function blockChainToText(block, indent) {
    const compiler = getXmlCompiler();
    if (!compiler || typeof compiler.blockChainToText !== 'function') {
      throw new Error('KnexTextXmlCompiler is required for blockChainToText.');
    }
    return compiler.blockChainToText(block, indent);
  }

  function workspaceToText(workspace) {
    const compiler = getXmlCompiler();
    if (!compiler || typeof compiler.workspaceToText !== 'function') {
      throw new Error('KnexTextXmlCompiler is required for workspaceToText.');
    }
    return compiler.workspaceToText(workspace);
  }

  function workspaceXmlToText(xmlDom) {
    const compiler = getXmlCompiler();
    if (!compiler || typeof compiler.workspaceXmlToText !== 'function') {
      throw new Error('KnexTextXmlCompiler is required for workspaceXmlToText.');
    }
    return compiler.workspaceXmlToText(xmlDom);
  }

  function formatCode(source, options) {
    const formatter = getFormatter();
    if (formatter && typeof formatter.formatKinexBasic === 'function') {
      return formatter.formatKinexBasic(source, options);
    }
    return source;
  }

  function lintCode(source) {
    const formatter = getFormatter();
    if (formatter && typeof formatter.lintKinexBasic === 'function') {
      return formatter.lintKinexBasic(source);
    }
    return [];
  }

  function highlightCode(source, errorLines) {
    const formatter = getFormatter();
    if (formatter && typeof formatter.highlightKinexBasic === 'function') {
      return formatter.highlightKinexBasic(source, errorLines);
    }
    return source || '';
  }

  function hasExecutableCode(sourceText) {
    const compiler = getXmlCompiler();
    if (compiler && typeof compiler.hasExecutableCode === 'function') {
      return compiler.hasExecutableCode(sourceText);
    }
    if (!sourceText || typeof sourceText !== 'string') return false;
    return sourceText.split('\n').some(line => {
      const trimmed = line.trim();
      return trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('//');
    });
  }

  return {
    hasExecutableCode,
    parse,
    toBlocklyXml,
    compileToXml,
    getCompletions,
    evaluateRuntimeExpression,
    evaluateRuntimeCondition,
    blockChainToText,
    workspaceToText,
    workspaceXmlToText,
    formatCode,
    lintCode,
    highlightCode,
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
    parseCondition,
    countConditionComparisons
  };
});
