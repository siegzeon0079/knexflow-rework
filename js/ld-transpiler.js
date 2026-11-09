/**
 * K'NEX Flow — IEC 61131-3 Ladder Diagram (LD) Dual-Mode Transpiler
 * (C) 2026 K'NEX Flow Mechatronics Team
 *
 * Provides bidirectional transpilation between:
 *  - IEC 61131-3 Ladder Diagram (LD) Graph Models (KnexLdModel)
 *  - Structured KinexBasic (.kbas) PLC Scan-Cycle Code
 *  - Blockly XML representation (via KnexTextProgramming.toBlocklyXml)
 */

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define(['./ld-model.js', './text-programming.js'], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./ld-model.js'),
      require('./text-programming.js')
    );
  } else {
    root.KnexLdTranspiler = factory(root.KnexLdModel, root.KnexTextProgramming);
  }
})(typeof self !== 'undefined' ? self : this, function (KnexLdModel, KnexTextProgramming) {
  'use strict';

  const {
    ContactType,
    CoilType,
    BlockType,
    ElementType,
    LadderDiagram,
    Rung,
    Contact,
    Coil,
    ParallelBranch,
    FunctionBlock
  } = KnexLdModel || {};

  const isContact = el => el && (el.type === ElementType.CONTACT || el.type === 'contact');
  const isCoil = el => el && (el.type === ElementType.COIL || el.type === 'coil');
  const isBranch = el => el && (el.type === ElementType.BRANCH || el.type === 'branch' || el.type === 'parallel_branch');
  const isBlock = el => el && (el.type === ElementType.BLOCK || el.type === 'block' || el.type === 'function_block');

  /**
   * Helper to map a tag to a sanitized variable name or hardware input token.
   */
  function tagToHardwareToken(tag, diagram) {
    if (!tag) return '0';

    let address = tag;
    if (diagram && typeof diagram.resolveAddress === 'function') {
      address = diagram.resolveAddress(tag);
    } else if (diagram && diagram.tags) {
      if (typeof diagram.tags.get === 'function') {
        const def = diagram.tags.get(tag);
        if (def && def.address) address = def.address;
      } else if (diagram.tags[tag] && diagram.tags[tag].address) {
        address = diagram.tags[tag].address;
      }
    }

    // Direct %I1.x port mapping -> button(x)
    const mInput = address.match(/^%I1\.([1-6])$/i);
    if (mInput) {
      return `button(${mInput[1]})`;
    }

    // Direct %Q0.x port mapping -> motor_a, motor_b, etc.
    const mOutput = address.match(/^%Q0\.([0-3])$/i);
    if (mOutput) {
      const portLetter = String.fromCharCode('a'.charCodeAt(0) + parseInt(mOutput[1], 10));
      return `motor_${portLetter}`;
    }

    // Function block output bit, e.g. T1.Q -> t1_q
    if (tag.includes('.')) {
      return tag.replace('.', '_').toLowerCase();
    }

    // Sanitized identifier
    return tag.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();
  }

  /**
   * Helper to determine motor port letter ('A', 'B', 'C', 'D') from tag.
   */
  function tagToMotorPort(tag, diagram) {
    let address = tag;
    if (diagram && typeof diagram.resolveAddress === 'function') {
      address = diagram.resolveAddress(tag);
    } else if (diagram && diagram.tags) {
      if (typeof diagram.tags.get === 'function') {
        const def = diagram.tags.get(tag);
        if (def && def.address) address = def.address;
      } else if (diagram.tags[tag] && diagram.tags[tag].address) {
        address = diagram.tags[tag].address;
      }
    }
    const mOutput = address.match(/^%Q0\.([0-3])$/i);
    if (mOutput) {
      return String.fromCharCode('A'.charCodeAt(0) + parseInt(mOutput[1], 10));
    }
    return null;
  }

  function tagToEdgeVar(tag, diagram) {
    const token = tagToHardwareToken(tag, diagram);
    const clean = token.replace(/[^a-zA-Z0-9_]+/g, '_').replace(/_+$/, '');
    return clean + '_prev';
  }

  /**
   * Translates a contact into a boolean condition expression.
   */
  function contactToCondition(contact, diagram) {
    const token = tagToHardwareToken(contact.tag, diagram);
    const prevVar = tagToEdgeVar(contact.tag, diagram);
    switch (contact.contactType) {
      case ContactType.NO:
        return `${token} == 1`;
      case ContactType.NC:
        return `${token} == 0`;
      case ContactType.RISING:
        return `(${token} == 1 and ${prevVar} == 0)`;
      case ContactType.FALLING:
        return `(${token} == 0 and ${prevVar} == 1)`;
      default:
        return `${token} == 1`;
    }
  }

  /**
   * Translates a parallel branch into a grouped boolean condition expression.
   */
  function branchToCondition(branch, diagram) {
    const branchConditions = branch.branches.map(path => {
      const pathConditions = path.map(el => {
        if (isContact(el)) {
          return contactToCondition(el, diagram);
        }
        if (isBranch(el)) {
          return branchToCondition(el, diagram);
        }
        return '1 == 1';
      });
      if (pathConditions.length === 0) return '1 == 1';
      if (pathConditions.length === 1) return pathConditions[0];
      return `(${pathConditions.join(' and ')})`;
    });

    if (branchConditions.length === 0) return '1 == 1';
    if (branchConditions.length === 1) return branchConditions[0];
    return `(${branchConditions.join(' or ')})`;
  }

  /**
   * Translates an IEC 61131-3 Ladder Diagram to KinexBasic scan-cycle code.
   *
   * @param {LadderDiagram} diagram
   * @param {Object} options
   * @param {number} [options.scanRateHz=50]
   * @param {boolean} [options.mapMotors=true]
   * @param {number} [options.speed=100]
   * @returns {string} KinexBasic source code
   */
  function ldToKinexBasic(diagram, options = {}) {
    const scanRateHz = options.scanRateHz || 50;
    const mapMotors = options.mapMotors !== false;
    const speed = typeof options.speed === 'number' ? options.speed : 100;
    const dtSec = (1 / scanRateHz).toFixed(2);
    const dtMs = Math.round(1000 / scanRateHz);

    const lines = [];
    lines.push(`# ===================================================================`);
    lines.push(`# IEC 61131-3 Ladder Diagram Transpilation`);
    lines.push(`# Title: ${diagram.title || 'PLC Program'}`);
    if (diagram.description) lines.push(`# Description: ${diagram.description}`);
    lines.push(`# Scan Frequency: ${scanRateHz} Hz (Scan Period: ${dtSec}s / ${dtMs}ms)`);
    lines.push(`# ===================================================================`);
    lines.push(``);

    // Collect all initial state variables
    const initVars = new Set();
    const edgeContacts = [];

    function scanForEdges(el) {
      if (isContact(el)) {
        if (el.contactType === ContactType.RISING || el.contactType === ContactType.FALLING) {
          const varName = tagToEdgeVar(el.tag, diagram);
          const rawToken = tagToHardwareToken(el.tag, diagram);
          initVars.add(varName);
          edgeContacts.push({ varName, rawToken });
        }
      } else if (isBranch(el)) {
        el.branches.forEach(path => path.forEach(scanForEdges));
      }
    }

    diagram.rungs.forEach(rung => {
      rung.elements.forEach(el => {
        scanForEdges(el);
        if (isCoil(el)) {
          const varName = tagToHardwareToken(el.tag, diagram);
          if (varName && !varName.startsWith('button(')) {
            initVars.add(varName);
          }
        } else if (isBlock(el)) {
          const blockVar = tagToHardwareToken(el.tag, diagram);
          if (el.blockType === BlockType.TON || el.blockType === BlockType.TOF) {
            initVars.add(`${blockVar}_et`);
            initVars.add(`${blockVar}_q`);
            initVars.add(`${blockVar}_running`);
          } else if (el.blockType === BlockType.CTU) {
            initVars.add(`${blockVar}_cv`);
            initVars.add(`${blockVar}_q`);
            initVars.add(`${blockVar}_prev`);
          }
        }
      });
    });

    lines.push(`# --- Initialization ---`);
    if (initVars.size === 0) {
      lines.push(`set scan_active = 1`);
    } else {
      initVars.forEach(v => {
        lines.push(`set ${v} = 0`);
      });
    }
    lines.push(``);

    // Continuous PLC scan loop
    lines.push(`loop:`);

    diagram.rungs.forEach((rung, rIdx) => {
      lines.push(`    # ${rung.title || `Rung ${rIdx}`}`);

      // Separate logic elements (contacts / parallel branches) from output elements (coils / function blocks)
      const logicElements = [];
      const outputElements = [];

      rung.elements.forEach(el => {
        if (isContact(el) || isBranch(el)) {
          logicElements.push(el);
        } else {
          outputElements.push(el);
        }
      });

      // Build rung boolean condition
      let rungCondition = '1 == 1';
      if (logicElements.length > 0) {
        const condParts = logicElements.map(el => {
          if (isContact(el)) {
            return contactToCondition(el, diagram);
          }
          if (isBranch(el)) {
            return branchToCondition(el, diagram);
          }
          return '1 == 1';
        });
        rungCondition = condParts.join(' and ');
      }

      // Generate action for output elements
      if (outputElements.length === 0) {
        // No output, just evaluation comment
        lines.push(`    # Condition: ${rungCondition}`);
      } else {
        outputElements.forEach(outEl => {
          if (isCoil(outEl)) {
            const varName = tagToHardwareToken(outEl.tag, diagram);
            const motorPort = mapMotors ? tagToMotorPort(outEl.tag, diagram) : null;

            switch (outEl.coilType) {
              case CoilType.NORMAL:
                lines.push(`    if ${rungCondition}:`);
                lines.push(`        set ${varName} = 1`);
                if (motorPort) lines.push(`        motor ${motorPort} forward ${speed}`);
                lines.push(`    else:`);
                lines.push(`        set ${varName} = 0`);
                if (motorPort) lines.push(`        stop motor ${motorPort}`);
                break;

              case CoilType.SET:
                lines.push(`    if ${rungCondition}:`);
                lines.push(`        set ${varName} = 1`);
                if (motorPort) lines.push(`        motor ${motorPort} forward ${speed}`);
                break;

              case CoilType.RESET:
                lines.push(`    if ${rungCondition}:`);
                lines.push(`        set ${varName} = 0`);
                if (motorPort) lines.push(`        stop motor ${motorPort}`);
                break;

              case CoilType.NEGATED:
                lines.push(`    if ${rungCondition}:`);
                lines.push(`        set ${varName} = 0`);
                if (motorPort) lines.push(`        stop motor ${motorPort}`);
                lines.push(`    else:`);
                lines.push(`        set ${varName} = 1`);
                if (motorPort) lines.push(`        motor ${motorPort} forward ${speed}`);
                break;
            }
          } else if (isBlock(outEl)) {
            const blockVar = tagToHardwareToken(outEl.tag, diagram);
            if (outEl.blockType === BlockType.TON) {
              const ptMs = (outEl.parameters && outEl.parameters.PT) || 1000;
              lines.push(`    if ${rungCondition}:`);
              lines.push(`        if not ${blockVar}_running == 1:`);
              lines.push(`            set ${blockVar}_running = 1`);
              lines.push(`            set ${blockVar}_et = 0`);
              lines.push(`        set ${blockVar}_et = ${blockVar}_et + ${dtMs}`);
              lines.push(`        if ${blockVar}_et >= ${ptMs}:`);
              lines.push(`            set ${blockVar}_q = 1`);
              lines.push(`        else:`);
              lines.push(`            set ${blockVar}_q = 0`);
              lines.push(`    else:`);
              lines.push(`        set ${blockVar}_running = 0`);
              lines.push(`        set ${blockVar}_et = 0`);
              lines.push(`        set ${blockVar}_q = 0`);
            } else if (outEl.blockType === BlockType.CTU) {
              const pv = (outEl.parameters && outEl.parameters.PV) || 5;
              lines.push(`    if ${rungCondition}:`);
              lines.push(`        if ${blockVar}_prev == 0:`);
              lines.push(`            set ${blockVar}_cv = ${blockVar}_cv + 1`);
              lines.push(`        set ${blockVar}_prev = 1`);
              lines.push(`    else:`);
              lines.push(`        set ${blockVar}_prev = 0`);
              lines.push(`    if ${blockVar}_cv >= ${pv}:`);
              lines.push(`        set ${blockVar}_q = 1`);
              lines.push(`    else:`);
              lines.push(`        set ${blockVar}_q = 0`);
            }
          }
        });
      }
      lines.push(``);
    });

    if (edgeContacts.length > 0) {
      lines.push(`    # Update edge detection registers`);
      edgeContacts.forEach(ec => {
        lines.push(`    set ${ec.varName} = ${ec.rawToken}`);
      });
      lines.push(``);
    }

    lines.push(`    # Wait for next scan cycle period (${scanRateHz} Hz)`);
    lines.push(`    wait ${dtSec}`);
    lines.push(``);

    return lines.join('\n');
  }

  /**
   * Transpiles an IEC 61131-3 Ladder Diagram to Blockly XML string.
   *
   * @param {LadderDiagram} diagram
   * @param {Object} options
   * @returns {string} Blockly XML
   */
  function ldToBlocklyXml(diagram, options = {}) {
    if (!KnexTextProgramming || typeof KnexTextProgramming.toBlocklyXml !== 'function') {
      throw new Error('KnexTextProgramming is required for ldToBlocklyXml.');
    }
    const kbasSource = ldToKinexBasic(diagram, options);
    const parsedAst = KnexTextProgramming.parse(kbasSource);
    return KnexTextProgramming.toBlocklyXml(parsedAst);
  }

  /**
   * Reverse transpiles KinexBasic code into an IEC 61131-3 Ladder Diagram.
   *
   * @param {string} source KinexBasic source
   * @param {Object} options
   * @returns {LadderDiagram}
   */
  function kinexBasicToLd(source, options = {}) {
    const diagram = new LadderDiagram({
      title: options.title || 'Imported Ladder Diagram',
      description: options.description || 'Decompiled from KinexBasic control code'
    });

    if (!source || typeof source !== 'string') return diagram;

    const lines = source.split(/\r?\n/).map(l => l.trim());
    const hasLoopInDoc = lines.some(l => l.match(/^loop\s*:$/i));
    let inLoop = false;
    let rungCount = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.match(/^loop\s*:$/i)) {
        inLoop = true;
        continue;
      }

      let condStr = null;

      const mIf = line.match(/^if\s+(.+)\s*:$/i);
      const mWhile = line.match(/^while\s+(.+)\s*:$/i);
      const mWhenBtn = line.match(/^when\s+button\s*\(\s*(\d+)\s*\)\s*(pressed|released)\s*:$/i);
      const mWhenDist = line.match(/^when\s+distance\s*\(\s*(\d+)\s*\)\s*(<|<=|>|>=)\s*(\d+)\s*:$/i);

      if (mIf) {
        condStr = mIf[1].trim();
      } else if (mWhile) {
        condStr = mWhile[1].trim();
      } else if (mWhenBtn) {
        const edge = mWhenBtn[2].toLowerCase();
        condStr = `button(${mWhenBtn[1]}) ${edge}`;
      } else if (mWhenDist) {
        condStr = `distance(${mWhenDist[1]}) ${mWhenDist[2]} ${mWhenDist[3]}`;
      }

      if (condStr) {
        // Peek next lines to find motor action or variable assignment
        let motorPort = null;
        let isSet = false;
        let isReset = false;
        let coilTag = '%Q0.0';

        let j = i + 1;
        while (j < lines.length && !lines[j].match(/^(?:else|elif|endif|endwhen|endwhile|when|if|while|wait|loop)\b/i)) {
          const actLine = lines[j];
          const mMotor = actLine.match(/^motor\s+([A-D])\s+(?:forward|reverse)/i);
          const mStop = actLine.match(/^(?:stop\s+motor\s+([A-D])|motor\s+([A-D])\s+stop|stop(?:\s+all)?)/i);
          const mSetVar = actLine.match(/^set\s+([a-zA-Z0-9_]+)\s*=\s*([01])/i);

          if (mMotor) {
            motorPort = mMotor[1].toUpperCase();
            const portIdx = motorPort.charCodeAt(0) - 'A'.charCodeAt(0);
            coilTag = `%Q0.${portIdx}`;
            isSet = true;
          } else if (mStop) {
            motorPort = (mStop[1] || mStop[2] || 'A').toUpperCase();
            const portIdx = motorPort.charCodeAt(0) - 'A'.charCodeAt(0);
            coilTag = `%Q0.${portIdx}`;
            isReset = true;
          } else if (mSetVar) {
            coilTag = mSetVar[1];
            if (mSetVar[2] === '1') isSet = true;
            else isReset = true;
          }
          j++;
        }

        // Check if there is an else branch with opposite action -> Normal Coil
        let hasElse = false;
        let k = j;
        let endIdx = j;
        while (k < lines.length) {
          if (lines[k].match(/^else\s*:$/i)) {
            hasElse = true;
            let e = k + 1;
            while (e < lines.length && !lines[e].match(/^(?:if|when|while|loop|endwhen|endwhile|endif)\b/i)) {
              e++;
            }
            endIdx = e;
            break;
          }
          if (lines[k].match(/^(?:if|when|while|loop|endwhen|endwhile|endif)\b/i)) {
            endIdx = k;
            break;
          }
          k++;
          endIdx = k;
        }

        if (endIdx < lines.length && lines[endIdx].match(/^(?:endwhen|endwhile|endif)\b/i)) {
          endIdx++;
        }

        // Advance outer loop index to endIdx - 1
        i = endIdx - 1;

        let coilType = CoilType.NORMAL;
        if (!hasElse) {
          if (isSet) coilType = CoilType.SET;
          else if (isReset) coilType = CoilType.RESET;
        }

        const rung = diagram.addRung(`Rung ${rungCount++}: Control for ${coilTag}`);

        // Parse condition string into contacts / parallel branches
        parseConditionToElements(condStr, rung);

        // Add coil
        rung.addElement(new Coil({
          coilType,
          tag: coilTag,
          label: motorPort ? `Motor ${motorPort}` : coilTag
        }));
      } else {
        if (hasLoopInDoc && !inLoop) {
          continue;
        }
        if (!line.match(/^(?:else|elif|endif|endwhen|endwhile|loop|wait|set\s+scan_active|#|\/\/)\b/i) && line.length > 0) {
          if (line.match(/^set\s+(?:[a-zA-Z0-9_]+_(?:prev|et|q|running)|motor_[a-d]|scan_active)\b/i)) {
            continue;
          }
          // Standalone motor command or variable assignment outside conditional block
          const mMotor = line.match(/^motor\s+([A-D])\s+(?:forward|reverse)/i);
          const mStop = line.match(/^(?:stop\s+motor\s+([A-D])|motor\s+([A-D])\s+stop|stop(?:\s+all)?)/i);
          const mSetVar = line.match(/^set\s+([a-zA-Z0-9_]+)\s*=\s*([01])/i);
          if (mMotor) {
            const motorPort = mMotor[1].toUpperCase();
            const portIdx = motorPort.charCodeAt(0) - 'A'.charCodeAt(0);
            const coilTag = `%Q0.${portIdx}`;
            const rung = diagram.addRung(`Rung ${rungCount++}: Run Motor ${motorPort}`);
            rung.addElement(new Contact({ contactType: ContactType.NO, tag: '%AlwaysTrue', label: 'Always ON' }));
            rung.addElement(new Coil({ coilType: CoilType.NORMAL, tag: coilTag, label: `Motor ${motorPort}` }));
          } else if (mStop) {
            const motorPort = (mStop[1] || mStop[2] || 'A').toUpperCase();
            const portIdx = motorPort.charCodeAt(0) - 'A'.charCodeAt(0);
            const coilTag = `%Q0.${portIdx}`;
            const rung = diagram.addRung(`Rung ${rungCount++}: Stop Motor ${motorPort}`);
            rung.addElement(new Contact({ contactType: ContactType.NO, tag: '%AlwaysTrue', label: 'Always ON' }));
            rung.addElement(new Coil({ coilType: CoilType.RESET, tag: coilTag, label: `Motor ${motorPort}` }));
          } else if (mSetVar) {
            const varTag = mSetVar[1];
            const isHigh = mSetVar[2] === '1';
            const rung = diagram.addRung(`Rung ${rungCount++}: Set ${varTag}`);
            rung.addElement(new Contact({ contactType: ContactType.NO, tag: '%AlwaysTrue', label: 'Always ON' }));
            rung.addElement(new Coil({ coilType: isHigh ? CoilType.SET : CoilType.RESET, tag: varTag, label: varTag }));
          }
        }
      }
    }

    return diagram;
  }

  /**
   * Helper to parse a condition string into Ladder elements on a rung.
   */
  function parseConditionToElements(condStr, rung) {
    // If top level has 'and': split series
    const andTokens = splitTopLevel(condStr, 'and');
    if (andTokens.length > 1) {
      andTokens.forEach(tok => parseSingleOrBranch(tok.trim(), rung));
    } else {
      parseSingleOrBranch(condStr.trim(), rung);
    }
  }

  function parseSingleOrBranch(str, rung) {
    let clean = str;
    if (clean.startsWith('(') && clean.endsWith(')')) {
      clean = clean.slice(1, -1).trim();
    }
    const orTokens = splitTopLevel(clean, 'or');
    if (orTokens.length > 1) {
      // Parallel branch
      const branchPaths = orTokens.map(tok => {
        const pathElements = [];
        const subAnds = splitTopLevel(tok.trim(), 'and');
        subAnds.forEach(subTok => {
          const contact = parseContactToken(subTok.trim());
          if (contact) pathElements.push(contact);
        });
        return pathElements;
      });
      rung.addElement(new ParallelBranch({ branches: branchPaths }));
    } else {
      const contact = parseContactToken(clean);
      if (contact) rung.addElement(contact);
    }
  }

  function parseContactToken(token) {
    let clean = token.trim();
    if (clean.startsWith('(') && clean.endsWith(')')) {
      clean = clean.slice(1, -1).trim();
    }

    // Match button(N) pressed/rising or released/falling
    const mBtnEdge = clean.match(/^button\s*\(\s*(\d+)\s*\)\s*(pressed|rising|released|falling)$/i);
    if (mBtnEdge) {
      const port = mBtnEdge[1];
      const edge = mBtnEdge[2].toLowerCase();
      const isRising = edge === 'pressed' || edge === 'rising';
      return new Contact({
        contactType: isRising ? ContactType.RISING : ContactType.FALLING,
        tag: `%I1.${port}`,
        label: `Button ${port} ${isRising ? 'Rising' : 'Falling'}`
      });
    }

    // Match button(N) == 1 (NO) or == 0 (NC)
    const mBtn = clean.match(/^button\s*\(\s*(\d+)\s*\)\s*(==|!=)\s*([01])$/i);
    if (mBtn) {
      const port = mBtn[1];
      const op = mBtn[2];
      const val = mBtn[3];
      const isNO = (op === '==' && val === '1') || (op === '!=' && val === '0');
      return new Contact({
        contactType: isNO ? ContactType.NO : ContactType.NC,
        tag: `%I1.${port}`,
        label: `Button ${port}`
      });
    }

    // Match short button(N) or not button(N)
    const mBtnShort = clean.match(/^(?:not\s+|!)?button\s*\(\s*(\d+)\s*\)$/i);
    if (mBtnShort) {
      const isNeg = /^(?:not\s+|!)/i.test(clean);
      const port = mBtnShort[1];
      return new Contact({
        contactType: isNeg ? ContactType.NC : ContactType.NO,
        tag: `%I1.${port}`,
        label: `Button ${port}`
      });
    }

    // Match distance(N) < T, <= T, > T, >= T
    const mDist = clean.match(/^distance\s*\(\s*(\d+)\s*\)\s*(<|<=|>|>=|==)\s*(\d+)$/i);
    if (mDist) {
      const port = mDist[1];
      const cmpOp = mDist[2];
      const thresh = mDist[3];
      return new Contact({
        contactType: ContactType.NO,
        tag: `%I2.${port}`,
        label: `Dist ${port} ${cmpOp} ${thresh}mm`
      });
    }

    // Match motor_X == 1 (NO) or == 0 (NC)
    const mMotor = clean.match(/^motor_([a-d])\s*(==|!=)\s*([01])$/i);
    if (mMotor) {
      const portLetter = mMotor[1].toUpperCase();
      const portIdx = portLetter.charCodeAt(0) - 'A'.charCodeAt(0);
      const op = mMotor[2];
      const val = mMotor[3];
      const isNO = (op === '==' && val === '1') || (op === '!=' && val === '0');
      return new Contact({
        contactType: isNO ? ContactType.NO : ContactType.NC,
        tag: `%Q0.${portIdx}`,
        label: `Motor ${portLetter} Aux`
      });
    }

    // Match short not motor_X
    const mMotorShort = clean.match(/^(?:not\s+|!)?motor_([a-d])$/i);
    if (mMotorShort) {
      const isNeg = /^(?:not\s+|!)/i.test(clean);
      const portLetter = mMotorShort[1].toUpperCase();
      const portIdx = portLetter.charCodeAt(0) - 'A'.charCodeAt(0);
      return new Contact({
        contactType: isNeg ? ContactType.NC : ContactType.NO,
        tag: `%Q0.${portIdx}`,
        label: `Motor ${portLetter} Aux`
      });
    }

    // Generic variable == 1 / == 0
    const mVar = clean.match(/^([a-zA-Z0-9_]+)\s*(==|!=)\s*([01])$/);
    if (mVar) {
      const varName = mVar[1];
      const op = mVar[2];
      const val = mVar[3];
      const isNO = (op === '==' && val === '1') || (op === '!=' && val === '0');
      return new Contact({
        contactType: isNO ? ContactType.NO : ContactType.NC,
        tag: varName,
        label: varName
      });
    }

    // Fallback NO contact
    return new Contact({
      contactType: ContactType.NO,
      tag: clean,
      label: clean
    });
  }

  function splitTopLevel(str, op) {
    const parts = [];
    let depth = 0;
    let last = 0;
    const opRegex = new RegExp(`^\\s+${op}\\s+`, 'i');

    for (let i = 0; i < str.length; i++) {
      if (str[i] === '(') depth++;
      else if (str[i] === ')') depth--;
      else if (depth === 0) {
        const sub = str.slice(i);
        const m = sub.match(opRegex);
        if (m) {
          parts.push(str.slice(last, i).trim());
          i += m[0].length - 1;
          last = i + 1;
        }
      }
    }
    parts.push(str.slice(last).trim());
    return parts.filter(p => p.length > 0);
  }

  return {
    ldToKinexBasic,
    ldToBlocklyXml,
    kinexBasicToLd,
    tagToHardwareToken,
    tagToMotorPort,
    tagToEdgeVar
  };
});
