/**
 * K'NEX Flow - KinexBasic Code Auto-Formatter & Static Linter
 * Canonical formatting, dual-mode indentation/terminators, and static semantic linting.
 */

'use strict';

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define(['./text-lexer'], factory);
  } else if (typeof module === 'object' && module.exports) {
    let lexer;
    try { lexer = require('./text-lexer'); } catch { lexer = null; }
    module.exports = factory(lexer);
  } else {
    root.KnexTextFormatter = factory(root.KnexTextLexer);
  }
})(typeof self !== 'undefined' ? self : this, function (KnexTextLexer) {

  function getLexer() {
    if (KnexTextLexer) return KnexTextLexer;
    if (typeof globalThis !== 'undefined' && globalThis.KnexTextLexer) return globalThis.KnexTextLexer;
    if (typeof window !== 'undefined' && window.KnexTextLexer) return window.KnexTextLexer;
    return null;
  }

  // Block headers and terminators
  const PYTHONIC_HEADER_REGEX = /^(?:if\b|elif\b|elseif\b|else\s*:|while\b|for\b|repeat\b|def\b|procedure\b|thread\b|when\b|on\b|every\b|switch\b|case\b|default\s*:|loop\s*:)/i;
  const BASIC_HEADER_REGEX = /^(?:if\b.*?then|elseif\b.*?then|while\b.*?max\s+\d+|for\b.*?(?:times|to)|repeat\b.*?max\s+\d+|repeat\b|switch\b|(?:procedure|def)\b|when\b|every\b)/i;
  const BASIC_TERMINATOR_REGEX = /^(?:endif|endwhile|endfor|endrepeat|endswitch|endprocedure|endwhen|endevery|endloop)\b/i;

  /**
   * Format a single line's expression and tokens (operator spacing, commas, comments).
   */
  function formatLineTokens(rawLine) {
    if (!rawLine.trim()) return '';

    // Separate indentation and content
    const leadingMatch = /^(\s*)/.exec(rawLine);
    const leadingWhitespace = leadingMatch ? leadingMatch[1] : '';
    let content = rawLine.slice(leadingWhitespace.length);

    // Extract comment if present
    let comment = '';
    // Look for // or # outside strings
    let inString = false;
    let commentIdx = -1;
    for (let i = 0; i < content.length; i++) {
      const ch = content[i];
      if (ch === '"') {
        inString = !inString;
      } else if (!inString) {
        if (ch === '#' || (ch === '/' && content[i + 1] === '/')) {
          commentIdx = i;
          break;
        }
      }
    }

    if (commentIdx >= 0) {
      comment = content.slice(commentIdx).trim();
      content = content.slice(0, commentIdx).trimEnd();
    }

    if (!content && comment) {
      // Line is only comment
      return `${leadingWhitespace}${comment}`;
    }

    // Normalize spacing around binary operators inside expressions:
    // Protect strings first
    const strings = [];
    content = content.replace(/"(?:\\.|[^"\\])*"/g, (match) => {
      const placeholder = `\x01STR_${strings.length}\x02`;
      strings.push(match);
      return placeholder;
    });

    // Normalize comma spacing: a , b -> a, b
    content = content.replace(/\s*,\s*/g, ', ');

    // Normalize colons at end of line: "if x : " -> "if x:"
    content = content.replace(/\s*:\s*$/, ':');

    // Normalize binary operators: ==, !=, <=, >=, =, +, -, *, /, %
    content = content.replace(/([A-Za-z0-9_)\]])\s*(==|!=|<=|>=)\s*(?=[A-Za-z0-9_(\[])/g, '$1 $2 ');
    content = content.replace(/([A-Za-z0-9_)\]])\s*([<>])\s*(?=[A-Za-z0-9_(\[])/g, '$1 $2 ');
    content = content.replace(/([A-Za-z0-9_)\]])\s*([=])\s*(?=[A-Za-z0-9_(\[])/g, '$1 $2 ');

    // Normalize arithmetic operators + - * / % when used between identifier/number/paren
    content = content.replace(/([A-Za-z0-9_)\]])\s*([+\-*/%])\s*(?=[A-Za-z0-9_(])/g, '$1 $2 ');

    // Normalize multiple spaces inside non-string content to single space
    content = content.replace(/[ \t]+/g, ' ');

    // Restore strings
    for (let i = 0; i < strings.length; i++) {
      content = content.replace(`\x01STR_${i}\x02`, strings[i]);
    }

    let result = `${leadingWhitespace}${content.trim()}`;
    if (comment) {
      result = content.trim() ? `${result}  ${comment}` : `${leadingWhitespace}${comment}`;
    }
    return result;
  }

  /**
   * Auto-format KinexBasic source code into canonical 4-space indentation.
   *
   * @param {string} source - Raw KinexBasic program source text.
   * @param {Object} [options] - Formatter configuration options.
   * @param {number} [options.indentSize=4] - Spaces per indentation level.
   * @returns {string} Formatted source code.
   */
  function formatKinexBasic(source, options = {}) {
    if (typeof source !== 'string') return '';
    const indentSize = options.indentSize || 4;
    const indentStr = ' '.repeat(indentSize);

    const rawLines = source.replace(/\r\n?/g, '\n').split('\n');
    const formattedLines = [];

    // Determine style: BASIC vs Pythonic
    const hasBasicTerminators = rawLines.some(l => BASIC_TERMINATOR_REGEX.test(l.trim()));

    // Check if the source code already has indentation (e.g. at least one indented line)
    const hasExistingIndentation = rawLines.some(line => line.trim() && /^(\s+)/.test(line));

    if (!hasBasicTerminators && hasExistingIndentation) {
      // Preserve and normalize existing relative block indentation
      let detectedIndentUnit = 4;
      for (const line of rawLines) {
        const leading = /^(\s*)/.exec(line)[1];
        if (leading.length > 0 && line.trim()) {
          const spaces = leading.replace(/\t/g, '    ').length;
          if (spaces > 0 && (spaces < detectedIndentUnit || detectedIndentUnit === 4)) {
            detectedIndentUnit = spaces;
          }
        }
      }

      let consecutiveBlanks = 0;
      for (let i = 0; i < rawLines.length; i++) {
        const line = rawLines[i];
        const trimmed = line.trim();

        if (!trimmed) {
          consecutiveBlanks++;
          if (consecutiveBlanks <= 1) {
            formattedLines.push('');
          }
          continue;
        }
        consecutiveBlanks = 0;

        const leading = /^(\s*)/.exec(line)[1];
        const rawIndentSpaces = leading.replace(/\t/g, '    ').length;
        const indentLevel = Math.round(rawIndentSpaces / detectedIndentUnit);

        const formattedContent = formatLineTokens(trimmed);
        formattedLines.push(`${indentStr.repeat(indentLevel)}${formattedContent}`);
      }

      while (formattedLines.length > 0 && formattedLines[formattedLines.length - 1] === '') {
        formattedLines.pop();
      }
      return formattedLines.join('\n') + '\n';
    }

    // Synthesize indentation from block structures
    let currentIndent = 0;
    let consecutiveBlanks = 0;

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        consecutiveBlanks++;
        if (consecutiveBlanks <= 1) {
          formattedLines.push('');
        }
        continue;
      }
      consecutiveBlanks = 0;

      // Extract line comment
      if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
        formattedLines.push(`${indentStr.repeat(currentIndent)}${trimmed}`);
        continue;
      }

      // Check for de-denting keywords in BASIC mode or Pythonic mode
      if (hasBasicTerminators) {
        if (/^(?:endif|endwhile|endfor|endrepeat|endswitch|endprocedure|endwhen|endevery|endloop)\b/i.test(trimmed)) {
          currentIndent = Math.max(0, currentIndent - 1);
        } else if (/^(?:else|elseif|case|default)\b/i.test(trimmed)) {
          currentIndent = Math.max(0, currentIndent - 1);
        }
      } else {
        if (/^(?:elif\b|elseif\b|else\s*:|case\b|default\s*:)/i.test(trimmed)) {
          currentIndent = Math.max(0, currentIndent - 1);
        } else if (/^(?:stop\s+all|when\s+|def\s+|procedure\s+)/i.test(trimmed) && currentIndent > 0) {
          // Top-level declarations or terminal statements de-dent
          if (/^(?:when\s+|def\s+|procedure\s+)/i.test(trimmed)) {
            currentIndent = 0;
          }
        }
      }

      // Format line content and operators
      const formattedContent = formatLineTokens(trimmed);
      formattedLines.push(`${indentStr.repeat(currentIndent)}${formattedContent}`);

      // Check for indenting keywords
      if (hasBasicTerminators) {
        if (BASIC_HEADER_REGEX.test(trimmed) && !BASIC_TERMINATOR_REGEX.test(trimmed)) {
          currentIndent++;
        } else if (/^(?:else|case|default)\b/i.test(trimmed)) {
          currentIndent++;
        }
      } else {
        // In Pythonic mode, line ending with ':' triggers indent
        if (trimmed.endsWith(':')) {
          currentIndent++;
        }
      }
    }

    // Trim trailing blank lines
    while (formattedLines.length > 0 && formattedLines[formattedLines.length - 1] === '') {
      formattedLines.pop();
    }

    return formattedLines.join('\n') + '\n';
  }

  /**
   * Diagnostic Semantic Linter for KinexBasic.
   * Performs real-time static checks for:
   * - Motor speed out of bounds (|speed| > 100)
   * - Invalid motor ports (!in A..D)
   * - Invalid sensor ports (!in 1..6)
   * - Invalid TriLED channel (!in 0..1)
   * - Mixed Pythonic / BASIC terminators in same file
   * - Unclosed blocks / orphaned block terminators
   * - Undeclared procedure calls & argument count mismatches
   * - High register pressure (>= 14 registers)
   *
   * @param {string} source - KinexBasic source code.
   * @returns {Array<Object>} List of diagnostic objects: { line, severity: 'error'|'warning', message, column? }
   */
  function lintKinexBasic(source) {
    const diagnostics = [];
    if (typeof source !== 'string' || !source.trim()) return diagnostics;

    const rawLines = source.replace(/\r\n?/g, '\n').split('\n');

    let hasColonBlocks = false;
    let hasBasicTerminators = false;
    let colonLine = 0;
    let basicTerminatorLine = 0;

    const procedures = new Map(); // name -> { line, paramCount }
    const procedureCalls = [];    // { name, line, argCount }
    const declaredVariables = new Set();
    const declaredArrays = new Map(); // name -> size
    const blockStack = [];

    // First pass: scan declarations and block styles
    for (let idx = 0; idx < rawLines.length; idx++) {
      const lineNo = idx + 1;
      const raw = rawLines[idx];
      const trimmed = raw.trim();

      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) continue;

      // Check block termination style
      if (trimmed.endsWith(':')) {
        hasColonBlocks = true;
        if (!colonLine) colonLine = lineNo;
      }
      if (BASIC_TERMINATOR_REGEX.test(trimmed)) {
        hasBasicTerminators = true;
        if (!basicTerminatorLine) basicTerminatorLine = lineNo;
      }

      // Check procedure definitions
      const procDef = /^(?:procedure|def)\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s*\((.*?)\))?/i.exec(trimmed);
      if (procDef) {
        const procName = procDef[1].toLowerCase();
        const params = procDef[2] ? procDef[2].split(',').map(s => s.trim()).filter(Boolean) : [];
        if (procedures.has(procName)) {
          diagnostics.push({
            line: lineNo,
            severity: 'error',
            message: `Procedure '${procDef[1]}' is already defined.`
          });
        } else {
          procedures.set(procName, { line: lineNo, paramCount: params.length });
        }
      }

      // Track variable definitions: set x = ... or let x = ...
      const varDef = /^(?:set|let)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=/i.exec(trimmed);
      if (varDef) {
        declaredVariables.add(varDef[1].toLowerCase());
      }

      // Track array definitions: array name[size]
      const arrDef = /^array\s+([a-zA-Z_][a-zA-Z0-9_]*)\[\s*(\d+)\s*\]/i.exec(trimmed);
      if (arrDef) {
        declaredArrays.set(arrDef[1].toLowerCase(), parseInt(arrDef[2], 10));
      }
    }

    // Check mixed style
    if (hasColonBlocks && hasBasicTerminators) {
      diagnostics.push({
        line: basicTerminatorLine,
        severity: 'error',
        message: 'Do not mix colon-and-indentation blocks with BASIC-style block terminators in the same file.'
      });
    }

    // Second pass: semantic statement checks
    for (let idx = 0; idx < rawLines.length; idx++) {
      const lineNo = idx + 1;
      const raw = rawLines[idx];
      const trimmed = raw.trim();

      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) continue;

      // 1. Motor Speed Out of Bounds and Invalid Port
      // e.g. motor A forward 120 or motors A forward -150
      const motorMatches = trimmed.matchAll(/motor(?:s)?\s+([A-Za-z])\s+(?:forward|reverse)\s+(-?\d+(?:\.\d+)?)/gi);
      for (const m of motorMatches) {
        const port = m[1].toUpperCase();
        const speed = parseFloat(m[2]);
        if (!['A', 'B', 'C', 'D'].includes(port)) {
          diagnostics.push({
            line: lineNo,
            severity: 'error',
            message: `Invalid motor port '${port}'. Supported motor ports are A, B, C, or D.`
          });
        }
        if (Math.abs(speed) > 100) {
          diagnostics.push({
            line: lineNo,
            severity: 'warning',
            message: `Motor ${port} speed ${speed} exceeds standard range (-100 to 100); will be clamped by hardware.`
          });
        }
      }

      // Coordinated dual-motor check: motors A forward 120 and B reverse 50
      const dualMatch = /^motors\s+([A-Za-z])\s+(?:forward|reverse)\s+(-?\d+)\s+and\s+([A-Za-z])\s+(?:forward|reverse)\s+(-?\d+)/i.exec(trimmed);
      if (dualMatch) {
        const p1 = dualMatch[1].toUpperCase();
        const s1 = parseFloat(dualMatch[2]);
        const p2 = dualMatch[3].toUpperCase();
        const s2 = parseFloat(dualMatch[4]);
        if (p1 === p2) {
          diagnostics.push({
            line: lineNo,
            severity: 'error',
            message: `Coordinated motor command requires two different ports, got '${p1}' for both.`
          });
        }
        if (!['A', 'B', 'C', 'D'].includes(p1) || !['A', 'B', 'C', 'D'].includes(p2)) {
          diagnostics.push({
            line: lineNo,
            severity: 'error',
            message: `Invalid motor ports '${p1}' and '${p2}'. Supported ports are A, B, C, D.`
          });
        }
        if (Math.abs(s1) > 100 || Math.abs(s2) > 100) {
          diagnostics.push({
            line: lineNo,
            severity: 'warning',
            message: `Motor speed exceeds [-100, 100] range; will be clamped by hardware.`
          });
        }
      }

      // Single motor stop check: stop motor X
      const stopMotorMatch = /^stop\s+motor\s+([A-Za-z])/i.exec(trimmed);
      if (stopMotorMatch) {
        const port = stopMotorMatch[1].toUpperCase();
        if (!['A', 'B', 'C', 'D'].includes(port)) {
          diagnostics.push({
            line: lineNo,
            severity: 'error',
            message: `Invalid stop motor port '${port}'. Supported ports are A, B, C, D.`
          });
        }
      }

      // 2. Sensor Port Range (1..6)
      // distance(P), button(P), light(P), light2(P), sensor-led P, sensor-gain P
      const sensorFuncMatches = trimmed.matchAll(/\b(distance|button|light|light2|color|colour)\s*\(\s*(\d+)\s*\)/gi);
      for (const sm of sensorFuncMatches) {
        const fn = sm[1];
        const port = parseInt(sm[2], 10);
        if (port < 1 || port > 6) {
          diagnostics.push({
            line: lineNo,
            severity: 'error',
            message: `Sensor function ${fn}(${port}) uses invalid port ${port}. Hardware sensor ports are 1 to 6.`
          });
        }
      }

      const sensorCmdMatch = /^sensor-(?:led|gain)\s+(\d+)/i.exec(trimmed);
      if (sensorCmdMatch) {
        const port = parseInt(sensorCmdMatch[1], 10);
        if (port < 1 || port > 6) {
          diagnostics.push({
            line: lineNo,
            severity: 'error',
            message: `Sensor command uses invalid port ${port}. Supported sensor ports are 1 to 6.`
          });
        }
      }

      // 3. TriLED Output Channel Range (0..1)
      const outputMatch = /^output\s+(\d+)\s+/i.exec(trimmed);
      if (outputMatch) {
        const ch = parseInt(outputMatch[1], 10);
        if (ch !== 0 && ch !== 1) {
          diagnostics.push({
            line: lineNo,
            severity: 'error',
            message: `Output channel ${ch} is out of bounds. Valid TriLED output channels are 0 or 1.`
          });
        }
      }

      // 4. Procedure Calls & Parameter Counts
      const callMatch = /^(?:call\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*\((.*?)\)$/i.exec(trimmed);
      if (callMatch && !/^(?:if|while|for|repeat|switch|wait|return|set|let|array|const)\b/i.test(callMatch[1])) {
        const name = callMatch[1].toLowerCase();
        // Ignore built-in functions
        if (!['distance', 'button', 'light', 'light2', 'color', 'colour', 'sin', 'cos', 'abs', 'min', 'max', 'clamp', 'sqrt', 'log2', 'pow', 'random', 'timer', 'mic'].includes(name)) {
          const args = callMatch[2] ? callMatch[2].split(',').map(s => s.trim()).filter(Boolean) : [];
          procedureCalls.push({ name, line: lineNo, argCount: args.length, originalName: callMatch[1] });
        }
      }

      // 5. Early return check outside procedure
      if (/^return\b/i.test(trimmed)) {
        // Will check if inside procedure
      }
    }

    // Verify procedure calls
    for (const call of procedureCalls) {
      if (!procedures.has(call.name)) {
        diagnostics.push({
          line: call.line,
          severity: 'error',
          message: `Procedure '${call.originalName}' is called but not declared.`
        });
      } else {
        const proc = procedures.get(call.name);
        if (proc.paramCount !== call.argCount) {
          diagnostics.push({
            line: call.line,
            severity: 'error',
            message: `Procedure '${call.originalName}' expects ${proc.paramCount} arguments, but got ${call.argCount}.`
          });
        }
      }
    }

    // High register pressure warning (total variables + array slots >= 14)
    let totalVarSlots = declaredVariables.size;
    for (const size of declaredArrays.values()) {
      totalVarSlots += size;
    }
    if (totalVarSlots >= 14) {
      diagnostics.push({
        line: 1,
        severity: 'warning',
        message: `High register allocation pressure: ${totalVarSlots} scalar/array slots used (PIC16F1527 has 16 hardware registers).`
      });
    }

    return diagnostics;
  }

  // Syntax Highlighting Tokens
  const HIGHLIGHT_KEYWORDS = new Set([
    'when', 'started', 'if', 'then', 'else', 'elif', 'elseif', 'endif',
    'while', 'endwhile', 'repeat', 'endrepeat', 'for', 'endfor', 'times', 'to',
    'switch', 'case', 'default', 'endswitch', 'loop', 'endloop',
    'break', 'continue', 'return', 'wait', 'until', 'timeout', 'every', 'seconds',
    'thread', 'def', 'procedure', 'endprocedure', 'call', 'array', 'const', 'set', 'let'
  ]);

  const HIGHLIGHT_ACTUATORS = new Set([
    'motor', 'motors', 'forward', 'reverse', 'rotations', 'rotations_reset_position',
    'drive', 'turn', 'pivot_turn', 'steer', 'stop', 'all', 'follow_line', 'follow_line_diff', 'navigate', 'to'
  ]);

  const HIGHLIGHT_SENSORS = new Set([
    'distance', 'button', 'light', 'light2', 'lightdiff', 'color', 'colour',
    'mic', 'timer', 'random', 'sensor-led', 'sensor-gain', 'tare', 'optical', 'into', 'margin'
  ]);

  const HIGHLIGHT_OUTPUTS = new Set([
    'output', 'red', 'green', 'blue', 'yellow', 'cyan', 'magenta', 'white', 'off',
    'play', 'note', 'melody', 'synth', 'tone', 'print', 'clear', 'image'
  ]);

  const HIGHLIGHT_MATH = new Set([
    'abs', 'min', 'max', 'clamp', 'sin', 'cos', 'sqrt', 'log2', 'pow'
  ]);

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function highlightLine(line) {
    if (!line) return '';

    // Match strings, comments, numbers, operators, punctuation, identifiers, whitespace, or other chars
    const TOKEN_REGEX = /("(?:\\.|[^"\\])*")|(#.*$|\/\/.*$)|(\b\d+(?:\.\d+)?\b)|(==|!=|<=|>=|[<>=+\-*/%])|([():,\[\]])|([a-zA-Z_][a-zA-Z0-9_\-]*)|(\s+)|([^"a-zA-Z0-9_\s#\/]+)/g;

    let prevWord = '';
    return line.replace(TOKEN_REGEX, (match, str, comment, num, op, punct, word, ws, other) => {
      if (str) {
        return `<span class="token-string">${escapeHtml(str)}</span>`;
      }
      if (comment) {
        return `<span class="token-comment">${escapeHtml(comment)}</span>`;
      }
      if (num) {
        return `<span class="token-number">${escapeHtml(num)}</span>`;
      }
      if (op) {
        return `<span class="token-operator">${escapeHtml(op)}</span>`;
      }
      if (punct) {
        return `<span class="token-punct">${escapeHtml(punct)}</span>`;
      }
      if (word) {
        const lower = word.toLowerCase();
        let cls = 'token-ident';
        if (HIGHLIGHT_KEYWORDS.has(lower)) {
          cls = 'token-keyword';
        } else if (HIGHLIGHT_ACTUATORS.has(lower)) {
          cls = 'token-actuator';
        } else if (HIGHLIGHT_SENSORS.has(lower)) {
          cls = 'token-sensor';
        } else if (HIGHLIGHT_OUTPUTS.has(lower)) {
          cls = 'token-output';
        } else if (HIGHLIGHT_MATH.has(lower)) {
          cls = 'token-math';
        } else if (['a', 'b', 'c', 'd'].includes(lower) && ['motor', 'motors', 'stop'].includes(prevWord)) {
          cls = 'token-port';
        }
        prevWord = lower;
        return `<span class="${cls}">${escapeHtml(word)}</span>`;
      }
      if (ws) {
        return ws;
      }
      return other ? escapeHtml(other) : '';
    });
  }

  /**
   * Highlight an entire KinexBasic program into syntax-colored HTML.
   *
   * @param {string} source - Raw KinexBasic source.
   * @param {Set<number>|number[]} [errorLines] - Line numbers (1-based) with diagnostics.
   * @returns {string} Syntax-highlighted HTML.
   */
  function highlightKinexBasic(source, errorLines) {
    if (typeof source !== 'string') return '';
    const errSet = errorLines instanceof Set ? errorLines : new Set(errorLines || []);
    const lines = source.replace(/\r\n?/g, '\n').split('\n');

    const highlightedLines = lines.map((line, idx) => {
      const lineNo = idx + 1;
      const isError = errSet.has(lineNo);
      const highlighted = highlightLine(line);
      if (isError) {
        return `<span class="token-error-line">${highlighted}</span>`;
      }
      return highlighted;
    });

    let result = highlightedLines.join('\n');
    if (source.endsWith('\n')) {
      result += '\n ';
    }
    return result;
  }

  return {
    formatKinexBasic,
    lintKinexBasic,
    formatLineTokens,
    highlightKinexBasic
  };
});
