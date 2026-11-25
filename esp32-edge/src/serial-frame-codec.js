/**
 * K'NEX Flow — USB Serial Binary Frame Codec & Line/Frame Demuxer
 * Byte-stuffed framing for multiplexing JPEG + detection boxes over UART0:
 *   0x02 [4B header_len LE] [JSON {"boxes":[...]}] [4B img_len LE] [JPEG] 0x03
 *   Byte stuffing: 0x02 / 0x03 / 0x10 -> 0x10 (byte ^ 0x20)
 */

export const FRAME_START_BYTE = 0x02;
export const FRAME_END_BYTE = 0x03;
export const ESCAPE_BYTE = 0x10;
export const ESCAPE_XOR = 0x20;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function pushEscapedByte(out, byte) {
  if (byte === FRAME_START_BYTE || byte === FRAME_END_BYTE || byte === ESCAPE_BYTE) {
    out.push(ESCAPE_BYTE, byte ^ ESCAPE_XOR);
  } else {
    out.push(byte);
  }
}

function writeUint32LE(value) {
  return [
    value & 0xFF,
    (value >>> 8) & 0xFF,
    (value >>> 16) & 0xFF,
    (value >>> 24) & 0xFF,
  ];
}

function readUint32LE(bytes, offset) {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0;
}

/**
 * Encode detection boxes + JPEG bytes into an escaped [0x02 ... 0x03] frame.
 */
export function encodeVisionSerialFrame(boxes = [], jpegBytes = new Uint8Array(0)) {
  const payloadJpeg = jpegBytes instanceof Uint8Array ? jpegBytes : new Uint8Array(jpegBytes);
  const jsonBytes = textEncoder.encode(JSON.stringify({ boxes }));
  const out = [FRAME_START_BYTE];

  for (const b of writeUint32LE(jsonBytes.length)) {
    pushEscapedByte(out, b);
  }
  for (let i = 0; i < jsonBytes.length; i++) {
    pushEscapedByte(out, jsonBytes[i]);
  }
  for (const b of writeUint32LE(payloadJpeg.length)) {
    pushEscapedByte(out, b);
  }
  for (let i = 0; i < payloadJpeg.length; i++) {
    pushEscapedByte(out, payloadJpeg[i]);
  }

  out.push(FRAME_END_BYTE);
  return new Uint8Array(out);
}

/**
 * Decode a complete [0x02 ... 0x03] frame (with or without outer delimiters) into { header, boxes, jpegBytes }.
 */
export function decodeVisionSerialFrame(framedBytes) {
  const bytes = framedBytes instanceof Uint8Array ? framedBytes : new Uint8Array(framedBytes);
  if (bytes.length < 2) {
    throw new Error('Frame too short.');
  }
  let start = 0;
  let end = bytes.length;
  if (bytes[0] === FRAME_START_BYTE) {
    start = 1;
    if (bytes[bytes.length - 1] !== FRAME_END_BYTE) {
      throw new Error('Framed vision packet missing trailing FRAME_END_BYTE (0x03).');
    }
    end = bytes.length - 1;
  }

  const raw = [];
  for (let i = start; i < end; i++) {
    const b = bytes[i];
    if (b === ESCAPE_BYTE) {
      i++;
      if (i >= end) {
        throw new Error('Truncated escape sequence in vision frame.');
      }
      raw.push(bytes[i] ^ ESCAPE_XOR);
    } else {
      raw.push(b);
    }
  }

  const unescaped = new Uint8Array(raw);
  if (unescaped.length < 8) {
    throw new Error('Unescaped vision frame payload shorter than 8-byte header+length minimum.');
  }

  const headerLen = readUint32LE(unescaped, 0);
  if (4 + headerLen + 4 > unescaped.length) {
    throw new Error(`Invalid header_len (${headerLen}) exceeds frame payload (${unescaped.length}).`);
  }

  const headerJson = textDecoder.decode(unescaped.subarray(4, 4 + headerLen));
  const header = JSON.parse(headerJson);
  const imgLenOffset = 4 + headerLen;
  const imgLen = readUint32LE(unescaped, imgLenOffset);
  const imgStart = imgLenOffset + 4;
  if (imgStart + imgLen !== unescaped.length) {
    throw new Error(`Invalid img_len (${imgLen}) vs remaining payload (${unescaped.length - imgStart}).`);
  }

  return {
    header,
    boxes: Array.isArray(header.boxes) ? header.boxes : [],
    jpegBytes: unescaped.slice(imgStart, imgStart + imgLen),
  };
}

/**
 * Stateful incremental byte-chunk demuxer separating binary 0x02..0x03 vision frames
 * from newline-delimited ASCII K'NEX bridge lines ('PONG', 'STATUS', 'RX ...', 'OK').
 */
export class SerialStreamDemuxer {
  constructor({ onVisionFrame, onAsciiLine, onFrameError } = {}) {
    this.onVisionFrame = onVisionFrame || (() => {});
    this.onAsciiLine = onAsciiLine || (() => {});
    this.onFrameError = onFrameError || (() => {});
    this._inFrame = false;
    this._frameBytes = [];
    this._asciiBytes = [];
    this._asciiDirty = false;
  }

  reset() {
    this._inFrame = false;
    this._frameBytes = [];
    this._asciiBytes = [];
    this._asciiDirty = false;
  }

  push(chunk) {
    const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (this._inFrame) {
        if (b === FRAME_END_BYTE) {
          this._frameBytes.push(FRAME_END_BYTE);
          const packet = new Uint8Array(this._frameBytes);
          this._frameBytes = [];
          this._inFrame = false;
          try {
            this.onVisionFrame(decodeVisionSerialFrame(packet));
          } catch (err) {
            this.onFrameError(err);
          }
        } else if (b === FRAME_START_BYTE) {
          // Resynchronize on unexpected start byte
          this._frameBytes = [FRAME_START_BYTE];
        } else {
          this._frameBytes.push(b);
        }
        continue;
      }

      if (b === FRAME_START_BYTE) {
        this._inFrame = true;
        this._frameBytes = [FRAME_START_BYTE];
        if (this._asciiDirty) {
          this._asciiBytes = [];
          this._asciiDirty = false;
        }
      } else if (b === FRAME_END_BYTE) {
        // Stray end delimiter outside a frame (e.g., mid-stream serial attach): flush binary tail
        this._asciiBytes = [];
        this._asciiDirty = false;
      } else if (b === 0x0A) { // '\n'
        if (this._asciiDirty) {
          this._asciiBytes = [];
          this._asciiDirty = false;
        } else {
          const line = textDecoder.decode(new Uint8Array(this._asciiBytes)).replace(/\r$/, '');
          this._asciiBytes = [];
          if (line.length > 0) {
            this.onAsciiLine(line);
          }
        }
      } else if (b !== 0x0D) {
        if ((b < 0x20 && b !== 0x09) || b >= 0x7F) {
          this._asciiDirty = true;
          this._asciiBytes = [];
        } else if (!this._asciiDirty) {
          this._asciiBytes.push(b);
        }
      }
    }
  }
}
