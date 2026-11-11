'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const KnexISD2130 = require('../js/isd2130-encoder.js');

const FIXTURES_DIR = path.resolve(__dirname, 'fixtures', 'isd2130');
const WAV_DIR = path.join(FIXTURES_DIR, 'wav');
const EXPECTED_DIR = path.join(FIXTURES_DIR, 'expected');

function calculateSnr(orig, recon) {
  const n = Math.min(orig.length, recon.length);
  let pSig = 0;
  let pNoise = 0;
  for (let i = 0; i < n; i++) {
    const o = orig[i];
    const r = recon[i];
    pSig += o * o;
    pNoise += (o - r) * (o - r);
  }
  if (pNoise === 0) return 99.0;
  if (pSig === 0) return 0.0;
  return 10.0 * Math.log10(pSig / pNoise);
}

function parseWav(buf) {
  const uint8 = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  const view = new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);
  let offset = 12;
  let sampleRate = 8000;
  let pcmData = null;

  while (offset + 8 <= uint8.byteLength) {
    const chunkId = String.fromCharCode(
      uint8[offset], uint8[offset + 1], uint8[offset + 2], uint8[offset + 3]
    );
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkId === 'fmt ') {
      sampleRate = view.getUint32(offset + 12, true);
    } else if (chunkId === 'data') {
      pcmData = uint8.subarray(offset + 8, offset + 8 + chunkSize);
    }
    offset += 8 + ((chunkSize + 1) & ~1);
  }

  assert.ok(pcmData, 'WAV missing data chunk');
  const numSamples = Math.floor(pcmData.byteLength / 2);
  const pcmView = new DataView(pcmData.buffer, pcmData.byteOffset, pcmData.byteLength);
  const samples = new Int16Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    samples[i] = pcmView.getInt16(i * 2, true);
  }
  return { samples, sampleRate };
}

test('ISD2130 Tables and Lattice Predictor Arithmetic', () => {
  // Step table procedural generation
  const table = KnexISD2130.generateStepTable(64, 4);
  assert.equal(table.length, 64);
  assert.equal(table[0], 128);
  assert.equal(table[1], 144);
  assert.equal(table[7], 240);
  assert.deepEqual(table, KnexISD2130.STEP_TABLE);
  for (let i = 0; i < table.length - 1; i++) {
    assert.ok(table[i] <= table[i + 1], `Step table should be non-decreasing: index ${i}`);
  }

  // Predictor arithmetic
  assert.equal(KnexISD2130.predict(0, 0, 0, 0), 0);
  // K1=4 (alpha1 = 1.0), K2=4 (alpha2 = 0.0) -> pred = y1
  assert.equal(KnexISD2130.predict(1000, 500, 4, 4), 1000);
  // K1=0 (alpha1 = 0.5), K2=4 (alpha2 = 0.0) -> pred = y1 >> 1 = 500
  assert.equal(KnexISD2130.predict(1000, 500, 0, 4), 500);
  // K1=4 (alpha1 = 1.0), K2=0 (alpha2 = -0.5) -> pred = y1 - (y2 >> 1) = 1000 - 250 = 750
  assert.equal(KnexISD2130.predict(1000, 500, 4, 0), 750);

  // Quantizer / dequantizer symmetry
  const step = KnexISD2130.STEP_TABLE[10];
  for (const targetDiff of [-500, -100, 0, 100, 500]) {
    const code = KnexISD2130.quantizeSample(targetDiff, step);
    assert.ok(code >= 0 && code <= 15);
    const delta = KnexISD2130.dequantizeSample(code, 10);
    assert.ok(Math.abs(targetDiff - delta) <= step);
  }

  // Upper bound calculation
  assert.equal(KnexISD2130.computeUpperBound(new Int16Array(128)), 1);
  assert.ok(KnexISD2130.computeUpperBound([0, 30000, -30000]) >= 50);
  assert.equal(KnexISD2130.computeUpperBound([]), 1);
});

test('ISD2130 Golden Fixture: Digital Silence Exact Match', () => {
  const wavPath = path.join(WAV_DIR, 'silence_0.5s.wav');
  const binPath = path.join(EXPECTED_DIR, 'silence_0.5s.bin');
  if (!fs.existsSync(wavPath) || !fs.existsSync(binPath)) {
    return;
  }

  const wavBytes = fs.readFileSync(wavPath);
  const expectedBin = fs.readFileSync(binPath);

  const encoded = KnexISD2130.encodeWavToIsd2130(wavBytes);
  assert.equal(encoded.length, 2065);
  assert.ok(
    Buffer.from(encoded).equals(expectedBin),
    'Encoded silence must match official vendor ISD.dll bitstream byte-for-byte'
  );
});

test('ISD2130 Golden Fixture: 1000Hz Tone Exact Match', () => {
  const wavPath = path.join(WAV_DIR, 'tone_1000hz_0.25s.wav');
  const binPath = path.join(EXPECTED_DIR, 'tone_1000hz_0.25s.bin');
  if (!fs.existsSync(wavPath) || !fs.existsSync(binPath)) {
    return;
  }

  const wavBytes = fs.readFileSync(wavPath);
  const expectedBin = fs.readFileSync(binPath);

  const encoded = KnexISD2130.encodeWavToIsd2130(wavBytes);
  assert.equal(encoded.length, 1033);
  assert.ok(
    Buffer.from(encoded).equals(expectedBin),
    'Encoded 1000Hz tone must match official vendor ISD.dll bitstream byte-for-byte'
  );
});

test('ISD2130 Golden Fixtures: Decode Vendor Binaries and Measure SNR', () => {
  const testCases = [
    { name: 'silence_0.5s', minSnr: 0.0 },
    { name: 'tone_440hz_0.5s', minSnr: 32.0 },
    { name: 'tone_1000hz_0.25s', minSnr: 31.0 },
    { name: 'scale_c_major', minSnr: 32.0 },
    { name: 'lion_roar', minSnr: 3.0 },
  ];

  for (const tc of testCases) {
    const wavPath = path.join(WAV_DIR, `${tc.name}.wav`);
    const binPath = path.join(EXPECTED_DIR, `${tc.name}.bin`);
    if (!fs.existsSync(wavPath) || !fs.existsSync(binPath)) continue;

    const wavBytes = fs.readFileSync(wavPath);
    const binBytes = fs.readFileSync(binPath);

    const { samples: origSamples } = parseWav(wavBytes);
    const decodedSamples = KnexISD2130.isd2130Decode(binBytes);

    assert.equal(decodedSamples.length, origSamples.length);

    if (tc.name === 'silence_0.5s') {
      let maxAbs = 0;
      for (let i = 0; i < decodedSamples.length; i++) {
        const absVal = Math.abs(decodedSamples[i]);
        if (absVal > maxAbs) maxAbs = absVal;
      }
      assert.ok(maxAbs <= 16, `Silence peak ${maxAbs} should be <= 16`);
    } else {
      const snr = calculateSnr(origSamples, decodedSamples);
      assert.ok(
        snr >= tc.minSnr,
        `SNR ${snr.toFixed(2)} dB for ${tc.name} must be >= expected ${tc.minSnr} dB`
      );
    }
  }
});

test('ISD2130 WAV Round-Trip Encode and Decode Fidelity', () => {
  const wavPath = path.join(WAV_DIR, 'tone_440hz_0.5s.wav');
  if (!fs.existsSync(wavPath)) return;

  const origWav = fs.readFileSync(wavPath);
  const { samples: origSamples, sampleRate: origRate } = parseWav(origWav);

  const isdData = KnexISD2130.encodeWavToIsd2130(origWav);
  assert.equal(isdData[0], 0x6C); // SRCode 3 (8000Hz), CompType 12 (4-bit ADPCM)

  const reconWav = KnexISD2130.decodeIsd2130ToWav(isdData);
  const { samples: reconSamples, sampleRate: reconRate } = parseWav(reconWav);

  assert.equal(reconRate, origRate);
  assert.equal(reconRate, 8000);
  assert.equal(reconSamples.length, origSamples.length);

  const snr = calculateSnr(origSamples, reconSamples);
  assert.ok(snr >= 30.0, `Roundtrip SNR ${snr.toFixed(2)} dB must be >= 30.0 dB`);
});

test('ISD2130 Fast Quality Mode vs High Quality Mode', () => {
  const wavPath = path.join(WAV_DIR, 'tone_1000hz_0.25s.wav');
  if (!fs.existsSync(wavPath)) return;

  const wavBytes = fs.readFileSync(wavPath);
  const { samples: origSamples } = parseWav(wavBytes);

  const fastBin = KnexISD2130.encodeWavToIsd2130(wavBytes, 'fast');
  assert.equal(fastBin.length, 1033);
  assert.equal(fastBin[0], 0x6C);

  const decoded = KnexISD2130.isd2130Decode(fastBin);
  const snr = calculateSnr(origSamples, decoded);
  assert.ok(snr >= 30.0, `Fast mode SNR ${snr.toFixed(2)} dB must be >= 30.0 dB`);
});

test('ISD2130 Input Validations and Edge Cases', () => {
  // Unsupported sample rate
  assert.throws(
    () => KnexISD2130.isd2130Encode([0, 0, 0], 44100),
    /Unsupported sample rate/
  );

  // Empty data decode
  assert.equal(KnexISD2130.isd2130Decode([]).length, 0);
  assert.equal(KnexISD2130.isd2130Decode(new Uint8Array(0)).length, 0);

  // Invalid CompType
  assert.throws(
    () => KnexISD2130.isd2130Decode(new Uint8Array([0x01, 0x00])),
    /Unsupported ISD2130 compression type/
  );

  // Empty samples encode produces 1-byte header
  const emptyEnc = KnexISD2130.isd2130Encode([]);
  assert.equal(emptyEnc.length, 1);
  assert.equal(emptyEnc[0], 0x6C);

  // Clamping check
  assert.equal(KnexISD2130.clamp16Bit(40000), 32767);
  assert.equal(KnexISD2130.clamp16Bit(-40000), -32768);
  assert.equal(KnexISD2130.clamp16Bit(1234), 1234);
});

