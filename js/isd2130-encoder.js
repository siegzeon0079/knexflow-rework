/**
 * Pure-JavaScript implementation of the Nuvoton ISD2130 ADPCM codec.
 *
 * Reverse-engineered from Nuvoton ISD.dll (v1.0.0.1) as bundled with the
 * 2012 K'NEX Control Box software (K'Nex Robotics.exe).
 *
 * The ISD2130 / ISD2100 ChipCorder series utilizes a 2nd-order enhanced adaptive
 * differential pulse-code modulation (E2ADPCM) compression scheme featuring:
 * - 1-byte Global Header with 3-bit sample rate code and 5-bit compression type.
 * - Up to 128 audio samples per block, packaged in up to 66 bytes (2-byte header + 64 payload bytes).
 * - 2nd-order lattice predictor with hardware shift-and-add coefficient lookup tables.
 * - 64-entry procedurally generated step size table for 16-bit linear PCM input.
 * - Adaptive step size index with block-specific upper bound (UB) and 4 adaptation tables.
 * - Standard-library-only implementation with zero external npm dependencies.
 *
 * See docs/isd2130_codec_specification.md for the complete reverse-engineered specification.
 */

(function (root) {
  'use strict';

  // Sample rate lookup tables (Section 1.1)
  const SAMPLE_RATES = {
    4000: 0,
    5333: 1,
    6400: 2,
    8000: 3,
    12800: 4,
    16000: 5,
    32000: 6,
  };

  const SR_CODES_TO_RATE = {};
  for (const [rate, code] of Object.entries(SAMPLE_RATES)) {
    SR_CODES_TO_RATE[code] = Number(rate);
  }

  // Default compression mode: 4-bit enhanced ADPCM (CompType = 12 / 0x0C)
  const COMP_TYPE_4BIT_ADPCM = 12;

  // Predictor coefficient lookup tables (Section 3.1)
  const TABLE1 = [8, 10, 12, 14, 16, 18, 20, 22, 128, 130, 132, 134, 0, 2, 4, 6];
  const TABLE2 = [128, 130, 132, 134, 0, 2, 4, 6];

  // Step size index adjustment tables (Section 4.4)
  const INDEX_TABLES = [
    [-1, -1, -1, -1, 2, 4, 6, 8],    // Table 0: Conservative
    [-2, -2, -2, -2, 5, 7, 9, 11],   // Table 1: Fast attack
    [-1, -1, -1, -1, 4, 6, 8, 10],   // Table 2: Moderate
    [-2, -2, -2, -2, 2, 4, 8, 10],   // Table 3: Low decay
  ];

  /**
   * Procedurally generate the 64 step sizes for 16-bit linear PCM input.
   *
   * Reversed from ISD.dll at FileOff 0x1f427 / 0x1f98f and 0x1f3c0.
   * For 16-bit linear PCM input (bit depth 16), shift = 16 - 12 = 4.
   *
   * @param {number} [size=64]
   * @param {number} [shift=4]
   * @returns {number[]}
   */
  function generateStepTable(size = 64, shift = 4) {
    const table = [];
    let i = 0;
    while (table.length < size) {
      const oct = Math.floor(i / 8);
      const t1 = 1 << (oct + 4);
      const t2 = (i % 8) * (1 << (oct + 1));
      const val = ((t1 + t2) >> 1) << shift;
      if (table.length === 0 || val !== table[table.length - 1]) {
        table.push(val);
      }
      i++;
    }
    return table;
  }

  const STEP_TABLE = generateStepTable(64, 4);

  /**
   * Compute reconstructed difference delta from 4-bit code and step size.
   *
   * @param {number} code
   * @param {number} step
   * @returns {number}
   */
  function _rawDequantize(code, step) {
    let delta = step >> 3;
    if (code & 4) delta += step;
    if (code & 2) delta += (step >> 1);
    if (code & 1) delta += (step >> 2);
    if (code & 8) delta = -delta;
    return delta;
  }

  // Precomputed 2D dequantizer table [step_index 0..63][code 0..15] -> delta
  const DELTA_TABLE = [];
  for (let idx = 0; idx < 64; idx++) {
    const row = [];
    const step = STEP_TABLE[idx];
    for (let c = 0; c < 16; c++) {
      row.push(_rawDequantize(c, step));
    }
    DELTA_TABLE.push(row);
  }

  /**
   * Precompute fast shift-and-add predictor terms for Table 1.
   */
  function _makePred1Funcs() {
    return TABLE1.map(c1 => {
      const has10 = (c1 & 0x10) !== 0;
      const has8 = (c1 & 8) !== 0;
      const has4 = (c1 & 4) !== 0;
      const has2 = (c1 & 2) !== 0;
      return function (y) {
        let p = has10 ? y : 0;
        if (has8) p += (y >> 1);
        if (has4) p += (y >> 2);
        if (has2) p += (y >> 3);
        return p;
      };
    });
  }

  /**
   * Precompute fast shift-and-add predictor terms for Table 2.
   */
  function _makePred2Funcs() {
    return TABLE2.map(c2 => {
      const has80 = (c2 & 0x80) !== 0;
      const has8 = (c2 & 8) !== 0;
      const has4 = (c2 & 4) !== 0;
      const has2 = (c2 & 2) !== 0;
      return function (y) {
        let p = has80 ? -(y >> 1) : 0;
        if (has8) p += (y >> 1);
        if (has4) p += (y >> 2);
        if (has2) p += (y >> 3);
        return p;
      };
    });
  }

  const _PRED1_FUNCS = _makePred1Funcs();
  const _PRED2_FUNCS = _makePred2Funcs();

  /**
   * Compute 2nd-order lattice predictor output using ISD2130 shift-and-add logic.
   *
   * @param {number} y1
   * @param {number} y2
   * @param {number} k1
   * @param {number} k2
   * @returns {number}
   */
  function predict(y1, y2, k1, k2) {
    return _PRED1_FUNCS[k1](y1) + _PRED2_FUNCS[k2](y2);
  }

  /**
   * Quantize prediction error difference into a 4-bit unsigned code (0..15).
   *
   * @param {number} diff
   * @param {number} step
   * @returns {number}
   */
  function quantizeSample(diff, step) {
    let code = 0;
    if (diff < 0) {
      code = 8;
      diff = -diff;
    }
    if (diff >= step) {
      code |= 4;
      diff -= step;
    }
    const s2 = step >> 1;
    if (diff >= s2) {
      code |= 2;
      diff -= s2;
    }
    const s4 = step >> 2;
    if (diff >= s4) {
      code |= 1;
    }
    return code;
  }

  /**
   * Dequantize 4-bit code using current step table index.
   *
   * @param {number} code
   * @param {number} index
   * @returns {number}
   */
  function dequantizeSample(code, index) {
    return DELTA_TABLE[index][code];
  }

  /**
   * Clamp integer sample to standard 16-bit signed PCM range [-32768, 32767].
   *
   * @param {number} val
   * @returns {number}
   */
  function clamp16Bit(val) {
    if (val > 32767) return 32767;
    if (val < -32768) return -32768;
    return val;
  }

  /**
   * Calculate the block Upper Bound (UB) index clamp (0..63).
   * Reversed from ISD.dll at FileOff 0x20300.
   *
   * @param {ArrayLike<number>} block
   * @param {number} [y1Prev=0]
   * @returns {number}
   */
  function computeUpperBound(block, y1Prev = 0) {
    if (!block || block.length === 0) return 1;
    let maxDiff = Math.abs(block[0] - y1Prev);
    for (let i = 0; i < block.length - 1; i++) {
      const d = Math.abs(block[i + 1] - block[i]);
      if (d > maxDiff) maxDiff = d;
    }
    let ub = 1;
    for (let e0 = 61; e0 >= 0; e0--) {
      if (maxDiff > STEP_TABLE[e0] * 2) {
        ub = Math.min(63, e0 + 2);
        break;
      }
    }
    return ub;
  }

  /**
   * Compress 16-bit linear PCM audio samples into ISD2130 ADPCM voice bitstream.
   *
   * @param {ArrayLike<number>|Uint8Array} samples - Sequence of signed 16-bit PCM integers.
   * @param {number} [sampleRate=8000] - Sample rate in Hz.
   * @param {'high'|'fast'} [quality='high'] - Optimization level.
   * @returns {Uint8Array} Compressed voice bitstream.
   */
  function isd2130Encode(samples, sampleRate = 8000, quality = 'high') {
    if (!(sampleRate in SAMPLE_RATES)) {
      throw new Error(
        `Unsupported sample rate ${sampleRate} Hz. Supported rates: ${Object.keys(SAMPLE_RATES).sort((a, b) => a - b).join(', ')}`
      );
    }

    // Normalize input to array of numbers / Int16Array
    let pcmSamples;
    if (samples instanceof Int16Array || Array.isArray(samples)) {
      pcmSamples = samples;
    } else if (samples instanceof Uint8Array || (typeof Buffer !== 'undefined' && Buffer.isBuffer(samples))) {
      const len = Math.floor(samples.byteLength / 2);
      const view = new DataView(samples.buffer, samples.byteOffset, samples.byteLength);
      pcmSamples = new Int16Array(len);
      for (let i = 0; i < len; i++) {
        pcmSamples[i] = view.getInt16(i * 2, true);
      }
    } else if (samples && typeof samples.length === 'number') {
      pcmSamples = samples;
    } else {
      pcmSamples = [];
    }

    const srCode = SAMPLE_RATES[sampleRate];
    const globalHeader = (srCode << 5) | (COMP_TYPE_4BIT_ADPCM & 0x1F);
    const out = [globalHeader];

    const totalSamples = pcmSamples.length;
    if (totalSamples === 0) {
      return new Uint8Array(out);
    }

    let y1 = 0, y2 = 0, idx = 0;

    // Candidate grids for predictor optimization
    let k1Candidates, k2Candidates, tableCandidates;
    if (quality === 'fast') {
      k1Candidates = [0, 1, 4, 5, 6, 7, 13, 14];
      k2Candidates = [0, 1, 2, 4];
      tableCandidates = [0, 1, 2, 3];
    } else {
      k1Candidates = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
      k2Candidates = [0, 1, 2, 3, 4, 5, 6, 7];
      tableCandidates = [0, 1, 2, 3];
    }

    for (let bStart = 0; bStart < totalSamples; bStart += 128) {
      const bEnd = Math.min(bStart + 128, totalSamples);
      const blkLen = bEnd - bStart;
      const block = pcmSamples.slice ? pcmSamples.slice(bStart, bEnd) : Array.prototype.slice.call(pcmSamples, bStart, bEnd);

      // Optimization: Digital silence blocks
      let allZero = true;
      for (let i = 0; i < blkLen; i++) {
        if (block[i] !== 0) {
          allZero = false;
          break;
        }
      }

      if (allZero) {
        const ub = 1, t = 0, k1 = 4, k2 = 0;
        const b0 = (ub << 2) | (t & 3);
        const b1 = (k2 << 4) | (k1 & 0x0F);
        out.push(b0, b1);
        for (let i = 0; i < blkLen; i += 2) {
          const c1 = (i % 2 === 0) ? 0 : 8;
          const c2 = (i + 1 < blkLen) ? ((i + 1) % 2 === 0 ? 0 : 8) : 0;
          out.push((c1 << 4) | (c2 & 0x0F));
        }
        y1 = 0;
        y2 = 0;
        idx = 0;
        continue;
      }

      const ub = computeUpperBound(block, y1);
      let bestErr = Infinity;
      let bestCfg = [ub, 0, 0, 0];
      let bestCodes = [];
      let bestY1 = y1, bestY2 = y2, bestIdx = idx;

      for (let ki = 0; ki < k1Candidates.length; ki++) {
        const k1 = k1Candidates[ki];
        const f1 = _PRED1_FUNCS[k1];
        for (let kj = 0; kj < k2Candidates.length; kj++) {
          const k2 = k2Candidates[kj];
          const f2 = _PRED2_FUNCS[k2];
          for (let ti = 0; ti < tableCandidates.length; ti++) {
            const t = tableCandidates[ti];
            const idxTbl = INDEX_TABLES[t];
            let cy1 = y1, cy2 = y2;
            let cidx = Math.max(0, Math.min(ub, idx));
            let err = 0;
            const codes = [];

            for (let si = 0; si < blkLen; si++) {
              const s = block[si];
              const p = f1(cy1) + f2(cy2);
              const diff = s - p;
              const step = STEP_TABLE[cidx];
              const c = quantizeSample(diff, step);
              let recon = p + DELTA_TABLE[cidx][c];
              if (recon > 32767) recon = 32767;
              else if (recon < -32768) recon = -32768;
              const diffRecon = s - recon;
              err += diffRecon * diffRecon;
              if (err >= bestErr) break;
              cidx += idxTbl[c & 7];
              if (cidx < 0) cidx = 0;
              else if (cidx > ub) cidx = ub;
              cy2 = cy1;
              cy1 = recon;
              codes.push(c);
            }

            if (err < bestErr) {
              bestErr = err;
              bestCfg = [ub, t, k1, k2];
              bestCodes = codes;
              bestY1 = cy1;
              bestY2 = cy2;
              bestIdx = cidx;
            }
          }
        }
      }

      y1 = bestY1;
      y2 = bestY2;
      idx = bestIdx;
      const b0 = (bestCfg[0] << 2) | (bestCfg[1] & 3);
      const b1 = (bestCfg[3] << 4) | (bestCfg[2] & 0x0F);
      out.push(b0, b1);
      for (let i = 0; i < blkLen; i += 2) {
        const c1 = bestCodes[i];
        const c2 = (i + 1 < blkLen) ? bestCodes[i + 1] : 0;
        out.push((c1 << 4) | (c2 & 0x0F));
      }
    }

    return new Uint8Array(out);
  }

  /**
   * Decompress ISD2130 ADPCM voice bitstream into signed 16-bit PCM samples.
   *
   * @param {Uint8Array|number[]} data - Compressed ISD2130 payload bytes.
   * @returns {Int16Array} Array of signed 16-bit linear PCM samples.
   */
  function isd2130Decode(data) {
    if (!data || data.length < 1) {
      return new Int16Array(0);
    }

    const globalHeader = data[0];
    const compType = globalHeader & 0x1F;
    if (compType !== COMP_TYPE_4BIT_ADPCM) {
      throw new Error(
        `Unsupported ISD2130 compression type ${compType} (expected ${COMP_TYPE_4BIT_ADPCM})`
      );
    }

    const out = [];
    let y1 = 0, y2 = 0, idx = 0;
    let off = 1;
    const totalLen = data.length;

    while (off < totalLen) {
      if (off + 2 > totalLen) break;
      const b0 = data[off];
      const b1 = data[off + 1];
      const ub = b0 >> 2;
      const tableIdx = b0 & 3;
      const k2 = b1 >> 4;
      const k1 = b1 & 0x0F;

      const rem = totalLen - off;
      const bsize = Math.min(66, rem);
      const payload = data.subarray ? data.subarray(off + 2, off + bsize) : data.slice(off + 2, off + bsize);
      off += bsize;

      const f1 = _PRED1_FUNCS[k1];
      const f2 = _PRED2_FUNCS[k2];
      const idxTbl = INDEX_TABLES[tableIdx];

      for (let bi = 0; bi < payload.length; bi++) {
        const byte = payload[bi];
        const codes = [byte >> 4, byte & 0x0F];
        for (let ci = 0; ci < 2; ci++) {
          const code = codes[ci];
          const p = f1(y1) + f2(y2);
          let recon = p + DELTA_TABLE[idx][code];
          if (recon > 32767) recon = 32767;
          else if (recon < -32768) recon = -32768;
          out.push(recon);
          idx += idxTbl[code & 7];
          if (idx < 0) idx = 0;
          else if (idx > ub) idx = ub;
          y2 = y1;
          y1 = recon;
        }
      }
    }

    return new Int16Array(out);
  }

  /**
   * Parse a mono 16-bit linear PCM WAV and encode it into ISD2130 bitstream.
   *
   * @param {Uint8Array|ArrayBuffer} wavBytes - Raw RIFF/WAVE file bytes.
   * @param {'high'|'fast'} [quality='high'] - Optimization level.
   * @returns {Uint8Array} Encoded ISD2130 bitstream.
   */
  function encodeWavToIsd2130(wavBytes, quality = 'high') {
    const uint8 = wavBytes instanceof Uint8Array
      ? wavBytes
      : new Uint8Array(wavBytes);
    if (uint8.byteLength < 44) {
      throw new Error('Invalid WAV audio data: buffer too small (less than 44 bytes)');
    }

    const view = new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);
    const riff = String.fromCharCode(uint8[0], uint8[1], uint8[2], uint8[3]);
    const wave = String.fromCharCode(uint8[8], uint8[9], uint8[10], uint8[11]);
    if (riff !== 'RIFF' || wave !== 'WAVE') {
      throw new Error('Invalid WAV audio data: missing RIFF/WAVE header');
    }

    let offset = 12;
    let format = 1;
    let channels = 1;
    let sampleRate = 8000;
    let bitsPerSample = 16;
    let pcmSubarray = null;

    while (offset + 8 <= uint8.byteLength) {
      const chunkId = String.fromCharCode(
        uint8[offset], uint8[offset + 1], uint8[offset + 2], uint8[offset + 3]
      );
      const chunkSize = view.getUint32(offset + 4, true);
      if (chunkId === 'fmt ') {
        format = view.getUint16(offset + 8, true);
        channels = view.getUint16(offset + 10, true);
        sampleRate = view.getUint32(offset + 12, true);
        bitsPerSample = view.getUint16(offset + 22, true);
      } else if (chunkId === 'data') {
        pcmSubarray = uint8.subarray(offset + 8, offset + 8 + chunkSize);
      }
      offset += 8 + ((chunkSize + 1) & ~1);
    }

    if (!pcmSubarray) {
      throw new Error('Invalid WAV audio data: missing data chunk');
    }
    if (format !== 1) {
      throw new Error(`ISD2130 requires uncompressed PCM audio (got format tag ${format})`);
    }
    if (channels !== 1) {
      throw new Error(`ISD2130 requires monophonic audio (got ${channels} channels)`);
    }
    if (bitsPerSample !== 16) {
      throw new Error(`ISD2130 requires 16-bit signed PCM (got sample width ${bitsPerSample / 8})`);
    }
    if (!(sampleRate in SAMPLE_RATES)) {
      throw new Error(
        `Unsupported sample rate ${sampleRate} Hz. Supported rates: ${Object.keys(SAMPLE_RATES).sort((a, b) => a - b).join(', ')}`
      );
    }

    const numSamples = Math.floor(pcmSubarray.byteLength / 2);
    const pcmView = new DataView(pcmSubarray.buffer, pcmSubarray.byteOffset, pcmSubarray.byteLength);
    const samples = new Int16Array(numSamples);
    for (let i = 0; i < numSamples; i++) {
      samples[i] = pcmView.getInt16(i * 2, true);
    }

    return isd2130Encode(samples, sampleRate, quality);
  }

  /**
   * Decode ISD2130 bitstream and package into a standard 16-bit mono RIFF/WAV.
   *
   * @param {Uint8Array|number[]} isdBytes - Compressed ISD2130 bitstream.
   * @param {number} [sampleRate=8000] - Sample rate in Hz (overridden if bitstream header contains valid SRCode).
   * @returns {Uint8Array} Standard RIFF/WAVE file bytes.
   */
  function decodeIsd2130ToWav(isdBytes, sampleRate = 8000) {
    let effectiveRate = sampleRate;
    if (isdBytes && isdBytes.length >= 1) {
      const srCode = (isdBytes[0] >> 5) & 0x07;
      if (srCode in SR_CODES_TO_RATE) {
        effectiveRate = SR_CODES_TO_RATE[srCode];
      }
    }

    const samples = isd2130Decode(isdBytes);
    const pcmLength = samples.length * 2;
    const totalLength = 44 + pcmLength;
    const buffer = new ArrayBuffer(totalLength);
    const view = new DataView(buffer);

    function writeString(offset, str) {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    }

    // RIFF chunk descriptor
    writeString(0, 'RIFF');
    view.setUint32(4, 36 + pcmLength, true);
    writeString(8, 'WAVE');

    // fmt sub-chunk
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);                  // Subchunk1Size (16 for PCM)
    view.setUint16(20, 1, true);                   // AudioFormat (1 = PCM)
    view.setUint16(22, 1, true);                   // NumChannels (1 = Mono)
    view.setUint32(24, effectiveRate, true);       // SampleRate
    view.setUint32(28, effectiveRate * 2, true);   // ByteRate (SampleRate * 1 * 16 / 8)
    view.setUint16(32, 2, true);                   // BlockAlign (1 * 16 / 8 = 2)
    view.setUint16(34, 16, true);                  // BitsPerSample (16 bits)

    // data sub-chunk
    writeString(36, 'data');
    view.setUint32(40, pcmLength, true);

    // PCM samples
    for (let i = 0; i < samples.length; i++) {
      view.setInt16(44 + i * 2, samples[i], true);
    }

    return new Uint8Array(buffer);
  }

  const api = {
    SAMPLE_RATES,
    SR_CODES_TO_RATE,
    COMP_TYPE_4BIT_ADPCM,
    TABLE1,
    TABLE2,
    INDEX_TABLES,
    STEP_TABLE,
    DELTA_TABLE,
    generateStepTable,
    predict,
    quantizeSample,
    dequantizeSample,
    clamp16Bit,
    computeUpperBound,
    isd2130Encode,
    isd2130Decode,
    encodeWavToIsd2130,
    decodeIsd2130ToWav,
    // Python SDK parity aliases
    isd2130_encode: isd2130Encode,
    isd2130_decode: isd2130Decode,
    encode_wav_to_isd2130: encodeWavToIsd2130,
    decode_isd2130_to_wav: decodeIsd2130ToWav,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.KnexISD2130 = api;
  }
})(typeof globalThis === 'undefined' ? window : globalThis);

