#pragma once

/**
 * K'NEX Flow — Portable C++17 USB-CDC ASCII Bridge Command Parser & Status Formatter
 * Mirrors esp32-edge/src/edge-bridge-protocol.js with zero heap allocation.
 */

#include <array>
#include <cctype>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include "edge_vision_core.h"

namespace knex_edge {

enum class EdgeVisionMode : uint8_t {
  Off = 0,
  Blob,
  Line,
  Bbox,
};

enum class EdgeTrackBehavior : uint8_t {
  Chase = 0,
  Turret = 1,
};

enum class AsciiCmdType : uint8_t {
  Invalid = 0,
  Ping,
  Status,
  EdgeArm,
  EdgeMode,
  EdgeColor,
  EdgeInvert,
  EdgeTrack,
  Tx,
  Txn,
  WifiSta,
  ApOff,
  ApOn,
};

struct AsciiCmdResult {
  AsciiCmdType type = AsciiCmdType::Invalid;
  bool armed = false;
  EdgeVisionMode mode = EdgeVisionMode::Off;
  TargetColor color = TargetColor::Red;
  uint8_t invert_mask = 0;
  EdgeTrackBehavior track_behavior = EdgeTrackBehavior::Chase;
  std::array<uint8_t, KNEX_REPORT_SIZE> report{};
  size_t report_len = 0;
  char arg1[64]{};
  char arg2[64]{};
};

namespace detail {

inline const char *skip_ws(const char *p) {
  while (*p != '\0' && std::isspace(static_cast<unsigned char>(*p))) {
    ++p;
  }
  return p;
}

inline const char *scan_token(const char *p, size_t &out_len) {
  const char *start = p;
  while (*p != '\0' && !std::isspace(static_cast<unsigned char>(*p))) {
    ++p;
  }
  out_len = static_cast<size_t>(p - start);
  return start;
}

inline bool token_iequals(const char *tok, size_t tok_len, const char *lit) {
  const size_t lit_len = std::strlen(lit);
  if (tok_len != lit_len) {
    return false;
  }
  for (size_t i = 0; i < tok_len; ++i) {
    const unsigned char a = static_cast<unsigned char>(tok[i]);
    const unsigned char b = static_cast<unsigned char>(lit[i]);
    if (std::toupper(a) != std::toupper(b)) {
      return false;
    }
  }
  return true;
}

inline int hex_nibble(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return 10 + (c - 'a');
  if (c >= 'A' && c <= 'F') return 10 + (c - 'A');
  return -1;
}

} // namespace detail

inline int8_t apply_motor_invert_bit(int8_t speed, uint8_t mask, uint8_t bit) {
  if (((mask >> bit) & 1u) == 0u || speed == 0) {
    return speed;
  }
  if (speed <= -100) return 100;
  if (speed >= 100) return -100;
  return static_cast<int8_t>(-speed);
}

inline void format_motor_invert_mask(uint8_t mask, char out[5]) {
  for (size_t i = 0; i < 4; ++i) {
    out[i] = (((mask >> i) & 1u) != 0u) ? '1' : '0';
  }
  out[4] = '\0';
}

inline const char *edge_vision_mode_name(EdgeVisionMode mode) {
  switch (mode) {
    case EdgeVisionMode::Off:  return "OFF";
    case EdgeVisionMode::Blob: return "BLOB";
    case EdgeVisionMode::Line: return "LINE";
    case EdgeVisionMode::Bbox: return "BBOX";
  }
  return "OFF";
}

inline const char *edge_track_behavior_name(EdgeTrackBehavior behavior) {
  switch (behavior) {
    case EdgeTrackBehavior::Chase:  return "CHASE";
    case EdgeTrackBehavior::Turret: return "TURRET";
  }
  return "CHASE";
}

inline const char *target_color_name(TargetColor color) {
  switch (color) {
    case TargetColor::Red:    return "red";
    case TargetColor::Green:  return "green";
    case TargetColor::Blue:   return "blue";
    case TargetColor::Yellow: return "yellow";
  }
  return "red";
}

inline AsciiCmdResult parse_edge_ascii_command(const char *line) {
  AsciiCmdResult res{};
  if (line == nullptr) {
    return res;
  }

  const char *p = detail::skip_ws(line);
  if (*p == '\0') {
    return res;
  }

  size_t cmd_len = 0;
  const char *cmd = detail::scan_token(p, cmd_len);
  p = detail::skip_ws(cmd + cmd_len);

  if (detail::token_iequals(cmd, cmd_len, "PING")) {
    if (*p == '\0') {
      res.type = AsciiCmdType::Ping;
    }
    return res;
  }

  if (detail::token_iequals(cmd, cmd_len, "STATUS")) {
    if (*p == '\0') {
      res.type = AsciiCmdType::Status;
    }
    return res;
  }

  // Remaining commands require at least one argument token.
  if (*p == '\0') {
    return res;
  }
  size_t arg_len = 0;
  const char *arg = detail::scan_token(p, arg_len);
  p = detail::skip_ws(arg + arg_len);

  if (detail::token_iequals(cmd, cmd_len, "WIFI")) {
    if (*p == '\0' || arg_len >= sizeof(res.arg1)) {
      return res;
    }
    size_t arg2_len = 0;
    const char *arg2 = detail::scan_token(p, arg2_len);
    p = detail::skip_ws(arg2 + arg2_len);
    if (*p != '\0' || arg2_len >= sizeof(res.arg2)) {
      return res;
    }
    std::memcpy(res.arg1, arg, arg_len);
    res.arg1[arg_len] = '\0';
    std::memcpy(res.arg2, arg2, arg2_len);
    res.arg2[arg2_len] = '\0';
    res.type = AsciiCmdType::WifiSta;
    return res;
  }

  if (*p != '\0') {
    return res;
  }

  if (detail::token_iequals(cmd, cmd_len, "AP")) {
    if (detail::token_iequals(arg, arg_len, "OFF")) {
      res.type = AsciiCmdType::ApOff;
    } else if (detail::token_iequals(arg, arg_len, "ON")) {
      res.type = AsciiCmdType::ApOn;
    }
    return res;
  }

  if (detail::token_iequals(cmd, cmd_len, "EDGE_ARM")) {
    if (arg_len == 1 && (arg[0] == '0' || arg[0] == '1')) {
      res.type = AsciiCmdType::EdgeArm;
      res.armed = (arg[0] == '1');
    }
    return res;
  }

  if (detail::token_iequals(cmd, cmd_len, "EDGE_MODE")) {
    if (detail::token_iequals(arg, arg_len, "OFF")) {
      res.type = AsciiCmdType::EdgeMode;
      res.mode = EdgeVisionMode::Off;
    } else if (detail::token_iequals(arg, arg_len, "BLOB")) {
      res.type = AsciiCmdType::EdgeMode;
      res.mode = EdgeVisionMode::Blob;
    } else if (detail::token_iequals(arg, arg_len, "LINE")) {
      res.type = AsciiCmdType::EdgeMode;
      res.mode = EdgeVisionMode::Line;
    } else if (detail::token_iequals(arg, arg_len, "BBOX")) {
      res.type = AsciiCmdType::EdgeMode;
      res.mode = EdgeVisionMode::Bbox;
    }
    return res;
  }

  if (detail::token_iequals(cmd, cmd_len, "EDGE_COLOR")) {
    if (detail::token_iequals(arg, arg_len, "RED")) {
      res.type = AsciiCmdType::EdgeColor;
      res.color = TargetColor::Red;
    } else if (detail::token_iequals(arg, arg_len, "GREEN")) {
      res.type = AsciiCmdType::EdgeColor;
      res.color = TargetColor::Green;
    } else if (detail::token_iequals(arg, arg_len, "BLUE")) {
      res.type = AsciiCmdType::EdgeColor;
      res.color = TargetColor::Blue;
    } else if (detail::token_iequals(arg, arg_len, "YELLOW")) {
      res.type = AsciiCmdType::EdgeColor;
      res.color = TargetColor::Yellow;
    }
    return res;
  }

  if (detail::token_iequals(cmd, cmd_len, "EDGE_INVERT")) {
    if (arg_len == 4) {
      uint8_t mask = 0;
      for (size_t i = 0; i < 4; ++i) {
        if (arg[i] == '1') {
          mask |= static_cast<uint8_t>(1u << i);
        } else if (arg[i] != '0') {
          return res;
        }
      }
      res.type = AsciiCmdType::EdgeInvert;
      res.invert_mask = mask;
    }
    return res;
  }

  if (detail::token_iequals(cmd, cmd_len, "EDGE_TRACK")) {
    if (detail::token_iequals(arg, arg_len, "CHASE")) {
      res.type = AsciiCmdType::EdgeTrack;
      res.track_behavior = EdgeTrackBehavior::Chase;
    } else if (detail::token_iequals(arg, arg_len, "TURRET")) {
      res.type = AsciiCmdType::EdgeTrack;
      res.track_behavior = EdgeTrackBehavior::Turret;
    }
    return res;
  }

  const bool is_tx = detail::token_iequals(cmd, cmd_len, "TX");
  const bool is_txn = !is_tx && detail::token_iequals(cmd, cmd_len, "TXN");
  if (is_tx || is_txn) {
    if (arg_len < 2 || arg_len > 128 || (arg_len % 2) != 0) {
      return res;
    }
    const size_t byte_count = arg_len / 2;
    for (size_t i = 0; i < byte_count; ++i) {
      const int hi = detail::hex_nibble(arg[i * 2]);
      const int lo = detail::hex_nibble(arg[i * 2 + 1]);
      if (hi < 0 || lo < 0) {
        res.report.fill(0);
        return res;
      }
      res.report[i] = static_cast<uint8_t>((hi << 4) | lo);
    }
    res.report_len = KNEX_REPORT_SIZE;
    res.type = is_tx ? AsciiCmdType::Tx : AsciiCmdType::Txn;
    return res;
  }

  return res;
}

inline int format_edge_status_line(
    char *out,
    size_t cap,
    bool armed,
    EdgeVisionMode mode,
    TargetColor color,
    uint32_t sram_free_kb,
    float fps,
    bool usb_ok,
    uint32_t max_usb_tick_us,
    EdgeTrackBehavior track_behavior = EdgeTrackBehavior::Chase,
    uint8_t invert_mask = 0) {
  if (out == nullptr || cap == 0) {
    return -1;
  }
  char invert_str[5];
  format_motor_invert_mask(invert_mask, invert_str);
  return std::snprintf(
      out,
      cap,
      "STATUS arm=%d mode=%s color=%s sram_free_kb=%lu fps=%.1f usb_ok=%d max_usb_tick_us=%lu track=%s invert=%s\n",
      armed ? 1 : 0,
      edge_vision_mode_name(mode),
      target_color_name(color),
      static_cast<unsigned long>(sram_free_kb),
      static_cast<double>(fps),
      usb_ok ? 1 : 0,
      static_cast<unsigned long>(max_usb_tick_us),
      edge_track_behavior_name(track_behavior),
      invert_str);
}

} // namespace knex_edge
