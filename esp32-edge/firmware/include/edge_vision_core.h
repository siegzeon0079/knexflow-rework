#pragma once

/**
 * K'NEX Flow — Portable C++17 Edge Vision Core & 64-Byte HID Report Builders
 * Converts RGB565 color blobs or generic DetectionBox regions into exact
 * 64-byte K'NEX Control Box ('II', 'CB', 'IJ') HID reports.
 */

#include <array>
#include <cstdint>
#include <cstddef>
#include <algorithm>
#include <cmath>
#include "edge_serial_frame.h"

namespace knex_edge {

constexpr size_t KNEX_REPORT_SIZE = 64;

inline int8_t clamp_motor_speed(int v) {
  if (v > 100) return 100;
  if (v < -100) return -100;
  return static_cast<int8_t>(v);
}

inline std::array<uint8_t, KNEX_REPORT_SIZE> knex_build_ii_report(
    int speed_a, int speed_b, int speed_c, int speed_d) {
  std::array<uint8_t, KNEX_REPORT_SIZE> report{};
  report[0] = 0x49; // 'I'
  report[1] = 0x49; // 'I'
  const int speeds[4] = {speed_a, speed_b, speed_c, speed_d};
  for (int i = 0; i < 4; ++i) {
    const size_t offset = 2 + static_cast<size_t>(i) * 6;
    report[offset] = 1; // Indefinite; speed 0 actively stops
    // bytes [offset+1..offset+4] = 0.0f BE
    report[offset + 5] = static_cast<uint8_t>(clamp_motor_speed(speeds[i]));
  }
  return report;
}

inline std::array<uint8_t, KNEX_REPORT_SIZE> knex_build_cb_report() {
  std::array<uint8_t, KNEX_REPORT_SIZE> report{};
  report[0] = 0x43; // 'C'
  report[1] = 0x42; // 'B'
  return report;
}

inline std::array<uint8_t, KNEX_REPORT_SIZE> knex_build_beacon_ij_report(uint8_t wire_color) {
  std::array<uint8_t, KNEX_REPORT_SIZE> report{};
  report[0] = 0x49; // 'I'
  report[1] = 0x4A; // 'J'
  report[2] = 1;
  report[3] = wire_color;
  report[4] = 1;
  report[5] = wire_color;
  return report;
}

struct VisionDriveResult {
  bool detected = false;
  int8_t left_speed = 0;
  int8_t right_speed = 0;
  bool target_reached = false;
  float cx_norm = 0.0f;
  float area_ratio = 0.0f;
};

struct VisionDriveConfig {
  uint16_t frame_width = 320;
  uint16_t frame_height = 240;
  float min_confidence = 0.50f;
  int base_speed = 38;
  float kp_turn = 32.0f;
  float deadband = 0.08f;
  float stop_area_ratio = 0.18f;
  int search_spin_speed = 0;
  bool turret_mode = false;
};

enum class TargetColor : uint8_t {
  Red = 0,
  Green = 1,
  Blue = 2,
  Yellow = 3,
};

inline bool detect_rgb565_blob(
    const uint16_t *rgb565,
    uint16_t width,
    uint16_t height,
    TargetColor color,
    uint32_t min_pixels,
    DetectionBox &out_box) {
  if (!rgb565 || width == 0 || height == 0) return false;
  uint32_t count = 0;
  uint16_t min_x = width;
  uint16_t min_y = height;
  uint16_t max_x = 0;
  uint16_t max_y = 0;

  for (uint16_t y = 0; y < height; ++y) {
    const uint32_t row = static_cast<uint32_t>(y) * width;
    for (uint16_t x = 0; x < width; ++x) {
      const uint16_t p = rgb565[row + x];
      const int r = ((p >> 11) & 0x1F) * 255 / 31;
      const int g = ((p >> 5) & 0x3F) * 255 / 63;
      const int b = (p & 0x1F) * 255 / 31;
      bool hit = false;
      switch (color) {
        case TargetColor::Red:
          hit = (r > 130 && (r - g) > 45 && (r - b) > 45);
          break;
        case TargetColor::Green:
          hit = (g > 110 && (g - r) > 35 && (g - b) > 35);
          break;
        case TargetColor::Blue:
          hit = (b > 120 && (b - r) > 40 && (b - g) > 30);
          break;
        case TargetColor::Yellow:
          hit = (r > 140 && g > 140 && b < 95 && std::abs(r - g) < 55);
          break;
      }
      if (hit) {
        ++count;
        if (x < min_x) min_x = x;
        if (y < min_y) min_y = y;
        if (x > max_x) max_x = x;
        if (y > max_y) max_y = y;
      }
    }
  }

  if (count < min_pixels) return false;
  out_box.x = min_x;
  out_box.y = min_y;
  out_box.width = static_cast<uint16_t>(max_x - min_x + 1);
  out_box.height = static_cast<uint16_t>(max_y - min_y + 1);
  out_box.value = 1.0f;
  const char *label = (color == TargetColor::Red) ? "red"
      : (color == TargetColor::Green) ? "green"
      : (color == TargetColor::Blue) ? "blue" : "yellow";
  std::snprintf(out_box.label, sizeof(out_box.label), "%s", label);
  return true;
}

struct LineCentroidResult {
  bool detected = false;
  float offset_norm = 0.0f;
  float heading_delta = 0.0f;
};

inline LineCentroidResult detect_rgb565_line_centroid(
    const uint16_t *rgb565,
    uint16_t width,
    uint16_t height,
    bool dark_line = true,
    uint8_t luma_threshold = 90) {
  LineCentroidResult out;
  if (!rgb565 || width == 0 || height == 0) return out;

  struct BandSpec {
    uint16_t y_start;
    uint16_t y_end;
    float weight;
  };
  const BandSpec bands[3] = {
    {static_cast<uint16_t>(height * 0.55f), static_cast<uint16_t>(height * 0.65f), 0.25f},
    {static_cast<uint16_t>(height * 0.70f), static_cast<uint16_t>(height * 0.80f), 0.35f},
    {static_cast<uint16_t>(height * 0.85f), static_cast<uint16_t>(height * 0.95f), 0.40f},
  };

  bool band_detected[3] = {false, false, false};
  float band_cx[3] = {0.0f, 0.0f, 0.0f};
  float weighted_sum = 0.0f;
  float weight_total = 0.0f;

  for (int i = 0; i < 3; ++i) {
    uint64_t luma_sum = 0;
    int min_luma = 255;
    int max_luma = 0;
    uint32_t band_pixels = 0;
    const uint16_t y_end = std::min(bands[i].y_end, height);

    for (uint16_t y = bands[i].y_start; y < y_end; ++y) {
      const uint32_t row = static_cast<uint32_t>(y) * width;
      for (uint16_t x = 0; x < width; ++x) {
        const uint16_t p = rgb565[row + x];
        const int r = ((p >> 11) & 0x1F) * 255 / 31;
        const int g = ((p >> 5) & 0x3F) * 255 / 63;
        const int b = (p & 0x1F) * 255 / 31;
        const int luma = (r * 77 + g * 150 + b * 29) >> 8;
        luma_sum += static_cast<uint64_t>(luma);
        if (luma < min_luma) min_luma = luma;
        if (luma > max_luma) max_luma = luma;
        ++band_pixels;
      }
    }

    uint64_t sum_x = 0;
    uint32_t count = 0;
    if (band_pixels > 0 && (max_luma - min_luma) >= 25) {
      const int mean_luma = static_cast<int>(luma_sum / band_pixels);
      const int eff_threshold = dark_line
          ? std::min(static_cast<int>(luma_threshold), (mean_luma * 68) / 100)
          : std::max(static_cast<int>(luma_threshold), (mean_luma * 132 + 99) / 100);
      for (uint16_t y = bands[i].y_start; y < y_end; ++y) {
        const uint32_t row = static_cast<uint32_t>(y) * width;
        for (uint16_t x = 0; x < width; ++x) {
          const uint16_t p = rgb565[row + x];
          const int r = ((p >> 11) & 0x1F) * 255 / 31;
          const int g = ((p >> 5) & 0x3F) * 255 / 63;
          const int b = (p & 0x1F) * 255 / 31;
          const int luma = (r * 77 + g * 150 + b * 29) >> 8;
          const bool hit = dark_line ? (luma <= eff_threshold) : (luma >= eff_threshold);
          if (hit) {
            sum_x += x;
            ++count;
          }
        }
      }
    }

    if (band_pixels > 0 && count >= 6 && (count * 100u) <= (band_pixels * 60u)) {
      band_detected[i] = true;
      band_cx[i] = (static_cast<float>(sum_x) / static_cast<float>(count) / static_cast<float>(width)) * 2.0f - 1.0f;
      weighted_sum += band_cx[i] * bands[i].weight;
      weight_total += bands[i].weight;
    }
  }

  out.detected = (weight_total > 0.0f);
  out.offset_norm = out.detected ? (weighted_sum / weight_total) : 0.0f;
  out.heading_delta = (band_detected[0] && band_detected[2]) ? (band_cx[0] - band_cx[2]) : 0.0f;
  return out;
}

inline VisionDriveResult compute_line_drive(
    const LineCentroidResult &line,
    const VisionDriveConfig &cfg = {},
    float kd_turn = 12.0f) {
  VisionDriveResult out;
  if (!line.detected) {
    if (cfg.search_spin_speed > 0) {
      out.left_speed = clamp_motor_speed(cfg.search_spin_speed);
      out.right_speed = clamp_motor_speed(-cfg.search_spin_speed);
    }
    return out;
  }

  out.detected = true;
  out.cx_norm = line.offset_norm;
  const float err = (std::fabs(line.offset_norm) < cfg.deadband) ? 0.0f : line.offset_norm;
  const float steer = err * cfg.kp_turn + line.heading_delta * kd_turn;
  out.left_speed = clamp_motor_speed(static_cast<int>(std::lround(cfg.base_speed + steer)));
  out.right_speed = clamp_motor_speed(static_cast<int>(std::lround(cfg.base_speed - steer)));
  return out;
}

inline VisionDriveResult compute_bbox_drive(
    const DetectionBox *boxes,
    size_t count,
    const VisionDriveConfig &cfg = {}) {
  VisionDriveResult out;
  const float frame_area = static_cast<float>(cfg.frame_width) * static_cast<float>(cfg.frame_height);
  if (frame_area <= 1.0f || boxes == nullptr || count == 0) {
    if (cfg.search_spin_speed > 0) {
      out.left_speed = clamp_motor_speed(cfg.search_spin_speed);
      out.right_speed = clamp_motor_speed(-cfg.search_spin_speed);
    }
    return out;
  }

  const DetectionBox *best = nullptr;
  float best_score = -1.0f;
  for (size_t i = 0; i < count; ++i) {
    if (boxes[i].value < cfg.min_confidence) continue;
    const float area = static_cast<float>(boxes[i].width) * static_cast<float>(boxes[i].height);
    const float score = boxes[i].value * 1000.0f + area / frame_area;
    if (score > best_score) {
      best_score = score;
      best = &boxes[i];
    }
  }

  if (best == nullptr) {
    if (cfg.search_spin_speed > 0) {
      out.left_speed = clamp_motor_speed(cfg.search_spin_speed);
      out.right_speed = clamp_motor_speed(-cfg.search_spin_speed);
    }
    return out;
  }

  out.detected = true;
  const float cx = static_cast<float>(best->x) + static_cast<float>(best->width) * 0.5f;
  out.cx_norm = (cx / static_cast<float>(cfg.frame_width)) * 2.0f - 1.0f;
  out.area_ratio = (static_cast<float>(best->width) * static_cast<float>(best->height)) / frame_area;

  if (!cfg.turret_mode && out.area_ratio >= cfg.stop_area_ratio) {
    out.target_reached = true;
    out.left_speed = 0;
    out.right_speed = 0;
    return out;
  }

  const float err = (std::fabs(out.cx_norm) < cfg.deadband) ? 0.0f : out.cx_norm;
  if (cfg.turret_mode && err == 0.0f) {
    out.target_reached = true;
  }
  const float steer = err * cfg.kp_turn;
  const int effective_base = cfg.turret_mode ? 0 : cfg.base_speed;
  out.left_speed = clamp_motor_speed(static_cast<int>(std::lround(effective_base + steer)));
  out.right_speed = clamp_motor_speed(static_cast<int>(std::lround(effective_base - steer)));
  return out;
}

} // namespace knex_edge
