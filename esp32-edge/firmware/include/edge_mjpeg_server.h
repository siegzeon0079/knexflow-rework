#pragma once

/**
 * K'NEX Flow — Non-Blocking :82 MJPEG HTTP Server with Latest-Frame Drop Backpressure
 *
 * Task E3.4 (esp32-edge side project only).
 *
 * Architecture & Coexistence with :81 WebSocket + Core 0 EspUsbHost
 * -----------------------------------------------------------------
 *   vision_worker_task (Core 1, prio 3)
 *     -> publish_jpeg(fb->buf, fb->len)  [non-blocking trylock, 0-cost when no viewer]
 *     -> PSRAM latest-frame slot (overwrites unread frame -> increments dropped_frames)
 *     -> mjpeg_server_task (Core 1, prio 2 — below vision_worker & Core 0 usb_bridge prio 5)
 *     -> LwIP TCP socket on :82 with SO_SNDTIMEO = 120 ms, TCP_NODELAY = 1, SO_SNDBUF = 16 KB
 *
 * Why this never stalls :81 50 Hz WebSocket or Core 0 EspUsbHost:
 *   1. Zero camera-mutex lock across network I/O: vision_worker_task hands off JPEG bytes
 *      into a PSRAM slot under a microsecond leaf mutex (trylock = 0 ticks) and immediately
 *      returns the DMA framebuffer to esp_camera (CAMERA_GRAB_LATEST).
 *   2. Bounded LwIP per-socket buffering (SO_SNDBUF = 16 KB) + short SO_SNDTIMEO (120 ms)
 *      prevent a congested Wi-Fi viewer from exhausting LwIP pbufs needed by :81 WebSocket.
 *   3. Slow viewers naturally drop intermediate frames in the latest-frame slot, and dead
 *      clients are disconnected after EDGE_MJPEG_MAX_CONSECUTIVE_SEND_FAILS timeouts.
 *   4. Includes `Access-Control-Allow-Origin: *` so the offline workbench (localhost:8080)
 *      can fetch/render `:82/stream` without CORS errors.
 */

#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>

namespace knex_edge {

// ---------------------------------------------------------------------------
// Portable (host-testable) constants & HTTP/multipart framing helpers.
// ---------------------------------------------------------------------------

constexpr uint16_t EDGE_MJPEG_PORT = 82;
constexpr const char *EDGE_MJPEG_BOUNDARY = "knexframe";
constexpr uint32_t EDGE_MJPEG_SNDTIMEO_MS = 120;
constexpr uint32_t EDGE_MJPEG_RCVTIMEO_MS = 250;
constexpr int EDGE_MJPEG_SNDBUF_BYTES = 16384;
constexpr size_t EDGE_MJPEG_SLOT_CAP_BYTES = 65536;
constexpr uint32_t EDGE_MJPEG_MAX_CONSECUTIVE_SEND_FAILS = 3;
constexpr uint32_t EDGE_MJPEG_WS_TARGET_P95_RTT_MS = 25;

inline int format_mjpeg_response_headers(char *buf, size_t cap) {
  if (buf == nullptr || cap == 0) return -1;
  return std::snprintf(
      buf,
      cap,
      "HTTP/1.1 200 OK\r\n"
      "Content-Type: multipart/x-mixed-replace; boundary=%s\r\n"
      "Access-Control-Allow-Origin: *\r\n"
      "Cache-Control: no-store, no-cache, must-revalidate, max-age=0\r\n"
      "Pragma: no-cache\r\n"
      "Connection: close\r\n"
      "\r\n",
      EDGE_MJPEG_BOUNDARY);
}

inline int format_mjpeg_cors_preflight(char *buf, size_t cap) {
  if (buf == nullptr || cap == 0) return -1;
  return std::snprintf(
      buf,
      cap,
      "HTTP/1.1 204 No Content\r\n"
      "Access-Control-Allow-Origin: *\r\n"
      "Access-Control-Allow-Methods: GET, OPTIONS\r\n"
      "Access-Control-Max-Age: 600\r\n"
      "Connection: close\r\n"
      "\r\n");
}

inline int format_mjpeg_part_header(char *buf, size_t cap, size_t jpeg_len) {
  if (buf == nullptr || cap == 0) return -1;
  return std::snprintf(
      buf,
      cap,
      "--%s\r\n"
      "Content-Type: image/jpeg\r\n"
      "Content-Length: %u\r\n"
      "\r\n",
      EDGE_MJPEG_BOUNDARY,
      static_cast<unsigned>(jpeg_len));
}

inline bool is_mjpeg_stream_request(const char *request_line) {
  if (request_line == nullptr) return false;
  if (std::strncmp(request_line, "GET ", 4) != 0) return false;
  const char *path = request_line + 4;
  if (std::strncmp(path, "/stream ", 8) == 0 ||
      std::strncmp(path, "/stream?", 8) == 0 ||
      std::strncmp(path, "/ ", 2) == 0 ||
      std::strncmp(path, "/?", 2) == 0) {
    return true;
  }
  return false;
}

inline bool is_mjpeg_options_request(const char *request_line) {
  if (request_line == nullptr) return false;
  return std::strncmp(request_line, "OPTIONS ", 8) == 0;
}

} // namespace knex_edge

// ---------------------------------------------------------------------------
// Target-only section (ESP32-S3 + LwIP BSD sockets + FreeRTOS + PSRAM).
// ---------------------------------------------------------------------------
#if defined(ESP_PLATFORM) && defined(EDGE_ENABLE_WIFI_MJPEG) && EDGE_ENABLE_WIFI_MJPEG && \
    defined(EDGE_ENABLE_CAMERA) && EDGE_ENABLE_CAMERA

#include <atomic>
#include <cerrno>

#include <esp_heap_caps.h>
#include <esp_netif.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <freertos/task.h>
#include <lwip/netdb.h>
#include <lwip/sockets.h>
#include <sys/time.h>

namespace knex_edge {

constexpr UBaseType_t MJPEG_SERVER_TASK_PRIORITY = 2; // strictly below vision_worker (3) & usb_bridge (5)
constexpr BaseType_t MJPEG_SERVER_TASK_CORE = 1;      // keep Core 0 dedicated to EspUsbHost & :81 WS
constexpr uint32_t MJPEG_SERVER_STACK_BYTES = 4096;

struct MjpegTelemetry {
  std::atomic<bool> active{false};
  std::atomic<uint32_t> sent_frames{0};
  std::atomic<uint32_t> dropped_frames{0};
  std::atomic<uint32_t> send_timeouts{0};
  std::atomic<uint32_t> client_count{0};
};

class EdgeMjpegServer {
public:
  bool begin(uint16_t port = EDGE_MJPEG_PORT) {
    port_ = port;
    if (esp_netif_init() != ESP_OK) return false;
    slot_mutex_ = xSemaphoreCreateMutex();
    if (slot_mutex_ == nullptr) return false;

    // Stage latest JPEG frames in OPI PSRAM (zero internal DRAM pressure)
    slot_buf_ = static_cast<uint8_t *>(
        heap_caps_malloc(EDGE_MJPEG_SLOT_CAP_BYTES, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
    tx_buf_ = static_cast<uint8_t *>(
        heap_caps_malloc(EDGE_MJPEG_SLOT_CAP_BYTES, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
    if (slot_buf_ == nullptr || tx_buf_ == nullptr) {
      teardown();
      return false;
    }

    running_.store(true, std::memory_order_release);
    if (xTaskCreatePinnedToCore(
            &EdgeMjpegServer::task_entry,
            "mjpeg_82",
            MJPEG_SERVER_STACK_BYTES,
            this,
            MJPEG_SERVER_TASK_PRIORITY,
            &task_handle_,
            MJPEG_SERVER_TASK_CORE) != pdPASS) {
      teardown();
      return false;
    }

    return true;
  }

  /**
   * Non-blocking producer hook called from vision_worker_task (Core 1, prio 3).
   * Returns immediately when no viewer is connected or if the slot mutex is contended;
   * overwrites any unconsumed older frame so slow viewers always receive the latest JPEG.
   */
  void publish_jpeg(const uint8_t *jpeg, size_t len) {
    if (jpeg == nullptr || len == 0 || len > EDGE_MJPEG_SLOT_CAP_BYTES) return;
    if (!telemetry_.active.load(std::memory_order_acquire)) return;
    if (slot_mutex_ == nullptr || slot_buf_ == nullptr) return;

    if (xSemaphoreTake(slot_mutex_, 0) != pdTRUE) {
      telemetry_.dropped_frames.fetch_add(1, std::memory_order_relaxed);
      return;
    }
    if (slot_has_frame_) {
      telemetry_.dropped_frames.fetch_add(1, std::memory_order_relaxed);
    }
    std::memcpy(slot_buf_, jpeg, len);
    slot_len_ = len;
    slot_has_frame_ = true;
    xSemaphoreGive(slot_mutex_);
  }

  const MjpegTelemetry &telemetry() const { return telemetry_; }

  // "MJPEGSTAT active=1 frames=142 drops=7 timeouts=0 clients=1 port=82\n"
  int format_status_line(char *buf, size_t cap) const {
    return std::snprintf(
        buf,
        cap,
        "MJPEGSTAT active=%u frames=%lu drops=%lu timeouts=%lu clients=%lu port=%u\n",
        telemetry_.active.load(std::memory_order_relaxed) ? 1u : 0u,
        static_cast<unsigned long>(telemetry_.sent_frames.load(std::memory_order_relaxed)),
        static_cast<unsigned long>(telemetry_.dropped_frames.load(std::memory_order_relaxed)),
        static_cast<unsigned long>(telemetry_.send_timeouts.load(std::memory_order_relaxed)),
        static_cast<unsigned long>(telemetry_.client_count.load(std::memory_order_relaxed)),
        static_cast<unsigned>(port_));
  }

private:
  void teardown() {
    running_.store(false, std::memory_order_release);
    if (listen_fd_ >= 0) {
      lwip_close(listen_fd_);
      listen_fd_ = -1;
    }
    if (slot_buf_ != nullptr) {
      heap_caps_free(slot_buf_);
      slot_buf_ = nullptr;
    }
    if (tx_buf_ != nullptr) {
      heap_caps_free(tx_buf_);
      tx_buf_ = nullptr;
    }
    if (slot_mutex_ != nullptr) {
      vSemaphoreDelete(slot_mutex_);
      slot_mutex_ = nullptr;
    }
  }

  bool open_listen_socket() {
    if (listen_fd_ >= 0) return true;
    int fd = lwip_socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (fd < 0) return false;

    int yes = 1;
    (void)lwip_setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof(yes));

    struct sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(port_);
    addr.sin_addr.s_addr = htonl(INADDR_ANY);

    if (lwip_bind(fd, reinterpret_cast<struct sockaddr *>(&addr), sizeof(addr)) != 0 ||
        lwip_listen(fd, 2) != 0) {
      lwip_close(fd);
      return false;
    }

    // Keep accept() non-blocking so the task stays watchdog-safe and responsive.
    const int flags = lwip_fcntl(fd, F_GETFL, 0);
    if (flags >= 0) {
      (void)lwip_fcntl(fd, F_SETFL, flags | O_NONBLOCK);
    }

    listen_fd_ = fd;
    return true;
  }

  static void configure_client_socket(int fd) {
    struct timeval snd_tv{};
    snd_tv.tv_sec = EDGE_MJPEG_SNDTIMEO_MS / 1000u;
    snd_tv.tv_usec = (EDGE_MJPEG_SNDTIMEO_MS % 1000u) * 1000u;
    (void)lwip_setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &snd_tv, sizeof(snd_tv));

    struct timeval rcv_tv{};
    rcv_tv.tv_sec = EDGE_MJPEG_RCVTIMEO_MS / 1000u;
    rcv_tv.tv_usec = (EDGE_MJPEG_RCVTIMEO_MS % 1000u) * 1000u;
    (void)lwip_setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &rcv_tv, sizeof(rcv_tv));

    int nodelay = 1;
    (void)lwip_setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &nodelay, sizeof(nodelay));

    int sndbuf = EDGE_MJPEG_SNDBUF_BYTES;
    (void)lwip_setsockopt(fd, SOL_SOCKET, SO_SNDBUF, &sndbuf, sizeof(sndbuf));
  }

  // Returns: 1 = sent all, 0 = timed out (EAGAIN/EWOULDBLOCK), -1 = fatal disconnect
  static int send_all_bounded(int fd, const uint8_t *data, size_t len) {
    size_t sent = 0;
    while (sent < len) {
      const ssize_t n = lwip_send(fd, data + sent, len - sent, 0);
      if (n > 0) {
        sent += static_cast<size_t>(n);
        continue;
      }
      if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
        return 0;
      }
      return -1;
    }
    return 1;
  }

  void serve_client(int client_fd) {
    configure_client_socket(client_fd);

    char req_buf[256];
    const ssize_t req_len = lwip_recv(client_fd, req_buf, sizeof(req_buf) - 1u, 0);
    if (req_len <= 0) return;
    req_buf[req_len] = '\0';

    if (is_mjpeg_options_request(req_buf)) {
      char resp[192];
      const int n = format_mjpeg_cors_preflight(resp, sizeof(resp));
      if (n > 0) {
        (void)send_all_bounded(client_fd, reinterpret_cast<const uint8_t *>(resp), static_cast<size_t>(n));
      }
      return;
    }

    if (!is_mjpeg_stream_request(req_buf)) {
      static constexpr char kNotFound[] =
          "HTTP/1.1 404 Not Found\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n";
      (void)send_all_bounded(client_fd, reinterpret_cast<const uint8_t *>(kNotFound), sizeof(kNotFound) - 1u);
      return;
    }

    char hdr_buf[256];
    const int hdr_n = format_mjpeg_response_headers(hdr_buf, sizeof(hdr_buf));
    if (hdr_n <= 0 ||
        send_all_bounded(client_fd, reinterpret_cast<const uint8_t *>(hdr_buf), static_cast<size_t>(hdr_n)) != 1) {
      return;
    }

    telemetry_.active.store(true, std::memory_order_release);
    telemetry_.client_count.fetch_add(1, std::memory_order_relaxed);

    uint32_t consecutive_timeouts = 0;
    while (running_.load(std::memory_order_acquire)) {
      size_t frame_len = 0;
      if (xSemaphoreTake(slot_mutex_, pdMS_TO_TICKS(5)) == pdTRUE) {
        if (slot_has_frame_ && slot_len_ > 0 && slot_len_ <= EDGE_MJPEG_SLOT_CAP_BYTES) {
          std::memcpy(tx_buf_, slot_buf_, slot_len_);
          frame_len = slot_len_;
          slot_has_frame_ = false;
        }
        xSemaphoreGive(slot_mutex_);
      }

      if (frame_len == 0) {
        vTaskDelay(pdMS_TO_TICKS(5));
        continue;
      }

      char part_hdr[128];
      const int part_n = format_mjpeg_part_header(part_hdr, sizeof(part_hdr), frame_len);
      if (part_n <= 0) continue;

      const int r1 = send_all_bounded(
          client_fd, reinterpret_cast<const uint8_t *>(part_hdr), static_cast<size_t>(part_n));
      const int r2 = (r1 == 1) ? send_all_bounded(client_fd, tx_buf_, frame_len) : r1;
      static constexpr uint8_t kCrlf[2] = {'\r', '\n'};
      const int r3 = (r2 == 1) ? send_all_bounded(client_fd, kCrlf, sizeof(kCrlf)) : r2;

      if (r3 == 1) {
        consecutive_timeouts = 0;
        telemetry_.sent_frames.fetch_add(1, std::memory_order_relaxed);
        vTaskDelay(pdMS_TO_TICKS(10));
      } else if (r3 == 0) {
        telemetry_.send_timeouts.fetch_add(1, std::memory_order_relaxed);
        telemetry_.dropped_frames.fetch_add(1, std::memory_order_relaxed);
        if (++consecutive_timeouts >= EDGE_MJPEG_MAX_CONSECUTIVE_SEND_FAILS) {
          break;
        }
      } else {
        break;
      }
    }

    telemetry_.active.store(false, std::memory_order_release);
    telemetry_.client_count.fetch_sub(1, std::memory_order_relaxed);
  }

  static void task_entry(void *arg) {
    static_cast<EdgeMjpegServer *>(arg)->run_loop();
  }

  void run_loop() {
    while (running_.load(std::memory_order_acquire)) {
      if (!open_listen_socket()) {
        vTaskDelay(pdMS_TO_TICKS(500));
        continue;
      }

      struct sockaddr_in client_addr{};
      socklen_t addr_len = sizeof(client_addr);
      const int client_fd =
          lwip_accept(listen_fd_, reinterpret_cast<struct sockaddr *>(&client_addr), &addr_len);
      if (client_fd < 0) {
        vTaskDelay(pdMS_TO_TICKS(20));
        continue;
      }

      serve_client(client_fd);
      lwip_close(client_fd);
    }
    vTaskDelete(nullptr);
  }

  uint16_t port_ = EDGE_MJPEG_PORT;
  int listen_fd_ = -1;
  SemaphoreHandle_t slot_mutex_ = nullptr;
  uint8_t *slot_buf_ = nullptr;
  uint8_t *tx_buf_ = nullptr;
  size_t slot_len_ = 0;
  bool slot_has_frame_ = false;
  TaskHandle_t task_handle_ = nullptr;
  std::atomic<bool> running_{false};
  MjpegTelemetry telemetry_;
};

} // namespace knex_edge

#endif // ESP_PLATFORM && EDGE_ENABLE_WIFI_MJPEG && EDGE_ENABLE_CAMERA
