/**
 * K'NEX Flow — Stateful multipart/x-mixed-replace MJPEG Stream Parser
 *
 * Parses arbitrarily chunked byte streams (e.g. fetch() ReadableStream from
 * ESP32-S3 :82/stream) into discrete JPEG frames `{ jpegBytes, contentLength, timestampMs }`
 * with:
 *   - Split-boundary, split-header, and split-SOI/EOI framing safety
 *   - Bounded internal buffer with automatic resynchronization on corrupted packets
 *   - Latest-frame coalescing / drop backpressure when downstream vision is busy
 */

export const DEFAULT_BOUNDARY = 'knexframe';
export const DEFAULT_MAX_BUFFER_BYTES = 512 * 1024;
export const DEFAULT_MAX_FRAME_BYTES = 256 * 1024;
export const DEFAULT_MAX_HEADER_BYTES = 4096;

export const JPEG_SOI_0 = 0xFF;
export const JPEG_SOI_1 = 0xD8;
export const JPEG_EOI_0 = 0xFF;
export const JPEG_EOI_1 = 0xD9;

const SOI_BYTES = Uint8Array.of(JPEG_SOI_0, JPEG_SOI_1);
const EOI_BYTES = Uint8Array.of(JPEG_EOI_0, JPEG_EOI_1);

const PARSER_STATE = Object.freeze({
  SEEK_BOUNDARY: 'SEEK_BOUNDARY',
  READ_HEADERS: 'READ_HEADERS',
  READ_BODY_EXACT: 'READ_BODY_EXACT',
  READ_BODY_EOI: 'READ_BODY_EOI',
});

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('ascii');

/**
 * Normalize a multipart boundary token (strip surrounding quotes and leading `--`).
 * @param {string} boundary
 * @returns {string}
 */
export function normalizeBoundary(boundary = DEFAULT_BOUNDARY) {
  let clean = String(boundary ?? DEFAULT_BOUNDARY).trim();
  if (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }
  while (clean.startsWith('--')) {
    clean = clean.slice(2);
  }
  return clean || DEFAULT_BOUNDARY;
}

/**
 * Extract multipart boundary from an HTTP Content-Type header value.
 * e.g. `multipart/x-mixed-replace; boundary=knexframe` -> `knexframe`
 *
 * @param {string} contentTypeHeader
 * @returns {string | null}
 */
export function extractBoundaryFromContentType(contentTypeHeader) {
  const raw = String(contentTypeHeader ?? '');
  const match = raw.match(/boundary\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i);
  if (!match) return null;
  const token = match[1] ?? match[2] ?? match[3];
  return token ? normalizeBoundary(token) : null;
}

/**
 * Validate an MJPEG stream URL so only explicit http:// or https:// endpoints
 * are accepted before assigning to an <img> element src.
 * @param {string} rawUrl
 * @returns {string | null}
 */
export function sanitizeMjpegUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return null;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  return parsed.href;
}

function indexOfSequence(haystack, haystackStart, haystackEnd, needle) {
  const needleLen = needle.length;
  if (needleLen === 0) return haystackStart;
  const lastPossible = haystackEnd - needleLen;
  if (lastPossible < haystackStart) return -1;

  const first = needle[0];
  for (let i = haystackStart; i <= lastPossible; i++) {
    if (haystack[i] !== first) continue;
    let matched = true;
    for (let j = 1; j < needleLen; j++) {
      if (haystack[i + j] !== needle[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return i;
  }
  return -1;
}

function findHeaderTerminator(buf, start, end) {
  for (let i = start; i < end; i++) {
    // Prefer \r\n\r\n
    if (
      i + 3 < end &&
      buf[i] === 0x0D &&
      buf[i + 1] === 0x0A &&
      buf[i + 2] === 0x0D &&
      buf[i + 3] === 0x0A
    ) {
      return { index: i, length: 4 };
    }
    // Fallback \n\n
    if (i + 1 < end && buf[i] === 0x0A && buf[i + 1] === 0x0A) {
      return { index: i, length: 2 };
    }
  }
  return null;
}

function parsePartHeaders(headerText) {
  const headers = {};
  const lines = headerText.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const key = trimmed.slice(0, colon).trim().toLowerCase();
    const val = trimmed.slice(colon + 1).trim();
    headers[key] = val;
  }
  return headers;
}

function toUint8Array(chunk) {
  if (chunk instanceof Uint8Array) return chunk;
  if (chunk instanceof ArrayBuffer) return new Uint8Array(chunk);
  if (ArrayBuffer.isView(chunk)) {
    return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  if (Array.isArray(chunk)) return Uint8Array.from(chunk);
  throw new TypeError('Chunk must be a Uint8Array, ArrayBuffer, ArrayBufferView, or byte array.');
}

function hasValidJpegMarkers(bytes) {
  if (bytes.length < 4) return false;
  if (bytes[0] !== JPEG_SOI_0 || bytes[1] !== JPEG_SOI_1) return false;
  return bytes[bytes.length - 2] === JPEG_EOI_0 && bytes[bytes.length - 1] === JPEG_EOI_1;
}

/**
 * Stateful parser for `multipart/x-mixed-replace` MJPEG byte streams.
 */
export class MjpegStreamParser {
  /**
   * @param {object} [options]
   * @param {string} [options.boundary='knexframe']
   * @param {((frame: { jpegBytes: Uint8Array, contentLength: number, timestampMs: number, contentType?: string }) => void) | null} [options.onFrame=null]
   * @param {((info: { droppedFrame: object, reason: string, droppedFrames: number }) => void) | null} [options.onDrop=null]
   * @param {((info: { reason: string, corruptFrames: number }) => void) | null} [options.onError=null]
   * @param {(() => boolean) | null} [options.isBusy=null]
   * @param {number} [options.maxBufferBytes=524288]
   * @param {number} [options.maxFrameBytes=262144]
   * @param {number} [options.maxHeaderBytes=4096]
   * @param {boolean} [options.requireValidJpegMarkers=true]
   */
  constructor(options = {}) {
    this.boundary = normalizeBoundary(options.boundary ?? DEFAULT_BOUNDARY);
    this._boundaryBytes = textEncoder.encode(`--${this.boundary}`);
    this._onFrame = typeof options.onFrame === 'function' ? options.onFrame : null;
    this._onDrop = typeof options.onDrop === 'function' ? options.onDrop : null;
    this._onError = typeof options.onError === 'function' ? options.onError : null;
    this._isBusyFn = typeof options.isBusy === 'function' ? options.isBusy : null;

    this.maxBufferBytes = Math.max(4096, Number(options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES));
    this.maxFrameBytes = Math.max(1024, Number(options.maxFrameBytes ?? DEFAULT_MAX_FRAME_BYTES));
    this.maxHeaderBytes = Math.max(256, Number(options.maxHeaderBytes ?? DEFAULT_MAX_HEADER_BYTES));
    this.requireValidJpegMarkers = options.requireValidJpegMarkers !== false;

    this._buf = new Uint8Array(0);
    this._head = 0;
    this._tail = 0;

    this._state = PARSER_STATE.SEEK_BOUNDARY;
    this._expectedLength = null;
    this._currentContentType = 'image/jpeg';
    this._busy = false;
    this._latestPendingFrame = null;

    this.emittedFrames = 0;
    this.droppedFrames = 0;
    this.corruptFrames = 0;
  }

  get state() {
    return this._state;
  }

  get bufferedBytes() {
    return this._tail - this._head;
  }

  get hasPendingLatest() {
    return this._latestPendingFrame !== null;
  }

  isBusy() {
    return this._busy || (this._isBusyFn ? Boolean(this._isBusyFn()) : false);
  }

  /**
   * Mark downstream vision processing as busy or idle.
   * When transitioning from busy -> idle and `drain` is true, flushes any pending latest frame.
   *
   * @param {boolean} busy
   * @param {{ drain?: boolean }} [options]
   * @returns {object | null} Emitted pending frame if drained, else null.
   */
  setBusy(busy, options = {}) {
    this._busy = Boolean(busy);
    if (!this._busy && options.drain !== false) {
      return this.drainLatest();
    }
    return null;
  }

  /**
   * Pop and return the pending latest frame (if any) without triggering `onFrame`.
   * @returns {{ jpegBytes: Uint8Array, contentLength: number, timestampMs: number, contentType: string } | null}
   */
  takeLatestFrame() {
    const frame = this._latestPendingFrame;
    this._latestPendingFrame = null;
    return frame;
  }

  /**
   * If not busy and a latest frame is parked, emit it via `onFrame` and return it.
   * @returns {{ jpegBytes: Uint8Array, contentLength: number, timestampMs: number, contentType: string } | null}
   */
  drainLatest() {
    if (this.isBusy() || this._latestPendingFrame === null) {
      return null;
    }
    const frame = this._latestPendingFrame;
    this._latestPendingFrame = null;
    this.emittedFrames += 1;
    if (this._onFrame) {
      this._onFrame(frame);
    }
    return frame;
  }

  /**
   * Feed a raw byte chunk from a `ReadableStream` or socket into the parser.
   *
   * @param {Uint8Array | ArrayBuffer | ArrayBufferView | number[]} chunk
   * @param {number} [timestampMs=Date.now()]
   * @returns {Array<{ jpegBytes: Uint8Array, contentLength: number, timestampMs: number, contentType: string }>}
   */
  push(chunk, timestampMs = Date.now()) {
    const bytes = toUint8Array(chunk);
    const emitted = [];
    if (bytes.length === 0) {
      return emitted;
    }

    this._append(bytes);
    this._process(timestampMs, emitted);
    this._enforceBufferCap();
    return emitted;
  }

  /**
   * Consume a Web `ReadableStream<Uint8Array>` (e.g. `fetch(url).body`) with
   * automatic latest-frame drop backpressure while `onFrame` is running asynchronously.
   *
   * @param {ReadableStream<Uint8Array>} readableStream
   * @param {object} [options]
   * @param {(frame: { jpegBytes: Uint8Array, contentLength: number, timestampMs: number, contentType: string }) => void | Promise<void>} [options.onFrame]
   * @param {AbortSignal} [options.signal]
   * @param {() => number} [options.now]
   */
  async consumeReadableStream(readableStream, options = {}) {
    const handler = typeof options.onFrame === 'function' ? options.onFrame : this._onFrame;
    const signal = options.signal ?? null;
    const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
    const reader = readableStream.getReader();

    let activeProcess = null;

    const scheduleDrain = () => {
      if (activeProcess || !this._latestPendingFrame || (signal && signal.aborted)) {
        return;
      }
      const next = this.takeLatestFrame();
      if (!next) return;
      this.emittedFrames += 1;
      this._busy = true;

      activeProcess = Promise.resolve()
        .then(() => (handler ? handler(next) : undefined))
        .finally(() => {
          this._busy = false;
          activeProcess = null;
          scheduleDrain();
        });
    };

    try {
      while (true) {
        if (signal && signal.aborted) {
          await reader.cancel().catch(() => {});
          break;
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        // Always park decoded frames into latestPendingFrame while pumping so
        // async handler execution never blocks network reads and stale frames drop.
        const wasBusy = this._busy;
        this._busy = true;
        this.push(value, nowFn());
        this._busy = wasBusy || activeProcess !== null;
        scheduleDrain();
      }

      if (activeProcess) {
        await activeProcess;
      }
      if (this._latestPendingFrame && !(signal && signal.aborted)) {
        scheduleDrain();
        if (activeProcess) {
          await activeProcess;
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  getStats() {
    return {
      emittedFrames: this.emittedFrames,
      droppedFrames: this.droppedFrames,
      corruptFrames: this.corruptFrames,
      bufferedBytes: this.bufferedBytes,
      state: this._state,
      hasPendingLatest: this.hasPendingLatest,
    };
  }

  reset() {
    this._buf = new Uint8Array(0);
    this._head = 0;
    this._tail = 0;
    this._state = PARSER_STATE.SEEK_BOUNDARY;
    this._expectedLength = null;
    this._currentContentType = 'image/jpeg';
    this._busy = false;
    this._latestPendingFrame = null;
    this.emittedFrames = 0;
    this.droppedFrames = 0;
    this.corruptFrames = 0;
  }

  _append(bytes) {
    const incoming = bytes.length;
    const active = this._tail - this._head;

    if (active === 0) {
      this._head = 0;
      this._tail = 0;
    }

    // Compact in place if head drifted past half the backing store.
    if (this._head > 0 && this._tail + incoming > this._buf.length && active + incoming <= this._buf.length) {
      this._buf.copyWithin(0, this._head, this._tail);
      this._head = 0;
      this._tail = active;
    }

    if (this._tail + incoming > this._buf.length) {
      const needed = active + incoming;
      const nextCap = Math.max(needed, Math.min(this.maxBufferBytes, Math.max(4096, this._buf.length * 2)));
      const nextBuf = new Uint8Array(nextCap);
      if (active > 0) {
        nextBuf.set(this._buf.subarray(this._head, this._tail), 0);
      }
      this._buf = nextBuf;
      this._head = 0;
      this._tail = active;
    }

    this._buf.set(bytes, this._tail);
    this._tail += incoming;
  }

  _consume(count) {
    this._head += count;
    if (this._head >= this._tail) {
      this._head = 0;
      this._tail = 0;
    } else if (this._head >= 16384 && this._head >= (this._buf.length >> 1)) {
      const active = this._tail - this._head;
      this._buf.copyWithin(0, this._head, this._tail);
      this._head = 0;
      this._tail = active;
    }
  }

  _recordCorrupt(reason) {
    this.corruptFrames += 1;
    if (this._onError) {
      this._onError({ reason, corruptFrames: this.corruptFrames });
    }
  }

  _emitOrBufferFrame(jpegBytes, timestampMs, emittedOut) {
    const frame = {
      jpegBytes,
      contentLength: jpegBytes.length,
      timestampMs,
      contentType: this._currentContentType,
    };

    if (this.isBusy()) {
      if (this._latestPendingFrame !== null) {
        const droppedFrame = this._latestPendingFrame;
        this.droppedFrames += 1;
        if (this._onDrop) {
          this._onDrop({
            droppedFrame,
            reason: 'downstream_busy_replaced_by_newer',
            droppedFrames: this.droppedFrames,
          });
        }
      }
      this._latestPendingFrame = frame;
      return;
    }

    this.emittedFrames += 1;
    emittedOut.push(frame);
    if (this._onFrame) {
      this._onFrame(frame);
    }
  }

  _findEmbeddedBoundaryLine(start, end) {
    let searchFrom = start;
    const bLen = this._boundaryBytes.length;
    while (searchFrom < end) {
      const idx = indexOfSequence(this._buf, searchFrom, end, this._boundaryBytes);
      if (idx === -1) return -1;
      const after = idx + bLen;
      if (after < end) {
        if (
          this._buf[after] === 0x0A ||
          (after + 1 < end && this._buf[after] === 0x0D && this._buf[after + 1] === 0x0A) ||
          (after + 1 < end && this._buf[after] === 0x2D && this._buf[after + 1] === 0x2D)
        ) {
          return idx;
        }
      }
      searchFrom = idx + 1;
    }
    return -1;
  }

  _process(timestampMs, emittedOut) {
    const bLen = this._boundaryBytes.length;

    while (this._tail > this._head) {
      const avail = this._tail - this._head;

      if (this._state === PARSER_STATE.SEEK_BOUNDARY) {
        const idx = indexOfSequence(this._buf, this._head, this._tail, this._boundaryBytes);
        if (idx === -1) {
          // Keep at most (bLen - 1) trailing bytes so a split boundary can still match.
          if (avail > bLen - 1) {
            this._consume(avail - (bLen - 1));
          }
          return;
        }

        const afterBoundary = idx + bLen;
        const remainingAfter = this._tail - afterBoundary;

        // Wait for line terminator (\r\n or \n) or closing -- marker after boundary.
        if (remainingAfter === 0) {
          if (idx > this._head) this._consume(idx - this._head);
          return;
        }

        if (this._buf[afterBoundary] === 0x0D) {
          if (remainingAfter < 2) {
            if (idx > this._head) this._consume(idx - this._head);
            return;
          }
          if (this._buf[afterBoundary + 1] === 0x0A) {
            this._consume(afterBoundary + 2 - this._head);
            this._state = PARSER_STATE.READ_HEADERS;
            continue;
          }
          // Malformed CR without LF after boundary: skip past boundary token and resync.
          this._consume(afterBoundary - this._head);
          continue;
        }

        if (this._buf[afterBoundary] === 0x0A) {
          this._consume(afterBoundary + 1 - this._head);
          this._state = PARSER_STATE.READ_HEADERS;
          continue;
        }

        if (this._buf[afterBoundary] === 0x2D) {
          if (remainingAfter < 2) {
            if (idx > this._head) this._consume(idx - this._head);
            return;
          }
          if (this._buf[afterBoundary + 1] === 0x2D) {
            // Multipart stream end marker `--<boundary>--`: consume and stay in SEEK_BOUNDARY.
            this._consume(afterBoundary + 2 - this._head);
            continue;
          }
        }

        // False boundary prefix (e.g. `--knexframe2`): advance past `--` and continue searching.
        this._consume(idx + 2 - this._head);
        continue;
      }

      if (this._state === PARSER_STATE.READ_HEADERS) {
        const term = findHeaderTerminator(this._buf, this._head, this._tail);
        if (!term) {
          if (avail > this.maxHeaderBytes) {
            this._recordCorrupt('header_exceeded_max_bytes');
            this._state = PARSER_STATE.SEEK_BOUNDARY;
            continue;
          }
          return;
        }

        if (term.index - this._head > this.maxHeaderBytes) {
          this._recordCorrupt('header_exceeded_max_bytes');
          this._consume(term.index + term.length - this._head);
          this._state = PARSER_STATE.SEEK_BOUNDARY;
          continue;
        }

        const headerText = textDecoder.decode(this._buf.subarray(this._head, term.index));
        const headers = parsePartHeaders(headerText);
        this._consume(term.index + term.length - this._head);

        this._currentContentType = headers['content-type'] || 'image/jpeg';

        if (Object.prototype.hasOwnProperty.call(headers, 'content-length')) {
          const rawLen = headers['content-length'];
          if (!/^\d+$/.test(rawLen)) {
            this._recordCorrupt(`invalid_content_length:${rawLen}`);
            this._state = PARSER_STATE.SEEK_BOUNDARY;
            continue;
          }
          const parsedLen = Number.parseInt(rawLen, 10);
          if (!Number.isSafeInteger(parsedLen) || parsedLen <= 0 || parsedLen > this.maxFrameBytes) {
            this._recordCorrupt(`out_of_range_content_length:${rawLen}`);
            this._state = PARSER_STATE.SEEK_BOUNDARY;
            continue;
          }
          this._expectedLength = parsedLen;
          this._state = PARSER_STATE.READ_BODY_EXACT;
        } else {
          this._expectedLength = null;
          this._state = PARSER_STATE.READ_BODY_EOI;
        }
        continue;
      }

      if (this._state === PARSER_STATE.READ_BODY_EXACT) {
        const expected = this._expectedLength;

        // Early SOI validation once 2 payload bytes are available.
        if (this.requireValidJpegMarkers && avail >= 2) {
          if (this._buf[this._head] !== JPEG_SOI_0 || this._buf[this._head + 1] !== JPEG_SOI_1) {
            this._recordCorrupt('missing_jpeg_soi');
            this._expectedLength = null;
            this._state = PARSER_STATE.SEEK_BOUNDARY;
            continue;
          }
        }

        if (avail < expected) {
          // Detect truncated frame if the next multipart boundary already arrived inside the window.
          const embedded = this._findEmbeddedBoundaryLine(this._head + 2, this._tail);
          if (embedded !== -1) {
            this._recordCorrupt('truncated_frame_before_content_length');
            this._consume(embedded - this._head);
            this._expectedLength = null;
            this._state = PARSER_STATE.SEEK_BOUNDARY;
            continue;
          }
          return;
        }

        const candidateEnd = this._head + expected;
        const candidateView = this._buf.subarray(this._head, candidateEnd);

        if (this.requireValidJpegMarkers && !hasValidJpegMarkers(candidateView)) {
          // Likely truncated frame whose expectedLength ran into the next part.
          // Resync to the first embedded boundary without losing the next frame.
          this._recordCorrupt('invalid_jpeg_eoi_at_content_length');
          const embedded = this._findEmbeddedBoundaryLine(this._head + 2, this._tail);
          if (embedded !== -1) {
            this._consume(embedded - this._head);
          } else {
            this._consume(expected);
          }
          this._expectedLength = null;
          this._state = PARSER_STATE.SEEK_BOUNDARY;
          continue;
        }

        // Copy slice so emitted Uint8Array is detached from the mutable internal buffer.
        const jpegBytes = this._buf.slice(this._head, candidateEnd);
        this._consume(expected);
        this._expectedLength = null;
        this._state = PARSER_STATE.SEEK_BOUNDARY;
        this._emitOrBufferFrame(jpegBytes, timestampMs, emittedOut);
        continue;
      }

      if (this._state === PARSER_STATE.READ_BODY_EOI) {
        // Scan for SOI (FF D8) .. EOI (FF D9), guarding against embedded boundary on corruption.
        const embedded = this._findEmbeddedBoundaryLine(this._head, this._tail);
        const searchLimit = embedded !== -1 ? embedded : this._tail;

        const soiIdx = indexOfSequence(this._buf, this._head, searchLimit, SOI_BYTES);

        if (soiIdx === -1) {
          if (embedded !== -1) {
            this._recordCorrupt('missing_jpeg_soi_before_boundary');
            this._consume(embedded - this._head);
            this._state = PARSER_STATE.SEEK_BOUNDARY;
            continue;
          }
          if (avail > this.maxFrameBytes) {
            this._recordCorrupt('eoi_frame_exceeded_max_bytes');
            this._state = PARSER_STATE.SEEK_BOUNDARY;
            continue;
          }
          return;
        }

        const eoiIdx = indexOfSequence(this._buf, soiIdx + 2, searchLimit, EOI_BYTES);

        if (eoiIdx === -1) {
          if (embedded !== -1) {
            this._recordCorrupt('missing_jpeg_eoi_before_boundary');
            this._consume(embedded - this._head);
            this._state = PARSER_STATE.SEEK_BOUNDARY;
            continue;
          }
          if (this._tail - soiIdx > this.maxFrameBytes) {
            this._recordCorrupt('eoi_frame_exceeded_max_bytes');
            this._consume(this._tail - this._head - (bLen - 1 > 0 ? Math.min(avail, bLen - 1) : 0));
            this._state = PARSER_STATE.SEEK_BOUNDARY;
            continue;
          }
          return;
        }

        const frameEnd = eoiIdx + 2;
        const jpegBytes = this._buf.slice(soiIdx, frameEnd);
        this._consume(frameEnd - this._head);
        this._state = PARSER_STATE.SEEK_BOUNDARY;
        this._emitOrBufferFrame(jpegBytes, timestampMs, emittedOut);
      }
    }
  }

  _enforceBufferCap() {
    if (this.bufferedBytes <= this.maxBufferBytes) return;
    this._recordCorrupt('buffer_overflow_resync');
    const keepTail = Math.min(this.bufferedBytes, this._boundaryBytes.length + 4);
    this._consume(this.bufferedBytes - keepTail);
    this._expectedLength = null;
    this._state = PARSER_STATE.SEEK_BOUNDARY;
  }
}
