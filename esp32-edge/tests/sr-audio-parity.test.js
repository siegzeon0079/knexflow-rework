import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  VOICE_PHRASE_MAP,
  VoiceCommandController,
  formatMultiNetCommandsCsv,
} from '../src/voice-commands.js';
import { HARDWARE_LIMITS } from '../src/resource-budget.js';
import { parseSrStatusLine } from '../src/edge-bridge-protocol.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SR_HEADER_PATH = path.resolve(__dirname, '../firmware/include/edge_sr_audio.h');
const headerSource = fs.readFileSync(SR_HEADER_PATH, 'utf8');

function inmp441SlotToPcm16(slot) {
  const v = (slot | 0) >> 14;
  if (v > 32767) return 32767;
  if (v < -32768) return -32768;
  return v;
}

test('edge_sr_audio.h kMultiNetCommands matches formatMultiNetCommandsCsv() (18 rows)', () => {
  const blockMatch = headerSource.match(
    /kMultiNetCommands\[\]\s*=\s*\{([\s\S]*?)\};/,
  );
  assert.ok(blockMatch, 'Expected kMultiNetCommands[] block in edge_sr_audio.h');

  const entryRe = /\{\s*(\d+)\s*,\s*"([^"]+)"\s*\}/g;
  const rows = [];
  let match;
  while ((match = entryRe.exec(blockMatch[1])) !== null) {
    rows.push(`${match[1]},${match[2]}`);
  }

  assert.equal(rows.length, 18);
  assert.equal(rows.join('\n'), formatMultiNetCommandsCsv());
});

test('edge_sr_audio.h sr_command_is_stop IDs match VOICE_PHRASE_MAP stop intents', () => {
  const fnMatch = headerSource.match(
    /bool\s+sr_command_is_stop\s*\([^)]*\)\s*\{([\s\S]*?)\}/,
  );
  assert.ok(fnMatch, 'Expected sr_command_is_stop function in edge_sr_audio.h');

  const headerStopIds = [...fnMatch[1].matchAll(/command_id\s*==\s*(\d+)/g)]
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);

  const jsStopIds = Object.values(VOICE_PHRASE_MAP)
    .filter((entry) => entry.intent === 'stop')
    .map((entry) => entry.commandId)
    .sort((a, b) => a - b);

  assert.deepEqual(headerStopIds, [12, 13, 14]);
  assert.deepEqual(headerStopIds, jsStopIds);
});

test('edge_sr_audio.h thresholds and SRAM headroom match JS controllers and budget', () => {
  const detMatch = headerSource.match(
    /EDGE_SR_MN_DET_THRESHOLD\s*=\s*([0-9.]+)f?/,
  );
  assert.ok(detMatch, 'Expected EDGE_SR_MN_DET_THRESHOLD in edge_sr_audio.h');
  const mnDetThreshold = Number.parseFloat(detMatch[1]);

  const ctrl = new VoiceCommandController();
  assert.ok(
    Number.isFinite(mnDetThreshold) && mnDetThreshold < ctrl.stopMinConfidence,
    `Expected EDGE_SR_MN_DET_THRESHOLD (${mnDetThreshold}) < stopMinConfidence (${ctrl.stopMinConfidence})`,
  );

  const sramMatch = headerSource.match(
    /EDGE_SR_MIN_INTERNAL_KB\s*=\s*(\d+)/,
  );
  assert.ok(sramMatch, 'Expected EDGE_SR_MIN_INTERNAL_KB in edge_sr_audio.h');
  const minInternalKb = Number.parseInt(sramMatch[1], 10);

  assert.equal(minInternalKb, 64);
  assert.equal(minInternalKb, HARDWARE_LIMITS.safeInternalSramHeadroomKb);
});

test('inmp441_slot_to_pcm16 shift-14 and int16 saturation behavior', () => {
  assert.equal(inmp441SlotToPcm16(0), 0);
  assert.equal(inmp441SlotToPcm16(1000 << 14), 1000);
  assert.equal(inmp441SlotToPcm16(0x7FFFFF00), 32767);
  assert.equal(inmp441SlotToPcm16(-0x80000000), -32768);
});

test('parseSrStatusLine parses valid SRSTAT lines, tolerates trailing newlines, and rejects malformed input', () => {
  const validLine =
    'SRSTAT state=ok wake=3 cmds=9 last_id=12 last_conf=0.71 stop_lat_ms=18 sram_min_kb=92 i2s_err=0 drops=0';
  assert.deepEqual(parseSrStatusLine(validLine), {
    valid: true,
    state: 'ok',
    wake: 3,
    cmds: 9,
    lastId: 12,
    lastConf: 0.71,
    stopLatMs: 18,
    sramMinKb: 92,
    i2sErr: 0,
    drops: 0,
  });

  const withNewline = parseSrStatusLine(`${validLine}\r\n`);
  assert.equal(withNewline.valid, true);
  assert.equal(withNewline.state, 'ok');
  assert.equal(withNewline.sramMinKb, 92);

  const unknownState = parseSrStatusLine(
    'SRSTAT state=bogus wake=0 cmds=0 last_id=0 last_conf=0.00 stop_lat_ms=0 sram_min_kb=100 i2s_err=0 drops=0',
  );
  assert.equal(unknownState.valid, false);
  assert.match(unknownState.reason, /Unknown SRSTAT state/);

  const missingField = parseSrStatusLine(
    'SRSTAT state=ok wake=3 cmds=9 last_id=12 last_conf=0.71 stop_lat_ms=18 sram_min_kb=92 i2s_err=0',
  );
  assert.equal(missingField.valid, false);
  assert.match(missingField.reason, /Missing required SRSTAT field: drops/);

  const nonSrstat = parseSrStatusLine('STATUS arm=1 mode=OFF color=red sram_free_kb=120 fps=0 usb_ok=1');
  assert.equal(nonSrstat.valid, false);
});
