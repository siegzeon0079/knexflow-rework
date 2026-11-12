/**
 * K'NEX Flow — IEC 61131-3 Ladder Diagram (LD) Core Graph Model & Scan-Cycle Evaluator
 *
 * Implements a pure, DOM-independent industrial ladder logic model conforming
 * to IEC 61131-3 standards. Supports sequential rungs, Normally Open (NO) and
 * Normally Closed (NC) contacts, edge detection (Positive/Negative transitions),
 * Normal, Negated, Set/Latch, and Reset/Unlatch coils, parallel OR branches,
 * and IEC function blocks (TON on-delay timer, TOF off-delay timer, CTU count-up
 * counter, and CMP comparison blocks).
 *
 * Includes a deterministic 3-phase PLC scan-cycle simulation engine:
 *   1. Input Scan: reads physical process image (%I inputs).
 *   2. Logic Solve: top-to-bottom, left-to-right power flow propagation.
 *   3. Output Update: writes process image outputs (%Q coils and %M memory).
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexLdModel = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // --- Unique Identifier Generator ---
  let _idCounter = 0;
  function generateId(prefix = 'elem') {
    _idCounter += 1;
    return `${prefix}_${Date.now().toString(36)}_${_idCounter.toString(36)}`;
  }

  // --- Element Types ---
  const ElementType = Object.freeze({
    CONTACT: 'contact',
    COIL: 'coil',
    BRANCH: 'branch',
    BLOCK: 'block'
  });

  const ContactType = Object.freeze({
    NO: 'NO',             // Normally Open: --[ ]--
    NC: 'NC',             // Normally Closed: --[/]--
    RISING: 'RISING',     // Positive edge transition: --[P]--
    FALLING: 'FALLING'    // Negative edge transition: --[N]--
  });

  const CoilType = Object.freeze({
    NORMAL: 'NORMAL',     // Normal output: --( )--
    NEGATED: 'NEGATED',   // Inverted output: --(/)--
    SET: 'SET',           // Latch / Set: --(S)--
    RESET: 'RESET'        // Unlatch / Reset: --(R)--
  });

  const BlockType = Object.freeze({
    TON: 'TON',           // Timer On-Delay
    TOF: 'TOF',           // Timer Off-Delay
    CTU: 'CTU',           // Count-Up Counter
    CMP: 'CMP'            // Numeric / Threshold Comparison
  });

  // --- Contact Definition ---
  class Contact {
    constructor({
      id = null,
      contactType = ContactType.NO,
      tag = '%I1.1',
      label = '',
      description = ''
    } = {}) {
      this.id = id || generateId('c');
      this.type = ElementType.CONTACT;
      const normalizedType = String(contactType).toUpperCase();
      if (normalizedType === 'P') {
        this.contactType = ContactType.RISING;
      } else if (normalizedType === 'N') {
        this.contactType = ContactType.FALLING;
      } else {
        this.contactType = ContactType[normalizedType] || ContactType.NO;
      }
      this.tag = String(tag || '');
      this.label = String(label || this.tag);
      this.description = String(description || '');
    }

    toJSON() {
      return {
        id: this.id,
        type: this.type,
        contactType: this.contactType,
        tag: this.tag,
        label: this.label,
        description: this.description
      };
    }

    static fromJSON(data) {
      return new Contact(data);
    }
  }

  // --- Coil Definition ---
  class Coil {
    constructor({
      id = null,
      coilType = CoilType.NORMAL,
      tag = '%Q0.0',
      label = '',
      description = ''
    } = {}) {
      this.id = id || generateId('q');
      this.type = ElementType.COIL;
      const normalizedType = String(coilType).toUpperCase();
      if (normalizedType === 'COIL') {
        this.coilType = CoilType.NORMAL;
      } else if (normalizedType === 'LATCH') {
        this.coilType = CoilType.SET;
      } else if (normalizedType === 'UNLATCH') {
        this.coilType = CoilType.RESET;
      } else {
        this.coilType = CoilType[normalizedType] || CoilType.NORMAL;
      }
      this.tag = String(tag || '');
      this.label = String(label || this.tag);
      this.description = String(description || '');
    }

    toJSON() {
      return {
        id: this.id,
        type: this.type,
        coilType: this.coilType,
        tag: this.tag,
        label: this.label,
        description: this.description
      };
    }

    static fromJSON(data) {
      return new Coil(data);
    }
  }

  // --- Parallel Branch Definition ---
  class ParallelBranch {
    constructor({
      id = null,
      branches = []
    } = {}) {
      this.id = id || generateId('br');
      this.type = ElementType.BRANCH;
      // branches is an array of paths, where each path is an array of series elements
      this.branches = (branches || []).map(path => {
        if (!Array.isArray(path)) return [];
        return path.map(item => instantiateElement(item));
      });
      if (this.branches.length === 0) {
        this.branches = [[], []];
      }
    }

    addBranchPath(elements = []) {
      this.branches.push(elements.map(item => instantiateElement(item)));
      return this;
    }

    toJSON() {
      return {
        id: this.id,
        type: this.type,
        branches: this.branches.map(path => path.map(elem => elem.toJSON ? elem.toJSON() : elem))
      };
    }

    static fromJSON(data) {
      return new ParallelBranch(data);
    }
  }

  // --- Function Block Definition ---
  class FunctionBlock {
    constructor({
      id = null,
      blockType = BlockType.TON,
      tag = 'T1',
      parameters = {},
      label = '',
      description = ''
    } = {}) {
      this.id = id || generateId('fb');
      this.type = ElementType.BLOCK;
      const normalizedType = String(blockType).toUpperCase();
      this.blockType = BlockType[normalizedType] || BlockType.TON;
      this.tag = String(tag || this.id);
      this.label = String(label || `${this.blockType} ${this.tag}`);
      this.description = String(description || '');
      this.parameters = Object.assign({}, parameters);

      // Default parameters based on block type
      if (this.blockType === BlockType.TON || this.blockType === BlockType.TOF) {
        if (typeof this.parameters.PT !== 'number') {
          this.parameters.PT = Number(this.parameters.PT) || 1000; // ms
        }
      } else if (this.blockType === BlockType.CTU) {
        if (typeof this.parameters.PV !== 'number') {
          this.parameters.PV = Number(this.parameters.PV) || 10;
        }
        if (this.parameters.resetTag === undefined) {
          this.parameters.resetTag = '';
        }
      } else if (this.blockType === BlockType.CMP) {
        this.parameters.op = this.parameters.op || '<';
        this.parameters.in1 = this.parameters.in1 !== undefined ? this.parameters.in1 : '%I1';
        this.parameters.in2 = this.parameters.in2 !== undefined ? this.parameters.in2 : 100;
      }
    }

    toJSON() {
      return {
        id: this.id,
        type: this.type,
        blockType: this.blockType,
        tag: this.tag,
        parameters: Object.assign({}, this.parameters),
        label: this.label,
        description: this.description
      };
    }

    static fromJSON(data) {
      return new FunctionBlock(data);
    }
  }

  // --- Element Instantiation Helper ---
  function instantiateElement(data) {
    if (!data) return null;
    if (data instanceof Contact || data instanceof Coil || data instanceof ParallelBranch || data instanceof FunctionBlock) {
      return data;
    }
    const type = data.type || (data.contactType ? 'contact' : data.coilType ? 'coil' : data.blockType ? 'block' : data.branches ? 'branch' : '');
    switch (type) {
      case ElementType.CONTACT:
      case 'contact':
        return Contact.fromJSON(data);
      case ElementType.COIL:
      case 'coil':
        return Coil.fromJSON(data);
      case ElementType.BRANCH:
      case 'branch':
        return ParallelBranch.fromJSON(data);
      case ElementType.BLOCK:
      case 'block':
        return FunctionBlock.fromJSON(data);
      default:
        return data;
    }
  }

  // --- Rung Definition ---
  class Rung {
    constructor({
      id = null,
      index = 0,
      comment = '',
      enabled = true,
      elements = []
    } = {}) {
      this.id = id || generateId('rung');
      this.index = Number(index) || 0;
      this.comment = String(comment || '');
      this.enabled = enabled !== false;
      this.elements = (elements || []).map(elem => instantiateElement(elem)).filter(Boolean);
    }

    addElement(element) {
      const inst = instantiateElement(element);
      if (inst) {
        this.elements.push(inst);
      }
      return this;
    }

    insertElement(index, element) {
      const inst = instantiateElement(element);
      if (inst) {
        const idx = Math.max(0, Math.min(this.elements.length, index));
        this.elements.splice(idx, 0, inst);
      }
      return this;
    }

    removeElement(idOrIndex) {
      if (typeof idOrIndex === 'number') {
        if (idOrIndex >= 0 && idOrIndex < this.elements.length) {
          return this.elements.splice(idOrIndex, 1)[0];
        }
        return null;
      }
      const idx = this.elements.findIndex(e => e.id === idOrIndex);
      if (idx !== -1) {
        return this.elements.splice(idx, 1)[0];
      }
      return null;
    }

    toJSON() {
      return {
        id: this.id,
        index: this.index,
        comment: this.comment,
        enabled: this.enabled,
        elements: this.elements.map(e => e.toJSON ? e.toJSON() : e)
      };
    }

    static fromJSON(data) {
      return new Rung(data);
    }
  }

  // --- Ladder Diagram Graph Model ---
  class LadderDiagram {
    constructor({
      id = null,
      title = 'Ladder Diagram',
      description = '',
      rungs = [],
      tags = {}
    } = {}) {
      this.id = id || generateId('ld');
      this.title = String(title || 'Ladder Diagram');
      this.description = String(description || '');
      this.rungs = (rungs || []).map((r, idx) => {
        const rung = r instanceof Rung ? r : Rung.fromJSON(r);
        rung.index = idx;
        return rung;
      });
      this.tags = Object.assign({}, tags);
    }

    addRung(comment = '') {
      const rung = new Rung({
        index: this.rungs.length,
        comment: String(comment || '')
      });
      this.rungs.push(rung);
      return rung;
    }

    insertRung(index, rungData = {}) {
      const rung = rungData instanceof Rung ? rungData : new Rung(rungData);
      const targetIdx = Math.max(0, Math.min(this.rungs.length, index));
      this.rungs.splice(targetIdx, 0, rung);
      this._reindexRungs();
      return rung;
    }

    removeRung(idOrIndex) {
      let removed = null;
      if (typeof idOrIndex === 'number') {
        if (idOrIndex >= 0 && idOrIndex < this.rungs.length) {
          removed = this.rungs.splice(idOrIndex, 1)[0];
        }
      } else {
        const idx = this.rungs.findIndex(r => r.id === idOrIndex);
        if (idx !== -1) {
          removed = this.rungs.splice(idx, 1)[0];
        }
      }
      if (removed) {
        this._reindexRungs();
      }
      return removed;
    }

    findRung(id) {
      return this.rungs.find(r => r.id === id) || null;
    }

    _reindexRungs() {
      this.rungs.forEach((r, idx) => {
        r.index = idx;
      });
    }

    addTag(name, address, type = 'BOOL', description = '', initialValue = false) {
      this.tags[name] = {
        name,
        address,
        type,
        description,
        initialValue
      };
      return this;
    }

    resolveAddress(tagOrName) {
      if (!tagOrName) return '';
      if (this.tags[tagOrName] && this.tags[tagOrName].address) {
        return this.tags[tagOrName].address;
      }
      return tagOrName;
    }

    validate() {
      const errors = [];
      if (!Array.isArray(this.rungs)) {
        errors.push('Diagram rungs must be an array');
        return { valid: false, errors };
      }

      this.rungs.forEach((rung, rIdx) => {
        if (!rung.elements || !Array.isArray(rung.elements)) {
          errors.push(`Rung ${rIdx} (${rung.id}) elements must be an array`);
          return;
        }

        const coils = [];
        const checkElement = (elem, pathPrefix) => {
          if (!elem || !elem.type) {
            errors.push(`${pathPrefix}: element missing valid type`);
            return;
          }
          if (elem.type === ElementType.COIL) {
            coils.push(elem);
            if (!elem.tag) {
              errors.push(`${pathPrefix}: coil missing target tag`);
            }
          } else if (elem.type === ElementType.CONTACT) {
            if (!elem.tag) {
              errors.push(`${pathPrefix}: contact missing operand tag`);
            }
          } else if (elem.type === ElementType.BRANCH) {
            if (!Array.isArray(elem.branches) || elem.branches.length < 2) {
              errors.push(`${pathPrefix}: parallel branch must have at least 2 paths`);
            } else {
              elem.branches.forEach((branchPath, bIdx) => {
                branchPath.forEach((bElem, ebIdx) => {
                  checkElement(bElem, `${pathPrefix} branch[${bIdx}][${ebIdx}]`);
                });
              });
            }
          } else if (elem.type === ElementType.BLOCK) {
            if (!elem.tag) {
              errors.push(`${pathPrefix}: function block missing tag`);
            }
          }
        };

        rung.elements.forEach((elem, eIdx) => {
          checkElement(elem, `Rung ${rIdx} element[${eIdx}]`);
        });
      });

      return {
        valid: errors.length === 0,
        errors
      };
    }

    toJSON() {
      return {
        id: this.id,
        title: this.title,
        description: this.description,
        tags: Object.assign({}, this.tags),
        rungs: this.rungs.map(r => r.toJSON())
      };
    }

    serialize(indent = 2) {
      return JSON.stringify(this.toJSON(), null, indent);
    }

    static fromJSON(data) {
      if (typeof data === 'string') {
        data = JSON.parse(data);
      }
      return new LadderDiagram(data);
    }

    clone() {
      return LadderDiagram.fromJSON(this.toJSON());
    }
  }

  // --- Scan-Cycle Simulation Engine ---

  /**
   * Helper to resolve tag value from state table.
   * Supports:
   *  - direct tag match (e.g. 'StartPB' or '%I1.1')
   *  - alias resolution through diagram.tags
   *  - nested state objects (state.tags, state.inputs, state.outputs, state.memory)
   */
  function readTagValue(state, tag, diagram = null) {
    if (!state || tag === undefined || tag === null) return 0;
    if (tag === '%AlwaysTrue' || tag === 'TRUE' || tag === '1') return 1;

    // Check direct match in state
    if (tag in state) {
      return state[tag];
    }

    // Check in sub-tables if present
    if (state.tags && tag in state.tags) {
      return state.tags[tag];
    }
    if (state.inputs && tag in state.inputs) {
      return state.inputs[tag];
    }
    if (state.outputs && tag in state.outputs) {
      return state.outputs[tag];
    }
    if (state.memory && tag in state.memory) {
      return state.memory[tag];
    }

    // Resolve via diagram tag table if available
    if (diagram && diagram.tags && diagram.tags[tag]) {
      const mappedAddr = diagram.tags[tag].address;
      if (mappedAddr && mappedAddr !== tag) {
        return readTagValue(state, mappedAddr, null);
      }
    }

    // Reverse resolve: if tag is an address, check if any symbolic tag maps to it
    if (diagram && diagram.tags) {
      for (const [symName, symDef] of Object.entries(diagram.tags)) {
        if (symDef.address === tag) {
          if (symName in state) return state[symName];
          if (state.tags && symName in state.tags) return state.tags[symName];
        }
      }
    }

    return 0;
  }

  /**
   * Helper to write tag value into state table.
   * Updates state, state.outputs, and diagram-mapped aliases.
   */
  function writeTagValue(state, tag, value, diagram = null) {
    if (!state || tag === undefined || tag === null) return;

    state[tag] = value;

    if (state.tags) {
      state.tags[tag] = value;
    }

    // If tag starts with %Q, also mirror in state.outputs
    if (tag.startsWith('%Q') || tag.startsWith('%q')) {
      if (!state.outputs) state.outputs = {};
      state.outputs[tag] = value;
    } else if (tag.startsWith('%M') || tag.startsWith('%m')) {
      if (!state.memory) state.memory = {};
      state.memory[tag] = value;
    }

    // Also update any symbolic alias mapped to this address or vice versa
    if (diagram && diagram.tags) {
      if (diagram.tags[tag] && diagram.tags[tag].address) {
        const addr = diagram.tags[tag].address;
        state[addr] = value;
        if (state.tags) state.tags[addr] = value;
        if (addr.startsWith('%Q') || addr.startsWith('%q')) {
          if (!state.outputs) state.outputs = {};
          state.outputs[addr] = value;
        }
      }
      for (const [symName, symDef] of Object.entries(diagram.tags)) {
        if (symDef.address === tag) {
          state[symName] = value;
          if (state.tags) state.tags[symName] = value;
        }
      }
    }
  }

  /**
   * Evaluates comparison operation for CMP block.
   */
  function evaluateCompare(op, v1, v2) {
    const n1 = Number(v1);
    const n2 = Number(v2);
    switch (op) {
      case '<': return n1 < n2;
      case '<=': return n1 <= n2;
      case '==':
      case '=': return n1 === n2;
      case '!=':
      case '<>': return n1 !== n2;
      case '>': return n1 > n2;
      case '>=': return n1 >= n2;
      default: return false;
    }
  }

  /**
   * Evaluates a single scan cycle of an IEC 61131-3 Ladder Diagram.
   *
   * @param {LadderDiagram} diagram - The ladder diagram model.
   * @param {Object} state - Current variable and I/O state table.
   * @param {number} deltaTimeMs - Time elapsed since last scan cycle in ms (default: 20 ms for 50 Hz).
   * @param {Object} previousState - Previous scan cycle variable state (for edge detection and timers).
   * @returns {Object} { state, outputs, telemetry, cycleStats }
   */
  function evaluateScanCycle(diagram, state = {}, deltaTimeMs = 20, previousState = {}) {
    const startTime = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const currentState = Object.assign({}, state);
    const prevState = Object.assign({}, previousState);

    // Internal block runtime stores (timers, counters)
    if (!currentState._timers) currentState._timers = Object.assign({}, prevState._timers || {});
    if (!currentState._counters) currentState._counters = Object.assign({}, prevState._counters || {});

    const telemetry = {
      elements: {}, // [elemId]: { inPower, outPower, conducts, ... }
      rungs: {},    // [rungId]: { active, inPower, outPower }
      coils: {},    // [tag]: boolean value
      timestamp: Date.now()
    };

    let activeRungsCount = 0;

    // Evaluate each rung top-to-bottom
    diagram.rungs.forEach(rung => {
      if (!rung.enabled) {
        telemetry.rungs[rung.id] = {
          active: false,
          inPower: false,
          outPower: false
        };
        return;
      }

      // Left power rail is ALWAYS energized (true)
      let currentPower = true;

      // Helper to evaluate an element in series
      function solveElement(elem, inPower) {
        if (!elem) return false;

        const elemTelemetry = {
          id: elem.id,
          type: elem.type,
          inPower: inPower,
          outPower: false,
          conducts: false
        };

        if (elem.type === ElementType.CONTACT) {
          const currentVal = readTagValue(currentState, elem.tag, diagram);
          const previousVal = readTagValue(prevState, elem.tag, diagram);

          let conducts = false;
          switch (elem.contactType) {
            case ContactType.NO:
              conducts = Boolean(currentVal);
              break;
            case ContactType.NC:
              conducts = !Boolean(currentVal);
              break;
            case ContactType.RISING:
              conducts = Boolean(currentVal) && !Boolean(previousVal);
              break;
            case ContactType.FALLING:
              conducts = !Boolean(currentVal) && Boolean(previousVal);
              break;
            default:
              conducts = Boolean(currentVal);
          }

          elemTelemetry.conducts = conducts;
          elemTelemetry.outPower = inPower && conducts;
          elemTelemetry.tag = elem.tag;
          elemTelemetry.value = currentVal;
          telemetry.elements[elem.id] = elemTelemetry;
          return elemTelemetry.outPower;
        }

        if (elem.type === ElementType.BRANCH) {
          // Parallel OR branch: evaluates multiple parallel sub-paths
          let branchOutPower = false;
          const branchPathsResults = [];

          elem.branches.forEach((pathElements, pathIdx) => {
            let pathPower = inPower;
            pathElements.forEach(pathElem => {
              pathPower = solveElement(pathElem, pathPower);
            });
            branchPathsResults.push({ pathIdx, conducts: pathPower });
            if (pathPower) {
              branchOutPower = true;
            }
          });

          elemTelemetry.conducts = branchOutPower;
          elemTelemetry.outPower = inPower && branchOutPower;
          elemTelemetry.branchResults = branchPathsResults;
          telemetry.elements[elem.id] = elemTelemetry;
          return elemTelemetry.outPower;
        }

        if (elem.type === ElementType.BLOCK) {
          const blockId = elem.tag || elem.id;
          let blockConducts = false;

          if (elem.blockType === BlockType.TON) {
            // Timer On-Delay
            const timer = currentState._timers[blockId] || { ET: 0, Q: false };
            const PT = Number(elem.parameters.PT) || 1000;

            if (inPower) {
              timer.ET = Math.min(PT, timer.ET + deltaTimeMs);
              timer.Q = timer.ET >= PT;
            } else {
              timer.ET = 0;
              timer.Q = false;
            }

            currentState._timers[blockId] = timer;
            writeTagValue(currentState, `${blockId}.Q`, timer.Q, diagram);
            writeTagValue(currentState, `${blockId}.ET`, timer.ET, diagram);

            blockConducts = timer.Q;
            elemTelemetry.ET = timer.ET;
            elemTelemetry.PT = PT;
            elemTelemetry.Q = timer.Q;
          } else if (elem.blockType === BlockType.TOF) {
            // Timer Off-Delay
            const timer = currentState._timers[blockId] || { ET: 0, Q: false };
            const PT = Number(elem.parameters.PT) || 1000;

            if (inPower) {
              timer.Q = true;
              timer.ET = 0;
            } else if (timer.Q) {
              timer.ET = Math.min(PT, timer.ET + deltaTimeMs);
              if (timer.ET >= PT) {
                timer.Q = false;
              }
            } else {
              timer.ET = PT;
              timer.Q = false;
            }

            currentState._timers[blockId] = timer;
            writeTagValue(currentState, `${blockId}.Q`, timer.Q, diagram);
            writeTagValue(currentState, `${blockId}.ET`, timer.ET, diagram);

            blockConducts = timer.Q;
            elemTelemetry.ET = timer.ET;
            elemTelemetry.PT = PT;
            elemTelemetry.Q = timer.Q;
          } else if (elem.blockType === BlockType.CTU) {
            // Count-Up Counter
            const counter = currentState._counters[blockId] || { CV: 0, Q: false, prevCU: false };
            const PV = Number(elem.parameters.PV) || 10;
            const resetVal = elem.parameters.resetTag ? Boolean(readTagValue(currentState, elem.parameters.resetTag, diagram)) : false;

            if (resetVal) {
              counter.CV = 0;
              counter.Q = false;
            } else {
              // Rising edge on CU (inPower)
              if (inPower && !counter.prevCU) {
                counter.CV += 1;
              }
              counter.Q = counter.CV >= PV;
            }
            counter.prevCU = inPower;

            currentState._counters[blockId] = counter;
            writeTagValue(currentState, `${blockId}.Q`, counter.Q, diagram);
            writeTagValue(currentState, `${blockId}.CV`, counter.CV, diagram);

            blockConducts = counter.Q;
            elemTelemetry.CV = counter.CV;
            elemTelemetry.PV = PV;
            elemTelemetry.Q = counter.Q;
          } else if (elem.blockType === BlockType.CMP) {
            // Comparison Block
            const op = elem.parameters.op || '<';
            const in1 = typeof elem.parameters.in1 === 'string' && isNaN(elem.parameters.in1)
              ? readTagValue(currentState, elem.parameters.in1, diagram)
              : Number(elem.parameters.in1);
            const in2 = typeof elem.parameters.in2 === 'string' && isNaN(elem.parameters.in2)
              ? readTagValue(currentState, elem.parameters.in2, diagram)
              : Number(elem.parameters.in2);

            const cmpResult = inPower && evaluateCompare(op, in1, in2);
            blockConducts = cmpResult;
            elemTelemetry.in1 = in1;
            elemTelemetry.in2 = in2;
            elemTelemetry.op = op;
            elemTelemetry.Q = cmpResult;
          }

          elemTelemetry.conducts = blockConducts;
          elemTelemetry.outPower = inPower && blockConducts;
          telemetry.elements[elem.id] = elemTelemetry;
          return elemTelemetry.outPower;
        }

        if (elem.type === ElementType.COIL) {
          const energized = inPower;
          let coilOutputValue = false;

          switch (elem.coilType) {
            case CoilType.NORMAL:
              coilOutputValue = energized;
              writeTagValue(currentState, elem.tag, energized, diagram);
              break;
            case CoilType.NEGATED:
              coilOutputValue = !energized;
              writeTagValue(currentState, elem.tag, !energized, diagram);
              break;
            case CoilType.SET:
              if (energized) {
                writeTagValue(currentState, elem.tag, true, diagram);
              }
              coilOutputValue = Boolean(readTagValue(currentState, elem.tag, diagram));
              break;
            case CoilType.RESET:
              if (energized) {
                writeTagValue(currentState, elem.tag, false, diagram);
              }
              coilOutputValue = Boolean(readTagValue(currentState, elem.tag, diagram));
              break;
            default:
              writeTagValue(currentState, elem.tag, energized, diagram);
              coilOutputValue = energized;
          }

          elemTelemetry.conducts = energized;
          elemTelemetry.outPower = energized;
          elemTelemetry.energized = energized;
          elemTelemetry.tag = elem.tag;
          elemTelemetry.value = coilOutputValue;
          telemetry.elements[elem.id] = elemTelemetry;
          telemetry.coils[elem.tag] = coilOutputValue;
          return energized;
        }

        return inPower;
      }

      // Propagate across series elements in this rung
      rung.elements.forEach(elem => {
        currentPower = solveElement(elem, currentPower);
      });

      const rungActive = currentPower;
      if (rungActive) {
        activeRungsCount += 1;
      }

      telemetry.rungs[rung.id] = {
        active: rungActive,
        inPower: true,
        outPower: currentPower
      };
    });

    const endTime = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const scanTimeMs = Math.max(0.01, endTime - startTime);

    // Extract outputs (%Q, %M, and any coil tags)
    const outputs = {};
    for (const [key, val] of Object.entries(currentState)) {
      if (key.startsWith('%Q') || key.startsWith('%q') || key.startsWith('%M') || key.startsWith('%m')) {
        outputs[key] = val;
      }
    }
    if (currentState.outputs) {
      Object.assign(outputs, currentState.outputs);
    }

    return {
      state: currentState,
      outputs: outputs,
      telemetry: telemetry,
      cycleStats: {
        deltaTimeMs,
        scanTimeMs,
        activeRungsCount,
        totalRungsCount: diagram.rungs.length
      }
    };
  }

  // --- Classical Industrial Circuit Templates ---

  /**
   * Creates a classic 3-wire Start/Stop Motor Starter with Seal-In Latch.
   *
   * Rung 0:
   *  +---[ StartPB ]---+---[/ StopPB ]---( MotorCoil )---+
   *  |                 |
   *  +---[ MotorAux ]--+
   */
  function create3WireMotorStarter({
    startTag = '%I1.1',
    stopTag = '%I1.2',
    motorTag = '%Q0.0',
    title = '3-Wire Motor Starter'
  } = {}) {
    const diagram = new LadderDiagram({
      title,
      description: 'Classical IEC 61131-3 3-wire motor start/stop seal-in latching circuit.'
    });

    diagram.addTag('StartPB', startTag, 'BOOL', 'Normally-open start pushbutton');
    diagram.addTag('StopPB', stopTag, 'BOOL', 'Normally-closed stop pushbutton');
    diagram.addTag('MotorA', motorTag, 'BOOL', 'Main drive motor output coil');

    const rung = diagram.addRung('Rung 0: 3-wire seal-in motor latch');

    // Parallel branch: StartPB OR MotorAux (motorTag)
    const sealInBranch = new ParallelBranch({
      branches: [
        [new Contact({ contactType: ContactType.NO, tag: startTag, label: 'Start PB' })],
        [new Contact({ contactType: ContactType.NO, tag: motorTag, label: 'Motor Aux' })]
      ]
    });

    // In series with StopPB (NC contact) and Motor coil
    rung.addElement(sealInBranch);
    rung.addElement(new Contact({ contactType: ContactType.NC, tag: stopTag, label: 'Stop PB' }));
    rung.addElement(new Coil({ coilType: CoilType.NORMAL, tag: motorTag, label: 'Motor A' }));

    return diagram;
  }

  /**
   * Creates a Delayed Start circuit using a TON on-delay timer block.
   */
  function createTimerDelayedStart({
    startTag = '%I1.1',
    timerTag = 'T1',
    delayMs = 1500,
    motorTag = '%Q0.0',
    title = 'Timer Delayed Motor Start'
  } = {}) {
    const diagram = new LadderDiagram({
      title,
      description: 'IEC 61131-3 TON timer delayed motor starter circuit.'
    });

    // Rung 0: StartPB -> TON T1
    const rung0 = diagram.addRung('Rung 0: Start button activates on-delay timer');
    rung0.addElement(new Contact({ contactType: ContactType.NO, tag: startTag, label: 'Start PB' }));
    rung0.addElement(new FunctionBlock({
      blockType: BlockType.TON,
      tag: timerTag,
      parameters: { PT: delayMs },
      label: `TON ${delayMs}ms`
    }));

    // Rung 1: T1.Q -> MotorCoil
    const rung1 = diagram.addRung('Rung 1: Timer done bit energizes motor');
    rung1.addElement(new Contact({ contactType: ContactType.NO, tag: `${timerTag}.Q`, label: 'Timer Done' }));
    rung1.addElement(new Coil({ coilType: CoilType.NORMAL, tag: motorTag, label: 'Motor A' }));

    return diagram;
  }

  /**
   * Creates an industrial Conveyor Part Counter station using a CTU counter block.
   */
  function createConveyorCounter({
    partSensorTag = '%I1.1',
    resetTag = '%I1.2',
    diverterTag = '%Q0.1',
    targetCount = 5,
    title = 'Conveyor Part Counter (CTU)'
  } = {}) {
    const diagram = new LadderDiagram({
      title,
      description: 'Part counting station using IEC 61131-3 CTU counter and diverter gate.'
    });

    diagram.addTag('PartSensor', partSensorTag, 'BOOL', 'Part detect optical proximity switch');
    diagram.addTag('ResetPB', resetTag, 'BOOL', 'Counter reset pushbutton');
    diagram.addTag('DiverterGate', diverterTag, 'BOOL', 'Motor B part diverter gate');

    // Rung 0: PartSensor (Rising Edge) -> CTU C1
    const rung0 = diagram.addRung('Rung 0: Optical part sensor pulses counter C1');
    rung0.addElement(new Contact({ contactType: ContactType.RISING, tag: partSensorTag, label: 'Part Sensor' }));
    rung0.addElement(new FunctionBlock({
      blockType: BlockType.CTU,
      tag: 'C1',
      parameters: { PV: targetCount },
      label: `CTU PV=${targetCount}`
    }));

    // Rung 1: C1.Q -> DiverterGate (Set Coil)
    const rung1 = diagram.addRung(`Rung 1: When count reaches ${targetCount}, energize diverter gate`);
    rung1.addElement(new Contact({ contactType: ContactType.NO, tag: 'C1.Q', label: 'Batch Complete' }));
    rung1.addElement(new Coil({ coilType: CoilType.SET, tag: diverterTag, label: 'Diverter Gate' }));

    // Rung 2: ResetPB -> DiverterGate (Reset Coil)
    const rung2 = diagram.addRung('Rung 2: Reset button clears diverter gate and restarts count');
    rung2.addElement(new Contact({ contactType: ContactType.NO, tag: resetTag, label: 'Reset PB' }));
    rung2.addElement(new Coil({ coilType: CoilType.RESET, tag: diverterTag, label: 'Diverter Gate' }));

    return diagram;
  }

  /**
   * Creates Mechatronics Sorting Cell with ultrasonic proximity and emergency interlock (Lab 06).
   */
  function createSortingCellInterlock({
    startTag = '%I1.1',
    stopTag = '%I1.2',
    estopTag = '%I1.3',
    binFullTag = '%I2.1',
    conveyorTag = '%Q0.0',
    diverterTag = '%Q0.2',
    title = 'Mechatronics Sorting Cell (Lab 06)'
  } = {}) {
    const diagram = new LadderDiagram({
      title,
      description: 'Lab 06 industrial sorting cell with 3-wire seal-in, ultrasonic proximity, and E-Stop interlock.'
    });

    diagram.addTag('StartPB', startTag, 'BOOL', 'Normally-open start pushbutton');
    diagram.addTag('StopPB', stopTag, 'BOOL', 'Normally-closed stop pushbutton');
    diagram.addTag('EStop', estopTag, 'BOOL', 'Safety E-Stop barrier contact');
    diagram.addTag('BinFull', binFullTag, 'BOOL', 'Ultrasonic bin level proximity detector');
    diagram.addTag('ConveyorA', conveyorTag, 'BOOL', 'Main feed conveyor motor A');
    diagram.addTag('DiverterC', diverterTag, 'BOOL', 'Pneumatic diverter pusher motor C');

    // Rung 0: (StartPB OR ConveyorAux) AND StopPB AND EStop -> Conveyor Motor A
    const rung0 = diagram.addRung('Rung 0: 3-wire seal-in feed conveyor with E-Stop interlock');
    const sealInBranch = new ParallelBranch({
      branches: [
        [new Contact({ contactType: ContactType.NO, tag: startTag, label: 'Start PB' })],
        [new Contact({ contactType: ContactType.NO, tag: conveyorTag, label: 'Conveyor Aux' })]
      ]
    });
    rung0.addElement(sealInBranch);
    rung0.addElement(new Contact({ contactType: ContactType.NC, tag: stopTag, label: 'Stop PB' }));
    rung0.addElement(new Contact({ contactType: ContactType.NC, tag: estopTag, label: 'Safety E-Stop' }));
    rung0.addElement(new Coil({ coilType: CoilType.NORMAL, tag: conveyorTag, label: 'Conveyor A' }));

    // Rung 1: BinFull AND ConveyorAux -> Diverter Motor C
    const rung1 = diagram.addRung('Rung 1: Ultrasonic bin detect triggers sortation diverter');
    rung1.addElement(new Contact({ contactType: ContactType.NO, tag: binFullTag, label: 'Bin Full' }));
    rung1.addElement(new Contact({ contactType: ContactType.NO, tag: conveyorTag, label: 'Conveyor Active' }));
    rung1.addElement(new Coil({ coilType: CoilType.NORMAL, tag: diverterTag, label: 'Diverter C' }));

    return diagram;
  }

  /**
   * Creates a Two-Hand Anti-Tiedown Safety Interlock circuit.
   */
  function createTwoHandSafety({
    hand1Tag = '%I1.1',
    hand2Tag = '%I1.2',
    pressTag = '%Q0.0',
    title = 'Two-Hand Safety Interlock'
  } = {}) {
    const diagram = new LadderDiagram({
      title,
      description: 'Industrial safety circuit requiring concurrent dual-pushbutton actuation.'
    });

    diagram.addTag('HandPB1', hand1Tag, 'BOOL', 'Operator left-hand button');
    diagram.addTag('HandPB2', hand2Tag, 'BOOL', 'Operator right-hand button');
    diagram.addTag('PressMotor', pressTag, 'BOOL', 'Stamping press actuation motor');

    // Rung 0: HandPB1 AND HandPB2 -> PressMotor
    const rung0 = diagram.addRung('Rung 0: Dual concurrent hand pushbuttons energize press');
    rung0.addElement(new Contact({ contactType: ContactType.NO, tag: hand1Tag, label: 'Left Hand PB' }));
    rung0.addElement(new Contact({ contactType: ContactType.NO, tag: hand2Tag, label: 'Right Hand PB' }));
    rung0.addElement(new Coil({ coilType: CoilType.NORMAL, tag: pressTag, label: 'Press Motor' }));

    return diagram;
  }

  // --- Export Public API ---
  return {
    ElementType,
    ContactType,
    CoilType,
    BlockType,
    Contact,
    Coil,
    ParallelBranch,
    FunctionBlock,
    Rung,
    LadderDiagram,
    readTagValue,
    writeTagValue,
    evaluateScanCycle,
    create3WireMotorStarter,
    createTimerDelayedStart,
    createConveyorCounter,
    createSortingCellInterlock,
    createTwoHandSafety
  };
});
