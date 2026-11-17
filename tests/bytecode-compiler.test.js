const test = require('node:test');
const assert = require('node:assert/strict');

const compiler = require('../js/bytecode-compiler.js');

test('compiles linear motor + wait program with 136-byte header and safety stop', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_motor_run">
            <field name="MOTOR">A</field>
            <field name="DIRECTION">fwd</field>
            <field name="SPEED">50</field>
            <next>
              <block type="knex_wait">
                <field name="SECONDS">1.5</field>
              </block>
            </next>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Rover Test', {
    compiledAt: new Date(2026, 10, 13, 12, 30, 45),
  });

  assert.equal(manifest.name, 'Rover Test');
  assert.deepEqual(manifest.motorPorts, ['A']);
  assert.ok(manifest.controlProgramLength > 136);

  const raw = Buffer.from(manifest.controlProgram, 'base64');
  assert.equal(raw.length, 32768);
  // Thread 0 entry = 136 (0x0088)
  assert.equal(raw.readUInt16BE(0), 136);
  // Motor A active mask at offset 40
  assert.equal(raw[40], 16);
  // Name length at offset 71
  assert.equal(raw[71], 'Rover Test'.length);
  // First instruction at 136 is THREAD_START (0x01, 0x00, 0x00)
  assert.equal(raw[136], 0x01);
  // Last instruction ends with STOP_THREAD (0x03, 0x00, 0x01)
  const end = manifest.controlProgramLength;
  assert.equal(raw[end - 3], 0x03);
  assert.equal(raw[end - 2], 0x00);
  assert.equal(raw[end - 1], 0x01);
});

test('compiles control flow with sensor distance condition and variable MAKE', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_variable_set">
            <field name="VAR">speed</field>
            <field name="VALUE">45</field>
            <next>
              <block type="knex_loop_forever">
                <statement name="DO">
                  <block type="knex_if_sensor_distance">
                    <field name="PORT">2</field>
                    <field name="OP">&lt;</field>
                    <field name="VALUE">150</field>
                    <statement name="DO">
                      <block type="knex_stop_motors">
                        <field name="MOTOR">all</field>
                      </block>
                    </statement>
                    <statement name="ELSE">
                      <block type="knex_wait">
                        <field name="SECONDS">0.2</field>
                      </block>
                    </statement>
                  </block>
                </statement>
              </block>
            </next>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Obstacle Loop');
  assert.deepEqual(manifest.sensorPorts, [2]);
  assert.equal(manifest.variables.speed, 5);

  const raw = Buffer.from(manifest.controlProgram, 'base64');
  // Port 2 sensor ID = 1 (ultrasonic) at offset 31 + 2 = 33
  assert.equal(raw[33], 1);
  // Should contain MAKE (0x0D) and DECISION (0x0E or 0x8E)
  const payload = raw.subarray(136, manifest.controlProgramLength);
  assert.ok(payload.includes(0x0D));
  assert.ok(payload.includes(0x0E) || payload.includes(0x8E));
});

test('compiles multi-thread workspace with thread table entries', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_wait"><field name="SECONDS">1</field></block>
        </statement>
      </block>
      <block type="knex_thread_def">
        <statement name="DO">
          <block type="knex_output_value">
            <field name="OUTPUT">0</field>
            <field name="VALUE">green</field>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Dual Thread');
  const raw = Buffer.from(manifest.controlProgram, 'base64');
  assert.equal(raw.readUInt16BE(0), 136);
  assert.ok(raw.readUInt16BE(2) > 136);
  assert.equal(manifest.resourceProfile.threadsUsed, 2);
});

test('omits soundArea when no sounds are used so firmware-ui accepts motor-only programs', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_motor_run">
            <field name="MOTOR">A</field>
            <field name="DIRECTION">fwd</field>
            <field name="SPEED">100</field>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Motor Only');
  assert.equal(manifest.soundArea, undefined);
  assert.equal(manifest.soundLength, 0);
  assert.equal(manifest.soundChecksum, 0);
});

test('compiles knex_play_melody (lion_fanfare) into ISD2130 soundArea and OUTPUT_SOUND bytecode', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_play_melody">
            <field name="MELODY">lion_fanfare</field>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Melody Test');
  const soundBytes = Buffer.from(manifest.soundArea, 'base64');
  assert.equal(soundBytes.length, 131072);
  assert.ok(manifest.soundLength > 0);
  assert.equal(manifest.sounds.length, 1);
  assert.equal(manifest.soundSampleRate, 16000);

  const raw = Buffer.from(manifest.controlProgram, 'base64');
  const startOffset = raw.readUInt16BE(0);
  const bytecode = raw.subarray(startOffset);
  assert.ok(bytecode.includes(0x0A), 'expected OUTPUT_SOUND (0x0A) opcode in compiled bytecode');
});

test('falls back to 8000 Hz when 16000 Hz audio exceeds 131072-byte soundArea capacity', () => {
  const tones = [220, 330, 440, 550];
  let chain = '';
  for (let i = tones.length - 1; i >= 0; i--) {
    const nextXml = chain ? `<next>${chain}</next>` : '';
    chain = `
      <block type="knex_tone">
        <field name="FREQ">${tones[i]}</field>
        <field name="DURATION">5.0</field>
        ${nextXml}
      </block>
    `;
  }
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">${chain}</statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Overflow Fallback Test');
  assert.equal(manifest.soundSampleRate, 8000);
  assert.equal(manifest.sounds.length, 4);
  assert.ok(manifest.soundLength > 0 && manifest.soundLength <= 131072);
});

test('compiles knex_audio_cue and knex_voice_say into ISD2130 soundArea via KnexAudioCues', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_audio_cue">
            <field name="CUE">ready</field>
            <field name="WAIT">FALSE</field>
            <field name="VOLUME">80</field>
            <next>
              <block type="knex_voice_say">
                <field name="PROMPT">go</field>
                <field name="WAIT">TRUE</field>
                <field name="VOLUME">100</field>
              </block>
            </next>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Cue Voice Test');
  const soundBytes = Buffer.from(manifest.soundArea, 'base64');
  assert.equal(soundBytes.length, 131072);
  assert.ok(manifest.soundLength > 0);
  assert.equal(manifest.sounds.length, 2);

  const raw = Buffer.from(manifest.controlProgram, 'base64');
  const startOffset = raw.readUInt16BE(0);
  const bytecode = raw.subarray(startOffset);
  assert.ok(bytecode.includes(0x0A), 'expected OUTPUT_SOUND (0x0A) opcode in compiled bytecode');
});

test('falls back to 8000 Hz when 16000 Hz audio exceeds 131072-byte soundArea capacity', () => {
  const tones = [220, 330, 440, 550];
  let chain = '';
  for (let i = tones.length - 1; i >= 0; i--) {
    const nextXml = chain ? `<next>${chain}</next>` : '';
    chain = `
      <block type="knex_tone">
        <field name="FREQ">${tones[i]}</field>
        <field name="DURATION">5.0</field>
        ${nextXml}
      </block>
    `;
  }
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">${chain}</statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Overflow Fallback Test');
  assert.equal(manifest.soundSampleRate, 8000);
  assert.equal(manifest.sounds.length, 4);
  assert.ok(manifest.soundLength > 0 && manifest.soundLength <= 131072);
});
