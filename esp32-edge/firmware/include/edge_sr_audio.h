#pragma once

/**
 * K'NEX Flow — ESP-SR (AFE + WakeNet9 + MultiNet6) + INMP441 I2S Offline Voice Pipeline
 *
 * Task E2.4 (esp32-edge side project only).
 *
 * Architecture
 * ------------
 *   INMP441 (GPIO41 BCLK / GPIO42 WS / GPIO2 DIN, L/R tied to GND -> left slot)
 *     -> i2s_std RX channel, 16 kHz, 32-bit mono slot, internal-SRAM DMA descriptors
 *     -> sr_feed_task  (Core 1, prio 5): 32-bit -> 16-bit shift + saturate -> afe->feed()
 *     -> AFE (single mic, AEC/BSS off, LOW_COST, MORE_PSRAM) + WakeNet9 (wn9_hiesp)
 *     -> sr_detect_task (Core 1, prio 4): afe->fetch() + ALWAYS-ON MultiNet6 detect
 *     -> g_sr_event_queue (SrEvent, stop events pushed to FRONT)
 *     -> usb_bridge_task (Core 0, 50 Hz) drains queue -> VoiceIntentController
 *
 * Why MultiNet runs continuously (not only after WakeNet fires):
 *   The safety contract requires an UN-WAKED "stop" / "halt" / "emergency stop"
 *   to E-STOP the K'NEX box. If MultiNet were gated behind WakeNet (Espressif's
 *   default flow), "stop" would be ignored until "Hi ESP" was spoken. Wake gating
 *   for non-stop intents is enforced by VoiceIntentController instead, exactly as
 *   in src/voice-commands.js.
 *
 * Memory / cache-safety rules (Guru Meditation avoidance)
 * -------------------------------------------------------
 *   1. No user ISR callbacks are registered on the I2S channel. All audio code
 *      runs at task level, so no flash/PSRAM-resident code or data is touched
 *      while the cache is disabled during flash writes (NVS/LittleFS). Tasks are
 *      simply suspended for the duration of the flash op.
 *   2. I2S DMA descriptors/buffers are allocated by the driver from internal
 *      DMA-capable SRAM (MALLOC_CAP_INTERNAL | MALLOC_CAP_DMA). Never pass PSRAM.
 *   3. The tiny 32-bit read / 16-bit feed scratch buffers (~3 KB) live in internal
 *      SRAM; AFE ring buffers + WakeNet/MultiNet tensors go to OPI PSRAM via
 *      AFE_MEMORY_ALLOC_MORE_PSRAM. Model weights are mmap'd from the "srmodels"
 *      partition (partitions_edge_16mb.csv @ 0x310000, 4 MB).
 *   4. Task stacks stay in internal SRAM (CONFIG_SPIRAM_ALLOW_STACK_EXTERNAL_MEMORY
 *      is not assumed).
 *   5. After init, free internal heap is checked against EDGE_SR_MIN_INTERNAL_KB
 *      (64 KB). If below, the pipeline is torn down and reported as `sram_low`.
 *
 * esp-sr API versions
 * -------------------
 *   esp-sr 1.x (Arduino-ESP32 3.0/3.1) exposes the AFE_CONFIG_DEFAULT() macro and
 *   the global ESP_AFE_SR_HANDLE. esp-sr 2.x (Arduino-ESP32 3.2+) replaced both with
 *   afe_config_init()/esp_afe_handle_from_config(). We auto-detect via the macro.
 */

#include <cstddef>
#include <cstdint>

#include "edge_pinmap_s3_n16r8.h"

namespace knex_edge {

// ---------------------------------------------------------------------------
// Portable (host-testable) section: command table, sample conversion, events.
// Keep kMultiNetCommands byte-identical to formatMultiNetCommandsCsv() in
// src/voice-commands.js (enforced by tests/sr-audio-parity.test.js).
// ---------------------------------------------------------------------------

struct SrCommandEntry {
  int id;
  const char *phrase;
};

inline constexpr SrCommandEntry kMultiNetCommands[] = {
  {1, "go"},
  {2, "forward"},
  {3, "move forward"},
  {4, "reverse"},
  {5, "move back"},
  {6, "turn left"},
  {7, "turn right"},
  {8, "faster"},
  {9, "speed up"},
  {10, "slower"},
  {11, "slow down"},
  {12, "stop"},
  {13, "halt"},
  {14, "emergency stop"},
  {15, "beacon green"},
  {16, "beacon yellow"},
  {17, "beacon red"},
  {18, "beacon off"},
};

inline constexpr size_t kMultiNetCommandCount =
    sizeof(kMultiNetCommands) / sizeof(kMultiNetCommands[0]);

static_assert(kMultiNetCommandCount == 18, "MultiNet command table must stay at 18 entries");

constexpr uint32_t EDGE_SR_SAMPLE_RATE_HZ = 16000;
constexpr uint32_t EDGE_SR_MIN_INTERNAL_KB = 64;
// MultiNet internal detection floor. Kept BELOW stop_min_confidence (0.45) so the
// VoiceIntentController — not MultiNet — owns the confidence policy.
constexpr float EDGE_SR_MN_DET_THRESHOLD = 0.40f;
constexpr int EDGE_SR_MN_TIMEOUT_MS = 6000;

#ifndef EDGE_SR_I2S_SHIFT
// INMP441 emits 24-bit MSB-aligned samples in a 32-bit slot. >>16 is unity gain;
// >>14 adds +12 dB for a desk-distance classroom mic. Saturated, never wrapped.
#define EDGE_SR_I2S_SHIFT 14
#endif

inline int16_t inmp441_slot_to_pcm16(int32_t slot) {
  const int32_t v = slot >> EDGE_SR_I2S_SHIFT;
  if (v > 32767) return 32767;
  if (v < -32768) return -32768;
  return static_cast<int16_t>(v);
}

enum class SrEventType : uint8_t {
  WakeWord = 1,
  Command = 2,
};

struct SrEvent {
  SrEventType type;
  int16_t command_id;   // MultiNet command id (1..18), 0 for WakeWord
  float confidence;     // MultiNet prob[0]
  uint32_t detected_ms; // millis() when detected on Core 1 (for stop-latency telemetry)
};

inline bool sr_command_is_stop(int command_id) {
  return command_id == 12 || command_id == 13 || command_id == 14;
}

enum class SrState : uint8_t {
  Disabled = 0,
  Ok,
  ModelMissing,
  I2sFailed,
  AfeFailed,
  MultiNetFailed,
  SramLow,
};

inline const char *sr_state_name(SrState s) {
  switch (s) {
    case SrState::Disabled: return "disabled";
    case SrState::Ok: return "ok";
    case SrState::ModelMissing: return "model_missing";
    case SrState::I2sFailed: return "i2s_failed";
    case SrState::AfeFailed: return "afe_failed";
    case SrState::MultiNetFailed: return "mn_failed";
    case SrState::SramLow: return "sram_low";
  }
  return "unknown";
}

} // namespace knex_edge

// ---------------------------------------------------------------------------
// Target-only section (ESP32-S3 + esp-sr). Compiled only when enabled.
// ---------------------------------------------------------------------------
#if defined(ESP_PLATFORM) && defined(EDGE_ENABLE_ESP_SR) && EDGE_ENABLE_ESP_SR

#include <Arduino.h>
#include <atomic>
#include <cstdio>
#include <cstring>

#include <driver/i2s_std.h>
#include <esp_heap_caps.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/task.h>

#include "esp_afe_sr_iface.h"
#include "esp_afe_sr_models.h"
#include "esp_mn_iface.h"
#include "esp_mn_models.h"
#include "esp_mn_speech_commands.h"
#include "model_path.h"

#if defined(AFE_CONFIG_DEFAULT)
#define EDGE_ESP_SR_API_V1 1
#else
#define EDGE_ESP_SR_API_V1 0
#include "esp_afe_config.h"
#endif

namespace knex_edge {

constexpr UBaseType_t SR_FEED_TASK_PRIORITY = 5;
constexpr UBaseType_t SR_DETECT_TASK_PRIORITY = 4; // above vision_worker (3) on Core 1
constexpr BaseType_t SR_TASK_CORE = 1;              // keep Core 0 for EspUsbHost + Wi-Fi
constexpr uint32_t SR_FEED_STACK_BYTES = 4096;
constexpr uint32_t SR_DETECT_STACK_BYTES = 8192;
constexpr UBaseType_t SR_EVENT_QUEUE_LEN = 8;

struct SrTelemetry {
  std::atomic<uint32_t> wake_count{0};
  std::atomic<uint32_t> command_count{0};
  std::atomic<int32_t> last_command_id{0};
  std::atomic<float> last_confidence{0.0f};
  std::atomic<uint32_t> max_stop_latency_ms{0}; // Core1 detect -> Core0 HID 'CB' dispatch
  std::atomic<uint32_t> i2s_read_errors{0};
  std::atomic<uint32_t> event_drops{0};
};

class EdgeSrAudio {
public:
  SrState begin(QueueHandle_t event_queue) {
    event_queue_ = event_queue;
    if (event_queue_ == nullptr) return fail(SrState::AfeFailed);

    // 1. Load models from the "srmodels" partition (mmap'd, weights stay in flash).
    models_ = esp_srmodel_init("srmodels");
    if (models_ == nullptr) return fail(SrState::ModelMissing);

    char *wn_name = esp_srmodel_filter(models_, ESP_WN_PREFIX, "hiesp");
    char *mn_name = esp_srmodel_filter(models_, ESP_MN_PREFIX, ESP_MN_ENGLISH);
    if (wn_name == nullptr || mn_name == nullptr) return fail(SrState::ModelMissing);
    // mn5 English needs phoneme strings; this pipeline uses grapheme phrases (mn6/mn7).
    if (std::strstr(mn_name, "mn5") != nullptr) return fail(SrState::ModelMissing);

    // 2. I2S RX before AFE so a wiring fault is reported precisely.
    if (!init_i2s()) return fail(SrState::I2sFailed);

    // 3. AFE (single INMP441, no reference channel).
    if (!init_afe(wn_name)) return fail(SrState::AfeFailed);

    // 4. MultiNet + command table.
    if (!init_multinet(mn_name)) return fail(SrState::MultiNetFailed);

    // 5. Scratch buffers (internal SRAM, small).
    feed_chunk_ = static_cast<size_t>(afe_handle_->get_feed_chunksize(afe_data_));
    // Single INMP441, no AEC reference: input format "M" => exactly 1 feed channel.
    // (get_channel_num/get_total_channel_num/get_feed_channel_num differ across esp-sr
    //  1.x/2.x, so we rely on the config instead of querying.)
    feed_channels_ = 1;
    raw_buf_ = static_cast<int32_t *>(heap_caps_malloc(
        feed_chunk_ * sizeof(int32_t), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT));
    pcm_buf_ = static_cast<int16_t *>(heap_caps_malloc(
        feed_chunk_ * feed_channels_ * sizeof(int16_t), MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT));
    if (raw_buf_ == nullptr || pcm_buf_ == nullptr) return fail(SrState::SramLow);

    // 6. Headroom gate BEFORE starting tasks (task stacks ~12 KB more).
    const size_t stacks = SR_FEED_STACK_BYTES + SR_DETECT_STACK_BYTES;
    const size_t free_internal = heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    if (free_internal < (EDGE_SR_MIN_INTERNAL_KB * 1024u) + stacks) {
      return fail(SrState::SramLow);
    }

    running_.store(true, std::memory_order_release);
    if (xTaskCreatePinnedToCore(&EdgeSrAudio::feed_entry, "sr_feed", SR_FEED_STACK_BYTES,
                                this, SR_FEED_TASK_PRIORITY, &feed_task_, SR_TASK_CORE) != pdPASS ||
        xTaskCreatePinnedToCore(&EdgeSrAudio::detect_entry, "sr_detect", SR_DETECT_STACK_BYTES,
                                this, SR_DETECT_TASK_PRIORITY, &detect_task_, SR_TASK_CORE) != pdPASS) {
      return fail(SrState::SramLow);
    }

    state_ = SrState::Ok;
    return state_;
  }

  SrState state() const { return state_; }
  SrTelemetry &telemetry() { return telemetry_; }

  // Called on Core 0 after dispatching 'CB' for a voice stop event.
  void record_stop_latency(uint32_t detected_ms, uint32_t now_ms) {
    const uint32_t lat = now_ms - detected_ms;
    uint32_t prev = telemetry_.max_stop_latency_ms.load(std::memory_order_relaxed);
    while (lat > prev &&
           !telemetry_.max_stop_latency_ms.compare_exchange_weak(prev, lat, std::memory_order_relaxed)) {
    }
  }

  // "SRSTAT state=ok wake=3 cmds=9 last_id=12 last_conf=0.71 stop_lat_ms=18 sram_min_kb=92 i2s_err=0 drops=0\n"
  int format_status_line(char *buf, size_t cap) const {
    const uint32_t sram_min_kb = static_cast<uint32_t>(
        heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT) / 1024u);
    return std::snprintf(
        buf, cap,
        "SRSTAT state=%s wake=%lu cmds=%lu last_id=%ld last_conf=%.2f stop_lat_ms=%lu "
        "sram_min_kb=%lu i2s_err=%lu drops=%lu\n",
        sr_state_name(state_),
        static_cast<unsigned long>(telemetry_.wake_count.load(std::memory_order_relaxed)),
        static_cast<unsigned long>(telemetry_.command_count.load(std::memory_order_relaxed)),
        static_cast<long>(telemetry_.last_command_id.load(std::memory_order_relaxed)),
        static_cast<double>(telemetry_.last_confidence.load(std::memory_order_relaxed)),
        static_cast<unsigned long>(telemetry_.max_stop_latency_ms.load(std::memory_order_relaxed)),
        static_cast<unsigned long>(sram_min_kb),
        static_cast<unsigned long>(telemetry_.i2s_read_errors.load(std::memory_order_relaxed)),
        static_cast<unsigned long>(telemetry_.event_drops.load(std::memory_order_relaxed)));
  }

private:
  SrState fail(SrState s) {
    teardown();
    state_ = s;
    return s;
  }

  void teardown() {
    running_.store(false, std::memory_order_release);
    if (feed_task_) { vTaskDelete(feed_task_); feed_task_ = nullptr; }
    if (detect_task_) { vTaskDelete(detect_task_); detect_task_ = nullptr; }
    if (mn_data_ && multinet_) { multinet_->destroy(mn_data_); mn_data_ = nullptr; }
    if (afe_data_ && afe_handle_) { afe_handle_->destroy(afe_data_); afe_data_ = nullptr; }
    if (rx_chan_) {
      (void)i2s_channel_disable(rx_chan_);
      (void)i2s_del_channel(rx_chan_);
      rx_chan_ = nullptr;
    }
    if (raw_buf_) { heap_caps_free(raw_buf_); raw_buf_ = nullptr; }
    if (pcm_buf_) { heap_caps_free(pcm_buf_); pcm_buf_ = nullptr; }
  }

  bool init_i2s() {
    i2s_chan_config_t chan_cfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
    chan_cfg.dma_desc_num = 6;
    chan_cfg.dma_frame_num = 256; // 6 x 256 x 4 B = 6 KB internal DMA SRAM
    if (i2s_new_channel(&chan_cfg, nullptr, &rx_chan_) != ESP_OK) return false;

    i2s_std_config_t std_cfg = {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(EDGE_SR_SAMPLE_RATE_HZ),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO),
        .gpio_cfg = {
            .mclk = I2S_GPIO_UNUSED,
            .bclk = static_cast<gpio_num_t>(PIN_I2S_BCLK),
            .ws = static_cast<gpio_num_t>(PIN_I2S_WS),
            .dout = I2S_GPIO_UNUSED,
            .din = static_cast<gpio_num_t>(PIN_I2S_DIN),
            .invert_flags = {.mclk_inv = false, .bclk_inv = false, .ws_inv = false},
        },
    };
    std_cfg.slot_cfg.slot_mask = I2S_STD_SLOT_LEFT; // INMP441 L/R pin -> GND

    if (i2s_channel_init_std_mode(rx_chan_, &std_cfg) != ESP_OK) return false;
    return i2s_channel_enable(rx_chan_) == ESP_OK;
  }

  bool init_afe(char *wn_name) {
#if EDGE_ESP_SR_API_V1
    afe_config_t cfg = AFE_CONFIG_DEFAULT();
    cfg.aec_init = false;
    cfg.se_init = false;            // BSS beamforming needs >= 2 mics
    cfg.vad_init = true;
    cfg.wakenet_init = true;
    cfg.voice_communication_init = false;
    cfg.wakenet_model_name = wn_name;
    cfg.wakenet_mode = DET_MODE_90;
    cfg.afe_mode = SR_MODE_LOW_COST;
    cfg.afe_perferred_core = SR_TASK_CORE;
    cfg.afe_perferred_priority = SR_DETECT_TASK_PRIORITY;
    cfg.memory_alloc_mode = AFE_MEMORY_ALLOC_MORE_PSRAM;
    cfg.pcm_config.total_ch_num = 1;
    cfg.pcm_config.mic_num = 1;
    cfg.pcm_config.ref_num = 0;
    cfg.pcm_config.sample_rate = EDGE_SR_SAMPLE_RATE_HZ;
    afe_handle_ = &ESP_AFE_SR_HANDLE;
    afe_data_ = afe_handle_->create_from_config(&cfg);
#else
    (void)wn_name; // afe_config_init() picks the WakeNet model from models_
    afe_config_t *cfg = afe_config_init("M", models_, AFE_TYPE_SR, AFE_MODE_LOW_COST);
    if (cfg == nullptr) return false;
    cfg->aec_init = false;
    cfg->memory_alloc_mode = AFE_MEMORY_ALLOC_MORE_PSRAM;
    cfg->afe_perferred_core = SR_TASK_CORE;
    cfg->afe_perferred_priority = SR_DETECT_TASK_PRIORITY;
    afe_handle_ = esp_afe_handle_from_config(cfg);
    afe_data_ = afe_handle_ ? afe_handle_->create_from_config(cfg) : nullptr;
    afe_config_free(cfg);
#endif
    return afe_handle_ != nullptr && afe_data_ != nullptr;
  }

  bool init_multinet(char *mn_name) {
    multinet_ = esp_mn_handle_from_name(mn_name);
    if (multinet_ == nullptr) return false;
    mn_data_ = multinet_->create(mn_name, EDGE_SR_MN_TIMEOUT_MS);
    if (mn_data_ == nullptr) return false;

    // MultiNet and AFE must agree on chunk size (512 samples / 32 ms at 16 kHz).
    if (multinet_->get_samp_chunksize(mn_data_) != afe_handle_->get_fetch_chunksize(afe_data_)) {
      return false;
    }

#if EDGE_ESP_SR_API_V1
    esp_mn_commands_clear();
#else
    esp_mn_commands_alloc(multinet_, mn_data_);
#endif
    for (size_t i = 0; i < kMultiNetCommandCount; ++i) {
      if (esp_mn_commands_add(kMultiNetCommands[i].id, kMultiNetCommands[i].phrase) != ESP_OK) {
        return false;
      }
    }
    esp_mn_error_t *err = esp_mn_commands_update();
    if (err != nullptr && err->num > 0) return false;

    multinet_->set_det_threshold(mn_data_, EDGE_SR_MN_DET_THRESHOLD);
    return true;
  }

  void push_event(const SrEvent &ev) {
    const bool stop = ev.type == SrEventType::Command && sr_command_is_stop(ev.command_id);
    BaseType_t ok = stop ? xQueueSendToFront(event_queue_, &ev, 0)
                         : xQueueSendToBack(event_queue_, &ev, 0);
    if (ok != pdTRUE) {
      telemetry_.event_drops.fetch_add(1, std::memory_order_relaxed);
      if (stop) {
        // Never lose a stop: evict the oldest (back) item and retry at front.
        SrEvent dropped{};
        (void)xQueueReceive(event_queue_, &dropped, 0);
        (void)xQueueSendToFront(event_queue_, &ev, 0);
      }
    }
  }

  static void feed_entry(void *arg) { static_cast<EdgeSrAudio *>(arg)->feed_loop(); }
  static void detect_entry(void *arg) { static_cast<EdgeSrAudio *>(arg)->detect_loop(); }

  void feed_loop() {
    const size_t want_bytes = feed_chunk_ * sizeof(int32_t);
    while (running_.load(std::memory_order_acquire)) {
      size_t got = 0;
      const esp_err_t r = i2s_channel_read(rx_chan_, raw_buf_, want_bytes, &got, pdMS_TO_TICKS(100));
      if (r != ESP_OK || got != want_bytes) {
        telemetry_.i2s_read_errors.fetch_add(1, std::memory_order_relaxed);
        continue;
      }
      for (size_t i = 0; i < feed_chunk_; ++i) {
        const int16_t s = inmp441_slot_to_pcm16(raw_buf_[i]);
        for (size_t c = 0; c < feed_channels_; ++c) {
          pcm_buf_[i * feed_channels_ + c] = s;
        }
      }
      afe_handle_->feed(afe_data_, pcm_buf_);
    }
    vTaskDelete(nullptr);
  }

  void detect_loop() {
    while (running_.load(std::memory_order_acquire)) {
      afe_fetch_result_t *res = afe_handle_->fetch(afe_data_);
      if (res == nullptr || res->ret_value == ESP_FAIL) continue;

      if (res->wakeup_state == WAKENET_DETECTED) {
        telemetry_.wake_count.fetch_add(1, std::memory_order_relaxed);
        multinet_->clean(mn_data_);
        push_event(SrEvent{SrEventType::WakeWord, 0, 1.0f, millis()});
        continue;
      }

      // Always-on MultiNet so un-waked "stop" works (see header comment).
      const esp_mn_state_t mn_state = multinet_->detect(mn_data_, res->data);
      if (mn_state == ESP_MN_STATE_DETECTED) {
        esp_mn_results_t *mr = multinet_->get_results(mn_data_);
        if (mr != nullptr && mr->num > 0) {
          const int id = mr->command_id[0];
          const float prob = mr->prob[0];
          telemetry_.command_count.fetch_add(1, std::memory_order_relaxed);
          telemetry_.last_command_id.store(id, std::memory_order_relaxed);
          telemetry_.last_confidence.store(prob, std::memory_order_relaxed);
          push_event(SrEvent{SrEventType::Command, static_cast<int16_t>(id), prob, millis()});
        }
        multinet_->clean(mn_data_);
      } else if (mn_state == ESP_MN_STATE_TIMEOUT) {
        multinet_->clean(mn_data_);
      }
    }
    vTaskDelete(nullptr);
  }

  SrState state_ = SrState::Disabled;
  QueueHandle_t event_queue_ = nullptr;
  srmodel_list_t *models_ = nullptr;
  i2s_chan_handle_t rx_chan_ = nullptr;
  const esp_afe_sr_iface_t *afe_handle_ = nullptr;
  esp_afe_sr_data_t *afe_data_ = nullptr;
  esp_mn_iface_t *multinet_ = nullptr;
  model_iface_data_t *mn_data_ = nullptr;
  size_t feed_chunk_ = 0;
  size_t feed_channels_ = 1;
  int32_t *raw_buf_ = nullptr;
  int16_t *pcm_buf_ = nullptr;
  TaskHandle_t feed_task_ = nullptr;
  TaskHandle_t detect_task_ = nullptr;
  std::atomic<bool> running_{false};
  SrTelemetry telemetry_;
};

} // namespace knex_edge

#endif // ESP_PLATFORM && EDGE_ENABLE_ESP_SR
