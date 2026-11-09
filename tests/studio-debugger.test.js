'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const KnexProtocolEngine = require('../js/protocol-knex.js');

test('index.html contains all Milestone 39 In-Flight Debugger and Variable Watch elements', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

  // Header toolbar debugger buttons & state pill
  assert.match(html, /id="pauseProgramBtn"/, 'Must contain pauseProgramBtn');
  assert.match(html, /id="resumeProgramBtn"/, 'Must contain resumeProgramBtn');
  assert.match(html, /id="stepProgramBtn"/, 'Must contain stepProgramBtn');
  assert.match(html, /id="stopProgramBtn"/, 'Must contain stopProgramBtn');
  assert.match(html, /id="headerInterpreterStatePill"/, 'Must contain headerInterpreterStatePill');

  // Dedicated In-Flight Debugger & PIC RAM Watch panel
  assert.match(html, /id="inFlightDebuggerPanel"/, 'Must contain inFlightDebuggerPanel');
  assert.match(html, /id="debuggerInterpreterStateBadge"/, 'Must contain debuggerInterpreterStateBadge');
  assert.match(html, /id="dbgPauseBtn"/, 'Must contain dbgPauseBtn');
  assert.match(html, /id="dbgResumeBtn"/, 'Must contain dbgResumeBtn');
  assert.match(html, /id="dbgStepBtn"/, 'Must contain dbgStepBtn');
  assert.match(html, /id="dbgStopBtn"/, 'Must contain dbgStopBtn');

  // Packet 3 Multi-Thread PC Tracker
  assert.match(html, /id="threadTrackerGrid"/, 'Must contain threadTrackerGrid');
  assert.match(html, /id="threadTrackerFreshness"/, 'Must contain threadTrackerFreshness');

  // Live Variable Watch & Injection Table
  assert.match(html, /id="variableWatchTable"/, 'Must contain variableWatchTable');
  assert.match(html, /id="variableWatchTbody"/, 'Must contain variableWatchTbody');
  assert.match(html, /id="variableInjectStatus"/, 'Must contain variableInjectStatus');

  // SFC Preview active thread tracker overlay
  assert.match(html, /id="sfcThreadTracker"/, 'Must contain sfcThreadTracker');
  assert.match(html, /id="sfcActiveThreadCount"/, 'Must contain sfcActiveThreadCount');
  assert.match(html, /id="sfcThreadBadges"/, 'Must contain sfcThreadBadges');
});

test('KnexProtocolEngine correctly constructs in-flight debugger wire packets', () => {
  const protocol = new KnexProtocolEngine();

  // 'CD' Pause
  const pause = protocol.buildControlProgramPausePacket();
  assert.equal(pause[0], 0x43);
  assert.equal(pause[1], 0x44);

  // 'CE' Resume
  const resume = protocol.buildControlProgramResumePacket();
  assert.equal(resume[0], 0x43);
  assert.equal(resume[1], 0x45);

  // 'CC' Single Step
  const step = protocol.buildControlProgramSingleStepPacket();
  assert.equal(step[0], 0x43);
  assert.equal(step[1], 0x43);

  // 'CB' Stop
  const stop = protocol.buildControlProgramStopPacket();
  assert.equal(stop[0], 0x43);
  assert.equal(stop[1], 0x42);

  // 'CG' SetVariable (e.g. var5 = 50.0)
  const setVar = protocol.buildSetVariablePacket(5, 50.0);
  assert.equal(setVar[0], 0x43);
  assert.equal(setVar[1], 0x47);
  assert.equal(setVar[2], 5); // index
  const view = new DataView(setVar.buffer);
  assert.equal(view.getFloat32(3, false), 50.0);
});

test('KnexProtocolEngine decodes Packet 3 threads and variables correctly', () => {
  const protocol = new KnexProtocolEngine();
  const packet = new Uint8Array(64);
  packet[0] = 0xFF;
  packet[1] = 0x03;

  // Set thread 0 PC to 0x0042, thread 1 PC to 0x01A0
  packet[2] = 0x00;
  packet[3] = 0x42;
  packet[4] = 0x01;
  packet[5] = 0xA0;

  // Unused variable slots to 0xFF
  for (let offset = 34; offset < 59; offset += 5) {
    packet[offset] = 0xFF;
  }

  // Slot 0: var5 = 12.5
  packet[34] = 5;
  new DataView(packet.buffer).setFloat32(35, 12.5, false);

  // Slot 1: var9 = -3.25
  packet[39] = 9;
  new DataView(packet.buffer).setFloat32(40, -3.25, false);

  const res = protocol.processInputReport(packet);
  assert.equal(res.type, 'telemetry');
  assert.equal(res.subType, 3);

  assert.equal(protocol.interpreter.threadIndices[0], 0x0042);
  assert.equal(protocol.interpreter.threadIndices[1], 0x01A0);
  assert.equal(protocol.interpreter.threadIndices[2], 0);

  assert.equal(protocol.interpreter.variables.length, 2);
  assert.equal(protocol.interpreter.variables[0].index, 5);
  assert.equal(protocol.interpreter.variables[0].value, 12.5);
  assert.equal(protocol.interpreter.variables[1].index, 9);
  assert.equal(protocol.interpreter.variables[1].value, -3.25);
});
