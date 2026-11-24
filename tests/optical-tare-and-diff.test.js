'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexTextProgramming = require('../js/text-programming.js');
const KnexTextRuntime = require('../js/text-runtime.js');
const KnexBytecodeCompiler = require('../js/bytecode-compiler.js');
const KnexSfcModel = require('../js/sfc-model.js');

function bytesContainsPair(bytes, b0, b1) {
  for (let i = 0; i < bytes.length - 1; i++) {
    if (bytes[i] === b0 && bytes[i + 1] === b1) return true;
  }
  return false;
}

test('KinexBasic tare and follow_line_diff parse, register baseline variable, and round-trip XML/text', () => {
  const src = [
    'tare light(2) into base_l1',
    'tare light2(2) into base_l2 led off',
    'tare lightdiff(2) into base_diff',
    'if light(2) < base_l1 - 15:',
    '    beacon red',
    'follow_line_diff port 2 margin 12 speed 45 turn 18 iterations 12',
    'stop all',
  ].join('\n');

  const ast = KnexTextProgramming.parse(src);
  assert.equal(ast[0].type, 'optical-tare');
  assert.equal(ast[0].channel, 'light');
  assert.equal(ast[0].port, 2);
  assert.equal(ast[0].varName, 'base_l1');
  assert.equal(ast[0].led, 'ON');

  assert.equal(ast[1].type, 'optical-tare');
  assert.equal(ast[1].channel, 'light2');
  assert.equal(ast[1].led, 'OFF');

  assert.equal(ast[2].type, 'optical-tare');
  assert.equal(ast[2].channel, 'lightdiff');

  const lfNode = ast.find(n => n.type === 'follow-line-diff');
  assert.deepEqual(lfNode, {
    type: 'follow-line-diff',
    port: 2,
    margin: 12,
    speed: 45,
    turnSpeed: 18,
    maxIterations: 12,
  });

  const xml = KnexTextProgramming.toBlocklyXml(ast);
  assert.match(xml, /<block type="knex_optical_tare">/);
  assert.match(xml, /<block type="knex_follow_line_diff">/);

  const makeField = (name, val) => ({
    tagName: 'FIELD',
    children: [],
    textContent: String(val),
    getAttribute: (k) => (k === 'name' ? name : null),
    getElementsByTagName: () => []
  });
  const makeDomBlock = (type, fields, nextBlock = null) => {
    const ch = Object.entries(fields).map(([k, v]) => makeField(k, v));
    if (nextBlock) {
      ch.push({ tagName: 'NEXT', children: [nextBlock], getAttribute: () => null, getElementsByTagName: () => [] });
    }
    return {
      tagName: 'BLOCK',
      children: ch,
      getAttribute: (k) => (k === 'type' ? type : null),
      getElementsByTagName: (tag) => (tag === 'field' ? ch.filter(c => c.tagName === 'FIELD') : [])
    };
  };
  const b2 = makeDomBlock('knex_follow_line_diff', { PORT: '2', MARGIN: '12', SPEED: '45', TURN_SPEED: '18', MAX_ITERATIONS: '12' });
  const b1 = makeDomBlock('knex_optical_tare', { CHANNEL: 'light2', PORT: '2', VAR: 'base_l2', LED: 'OFF' }, b2);
  const b0 = makeDomBlock('knex_optical_tare', { CHANNEL: 'light', PORT: '2', VAR: 'base_l1', LED: 'ON' }, b1);
  const startDom = {
    tagName: 'BLOCK',
    children: [{ tagName: 'STATEMENT', children: [b0], getAttribute: (k) => (k === 'name' ? 'DO' : null), getElementsByTagName: () => [] }],
    getAttribute: (k) => (k === 'type' ? 'knex_start' : null),
    getElementsByTagName: () => []
  };
  const xmlDom = { tagName: 'XML', children: [startDom], getElementsByTagName: () => [] };
  const decompiled = KnexTextProgramming.workspaceXmlToText(xmlDom);
  assert.match(decompiled, /tare light\(2\) into base_l1/);
  assert.match(decompiled, /tare light2\(2\) into base_l2 led off/);
  assert.match(decompiled, /follow_line_diff port 2 margin 12 speed 45 turn 18 iterations 12/);
});

test('KnexTextRuntime.evaluateRuntimeExpression evaluates live light/light2/lightdiff channels', () => {
  const sensorStub = (port, type) => {
    if (port === 1 && type === 'light') return 62;
    if (port === 1 && type === 'light2') return 28;
    if (port === 1 && type === 'lightdiff') return 34;
    return 0;
  };

  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('light(1)', {}, sensorStub), 62);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('light2(1)', {}, sensorStub), 28);
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('lightdiff(1)', {}, sensorStub), 34);
  assert.equal(
    KnexTextRuntime.evaluateRuntimeExpression('light(1) - baseline', { baseline: 50 }, sensorStub),
    12
  );
  // Without sensor callback, static parse-time returns null as before
  assert.equal(KnexTextRuntime.evaluateRuntimeExpression('light(1)', {}), null);
});

test('JS offline bytecode compiler lowers knex_optical_tare and knex_follow_line_diff to native PIC16F1527 opcodes', () => {
  const xml = [
    '<xml xmlns="https://developers.google.com/blockly/xml">',
    '  <block type="knex_start">',
    '    <statement name="DO">',
    '      <block type="knex_optical_tare">',
    '        <field name="CHANNEL">light</field>',
    '        <field name="PORT">2</field>',
    '        <field name="VAR">baseline</field>',
    '        <field name="LED">ON</field>',
    '        <next>',
    '          <block type="knex_follow_line_diff">',
    '            <field name="PORT">2</field>',
    '            <field name="MARGIN">15</field>',
    '            <field name="SPEED">40</field>',
    '            <field name="TURN_SPEED">15</field>',
    '            <field name="MAX_ITERATIONS">10</field>',
    '          </block>',
    '        </next>',
    '      </block>',
    '    </statement>',
    '  </block>',
    '</xml>',
  ].join('\n');

  const compiled = KnexBytecodeCompiler.compileWorkspace(xml, { programName: 'DiffTareTest' });
  const control = Buffer.from(compiled.controlProgram, 'base64');
  const body = control.subarray(136, compiled.controlProgramLength);

  assert.deepEqual(compiled.sensorPorts, [2]);
  assert.equal(control[31 + 2], 2); // Colour/Light sensor ID 2
  assert.equal(control[56 + 1], 0x80); // Port 2 white LED ON
  assert.ok(compiled.resourceProfile.registersUsed <= 3);

  // Port 2 tokens: light=(0x08, 0x31), light2=(0x08, 0x41), lightdiff=(0x08, 0x51)
  assert.equal(bytesContainsPair(body, 0x08, 0x31), true);
  assert.equal(bytesContainsPair(body, 0x08, 0x41), true);
  assert.equal(bytesContainsPair(body, 0x08, 0x51), true);
});

test('KnexSfcModel builds clean SFC steps for knex_optical_tare and knex_follow_line_diff', () => {
  const makeBlock = (type, fields, next = null) => ({
    id: `id_${type}`,
    type,
    getFieldValue: (k) => fields[k] ?? null,
    getInputTargetBlock: () => null,
    getNextBlock: () => next,
  });

  const lfBlock = makeBlock('knex_follow_line_diff', { PORT: '1', MARGIN: '15', SPEED: '40', MAX_ITERATIONS: '20' });
  const tareBlock = makeBlock('knex_optical_tare', { CHANNEL: 'lightdiff', PORT: '1', VAR: 'base', LED: 'ON' }, lfBlock);
  const startBlock = {
    id: 'start',
    type: 'knex_start',
    getFieldValue: () => null,
    getInputTargetBlock: (name) => (name === 'DO' ? tareBlock : null),
    getNextBlock: () => null,
  };

  const model = KnexSfcModel.buildSfcModel([startBlock]);
  const mainChart = model.charts[0];
  const titles = mainChart.items.filter(it => it.type === 'step').map(n => n.title);
  assert.ok(titles.some(t => /Tare lightdiff\(1\)/.test(t)));
  assert.ok(titles.some(t => /Differential line follow \(port 1\)/.test(t)));
});
