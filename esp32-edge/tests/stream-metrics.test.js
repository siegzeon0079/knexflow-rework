import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_WINDOW_MS,
  StreamMetricsTracker,
} from '../src/stream-metrics.js';

test('empty/initial snapshot returns all finite zeros', () => {
  const tracker = new StreamMetricsTracker();
  assert.equal(tracker.windowMs, DEFAULT_WINDOW_MS);

  const snap = tracker.getSnapshot();
  assert.deepEqual(snap, {
    fps: 0,
    kbps: 0,
    p95FrameIntervalMs: 0,
    droppedFrames: 0,
    txRateHz: 0,
    totalFrames: 0,
    totalBytes: 0,
    windowFrameCount: 0,
  });
  assert.deepEqual(tracker.getMetrics(), snap);

  for (const value of Object.values(snap)) {
    assert.equal(Number.isFinite(value), true);
  }
});

test('steady synthetic 10 FPS stream produces exact fps, kbps, and p95FrameIntervalMs', () => {
  const tracker = new StreamMetricsTracker({ windowMs: 2000 });
  const frameBytes = 10240; // 10 KB

  for (let i = 0; i < 11; i += 1) {
    tracker.recordFrame(frameBytes, i * 100);
  }

  const snap = tracker.getSnapshot(1000);
  assert.equal(snap.fps, 10);
  assert.equal(snap.kbps, 100);
  assert.equal(snap.p95FrameIntervalMs, 100);
  assert.equal(snap.totalFrames, 11);
  assert.equal(snap.totalBytes, 11 * frameBytes);
  assert.equal(snap.windowFrameCount, 11);
});

test('jittery stream verifies nearest-rank P95 frame interval behavior', () => {
  const tracker = new StreamMetricsTracker({ windowMs: 5000 });
  let ts = 1000;
  tracker.recordFrame(4096, ts);

  // 19 intervals of 33 ms + 1 spike of 180 ms => 20 intervals total.
  // Nearest-rank for N=20: ceil(0.95 * 20) - 1 = 18 => 33 ms (19th sorted element).
  for (let i = 0; i < 19; i += 1) {
    ts += 33;
    tracker.recordFrame(4096, ts);
  }
  ts += 180;
  tracker.recordFrame(4096, ts);

  const snap20 = tracker.getSnapshot(ts);
  assert.equal(snap20.p95FrameIntervalMs, 33);

  // Adding one more 180 ms spike (21 intervals: 19x 33 ms, 2x 180 ms):
  // Nearest-rank for N=21: ceil(0.95 * 21) - 1 = 19 => 180 ms.
  ts += 180;
  tracker.recordFrame(4096, ts);

  const snap21 = tracker.getSnapshot(ts);
  assert.equal(snap21.p95FrameIntervalMs, 180);
});

test('rolling window expiration decays rates to zero while retaining cumulative drops', () => {
  const tracker = new StreamMetricsTracker({ windowMs: 1000 });

  for (let i = 0; i < 6; i += 1) {
    tracker.recordFrame(5120, 1000 + i * 100);
    tracker.recordTx(1000 + i * 100);
  }
  tracker.recordDrop(3);

  const active = tracker.getSnapshot(1500);
  assert.equal(active.fps, 10);
  assert.equal(active.txRateHz, 10);
  assert.equal(active.droppedFrames, 3);
  assert.equal(active.windowFrameCount, 6);

  // Advance nowMs beyond last sample + windowMs (1500 + 1000 = 2500)
  const expired = tracker.getSnapshot(2600);
  assert.equal(expired.fps, 0);
  assert.equal(expired.kbps, 0);
  assert.equal(expired.p95FrameIntervalMs, 0);
  assert.equal(expired.txRateHz, 0);
  assert.equal(expired.windowFrameCount, 0);
  assert.equal(expired.droppedFrames, 3);
  assert.equal(expired.totalFrames, 6);
  assert.equal(expired.totalBytes, 6 * 5120);
});

test('TX packet rate, drop accumulation, maxSamples bounding, and reset', () => {
  const tracker = new StreamMetricsTracker({ windowMs: 2000, maxSamples: 10 });

  // 50 Hz TX (20 ms spacing); maxSamples=10 retains last 10 samples (9 intervals = 180 ms)
  for (let i = 0; i < 25; i += 1) {
    tracker.recordTx(i * 20);
    tracker.recordFrame(2048, i * 20);
  }

  tracker.recordDrop();
  tracker.recordDrop(4);
  tracker.recordDrop(-2);
  tracker.recordDrop(NaN);

  const snap = tracker.getSnapshot(480);
  assert.equal(snap.txRateHz, 50);
  assert.equal(snap.fps, 50);
  assert.equal(snap.windowFrameCount, 10);
  assert.equal(snap.totalFrames, 25);
  assert.equal(snap.droppedFrames, 5);

  tracker.reset();
  const afterReset = tracker.getSnapshot();
  assert.deepEqual(afterReset, {
    fps: 0,
    kbps: 0,
    p95FrameIntervalMs: 0,
    droppedFrames: 0,
    txRateHz: 0,
    totalFrames: 0,
    totalBytes: 0,
    windowFrameCount: 0,
  });
});

test('constructor clamps windowMs and maxSamples minimums and sanitizes invalid frame inputs', () => {
  const tracker = new StreamMetricsTracker({ windowMs: 10, maxSamples: 2 });
  assert.equal(tracker.windowMs, 100);
  assert.equal(tracker.maxSamples, 8);

  tracker.recordFrame(-500, 100);
  tracker.recordFrame(NaN, 200);
  const snap = tracker.getSnapshot(200);
  assert.equal(snap.totalFrames, 2);
  assert.equal(snap.totalBytes, 0);
  assert.equal(snap.kbps, 0);
  assert.equal(snap.fps, 10);
});
