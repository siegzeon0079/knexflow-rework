#pragma once

#include <Arduino.h>
#include <math.h>
#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include <esp_heap_caps.h>

/**
 * ESP32-S3 On-Device Melody Synthesis & ISD2130 4-bit ADPCM Encoding Offload.
 *
 * Mirrors js/bytecode-compiler.js (waveform/melody synthesis),
 * js/isd2130-encoder.js (fast quality 4-bit E2ADPCM encoder), and
 * js/protocol-knex.js (131,072-byte soundArea packer + 'ME'/'MD' HID framing).
 */

static constexpr size_t KNEX_SOUND_AREA_CAPACITY = 0x20000; // 131,072 bytes
static constexpr size_t KNEX_MAX_OFFLOAD_SOUNDS = 32;
static constexpr size_t KNEX_MAX_PCM_SAMPLES = 32000 * 6; // Up to 6s @ 32 kHz

static bool g_isd_tables_ready = false;
static uint16_t g_isd_step_table[64];
static int32_t g_isd_delta_table[64][16];

static const uint8_t ISD_TABLE1[16] = {8, 10, 12, 14, 16, 18, 20, 22, 128, 130, 132, 134, 0, 2, 4, 6};
static const uint8_t ISD_TABLE2[8] = {128, 130, 132, 134, 0, 2, 4, 6};
static const int8_t ISD_INDEX_TABLES[4][8] = {
  {-1, -1, -1, -1, 2, 4, 6, 8},
  {-2, -2, -2, -2, 5, 7, 9, 11},
  {-1, -1, -1, -1, 4, 6, 8, 10},
  {-2, -2, -2, -2, 2, 4, 8, 10}
};

static inline void *knex_ps_alloc(size_t bytes) {
  void *ptr = heap_caps_malloc(bytes, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  if (ptr == nullptr) {
    ptr = malloc(bytes);
  }
  return ptr;
}

static void isd2130_init_tables() {
  if (g_isd_tables_ready) return;
  size_t count = 0;
  int i = 0;
  while (count < 64) {
    int oct = i / 8;
    int t1 = 1 << (oct + 4);
    int t2 = (i % 8) * (1 << (oct + 1));
    uint16_t val = static_cast<uint16_t>(((t1 + t2) >> 1) << 4);
    if (count == 0 || val != g_isd_step_table[count - 1]) {
      g_isd_step_table[count++] = val;
    }
    i++;
  }
  for (int idx = 0; idx < 64; ++idx) {
    int32_t step = static_cast<int32_t>(g_isd_step_table[idx]);
    for (int c = 0; c < 16; ++c) {
      int32_t delta = step >> 3;
      if (c & 4) delta += step;
      if (c & 2) delta += (step >> 1);
      if (c & 1) delta += (step >> 2);
      if (c & 8) delta = -delta;
      g_isd_delta_table[idx][c] = delta;
    }
  }
  g_isd_tables_ready = true;
}

static int isd2130_sr_code(uint32_t sample_rate) {
  switch (sample_rate) {
    case 4000: return 0;
    case 5333: return 1;
    case 6400: return 2;
    case 8000: return 3;
    case 12800: return 4;
    case 16000: return 5;
    case 32000: return 6;
    default: return -1;
  }
}

static inline int32_t isd_pred1(int32_t y, uint8_t k1) {
  uint8_t c1 = ISD_TABLE1[k1 & 0x0F];
  int32_t p = (c1 & 0x10) ? y : 0;
  if (c1 & 0x08) p += (y >> 1);
  if (c1 & 0x04) p += (y >> 2);
  if (c1 & 0x02) p += (y >> 3);
  return p;
}

static inline int32_t isd_pred2(int32_t y, uint8_t k2) {
  uint8_t c2 = ISD_TABLE2[k2 & 0x07];
  int32_t p = (c2 & 0x80) ? -(y >> 1) : 0;
  if (c2 & 0x08) p += (y >> 1);
  if (c2 & 0x04) p += (y >> 2);
  if (c2 & 0x02) p += (y >> 3);
  return p;
}

static inline uint8_t isd_quantize(int32_t diff, int32_t step) {
  uint8_t code = 0;
  if (diff < 0) {
    code = 8;
    diff = -diff;
  }
  if (diff >= step) {
    code |= 4;
    diff -= step;
  }
  int32_t s2 = step >> 1;
  if (diff >= s2) {
    code |= 2;
    diff -= s2;
  }
  int32_t s4 = step >> 2;
  if (diff >= s4) {
    code |= 1;
  }
  return code;
}

static uint8_t isd_compute_ub(const int16_t *block, size_t len, int32_t y1_prev) {
  if (len == 0) return 1;
  int32_t max_diff = abs(static_cast<int32_t>(block[0]) - y1_prev);
  for (size_t i = 0; i + 1 < len; ++i) {
    int32_t d = abs(static_cast<int32_t>(block[i + 1]) - static_cast<int32_t>(block[i]));
    if (d > max_diff) max_diff = d;
  }
  uint8_t ub = 1;
  for (int e0 = 61; e0 >= 0; --e0) {
    if (max_diff > static_cast<int32_t>(g_isd_step_table[e0]) * 2) {
      ub = static_cast<uint8_t>(min(63, e0 + 2));
      break;
    }
  }
  return ub;
}

static size_t isd2130_encode_fast(
  const int16_t *samples,
  size_t total_samples,
  uint32_t sample_rate,
  uint8_t *out_buf,
  size_t max_out
) {
  isd2130_init_tables();
  int sr_code = isd2130_sr_code(sample_rate);
  if (sr_code < 0 || max_out < 1) return 0;

  size_t out_pos = 0;
  out_buf[out_pos++] = static_cast<uint8_t>((sr_code << 5) | 12);
  if (total_samples == 0) return out_pos;

  static const uint8_t K1_FAST[8] = {0, 1, 4, 5, 6, 7, 13, 14};
  static const uint8_t K2_FAST[4] = {0, 1, 2, 4};

  int32_t y1 = 0, y2 = 0, idx = 0;
  uint8_t cur_codes[128];
  uint8_t best_codes[128];

  for (size_t b_start = 0; b_start < total_samples; b_start += 128) {
    size_t blk_len = min(static_cast<size_t>(128), total_samples - b_start);
    const int16_t *block = samples + b_start;
    size_t needed = 2 + ((blk_len + 1) >> 1);
    if (out_pos + needed > max_out) return 0;

    bool all_zero = true;
    for (size_t i = 0; i < blk_len; ++i) {
      if (block[i] != 0) {
        all_zero = false;
        break;
      }
    }

    if (all_zero) {
      out_buf[out_pos++] = (1 << 2) | 0;
      out_buf[out_pos++] = (0 << 4) | 4;
      for (size_t i = 0; i < blk_len; i += 2) {
        uint8_t c1 = (i % 2 == 0) ? 0 : 8;
        uint8_t c2 = (i + 1 < blk_len) ? (((i + 1) % 2 == 0) ? 0 : 8) : 0;
        out_buf[out_pos++] = static_cast<uint8_t>((c1 << 4) | (c2 & 0x0F));
      }
      y1 = 0;
      y2 = 0;
      idx = 0;
      continue;
    }

    uint8_t ub = isd_compute_ub(block, blk_len, y1);
    int64_t best_err = INT64_MAX;
    uint8_t best_t = 0, best_k1 = 0, best_k2 = 0;
    int32_t best_y1 = y1, best_y2 = y2, best_idx = idx;

    for (size_t ki = 0; ki < 8; ++ki) {
      uint8_t k1 = K1_FAST[ki];
      for (size_t kj = 0; kj < 4; ++kj) {
        uint8_t k2 = K2_FAST[kj];
        for (uint8_t t = 0; t < 4; ++t) {
          int32_t cy1 = y1, cy2 = y2;
          int32_t cidx = idx;
          if (cidx < 0) cidx = 0;
          if (cidx > static_cast<int32_t>(ub)) cidx = static_cast<int32_t>(ub);
          int64_t err = 0;
          bool aborted = false;

          for (size_t si = 0; si < blk_len; ++si) {
            int32_t s = static_cast<int32_t>(block[si]);
            int32_t p = isd_pred1(cy1, k1) + isd_pred2(cy2, k2);
            int32_t diff = s - p;
            int32_t step = static_cast<int32_t>(g_isd_step_table[cidx]);
            uint8_t c = isd_quantize(diff, step);
            int32_t recon = p + g_isd_delta_table[cidx][c];
            if (recon > 32767) recon = 32767;
            else if (recon < -32768) recon = -32768;
            int64_t dr = static_cast<int64_t>(s - recon);
            err += dr * dr;
            if (err >= best_err) {
              aborted = true;
              break;
            }
            cidx += ISD_INDEX_TABLES[t][c & 7];
            if (cidx < 0) cidx = 0;
            else if (cidx > static_cast<int32_t>(ub)) cidx = static_cast<int32_t>(ub);
            cy2 = cy1;
            cy1 = recon;
            cur_codes[si] = c;
          }

          if (!aborted && err < best_err) {
            best_err = err;
            best_t = t;
            best_k1 = k1;
            best_k2 = k2;
            best_y1 = cy1;
            best_y2 = cy2;
            best_idx = cidx;
            memcpy(best_codes, cur_codes, blk_len);
          }
        }
      }
    }

    y1 = best_y1;
    y2 = best_y2;
    idx = best_idx;
    out_buf[out_pos++] = static_cast<uint8_t>((ub << 2) | (best_t & 0x03));
    out_buf[out_pos++] = static_cast<uint8_t>((best_k2 << 4) | (best_k1 & 0x0F));
    for (size_t i = 0; i < blk_len; i += 2) {
      uint8_t c1 = best_codes[i];
      uint8_t c2 = (i + 1 < blk_len) ? best_codes[i + 1] : 0;
      out_buf[out_pos++] = static_cast<uint8_t>((c1 << 4) | (c2 & 0x0F));
    }
  }
  return out_pos;
}

// --- Note frequencies & Melody Presets (matching js/bytecode-compiler.js) ---

struct NoteFreqEntry {
  const char *name;
  float freq;
};

static const NoteFreqEntry KNEX_NOTE_FREQS[] = {
  {"C3", 130.81f}, {"C#3", 138.59f}, {"DB3", 138.59f}, {"D3", 146.83f}, {"D#3", 155.56f}, {"EB3", 155.56f},
  {"E3", 164.81f}, {"F3", 174.61f}, {"F#3", 185.00f}, {"GB3", 185.00f}, {"G3", 196.00f}, {"G#3", 207.65f},
  {"AB3", 207.65f}, {"A3", 220.00f}, {"A#3", 233.08f}, {"BB3", 233.08f}, {"B3", 246.94f},
  {"C4", 261.63f}, {"C#4", 277.18f}, {"DB4", 277.18f}, {"D4", 293.66f}, {"D#4", 311.13f}, {"EB4", 311.13f},
  {"E4", 329.63f}, {"F4", 349.23f}, {"F#4", 369.99f}, {"GB4", 369.99f}, {"G4", 392.00f}, {"G#4", 415.30f},
  {"AB4", 415.30f}, {"A4", 440.00f}, {"A#4", 466.16f}, {"BB4", 466.16f}, {"B4", 493.88f},
  {"C5", 523.25f}, {"C#5", 554.37f}, {"DB5", 554.37f}, {"D5", 587.33f}, {"D#5", 622.25f}, {"EB5", 622.25f},
  {"E5", 659.25f}, {"F5", 698.46f}, {"F#5", 739.99f}, {"GB5", 739.99f}, {"G5", 783.99f}, {"G#5", 830.61f},
  {"AB5", 830.61f}, {"A5", 880.00f}, {"A#5", 932.33f}, {"BB5", 932.33f}, {"B5", 987.77f},
  {"C6", 1046.50f}, {"C#6", 1108.73f}, {"D6", 1174.66f}, {"E6", 1318.51f}, {"F6", 1396.91f}, {"G6", 1567.98f},
  {"REST", 0.0f}, {"SILENT", 0.0f}, {"P", 0.0f}, {"R", 0.0f}
};

static float lookup_note_freq(const char *note_name) {
  for (size_t i = 0; i < sizeof(KNEX_NOTE_FREQS) / sizeof(KNEX_NOTE_FREQS[0]); ++i) {
    if (strcasecmp(note_name, KNEX_NOTE_FREQS[i].name) == 0) {
      return KNEX_NOTE_FREQS[i].freq;
    }
  }
  return 440.0f;
}

struct MelodyNote {
  const char *note;
  float dur;
};

struct MelodyPreset {
  const char *name;
  const MelodyNote *notes;
  size_t count;
};

static const MelodyNote MEL_LION_FANFARE[] = {{"C4", 0.2f}, {"E4", 0.2f}, {"G4", 0.2f}, {"C5", 0.5f}, {"G4", 0.2f}, {"C5", 0.2f}, {"E5", 0.5f}, {"D5", 0.2f}, {"C5", 0.2f}, {"D5", 0.2f}, {"C5", 0.7f}};
static const MelodyNote MEL_LION_ROAR[] = {{"G3", 0.15f}, {"F3", 0.2f}, {"E3", 0.25f}, {"D3", 0.35f}, {"C3", 0.45f}};
static const MelodyNote MEL_FANFARE[] = {{"G4", 0.12f}, {"G4", 0.12f}, {"G4", 0.12f}, {"C5", 0.5f}, {"G4", 0.2f}, {"C5", 0.2f}, {"E5", 0.5f}, {"C5", 0.2f}, {"E5", 0.2f}, {"G5", 0.7f}};
static const MelodyNote MEL_STAR_WARS[] = {{"D4", 0.3f}, {"D4", 0.3f}, {"D4", 0.3f}, {"G4", 0.7f}, {"D5", 0.7f}, {"C5", 0.2f}, {"B4", 0.2f}, {"A4", 0.2f}, {"G5", 0.7f}, {"D5", 0.4f}};
static const MelodyNote MEL_IMPERIAL_MARCH[] = {{"E4", 0.4f}, {"E4", 0.4f}, {"E4", 0.4f}, {"C4", 0.25f}, {"G4", 0.15f}, {"E4", 0.4f}, {"C4", 0.25f}, {"G4", 0.15f}, {"E4", 0.7f}};
static const MelodyNote MEL_TETRIS[] = {{"E5", 0.3f}, {"B4", 0.15f}, {"C5", 0.15f}, {"D5", 0.3f}, {"C5", 0.15f}, {"B4", 0.15f}, {"A4", 0.3f}, {"A4", 0.15f}, {"C5", 0.15f}, {"E5", 0.3f}, {"D5", 0.15f}, {"C5", 0.15f}, {"B4", 0.45f}};
static const MelodyNote MEL_MARIO[] = {{"E5", 0.12f}, {"E5", 0.12f}, {"REST", 0.12f}, {"E5", 0.12f}, {"REST", 0.12f}, {"C5", 0.12f}, {"E5", 0.25f}, {"G5", 0.4f}, {"REST", 0.15f}, {"G4", 0.4f}};
static const MelodyNote MEL_PACMAN[] = {{"B4", 0.12f}, {"B5", 0.12f}, {"F#5", 0.12f}, {"D#5", 0.12f}, {"B5", 0.18f}, {"F#5", 0.12f}, {"D#5", 0.18f}, {"C5", 0.12f}, {"C6", 0.12f}, {"G5", 0.12f}, {"E5", 0.12f}, {"C6", 0.18f}};
static const MelodyNote MEL_BEETHOVEN[] = {{"E4", 0.25f}, {"E4", 0.25f}, {"F4", 0.25f}, {"G4", 0.25f}, {"G4", 0.25f}, {"F4", 0.25f}, {"E4", 0.25f}, {"D4", 0.25f}, {"C4", 0.25f}, {"C4", 0.25f}, {"D4", 0.25f}, {"E4", 0.25f}, {"E4", 0.35f}, {"D4", 0.12f}, {"D4", 0.5f}};
static const MelodyNote MEL_SIREN[] = {{"C5", 0.2f}, {"G5", 0.2f}, {"C5", 0.2f}, {"G5", 0.2f}, {"C5", 0.2f}, {"G5", 0.2f}};
static const MelodyNote MEL_CHARGE[] = {{"G4", 0.12f}, {"C5", 0.12f}, {"E5", 0.12f}, {"G5", 0.25f}, {"E5", 0.12f}, {"G5", 0.5f}};
static const MelodyNote MEL_OIIA_OIIA[] = {{"E4", 0.12f}, {"E4", 0.12f}, {"E4", 0.12f}, {"F4", 0.2f}, {"E4", 0.2f}, {"D4", 0.2f}, {"D4", 0.2f}, {"E4", 0.12f}, {"E4", 0.12f}, {"E4", 0.12f}, {"F4", 0.2f}, {"E4", 0.4f}};
static const MelodyNote MEL_ZELDA_SECRET[] = {{"G5", 0.11f}, {"F#5", 0.11f}, {"D#5", 0.11f}, {"A4", 0.11f}, {"G#4", 0.11f}, {"E5", 0.11f}, {"G#5", 0.11f}, {"C6", 0.6f}};
static const MelodyNote MEL_MEGALOVANIA[] = {{"D4", 0.12f}, {"D4", 0.12f}, {"D5", 0.12f}, {"A4", 0.24f}, {"G#4", 0.24f}, {"G4", 0.24f}, {"F4", 0.24f}, {"D4", 0.12f}, {"F4", 0.12f}, {"G4", 0.12f}};
static const MelodyNote MEL_PINK_PANTHER[] = {{"D#4", 0.12f}, {"E4", 0.12f}, {"REST", 0.1f}, {"F#4", 0.12f}, {"G4", 0.12f}, {"REST", 0.1f}, {"D#4", 0.12f}, {"E4", 0.12f}, {"F#4", 0.12f}, {"G4", 0.12f}, {"C5", 0.12f}, {"B4", 0.12f}, {"D#4", 0.12f}, {"E4", 0.12f}, {"B4", 0.15f}, {"A#4", 0.6f}};
static const MelodyNote MEL_HAPPY_BIRTHDAY[] = {{"D4", 0.2f}, {"D4", 0.2f}, {"E4", 0.4f}, {"D4", 0.4f}, {"G4", 0.4f}, {"F#4", 0.7f}, {"D4", 0.2f}, {"D4", 0.2f}, {"E4", 0.4f}, {"D4", 0.4f}, {"A4", 0.4f}, {"G4", 0.7f}, {"D4", 0.2f}, {"D4", 0.2f}, {"D5", 0.4f}, {"B4", 0.4f}, {"G4", 0.4f}, {"F#4", 0.4f}, {"E4", 0.4f}, {"C5", 0.2f}, {"C5", 0.2f}, {"B4", 0.4f}, {"G4", 0.4f}, {"A4", 0.4f}, {"G4", 0.7f}};
static const MelodyNote MEL_AXEL_F[] = {{"F#4", 0.12f}, {"A4", 0.24f}, {"F#4", 0.12f}, {"F#4", 0.12f}, {"B4", 0.12f}, {"F#4", 0.12f}, {"E4", 0.12f}, {"F#4", 0.12f}, {"C#5", 0.24f}, {"F#4", 0.12f}, {"F#4", 0.12f}, {"D5", 0.12f}, {"C#5", 0.12f}, {"A4", 0.12f}, {"F#4", 0.12f}, {"C#5", 0.12f}, {"F#5", 0.12f}, {"F#4", 0.12f}, {"E4", 0.12f}, {"E4", 0.12f}, {"C#4", 0.12f}, {"G#4", 0.12f}, {"F#4", 0.5f}};

#define MEL_ENTRY(n, arr) { n, arr, sizeof(arr) / sizeof(arr[0]) }
static const MelodyPreset KNEX_MELODY_PRESETS[] = {
  MEL_ENTRY("lion_fanfare", MEL_LION_FANFARE),
  MEL_ENTRY("lion_roar", MEL_LION_ROAR),
  MEL_ENTRY("fanfare", MEL_FANFARE),
  MEL_ENTRY("star_wars", MEL_STAR_WARS),
  MEL_ENTRY("imperial_march", MEL_IMPERIAL_MARCH),
  MEL_ENTRY("tetris", MEL_TETRIS),
  MEL_ENTRY("mario", MEL_MARIO),
  MEL_ENTRY("pacman", MEL_PACMAN),
  MEL_ENTRY("beethoven", MEL_BEETHOVEN),
  MEL_ENTRY("siren", MEL_SIREN),
  MEL_ENTRY("charge", MEL_CHARGE),
  MEL_ENTRY("oiia_oiia", MEL_OIIA_OIIA),
  MEL_ENTRY("zelda_secret", MEL_ZELDA_SECRET),
  MEL_ENTRY("megalovania", MEL_MEGALOVANIA),
  MEL_ENTRY("pink_panther", MEL_PINK_PANTHER),
  MEL_ENTRY("happy_birthday", MEL_HAPPY_BIRTHDAY),
  MEL_ENTRY("axel_f", MEL_AXEL_F),
};
#undef MEL_ENTRY

static const MelodyPreset *lookup_melody_preset(const char *name) {
  for (size_t i = 0; i < sizeof(KNEX_MELODY_PRESETS) / sizeof(KNEX_MELODY_PRESETS[0]); ++i) {
    if (strcasecmp(name, KNEX_MELODY_PRESETS[i].name) == 0) {
      return &KNEX_MELODY_PRESETS[i];
    }
  }
  return &KNEX_MELODY_PRESETS[0];
}

static size_t synthesize_segment_pcm(
  float start_freq,
  float end_freq,
  float duration_sec,
  char waveform_char,
  uint32_t sample_rate,
  int16_t *out_pcm,
  size_t max_samples
) {
  size_t num_samples = static_cast<size_t>(lroundf(duration_sec * static_cast<float>(sample_rate)));
  if (num_samples < 64) num_samples = 64;
  size_t cap = min(static_cast<size_t>(sample_rate * 6), max_samples);
  if (num_samples > cap) num_samples = cap;

  size_t fade_samples = min(static_cast<size_t>(80), num_samples / 6);
  float phase = 0.0f;
  const float two_pi = 6.283185307179586f;
  uint32_t lfsr = 0xACE1u;

  for (size_t i = 0; i < num_samples; ++i) {
    float t = (num_samples > 1) ? static_cast<float>(i) / static_cast<float>(num_samples - 1) : 0.0f;
    float freq = start_freq + (end_freq - start_freq) * t;
    if (freq <= 0.0f) {
      out_pcm[i] = 0;
      continue;
    }
    phase += (two_pi * freq) / static_cast<float>(sample_rate);
    if (phase > 1000.0f * two_pi) phase = fmodf(phase, two_pi);

    float raw;
    if (waveform_char == 's') {
      raw = sinf(phase);
    } else if (waveform_char == 'w') {
      float cyc = fmodf(phase / two_pi, 1.0f);
      raw = 2.0f * cyc - 1.0f;
    } else if (waveform_char == 't') {
      float cyc = fmodf(phase / two_pi, 1.0f);
      raw = 1.0f - 4.0f * fabsf(roundf(cyc - 0.25f) - (cyc - 0.25f));
    } else if (waveform_char == 'n') {
      lfsr = (lfsr >> 1) ^ (-(lfsr & 1u) & 0xB400u);
      raw = (static_cast<float>(lfsr & 0xFFFFu) / 32768.0f) - 1.0f;
    } else {
      raw = (sinf(phase) >= 0.0f) ? 0.75f : -0.75f;
    }

    float env = 1.0f;
    if (fade_samples > 0) {
      if (i < fade_samples) env = static_cast<float>(i) / static_cast<float>(fade_samples);
      else if (i >= num_samples - fade_samples) env = static_cast<float>(num_samples - 1 - i) / static_cast<float>(fade_samples);
    }
    long s = lroundf(raw * env * 18000.0f);
    if (s > 32767) s = 32767;
    else if (s < -32768) s = -32768;
    out_pcm[i] = static_cast<int16_t>(s);
  }
  return num_samples;
}

typedef bool (*KnexSendOutFn)(const uint8_t *report64);
typedef bool (*KnexWaitAckFn)(uint32_t timeout_ms);

static bool knex_send_padded_cmd(KnexSendOutFn send_fn, const uint8_t *prefix, size_t prefix_len) {
  uint8_t pkt[64];
  memset(pkt, 0, sizeof(pkt));
  memcpy(pkt, prefix, min(prefix_len, sizeof(pkt)));
  return send_fn(pkt);
}

static bool knex_send_cmd_ack(
  KnexSendOutFn send_fn,
  KnexWaitAckFn wait_ack_fn,
  const uint8_t *prefix,
  size_t prefix_len
) {
  uint8_t pkt[64];
  memset(pkt, 0, sizeof(pkt));
  memcpy(pkt, prefix, min(prefix_len, sizeof(pkt)));
  if (!send_fn(pkt)) return false;
  return wait_ack_fn(2000);
}

static bool esp32_stage_audio_offload(
  int slot,
  uint32_t sample_rate,
  const String &specs_str,
  KnexSendOutFn send_fn,
  KnexWaitAckFn wait_ack_fn,
  uint32_t *out_sound_length,
  uint32_t *out_sound_checksum,
  String &out_error
) {
  if (slot != 255 && (slot < 0 || slot > 9)) {
    out_error = "invalid_slot";
    return false;
  }
  if (isd2130_sr_code(sample_rate) < 0) {
    out_error = "invalid_sample_rate";
    return false;
  }

  uint8_t *sound_area = static_cast<uint8_t *>(knex_ps_alloc(KNEX_SOUND_AREA_CAPACITY));
  int16_t *pcm_buf = static_cast<int16_t *>(knex_ps_alloc(KNEX_MAX_PCM_SAMPLES * sizeof(int16_t)));
  if (!sound_area || !pcm_buf) {
    if (sound_area) free(sound_area);
    if (pcm_buf) free(pcm_buf);
    out_error = "psram_alloc_failed";
    return false;
  }
  memset(sound_area, 0, KNEX_SOUND_AREA_CAPACITY);

  // Count specs first so we know payloadStart = 34 + num_sounds * 6
  size_t num_sounds = 0;
  int start = 0;
  while (start <= specs_str.length()) {
    int bar = specs_str.indexOf('|', start);
    String token = (bar >= 0) ? specs_str.substring(start, bar) : specs_str.substring(start);
    token.trim();
    if (token.length() > 0) num_sounds++;
    if (bar < 0) break;
    start = bar + 1;
  }

  if (num_sounds == 0 || num_sounds > KNEX_MAX_OFFLOAD_SOUNDS) {
    free(sound_area);
    free(pcm_buf);
    out_error = "invalid_sound_count";
    return false;
  }

  size_t payload_start = 34 + num_sounds * 6;
  size_t payload_offset = payload_start;

  // Header
  sound_area[0] = 0xCF;
  sound_area[1] = 0xFF;
  sound_area[2] = 0xFF;
  sound_area[3] = 0x00;
  sound_area[4] = 0x00;
  memset(sound_area + 5, 0xFF, 18);

  size_t sound_idx = 0;
  start = 0;
  while (start <= specs_str.length()) {
    int bar = specs_str.indexOf('|', start);
    String token = (bar >= 0) ? specs_str.substring(start, bar) : specs_str.substring(start);
    token.trim();
    if (token.length() > 0) {
      size_t total_pcm = 0;

      if (token.startsWith("M:")) {
        String mel_name = token.substring(2);
        const MelodyPreset *preset = lookup_melody_preset(mel_name.c_str());
        for (size_t ni = 0; ni < preset->count; ++ni) {
          if (total_pcm + 64 > KNEX_MAX_PCM_SAMPLES) break;
          float freq = lookup_note_freq(preset->notes[ni].note);
          float dur = max(0.05f, preset->notes[ni].dur);
          total_pcm += synthesize_segment_pcm(
            freq, freq, dur, 'q', sample_rate,
            pcm_buf + total_pcm, KNEX_MAX_PCM_SAMPLES - total_pcm
          );
        }
      } else if (token.startsWith("N:")) {
        int c1 = token.indexOf(':', 2);
        if (c1 > 2) {
          float freq = token.substring(2, c1).toFloat() / 100.0f;
          float dur = max(0.05f, token.substring(c1 + 1).toFloat() / 1000.0f);
          total_pcm = synthesize_segment_pcm(freq, freq, dur, 'q', sample_rate, pcm_buf, KNEX_MAX_PCM_SAMPLES);
        }
      } else if (token.startsWith("S:")) {
        int c1 = token.indexOf(':', 2);
        int c2 = (c1 > 0) ? token.indexOf(':', c1 + 1) : -1;
        int c3 = (c2 > 0) ? token.indexOf(':', c2 + 1) : -1;
        if (c1 > 2 && c2 > c1 && c3 > c2) {
          float sf = token.substring(2, c1).toFloat() / 100.0f;
          float ef = token.substring(c1 + 1, c2).toFloat() / 100.0f;
          float dur = max(0.05f, token.substring(c2 + 1, c3).toFloat() / 1000.0f);
          char wf = token.charAt(c3 + 1);
          total_pcm = synthesize_segment_pcm(sf, ef, dur, wf, sample_rate, pcm_buf, KNEX_MAX_PCM_SAMPLES);
        }
      } else if (token.startsWith("P:")) {
        String pairs = token.substring(2);
        int p_start = 0;
        while (p_start <= pairs.length()) {
          if (total_pcm + 64 > KNEX_MAX_PCM_SAMPLES) break;
          int semi = pairs.indexOf(';', p_start);
          String pair = (semi >= 0) ? pairs.substring(p_start, semi) : pairs.substring(p_start);
          int comma = pair.indexOf(',');
          if (comma > 0) {
            float freq = pair.substring(0, comma).toFloat();
            float dur = max(0.05f, pair.substring(comma + 1).toFloat() / 1000.0f);
            total_pcm += synthesize_segment_pcm(
              freq, freq, dur, 'q', sample_rate,
              pcm_buf + total_pcm, KNEX_MAX_PCM_SAMPLES - total_pcm
            );
          }
          if (semi < 0) break;
          p_start = semi + 1;
        }
      } else {
        free(sound_area);
        free(pcm_buf);
        out_error = "unknown_sound_spec";
        return false;
      }

      if (payload_offset >= KNEX_SOUND_AREA_CAPACITY) {
        free(sound_area);
        free(pcm_buf);
        out_error = "sound_area_overflow";
        return false;
      }

      size_t enc_len = isd2130_encode_fast(
        pcm_buf, total_pcm, sample_rate,
        sound_area + payload_offset,
        KNEX_SOUND_AREA_CAPACITY - payload_offset
      );
      if (enc_len == 0) {
        free(sound_area);
        free(pcm_buf);
        out_error = "adpcm_encode_failed";
        return false;
      }

      size_t entry_off = 23 + sound_idx * 6;
      uint32_t s_off = static_cast<uint32_t>(payload_offset);
      uint32_t e_off = static_cast<uint32_t>(payload_offset + enc_len - 1);
      sound_area[entry_off + 0] = s_off & 0xFF;
      sound_area[entry_off + 1] = (s_off >> 8) & 0xFF;
      sound_area[entry_off + 2] = (s_off >> 16) & 0xFF;
      sound_area[entry_off + 3] = e_off & 0xFF;
      sound_area[entry_off + 4] = (e_off >> 8) & 0xFF;
      sound_area[entry_off + 5] = (e_off >> 16) & 0xFF;

      payload_offset += enc_len;
      sound_idx++;
    }
    if (bar < 0) break;
    start = bar + 1;
  }

  free(pcm_buf);
  pcm_buf = nullptr;

  size_t usable_length = payload_offset;
  size_t trailer_off = 23 + num_sounds * 6;
  memset(sound_area + trailer_off, 0xFF, 6);
  sound_area[trailer_off + 6] = static_cast<uint8_t>((num_sounds >> 8) & 0xFF);
  sound_area[trailer_off + 7] = static_cast<uint8_t>(num_sounds & 0xFF);

  // soundChecksum matches packages.py / protocol-knex.js (24-bit sum BEFORE trailer checksum bytes)
  uint32_t sound_checksum24 = 0;
  for (size_t i = 0; i < KNEX_SOUND_AREA_CAPACITY; ++i) {
    sound_checksum24 = (sound_checksum24 + sound_area[i]) & 0xFFFFFF;
  }
  sound_area[trailer_off + 8] = static_cast<uint8_t>((sound_checksum24 >> 16) & 0xFF);
  sound_area[trailer_off + 9] = static_cast<uint8_t>((sound_checksum24 >> 8) & 0xFF);
  sound_area[trailer_off + 10] = static_cast<uint8_t>(sound_checksum24 & 0xFF);

  // Stream over USB-OTG HID to K'NEX Control Box
  size_t padded_len = ((usable_length + 255) / 256) * 256;
  if (padded_len > KNEX_SOUND_AREA_CAPACITY) {
    free(sound_area);
    out_error = "sound_area_overflow";
    return false;
  }

  bool tx_ok = true;
  if (slot == 255) {
    uint32_t byte_sum = 0;
    for (size_t i = 0; i < usable_length; ++i) {
      byte_sum += sound_area[i];
    }

    const uint8_t me_start[3] = {0x4D, 0x45, 0x00};
    if (!knex_send_cmd_ack(send_fn, wait_ack_fn, me_start, 3)) {
      tx_ok = false;
      out_error = "me_start_ack_timeout";
    }

    for (size_t off = 0; tx_ok && off < padded_len; off += 256) {
      const uint8_t me_chunk[6] = {
        0x4D, 0x45, 0x01,
        static_cast<uint8_t>((off >> 16) & 0xFF),
        static_cast<uint8_t>((off >> 8) & 0xFF),
        static_cast<uint8_t>(off & 0xFF)
      };
      if (!knex_send_padded_cmd(send_fn, me_chunk, 6) ||
          !send_fn(sound_area + off) ||
          !send_fn(sound_area + off + 64) ||
          !send_fn(sound_area + off + 128) ||
          !send_fn(sound_area + off + 192) ||
          !wait_ack_fn(2000)) {
        tx_ok = false;
        out_error = "me_chunk_ack_timeout";
        break;
      }
    }

    if (tx_ok) {
      const uint8_t me_fin[10] = {
        0x4D, 0x45, 0x02,
        static_cast<uint8_t>((usable_length >> 16) & 0xFF),
        static_cast<uint8_t>((usable_length >> 8) & 0xFF),
        static_cast<uint8_t>(usable_length & 0xFF),
        static_cast<uint8_t>((byte_sum >> 24) & 0xFF),
        static_cast<uint8_t>((byte_sum >> 16) & 0xFF),
        static_cast<uint8_t>((byte_sum >> 8) & 0xFF),
        static_cast<uint8_t>(byte_sum & 0xFF)
      };
      if (!knex_send_cmd_ack(send_fn, wait_ack_fn, me_fin, 10)) {
        tx_ok = false;
        out_error = "me_finalize_ack_timeout";
      }
    }
  } else {
    uint8_t s = static_cast<uint8_t>(slot);
    for (size_t off = 0; tx_ok && off < padded_len; off += 256) {
      if ((off % 4096) == 0) {
        const uint8_t md_hdr[8] = {
          0x4D, 0x44, 0x00, s, 0x02,
          static_cast<uint8_t>((off >> 16) & 0xFF),
          static_cast<uint8_t>((off >> 8) & 0xFF),
          static_cast<uint8_t>(off & 0xFF)
        };
        if (!knex_send_cmd_ack(send_fn, wait_ack_fn, md_hdr, 8)) {
          tx_ok = false;
          out_error = "md_header_ack_timeout";
          break;
        }
      }
      const uint8_t md_chunk[8] = {
        0x4D, 0x44, 0x02, s, 0x02,
        static_cast<uint8_t>((off >> 16) & 0xFF),
        static_cast<uint8_t>((off >> 8) & 0xFF),
        static_cast<uint8_t>(off & 0xFF)
      };
      if (!knex_send_padded_cmd(send_fn, md_chunk, 8) ||
          !send_fn(sound_area + off) ||
          !send_fn(sound_area + off + 64) ||
          !send_fn(sound_area + off + 128) ||
          !send_fn(sound_area + off + 192) ||
          !wait_ack_fn(2000)) {
        tx_ok = false;
        out_error = "md_chunk_ack_timeout";
        break;
      }
    }
  }

  free(sound_area);
  if (!tx_ok) return false;

  *out_sound_length = static_cast<uint32_t>(usable_length);
  *out_sound_checksum = sound_checksum24;
  return true;
}
