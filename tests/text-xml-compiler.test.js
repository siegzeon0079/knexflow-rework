'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexTextXmlCompiler = require('../js/text-xml-compiler.js');

test('KnexTextXmlCompiler toBlocklyXml lowers AST nodes', () => {
  const ast = [
    { type: 'motor', motor: 'A', direction: 'forward', speed: 50 },
    { type: 'wait', seconds: 1 },
    { type: 'stop', motor: 'all' }
  ];

  const xml = KnexTextXmlCompiler.toBlocklyXml(ast);
  assert.ok(xml.startsWith('<xml xmlns="https://developers.google.com/blockly/xml">'));
  assert.ok(xml.includes('<block type="knex_motor_run">'));
  assert.ok(xml.includes('<field name="MOTOR">A</field>'));
  assert.ok(xml.includes('<field name="DIRECTION">forward</field>'));
  assert.ok(xml.includes('<field name="SPEED">50</field>'));
  assert.ok(xml.includes('<block type="knex_wait">'));
  assert.ok(xml.includes('<field name="SECONDS">1</field>'));
  assert.ok(xml.includes('<block type="knex_stop_motors">'));
});

test('KnexTextXmlCompiler blockChainToText with DOM nodes', () => {
  const createMockNode = (type, fields = {}, statement = null, next = null) => {
    const children = [
      ...Object.entries(fields).map(([name, text]) => ({
        nodeType: 1,
        tagName: 'FIELD',
        getAttribute: (attr) => attr === 'name' ? name : null,
        textContent: String(text)
      })),
      ...(statement ? [{
        nodeType: 1,
        tagName: 'STATEMENT',
        getAttribute: (attr) => attr === 'name' ? 'DO' : null,
        children: [statement]
      }] : []),
      ...(next ? [{
        nodeType: 1,
        tagName: 'NEXT',
        getAttribute: () => null,
        children: [next]
      }] : [])
    ];

    return {
      tagName: 'BLOCK',
      getAttribute: (attr) => attr === 'type' ? type : null,
      children,
      childNodes: children
    };
  };

  const blockWait = createMockNode('knex_wait', { SECONDS: '2' });
  const blockMotor = createMockNode('knex_motor_run', { MOTOR: 'B', DIRECTION: 'rev', SPEED: '40' }, null, blockWait);

  const textLines = KnexTextXmlCompiler.blockChainToText(blockMotor);
  assert.ok(textLines.some(line => line.includes('motor B reverse 40')));
  assert.ok(textLines.some(line => line.includes('wait 2')));
});

test('KnexTextXmlCompiler blockChainToText formats volume for audio blocks', () => {
  const createMockNode = (type, fields = {}, statement = null, next = null) => {
    const children = [
      ...Object.entries(fields).map(([name, text]) => ({
        nodeType: 1,
        tagName: 'FIELD',
        getAttribute: (attr) => attr === 'name' ? name : null,
        textContent: String(text)
      })),
      ...(statement ? [{
        nodeType: 1,
        tagName: 'STATEMENT',
        getAttribute: (attr) => attr === 'name' ? 'DO' : null,
        children: [statement]
      }] : []),
      ...(next ? [{
        nodeType: 1,
        tagName: 'NEXT',
        getAttribute: () => null,
        children: [next]
      }] : [])
    ];

    return {
      tagName: 'BLOCK',
      getAttribute: (attr) => attr === 'type' ? type : null,
      children,
      childNodes: children
    };
  };

  // With volume attenuation
  const nodeNote = createMockNode('knex_play_note', { NOTE: 'C4', DURATION: '0.5', VOLUME: '45' });
  const linesNote = KnexTextXmlCompiler.blockChainToText(nodeNote);
  assert.equal(linesNote[0].trim(), 'play note C4 for 0.5 at 45%');

  const nodeTone = createMockNode('knex_tone', { FREQ: '880', DURATION: '0.25', VOLUME: '30' });
  const linesTone = KnexTextXmlCompiler.blockChainToText(nodeTone);
  assert.equal(linesTone[0].trim(), 'tone 880 for 0.25 at 30%');

  const nodeSynth = createMockNode('knex_play_synth', { EFFECT: 'laser', VOLUME: '60' });
  const linesSynth = KnexTextXmlCompiler.blockChainToText(nodeSynth);
  assert.equal(linesSynth[0].trim(), 'play synth laser at 60%');

  const nodeMelody = createMockNode('knex_play_melody', { MELODY: 'star_wars', VOLUME: '75' });
  const linesMelody = KnexTextXmlCompiler.blockChainToText(nodeMelody);
  assert.equal(linesMelody[0].trim(), 'play melody "star_wars" at 75%');

  const nodeSound = createMockNode('knex_sound_output', { SOUND_INDEX: '2', ACTION: '1', VOLUME: '50' });
  const linesSound = KnexTextXmlCompiler.blockChainToText(nodeSound);
  assert.equal(linesSound[0].trim(), 'sound 2 wait at 50%');

  // Default volume 100 omits 'at 100%' suffix for backward compatibility
  const nodeDefaultNote = createMockNode('knex_play_note', { NOTE: 'E4', DURATION: '1', VOLUME: '100' });
  const linesDefault = KnexTextXmlCompiler.blockChainToText(nodeDefaultNote);
  assert.equal(linesDefault[0].trim(), 'play note E4 for 1');
});

test('KnexTextXmlCompiler toBlocklyXml handles empty program without throwing', () => {
  const xml = KnexTextXmlCompiler.toBlocklyXml([]);
  assert.equal(xml, '<xml xmlns="https://developers.google.com/blockly/xml"></xml>');
});

test('KnexTextXmlCompiler workspaceToText handles empty workspace and empty start block', () => {
  // 1. Completely empty workspace DOM (no blocks)
  const emptyDom = {
    tagName: 'XML',
    children: [],
    childNodes: [],
    getElementsByTagName: () => []
  };
  assert.equal(KnexTextXmlCompiler.workspaceToText(emptyDom), '');

  // 2. Workspace with only a "knex_start" block but no commands inside DO
  const emptyStartBlock = {
    nodeType: 1,
    tagName: 'BLOCK',
    getAttribute: (attr) => attr === 'type' ? 'knex_start' : null,
    children: [],
    childNodes: []
  };
  const startOnlyDom = {
    tagName: 'XML',
    children: [emptyStartBlock],
    childNodes: [emptyStartBlock],
    getElementsByTagName: (tag) => tag.toLowerCase() === 'block' ? [emptyStartBlock] : []
  };
  assert.equal(KnexTextXmlCompiler.workspaceToText(startOnlyDom), '');
});

test('KnexTextXmlCompiler hasExecutableCode identifies executable vs empty or comment-only code', () => {
  assert.equal(KnexTextXmlCompiler.hasExecutableCode(''), false);
  assert.equal(KnexTextXmlCompiler.hasExecutableCode('   \n  \t\n'), false);
  assert.equal(KnexTextXmlCompiler.hasExecutableCode('# comment only\n# another comment'), false);
  assert.equal(KnexTextXmlCompiler.hasExecutableCode('// slash comment\n  // indented comment'), false);
  assert.equal(KnexTextXmlCompiler.hasExecutableCode('# comment\n\nmotor A forward 50'), true);
  assert.equal(KnexTextXmlCompiler.hasExecutableCode('wait 1'), true);
});

test('KnexTextXmlCompiler workspaceXmlToText handles empty workspace DOM without throwing', () => {
  const emptyDom = {
    tagName: 'XML',
    children: [],
    childNodes: [],
    getElementsByTagName: () => []
  };
  assert.equal(KnexTextXmlCompiler.workspaceXmlToText(emptyDom), '');
});

test('KnexTextXmlCompiler decompiles knex_image_bank block', () => {
  const bankBlock = {
    tagName: 'BLOCK',
    getAttribute: (attr) => attr === 'type' ? 'knex_image_bank' : null,
    children: [{
      nodeType: 1,
      tagName: 'FIELD',
      getAttribute: (attr) => attr === 'name' ? 'PRESET' : null,
      textContent: 'robot_eyes'
    }],
    childNodes: []
  };
  bankBlock.childNodes = bankBlock.children;
  const lines = KnexTextXmlCompiler.blockChainToText(bankBlock);
  assert.deepEqual(lines, ['images robot_eyes']);
});

test('KnexTextXmlCompiler decompiles knex_audio_cue and knex_voice_say blocks', () => {
  const cueBlock = {
    tagName: 'BLOCK',
    getAttribute: (attr) => attr === 'type' ? 'knex_audio_cue' : null,
    children: [
      { nodeType: 1, tagName: 'FIELD', getAttribute: (attr) => attr === 'name' ? 'CUE' : null, textContent: 'obstacle' },
      { nodeType: 1, tagName: 'FIELD', getAttribute: (attr) => attr === 'name' ? 'WAIT' : null, textContent: 'FALSE' },
      { nodeType: 1, tagName: 'FIELD', getAttribute: (attr) => attr === 'name' ? 'VOLUME' : null, textContent: '80' }
    ],
    childNodes: []
  };
  cueBlock.childNodes = cueBlock.children;
  const cueLines = KnexTextXmlCompiler.blockChainToText(cueBlock, 0);
  assert.deepEqual(cueLines, ['cue obstacle nowait at 80%']);

  const sayBlock = {
    tagName: 'BLOCK',
    getAttribute: (attr) => attr === 'type' ? 'knex_voice_say' : null,
    children: [
      { nodeType: 1, tagName: 'FIELD', getAttribute: (attr) => attr === 'name' ? 'PROMPT' : null, textContent: 'ready' },
      { nodeType: 1, tagName: 'FIELD', getAttribute: (attr) => attr === 'name' ? 'WAIT' : null, textContent: 'TRUE' },
      { nodeType: 1, tagName: 'FIELD', getAttribute: (attr) => attr === 'name' ? 'VOLUME' : null, textContent: '100' }
    ],
    childNodes: []
  };
  sayBlock.childNodes = sayBlock.children;
  const sayLines = KnexTextXmlCompiler.blockChainToText(sayBlock, 0);
  assert.deepEqual(sayLines, ['say "ready"']);
});
