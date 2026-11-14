const test = require('node:test');
const assert = require('node:assert/strict');

const KnexProgramProfiler = require('../js/program-profiler.js');
const KnexTextProgramming = require('../js/text-programming.js');

test('KnexProgramProfiler.estimateFromXml counts registers, threads, blocks, and audio clips', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_variable_set"><field name="NAME">speed</field></block>
          <block type="knex_variable_set"><field name="NAME">count</field></block>
          <block type="knex_play_note"></block>
        </statement>
      </block>
      <block type="knex_thread_def"></block>
    </xml>
  `;
  const profile = KnexProgramProfiler.estimateFromXml(xml);
  assert.equal(profile.registersUsed, 2);
  assert.equal(profile.threadsUsed, 2);
  assert.equal(profile.soundClipsUsed, 1);
  assert.equal(profile.soundBytesUsed, 2048);
  assert.equal(profile.bytecodeBytes, 136 + 5 * 10);
  assert.deepEqual(profile.warnings, []);
});

test('KnexProgramProfiler.estimateFromXml emits high register pressure warning at >= 14 vars', () => {
  const vars = Array.from({ length: 14 }, (_, i) =>
    `<block type="knex_variable_set"><field name="NAME">v${i}</field></block>`
  ).join('');
  const profile = KnexProgramProfiler.estimateFromXml(`<xml>${vars}</xml>`);
  assert.equal(profile.registersUsed, 14);
  assert.ok(profile.warnings.some((w) => w.includes('High register pressure')));
});

test('KnexProgramProfiler.estimateFromText handles empty text and parses KinexBasic programs', () => {
  const empty = KnexProgramProfiler.estimateFromText('# comment only\n', KnexTextProgramming);
  assert.equal(empty.registersUsed, 0);
  assert.equal(empty.threadsUsed, 1);
  assert.equal(empty.bytecodeBytes, 136);

  const prog = KnexProgramProfiler.estimateFromText('set x = 10\nmotor A forward x\nwait 1', KnexTextProgramming);
  assert.equal(prog.registersUsed, 1);
  assert.ok(prog.bytecodeBytes > 136);
});
