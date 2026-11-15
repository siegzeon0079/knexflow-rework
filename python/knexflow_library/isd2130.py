"""Pure-Python reference implementation of the Nuvoton ISD2130 ADPCM codec.

Reverse-engineered from Nuvoton ISD.dll (v1.0.0.1) as bundled with the
2012 K'NEX Control Box software (K'Nex Robotics.exe).

The ISD2130 / ISD2100 ChipCorder series utilizes a 2nd-order enhanced adaptive
differential pulse-code modulation (E2ADPCM) compression scheme featuring:
- 1-byte Global Header with 3-bit sample rate code and 5-bit compression type.
- Up to 128 audio samples per block, packaged in up to 66 bytes (2-byte header + 64 payload bytes).
- 2nd-order lattice predictor with hardware shift-and-add coefficient lookup tables.
- 64-entry procedurally generated step size table for 16-bit linear PCM input.
- Adaptive step size index with block-specific upper bound (UB) and 4 adaptation tables.
- Standard-library-only implementation with zero C extensions or external pip dependencies.

See docs/isd2130_codec_specification.md for the complete reverse-engineered specification.
"""

from __future__ import annotations

import io
import math
import struct
import wave
from collections.abc import Sequence

# Sample rate lookup tables (Section 1.1)
SAMPLE_RATES: dict[int, int] = {
    4000: 0,
    5333: 1,
    6400: 2,
    8000: 3,
    12800: 4,
    16000: 5,
    32000: 6,
}

SR_CODES_TO_RATE: dict[int, int] = {v: k for k, v in SAMPLE_RATES.items()}

# Default compression mode: 4-bit enhanced ADPCM (CompType = 12 / 0x0C)
COMP_TYPE_4BIT_ADPCM = 12

# Predictor coefficient lookup tables (Section 3.1)
TABLE1: list[int] = [8, 10, 12, 14, 16, 18, 20, 22, 128, 130, 132, 134, 0, 2, 4, 6]
TABLE2: list[int] = [128, 130, 132, 134, 0, 2, 4, 6]

# Step size index adjustment tables (Section 4.4)
INDEX_TABLES: list[list[int]] = [
    [-1, -1, -1, -1, 2, 4, 6, 8],    # Table 0: Conservative
    [-2, -2, -2, -2, 5, 7, 9, 11],   # Table 1: Fast attack
    [-1, -1, -1, -1, 4, 6, 8, 10],   # Table 2: Moderate
    [-2, -2, -2, -2, 2, 4, 8, 10],   # Table 3: Low decay
]


def generate_step_table(size: int = 64, shift: int = 4) -> list[int]:
    """Procedurally generate the 64 step sizes for 16-bit linear PCM input.

    Reversed from ISD.dll at FileOff 0x1f427 / 0x1f98f and 0x1f3c0.
    For 16-bit linear PCM input (bit depth 16), shift = 16 - 12 = 4.
    """
    table: list[int] = []
    i = 0
    while len(table) < size:
        t1 = 1 << ((i // 8) + 4)
        t2 = (i % 8) * (1 << ((i // 8) + 1))
        val = ((t1 + t2) >> 1) << shift
        if not table or val != table[-1]:
            table.append(val)
        i += 1
    return table


STEP_TABLE: list[int] = generate_step_table()


def _raw_dequantize(code: int, step: int) -> int:
    """Compute reconstructed difference delta from 4-bit code and step size."""
    delta = step >> 3
    if code & 4:
        delta += step
    if code & 2:
        delta += (step >> 1)
    if code & 1:
        delta += (step >> 2)
    if code & 8:
        delta = -delta
    return delta


# Precomputed 2D dequantizer table [step_index 0..63][code 0..15] -> delta
DELTA_TABLE: list[list[int]] = [
    [_raw_dequantize(c, STEP_TABLE[idx]) for c in range(16)]
    for idx in range(64)
]


def _make_pred1_funcs() -> list:
    """Precompute fast shift-and-add predictor terms for Table 1."""
    funcs = []
    for c1 in TABLE1:
        has_10 = bool(c1 & 0x10)
        has_8 = bool(c1 & 8)
        has_4 = bool(c1 & 4)
        has_2 = bool(c1 & 2)

        def f(y: int, h10: bool = has_10, h8: bool = has_8, h4: bool = has_4, h2: bool = has_2) -> int:
            p = y if h10 else 0
            if h8:
                p += (y >> 1)
            if h4:
                p += (y >> 2)
            if h2:
                p += (y >> 3)
            return p

        funcs.append(f)
    return funcs


def _make_pred2_funcs() -> list:
    """Precompute fast shift-and-add predictor terms for Table 2."""
    funcs = []
    for c2 in TABLE2:
        has_80 = bool(c2 & 0x80)
        has_8 = bool(c2 & 8)
        has_4 = bool(c2 & 4)
        has_2 = bool(c2 & 2)

        def f(y: int, h80: bool = has_80, h8: bool = has_8, h4: bool = has_4, h2: bool = has_2) -> int:
            p = -(y >> 1) if h80 else 0
            if h8:
                p += (y >> 1)
            if h4:
                p += (y >> 2)
            if h2:
                p += (y >> 3)
            return p

        funcs.append(f)
    return funcs


_PRED1_FUNCS = _make_pred1_funcs()
_PRED2_FUNCS = _make_pred2_funcs()


def predict(y1: int, y2: int, k1: int, k2: int) -> int:
    """Compute 2nd-order lattice predictor output using ISD2130 shift-and-add logic."""
    return _PRED1_FUNCS[k1](y1) + _PRED2_FUNCS[k2](y2)


def quantize_sample(diff: int, step: int) -> int:
    """Quantize prediction error difference into a 4-bit unsigned code (0..15)."""
    code = 0
    if diff < 0:
        code = 8
        diff = -diff
    if diff >= step:
        code |= 4
        diff -= step
    s2 = step >> 1
    if diff >= s2:
        code |= 2
        diff -= s2
    s4 = step >> 2
    if diff >= s4:
        code |= 1
    return code


def dequantize_sample(code: int, index: int) -> int:
    """Dequantize 4-bit code using current step table index."""
    return DELTA_TABLE[index][code]


def clamp_16bit(val: int) -> int:
    """Clamp integer sample to standard 16-bit signed PCM range [-32768, 32767]."""
    if val > 32767:
        return 32767
    if val < -32768:
        return -32768
    return val


def compute_upper_bound(block: Sequence[int], y1_prev: int = 0) -> int:
    """Calculate the block Upper Bound (UB) index clamp (0..63).

    Reversed from ISD.dll at FileOff 0x20300.
    """
    if not block:
        return 1

    max_diff = abs(block[0] - y1_prev)
    for i in range(len(block) - 1):
        d = abs(block[i + 1] - block[i])
        if d > max_diff:
            max_diff = d

    ub = 1
    for e0 in range(61, -1, -1):
        if max_diff > STEP_TABLE[e0] * 2:
            ub = min(63, e0 + 2)
            break
    return ub


def isd2130_encode(
    samples: Sequence[int],
    sample_rate: int = 8000,
    quality: str = "high",
) -> bytes:
    """Compress 16-bit linear PCM audio samples into ISD2130 ADPCM voice bitstream.

    Parameters:
        samples: Sequence of signed 16-bit integers (-32768 to 32767).
        sample_rate: Sample rate in Hz (default 8000 Hz, standard for K'NEX Control Box).
        quality: Optimization level ('high' for full 512 candidate search, 'fast' for pruned search).

    Returns:
        Bytes containing the 1-byte global header followed by encoded block packets.
    """
    if sample_rate not in SAMPLE_RATES:
        raise ValueError(
            f"Unsupported sample rate {sample_rate} Hz. "
            f"Supported rates: {sorted(SAMPLE_RATES.keys())}"
        )

    sr_code = SAMPLE_RATES[sample_rate]
    global_header = (sr_code << 5) | (COMP_TYPE_4BIT_ADPCM & 0x1F)

    out = bytearray([global_header])
    if not samples:
        return bytes(out)

    y1, y2, idx = 0, 0, 0
    total_samples = len(samples)

    # Candidate grids for predictor optimization
    if quality == "fast":
        # Fast search: top predictor pairs and dominant index tables
        k1_candidates = [0, 1, 4, 5, 6, 7, 13, 14]
        k2_candidates = [0, 1, 2, 4]
        table_candidates = [0, 1, 2, 3]
    else:
        # High quality: full exhaustive search of all 16x8x4 = 512 combinations
        k1_candidates = list(range(16))
        k2_candidates = list(range(8))
        table_candidates = list(range(4))

    for b_start in range(0, total_samples, 128):
        block = samples[b_start : min(b_start + 128, total_samples)]
        blk_len = len(block)

        # Optimization: Digital silence blocks
        if all(s == 0 for s in block):
            ub, t, k1, k2 = 1, 0, 4, 0
            codes = [0 if i % 2 == 0 else 8 for i in range(blk_len)]
            b0 = (ub << 2) | (t & 3)
            b1 = (k2 << 4) | (k1 & 0x0F)
            out.append(b0)
            out.append(b1)
            for i in range(0, blk_len, 2):
                c1 = codes[i]
                c2 = codes[i + 1] if i + 1 < blk_len else 0
                out.append((c1 << 4) | (c2 & 0x0F))
            y1, y2, idx = 0, 0, 0
            continue

        ub = compute_upper_bound(block, y1)

        best_err = float("inf")
        best_cfg = (ub, 0, 0, 0)
        best_codes: list[int] = []
        best_y1, best_y2, best_idx = y1, y2, idx

        step_table = STEP_TABLE
        delta_table = DELTA_TABLE
        index_tables = INDEX_TABLES

        # Evaluate candidate parameter combinations with branch-and-bound pruning
        for k1 in k1_candidates:
            f1 = _PRED1_FUNCS[k1]
            for k2 in k2_candidates:
                f2 = _PRED2_FUNCS[k2]
                for t in table_candidates:
                    idx_tbl = index_tables[t]
                    cy1, cy2 = y1, y2
                    cidx = max(0, min(ub, idx))
                    err = 0
                    codes: list[int] = []

                    for s in block:
                        p = f1(cy1) + f2(cy2)
                        diff = s - p
                        step = step_table[cidx]
                        c = 0
                        if diff < 0:
                            c = 8
                            diff = -diff
                        if diff >= step:
                            c |= 4
                            diff -= step
                        s2 = step >> 1
                        if diff >= s2:
                            c |= 2
                            diff -= s2
                        if diff >= (step >> 2):
                            c |= 1
                        recon = p + delta_table[cidx][c]
                        if recon > 32767:
                            recon = 32767
                        elif recon < -32768:
                            recon = -32768
                        ds = s - recon
                        err += ds * ds
                        if err >= best_err:
                            break
                        cidx += idx_tbl[c & 7]
                        if cidx < 0:
                            cidx = 0
                        elif cidx > ub:
                            cidx = ub
                        cy2 = cy1
                        cy1 = recon
                        codes.append(c)
                    else:
                        best_err = err
                        best_cfg = (ub, t, k1, k2)
                        best_codes = codes
                        best_y1, best_y2, best_idx = cy1, cy2, cidx

        y1, y2, idx = best_y1, best_y2, best_idx
        b0 = (best_cfg[0] << 2) | (best_cfg[1] & 3)
        b1 = (best_cfg[3] << 4) | (best_cfg[2] & 0x0F)
        out.append(b0)
        out.append(b1)
        for i in range(0, blk_len, 2):
            c1 = best_codes[i]
            c2 = best_codes[i + 1] if i + 1 < blk_len else 0
            out.append((c1 << 4) | (c2 & 0x0F))

    return bytes(out)


def isd2130_decode(data: bytes) -> list[int]:
    """Decompress ISD2130 ADPCM voice bitstream into signed 16-bit PCM samples.

    Parameters:
        data: Compressed ISD2130 payload bytes (starting with 1-byte global header).

    Returns:
        List of signed 16-bit linear PCM samples (-32768 to 32767).
    """
    if not data or len(data) < 1:
        return []

    global_header = data[0]
    comp_type = global_header & 0x1F
    if comp_type != COMP_TYPE_4BIT_ADPCM:
        raise ValueError(
            f"Unsupported ISD2130 compression type {comp_type} (expected {COMP_TYPE_4BIT_ADPCM})"
        )

    out: list[int] = []
    y1, y2, idx = 0, 0, 0
    off = 1
    total_len = len(data)

    while off < total_len:
        if off + 2 > total_len:
            break
        b0 = data[off]
        b1 = data[off + 1]
        ub = b0 >> 2
        table_idx = b0 & 3
        k2 = b1 >> 4
        k1 = b1 & 0x0F

        rem = total_len - off
        bsize = min(66, rem)
        payload = data[off + 2 : off + bsize]
        off += bsize

        f1 = _PRED1_FUNCS[k1]
        f2 = _PRED2_FUNCS[k2]
        idx_tbl = INDEX_TABLES[table_idx]

        for byte in payload:
            for code in (byte >> 4, byte & 0x0F):
                p = f1(y1) + f2(y2)
                recon = p + DELTA_TABLE[idx][code]
                if recon > 32767:
                    recon = 32767
                elif recon < -32768:
                    recon = -32768
                out.append(recon)
                idx += idx_tbl[code & 7]
                if idx < 0:
                    idx = 0
                elif idx > ub:
                    idx = ub
                y2 = y1
                y1 = recon

    return out


def encode_wav_to_isd2130(wav_bytes: bytes, quality: str = "high") -> bytes:
    """Parse a mono 16-bit linear PCM WAV and encode it into ISD2130 bitstream."""
    with wave.open(io.BytesIO(wav_bytes), "rb") as w:
        channels = w.getnchannels()
        sampwidth = w.getsampwidth()
        framerate = w.getframerate()
        nframes = w.getnframes()
        raw_frames = w.readframes(nframes)

    if channels != 1:
        raise ValueError(f"ISD2130 requires monophonic audio (got {channels} channels)")
    if sampwidth != 2:
        raise ValueError(f"ISD2130 requires 16-bit signed PCM (got sample width {sampwidth})")
    if framerate not in SAMPLE_RATES:
        raise ValueError(
            f"Unsupported sample rate {framerate} Hz. "
            f"Supported rates: {sorted(SAMPLE_RATES.keys())}"
        )

    num_samples = len(raw_frames) // 2
    samples = list(struct.unpack(f"<{num_samples}h", raw_frames))
    return isd2130_encode(samples, sample_rate=framerate, quality=quality)


def decode_isd2130_to_wav(isd_bytes: bytes, sample_rate: int = 8000) -> bytes:
    """Decode ISD2130 bitstream and package into a standard 16-bit mono RIFF/WAV."""
    if isd_bytes:
        sr_code = (isd_bytes[0] >> 5) & 0x07
        if sr_code in SR_CODES_TO_RATE:
            sample_rate = SR_CODES_TO_RATE[sr_code]

    samples = isd2130_decode(isd_bytes)
    raw_pcm = struct.pack(f"<{len(samples)}h", *samples)

    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        w.writeframes(raw_pcm)

    return buf.getvalue()
