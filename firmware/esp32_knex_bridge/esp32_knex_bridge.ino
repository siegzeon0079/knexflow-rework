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
#include "web_fs_routes.h"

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

// Optional Wi-Fi TCP bridge & On-Chip Web Studio HTTP Server
static WiFiServer g_tcp_server(TCP_BRIDGE_PORT);
static WiFiClient g_tcp_client;
static bool g_tcp_started = false;

static WebServer g_http_server(HTTP_STUDIO_PORT);
static bool g_littlefs_mounted = false;
static bool g_ap_enabled = false;
static String g_ap_ssid = "";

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
  char buf[320];
  snprintf(
    buf,
    sizeof(buf),
    "{\"mode\":\"esp32-onchip\",\"board\":\"ESP32-S3-N16R8\",\"hid_ready\":%s,\"ws_port\":%u,\"ap_ip\":\"%s\",\"sta_ip\":\"%s\",\"littlefs\":%s}",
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
        g_http_server.sendHeader("Content-Encoding", "gzip");
        g_http_server.sendHeader("Cache-Control", "public, max-age=3600");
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
  Serial.println(line);
  if (g_tcp_client && g_tcp_client.connected()) {
    g_tcp_client.println(line);
  }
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
    emit_line("HID READY 2A3A:03E8");
  }
}

static void on_usb_device_disconnected(const EspUsbHostDeviceInfo &info) {
  if (g_hid_ready && info.address == g_knex_addr) {
    g_hid_ready = false;
    g_knex_addr = 0;
    emit_line("HID DISCONNECTED");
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

  char line[4 + KNEX_REPORT_SIZE * 2 + 2];
  memcpy(line, "RX ", 3);
  bytes_to_hex(report, KNEX_REPORT_SIZE, line + 3);
  emit_line(line);
}

static bool send_hid_out_report(const uint8_t *report64) {
  if (!g_hid_ready || g_knex_addr == 0) {
    return false;
  }
  return g_usb.sendHIDVendorOutput(report64, KNEX_REPORT_SIZE, g_knex_addr);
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
    char buf[360];
    snprintf(
      buf,
      sizeof(buf),
      "STATUS {\"board\":\"ESP32-S3-N16R8\",\"hid_ready\":%s,\"host_ok\":%s,\"client_ok\":%s,\"vid\":%u,\"pid\":%u,\"usb_devs\":%lu,\"last_vid\":%u,\"last_pid\":%u,\"uptime_ms\":%lu,\"ip\":\"%s\",\"ap_ip\":\"%s\",\"ap_ssid\":\"%s\"}",
      g_hid_ready ? "true" : "false",
      g_host_ok ? "true" : "false",
      g_client_ok ? "true" : "false",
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

  if (line.startsWith("TX ") || line.startsWith("tx ")) {
    String hex_part = line.substring(3);
    hex_part.trim();
    if (hex_part.length() != KNEX_REPORT_SIZE * 2) {
      emit_line("ERR invalid_report_length");
      return;
    }
    uint8_t report[KNEX_REPORT_SIZE];
    if (!hex_to_bytes(hex_part.c_str(), report, KNEX_REPORT_SIZE)) {
      emit_line("ERR invalid_hex");
      return;
    }
    if (!g_hid_ready) {
      emit_line("ERR hid_not_ready");
      return;
    }
    if (send_hid_out_report(report)) {
      emit_line("OK");
    } else {
      emit_line("ERR usb_tx_failed");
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

  emit_line("KNEXFLOW_BRIDGE READY");
}

static String g_serial_buf;
static String g_tcp_buf;

void loop() {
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

  delay(1);
}
