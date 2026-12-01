import test from 'node:test';
import assert from 'node:assert/strict';

import {
  RECOMMENDED_SOAK_DURATION_SEC,
  DEFAULT_SOAK_THRESHOLDS,
  TEN_MINUTE_SOAK_THRESHOLDS,
  BENCH_VISION_ONLY_THRESHOLDS,
  parseEdgeStatusLine,
  parseSoakLogText,
  evaluateSoakSamples,
  formatSoakReport,
} from '../src/soak-evaluator.js';

function makeHealthy10MinSamples(count = 61, overrides = {}) {
  const samples = [];
  for (let i = 0; i < count; i += 1) {
    samples.push({
      timestampMs: i * 10_000,
      freeInternalSramKb: 96,
      usbOk: true,
      usbHidDisconnects: 0,
      usbLoopMs: 2.1,
      fps: 20,
      ...(i === count - 1 ? { stopLatencyMs: 65 } : {}),
      ...overrides,
    });
  }
  return samples;
}

test('exact boundary thresholds pass DEFAULT_SOAK_THRESHOLDS and TEN_MINUTE_SOAK_THRESHOLDS', () => {
  const samples = makeHealthy10MinSamples(61, {
    freeInternalSramKb: 64,
    usbHidDisconnects: 0,
    usbLoopMs: 5,
    stopLatencyMs: 100,
    usbOk: true,
  });

  const defResult = evaluateSoakSamples(samples);
  assert.equal(defResult.passed, true);
  assert.equal(defResult.sampleCount, 61);
  assert.equal(defResult.metrics.durationSec, RECOMMENDED_SOAK_DURATION_SEC);
  assert.equal(defResult.metrics.minFreeInternalSramKb, 64);
  assert.equal(defResult.metrics.usbHidDisconnects, 0);
  assert.equal(defResult.metrics.p95UsbLoopMs, 5);
  assert.equal(defResult.metrics.maxStopLatencyMs, 100);
  assert.deepEqual(defResult.failures, []);

  const tenMinResult = evaluateSoakSamples(samples, TEN_MINUTE_SOAK_THRESHOLDS);
  assert.equal(tenMinResult.passed, true);
  assert.equal(tenMinResult.gates.durationSec.passed, true);
  assert.equal(tenMinResult.gates.usbConnected.passed, true);
});

test('SRAM gate fails when freeInternalSramKb or sramMinKb drops below 64 KB', () => {
  const lowFree = makeHealthy10MinSamples(5);
  lowFree[3].freeInternalSramKb = 63;

  const resFree = evaluateSoakSamples(lowFree);
  assert.equal(resFree.passed, false);
  assert.equal(resFree.gates.minFreeInternalSramKb.passed, false);
  assert.equal(resFree.gates.minFreeInternalSramKb.actual, 63);
  assert.match(resFree.failures.join('\n'), /SRAM/i);

  const lowSrMin = makeHealthy10MinSamples(5, { freeInternalSramKb: 104 });
  lowSrMin[2].sramMinKb = 62;

  const resSrMin = evaluateSoakSamples(lowSrMin);
  assert.equal(resSrMin.passed, false);
  assert.equal(resSrMin.gates.minFreeInternalSramKb.passed, false);
  assert.equal(resSrMin.gates.minFreeInternalSramKb.actual, 62);
});

test('USB HID disconnect gate fails on count, boolean flag, or usbOk true->false drop', () => {
  const explicitCount = makeHealthy10MinSamples(4);
  explicitCount[2].usbHidDisconnects = 1;
  const res1 = evaluateSoakSamples(explicitCount);
  assert.equal(res1.passed, false);
  assert.equal(res1.gates.usbHidDisconnects.actual, 1);

  const boolFlag = makeHealthy10MinSamples(4);
  boolFlag[1].usbHidDisconnect = true;
  const res2 = evaluateSoakSamples(boolFlag);
  assert.equal(res2.passed, false);
  assert.equal(res2.gates.usbHidDisconnects.actual, 1);

  const dropTransition = makeHealthy10MinSamples(4);
  dropTransition[2].usbOk = false;
  dropTransition[3].usbOk = false;
  const res3 = evaluateSoakSamples(dropTransition);
  assert.equal(res3.passed, false);
  assert.equal(res3.gates.usbHidDisconnects.actual, 1);

  // Steady usbOk: false (ESP32-S3 + OV2640 bench without K'NEX box) emits warning, 0 disconnects
  const steadyNoUsb = makeHealthy10MinSamples(4, { usbOk: false });
  const resBench = evaluateSoakSamples(steadyNoUsb, BENCH_VISION_ONLY_THRESHOLDS);
  assert.equal(resBench.passed, true);
  assert.equal(resBench.metrics.usbHidDisconnects, 0);
  assert.match(resBench.warnings.join('\n'), /usb_ok=0/);

  const resStrictUsb = evaluateSoakSamples(steadyNoUsb, {
    ...BENCH_VISION_ONLY_THRESHOLDS,
    requireUsbConnected: true,
  });
  assert.equal(resStrictUsb.passed, false);
  assert.equal(resStrictUsb.gates.usbConnected.passed, false);
});

test('nearest-rank P95 usbLoopMs and max_usb_tick_us microsecond conversion', () => {
  // 19 samples at 2 ms + 1 spike at 9 ms => N=20, rank ceil(0.95*20)-1 = 18 => 2 ms (PASS)
  const samples20 = [];
  for (let i = 0; i < 19; i += 1) {
    samples20.push({ freeInternalSramKb: 96, usbHidDisconnects: 0, usbLoopMs: 2, stopLatencyMs: 50 });
  }
  samples20.push({ freeInternalSramKb: 96, usbHidDisconnects: 0, usbLoopMs: 9, stopLatencyMs: 50 });

  const passRes = evaluateSoakSamples(samples20);
  assert.equal(passRes.passed, true);
  assert.equal(passRes.metrics.p95UsbLoopMs, 2);
  assert.equal(passRes.metrics.maxUsbLoopMs, 9);

  // 19 samples at 2 ms + 2 spikes at 9 ms => N=21, rank ceil(0.95*21)-1 = 19 => 9 ms (FAIL)
  const samples21 = [
    ...samples20,
    { freeInternalSramKb: 96, usbHidDisconnects: 0, max_usb_tick_us: 9000, stopLatencyMs: 50 },
  ];
  const failRes = evaluateSoakSamples(samples21);
  assert.equal(failRes.passed, false);
  assert.equal(failRes.metrics.p95UsbLoopMs, 9);
  assert.equal(failRes.gates.p95UsbLoopMs.passed, false);

  // Microsecond conversion check: 4800 us -> 4.8 ms (<= 5 ms)
  const usSample = evaluateSoakSamples([
    { freeInternalSramKb: 80, usbHidDisconnects: 0, max_usb_tick_us: 4800, stopLatencyMs: 40 },
  ]);
  assert.equal(usSample.passed, true);
  assert.equal(usSample.metrics.p95UsbLoopMs, 4.8);
});

test('stop latency gate enforces <= 100 ms strictly and skips cleanly under BENCH_VISION_ONLY_THRESHOLDS', () => {
  const highStop = makeHealthy10MinSamples(3, { stopLatencyMs: 101 });
  const failStop = evaluateSoakSamples(highStop);
  assert.equal(failStop.passed, false);
  assert.equal(failStop.gates.maxStopLatencyMs.passed, false);
  assert.equal(failStop.metrics.maxStopLatencyMs, 101);

  const missingStop = [
    { timestampMs: 0, freeInternalSramKb: 100, usbLoopMs: 1.5, usbHidDisconnects: 0 },
    { timestampMs: 10_000, freeInternalSramKb: 98, usbLoopMs: 1.8, usbHidDisconnects: 0 },
  ];
  const strictMissing = evaluateSoakSamples(missingStop);
  assert.equal(strictMissing.passed, false);
  assert.equal(strictMissing.gates.maxStopLatencyMs.passed, false);

  const benchMissing = evaluateSoakSamples(missingStop, BENCH_VISION_ONLY_THRESHOLDS);
  assert.equal(benchMissing.passed, true);
  assert.equal(benchMissing.gates.maxStopLatencyMs.skipped, true);
  assert.match(benchMissing.warnings.join('\n'), /skipped/i);
});

test('optional :81 WebSocket P95 RTT gate and 10-minute duration enforcement', () => {
  const shortSoak = makeHealthy10MinSamples(10, { wsRttMs: 18 }); // 90 seconds
  const resOkWs = evaluateSoakSamples(shortSoak);
  assert.equal(resOkWs.passed, true);
  assert.equal(resOkWs.gates.wsP95RttMs.passed, true);
  assert.equal(resOkWs.metrics.p95WsRttMs, 18);
  assert.match(resOkWs.warnings.join('\n'), /shorter than the recommended 600 s/);

  const resShortTenMin = evaluateSoakSamples(shortSoak, TEN_MINUTE_SOAK_THRESHOLDS);
  assert.equal(resShortTenMin.passed, false);
  assert.equal(resShortTenMin.gates.durationSec.passed, false);
  assert.equal(resShortTenMin.metrics.durationSec, 90);

  const slowWs = makeHealthy10MinSamples(5, { wsRttMs: 28 });
  const resSlowWs = evaluateSoakSamples(slowWs);
  assert.equal(resSlowWs.passed, false);
  assert.equal(resSlowWs.gates.wsP95RttMs.passed, false);
});

test('defensive handling of empty/invalid inputs, NaN/negative metrics, and custom thresholds', () => {
  for (const badInput of [[], null, undefined, 'not-an-array']) {
    const res = evaluateSoakSamples(badInput);
    assert.equal(res.passed, false);
    assert.equal(res.sampleCount, 0);
    assert.ok(res.failures.length >= 1);
  }

  const corrupted = [
    { freeInternalSramKb: Number.NaN, usbLoopMs: -1, stopLatencyMs: 25, usbHidDisconnects: 0 },
  ];
  const badRes = evaluateSoakSamples(corrupted);
  assert.equal(badRes.passed, false);
  assert.ok(badRes.failures.length >= 2);

  const custom = evaluateSoakSamples(
    [{ freeInternalSramKb: 70, usbLoopMs: 6.5, stopLatencyMs: 110, usbHidDisconnects: 0 }],
    { minFreeInternalSramKb: 68, maxP95UsbLoopMs: 8, maxStopLatencyMs: 120 },
  );
  assert.equal(custom.passed, true);
  assert.equal(DEFAULT_SOAK_THRESHOLDS.minFreeInternalSramKb, 64);
});

test('parseEdgeStatusLine + parseSoakLogText integrate STATUS, SRSTAT, MJPEGSTAT, HID events, and timestamps', () => {
  const noMaxTick = parseEdgeStatusLine('STATUS arm=0 mode=OFF color=red sram_free_kb=112 fps=20 usb_ok=1');
  assert.equal(noMaxTick.valid, true);
  assert.equal(noMaxTick.maxUsbTickUs, null);

  const withTrackAndInvert = parseEdgeStatusLine(
    'STATUS arm=1 mode=BLOB color=red sram_free_kb=154 fps=12.6 usb_ok=1 max_usb_tick_us=56 track=TURRET invert=0001'
  );
  assert.equal(withTrackAndInvert.valid, true);
  assert.equal(withTrackAndInvert.track, 'TURRET');
  assert.equal(withTrackAndInvert.invert, '0001');

  assert.equal(
    parseEdgeStatusLine(
      'STATUS arm=1 mode=BLOB color=red sram_free_kb=154 fps=12.6 usb_ok=1 max_usb_tick_us=56 track=TURRET invert=1020'
    ).valid,
    false
  );

  assert.equal(parseEdgeStatusLine('').valid, false);
  assert.equal(parseEdgeStatusLine('PING').valid, false);
  assert.equal(parseEdgeStatusLine('STATUS arm=2 mode=OFF color=red sram_free_kb=112 fps=20 usb_ok=1').valid, false);
  assert.equal(parseEdgeStatusLine('STATUS arm=0 mode=OFF color=red sram_free_kb=112 fps=20 usb_ok=1 usb_ok=1').valid, false);

  const logText = [
    '# Bench soak capture',
    '[0] HID READY 2A3A:03E8',
    '[0] STATUS arm=1 mode=BLOB color=red sram_free_kb=94 fps=22.5 usb_ok=1 max_usb_tick_us=1850',
    '[0] SRSTAT state=ok wake=1 cmds=1 last_id=1 last_conf=0.88 stop_lat_ms=0 sram_min_kb=88 i2s_err=0 drops=0',
    '[0] MJPEGSTAT active=1 frames=45 drops=1 timeouts=0 clients=1 port=82',
    'WS_RTT_MS 14',
    '[300000] STATUS arm=1 mode=BLOB color=red sram_free_kb=92 fps=21.0 usb_ok=1 max_usb_tick_us=2100',
    'WS_RTT_MS 19',
    '[600000] SR CMD 12 0.91 ACCEPT',
    '[600000] STATUS arm=0 mode=OFF color=red sram_free_kb=95 fps=20.5 usb_ok=1 max_usb_tick_us=1950',
    '[600000] SRSTAT state=ok wake=1 cmds=2 last_id=12 last_conf=0.91 stop_lat_ms=54 sram_min_kb=86 i2s_err=0 drops=0',
    '[600000] MJPEGSTAT active=1 frames=12040 drops=12 timeouts=0 clients=1 port=82',
  ].join('\n');

  const parsed = parseSoakLogText(logText);
  assert.equal(parsed.stats.statusLines, 3);
  assert.equal(parsed.stats.srStatLines, 2);
  assert.equal(parsed.stats.mjpegStatLines, 2);
  assert.equal(parsed.stats.hidReadyEvents, 1);
  assert.equal(parsed.stats.hidDisconnectEvents, 0);

  const evalPass = evaluateSoakSamples(parsed.samples, TEN_MINUTE_SOAK_THRESHOLDS);
  assert.equal(evalPass.passed, true);
  assert.equal(evalPass.metrics.minFreeInternalSramKb, 86);
  assert.equal(evalPass.metrics.maxStopLatencyMs, 54);
  assert.equal(evalPass.metrics.durationSec, 600);
  assert.equal(evalPass.metrics.p95WsRttMs, 19);

  // Disconnect log is captured even across ISO timestamps
  const disconnectLog = [
    '[2026-11-19T18:00:00.000Z] STATUS arm=1 mode=OFF color=red sram_free_kb=90 fps=20.0 usb_ok=1 max_usb_tick_us=1500',
    '[2026-11-19T18:01:00.000Z] HID DISCONNECTED',
    '[2026-11-19T18:01:05.000Z] STATUS arm=1 mode=OFF color=red sram_free_kb=90 fps=20.0 usb_ok=0 max_usb_tick_us=1600',
    'STOP_LAT_MS 48',
  ].join('\n');

  const parsedDisc = parseSoakLogText(disconnectLog);
  assert.equal(parsedDisc.stats.hidDisconnectEvents, 1);
  const evalFail = evaluateSoakSamples(parsedDisc.samples);
  assert.equal(evalFail.passed, false);
  assert.equal(evalFail.metrics.usbHidDisconnects, 1);
  assert.equal(evalFail.metrics.durationSec, 65);
});

test('formatSoakReport produces readable PASS and FAIL summaries', () => {
  const passSummary = formatSoakReport(evaluateSoakSamples(makeHealthy10MinSamples(5)));
  assert.match(passSummary, /^SOAK RESULT: PASS/m);
  assert.match(passSummary, /\[PASS\] minFreeInternalSramKb:/);

  const failSummary = formatSoakReport(evaluateSoakSamples([]));
  assert.match(failSummary, /^SOAK RESULT: FAIL/m);
  assert.match(failSummary, /Failures:/);
  assert.match(failSummary, /No soak samples provided/);
});

test('USB hot-unplug / re-plug (1 -> 0 -> 1) tracks reconnects and enforces auto-disarm failsafe (Task E6.2.2)', () => {
  const safeHotplugLog = [
    '[0] STATUS arm=1 mode=BLOB color=red sram_free_kb=154 fps=12.6 usb_ok=1 max_usb_tick_us=56',
    '[1000] HID DISCONNECTED',
    '[1020] STATUS arm=0 mode=BLOB color=red sram_free_kb=154 fps=12.6 usb_ok=0 max_usb_tick_us=42',
    '[3500] HID READY 2A3A:03E8',
    '[3520] STATUS arm=0 mode=BLOB color=red sram_free_kb=153 fps=12.6 usb_ok=1 max_usb_tick_us=88',
    'STOP_LAT_MS 22',
  ].join('\n');

  const parsedSafe = parseSoakLogText(safeHotplugLog);
  assert.equal(parsedSafe.stats.hidDisconnectEvents, 1);
  assert.equal(parsedSafe.stats.hidReadyEvents, 1);

  const evalSafe = evaluateSoakSamples(parsedSafe.samples, {
    maxUsbHidDisconnects: 1,
    requireDisarmedOnUsbFault: true,
  });
  assert.equal(evalSafe.passed, true);
  assert.equal(evalSafe.metrics.usbHidDisconnects, 1);
  assert.equal(evalSafe.metrics.usbHidReconnects, 1);
  assert.equal(evalSafe.metrics.unsafeUsbFaultArmedSamples, 0);
  assert.equal(evalSafe.gates.disarmedOnUsbFault.passed, true);

  // Failsafe violation 1: arm=1 remains active while usb_ok=0
  const armedWhileDisconnected = [
    '[0] STATUS arm=1 mode=BLOB color=red sram_free_kb=154 fps=12.6 usb_ok=1 max_usb_tick_us=56',
    '[1000] HID DISCONNECTED',
    '[1020] STATUS arm=1 mode=BLOB color=red sram_free_kb=154 fps=12.6 usb_ok=0 max_usb_tick_us=42',
    'STOP_LAT_MS 22',
  ].join('\n');
  const failDisconnected = evaluateSoakSamples(parseSoakLogText(armedWhileDisconnected).samples, {
    maxUsbHidDisconnects: 1,
    requireDisarmedOnUsbFault: true,
  });
  assert.equal(failDisconnected.passed, false);
  assert.equal(failDisconnected.gates.disarmedOnUsbFault.passed, false);
  assert.equal(failDisconnected.metrics.unsafeUsbFaultArmedSamples, 1);

  // Failsafe violation 2: arm=1 immediately upon 0 -> 1 reconnect
  const armedOnReconnect = [
    '[0] STATUS arm=1 mode=BLOB color=red sram_free_kb=154 fps=12.6 usb_ok=1 max_usb_tick_us=56',
    '[1000] HID DISCONNECTED',
    '[1020] STATUS arm=0 mode=BLOB color=red sram_free_kb=154 fps=12.6 usb_ok=0 max_usb_tick_us=42',
    '[3500] HID READY 2A3A:03E8',
    '[3520] STATUS arm=1 mode=BLOB color=red sram_free_kb=153 fps=12.6 usb_ok=1 max_usb_tick_us=88',
    'STOP_LAT_MS 22',
  ].join('\n');
  const failReconnect = evaluateSoakSamples(parseSoakLogText(armedOnReconnect).samples, {
    maxUsbHidDisconnects: 1,
    requireDisarmedOnUsbFault: true,
  });
  assert.equal(failReconnect.passed, false);
  assert.equal(failReconnect.gates.disarmedOnUsbFault.passed, false);
  assert.equal(failReconnect.metrics.unsafeUsbFaultArmedSamples, 1);
});
