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
