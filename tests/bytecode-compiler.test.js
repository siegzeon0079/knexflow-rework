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
  assert.equal(manifest.soundSampleRate, 8000);
  assert.equal(soundBytes[40], 0x6C, 'expected 8000 Hz (SRCode=3, CompType=12) ISD2130 global header 0x6C');

  const raw = Buffer.from(manifest.controlProgram, 'base64');
  const startOffset = raw.readUInt16BE(0);
  const bytecode = raw.subarray(startOffset);
  assert.ok(bytecode.includes(0x0A), 'expected OUTPUT_SOUND (0x0A) opcode in compiled bytecode');
});

test('falls back to 8000 Hz when explicit 16000 Hz audio exceeds 131072-byte soundArea capacity', () => {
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

  const manifest = compiler.compileWorkspace(xml, 'Overflow Fallback Test', { soundSampleRate: 16000 });
  const soundBytes = Buffer.from(manifest.soundArea, 'base64');
  assert.equal(manifest.soundSampleRate, 8000);
  assert.equal(manifest.sounds.length, 4);
  assert.ok(manifest.soundLength > 0 && manifest.soundLength <= 131072);
  const firstStart = soundBytes[23] | (soundBytes[24] << 8) | (soundBytes[25] << 16);
  assert.equal(soundBytes[firstStart], 0x6C);
});

test('falls back to 5333 Hz when 8000 Hz audio exceeds 131072-byte soundArea capacity', () => {
  const tones = [220, 277, 330, 392, 440, 494, 550];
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

  const manifest = compiler.compileWorkspace(xml, 'Overflow 5333 Fallback Test');
  const soundBytes = Buffer.from(manifest.soundArea, 'base64');
  assert.equal(manifest.soundSampleRate, 5333);
  assert.equal(manifest.sounds.length, 7);
  assert.ok(manifest.soundLength > 0 && manifest.soundLength <= 131072);
  const firstStart = soundBytes[23] | (soundBytes[24] << 8) | (soundBytes[25] << 16);
  assert.equal(soundBytes[firstStart], 0x2C, 'expected 5333 Hz (SRCode=1, CompType=12) ISD2130 global header 0x2C');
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

test('compiles knex_if_sensor_color and knex_if_sensor_light with sensor ID 2 and DECISION opcode', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_if_sensor_color">
            <field name="PORT">2</field>
            <field name="OPERATOR">==</field>
            <field name="COLOR">blue</field>
            <statement name="DO">
              <block type="knex_if_sensor_light">
                <field name="CHANNEL">lightdiff</field>
                <field name="PORT">3</field>
                <field name="OPERATOR">&gt;</field>
                <field name="THRESHOLD">40</field>
                <statement name="DO">
                  <block type="knex_output_value">
                    <field name="OUTPUT">0</field>
                    <field name="VALUE">green</field>
                  </block>
                </statement>
              </block>
            </statement>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Color Light Test');
  const raw = Buffer.from(manifest.controlProgram, 'base64');
  assert.equal(raw[31 + 2], 2);
  assert.equal(raw[31 + 3], 2);
  assert.deepEqual(manifest.sensorPorts, [2, 3]);
  const bytecode = raw.subarray(raw.readUInt16BE(0));
  assert.ok(bytecode.includes(0x8E), 'expected DECISION opcode');
  assert.ok(bytecode.includes(0x08), 'expected SET_OUTPUTS opcode');
});

test('compiles switch_case, loop break/continue, and procedure call with ARGS/TIMES/return', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_variable_set">
            <field name="NAME">state</field>
            <field name="VALUE">1</field>
            <next>
              <block type="knex_loop_forever">
                <statement name="DO">
                  <block type="knex_switch_case">
                    <field name="EXPRESSION">state</field>
                    <field name="CASE1">1</field>
                    <statement name="DO1">
                      <block type="knex_procedure_call">
                        <field name="NAME">blink</field>
                        <field name="TIMES">2</field>
                        <field name="ARGS">{"speed": 50}</field>
                        <next>
                          <block type="knex_loop_break"></block>
                        </next>
                      </block>
                    </statement>
                    <field name="CASE2">2</field>
                    <statement name="DO2">
                      <block type="knex_loop_continue"></block>
                    </statement>
                    <statement name="DEFAULT">
                      <block type="knex_wait">
                        <field name="SECONDS">0.1</field>
                      </block>
                    </statement>
                  </block>
                </statement>
              </block>
            </next>
          </block>
        </statement>
      </block>
      <block type="knex_procedure_def">
        <field name="NAME">blink</field>
        <field name="PARAMS">speed</field>
        <statement name="DO">
          <block type="knex_output_value">
            <field name="OUTPUT">0</field>
            <field name="VALUE">red</field>
            <next>
              <block type="knex_procedure_return"></block>
            </next>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Control & Proc Test');
  const raw = Buffer.from(manifest.controlProgram, 'base64');
  const bytecode = raw.subarray(raw.readUInt16BE(0));
  assert.ok(bytecode.includes(0x05), 'expected GOSUB (0x05)');
  assert.ok(bytecode.includes(0x06), 'expected RETURN (0x06)');
  assert.ok(bytecode.includes(0x8E), 'expected DECISION (0x8E)');
  assert.ok(Object.prototype.hasOwnProperty.call(manifest.variables, 'speed'));
});

test('compiles stop_thread, stop_all_threads, and thread_join synchronization', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_thread_join">
            <field name="NAME">worker</field>
            <next>
              <block type="knex_stop_all_threads"></block>
            </next>
          </block>
        </statement>
      </block>
      <block type="knex_thread_def">
        <field name="NAME">worker</field>
        <statement name="DO">
          <block type="knex_wait">
            <field name="SECONDS">0.2</field>
            <next>
              <block type="knex_stop_thread"></block>
            </next>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Thread Sync Test');
  assert.ok(Object.prototype.hasOwnProperty.call(manifest.variables, '__th_worker_done'));
  const raw = Buffer.from(manifest.controlProgram, 'base64');
  const bytecode = raw.subarray(raw.readUInt16BE(0));
  assert.ok(bytecode.includes(0x03), 'expected STOP_THREAD (0x03)');
  assert.ok(bytecode.includes(0x04), 'expected STOP_ALL_THREADS (0x04)');
});

test('compiles navigate_waypoint and bounded dynamic arrays (constant & runtime index)', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_array_decl">
            <field name="NAME">scores</field>
            <field name="SIZE">3</field>
            <next>
              <block type="knex_variable_set">
                <field name="NAME">i</field>
                <field name="VALUE">1</field>
                <next>
                  <block type="knex_array_set">
                    <field name="NAME">scores</field>
                    <field name="INDEX">0</field>
                    <field name="VALUE">10</field>
                    <next>
                      <block type="knex_array_set">
                        <field name="NAME">scores</field>
                        <field name="INDEX">i</field>
                        <field name="VALUE">25</field>
                        <next>
                          <block type="knex_variable_set">
                            <field name="NAME">picked</field>
                            <field name="VALUE">scores[i]</field>
                            <next>
                              <block type="knex_navigate_waypoint">
                                <field name="X">40</field>
                                <field name="Y">30</field>
                                <field name="SPEED">45</field>
                              </block>
                            </next>
                          </block>
                        </next>
                      </block>
                    </next>
                  </block>
                </next>
              </block>
            </next>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Waypoint & Array Test');
  assert.ok(Object.prototype.hasOwnProperty.call(manifest.variables, '_arr_scores_0'));
  assert.ok(Object.prototype.hasOwnProperty.call(manifest.variables, '_arr_scores_1'));
  assert.ok(Object.prototype.hasOwnProperty.call(manifest.variables, '_arr_scores_2'));
  assert.ok(Object.prototype.hasOwnProperty.call(manifest.variables, 'picked'));
  const raw = Buffer.from(manifest.controlProgram, 'base64');
  const bytecode = raw.subarray(raw.readUInt16BE(0));
  assert.ok(bytecode.includes(0x09), 'expected SET_MOTORS (0x09) from waypoint expansion');
  assert.ok(bytecode.includes(0x8E), 'expected DECISION (0x8E) for dynamic array dispatch');
});

test('compiles knex_beacon to single SET_OUTPUTS (0x08) with [val, val] and outputChannels [0, 1]', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_beacon">
            <field name="VALUE">green</field>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Beacon Test');
  assert.deepEqual(manifest.outputChannels, [0, 1]);
  assert.ok(manifest.supportedBlocks.includes('knex_beacon'));
  const raw = Buffer.from(manifest.controlProgram, 'base64');
  assert.equal(raw[48], 32);
  assert.equal(raw[49], 32);
  const entry = raw.readUInt16BE(0);
  assert.equal(raw[entry], 0x01);
  assert.equal(raw[entry + 3], 0x08);
  assert.equal(raw[entry + 6], 4);
  assert.equal(raw[entry + 7], 4);
});

test('compiles Blockly controls_if (if / elseif / else) inside threads and main program', () => {
  const xml = `
    <xml xmlns="https://developers.google.com/blockly/xml">
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_motor_run">
            <field name="MOTOR">B</field>
            <field name="DIRECTION">rev</field>
            <field name="SPEED">100</field>
            <next>
              <block type="knex_wait">
                <field name="SECONDS">1</field>
                <next>
                  <block type="knex_stop_motors">
                    <field name="MOTOR">all</field>
                  </block>
                </next>
              </block>
            </next>
          </block>
        </statement>
      </block>
      <block type="knex_thread_def">
        <field name="NAME">thread_1</field>
        <statement name="DO">
          <block type="controls_if">
            <mutation elseif="1" else="1"></mutation>
            <value name="IF0">
              <block type="logic_compare">
                <field name="OP">EQ</field>
                <value name="A">
                  <block type="knex_button_value">
                    <field name="PORT">4</field>
                  </block>
                </value>
                <value name="B">
                  <shadow type="math_number"><field name="NUM">0</field></shadow>
                  <block type="math_number"><field name="NUM">1</field></block>
                </value>
              </block>
            </value>
            <statement name="DO0">
              <block type="knex_play_melody">
                <field name="MELODY">oiia_cat</field>
                <field name="VOLUME">100</field>
              </block>
            </statement>
            <value name="IF1">
              <block type="logic_compare">
                <field name="OP">LT</field>
                <value name="A">
                  <block type="knex_sensor_value">
                    <field name="PORT">1</field>
                  </block>
                </value>
                <value name="B">
                  <block type="math_number"><field name="NUM">120</field></block>
                </value>
              </block>
            </value>
            <statement name="DO1">
              <block type="knex_beacon">
                <field name="VALUE">green</field>
              </block>
            </statement>
            <statement name="ELSE">
              <block type="knex_beacon">
                <field name="VALUE">red</field>
              </block>
            </statement>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const manifest = compiler.compileWorkspace(xml, 'Controls If Test');
  assert.equal(manifest.sounds.length, 1);
  const raw = Buffer.from(manifest.controlProgram, 'base64');
  const bytecode = raw.subarray(raw.readUInt16BE(0));
  assert.ok(bytecode.includes(0x8E), 'expected DECISION (0x8E) for controls_if');
  assert.ok(bytecode.includes(0x0A) || bytecode.includes(0x8A), 'expected OUTPUT_SOUND (0x0A/0x8A) inside DO0');
  assert.ok(bytecode.includes(0x08) || bytecode.includes(0x88), 'expected SET_OUTPUTS (0x08/0x88) inside DO1/ELSE');
});

test('parseXmlTree strips nested XML comments completely and rejects unclosed comments', () => {
  const { parseXmlTree } = require('../js/bytecode-ir.js');

  const xmlWithComments = `
    <!-- standard comment -->
    <xml xmlns="https://developers.google.com/blockly/xml">
      <!<!--inner-->-- crafted outer comment -->
      <block type="knex_start">
        <statement name="DO">
          <block type="knex_wait">
            <field name="SECONDS">0.5</field>
          </block>
        </statement>
      </block>
    </xml>
  `;

  const tree = parseXmlTree(xmlWithComments);
  assert.equal(tree.tag, 'xml');
  const manifest = compiler.compileWorkspace(xmlWithComments, 'Comment Strip Test');
  assert.ok(manifest.controlProgramLength > 136);

  assert.throws(
    () => parseXmlTree('<xml><!-- unclosed comment <block type="knex_start"/></xml>'),
    /malformed or unclosed XML comments/i
  );
  assert.throws(
    () => parseXmlTree('<xml>stray close --></xml>'),
    /malformed or unclosed XML comments/i
  );
});
