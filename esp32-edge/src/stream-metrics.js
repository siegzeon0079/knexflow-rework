/**
 * K'NEX Flow — Rolling FPS, Throughput & P95 Frame-Jitter Telemetry Tracker
 * Tracks incoming MJPEG frame timestamps/byte sizes, dropped frames, and outgoing
 * WebSerial/WebSocket TX packet rates over a bounded rolling time window.
 */

export const DEFAULT_WINDOW_MS = 2000;
export const DEFAULT_MAX_SAMPLES = 240;

const MIN_WINDOW_MS = 100;
const MIN_MAX_SAMPLES = 8;

function round2(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function pruneSamples(samples, cutoffMs, maxSamples, getTimestamp) {
  let dropCount = 0;
  while (dropCount < samples.length && getTimestamp(samples[dropCount]) < cutoffMs) {
    dropCount += 1;
  }
  if (dropCount > 0) {
    samples.splice(0, dropCount);
  }
  if (samples.length > maxSamples) {
    samples.splice(0, samples.length - maxSamples);
  }
}

export class StreamMetricsTracker {
  /**
   * @param {object} [options]
   * @param {number} [options.windowMs=2000] Rolling window duration in ms (clamped >= 100).
   * @param {number} [options.maxSamples=240] Max retained samples per buffer (clamped >= 8).
   */
  constructor(options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    const rawWindowMs = Number(opts.windowMs);
    const rawMaxSamples = Number(opts.maxSamples);

    this.windowMs = Number.isFinite(rawWindowMs)
      ? Math.max(MIN_WINDOW_MS, rawWindowMs)
      : DEFAULT_WINDOW_MS;
    this.maxSamples = Number.isFinite(rawMaxSamples)
      ? Math.max(MIN_MAX_SAMPLES, Math.floor(rawMaxSamples))
      : DEFAULT_MAX_SAMPLES;

    this._frames = [];
    this._intervals = [];
    this._txTimestamps = [];
    this._prevFrameTimestampMs = null;

    this.totalFrames = 0;
    this.totalBytes = 0;
    this.droppedFrames = 0;
    this.totalTx = 0;
  }

  /**
   * Record a received frame's byte length and timestamp.
   * @param {number} [byteLength=0]
   * @param {number} [timestampMs=Date.now()]
   */
  recordFrame(byteLength = 0, timestampMs = Date.now()) {
    const parsedBytes = Number(byteLength);
    const bytes = Number.isFinite(parsedBytes) && parsedBytes >= 0 ? parsedBytes : 0;

    const parsedTs = Number(timestampMs);
    const ts = Number.isFinite(parsedTs) ? parsedTs : Date.now();

    if (this._prevFrameTimestampMs !== null) {
      const dt = ts - this._prevFrameTimestampMs;
      if (Number.isFinite(dt) && dt >= 0) {
        this._intervals.push({ timestampMs: ts, dt });
      }
    }
    this._prevFrameTimestampMs = ts;

    this._frames.push({ timestampMs: ts, byteLength: bytes });
    this.totalFrames += 1;
    this.totalBytes += bytes;

    this._pruneAll(ts);
  }

  /**
   * Record dropped/corrupted frames.
   * @param {number} [count=1]
   */
  recordDrop(count = 1) {
    const parsed = Number(count);
    if (Number.isFinite(parsed) && parsed > 0) {
      this.droppedFrames += parsed;
    }
  }

  /**
   * Record an outgoing TX packet timestamp.
   * @param {number} [timestampMs=Date.now()]
   */
  recordTx(timestampMs = Date.now()) {
    const parsedTs = Number(timestampMs);
    const ts = Number.isFinite(parsedTs) ? parsedTs : Date.now();

    this._txTimestamps.push(ts);
    this.totalTx += 1;

    const cutoffMs = ts - this.windowMs;
    pruneSamples(this._txTimestamps, cutoffMs, this.maxSamples, (t) => t);
  }

  /**
   * Compute rolling telemetry snapshot, optionally pruning stale samples against `nowMs`.
   * @param {number|null} [nowMs=null]
   */
  getSnapshot(nowMs = null) {
    if (typeof nowMs === 'number' && Number.isFinite(nowMs)) {
      this._pruneAll(nowMs);
    }

    const windowFrameCount = this._frames.length;
    let fps = 0;
    let kbps = 0;

    if (windowFrameCount >= 2) {
      const firstTs = this._frames[0].timestampMs;
      const lastTs = this._frames[windowFrameCount - 1].timestampMs;
      const spanSec = (lastTs - firstTs) / 1000;

      if (Number.isFinite(spanSec) && spanSec > 0) {
        fps = (windowFrameCount - 1) / spanSec;

        let spanBytes = 0;
        for (let i = 1; i < windowFrameCount; i += 1) {
          spanBytes += this._frames[i].byteLength;
        }
        kbps = spanBytes / 1024 / spanSec;
      }
    }

    let p95FrameIntervalMs = 0;
    if (this._intervals.length > 0) {
      const sorted = this._intervals.map((entry) => entry.dt).sort((a, b) => a - b);
      const rankIndex = Math.min(
        sorted.length - 1,
        Math.ceil(0.95 * sorted.length) - 1
      );
      p95FrameIntervalMs = sorted[rankIndex];
    }

    let txRateHz = 0;
    if (this._txTimestamps.length >= 2) {
      const firstTx = this._txTimestamps[0];
      const lastTx = this._txTimestamps[this._txTimestamps.length - 1];
      const txSpanSec = (lastTx - firstTx) / 1000;
      if (Number.isFinite(txSpanSec) && txSpanSec > 0) {
        txRateHz = (this._txTimestamps.length - 1) / txSpanSec;
      }
    }

    return {
      fps: round2(fps),
      kbps: round2(kbps),
      p95FrameIntervalMs: round2(p95FrameIntervalMs),
      droppedFrames: this.droppedFrames,
      txRateHz: round2(txRateHz),
      totalFrames: this.totalFrames,
      totalBytes: this.totalBytes,
      windowFrameCount,
    };
  }

  /**
   * Alias for `getSnapshot(nowMs)`.
   * @param {number|null} [nowMs=null]
   */
  getMetrics(nowMs = null) {
    return this.getSnapshot(nowMs);
  }

  /**
   * Clear all rolling buffers and reset cumulative counters.
   */
  reset() {
    this._frames = [];
    this._intervals = [];
    this._txTimestamps = [];
    this._prevFrameTimestampMs = null;

    this.totalFrames = 0;
    this.totalBytes = 0;
    this.droppedFrames = 0;
    this.totalTx = 0;
  }

  _pruneAll(referenceMs) {
    const cutoffMs = referenceMs - this.windowMs;
    pruneSamples(this._frames, cutoffMs, this.maxSamples, (f) => f.timestampMs);
    pruneSamples(this._intervals, cutoffMs, this.maxSamples, (i) => i.timestampMs);
    pruneSamples(this._txTimestamps, cutoffMs, this.maxSamples, (t) => t);
  }
}
