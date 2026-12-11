/**
 * Pure-JavaScript Symbolic IR, Two-Pass Assembler, XML Parser & RPN Compiler
 * for the K'NEX Control Box Bytecode Compiler.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexBytecodeIr = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const Opcode = Object.freeze({
    THREAD_START: 0x01,
    PROCEDURE_START: 0x02,
    STOP_THREAD: 0x03,
    STOP_ALL_THREADS: 0x04,
    GOSUB: 0x05,
    RETURN: 0x06,
    NOP: 0x07,
    SET_OUTPUTS: 0x08,
    SET_MOTORS: 0x09,
    OUTPUT_SOUND: 0x0A,
    OUTPUT_IMAGE: 0x0B,
    WAIT: 0x0C,
    MAKE: 0x0D,
    DECISION: 0x0E,
    OUTPUT_TEXT: 0x0F,
  });

  const GOTO_FLAG = 0x80;
  const PROGRAM_HEADER_LENGTH = 136;
  const CONTROL_PROGRAM_CAPACITY = 0x8000; // 32 KB
  const IMAGE_AREA_CAPACITY = 0x8000; // 32 KB
  const SOUND_AREA_CAPACITY = 0x20000; // 128 KB (131072 bytes)
  const MAX_COMPILER_NAME_LENGTH = 25;
  const MAX_WORKSPACE_XML_LENGTH = 1048576;
  const CMP_MAP = Object.freeze({ '==': 0, '!=': 1, '>': 2, '>=': 3, '<': 4, '<=': 5 });

  // ---------------------------------------------------------------------------
  // Lightweight XML Parser (works identically in Browser & Node.js)
  // ---------------------------------------------------------------------------

  function decodeXmlEntities(str) {
    return str
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }

  function parseXmlTree(xmlString) {
    if (typeof xmlString !== 'string' || !xmlString.trim()) {
      throw new Error('Workspace XML must be present.');
    }
    if (xmlString.length > MAX_WORKSPACE_XML_LENGTH) {
      throw new Error('Workspace XML must be smaller than 1 MB.');
    }
    const upper = xmlString.toUpperCase();
    if (upper.includes('<!DOCTYPE') || upper.includes('<!ENTITY')) {
      throw new Error('Workspace XML must not contain a DTD or entity declaration.');
    }

    let stripped = xmlString.replace(/<\?[\s\S]*?\?>/g, '');
    let previous;
    do {
      previous = stripped;
      stripped = stripped.replace(/<!--[\s\S]*?-->/g, '');
    } while (stripped !== previous);
    if (stripped.includes('<!--') || stripped.includes('-->')) {
      throw new Error('Workspace XML contains malformed or unclosed XML comments.');
    }
    stripped = stripped.trim();

    const stack = [];
    let rootNode = null;
    const tokenRe = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    let match;

    while ((match = tokenRe.exec(stripped)) !== null) {
      if (match[5] !== undefined) {
        if (stack.length > 0) {
          stack[stack.length - 1].text += decodeXmlEntities(match[5]);
        }
        continue;
      }

      const isClosing = match[1] === '/';
      const rawTag = match[2];
      const tag = rawTag.includes(':') ? rawTag.split(':').pop() : rawTag;
      const attrStr = match[3] || '';
      const selfClosing = match[4] === '/';

      if (isClosing) {
        if (stack.length === 0 || stack[stack.length - 1].tag !== tag) {
          throw new Error(`Invalid Blockly workspace XML: mismatched closing tag </${rawTag}>.`);
        }
        stack.pop();
        continue;
      }

      const attrs = {};
      const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let aMatch;
      while ((aMatch = attrRe.exec(attrStr)) !== null) {
        attrs[aMatch[1]] = decodeXmlEntities(aMatch[2] !== undefined ? aMatch[2] : aMatch[3]);
      }

      const node = { tag, attrs, children: [], text: '' };
      if (stack.length === 0) {
        if (rootNode !== null) {
          throw new Error('Invalid Blockly workspace XML: multiple root elements.');
        }
        rootNode = node;
      } else {
        stack[stack.length - 1].children.push(node);
      }

      if (!selfClosing) {
        stack.push(node);
      }
    }

    if (stack.length > 0 || !rootNode) {
      throw new Error('Invalid Blockly workspace XML.');
    }
    if (rootNode.tag !== 'xml') {
      throw new Error('Request must contain Blockly workspace XML.');
    }
    return rootNode;
  }

  function childElements(node, tagName) {
    return (node.children || []).filter((c) => !tagName || c.tag === tagName);
  }

  function fieldValue(block, name, defaultVal) {
    for (const f of childElements(block, 'field')) {
      if (f.attrs.name === name) {
        return (f.text || '').trim();
      }
    }
    return defaultVal;
  }

  function firstStatementBlock(block, name) {
    const matches = (block.children || []).filter(
      (c) => (c.tag === 'statement' || c.tag === 'value') && c.attrs.name === name
    );
    if (matches.length > 1) {
      throw new Error(`Block has more than one "${name}" input.`);
    }
    if (matches.length === 0) return null;
    const nested = (matches[0].children || []).filter(
      (c) => c.tag === 'block' || c.tag === 'shadow'
    );
    if (nested.length > 1) {
      throw new Error(`Block input "${name}" contains multiple blocks.`);
    }
    return nested[0] || null;
  }

  function makeBlockNode(type, fields) {
    const children = Object.entries(fields).map(([name, val]) => ({
      tag: 'field',
      attrs: { name },
      children: [],
      text: String(val),
    }));
    return { tag: 'block', attrs: { type }, children, text: '' };
  }

  function* iterBlocks(node) {
    if (node.tag === 'block') yield node;
    for (const c of node.children || []) {
      yield* iterBlocks(c);
    }
  }

  // ---------------------------------------------------------------------------
  // Binary Helpers & Two-Pass Symbolic Assembler (IR -> Bytecode)
  // ---------------------------------------------------------------------------

  function float32Be(value) {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setFloat32(0, value, false);
    return Array.from(new Uint8Array(buf));
  }

  function u16Be(value) {
    return [(value >> 8) & 0xFF, value & 0xFF];
  }

  function encodeUtf16Be(str) {
    const out = [];
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      out.push((code >> 8) & 0xFF, code & 0xFF);
    }
    return out;
  }

  function bytesToBase64(bytes) {
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(bytes).toString('base64');
    }
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray ? bytes.subarray(i, i + chunk) : bytes.slice(i, i + chunk));
    }
    return btoa(binary);
  }

  class Label {
    constructor(name) {
      this.kind = 'label';
      this.name = name;
    }
  }

  class Instruction {
    constructor(opcode, compileId, operands = [], gotoTarget = null, comment = '') {
      this.kind = 'instruction';
      this.opcode = opcode;
      this.compileId = compileId;
      this.operands = operands;
      this.gotoTarget = gotoTarget;
      this.comment = comment;
    }
  }

  class ProgramIR {
    constructor(programName = 'Blockly Program') {
      this.items = [];
      this.programName = programName;
      this.requiredMotors = new Set();
      this.requiredOutputs = new Set();
      this.requiredSensors = new Map();
      this.configuredSensorLeds = new Map();
      this.configuredSensorGains = new Map();
      this.threadEntries = [];
    }

    addInstruction(instr) {
      this.items.push(instr);
      return instr;
    }

    addLabel(nameOrLabel) {
      const lbl = nameOrLabel instanceof Label ? nameOrLabel : new Label(nameOrLabel);
      this.items.push(lbl);
      return lbl;
    }
  }

  function assembleIR(ir, baseAddress = PROGRAM_HEADER_LENGTH) {
    const labelAddresses = new Map();
    let currentAddress = baseAddress;

    // Pass 1: compute byte offsets
    for (const item of ir.items) {
      if (item.kind === 'label') {
        if (labelAddresses.has(item.name)) {
          throw new Error(`Duplicate label definition: ${item.name}`);
        }
        labelAddresses.set(item.name, currentAddress);
        continue;
      }
      let instrLen = 3; // 1 byte header + 2 bytes compileId
      for (const op of item.operands) {
        if (Array.isArray(op) || op instanceof Uint8Array) {
          instrLen += op.length;
        } else if (typeof op === 'number') {
          instrLen += 1;
        } else if (op instanceof Label) {
          instrLen += 2;
        } else {
          throw new Error(`Unsupported operand in instruction: ${op}`);
        }
      }
      if (item.gotoTarget !== null) {
        instrLen += 2;
      }
      currentAddress += instrLen;
    }

    // Pass 2: emit bytes
    const code = [];
    for (const item of ir.items) {
      if (item.kind === 'label') continue;
      let header = item.opcode & 0x7F;
      if (item.gotoTarget !== null) {
        header |= GOTO_FLAG;
      }
      code.push(header, ...u16Be(item.compileId));

      for (const op of item.operands) {
        if (Array.isArray(op) || op instanceof Uint8Array) {
          for (let i = 0; i < op.length; i++) code.push(op[i] & 0xFF);
        } else if (typeof op === 'number') {
          code.push(op & 0xFF);
        } else if (op instanceof Label) {
          if (!labelAddresses.has(op.name)) {
            throw new Error(`Undefined label referenced in operand: ${op.name}`);
          }
          code.push(...u16Be(labelAddresses.get(op.name)));
        }
      }

      if (item.gotoTarget !== null) {
        if (!labelAddresses.has(item.gotoTarget.name)) {
          throw new Error(`Undefined goto target label: ${item.gotoTarget.name}`);
        }
        code.push(...u16Be(labelAddresses.get(item.gotoTarget.name)));
      }
    }

    return { code: new Uint8Array(code), labelAddresses };
  }

  // ---------------------------------------------------------------------------
  // RPN Expression Compiler & Condition Parser
  // ---------------------------------------------------------------------------

  function compileExpression(expression, name, minimum = null, maximum = null, variables = null, requiredSensors = null) {
    if (typeof expression !== 'string' || !expression || expression.length > 128 || /[\x00-\x1f]/.test(expression)) {
      throw new Error(`${name} must be present, at most 128 characters, and contain no control characters.`);
    }

    let pos = 0;
    const peek = () => {
      while (pos < expression.length && /\s/.test(expression[pos])) pos++;
      return pos < expression.length ? expression[pos] : '';
    };
    const consume = () => {
      const ch = peek();
      if (ch) pos++;
      return ch;
    };

    function parseExpr(depth = 0) {
      if (depth > 32) throw new Error(`${name} expression is nested too deeply.`);
      let { code, constants } = parseTerm(depth);
      while (peek() === '+' || peek() === '-') {
        const op = consume();
        const right = parseTerm(depth);
        code = code.concat(right.code, [op === '+' ? 0x01 : 0x02]);
        constants = constants.concat(right.constants);
      }
      return { code, constants };
    }

    function parseTerm(depth) {
      let { code, constants } = parseFactor(depth);
      while (peek() === '*' || peek() === '/' || peek() === '%') {
        const op = consume();
        const right = parseFactor(depth);
        if (op === '%') {
          if (constants.length === 1 && right.constants.length === 1 && code[0] === 0x07 && right.code[0] === 0x07) {
            if (right.constants[0] === 0) throw new Error('Modulo by zero is not allowed.');
            const modVal = constants[0] % right.constants[0];
            return { code: [0x07, ...float32Be(modVal)], constants: [modVal] };
          }
          throw new Error(`${name} with runtime variables does not support modulo opcode in RPN.`);
        }
        code = code.concat(right.code, [op === '*' ? 0x03 : 0x04]);
        constants = constants.concat(right.constants);
      }
      return { code, constants };
    }

    function parseFactor(depth) {
      const unaryMinus = peek() === '-';
      if (unaryMinus) consume();
      const atom = parseAtom(depth);
      if (unaryMinus) atom.code.push(0x05);
      return atom;
    }

    function parseAtom(depth) {
      if (peek() === '(') {
        consume();
        const inner = parseExpr(depth + 1);
        if (consume() !== ')') throw new Error(`${name} expression has unmatched parentheses.`);
        return inner;
      }

      if (/[A-Za-z_]/.test(peek())) {
        let token = '';
        while (peek() && /[A-Za-z0-9_]/.test(peek())) token += consume();
        const lower = token.toLowerCase();

        // Constant-folded math functions
        if (peek() === '(' && ['abs', 'sin', 'cos', 'sqrt', 'log2', 'min', 'max', 'clamp', 'pow'].includes(lower)) {
          consume();
          const args = [parseExpr(depth + 1)];
          while (peek() === ',') {
            consume();
            args.push(parseExpr(depth + 1));
          }
          if (consume() !== ')') throw new Error(`Expected ')' in ${lower}() in ${name} expression.`);
          if (args.every((a) => a.constants.length === 1 && a.code[0] === 0x07)) {
            const vals = args.map((a) => a.constants[0]);
            let res = 0;
            if (lower === 'abs') res = Math.abs(vals[0]);
            else if (lower === 'sin') res = Number(Math.sin((vals[0] * Math.PI) / 180).toFixed(6));
            else if (lower === 'cos') res = Number(Math.cos((vals[0] * Math.PI) / 180).toFixed(6));
            else if (lower === 'sqrt') {
              if (vals[0] < 0) throw new Error('sqrt() domain error.');
              res = Number(Math.sqrt(vals[0]).toFixed(6));
            } else if (lower === 'log2') {
              if (vals[0] <= 0) throw new Error('log2() domain error.');
              res = Number(Math.log2(vals[0]).toFixed(6));
            } else if (lower === 'min') res = Math.min(vals[0], vals[1]);
            else if (lower === 'max') res = Math.max(vals[0], vals[1]);
            else if (lower === 'clamp') res = Math.min(Math.max(vals[0], vals[1]), vals[2]);
            else if (lower === 'pow') res = Number(Math.pow(vals[0], vals[1]).toFixed(6));
            return { code: [0x07, ...float32Be(res)], constants: [res] };
          }
          throw new Error(`${lower}() with runtime variables must be assigned via 'set var = ${lower}(...)'.`);
        }

        const sensorFns = new Set([
          'distance', 'sensor', 'button', 'switch',
          'light', 'light1', 'light2', 'lightdiff', 'light_diff',
          'color', 'colour', 'color1', 'colour1', 'color2', 'colour2',
          'colorrange', 'colourrange', 'color_range', 'colour_range', 'sound',
        ]);
        if (peek() === '(' && sensorFns.has(lower)) {
          consume();
          let portStr = '';
          while (/\d/.test(peek())) portStr += consume();
          if (!portStr) throw new Error(`Sensor port number expected in ${name} expression.`);
          if (consume() !== ')') throw new Error(`Expected ')' after sensor port in ${name} expression.`);
          const port = parseInt(portStr, 10);
          if (lower === 'sound' && port === 7) return { code: [0x08, 0x76], constants: [] };
          if (port < 1 || port > 6) throw new Error(`Sensor port ${port} must be from 1 to 6.`);

          const regSensor = (sid) => {
            if (requiredSensors) {
              if (requiredSensors.has(port) && requiredSensors.get(port) !== sid && !(sid === 1 && requiredSensors.get(port) === 2)) {
                throw new Error(`Port ${port} has conflicting sensor types.`);
              }
              if (!requiredSensors.has(port)) requiredSensors.set(port, sid);
            }
          };

          if (lower === 'distance' || lower === 'sensor') {
            regSensor(1);
            return { code: [0x08, port - 1], constants: [] };
          }
          if (['color1', 'colour1', 'color', 'colour'].includes(lower)) {
            regSensor(2);
            return { code: [0x08, 0x10 | (port - 1)], constants: [] };
          }
          if (['color2', 'colour2'].includes(lower)) {
            regSensor(2);
            return { code: [0x08, 0x20 | (port - 1)], constants: [] };
          }
          if (lower === 'light' || lower === 'light1') {
            regSensor(2);
            return { code: [0x08, 0x30 | (port - 1)], constants: [] };
          }
          if (lower === 'light2') {
            regSensor(2);
            return { code: [0x08, 0x40 | (port - 1)], constants: [] };
          }
          if (lower === 'lightdiff' || lower === 'light_diff') {
            regSensor(2);
            return { code: [0x08, 0x50 | (port - 1)], constants: [] };
          }
          if (lower === 'button' || lower === 'switch') {
            regSensor(3);
            return { code: [0x08, 0x60 | (port - 1)], constants: [] };
          }
          if (lower === 'sound') {
            return { code: [0x08, 0x70 | (port - 1)], constants: [] };
          }
          regSensor(2);
          return { code: [0x08, 0xC0 | (port - 1)], constants: [] };
        }

        if (lower === 'mic' || lower === 'microphone') {
          if (peek() === '(') {
            consume();
            if (consume() !== ')') throw new Error(`Expected '()' after ${token}.`);
          }
          return { code: [0x08, 0x76], constants: [] };
        }

        if (['elapsed_time', 'timer', 'time', 'elapsed_seconds'].includes(lower)) {
          if (peek() === '(') {
            consume();
            if (consume() !== ')') throw new Error(`Expected '()' after ${token}.`);
          }
          return { code: [0x06, 0xFA], constants: [] };
        }

        if (lower === 'random' || lower === 'rand') {
          if (peek() === '(') {
            consume();
            if (consume() !== ')') throw new Error(`Expected '()' after ${token}.`);
          }
          return { code: [0x06, 0xFB], constants: [] };
        }

        if (peek() === '[') {
          consume();
          let idxStr = '';
          while (peek() && peek() !== ']') idxStr += consume();
          if (consume() !== ']') throw new Error(`Expected ']' after array index in ${name} expression.`);
          const cleanIdx = idxStr.trim();
          if (!/^\d+$/.test(cleanIdx)) {
            throw new Error(`Dynamic array index '${cleanIdx}' in '${lower}[${cleanIdx}]' must be assigned via 'set var = ${lower}[...]'.`);
          }
          const slotName = `_arr_${lower}_${parseInt(cleanIdx, 10)}`;
          if (variables && Object.prototype.hasOwnProperty.call(variables, slotName)) {
            return { code: [0x06, variables[slotName]], constants: [] };
          }
          throw new Error(`Undefined array element '${lower}[${cleanIdx}]' in ${name} expression.`);
        }

        if (variables && Object.prototype.hasOwnProperty.call(variables, lower)) {
          return { code: [0x06, variables[lower]], constants: [] };
        }

        throw new Error(`Unsupported symbol '${token}' in ${name} expression.`);
      }

      let numStr = '';
      while (peek() && /[\d.]/.test(peek())) numStr += consume();
      if (!numStr) {
        throw new Error(`${name} expression supports numeric literals, variables, sensors, and arithmetic only.`);
      }
      const val = Number(numStr);
      if (!Number.isFinite(val)) throw new Error(`${name} expression contains an invalid number.`);
      return { code: [0x07, ...float32Be(val)], constants: [val] };
    }

    const { code, constants } = parseExpr(0);
    if (peek()) throw new Error(`${name} expression has invalid syntax near '${peek()}'.`);
    if (constants.length === 1 && minimum !== null && maximum !== null) {
      if (constants[0] < minimum || constants[0] > maximum) {
        throw new Error(`${name} must be from ${minimum} to ${maximum}.`);
      }
    }
    return [...code, 0x10];
  }

  function compileSimpleNumber(expr, name, min, max) {
    return compileExpression(String(expr), name, min, max);
  }

  function parseCondition(expression) {
    if (typeof expression !== 'string' || !expression.trim() || expression.length > 512 || /[\x00-\x1f]/.test(expression)) {
      throw new Error('Boolean condition must be present and 512 characters or fewer.');
    }
    let expr = expression.trim();
    while (expr.startsWith('(') && expr.endsWith(')')) {
      let depth = 0;
      let wrapsAll = true;
      for (let i = 0; i < expr.length; i++) {
        if (expr[i] === '(') depth++;
        else if (expr[i] === ')') {
          depth--;
          if (depth === 0 && i < expr.length - 1) {
            wrapsAll = false;
            break;
          }
        }
      }
      if (wrapsAll) expr = expr.slice(1, -1).trim();
      else break;
    }

    const splitOp = (s, opStr) => {
      let depth = 0;
      const parts = [];
      let last = 0;
      for (let i = 0; i < s.length; i++) {
        if (s[i] === '(') depth++;
        else if (s[i] === ')') depth--;
        else if (
          depth === 0 &&
          s.slice(i, i + opStr.length).toLowerCase() === opStr &&
          (i === 0 || /\s/.test(s[i - 1])) &&
          (i + opStr.length === s.length || /\s/.test(s[i + opStr.length]))
        ) {
          parts.push(s.slice(last, i).trim());
          i += opStr.length - 1;
          last = i + 1;
        }
      }
      if (parts.length > 0) {
        parts.push(s.slice(last).trim());
        return parts;
      }
      return null;
    };

    const orParts = splitOp(expr, 'or');
    if (orParts) return { type: 'or', children: orParts.map(parseCondition) };
    const andParts = splitOp(expr, 'and');
    if (andParts) return { type: 'and', children: andParts.map(parseCondition) };
    if (/^not\b/i.test(expr)) {
      const rest = expr.slice(3).trim();
      if (!rest) throw new Error('Expected a condition after "not".');
      return { type: 'not', child: parseCondition(rest) };
    }

    const m = expr.match(/^(.*?)\s*(==|!=|<=|>=|<|>)\s*(.*?)$/);
    if (!m || !m[1].trim() || !m[3].trim()) {
      throw new Error('Conditions must compare numeric expressions using ==, !=, <, <=, >, or >=.');
    }
    return {
      type: 'compare',
      left: m[1].trim().toLowerCase(),
      op: m[2],
      right: m[3].trim().toLowerCase(),
    };
  }

  return {
    Opcode,
    GOTO_FLAG,
    PROGRAM_HEADER_LENGTH,
    CONTROL_PROGRAM_CAPACITY,
    IMAGE_AREA_CAPACITY,
    SOUND_AREA_CAPACITY,
    MAX_COMPILER_NAME_LENGTH,
    MAX_WORKSPACE_XML_LENGTH,
    CMP_MAP,
    decodeXmlEntities,
    parseXmlTree,
    childElements,
    fieldValue,
    firstStatementBlock,
    makeBlockNode,
    iterBlocks,
    float32Be,
    u16Be,
    encodeUtf16Be,
    bytesToBase64,
    Label,
    Instruction,
    ProgramIR,
    assembleIR,
    compileExpression,
    compileSimpleNumber,
    parseCondition,
  };
});
