#pragma once

/**
 * K'NEX Flow — ESP-SR MultiNet Voice Command Intent & Deadman Lease State Machine
 */

#include <cstdint>
#include <algorithm>
#include "edge_vision_core.h"

namespace knex_edge {

enum class VoiceIntent : uint8_t {
  None = 0,
  Forward,
  Reverse,
  TurnLeft,
  TurnRight,
  Faster,
  Slower,
  Stop,
  BeaconGreen,
  BeaconYellow,
  BeaconRed,
  BeaconOff,
};

inline VoiceIntent intent_from_multinet_id(int command_id) {
  switch (command_id) {
    case 1:
    case 2:
    case 3:
      return VoiceIntent::Forward;
    case 4:
    case 5:
      return VoiceIntent::Reverse;
    case 6:
      return VoiceIntent::TurnLeft;
    case 7:
      return VoiceIntent::TurnRight;
    case 8:
    case 9:
      return VoiceIntent::Faster;
    case 10:
    case 11:
      return VoiceIntent::Slower;
    case 12:
    case 13:
    case 14:
      return VoiceIntent::Stop;
    case 15:
      return VoiceIntent::BeaconGreen;
    case 16:
      return VoiceIntent::BeaconYellow;
    case 17:
      return VoiceIntent::BeaconRed;
    case 18:
      return VoiceIntent::BeaconOff;
    default:
      return VoiceIntent::None;
  }
}

struct VoiceLeaseStep {
  bool emit_cb_stop = false;
  bool emit_ii_motors = false;
  bool emit_ij_beacon = false;
  int8_t left_speed = 0;
  int8_t right_speed = 0;
  uint8_t beacon_wire_color = 0;
};

class VoiceIntentController {
public:
  uint32_t wake_window_ms = 6000;
  uint32_t linear_lease_ms = 2000;
  uint32_t turn_lease_ms = 900;
  float min_confidence = 0.65f;
  float stop_min_confidence = 0.45f;
  float motor_noise_boost = 0.08f;
  int current_speed = 40;
  int speed_step = 15;

  void on_wake_word(uint32_t now_ms) {
    awake_ = true;
    wake_expires_at_ = now_ms + wake_window_ms;
  }

  bool is_awake() const { return awake_; }
  bool has_active_lease() const { return active_motion_ != VoiceIntent::None; }

  VoiceLeaseStep on_multinet_result(int command_id,
                                     float confidence,
                                     uint32_t now_ms,
                                     bool motors_active = false) {
    VoiceLeaseStep step;
    const VoiceIntent intent = intent_from_multinet_id(command_id);
    if (intent == VoiceIntent::None) {
      return step;
    }
    if (intent == VoiceIntent::Stop) {
      if (confidence < stop_min_confidence) {
        return step;
      }
      return on_intent(VoiceIntent::Stop, now_ms);
    }
    if (!awake_) {
      return step;
    }
    const bool noisy = (active_motion_ != VoiceIntent::None) || motors_active;
    const float effective_min = noisy
        ? std::min(0.95f, min_confidence + motor_noise_boost)
        : min_confidence;
    if (confidence < effective_min) {
      return step;
    }
    return on_intent(intent, now_ms);
  }

  VoiceLeaseStep on_intent(VoiceIntent intent, uint32_t now_ms) {
    VoiceLeaseStep step;
    if (intent == VoiceIntent::Stop) {
      active_motion_ = VoiceIntent::None;
      lease_expires_at_ = 0;
      step.emit_cb_stop = true;
      step.emit_ii_motors = true;
      step.left_speed = 0;
      step.right_speed = 0;
      return step;
    }

    if (!awake_) return step;
    wake_expires_at_ = now_ms + wake_window_ms;

    if (intent == VoiceIntent::Faster || intent == VoiceIntent::Slower) {
      const int delta = (intent == VoiceIntent::Faster) ? speed_step : -speed_step;
      current_speed = std::max(15, std::min(100, current_speed + delta));
      if (active_motion_ != VoiceIntent::None) {
        return emit_motion(active_motion_, now_ms);
      }
      return step;
    }

    if (intent == VoiceIntent::BeaconGreen || intent == VoiceIntent::BeaconYellow ||
        intent == VoiceIntent::BeaconRed || intent == VoiceIntent::BeaconOff) {
      step.emit_ij_beacon = true;
      step.beacon_wire_color = (intent == VoiceIntent::BeaconGreen) ? 1
          : (intent == VoiceIntent::BeaconRed) ? 2
          : (intent == VoiceIntent::BeaconYellow) ? 4 : 0;
      return step;
    }

    return emit_motion(intent, now_ms);
  }

  VoiceLeaseStep tick(uint32_t now_ms) {
    VoiceLeaseStep step;
    if (active_motion_ != VoiceIntent::None && now_ms >= lease_expires_at_) {
      active_motion_ = VoiceIntent::None;
      lease_expires_at_ = 0;
      step.emit_ii_motors = true;
      step.left_speed = 0;
      step.right_speed = 0;
    }
    if (awake_ && now_ms >= wake_expires_at_) {
      awake_ = false;
      wake_expires_at_ = 0;
    }
    return step;
  }

private:
  VoiceLeaseStep emit_motion(VoiceIntent intent, uint32_t now_ms) {
    VoiceLeaseStep step;
    active_motion_ = intent;
    const uint32_t lease = (intent == VoiceIntent::TurnLeft || intent == VoiceIntent::TurnRight)
        ? turn_lease_ms
        : linear_lease_ms;
    lease_expires_at_ = now_ms + lease;
    step.emit_ii_motors = true;
    if (intent == VoiceIntent::Forward) {
      step.left_speed = clamp_motor_speed(current_speed);
      step.right_speed = clamp_motor_speed(current_speed);
    } else if (intent == VoiceIntent::Reverse) {
      step.left_speed = clamp_motor_speed(-current_speed);
      step.right_speed = clamp_motor_speed(-current_speed);
    } else if (intent == VoiceIntent::TurnLeft) {
      step.left_speed = clamp_motor_speed(-current_speed);
      step.right_speed = clamp_motor_speed(current_speed);
    } else if (intent == VoiceIntent::TurnRight) {
      step.left_speed = clamp_motor_speed(current_speed);
      step.right_speed = clamp_motor_speed(-current_speed);
    }
    return step;
  }

  bool awake_ = false;
  uint32_t wake_expires_at_ = 0;
  uint32_t lease_expires_at_ = 0;
  VoiceIntent active_motion_ = VoiceIntent::None;
};

} // namespace knex_edge
