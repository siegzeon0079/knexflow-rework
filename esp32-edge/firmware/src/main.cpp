/**
 * K'NEX Flow — ESP32-S3-N16R8 Edge Vision & Offline Voice Co-Processor Reference
 *
 * Dual-core FreeRTOS architecture (Task E1.4):
 *   - Core 0 (usb_bridge_task, priority 5, 20 ms / 50 Hz vTaskDelayUntil):
 *       EspUsbHost (2A3A:03E8 K'NEX Control Box), max_usb_tick_us tracking,
 *       VoiceIntentController deadman lease ticks, non-blocking UART0 ASCII
 *       command handling ('PING', 'STATUS', 'EDGE_ARM', 'EDGE_MODE',
 *       'EDGE_COLOR', 'TX', 'TXN'), immediate 'CB' + zero-'II' disarm stop,
 *       and lock-free/non-blocking consumption of Core 1 VisionDriveResult.
 *   - Core 1 (vision_worker_task, priority 3, 33 ms / ~30 Hz vTaskDelayUntil):
 *       CAMERA_MODEL_ESP32S3_EYE (OV2640/OV3660 QVGA in OPI PSRAM),
 *       native integer RGB565 color-blob / 3-band line-centroid / bounding-box
 *       visual servoing, GPIO48 NeoPixel status, and PSRAM-staged 0x02..0x03
 *       escaped JPEG + DetectionBox frame streaming without starving Core 0.
 *
 * Strict Mutex Lock Hierarchy:
 *   1. g_camera_mutex (Outer): DVP camera framebuffer, PSRAM vision/staging
 *      buffers, and g_last_boxes / g_last_box_count.
 *   2. g_serial_mutex (Inner): UART0 TX writes so 0x02..0x03 binary frames and
 *      ASCII bridge lines ('PONG', 'STATUS ...', 'OK', 'ERR ...', 'RX ...')
 *      never interleave bytes.
 *   Rule: Whenever both are acquired, ALWAYS lock g_camera_mutex -> g_serial_mutex;
 *         NEVER acquire g_camera_mutex while holding g_serial_mutex.
 *         Core 0 NEVER touches g_camera_mutex.
 *         g_drive_mutex is a standalone leaf lock guarding g_latest_drive handoff
 *         and is never nested with g_camera_mutex or g_serial_mutex.
 */

#include <Arduino.h>
#include <esp_heap_caps.h>

#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <type_traits>

#include "edge_bridge_cmds.h"
#include "edge_pinmap_s3_n16r8.h"
#include "edge_serial_frame.h"
#include "edge_vision_core.h"
#include "edge_voice_intent.h"

#ifndef EDGE_ENABLE_ESP_SR
#define EDGE_ENABLE_ESP_SR 0
#endif

#include "edge_sr_audio.h"
#include "edge_mjpeg_server.h"

#ifndef EDGE_ENABLE_CAMERA
#define EDGE_ENABLE_CAMERA 1
#endif

#ifndef EDGE_ENABLE_USB_HOST
#define EDGE_ENABLE_USB_HOST 1
#endif

#ifndef EDGE_ENABLE_WIFI_MJPEG
#define EDGE_ENABLE_WIFI_MJPEG 0
#endif

#if EDGE_ENABLE_WIFI_MJPEG
#include <Network.h>
#include <WiFi.h>
#include <esp_wifi.h>
#endif

#include "edge_ws_server.h"

#if EDGE_ENABLE_CAMERA
#include "esp_camera.h"
#if __has_include("img_converters.h")
#include "img_converters.h"
#define EDGE_HAS_IMG_CONVERTERS 1
#else
#define EDGE_HAS_IMG_CONVERTERS 0
#endif
#endif

#if EDGE_ENABLE_USB_HOST
#include <EspUsbHost.h>
#endif

namespace {

constexpr uint32_t SERIAL_BAUD_RATE = 921600;
constexpr size_t SERIAL_TX_BUF_BYTES = 16384;
constexpr size_t SERIAL_FRAME_STAGE_CAP = 32768;
constexpr uint16_t QVGA_WIDTH = 320;
constexpr uint16_t QVGA_HEIGHT = 240;
constexpr size_t MAX_DETECTION_BOXES = 10;

constexpr UBaseType_t USB_BRIDGE_TASK_PRIORITY = 5;
constexpr BaseType_t USB_BRIDGE_TASK_CORE = 0;
constexpr uint32_t USB_BRIDGE_STACK_BYTES = 6144;
constexpr TickType_t USB_BRIDGE_PERIOD_TICKS = pdMS_TO_TICKS(2); // 500 Hz poll (:81 WS + UART0 RX), 20 ms motor gate

constexpr UBaseType_t VISION_WORKER_TASK_PRIORITY = 3;
constexpr BaseType_t VISION_WORKER_TASK_CORE = 1;
constexpr uint32_t VISION_WORKER_STACK_BYTES = 8192;
constexpr TickType_t VISION_WORKER_PERIOD_TICKS = pdMS_TO_TICKS(33); // ~30 Hz

#if EDGE_ENABLE_USB_HOST
constexpr uint16_t KNEX_VID = 0x2A3A;
constexpr uint16_t KNEX_PID = 0x03E8;
#endif

} // namespace

static void write_status_rgb(uint8_t r, uint8_t g, uint8_t b) {
  rgbLedWrite(knex_edge::PIN_NEOPIXEL, r, g, b);
}

// Mutexes (strict order when nested: g_camera_mutex -> g_serial_mutex; g_drive_mutex is leaf-only)
static SemaphoreHandle_t g_camera_mutex = nullptr;
static SemaphoreHandle_t g_serial_mutex = nullptr;
static SemaphoreHandle_t g_drive_mutex = nullptr;

static TaskHandle_t g_usb_bridge_task_handle = nullptr;
static TaskHandle_t g_vision_worker_task_handle = nullptr;

// Shared atomic control & telemetry state (DRY-RUN disarmed by default)
static std::atomic<bool> g_edge_armed{false};
static std::atomic<knex_edge::EdgeVisionMode> g_vision_mode{knex_edge::EdgeVisionMode::Off};
static std::atomic<knex_edge::TargetColor> g_target_color{knex_edge::TargetColor::Red};
static std::atomic<uint8_t> g_motor_invert_mask{0};
static std::atomic<knex_edge::EdgeTrackBehavior> g_track_behavior{knex_edge::EdgeTrackBehavior::Chase};
static std::atomic<uint32_t> g_max_usb_tick_us{0};
static std::atomic<float> g_vision_fps{0.0f};

// Core 1 owned / g_camera_mutex-guarded vision buffers
static knex_edge::DetectionBox g_last_boxes[MAX_DETECTION_BOXES];
static uint32_t g_last_box_count = 0;
static uint16_t *g_rgb565_scratch = nullptr;
static uint8_t *g_serial_frame_buf = nullptr;

// Core 1 -> Core 0 latest servo target (guarded by standalone leaf g_drive_mutex)
static knex_edge::VisionDriveResult g_latest_drive{};

// Core 0 owned voice lease state machine
static knex_edge::VoiceIntentController g_voice_ctrl;

#if EDGE_ENABLE_ESP_SR
// Core 1 (sr_detect_task) -> Core 0 (usb_bridge_task) voice events; stop events go to FRONT.
static QueueHandle_t g_sr_event_queue = nullptr;
static knex_edge::EdgeSrAudio g_sr_audio;
#endif

#if EDGE_ENABLE_WIFI_MJPEG && EDGE_ENABLE_CAMERA
// Core 1 (priority 2): non-blocking :82 MJPEG HTTP server decoupled via PSRAM latest-frame slot
static knex_edge::EdgeMjpegServer g_mjpeg_server;
#endif

#if EDGE_ENABLE_WIFI_MJPEG
static knex_edge::EdgeWsServer g_ws_server;
static bool g_softap_active = false;
static char g_softap_ssid[32] = {0};

static bool has_saved_sta_ssid() {
  wifi_config_t sta_cfg{};
  return (esp_wifi_get_config(WIFI_IF_STA, &sta_cfg) == ESP_OK) && (sta_cfg.sta.ssid[0] != 0);
}

static bool start_edge_softap() {
  const uint64_t mac = ESP.getEfuseMac();
  const uint16_t suffix = static_cast<uint16_t>((mac >> 32) & 0xFFFFu);
  std::snprintf(g_softap_ssid, sizeof(g_softap_ssid), "KNEXFlow-Edge-%04X", static_cast<unsigned>(suffix));
  WiFi.disconnect(false, false);
  WiFi.mode(WIFI_AP);
  WiFi.setSleep(false);
  WiFi.setTxPower(WIFI_POWER_15dBm);
  const bool ok = WiFi.softAP(g_softap_ssid);
  g_softap_active = ok;
  return ok;
}
#endif

#if EDGE_ENABLE_USB_HOST
namespace detail_usb {
template <typename T, typename = void>
struct has_usb_task_method : std::false_type {};

template <typename T>
struct has_usb_task_method<T, std::void_t<decltype(std::declval<T &>().task())>>
    : std::true_type {};
} // namespace detail_usb

class EdgeUsbHostAdapter : public EspUsbHost {
public:
  template <typename Base = EspUsbHost>
  void task() {
    if constexpr (detail_usb::has_usb_task_method<Base>::value) {
      this->Base::task();
    } else {
      (void)this->Base::ready();
    }
  }
};

static EdgeUsbHostAdapter g_usb;
static std::atomic<bool> g_hid_ready{false};
static std::atomic<uint8_t> g_knex_addr{0};
static std::atomic<bool> g_pending_usb_connect{false};
static std::atomic<bool> g_pending_usb_disconnect{false};
static QueueHandle_t g_hid_rx_queue = nullptr;

static void on_usb_device_connected(const EspUsbHostDeviceInfo &info) {
  if (info.vid == KNEX_VID && info.pid == KNEX_PID) {
    g_knex_addr.store(info.address, std::memory_order_relaxed);
    g_hid_ready.store(true, std::memory_order_release);
    g_pending_usb_connect.store(true, std::memory_order_release);
  }
}

static void on_usb_device_disconnected(const EspUsbHostDeviceInfo &info) {
  const uint8_t tracked_addr = g_knex_addr.load(std::memory_order_relaxed);
  const bool matches_knex = (tracked_addr != 0 && info.address == tracked_addr) ||
      (info.vid == KNEX_VID && info.pid == KNEX_PID);
  if (g_hid_ready.load(std::memory_order_acquire) && matches_knex) {
    g_hid_ready.store(false, std::memory_order_release);
    g_knex_addr.store(0, std::memory_order_relaxed);
    // Failsafe: disarm immediately on USB-OTG hot-unplug so motors stay stopped on reconnect.
    g_edge_armed.store(false, std::memory_order_release);
    g_pending_usb_disconnect.store(true, std::memory_order_release);
  }
}

static void on_usb_hid_input(const EspUsbHostHIDInput &input) {
  if (input.vid != KNEX_VID || input.pid != KNEX_PID) return;
  if (input.data == nullptr || input.length == 0 || g_hid_rx_queue == nullptr) return;

  uint8_t report[knex_edge::KNEX_REPORT_SIZE];
  std::memset(report, 0, sizeof(report));

  const uint8_t *src = input.data;
  size_t copy_len = input.length;
  if (copy_len == knex_edge::KNEX_REPORT_SIZE + 1 && src[0] == 0x00) {
    src += 1;
    copy_len = knex_edge::KNEX_REPORT_SIZE;
  } else if (copy_len > knex_edge::KNEX_REPORT_SIZE) {
    copy_len = knex_edge::KNEX_REPORT_SIZE;
  }
  std::memcpy(report, src, copy_len);

  if (xQueueSend(g_hid_rx_queue, report, 0) != pdTRUE) {
    uint8_t dropped[knex_edge::KNEX_REPORT_SIZE];
    (void)xQueueReceive(g_hid_rx_queue, dropped, 0);
    (void)xQueueSend(g_hid_rx_queue, report, 0);
  }
}

static bool is_usb_hid_ready() {
  return g_hid_ready.load(std::memory_order_acquire);
}

static bool send_knex_hid(const std::array<uint8_t, knex_edge::KNEX_REPORT_SIZE> &report) {
  if (!g_hid_ready.load(std::memory_order_acquire)) return false;
  const uint8_t addr = g_knex_addr.load(std::memory_order_relaxed);
  if (addr != 0) {
    return g_usb.sendHIDVendorOutput(report.data(), report.size(), addr);
  }
  return g_usb.sendHIDVendorOutput(report.data(), report.size());
}
#else
static bool is_usb_hid_ready() {
  return false;
}

static bool send_knex_hid(const std::array<uint8_t, knex_edge::KNEX_REPORT_SIZE> &) {
  return false;
}
#endif

// Standalone g_serial_mutex helper for ASCII lines (never called while holding g_camera_mutex)
static void emit_serial_ascii(const char *data, size_t len) {
  if (data == nullptr || len == 0) return;
  if (g_serial_mutex && xSemaphoreTake(g_serial_mutex, pdMS_TO_TICKS(10)) != pdTRUE) {
    return;
  }
  if (Serial.availableForWrite() >= static_cast<int>(len)) {
    Serial.write(reinterpret_cast<const uint8_t *>(data), len);
  }
  if (g_serial_mutex) {
    xSemaphoreGive(g_serial_mutex);
  }
#if EDGE_ENABLE_WIFI_MJPEG
  g_ws_server.broadcast_text(data, len);
#endif
}

static void emit_serial_cstr(const char *str) {
  if (str == nullptr) return;
  emit_serial_ascii(str, std::strlen(str));
}

static void publish_latest_drive(const knex_edge::VisionDriveResult &drive) {
  if (g_drive_mutex && xSemaphoreTake(g_drive_mutex, pdMS_TO_TICKS(5)) == pdTRUE) {
    g_latest_drive = drive;
    xSemaphoreGive(g_drive_mutex);
  }
}

static bool try_read_latest_drive(knex_edge::VisionDriveResult &out_drive) {
  if (!g_drive_mutex) return false;
  if (xSemaphoreTake(g_drive_mutex, 0) != pdTRUE) {
    return false;
  }
  out_drive = g_latest_drive;
  xSemaphoreGive(g_drive_mutex);
  return true;
}

#if EDGE_ENABLE_CAMERA
// Must be called ONLY while holding g_camera_mutex.
// Acquires g_serial_mutex inside (strictly g_camera_mutex -> g_serial_mutex) only
// when the UART TX ringbuffer can absorb the pre-staged frame without blocking Core 0.
static void stream_staged_vision_frame_locked(const camera_fb_t *fb) {
  if (!fb || !fb->buf || fb->len == 0) return;

  if (g_serial_frame_buf != nullptr) {
    size_t framed_len = 0;
    bool overflow = false;
    knex_edge::emit_vision_serial_frame(
        g_last_boxes,
        g_last_box_count,
        fb->buf,
        fb->len,
        [&](uint8_t b) {
          if (framed_len < SERIAL_FRAME_STAGE_CAP) {
            g_serial_frame_buf[framed_len++] = b;
          } else {
            overflow = true;
          }
        });
    if (overflow || framed_len == 0) return;

    constexpr size_t ASCII_TX_RESERVE_BYTES = 1024u;
    constexpr size_t MAX_PREVIEW_TX_BACKLOG_BYTES = 1024u;
    const size_t required_tx_space = framed_len + ASCII_TX_RESERVE_BYTES;
    const int avail_tx = Serial.availableForWrite();
    const size_t tx_backlog =
        (avail_tx >= 0 && static_cast<size_t>(avail_tx) < SERIAL_TX_BUF_BYTES)
            ? (SERIAL_TX_BUF_BYTES - static_cast<size_t>(avail_tx))
            : 0u;
    if (required_tx_space > SERIAL_TX_BUF_BYTES ||
        avail_tx < static_cast<int>(required_tx_space) ||
        tx_backlog > MAX_PREVIEW_TX_BACKLOG_BYTES) {
      // Previous frame is still draining at 921600 baud; drop preview frame cleanly
      // so neither Core 1 30 Hz vision servoing nor Core 0 50 Hz USB Host / E-STOP stalls.
      return;
    }

    if (g_serial_mutex && xSemaphoreTake(g_serial_mutex, pdMS_TO_TICKS(5)) == pdTRUE) {
      Serial.write(g_serial_frame_buf, framed_len);
      xSemaphoreGive(g_serial_mutex);
    }
    return;
  }

  // Fallback chunked writer if PSRAM frame staging buffer was unavailable
  if (Serial.availableForWrite() < static_cast<int>(fb->len + 512)) {
    return;
  }
  if (g_serial_mutex && xSemaphoreTake(g_serial_mutex, pdMS_TO_TICKS(5)) == pdTRUE) {
    uint8_t chunk[256];
    size_t chunk_len = 0;
    knex_edge::emit_vision_serial_frame(
        g_last_boxes,
        g_last_box_count,
        fb->buf,
        fb->len,
        [&](uint8_t b) {
          chunk[chunk_len++] = b;
          if (chunk_len == sizeof(chunk)) {
            Serial.write(chunk, chunk_len);
            chunk_len = 0;
          }
        });
    if (chunk_len > 0) {
      Serial.write(chunk, chunk_len);
    }
    xSemaphoreGive(g_serial_mutex);
  }
}

// Extracts host-endian RGB565 pixels into g_rgb565_scratch while g_camera_mutex is held.
static const uint16_t *prepare_rgb565_locked(
    const camera_fb_t *fb,
    uint16_t &out_w,
    uint16_t &out_h) {
  if (!fb || !fb->buf || fb->len == 0 || g_rgb565_scratch == nullptr) {
    return nullptr;
  }
  const uint16_t w = (fb->width > 0 && fb->width <= QVGA_WIDTH) ? fb->width : QVGA_WIDTH;
  const uint16_t h = (fb->height > 0 && fb->height <= QVGA_HEIGHT) ? fb->height : QVGA_HEIGHT;
  const size_t pixel_count = static_cast<size_t>(w) * static_cast<size_t>(h);

  if (fb->format == PIXFORMAT_RGB565 && fb->len >= pixel_count * 2u) {
    // DVP OV2640/OV3660 RGB565 arrives big-endian [MSB, LSB]; convert to host uint16_t.
    const uint8_t *src = fb->buf;
    for (size_t i = 0; i < pixel_count; ++i) {
      g_rgb565_scratch[i] = static_cast<uint16_t>(
          (static_cast<uint16_t>(src[i * 2u]) << 8) |
          static_cast<uint16_t>(src[i * 2u + 1u]));
    }
    out_w = w;
    out_h = h;
    return g_rgb565_scratch;
  }

#if EDGE_HAS_IMG_CONVERTERS
  if (fb->format == PIXFORMAT_JPEG) {
    if (jpg2rgb565(
            fb->buf,
            fb->len,
            reinterpret_cast<uint8_t *>(g_rgb565_scratch),
            JPG_SCALE_NONE)) {
      out_w = w;
      out_h = h;
      return g_rgb565_scratch;
    }
  }
#endif
  return nullptr;
}
#endif // EDGE_ENABLE_CAMERA

static bool init_s3_eye_camera() {
#if EDGE_ENABLE_CAMERA
  pinMode(knex_edge::CAM_PIN_PCLK, INPUT_PULLUP);
  pinMode(knex_edge::CAM_PULLUP_B, INPUT_PULLUP);

  camera_config_t config{};
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = knex_edge::CAM_PIN_Y2_D0;
  config.pin_d1 = knex_edge::CAM_PIN_Y3_D1;
  config.pin_d2 = knex_edge::CAM_PIN_Y4_D2;
  config.pin_d3 = knex_edge::CAM_PIN_Y5_D3;
  config.pin_d4 = knex_edge::CAM_PIN_Y6_D4;
  config.pin_d5 = knex_edge::CAM_PIN_Y7_D5;
  config.pin_d6 = knex_edge::CAM_PIN_Y8_D6;
  config.pin_d7 = knex_edge::CAM_PIN_Y9_D7;
  config.pin_xclk = knex_edge::CAM_PIN_XCLK;
  config.pin_pclk = knex_edge::CAM_PIN_PCLK;
  config.pin_vsync = knex_edge::CAM_PIN_VSYNC;
  config.pin_href = knex_edge::CAM_PIN_HREF;
  config.pin_sccb_sda = knex_edge::CAM_PIN_SIOD;
  config.pin_sccb_scl = knex_edge::CAM_PIN_SIOC;
  config.pin_pwdn = knex_edge::CAM_PIN_PWDN;
  config.pin_reset = knex_edge::CAM_PIN_RESET;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_QVGA;
  config.jpeg_quality = 20;
  config.fb_count = 2;
  config.fb_location = CAMERA_FB_IN_PSRAM;
  config.grab_mode = CAMERA_GRAB_LATEST;

  if (esp_camera_init(&config) != ESP_OK) {
    return false;
  }
  sensor_t *s = esp_camera_sensor_get();
  if (s && s->id.PID == OV3660_PID) {
    s->set_vflip(s, 1);
    s->set_brightness(s, 1);
    s->set_saturation(s, 0);
  }
  return true;
#else
  return false;
#endif
}

static void handle_edge_ascii_command_line(const char *line, uint32_t now_ms) {
  const knex_edge::AsciiCmdResult cmd = knex_edge::parse_edge_ascii_command(line);

  switch (cmd.type) {
    case knex_edge::AsciiCmdType::Ping: {
      emit_serial_cstr("PONG\n");
      break;
    }

    case knex_edge::AsciiCmdType::Status: {
      const uint32_t sram_free_kb = static_cast<uint32_t>(
          heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT) / 1024u);
      const bool armed = g_edge_armed.load(std::memory_order_acquire);
      const knex_edge::EdgeVisionMode mode = g_vision_mode.load(std::memory_order_acquire);
      const knex_edge::TargetColor color = g_target_color.load(std::memory_order_acquire);
      const float fps = g_vision_fps.load(std::memory_order_relaxed);
      const bool usb_ok = is_usb_hid_ready();
      const uint32_t max_usb_us = g_max_usb_tick_us.load(std::memory_order_relaxed);
      const knex_edge::EdgeTrackBehavior track =
          g_track_behavior.load(std::memory_order_acquire);
      const uint8_t inv_mask = g_motor_invert_mask.load(std::memory_order_acquire);

      char status_buf[224];
      const int n = knex_edge::format_edge_status_line(
          status_buf,
          sizeof(status_buf),
          armed,
          mode,
          color,
          sram_free_kb,
          fps,
          usb_ok,
          max_usb_us,
          track,
          inv_mask);
      if (n > 0) {
        const size_t len = (static_cast<size_t>(n) < sizeof(status_buf))
            ? static_cast<size_t>(n)
            : (sizeof(status_buf) - 1u);
        emit_serial_ascii(status_buf, len);
      }
#if EDGE_ENABLE_ESP_SR
      char sr_buf[192];
      const int sr_n = g_sr_audio.format_status_line(sr_buf, sizeof(sr_buf));
      if (sr_n > 0) {
        emit_serial_ascii(sr_buf, (static_cast<size_t>(sr_n) < sizeof(sr_buf))
                                      ? static_cast<size_t>(sr_n)
                                      : sizeof(sr_buf) - 1u);
      }
#endif
#if EDGE_ENABLE_WIFI_MJPEG && EDGE_ENABLE_CAMERA
      char mjpeg_buf[128];
      const int mj_n = g_mjpeg_server.format_status_line(mjpeg_buf, sizeof(mjpeg_buf));
      if (mj_n > 0) {
        emit_serial_ascii(mjpeg_buf, (static_cast<size_t>(mj_n) < sizeof(mjpeg_buf))
                                         ? static_cast<size_t>(mj_n)
                                         : sizeof(mjpeg_buf) - 1u);
      }
#endif
#if EDGE_ENABLE_WIFI_MJPEG
      {
        const bool sta_ok = (WiFi.status() == WL_CONNECTED);
        const String ap_ip = g_softap_active ? WiFi.softAPIP().toString() : String("");
        const String sta_ip = sta_ok ? WiFi.localIP().toString() : String("");
        const int rssi = sta_ok ? static_cast<int>(WiFi.RSSI()) : 0;
        char wifi_buf[160];
        const int w_n = std::snprintf(
            wifi_buf,
            sizeof(wifi_buf),
            "WIFISTAT ap=%d ssid=%s ap_ip=%s sta=%d sta_ip=%s rssi=%d\n",
            g_softap_active ? 1 : 0,
            g_softap_active ? g_softap_ssid : "-",
            ap_ip.length() > 0 ? ap_ip.c_str() : "-",
            sta_ok ? 1 : 0,
            sta_ip.length() > 0 ? sta_ip.c_str() : "-",
            rssi);
        if (w_n > 0) {
          emit_serial_ascii(wifi_buf, (static_cast<size_t>(w_n) < sizeof(wifi_buf))
                                           ? static_cast<size_t>(w_n)
                                           : sizeof(wifi_buf) - 1u);
        }
      }
#endif
      break;
    }

    case knex_edge::AsciiCmdType::EdgeArm: {
      g_edge_armed.store(cmd.armed, std::memory_order_release);
      if (!cmd.armed) {
        // Immediate hardware E-STOP on disarm: cancel voice lease + emit 'CB' + zero 'II'
        (void)g_voice_ctrl.on_intent(knex_edge::VoiceIntent::Stop, now_ms);
        (void)send_knex_hid(knex_edge::knex_build_cb_report());
        (void)send_knex_hid(knex_edge::knex_build_ii_report(0, 0, 0, 0));
      }
      emit_serial_cstr("OK\n");
      break;
    }

    case knex_edge::AsciiCmdType::EdgeMode: {
      g_vision_mode.store(cmd.mode, std::memory_order_release);
      if (cmd.mode == knex_edge::EdgeVisionMode::Off &&
          g_edge_armed.load(std::memory_order_acquire) &&
          !g_voice_ctrl.has_active_lease()) {
        (void)send_knex_hid(knex_edge::knex_build_ii_report(0, 0, 0, 0));
      }
      emit_serial_cstr("OK\n");
      break;
    }

    case knex_edge::AsciiCmdType::EdgeColor: {
      g_target_color.store(cmd.color, std::memory_order_release);
      emit_serial_cstr("OK\n");
      break;
    }
    case knex_edge::AsciiCmdType::EdgeInvert: {
      g_motor_invert_mask.store(cmd.invert_mask, std::memory_order_release);
      emit_serial_cstr("OK\n");
      break;
    }
    case knex_edge::AsciiCmdType::EdgeTrack: {
      g_track_behavior.store(cmd.track_behavior, std::memory_order_release);
      emit_serial_cstr("OK\n");
      break;
    }

    case knex_edge::AsciiCmdType::Tx:
    case knex_edge::AsciiCmdType::Txn: {
      if (!is_usb_hid_ready()) {
        emit_serial_cstr("ERR hid_not_ready\n");
        break;
      }
      if (send_knex_hid(cmd.report)) {
        if (cmd.type == knex_edge::AsciiCmdType::Tx) {
          emit_serial_cstr("OK\n");
        }
      } else {
        emit_serial_cstr("ERR usb_tx_failed\n");
      }
      break;
    }

    case knex_edge::AsciiCmdType::WifiSta: {
#if EDGE_ENABLE_WIFI_MJPEG
      WiFi.mode(g_softap_active ? WIFI_AP_STA : WIFI_STA);
      WiFi.setSleep(false);
      WiFi.setTxPower(WIFI_POWER_15dBm);
      WiFi.begin(cmd.arg1, cmd.arg2);
      emit_serial_cstr("OK WIFI_CONNECTING\n");
#else
      emit_serial_cstr("ERR wifi_disabled\n");
#endif
      break;
    }

    case knex_edge::AsciiCmdType::ApOff: {
#if EDGE_ENABLE_WIFI_MJPEG
      WiFi.softAPdisconnect(true);
      g_softap_active = false;
      WiFi.mode(WIFI_STA);
      WiFi.setSleep(false);
      WiFi.setTxPower(WIFI_POWER_15dBm);
      if (WiFi.status() != WL_CONNECTED && has_saved_sta_ssid()) {
        WiFi.begin();
      }
      emit_serial_cstr("OK AP OFF\n");
#else
      emit_serial_cstr("ERR wifi_disabled\n");
#endif
      break;
    }

    case knex_edge::AsciiCmdType::ApOn: {
#if EDGE_ENABLE_WIFI_MJPEG
      if (start_edge_softap()) {
        const String ap_ip = WiFi.softAPIP().toString();
        char ap_buf[64];
        const int n = std::snprintf(ap_buf, sizeof(ap_buf), "OK %s\n", ap_ip.c_str());
        if (n > 0) {
          emit_serial_ascii(ap_buf, static_cast<size_t>(n));
        }
      } else {
        emit_serial_cstr("ERR ap_start_failed\n");
      }
#else
      emit_serial_cstr("ERR wifi_disabled\n");
#endif
      break;
    }

    case knex_edge::AsciiCmdType::Invalid:
    default: {
      emit_serial_cstr("ERR invalid_command\n");
      break;
    }
  }
}

/**
 * Apply a VoiceLeaseStep on Core 0. Safety outputs ('CB' + zero 'II') are always
 * dispatched, even when DISARMED; motion and beacon outputs require EDGE_ARM 1.
 * Returns true if a 'CB' stop was dispatched.
 */
static bool apply_voice_lease_step(const knex_edge::VoiceLeaseStep &step, bool armed) {
  if (step.emit_cb_stop) {
    (void)send_knex_hid(knex_edge::knex_build_cb_report());
    (void)send_knex_hid(knex_edge::knex_build_ii_report(0, 0, 0, 0));
    // A voice E-STOP must also halt visual servoing, or step 4 of usb_bridge_task
    // would re-drive the motors on the very next 20 ms tick.
    g_vision_mode.store(knex_edge::EdgeVisionMode::Off, std::memory_order_release);
    return true;
  }
  if (step.emit_ii_motors && armed) {
    const uint8_t inv = g_motor_invert_mask.load(std::memory_order_acquire);
    (void)send_knex_hid(knex_edge::knex_build_ii_report(
        knex_edge::apply_motor_invert_bit(step.left_speed, inv, 0),
        0,
        0,
        knex_edge::apply_motor_invert_bit(step.right_speed, inv, 3)));
  }
  if (step.emit_ij_beacon && armed) {
    (void)send_knex_hid(knex_edge::knex_build_beacon_ij_report(step.beacon_wire_color));
  }
  return false;
}

#if EDGE_ENABLE_ESP_SR
/**
 * Drain Core 1 ESP-SR events into the Core 0 owned VoiceIntentController.
 * Stop events are queued at the FRONT so they are handled first.
 */
static void drain_sr_events(uint32_t now_ms) {
  if (g_sr_event_queue == nullptr) return;
  knex_edge::SrEvent ev{};
  size_t drained = 0;
  while (drained++ < knex_edge::SR_EVENT_QUEUE_LEN &&
         xQueueReceive(g_sr_event_queue, &ev, 0) == pdTRUE) {
    if (ev.type == knex_edge::SrEventType::WakeWord) {
      g_voice_ctrl.on_wake_word(now_ms);
      emit_serial_cstr("SR WAKE\n");
      continue;
    }

    const bool armed = g_edge_armed.load(std::memory_order_acquire);
    // Geartrain noise is present whenever a voice lease or armed visual servo is spinning motors.
    const bool motors_active = g_voice_ctrl.has_active_lease() ||
        (armed && g_vision_mode.load(std::memory_order_acquire) != knex_edge::EdgeVisionMode::Off);
    const knex_edge::VoiceLeaseStep step =
        g_voice_ctrl.on_multinet_result(ev.command_id, ev.confidence, now_ms, motors_active);
    if (apply_voice_lease_step(step, armed)) {
      g_sr_audio.record_stop_latency(ev.detected_ms, millis());
    }

    char line[48];
    const int n = std::snprintf(line, sizeof(line), "SR CMD %d %.2f %s\n",
                                static_cast<int>(ev.command_id),
                                static_cast<double>(ev.confidence),
                                (step.emit_cb_stop || step.emit_ii_motors || step.emit_ij_beacon)
                                    ? "ACCEPT" : "REJECT");
    if (n > 0) {
      emit_serial_ascii(line, (static_cast<size_t>(n) < sizeof(line)) ? static_cast<size_t>(n)
                                                                       : sizeof(line) - 1u);
    }
  }
}
#endif

#if EDGE_ENABLE_USB_HOST
static void drain_usb_host_notifications() {
  if (g_pending_usb_disconnect.exchange(false, std::memory_order_acq_rel)) {
    g_edge_armed.store(false, std::memory_order_release);
    (void)g_voice_ctrl.on_intent(knex_edge::VoiceIntent::Stop, millis());
    if (g_hid_rx_queue != nullptr) {
      xQueueReset(g_hid_rx_queue);
    }
    emit_serial_cstr("HID DISCONNECTED\n");
  }
  if (g_pending_usb_connect.exchange(false, std::memory_order_acq_rel)) {
    // Guarantee disarmed state and zero-speed stop packet on USB-OTG re-enumeration.
    g_edge_armed.store(false, std::memory_order_release);
    (void)g_voice_ctrl.on_intent(knex_edge::VoiceIntent::Stop, millis());
    (void)send_knex_hid(knex_edge::knex_build_cb_report());
    (void)send_knex_hid(knex_edge::knex_build_ii_report(0, 0, 0, 0));
    emit_serial_cstr("HID READY 2A3A:03E8\n");
  }
  if (g_hid_rx_queue != nullptr) {
    static constexpr char HEX_DIGITS[] = "0123456789abcdef";
    uint8_t report[knex_edge::KNEX_REPORT_SIZE];
    char rx_line[3 + knex_edge::KNEX_REPORT_SIZE * 2 + 2];
    rx_line[0] = 'R';
    rx_line[1] = 'X';
    rx_line[2] = ' ';
    size_t drained = 0;
    while (drained < 8 && xQueueReceive(g_hid_rx_queue, report, 0) == pdTRUE) {
      for (size_t i = 0; i < knex_edge::KNEX_REPORT_SIZE; ++i) {
        rx_line[3 + i * 2] = HEX_DIGITS[(report[i] >> 4) & 0x0Fu];
        rx_line[3 + i * 2 + 1] = HEX_DIGITS[report[i] & 0x0Fu];
      }
      rx_line[3 + knex_edge::KNEX_REPORT_SIZE * 2] = '\n';
      rx_line[3 + knex_edge::KNEX_REPORT_SIZE * 2 + 1] = '\0';
      emit_serial_ascii(rx_line, 3 + knex_edge::KNEX_REPORT_SIZE * 2 + 1);
      ++drained;
    }
  }
}
#endif

/**
 * Core 0 (Priority 5, 20 ms / 50 Hz):
 * Deterministic USB-OTG K'NEX HID polling, voice deadman lease safety tick,
 * non-blocking UART0 ASCII bridge parser, and armed motor target consumer.
 * Never acquires g_camera_mutex.
 */
static void usb_bridge_task(void *) {
  TickType_t last_wake = xTaskGetTickCount();
  char rx_buf[256];
  size_t rx_len = 0;
  bool rx_overflow = false;
  knex_edge::VisionDriveResult cached_drive{};
  uint32_t last_control_tick_ms = millis();

  for (;;) {
    // 1. Poll EspUsbHost and record worst-case USB tick latency in microseconds
    const uint32_t usb_t0_us = micros();
#if EDGE_ENABLE_USB_HOST
    g_usb.task();
#endif
    const uint32_t usb_tick_us = micros() - usb_t0_us;
    const uint32_t prev_max_us = g_max_usb_tick_us.load(std::memory_order_relaxed);
    if (usb_tick_us > prev_max_us) {
      g_max_usb_tick_us.store(usb_tick_us, std::memory_order_relaxed);
    }

#if EDGE_ENABLE_USB_HOST
    drain_usb_host_notifications();
#endif

    // 2. Drain non-blocking UART0 ASCII command lines and :81 WebSocket bridge frames
    const uint32_t now_ms = millis();
    int budget = 512;
    while (budget-- > 0 && Serial.available() > 0) {
      const int ch = Serial.read();
      if (ch < 0) break;
      if (ch == '\r') continue;
      if (ch == '\n') {
        rx_buf[rx_len] = '\0';
        if (rx_overflow) {
          emit_serial_cstr("ERR line_too_long\n");
        } else if (rx_len > 0) {
          handle_edge_ascii_command_line(rx_buf, now_ms);
        }
        rx_len = 0;
        rx_overflow = false;
      } else {
        if (rx_len + 1u < sizeof(rx_buf)) {
          rx_buf[rx_len++] = static_cast<char>(ch);
        } else {
          rx_overflow = true;
        }
      }
    }
#if EDGE_ENABLE_WIFI_MJPEG
    g_ws_server.poll([&](const char *ws_line) {
      if (ws_line != nullptr && ws_line[0] != '\0') {
        handle_edge_ascii_command_line(ws_line, now_ms);
      }
    });
#endif

    // 3 & 4. Run 50 Hz (20 ms) voice deadman safety tick and armed motor HID dispatch
    if (now_ms - last_control_tick_ms >= 20u) {
      last_control_tick_ms = now_ms;
      const bool armed = g_edge_armed.load(std::memory_order_acquire);
#if EDGE_ENABLE_ESP_SR
      drain_sr_events(now_ms);
#endif
      (void)apply_voice_lease_step(g_voice_ctrl.tick(now_ms), armed);

      // Consume latest Core 1 VisionDriveResult without blocking on g_camera_mutex
      (void)try_read_latest_drive(cached_drive);
      const knex_edge::EdgeVisionMode mode = g_vision_mode.load(std::memory_order_acquire);
      if (armed && mode != knex_edge::EdgeVisionMode::Off && !g_voice_ctrl.has_active_lease()) {
        const uint8_t inv = g_motor_invert_mask.load(std::memory_order_acquire);
        (void)send_knex_hid(knex_edge::knex_build_ii_report(
            knex_edge::apply_motor_invert_bit(cached_drive.left_speed, inv, 0),
            0,
            0,
            knex_edge::apply_motor_invert_bit(cached_drive.right_speed, inv, 3)));
      }
    }

    vTaskDelayUntil(&last_wake, USB_BRIDGE_PERIOD_TICKS);
  }
}

/**
 * Core 1 (Priority 3, 33 ms / ~30 Hz):
 * DVP camera capture, RGB565 blob / 3-band line / bbox visual servoing,
 * GPIO48 NeoPixel status, and PSRAM-staged 0x02..0x03 UART0 frame streaming
 * under strict g_camera_mutex -> g_serial_mutex lock ordering.
 */
static void vision_worker_task(void *) {
  TickType_t last_wake = xTaskGetTickCount();
  uint32_t prev_frame_us = 0;
  float smoothed_fps = 0.0f;
  uint32_t last_pixel_color = 0xFFFFFFFFu;

  for (;;) {
    const knex_edge::EdgeVisionMode mode = g_vision_mode.load(std::memory_order_acquire);
    const knex_edge::TargetColor target_color = g_target_color.load(std::memory_order_acquire);
    const bool turret_mode =
        (g_track_behavior.load(std::memory_order_acquire) == knex_edge::EdgeTrackBehavior::Turret);
    knex_edge::VisionDriveResult drive{};
    bool frame_processed = false;

    if (!g_camera_mutex || xSemaphoreTake(g_camera_mutex, pdMS_TO_TICKS(50)) == pdTRUE) {
#if EDGE_ENABLE_CAMERA
      camera_fb_t *fb = esp_camera_fb_get();
      if (fb != nullptr) {
        knex_edge::VisionDriveConfig cfg{};
        cfg.frame_width = (fb->width > 0) ? fb->width : QVGA_WIDTH;
        cfg.frame_height = (fb->height > 0) ? fb->height : QVGA_HEIGHT;
        cfg.turret_mode = turret_mode;

        switch (mode) {
          case knex_edge::EdgeVisionMode::Off: {
            g_last_box_count = 0;
            drive = knex_edge::VisionDriveResult{};
            break;
          }

          case knex_edge::EdgeVisionMode::Blob: {
            uint16_t w = cfg.frame_width;
            uint16_t h = cfg.frame_height;
            const uint16_t *rgb565 = prepare_rgb565_locked(fb, w, h);
            cfg.frame_width = w;
            cfg.frame_height = h;
            knex_edge::DetectionBox blob_box{};
            if (rgb565 != nullptr &&
                knex_edge::detect_rgb565_blob(rgb565, w, h, target_color, 24, blob_box)) {
              g_last_boxes[0] = blob_box;
              g_last_box_count = 1;
            } else {
              g_last_box_count = 0;
            }
            drive = knex_edge::compute_bbox_drive(g_last_boxes, g_last_box_count, cfg);
            break;
          }

          case knex_edge::EdgeVisionMode::Line: {
            uint16_t w = cfg.frame_width;
            uint16_t h = cfg.frame_height;
            const uint16_t *rgb565 = prepare_rgb565_locked(fb, w, h);
            cfg.frame_width = w;
            cfg.frame_height = h;
            knex_edge::LineCentroidResult line{};
            if (rgb565 != nullptr) {
              line = knex_edge::detect_rgb565_line_centroid(rgb565, w, h);
            }
            if (line.detected) {
              const float cx_px = (line.offset_norm + 1.0f) * 0.5f * static_cast<float>(w);
              const uint16_t box_w = 24;
              const int x0 = static_cast<int>(cx_px) - static_cast<int>(box_w / 2u);
              knex_edge::DetectionBox line_box{};
              line_box.x = static_cast<uint16_t>(
                  x0 < 0 ? 0 : (x0 + box_w > w ? (w - box_w) : x0));
              line_box.y = static_cast<uint16_t>(h * 0.70f);
              line_box.width = box_w;
              line_box.height = static_cast<uint16_t>(h * 0.25f);
              line_box.value = 1.0f;
              std::snprintf(line_box.label, sizeof(line_box.label), "%s", "line");
              g_last_boxes[0] = line_box;
              g_last_box_count = 1;
            } else {
              g_last_box_count = 0;
            }
            drive = knex_edge::compute_line_drive(line, cfg);
            break;
          }

          case knex_edge::EdgeVisionMode::Bbox: {
            drive = knex_edge::compute_bbox_drive(g_last_boxes, g_last_box_count, cfg);
            break;
          }
        }

        // Strict lock order: g_camera_mutex (held) -> g_serial_mutex (inner)
        if (fb->format == PIXFORMAT_JPEG) {
#if EDGE_ENABLE_WIFI_MJPEG
          // Non-blocking latest-frame handoff to low-priority :82 MJPEG HTTP task
          g_mjpeg_server.publish_jpeg(fb->buf, fb->len);
#endif
          stream_staged_vision_frame_locked(fb);
        }

        esp_camera_fb_return(fb);
        frame_processed = true;
      }
#else
      (void)target_color;
      if (mode == knex_edge::EdgeVisionMode::Bbox) {
        knex_edge::VisionDriveConfig cfg{};
        cfg.turret_mode = turret_mode;
        drive = knex_edge::compute_bbox_drive(g_last_boxes, g_last_box_count, cfg);
      } else {
        drive = knex_edge::VisionDriveResult{};
      }
      frame_processed = true;
#endif
      if (g_camera_mutex) {
        xSemaphoreGive(g_camera_mutex);
      }
    }

    // Publish latest VisionDriveResult after releasing g_camera_mutex & g_serial_mutex
    publish_latest_drive(drive);

    // Update rolling vision FPS telemetry
    const uint32_t now_us = micros();
    if (frame_processed) {
      if (prev_frame_us != 0) {
        const uint32_t dt_us = now_us - prev_frame_us;
        if (dt_us > 0) {
          const float inst_fps = 1000000.0f / static_cast<float>(dt_us);
          smoothed_fps = (smoothed_fps <= 0.0f)
              ? inst_fps
              : (smoothed_fps * 0.8f + inst_fps * 0.2f);
          g_vision_fps.store(smoothed_fps, std::memory_order_relaxed);
        }
      }
      prev_frame_us = now_us;
    } else if (prev_frame_us != 0 && (now_us - prev_frame_us) > 500000u) {
      smoothed_fps = 0.0f;
      g_vision_fps.store(0.0f, std::memory_order_relaxed);
    }

    // Update GPIO48 NeoPixel status indicator (packed 0x00RRGGBB):
    //   - White (255,255,255): camera in use, target detected, or tracking active
    //   - Amber (32,16,0):     armed with camera idle
    //   - Off   (0,0,0):       camera idle and disarmed
#if EDGE_ENABLE_CAMERA
    const bool camera_in_use = frame_processed;
#else
    const bool camera_in_use = false;
#endif
    const uint32_t next_color =
        (camera_in_use || drive.detected || mode != knex_edge::EdgeVisionMode::Off)
            ? 0x00FFFFFFu
            : (g_edge_armed.load(std::memory_order_relaxed) ? 0x00201000u : 0u);
    if (next_color != last_pixel_color) {
      write_status_rgb(
          static_cast<uint8_t>((next_color >> 16) & 0xFFu),
          static_cast<uint8_t>((next_color >> 8) & 0xFFu),
          static_cast<uint8_t>(next_color & 0xFFu));
      last_pixel_color = next_color;
    }

    vTaskDelayUntil(&last_wake, VISION_WORKER_PERIOD_TICKS);
  }
}

void setup() {
  Serial.setRxBufferSize(2048);
  Serial.setTxBufferSize(SERIAL_TX_BUF_BYTES);
  Serial.begin(SERIAL_BAUD_RATE);

  g_camera_mutex = xSemaphoreCreateMutex();
  g_serial_mutex = xSemaphoreCreateMutex();
  g_drive_mutex = xSemaphoreCreateMutex();

  // Allocate QVGA RGB565 conversion scratch and escaped frame staging buffer in OPI PSRAM
  const size_t rgb565_bytes =
      static_cast<size_t>(QVGA_WIDTH) * static_cast<size_t>(QVGA_HEIGHT) * sizeof(uint16_t);
  g_rgb565_scratch = static_cast<uint16_t *>(
      heap_caps_malloc(rgb565_bytes, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));

  g_serial_frame_buf = static_cast<uint8_t *>(
      heap_caps_malloc(SERIAL_FRAME_STAGE_CAP, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));

  // Native ESP-IDF RMT write avoids Adafruit_NeoPixel pinMode/RMT lockup on ESP32-S3
  write_status_rgb(255, 255, 255);
  delay(200);
  write_status_rgb(0, 0, 0);

#if EDGE_ENABLE_USB_HOST
  g_hid_rx_queue = xQueueCreate(16, knex_edge::KNEX_REPORT_SIZE);
  g_usb.onDeviceConnected(on_usb_device_connected);
  g_usb.onDeviceDisconnected(on_usb_device_disconnected);
  g_usb.onHIDInput(on_usb_hid_input);

  EspUsbHostConfig usb_cfg{};
  usb_cfg.taskCore = USB_BRIDGE_TASK_CORE;
  usb_cfg.taskPriority = USB_BRIDGE_TASK_PRIORITY;
  (void)g_usb.begin(usb_cfg);
#endif

  if (init_s3_eye_camera()) {
    write_status_rgb(255, 255, 255);
  }

#if EDGE_ENABLE_WIFI_MJPEG
  (void)start_edge_softap();
  g_ws_server.begin(knex_edge::EDGE_WS_PORT);
#endif

#if EDGE_ENABLE_WIFI_MJPEG && EDGE_ENABLE_CAMERA
  // Core 1 (priority 2): non-blocking :82 MJPEG HTTP server with latest-frame drop backpressure
  (void)g_mjpeg_server.begin(knex_edge::EDGE_MJPEG_PORT);
#endif

#if EDGE_ENABLE_ESP_SR
  // ESP-SR bring-up AFTER camera/USB so the internal-SRAM headroom gate (>= 64 KB)
  // sees the real steady-state heap. Failure leaves voice disabled; vision/USB keep running.
  g_sr_event_queue = xQueueCreate(knex_edge::SR_EVENT_QUEUE_LEN, sizeof(knex_edge::SrEvent));
  const knex_edge::SrState sr_state = g_sr_audio.begin(g_sr_event_queue);
  {
    char sr_boot[64];
    const int n = std::snprintf(sr_boot, sizeof(sr_boot), "SR BOOT %s free_internal_kb=%u\n",
                                knex_edge::sr_state_name(sr_state),
                                static_cast<unsigned>(heap_caps_get_free_size(
                                    MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT) / 1024u));
    if (n > 0) Serial.write(reinterpret_cast<const uint8_t *>(sr_boot), static_cast<size_t>(n));
  }
#endif

  // Core 0 (priority 5, 50 Hz): deterministic EspUsbHost + UART0 ASCII bridge + safety lease
  xTaskCreatePinnedToCore(
      usb_bridge_task,
      "usb_bridge",
      USB_BRIDGE_STACK_BYTES,
      nullptr,
      USB_BRIDGE_TASK_PRIORITY,
      &g_usb_bridge_task_handle,
      USB_BRIDGE_TASK_CORE);

  // Core 1 (priority 3, ~30 Hz): DVP camera vision + NeoPixel + non-starving UART0 frame stream
  xTaskCreatePinnedToCore(
      vision_worker_task,
      "vision_worker",
      VISION_WORKER_STACK_BYTES,
      nullptr,
      VISION_WORKER_TASK_PRIORITY,
      &g_vision_worker_task_handle,
      VISION_WORKER_TASK_CORE);
}

void loop() {
  // Keep Arduino loopTask idle so Core 0 / Core 1 pinned RTOS tasks own scheduling cleanly
  vTaskDelay(pdMS_TO_TICKS(1000));
}
