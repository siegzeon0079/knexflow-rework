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
#include "usb/usb_host.h"

static constexpr uint16_t KNEX_VID = 0x2A3A;
static constexpr uint16_t KNEX_PID = 0x03E8;
static constexpr size_t KNEX_REPORT_SIZE = 64;
static constexpr uint32_t SERIAL_BAUD = 115200;
static constexpr uint16_t TCP_BRIDGE_PORT = 3333;

// USB Host state
static usb_host_client_handle_t g_client_hdl = nullptr;
static usb_device_handle_t g_dev_hdl = nullptr;
static uint8_t g_iface_num = 0;
static uint8_t g_ep_in = 0;
static uint8_t g_ep_out = 0;
static uint16_t g_ep_in_mps = KNEX_REPORT_SIZE;
static uint16_t g_ep_out_mps = KNEX_REPORT_SIZE;
static volatile bool g_hid_ready = false;

static usb_transfer_t *g_in_xfer = nullptr;
static usb_transfer_t *g_out_xfer = nullptr;
static SemaphoreHandle_t g_out_done_sem = nullptr;
static SemaphoreHandle_t g_io_mutex = nullptr;
static volatile esp_err_t g_out_status = ESP_OK;

// Optional Wi-Fi TCP bridge
static WiFiServer g_tcp_server(TCP_BRIDGE_PORT);
static WiFiClient g_tcp_client;
static bool g_tcp_started = false;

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

static void in_transfer_cb(usb_transfer_t *transfer) {
  if (!g_hid_ready || g_dev_hdl == nullptr) return;

  if (transfer->status == USB_TRANSFER_STATUS_COMPLETED && transfer->actual_num_bytes > 0) {
    uint8_t report[KNEX_REPORT_SIZE];
    memset(report, 0, KNEX_REPORT_SIZE);

    const uint8_t *src = transfer->data_buffer;
    size_t copy_len = transfer->actual_num_bytes;
    // Some HID stacks prepend 0x00 report ID (65 bytes)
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

  if (g_hid_ready && g_dev_hdl != nullptr && transfer->status != USB_TRANSFER_STATUS_NO_DEVICE) {
    usb_host_transfer_submit(transfer);
  }
}

static void out_transfer_cb(usb_transfer_t *transfer) {
  g_out_status = (transfer->status == USB_TRANSFER_STATUS_COMPLETED) ? ESP_OK : ESP_FAIL;
  if (g_out_done_sem) {
    xSemaphoreGive(g_out_done_sem);
  }
}

static void close_knex_device() {
  if (g_hid_ready) {
    g_hid_ready = false;
    emit_line("HID DISCONNECTED");
  }
  if (g_in_xfer) {
    usb_host_transfer_free(g_in_xfer);
    g_in_xfer = nullptr;
  }
  if (g_out_xfer) {
    usb_host_transfer_free(g_out_xfer);
    g_out_xfer = nullptr;
  }
  if (g_dev_hdl) {
    usb_host_interface_release(g_client_hdl, g_dev_hdl, g_iface_num);
    usb_host_device_close(g_client_hdl, g_dev_hdl);
    g_dev_hdl = nullptr;
  }
  g_ep_in = 0;
  g_ep_out = 0;
}

static bool configure_knex_device(uint8_t dev_addr) {
  usb_device_handle_t dev_hdl = nullptr;
  if (usb_host_device_open(g_client_hdl, dev_addr, &dev_hdl) != ESP_OK) {
    return false;
  }

  const usb_device_desc_t *dev_desc = nullptr;
  if (usb_host_get_device_descriptor(dev_hdl, &dev_desc) != ESP_OK || dev_desc == nullptr) {
    usb_host_device_close(g_client_hdl, dev_hdl);
    return false;
  }

  if (dev_desc->idVendor != KNEX_VID || dev_desc->idProduct != KNEX_PID) {
    usb_host_device_close(g_client_hdl, dev_hdl);
    return false;
  }

  const usb_config_desc_t *cfg_desc = nullptr;
  if (usb_host_get_active_config_descriptor(dev_hdl, &cfg_desc) != ESP_OK || cfg_desc == nullptr) {
    usb_host_device_close(g_client_hdl, dev_hdl);
    return false;
  }

  int offset = 0;
  uint8_t iface_num = 0;
  uint8_t ep_in = 0;
  uint8_t ep_out = 0;
  uint16_t ep_in_mps = KNEX_REPORT_SIZE;
  uint16_t ep_out_mps = KNEX_REPORT_SIZE;

  const uint8_t *p = reinterpret_cast<const uint8_t *>(cfg_desc);
  while (offset < cfg_desc->wTotalLength) {
    const usb_standard_desc_t *desc = reinterpret_cast<const usb_standard_desc_t *>(p + offset);
    if (desc->bLength == 0) break;
    if (desc->bDescriptorType == USB_B_DESCRIPTOR_TYPE_INTERFACE) {
      const usb_intf_desc_t *intf = reinterpret_cast<const usb_intf_desc_t *>(desc);
      iface_num = intf->bInterfaceNumber;
    } else if (desc->bDescriptorType == USB_B_DESCRIPTOR_TYPE_ENDPOINT) {
      const usb_ep_desc_t *ep = reinterpret_cast<const usb_ep_desc_t *>(desc);
      if ((ep->bmAttributes & USB_BM_ATTRIBUTES_XFERTYPE_MASK) == USB_BM_ATTRIBUTES_XFER_INT) {
        if (ep->bEndpointAddress & USB_B_ENDPOINT_ADDRESS_EP_DIR_MASK) {
          if (ep_in == 0) {
            ep_in = ep->bEndpointAddress;
            ep_in_mps = ep->wMaxPacketSize;
          }
        } else {
          if (ep_out == 0) {
            ep_out = ep->bEndpointAddress;
            ep_out_mps = ep->wMaxPacketSize;
          }
        }
      }
    }
    offset += desc->bLength;
  }

  if (ep_in == 0 || ep_out == 0) {
    usb_host_device_close(g_client_hdl, dev_hdl);
    return false;
  }

  if (usb_host_interface_claim(g_client_hdl, dev_hdl, iface_num, 0) != ESP_OK) {
    usb_host_device_close(g_client_hdl, dev_hdl);
    return false;
  }

  g_dev_hdl = dev_hdl;
  g_iface_num = iface_num;
  g_ep_in = ep_in;
  g_ep_out = ep_out;
  g_ep_in_mps = ep_in_mps > 0 ? ep_in_mps : KNEX_REPORT_SIZE;
  g_ep_out_mps = ep_out_mps > 0 ? ep_out_mps : KNEX_REPORT_SIZE;

  if (usb_host_transfer_alloc(g_ep_in_mps, 0, &g_in_xfer) != ESP_OK ||
      usb_host_transfer_alloc(g_ep_out_mps, 0, &g_out_xfer) != ESP_OK) {
    close_knex_device();
    return false;
  }

  g_in_xfer->device_handle = g_dev_hdl;
  g_in_xfer->bEndpointAddress = g_ep_in;
  g_in_xfer->callback = in_transfer_cb;
  g_in_xfer->context = nullptr;
  g_in_xfer->num_bytes = g_ep_in_mps;

  g_out_xfer->device_handle = g_dev_hdl;
  g_out_xfer->bEndpointAddress = g_ep_out;
  g_out_xfer->callback = out_transfer_cb;
  g_out_xfer->context = nullptr;

  g_hid_ready = true;
  emit_line("HID READY 2A3A:03E8");
  usb_host_transfer_submit(g_in_xfer);
  return true;
}

static void client_event_cb(const usb_host_client_event_msg_t *event_msg, void *arg) {
  (void)arg;
  if (event_msg->event == USB_HOST_CLIENT_EVENT_NEW_DEV) {
    if (!g_hid_ready) {
      configure_knex_device(event_msg->new_dev.address);
    }
  } else if (event_msg->event == USB_HOST_CLIENT_EVENT_DEV_GONE) {
    if (event_msg->dev_gone.dev_hdl == g_dev_hdl) {
      close_knex_device();
    }
  }
}

static void usb_host_lib_task(void *arg) {
  (void)arg;
  while (true) {
    uint32_t event_flags = 0;
    usb_host_lib_handle_events(portMAX_DELAY, &event_flags);
  }
}

static void usb_client_task(void *arg) {
  (void)arg;
  usb_host_client_config_t client_config = {
    .is_synchronous = false,
    .max_num_event_msg = 5,
    .async = {
      .client_event_callback = client_event_cb,
      .callback_arg = nullptr,
    },
  };
  if (usb_host_client_register(&client_config, &g_client_hdl) != ESP_OK) {
    emit_line("ERR usb_host_client_register failed");
    vTaskDelete(nullptr);
    return;
  }
  while (true) {
    usb_host_client_handle_events(g_client_hdl, portMAX_DELAY);
  }
}

static bool send_hid_out_report(const uint8_t *report64) {
  if (!g_hid_ready || g_dev_hdl == nullptr || g_out_xfer == nullptr) {
    return false;
  }
  size_t send_len = g_ep_out_mps < KNEX_REPORT_SIZE ? g_ep_out_mps : KNEX_REPORT_SIZE;
  memset(g_out_xfer->data_buffer, 0, g_ep_out_mps);
  memcpy(g_out_xfer->data_buffer, report64, send_len);
  g_out_xfer->num_bytes = send_len;

  xSemaphoreTake(g_out_done_sem, 0);
  if (usb_host_transfer_submit(g_out_xfer) != ESP_OK) {
    return false;
  }
  if (xSemaphoreTake(g_out_done_sem, pdMS_TO_TICKS(500)) != pdTRUE) {
    return false;
  }
  return g_out_status == ESP_OK;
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
    char buf[224];
    snprintf(
      buf,
      sizeof(buf),
      "STATUS {\"board\":\"ESP32-S3-N16R8\",\"hid_ready\":%s,\"vid\":%u,\"pid\":%u,\"uptime_ms\":%lu,\"ip\":\"%s\"}",
      g_hid_ready ? "true" : "false",
      static_cast<unsigned>(KNEX_VID),
      static_cast<unsigned>(KNEX_PID),
      static_cast<unsigned long>(millis()),
      ip.c_str()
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
    WiFi.mode(WIFI_STA);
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
  g_out_done_sem = xSemaphoreCreateBinary();

  const usb_host_config_t host_config = {
    .skip_phy_setup = false,
    .intr_flags = ESP_INTR_FLAG_LEVEL1,
  };
  if (usb_host_install(&host_config) == ESP_OK) {
    xTaskCreatePinnedToCore(usb_host_lib_task, "usb_host_lib", 4096, nullptr, 5, nullptr, 0);
    xTaskCreatePinnedToCore(usb_client_task, "usb_client", 4096, nullptr, 5, nullptr, 0);
  } else {
    emit_line("ERR usb_host_install failed");
  }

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

  delay(1);
}
