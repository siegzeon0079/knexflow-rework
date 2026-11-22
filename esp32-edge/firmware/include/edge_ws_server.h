#pragma once

/**
 * K'NEX Flow — Lightweight Non-Blocking RFC 6455 :81 WebSocket Bridge Server
 *
 * Uses raw non-blocking LwIP BSD sockets (no WiFiServer/WiFiClient heap churn)
 * to mirror UART0 ASCII commands and telemetry on port 81 alongside `:82/stream`
 * MJPEG streaming while keeping Core 0 `usb_bridge_task` deterministic (<= 5 ms).
 */

#include <cstddef>
#include <cstdint>
#include <cstring>

namespace knex_edge {

constexpr uint16_t EDGE_WS_PORT = 81;
constexpr size_t EDGE_WS_MAX_CLIENTS = 2;
constexpr size_t EDGE_WS_MAX_PAYLOAD_BYTES = 512;
constexpr uint32_t EDGE_WS_SNDTIMEO_MS = 25;
constexpr uint32_t EDGE_WS_RX_MIN_INTERVAL_MS = 200;
constexpr uint32_t EDGE_WS_HANDSHAKE_TIMEOUT_MS = 3000;
constexpr const char *EDGE_WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

} // namespace knex_edge

#if defined(ESP_PLATFORM) && defined(EDGE_ENABLE_WIFI_MJPEG) && EDGE_ENABLE_WIFI_MJPEG

#include <cctype>
#include <cerrno>
#include <cstdio>

#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <esp_netif.h>
#include <esp_timer.h>
#include <lwip/netdb.h>
#include <lwip/sockets.h>
#include <mbedtls/base64.h>
#include <mbedtls/sha1.h>
#include <sys/time.h>

namespace knex_edge {

struct WsClientSlot {
  int fd = -1;
  bool handshake_done = false;
  uint32_t connect_ms = 0;
  char handshake_buf[512]{};
  size_t handshake_len = 0;
  uint8_t rx_buf[1024]{};
  size_t rx_len = 0;
  char text_buf[512]{};
  size_t text_len = 0;
};

class EdgeWsServer {
public:
  bool begin(uint16_t port = EDGE_WS_PORT) {
    port_ = port;
    started_ = true;
    return open_listen_socket();
  }

  void broadcast_text(const char *data, size_t len) {
    if (!started_ || data == nullptr || len == 0) return;
    while (len > 0 && (data[len - 1] == '\n' || data[len - 1] == '\r')) {
      --len;
    }
    if (len == 0) return;
    if (len > EDGE_WS_MAX_PAYLOAD_BYTES) {
      len = EDGE_WS_MAX_PAYLOAD_BYTES;
    }

    const bool droppable_rx = (len >= 3u && data[0] == 'R' && data[1] == 'X' && data[2] == ' ');
    if (droppable_rx) {
      const uint32_t now_ms = static_cast<uint32_t>(esp_timer_get_time() / 1000LL);
      if ((now_ms - last_rx_broadcast_ms_) < EDGE_WS_RX_MIN_INTERVAL_MS) {
        return;
      }
      last_rx_broadcast_ms_ = now_ms;
    }

    uint8_t frame[4 + EDGE_WS_MAX_PAYLOAD_BYTES];
    const size_t frame_len = build_frame(0x01, reinterpret_cast<const uint8_t *>(data), len, frame);
    if (frame_len == 0) return;

    const uint32_t max_retries = droppable_rx ? 0u : 20u;

    for (size_t i = 0; i < EDGE_WS_MAX_CLIENTS; ++i) {
      WsClientSlot &slot = clients_[i];
      if (slot.fd >= 0 && slot.handshake_done) {
        if (send_all(slot.fd, frame, frame_len, max_retries) < 0) {
          reset_slot(slot);
        }
      }
    }
  }

  template <typename LineHandler>
  void poll(LineHandler &&on_line) {
    if (!started_) return;
    if (!open_listen_socket()) return;

    // Drain active/closed/timed-out slots BEFORE accept() so RST-dropped slots reopen immediately.
    for (size_t i = 0; i < EDGE_WS_MAX_CLIENTS; ++i) {
      WsClientSlot &slot = clients_[i];
      if (slot.fd < 0) continue;

      if (!slot.handshake_done) {
        try_handshake(slot);
        if (slot.fd < 0 || !slot.handshake_done) continue;
      }

      if (slot.rx_len < sizeof(slot.rx_buf)) {
        const ssize_t n = lwip_recv(
            slot.fd, slot.rx_buf + slot.rx_len, sizeof(slot.rx_buf) - slot.rx_len, MSG_DONTWAIT);
        if (n > 0) {
          slot.rx_len += static_cast<size_t>(n);
        } else if (n == 0 || (n < 0 && errno != EAGAIN && errno != EWOULDBLOCK)) {
          reset_slot(slot);
          continue;
        }
      }

      process_rx_frames(slot, on_line);
    }

    // Accept up to EDGE_WS_MAX_CLIENTS pending connections non-blockingly
    for (size_t a = 0; a < EDGE_WS_MAX_CLIENTS; ++a) {
      struct sockaddr_in client_addr{};
      socklen_t addr_len = sizeof(client_addr);
      const int client_fd =
          lwip_accept(listen_fd_, reinterpret_cast<struct sockaddr *>(&client_addr), &addr_len);
      if (client_fd < 0) break;

      configure_client_socket(client_fd);
      bool placed = false;
      for (size_t i = 0; i < EDGE_WS_MAX_CLIENTS; ++i) {
        if (clients_[i].fd < 0) {
          reset_slot(clients_[i]);
          clients_[i].fd = client_fd;
          clients_[i].connect_ms = static_cast<uint32_t>(esp_timer_get_time() / 1000LL);
          try_handshake(clients_[i]);
          placed = true;
          break;
        }
      }
      if (!placed) {
        static constexpr char kBusyResp[] =
            "HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n";
        (void)lwip_send(client_fd, kBusyResp, sizeof(kBusyResp) - 1u, MSG_DONTWAIT);
        lwip_close(client_fd);
      }
    }
  }

private:
  bool open_listen_socket() {
    if (listen_fd_ >= 0) return true;
    (void)esp_netif_init();
    const int fd = lwip_socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (fd < 0) return false;

    int yes = 1;
    (void)lwip_setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof(yes));

    struct sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(port_);
    addr.sin_addr.s_addr = htonl(INADDR_ANY);

    if (lwip_bind(fd, reinterpret_cast<struct sockaddr *>(&addr), sizeof(addr)) != 0 ||
        lwip_listen(fd, 4) != 0) {
      lwip_close(fd);
      return false;
    }

    const int flags = lwip_fcntl(fd, F_GETFL, 0);
    if (flags >= 0) {
      (void)lwip_fcntl(fd, F_SETFL, flags | O_NONBLOCK);
    }

    listen_fd_ = fd;
    return true;
  }

  static void configure_client_socket(int fd) {
    int nodelay = 1;
    (void)lwip_setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &nodelay, sizeof(nodelay));

    struct timeval snd_tv{};
    snd_tv.tv_sec = EDGE_WS_SNDTIMEO_MS / 1000u;
    snd_tv.tv_usec = (EDGE_WS_SNDTIMEO_MS % 1000u) * 1000u;
    (void)lwip_setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &snd_tv, sizeof(snd_tv));

    const int flags = lwip_fcntl(fd, F_GETFL, 0);
    if (flags >= 0) {
      (void)lwip_fcntl(fd, F_SETFL, flags | O_NONBLOCK);
    }
  }

  static void reset_slot(WsClientSlot &slot) {
    if (slot.fd >= 0) {
      lwip_close(slot.fd);
      slot.fd = -1;
    }
    slot.handshake_done = false;
    slot.connect_ms = 0;
    slot.handshake_len = 0;
    slot.handshake_buf[0] = '\0';
    slot.rx_len = 0;
    slot.text_len = 0;
    slot.text_buf[0] = '\0';
  }

  static int send_all(int fd, const uint8_t *data, size_t len, uint32_t max_eagain_retries = 20u) {
    size_t sent = 0;
    uint32_t eagain_retries = 0;
    while (sent < len) {
      const ssize_t n = lwip_send(fd, data + sent, len - sent, 0);
      if (n > 0) {
        sent += static_cast<size_t>(n);
        eagain_retries = 0;
        continue;
      }
      if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
        if (++eagain_retries > max_eagain_retries) {
          return (sent > 0) ? -1 : 0;
        }
        vTaskDelay(1);
        continue;
      }
      return -1;
    }
    return 1;
  }

  static size_t build_frame(uint8_t opcode, const uint8_t *data, size_t len, uint8_t *out) {
    if (len > EDGE_WS_MAX_PAYLOAD_BYTES) return 0;
    size_t hlen = 0;
    out[0] = static_cast<uint8_t>(0x80u | (opcode & 0x0Fu));
    if (len <= 125u) {
      out[1] = static_cast<uint8_t>(len);
      hlen = 2u;
    } else {
      out[1] = 126u;
      out[2] = static_cast<uint8_t>((len >> 8) & 0xFFu);
      out[3] = static_cast<uint8_t>(len & 0xFFu);
      hlen = 4u;
    }
    if (len > 0 && data != nullptr) {
      std::memcpy(out + hlen, data, len);
    }
    return hlen + len;
  }

  static const char *find_header_ci(const char *haystack, size_t len, const char *needle) {
    const size_t nlen = std::strlen(needle);
    if (nlen == 0 || len < nlen) return nullptr;
    for (size_t i = 0; i <= len - nlen; ++i) {
      bool matched = true;
      for (size_t j = 0; j < nlen; ++j) {
        if (std::tolower(static_cast<unsigned char>(haystack[i + j])) !=
            std::tolower(static_cast<unsigned char>(needle[j]))) {
          matched = false;
          break;
        }
      }
      if (matched) return haystack + i;
    }
    return nullptr;
  }

  static void try_handshake(WsClientSlot &slot) {
    if (slot.handshake_len + 1u < sizeof(slot.handshake_buf)) {
      const ssize_t n = lwip_recv(
          slot.fd,
          slot.handshake_buf + slot.handshake_len,
          sizeof(slot.handshake_buf) - 1u - slot.handshake_len,
          MSG_DONTWAIT);
      if (n > 0) {
        slot.handshake_len += static_cast<size_t>(n);
        slot.handshake_buf[slot.handshake_len] = '\0';
      } else if (n == 0 || (n < 0 && errno != EAGAIN && errno != EWOULDBLOCK)) {
        reset_slot(slot);
        return;
      }
    }

    const uint32_t now_ms = static_cast<uint32_t>(esp_timer_get_time() / 1000LL);
    if ((now_ms - slot.connect_ms) > EDGE_WS_HANDSHAKE_TIMEOUT_MS) {
      reset_slot(slot);
      return;
    }

    if (slot.handshake_len == 0) {
      return;
    }

    const char *hdr_end = std::strstr(slot.handshake_buf, "\r\n\r\n");
    if (hdr_end == nullptr) {
      if (slot.handshake_len + 1u >= sizeof(slot.handshake_buf)) {
        reset_slot(slot);
      }
      return;
    }

    const size_t hdr_bytes = static_cast<size_t>(hdr_end - slot.handshake_buf) + 4u;
    const char *key_hdr = find_header_ci(slot.handshake_buf, hdr_bytes, "sec-websocket-key:");
    if (key_hdr == nullptr) {
      static constexpr char kBadReq[] =
          "HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n";
      (void)send_all(slot.fd, reinterpret_cast<const uint8_t *>(kBadReq), sizeof(kBadReq) - 1u);
      reset_slot(slot);
      return;
    }

    const char *val = key_hdr + 18;
    while (*val == ' ' || *val == '\t') {
      ++val;
    }
    const char *val_end = val;
    while (*val_end != '\0' && *val_end != '\r' && *val_end != '\n') {
      ++val_end;
    }
    while (val_end > val && (val_end[-1] == ' ' || val_end[-1] == '\t')) {
      --val_end;
    }

    char combined[128];
    const size_t klen = static_cast<size_t>(val_end - val);
    const size_t guid_len = std::strlen(EDGE_WS_GUID);
    if (klen == 0 || klen + guid_len >= sizeof(combined)) {
      reset_slot(slot);
      return;
    }
    std::memcpy(combined, val, klen);
    std::memcpy(combined + klen, EDGE_WS_GUID, guid_len + 1u);

    uint8_t sha1_out[20];
    mbedtls_sha1(reinterpret_cast<const unsigned char *>(combined), klen + guid_len, sha1_out);

    unsigned char b64_out[64];
    size_t b64_len = 0;
    mbedtls_base64_encode(b64_out, sizeof(b64_out), &b64_len, sha1_out, sizeof(sha1_out));
    b64_out[b64_len] = '\0';

    char resp[256];
    const int resp_len = std::snprintf(
        resp,
        sizeof(resp),
        "HTTP/1.1 101 Switching Protocols\r\n"
        "Upgrade: websocket\r\n"
        "Connection: Upgrade\r\n"
        "Sec-WebSocket-Accept: %s\r\n\r\n",
        reinterpret_cast<const char *>(b64_out));
    if (resp_len <= 0 ||
        send_all(slot.fd, reinterpret_cast<const uint8_t *>(resp), static_cast<size_t>(resp_len)) <
            0) {
      reset_slot(slot);
      return;
    }

    slot.handshake_done = true;
    if (slot.handshake_len > hdr_bytes) {
      const size_t extra = slot.handshake_len - hdr_bytes;
      const size_t copy_n = (extra <= sizeof(slot.rx_buf)) ? extra : sizeof(slot.rx_buf);
      std::memcpy(slot.rx_buf, slot.handshake_buf + hdr_bytes, copy_n);
      slot.rx_len = copy_n;
    }
    slot.handshake_len = 0;
    slot.handshake_buf[0] = '\0';
  }

  template <typename LineHandler>
  static void flush_text_lines(WsClientSlot &slot, bool fin, LineHandler &&on_line) {
    size_t start = 0;
    for (size_t i = 0; i < slot.text_len; ++i) {
      if (slot.text_buf[i] == '\n') {
        size_t end = i;
        while (end > start && slot.text_buf[end - 1] == '\r') {
          --end;
        }
        if (end > start) {
          slot.text_buf[end] = '\0';
          on_line(slot.text_buf + start);
        }
        start = i + 1u;
      }
    }
    if (start > 0) {
      const size_t rem = slot.text_len - start;
      if (rem > 0) {
        std::memmove(slot.text_buf, slot.text_buf + start, rem);
      }
      slot.text_len = rem;
    }
    if (fin && slot.text_len > 0) {
      size_t end = slot.text_len;
      while (end > 0 && (slot.text_buf[end - 1] == '\r' || slot.text_buf[end - 1] == '\n')) {
        --end;
      }
      if (end > 0) {
        slot.text_buf[end] = '\0';
        on_line(slot.text_buf);
      }
      slot.text_len = 0;
    }
  }

  template <typename LineHandler>
  static void process_rx_frames(WsClientSlot &slot, LineHandler &&on_line) {
    while (slot.fd >= 0 && slot.rx_len >= 2u) {
      const uint8_t b0 = slot.rx_buf[0];
      const uint8_t b1 = slot.rx_buf[1];
      const bool fin = (b0 & 0x80u) != 0;
      const uint8_t opcode = b0 & 0x0Fu;
      const bool masked = (b1 & 0x80u) != 0;
      size_t plen = b1 & 0x7Fu;
      size_t hdr_len = 2u;

      if (plen == 126u) {
        if (slot.rx_len < 4u) break;
        plen = (static_cast<size_t>(slot.rx_buf[2]) << 8) | slot.rx_buf[3];
        hdr_len = 4u;
      } else if (plen == 127u) {
        reset_slot(slot);
        break;
      }

      if (plen > EDGE_WS_MAX_PAYLOAD_BYTES) {
        reset_slot(slot);
        break;
      }

      const size_t mask_offset = hdr_len;
      if (masked) {
        hdr_len += 4u;
      }
      const size_t total_len = hdr_len + plen;
      if (slot.rx_len < total_len) break;

      uint8_t *payload = slot.rx_buf + hdr_len;
      if (masked) {
        const uint8_t *mask = slot.rx_buf + mask_offset;
        for (size_t j = 0; j < plen; ++j) {
          payload[j] ^= mask[j & 3u];
        }
      }

      if (opcode == 0x08u) {
        uint8_t close_frame[4];
        const size_t cf_len = build_frame(0x08, nullptr, 0, close_frame);
        (void)send_all(slot.fd, close_frame, cf_len);
        reset_slot(slot);
        break;
      } else if (opcode == 0x09u) {
        uint8_t pong_frame[4 + EDGE_WS_MAX_PAYLOAD_BYTES];
        const size_t pf_len = build_frame(0x0A, payload, plen, pong_frame);
        if (pf_len > 0 && send_all(slot.fd, pong_frame, pf_len) < 0) {
          reset_slot(slot);
          break;
        }
      } else if (opcode == 0x01u || opcode == 0x00u) {
        const size_t avail_text = sizeof(slot.text_buf) - 1u - slot.text_len;
        const size_t copy_n = (plen <= avail_text) ? plen : avail_text;
        if (copy_n > 0) {
          std::memcpy(slot.text_buf + slot.text_len, payload, copy_n);
          slot.text_len += copy_n;
        }
        flush_text_lines(slot, fin, on_line);
      }

      const size_t remaining = slot.rx_len - total_len;
      if (remaining > 0) {
        std::memmove(slot.rx_buf, slot.rx_buf + total_len, remaining);
      }
      slot.rx_len = remaining;
    }
  }

  uint16_t port_ = EDGE_WS_PORT;
  int listen_fd_ = -1;
  bool started_ = false;
  uint32_t last_rx_broadcast_ms_ = 0;
  WsClientSlot clients_[EDGE_WS_MAX_CLIENTS]{};
};

} // namespace knex_edge

#endif // ESP_PLATFORM && EDGE_ENABLE_WIFI_MJPEG
