/**
 * K'NEX Flow — ESP32-S3-N16R8 Dual USB-C Bridge Firmware (Milestone 49 / Task 49.3)
 *
 * Target Hardware:
 *   ESP32-S3-DevKitC-1 N16R8 (16 MB Flash, 8 MB Octal PSRAM) with Dual USB-C:
 *     - Port 1 (CH343 UART USB-C): Host PC / Web Serial / Python SDK (115200 baud)
 *     - Port 2 (Native USB-OTG USB-C, GPIO19/GPIO20): USB Host for K'NEX Control Box
 *       (VID: 0x2A3A, PID: 0x03E8)
 *
 * Protocol (Hex-Line Framed over UART Serial & Optional Wi-Fi TCP :3333):
 *   Host -> ESP32:
 *     PING\n                  -> PONG\n
 *     STATUS\n                -> STATUS {"board":"ESP32-S3-N16R8","hid_ready":...}\n
 *     TX <128-hex-chars>\n    -> OK\n (or ERR <msg>\n)
 *     WIFI <ssid> <pass>\n    -> OK\n / ERR\n
 *   ESP32 -> Host:
 *     RX <128-hex-chars>\n    -> 64-byte HID IN report from K'NEX Control Box
 *     HID READY 2A3A:03E8\n   -> Control Box attached on USB-OTG host port
 *     HID DISCONNECTED\n      -> Control Box detached
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <LittleFS.h>
#include <EspUsbHost.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include <mbedtls/sha1.h>
#include <mbedtls/base64.h>
#include "web_fs_routes.h"
#include "esp32_audio_offload.h"

static constexpr uint16_t KNEX_VID = 0x2A3A;
static constexpr uint16_t KNEX_PID = 0x03E8;
static constexpr size_t KNEX_REPORT_SIZE = 64;
static constexpr uint32_t SERIAL_BAUD = 115200;
static constexpr uint16_t TCP_BRIDGE_PORT = 3333;
static constexpr uint16_t HTTP_STUDIO_PORT = 80;
static constexpr uint16_t WS_BRIDGE_PORT = 81;

// USB Host state (via EspUsbHost)
static EspUsbHost g_usb;
static volatile bool g_hid_ready = false;
static volatile bool g_host_ok = false;
static volatile bool g_client_ok = false;
static volatile uint8_t g_knex_addr = 0;
static volatile uint32_t g_usb_new_dev_count = 0;
static volatile uint16_t g_last_vid = 0;
static volatile uint16_t g_last_pid = 0;

static SemaphoreHandle_t g_io_mutex = nullptr;
static SemaphoreHandle_t g_hid_ack_sem = nullptr;
static QueueHandle_t g_hid_rx_queue = nullptr;
static volatile bool g_waiting_hid_ack = false;
static volatile bool g_hid_ack_nak = false;
static volatile bool g_pending_connect_event = false;
static volatile bool g_pending_disconnect_event = false;

// Optional Wi-Fi TCP bridge & On-Chip Web Studio HTTP Server
static WiFiServer g_tcp_server(TCP_BRIDGE_PORT);
static WiFiClient g_tcp_client;
static bool g_tcp_started = false;

static WebServer g_http_server(HTTP_STUDIO_PORT);
static bool g_littlefs_mounted = false;
static bool g_ap_enabled = false;
static String g_ap_ssid = "";

// Lightweight RFC 6455 WebSocket Server on port 81
static constexpr size_t MAX_WS_CLIENTS = 4;
struct WsClientSlot {
  WiFiClient client;
  bool handshake_done = false;
  String handshake_buf;
  String rx_text_buf;
};
static WiFiServer g_ws_server(WS_BRIDGE_PORT);
static WsClientSlot g_ws_clients[MAX_WS_CLIENTS];
static bool g_ws_started = false;

// BLE GATT Nordic UART Service (NUS) Bridge (Milestone 80 / Task 80.1)
static const char *KNEX_BLE_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
static const char *KNEX_BLE_CHAR_TX_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
static const char *KNEX_BLE_CHAR_RX_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

static BLEServer *g_ble_server = nullptr;
static BLECharacteristic *g_ble_rx_char = nullptr;
static volatile bool g_ble_connected = false;
static volatile uint16_t g_ble_mtu = 23;
static String g_ble_buf;
static SemaphoreHandle_t g_ble_mutex = nullptr;

class KnexBleServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *pServer) override {
    g_ble_connected = true;
    uint16_t peer_mtu = pServer->getPeerMTU(pServer->getConnId());
    if (peer_mtu >= 23) {
      g_ble_mtu = peer_mtu;
    }
  }

  void onDisconnect(BLEServer *pServer) override {
    g_ble_connected = false;
    g_ble_mtu = 23;
    BLEDevice::startAdvertising();
  }
};

class KnexBleTxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *pCharacteristic) override {
    String val = pCharacteristic->getValue();
    if (val.length() == 0) return;
    if (g_ble_mutex) xSemaphoreTake(g_ble_mutex, portMAX_DELAY);
    g_ble_buf += val;
    if (g_ble_mutex) xSemaphoreGive(g_ble_mutex);
  }
};

static void ble_notify_line(const char *line) {
  if (!g_ble_connected || g_ble_rx_char == nullptr || line == nullptr) return;
  String msg = String(line) + "\n";
  uint16_t mtu = g_ble_mtu;
  if (g_ble_server != nullptr) {
    uint16_t peer_mtu = g_ble_server->getPeerMTU(g_ble_server->getConnId());
    if (peer_mtu >= 23) {
      mtu = peer_mtu;
      g_ble_mtu = peer_mtu;
    }
  }
  size_t chunk_max = (mtu > 3) ? static_cast<size_t>(mtu - 3) : 20;
  if (chunk_max > 244) chunk_max = 244;

  const uint8_t *bytes = reinterpret_cast<const uint8_t *>(msg.c_str());
  size_t total = msg.length();
  size_t offset = 0;
  while (offset < total && g_ble_connected) {
    size_t n = total - offset;
    if (n > chunk_max) n = chunk_max;
    g_ble_rx_char->setValue(const_cast<uint8_t *>(bytes + offset), n);
    g_ble_rx_char->notify();
    offset += n;
  }
}

static void ws_reset_slot(WsClientSlot &slot) {
  if (slot.client) {
    slot.client.stop();
  }
  slot.handshake_done = false;
  slot.handshake_buf = "";
  slot.rx_text_buf = "";
}

static bool ws_read_exact(WiFiClient &c, uint8_t *buf, size_t len, uint32_t timeout_ms = 50) {
  size_t got = 0;
  unsigned long t0 = millis();
  while (got < len) {
    int avail = c.available();
    if (avail > 0) {
      int n = c.read(buf + got, len - got);
      if (n > 0) {
        got += static_cast<size_t>(n);
        continue;
      }
    }
    if (!c.connected() || (millis() - t0) >= timeout_ms) {
      return false;
    }
    delay(1);
  }
  return true;
}

static void ws_send_frame(WiFiClient &c, uint8_t opcode, const uint8_t *data, size_t len) {
  if (!c) return;
  uint8_t header[4];
  size_t hlen = 0;
  header[0] = static_cast<uint8_t>(0x80 | (opcode & 0x0F));
  if (len <= 125) {
    header[1] = static_cast<uint8_t>(len);
    hlen = 2;
  } else if (len <= 65535) {
    header[1] = 126;
    header[2] = static_cast<uint8_t>((len >> 8) & 0xFF);
    header[3] = static_cast<uint8_t>(len & 0xFF);
    hlen = 4;
  } else {
    return;
  }
  if (len <= 512) {
    uint8_t frame[4 + 512];
    memcpy(frame, header, hlen);
    if (len > 0 && data != nullptr) {
      memcpy(frame + hlen, data, len);
    }
    c.write(frame, hlen + len);
  } else {
    c.write(header, hlen);
    if (len > 0 && data != nullptr) {
      c.write(data, len);
    }
  }
}

static void ws_broadcast_text(const char *line) {
  if (!g_ws_started || line == nullptr) return;
  size_t len = strlen(line);
  for (size_t i = 0; i < MAX_WS_CLIENTS; ++i) {
    if (g_ws_clients[i].handshake_done && g_ws_clients[i].client) {
      ws_send_frame(g_ws_clients[i].client, 0x01, reinterpret_cast<const uint8_t *>(line), len);
    }
  }
}

static String ws_compute_accept_key(const String &client_key) {
  static const char WS_GUID[] = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
  String combined = client_key + WS_GUID;
  uint8_t sha1_out[20];
  mbedtls_sha1(reinterpret_cast<const unsigned char *>(combined.c_str()), combined.length(), sha1_out);
  unsigned char b64_out[64];
  size_t b64_len = 0;
  mbedtls_base64_encode(b64_out, sizeof(b64_out), &b64_len, sha1_out, sizeof(sha1_out));
  b64_out[b64_len] = '\0';
  return String(reinterpret_cast<const char *>(b64_out));
}

static bool ws_try_handshake(WsClientSlot &slot) {
  while (slot.client.available() > 0) {
    char c = static_cast<char>(slot.client.read());
    slot.handshake_buf += c;
    if (slot.handshake_buf.length() > 2048) {
      ws_reset_slot(slot);
      return false;
    }
    if (slot.handshake_buf.endsWith("\r\n\r\n")) {
      String lower = slot.handshake_buf;
      lower.toLowerCase();
      int key_pos = lower.indexOf("sec-websocket-key:");
      if (key_pos < 0) {
        slot.client.print("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
        ws_reset_slot(slot);
        return false;
      }
      int val_start = key_pos + 18;
      int val_end = slot.handshake_buf.indexOf("\r\n", val_start);
      if (val_end < 0) {
        ws_reset_slot(slot);
        return false;
      }
      String client_key = slot.handshake_buf.substring(val_start, val_end);
      client_key.trim();
      String accept_key = ws_compute_accept_key(client_key);

      slot.client.print("HTTP/1.1 101 Switching Protocols\r\n");
      slot.client.print("Upgrade: websocket\r\n");
      slot.client.print("Connection: Upgrade\r\n");
      slot.client.print("Sec-WebSocket-Accept: ");
      slot.client.print(accept_key);
      slot.client.print("\r\n\r\n");

      slot.handshake_done = true;
      slot.handshake_buf = "";
      return true;
    }
  }
  return false;
}

static String default_ap_ssid() {
  uint64_t mac = ESP.getEfuseMac();
  uint16_t suffix = static_cast<uint16_t>((mac >> 32) & 0xFFFF);
  char buf[32];
  snprintf(buf, sizeof(buf), "KNEXFlow-Bridge-%04X", static_cast<unsigned>(suffix));
  return String(buf);
}

static bool start_soft_ap(const String &ssid, const String &pass = "") {
  WiFi.mode(WIFI_AP_STA);
  bool ok = pass.length() >= 8
    ? WiFi.softAP(ssid.c_str(), pass.c_str())
    : WiFi.softAP(ssid.c_str());
  if (ok) {
    g_ap_enabled = true;
    g_ap_ssid = ssid;
  }
  return ok;
}

static void handle_http_status() {
  String sta_ip = WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString() : "";
  String ap_ip = g_ap_enabled ? WiFi.softAPIP().toString() : "";
  char buf[352];
  snprintf(
    buf,
    sizeof(buf),
    "{\"mode\":\"esp32-onchip\",\"board\":\"ESP32-S3-N16R8\",\"hid_ready\":%s,\"audio_offload\":true,\"ws_port\":%u,\"ap_ip\":\"%s\",\"sta_ip\":\"%s\",\"littlefs\":%s}",
    g_hid_ready ? "true" : "false",
    static_cast<unsigned>(WS_BRIDGE_PORT),
    ap_ip.c_str(),
    sta_ip.c_str(),
    g_littlefs_mounted ? "true" : "false"
  );
  g_http_server.sendHeader("Cache-Control", "no-store");
  g_http_server.send(200, "application/json", buf);
}

static void handle_http_static() {
  String uri = g_http_server.uri();
  int q_idx = uri.indexOf('?');
  if (q_idx >= 0) {
    uri = uri.substring(0, q_idx);
  }
  if (uri == "/" || uri.length() == 0) {
    uri = "/index.html";
  }

  if (g_littlefs_mounted) {
    const WebFsRoute *route = find_web_fs_route(uri.c_str());
    if (route && LittleFS.exists(route->fs_path)) {
      File f = LittleFS.open(route->fs_path, "r");
      if (f) {
        // WebServer::streamFile() automatically adds "Content-Encoding: gzip"
        // when f.name() ends with ".gz" (unless contentType is application/x-gzip
        // or application/octet-stream). Avoid duplicate Content-Encoding headers
        // which cause ERR_CONTENT_DECODING_FAILED in browsers.
        if (strcmp(route->mime_type, "application/octet-stream") == 0 ||
            strcmp(route->mime_type, "application/x-gzip") == 0) {
          g_http_server.sendHeader("Content-Encoding", "gzip");
        }
        if (uri == "/index.html") {
          g_http_server.sendHeader("Cache-Control", "no-cache");
        } else {
          g_http_server.sendHeader("Cache-Control", "public, max-age=3600");
        }
        g_http_server.streamFile(f, route->mime_type);
        f.close();
        return;
      }
    }
  }

  if (uri == "/index.html") {
    String html = "<!doctype html><html><head><meta charset='utf-8'><title>K'NEX Flow ESP32-S3 Bridge</title></head>"
                  "<body style='font-family:sans-serif;background:#0f172a;color:#e2e8f0;padding:2rem'>"
                  "<h1>K'NEX Flow ESP32-S3 Bridge</h1>"
                  "<p>LittleFS Web Studio assets are not flashed yet. Run <code>knexflow esp32 --build-fs --flash-fs</code>.</p>"
                  "<p>HID Ready: " + String(g_hid_ready ? "true" : "false") + "</p>"
                  "</body></html>";
    g_http_server.send(200, "text/html; charset=utf-8", html);
    return;
  }

  g_http_server.send(404, "text/plain", "Not Found");
}

static void emit_line(const char *line) {
  if (g_io_mutex) xSemaphoreTake(g_io_mutex, portMAX_DELAY);
  size_t len = line ? strlen(line) : 0;
  if (!g_ble_connected || Serial.availableForWrite() >= static_cast<int>(len + 2)) {
    Serial.println(line);
  }
  if (g_tcp_client && g_tcp_client.connected()) {
    g_tcp_client.println(line);
  }
  ws_broadcast_text(line);
  ble_notify_line(line);
  if (g_io_mutex) xSemaphoreGive(g_io_mutex);
}

static void bytes_to_hex(const uint8_t *buf, size_t len, char *out_hex) {
  static const char HEX_DIGITS[] = "0123456789abcdef";
  for (size_t i = 0; i < len; ++i) {
    out_hex[i * 2] = HEX_DIGITS[(buf[i] >> 4) & 0x0F];
    out_hex[i * 2 + 1] = HEX_DIGITS[buf[i] & 0x0F];
  }
  out_hex[len * 2] = '\0';
}

static int hex_nibble(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return 10 + (c - 'a');
  if (c >= 'A' && c <= 'F') return 10 + (c - 'A');
  return -1;
}

static bool hex_to_bytes(const char *hex, uint8_t *out_buf, size_t expected_bytes) {
  for (size_t i = 0; i < expected_bytes; ++i) {
    int hi = hex_nibble(hex[i * 2]);
    int lo = hex_nibble(hex[i * 2 + 1]);
    if (hi < 0 || lo < 0) return false;
    out_buf[i] = static_cast<uint8_t>((hi << 4) | lo);
  }
  return true;
}

static void on_usb_device_connected(const EspUsbHostDeviceInfo &info) {
  g_usb_new_dev_count++;
  g_last_vid = info.vid;
  g_last_pid = info.pid;
  if (info.vid == KNEX_VID && info.pid == KNEX_PID) {
    g_knex_addr = info.address;
    g_hid_ready = true;
    g_pending_connect_event = true;
  }
}

static void on_usb_device_disconnected(const EspUsbHostDeviceInfo &info) {
  if (g_hid_ready && info.address == g_knex_addr) {
    g_hid_ready = false;
    g_knex_addr = 0;
    g_pending_disconnect_event = true;
  }
}

static void on_hid_input(const EspUsbHostHIDInput &input) {
  if (input.vid != KNEX_VID || input.pid != KNEX_PID) return;
  if (input.data == nullptr || input.length == 0) return;

  uint8_t report[KNEX_REPORT_SIZE];
  memset(report, 0, KNEX_REPORT_SIZE);

  const uint8_t *src = input.data;
  size_t copy_len = input.length;
  if (copy_len == KNEX_REPORT_SIZE + 1 && src[0] == 0x00) {
    src += 1;
    copy_len = KNEX_REPORT_SIZE;
  } else if (copy_len > KNEX_REPORT_SIZE) {
    copy_len = KNEX_REPORT_SIZE;
  }
  memcpy(report, src, copy_len);

  if (g_waiting_hid_ack) {
    if ((report[1] == 0x4F || report[1] == 0x4E) && g_hid_ack_sem != nullptr) {
      g_hid_ack_nak = (report[1] == 0x4E);
      xSemaphoreGive(g_hid_ack_sem);
    }
    return;
  }

  if (g_hid_rx_queue != nullptr) {
    if (xQueueSend(g_hid_rx_queue, report, 0) != pdTRUE) {
      uint8_t dropped[KNEX_REPORT_SIZE];
      xQueueReceive(g_hid_rx_queue, dropped, 0);
      xQueueSend(g_hid_rx_queue, report, 0);
    }
  }
}

static bool send_hid_out_report(const uint8_t *report64) {
  if (!g_hid_ready || g_knex_addr == 0) {
    return false;
  }
  return g_usb.sendHIDVendorOutput(report64, KNEX_REPORT_SIZE, g_knex_addr);
}

static bool wait_hid_ack(uint32_t timeout_ms) {
  if (g_hid_ack_sem == nullptr) return false;
  if (xSemaphoreTake(g_hid_ack_sem, pdMS_TO_TICKS(timeout_ms)) != pdTRUE) {
    return false;
  }
  return !g_hid_ack_nak;
}

static void handle_command_line(String line) {
  line.trim();
  if (line.length() == 0) return;

  if (line.equalsIgnoreCase("PING")) {
    emit_line("PONG");
    return;
  }

  if (line.equalsIgnoreCase("STATUS")) {
    String ip = WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString() : "";
    String ap_ip = g_ap_enabled ? WiFi.softAPIP().toString() : "";
    bool fs_index = g_littlefs_mounted && LittleFS.exists("/w/003.gz");
    char buf[416];
    snprintf(
      buf,
      sizeof(buf),
      "STATUS {\"board\":\"ESP32-S3-N16R8\",\"hid_ready\":%s,\"host_ok\":%s,\"client_ok\":%s,\"audio_offload\":true,\"littlefs\":%s,\"fs_index\":%s,\"vid\":%u,\"pid\":%u,\"usb_devs\":%lu,\"last_vid\":%u,\"last_pid\":%u,\"uptime_ms\":%lu,\"ip\":\"%s\",\"ap_ip\":\"%s\",\"ap_ssid\":\"%s\"}",
      g_hid_ready ? "true" : "false",
      g_host_ok ? "true" : "false",
      g_client_ok ? "true" : "false",
      g_littlefs_mounted ? "true" : "false",
      fs_index ? "true" : "false",
      static_cast<unsigned>(KNEX_VID),
      static_cast<unsigned>(KNEX_PID),
      static_cast<unsigned long>(g_usb_new_dev_count),
      static_cast<unsigned>(g_last_vid),
      static_cast<unsigned>(g_last_pid),
      static_cast<unsigned long>(millis()),
      ip.c_str(),
      ap_ip.c_str(),
      g_ap_ssid.c_str()
    );
    emit_line(buf);
    return;
  }

  if (line.startsWith("TXN ") || line.startsWith("txn ") || line.startsWith("TX ") || line.startsWith("tx ")) {
    bool silent_ok = line.startsWith("TXN ") || line.startsWith("txn ");
    String hex_part = line.substring(silent_ok ? 4 : 3);
    hex_part.trim();
    size_t hex_len = hex_part.length();
    if (hex_len < 2 || hex_len > KNEX_REPORT_SIZE * 2 || (hex_len % 2) != 0) {
      emit_line("ERR invalid_report_length");
      return;
    }
    uint8_t report[KNEX_REPORT_SIZE];
    memset(report, 0, KNEX_REPORT_SIZE);
    if (!hex_to_bytes(hex_part.c_str(), report, hex_len / 2)) {
      emit_line("ERR invalid_hex");
      return;
    }
    if (!g_hid_ready) {
      emit_line("ERR hid_not_ready");
      return;
    }
    if (send_hid_out_report(report)) {
      if (!silent_ok) {
        emit_line("OK");
      }
    } else {
      emit_line("ERR usb_tx_failed");
    }
    return;
  }

  if (line.startsWith("AUDIO_STAGE ")) {
    if (!g_hid_ready) {
      emit_line("ERR hid_not_ready");
      return;
    }
    String rest = line.substring(12);
    rest.trim();
    int sp1 = rest.indexOf(' ');
    int sp2 = (sp1 > 0) ? rest.indexOf(' ', sp1 + 1) : -1;
    if (sp1 <= 0 || sp2 <= sp1) {
      emit_line("ERR usage_audio_stage");
      return;
    }
    int slot = rest.substring(0, sp1).toInt();
    uint32_t sample_rate = static_cast<uint32_t>(rest.substring(sp1 + 1, sp2).toInt());
    String specs = rest.substring(sp2 + 1);
    specs.trim();

    if (g_hid_ack_sem != nullptr) {
      xSemaphoreTake(g_hid_ack_sem, 0);
    }
    g_hid_ack_nak = false;
    g_waiting_hid_ack = true;
    uint32_t sound_len = 0;
    uint32_t sound_sum = 0;
    String err_msg;
    bool ok = esp32_stage_audio_offload(
      slot,
      sample_rate,
      specs,
      send_hid_out_report,
      wait_hid_ack,
      &sound_len,
      &sound_sum,
      err_msg
    );
    g_waiting_hid_ack = false;
    if (ok) {
      char ok_buf[64];
      snprintf(ok_buf, sizeof(ok_buf), "OK %lu %lu", static_cast<unsigned long>(sound_len), static_cast<unsigned long>(sound_sum));
      emit_line(ok_buf);
    } else {
      String err_line = String("ERR ") + err_msg;
      emit_line(err_line.c_str());
    }
    return;
  }

  if (line.equalsIgnoreCase("AP OFF")) {
    WiFi.softAPdisconnect(true);
    g_ap_enabled = false;
    g_ap_ssid = "";
    WiFi.mode(WIFI_STA);
    emit_line("OK AP OFF");
    return;
  }

  if (line.startsWith("AP ")) {
    String rest = line.substring(3);
    rest.trim();
    if (rest.length() == 0) {
      emit_line("ERR usage_ap_ssid_pass");
      return;
    }
    int sp = rest.indexOf(' ');
    String ssid = sp > 0 ? rest.substring(0, sp) : rest;
    String pass = sp > 0 ? rest.substring(sp + 1) : "";
    pass.trim();
    if (start_soft_ap(ssid, pass)) {
      String ok = String("OK ") + WiFi.softAPIP().toString();
      emit_line(ok.c_str());
    } else {
      emit_line("ERR ap_start_failed");
    }
    return;
  }

  if (line.startsWith("WIFI ")) {
    String rest = line.substring(5);
    rest.trim();
    int sp = rest.indexOf(' ');
    if (sp <= 0) {
      emit_line("ERR usage_wifi_ssid_pass");
      return;
    }
    String ssid = rest.substring(0, sp);
    String pass = rest.substring(sp + 1);
    WiFi.mode(g_ap_enabled ? WIFI_AP_STA : WIFI_STA);
    WiFi.begin(ssid.c_str(), pass.c_str());
    unsigned long t0 = millis();
    while (WiFi.status() != WL_CONNECTED && (millis() - t0) < 8000) {
      delay(100);
    }
    if (WiFi.status() == WL_CONNECTED) {
      if (!g_tcp_started) {
        g_tcp_server.begin();
        g_tcp_started = true;
      }
      String ok = String("OK ") + WiFi.localIP().toString();
      emit_line(ok.c_str());
    } else {
      emit_line("ERR wifi_connect_timeout");
    }
    return;
  }

  emit_line("ERR unknown_command");
}

void setup() {
  Serial.begin(SERIAL_BAUD);
  g_io_mutex = xSemaphoreCreateMutex();
  g_hid_ack_sem = xSemaphoreCreateBinary();
  g_hid_rx_queue = xQueueCreate(32, KNEX_REPORT_SIZE);

  g_usb.onDeviceConnected(on_usb_device_connected);
  g_usb.onDeviceDisconnected(on_usb_device_disconnected);
  g_usb.onHIDInput(on_hid_input);

  if (g_usb.begin()) {
    g_host_ok = true;
    g_client_ok = true;
  } else {
    emit_line("ERR esp_usb_host_begin_failed");
  }

  start_soft_ap(default_ap_ssid());
  g_littlefs_mounted = LittleFS.begin(false);
  g_http_server.on("/api/esp32/status", HTTP_GET, handle_http_status);
  g_http_server.onNotFound(handle_http_static);
  g_http_server.begin();

  g_ws_server.begin();
  g_ws_started = true;

  g_ble_mutex = xSemaphoreCreateMutex();
  BLEDevice::init("KNEXFlow-Bridge");
  BLEDevice::setMTU(247);
  g_ble_server = BLEDevice::createServer();
  g_ble_server->setCallbacks(new KnexBleServerCallbacks());
  BLEService *ble_service = g_ble_server->createService(KNEX_BLE_SERVICE_UUID);
  BLECharacteristic *ble_tx_char = ble_service->createCharacteristic(
    KNEX_BLE_CHAR_TX_UUID,
    BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR
  );
  ble_tx_char->setCallbacks(new KnexBleTxCallbacks());
  g_ble_rx_char = ble_service->createCharacteristic(
    KNEX_BLE_CHAR_RX_UUID,
    BLECharacteristic::PROPERTY_NOTIFY
  );
  g_ble_rx_char->addDescriptor(new BLE2902());
  ble_service->start();
  BLEAdvertising *ble_adv = BLEDevice::getAdvertising();
  ble_adv->addServiceUUID(KNEX_BLE_SERVICE_UUID);
  ble_adv->setScanResponse(true);
  BLEDevice::startAdvertising();

  emit_line("KNEXFLOW_BRIDGE READY");
}

static void ws_poll_server() {
  if (!g_ws_started) return;

  WiFiClient incoming = g_ws_server.accept();
  if (incoming) {
    incoming.setNoDelay(true);
    bool placed = false;
    for (size_t i = 0; i < MAX_WS_CLIENTS; ++i) {
      if (!g_ws_clients[i].client || !g_ws_clients[i].client.connected()) {
        ws_reset_slot(g_ws_clients[i]);
        g_ws_clients[i].client = incoming;
        placed = true;
        break;
      }
    }
    if (!placed) {
      incoming.stop();
    }
  }

  for (size_t i = 0; i < MAX_WS_CLIENTS; ++i) {
    WsClientSlot &slot = g_ws_clients[i];
    if (!slot.client) continue;
    if (!slot.client.connected()) {
      ws_reset_slot(slot);
      continue;
    }

    if (!slot.handshake_done) {
      ws_try_handshake(slot);
      continue;
    }

    while (slot.client.available() >= 2) {
      uint8_t hdr[2];
      if (!ws_read_exact(slot.client, hdr, 2)) {
        ws_reset_slot(slot);
        break;
      }
      bool fin = (hdr[0] & 0x80) != 0;
      uint8_t opcode = hdr[0] & 0x0F;
      bool masked = (hdr[1] & 0x80) != 0;
      uint64_t plen = hdr[1] & 0x7F;

      if (plen == 126) {
        uint8_t ext[2];
        if (!ws_read_exact(slot.client, ext, 2)) {
          ws_reset_slot(slot);
          break;
        }
        plen = (static_cast<uint64_t>(ext[0]) << 8) | ext[1];
      } else if (plen == 127) {
        ws_reset_slot(slot);
        break;
      }

      if (plen > 1024) {
        ws_reset_slot(slot);
        break;
      }

      uint8_t mask[4] = {0, 0, 0, 0};
      if (masked && !ws_read_exact(slot.client, mask, 4)) {
        ws_reset_slot(slot);
        break;
      }

      uint8_t payload[1025];
      if (plen > 0 && !ws_read_exact(slot.client, payload, static_cast<size_t>(plen))) {
        ws_reset_slot(slot);
        break;
      }
      if (masked) {
        for (size_t j = 0; j < plen; ++j) {
          payload[j] ^= mask[j % 4];
        }
      }
      payload[plen] = '\0';

      if (opcode == 0x08) {
        ws_send_frame(slot.client, 0x08, nullptr, 0);
        ws_reset_slot(slot);
        break;
      } else if (opcode == 0x09) {
        ws_send_frame(slot.client, 0x0A, payload, static_cast<size_t>(plen));
      } else if (opcode == 0x01 || opcode == 0x00) {
        slot.rx_text_buf += reinterpret_cast<const char *>(payload);
        int nl = slot.rx_text_buf.indexOf('\n');
        while (nl >= 0) {
          String cmd = slot.rx_text_buf.substring(0, nl);
          slot.rx_text_buf = slot.rx_text_buf.substring(nl + 1);
          handle_command_line(cmd);
          nl = slot.rx_text_buf.indexOf('\n');
        }
        if (fin && slot.rx_text_buf.length() > 0) {
          String cmd = slot.rx_text_buf;
          slot.rx_text_buf = "";
          handle_command_line(cmd);
        }
      }
    }
  }
}

static String g_serial_buf;
static String g_tcp_buf;

void loop() {
  if (g_pending_connect_event) {
    g_pending_connect_event = false;
    emit_line("HID READY 2A3A:03E8");
  }
  if (g_pending_disconnect_event) {
    g_pending_disconnect_event = false;
    emit_line("HID DISCONNECTED");
  }
  if (g_hid_rx_queue != nullptr) {
    uint8_t report[KNEX_REPORT_SIZE];
    char line[4 + KNEX_REPORT_SIZE * 2 + 2];
    memcpy(line, "RX ", 3);
    size_t drained = 0;
    while (drained < 16 && xQueueReceive(g_hid_rx_queue, report, 0) == pdTRUE) {
      bytes_to_hex(report, KNEX_REPORT_SIZE, line + 3);
      emit_line(line);
      drained++;
    }
  }

  while (Serial.available() > 0) {
    char c = static_cast<char>(Serial.read());
    if (c == '\n') {
      handle_command_line(g_serial_buf);
      g_serial_buf = "";
    } else if (c != '\r') {
      g_serial_buf += c;
    }
  }

  if (g_tcp_started) {
    if (!g_tcp_client || !g_tcp_client.connected()) {
      WiFiClient next = g_tcp_server.accept();
      if (next) {
        next.setNoDelay(true);
        g_tcp_client = next;
      }
    }
    if (g_tcp_client && g_tcp_client.connected()) {
      while (g_tcp_client.available() > 0) {
        char c = static_cast<char>(g_tcp_client.read());
        if (c == '\n') {
          handle_command_line(g_tcp_buf);
          g_tcp_buf = "";
        } else if (c != '\r') {
          g_tcp_buf += c;
        }
      }
    }
  }

  g_http_server.handleClient();
  ws_poll_server();

  if (g_ble_mutex) xSemaphoreTake(g_ble_mutex, portMAX_DELAY);
  int ble_nl = g_ble_buf.indexOf('\n');
  while (ble_nl >= 0) {
    String cmd = g_ble_buf.substring(0, ble_nl);
    g_ble_buf = g_ble_buf.substring(ble_nl + 1);
    if (g_ble_mutex) xSemaphoreGive(g_ble_mutex);
    cmd.replace("\r", "");
    handle_command_line(cmd);
    if (g_ble_mutex) xSemaphoreTake(g_ble_mutex, portMAX_DELAY);
    ble_nl = g_ble_buf.indexOf('\n');
  }
  if (g_ble_mutex) xSemaphoreGive(g_ble_mutex);

  delay(1);
}
