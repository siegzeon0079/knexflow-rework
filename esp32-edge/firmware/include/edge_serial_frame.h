#pragma once

/**
 * K'NEX Flow — USB Serial Binary Frame Protocol & Mutex-Guarded Streamer
 * Generic escaped 0x02 / 0x03 / 0x10 (b ^ 0x20) framing so binary JPEG +
 * DetectionBox payloads multiplex cleanly over UART0 alongside ASCII K'NEX
 * bridge lines ('PONG', 'STATUS', 'RX ...', 'OK').
 */

#include <cstdint>
#include <cstddef>
#include <cstdio>
#include <cstring>

namespace knex_edge {

constexpr uint8_t FRAME_START_BYTE = 0x02;
constexpr uint8_t FRAME_END_BYTE   = 0x03;
constexpr uint8_t ESCAPE_BYTE      = 0x10;
constexpr uint8_t ESCAPE_XOR       = 0x20;

struct DetectionBox {
  uint16_t x = 0;
  uint16_t y = 0;
  uint16_t width = 0;
  uint16_t height = 0;
  float value = 0.0f;
  char label[32] = {0};
};

template <typename WriteByteFn>
inline void write_escaped_byte(uint8_t b, WriteByteFn &&write_byte) {
  if (b == FRAME_START_BYTE || b == FRAME_END_BYTE || b == ESCAPE_BYTE) {
    write_byte(ESCAPE_BYTE);
    write_byte(static_cast<uint8_t>(b ^ ESCAPE_XOR));
  } else {
    write_byte(b);
  }
}

template <typename WriteByteFn>
inline void write_u32_le_escaped(uint32_t v, WriteByteFn &&write_byte) {
  write_escaped_byte(static_cast<uint8_t>(v & 0xFFu), write_byte);
  write_escaped_byte(static_cast<uint8_t>((v >> 8) & 0xFFu), write_byte);
  write_escaped_byte(static_cast<uint8_t>((v >> 16) & 0xFFu), write_byte);
  write_escaped_byte(static_cast<uint8_t>((v >> 24) & 0xFFu), write_byte);
}

inline int format_detection_boxes_json(
    char *out_buf,
    size_t out_cap,
    const DetectionBox *boxes,
    size_t box_count) {
  if (!out_buf || out_cap == 0) return 0;
  int len = std::snprintf(out_buf, out_cap, "{\"boxes\":[");
  if (len < 0) return 0;
  for (size_t i = 0; i < box_count && static_cast<size_t>(len) < out_cap; ++i) {
    int n = std::snprintf(
        out_buf + len,
        out_cap - static_cast<size_t>(len),
        "%s{\"x\":%u,\"y\":%u,\"width\":%u,\"height\":%u,\"label\":\"%s\",\"confidence\":%.3f}",
        i ? "," : "",
        boxes[i].x,
        boxes[i].y,
        boxes[i].width,
        boxes[i].height,
        boxes[i].label,
        boxes[i].value);
    if (n < 0) break;
    len += n;
  }
  if (static_cast<size_t>(len) < out_cap) {
    int tail = std::snprintf(out_buf + len, out_cap - static_cast<size_t>(len), "]}");
    if (tail > 0) len += tail;
  }
  return len;
}

template <typename WriteByteFn>
inline void emit_vision_serial_frame(
    const DetectionBox *boxes,
    size_t box_count,
    const uint8_t *jpeg_buf,
    size_t jpeg_len,
    WriteByteFn &&write_byte) {
  char json_buf[512];
  const int json_len = format_detection_boxes_json(json_buf, sizeof(json_buf), boxes, box_count);

  write_byte(FRAME_START_BYTE);
  write_u32_le_escaped(static_cast<uint32_t>(json_len), write_byte);
  for (int i = 0; i < json_len; ++i) {
    write_escaped_byte(static_cast<uint8_t>(json_buf[i]), write_byte);
  }
  write_u32_le_escaped(static_cast<uint32_t>(jpeg_len), write_byte);
  for (size_t i = 0; i < jpeg_len; ++i) {
    write_escaped_byte(jpeg_buf[i], write_byte);
  }
  write_byte(FRAME_END_BYTE);
}

} // namespace knex_edge
