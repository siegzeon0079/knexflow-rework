#pragma once

/**
 * K'NEX Flow — ESP32-S3-DevKitC-1 N16R8 / CAMERA_MODEL_ESP32S3_EYE Edge Pinmap
 *
 * Verified DVP camera + NeoPixel + SDMMC pinout for user's ESP32-S3 DVP
 * hardware, paired with compile-time static_assert guards protecting:
 *   - GPIO 19, 20 : Native USB-OTG Host (EspUsbHost -> K'NEX 2A3A:03E8)
 *   - GPIO 26..32 : Internal QIO SPI Flash
 *   - GPIO 33..37 : 8 MB Octal (OPI) PSRAM (SPIIO4..7 + SPIDQS)
 *   - GPIO 43, 44 : CH343 UART0 host bridge
 *   - GPIO 45     : VDD_SPI strapping pin
 */

namespace knex_edge {

// --- Reserved System / Bus GPIOs ---
constexpr int PIN_USB_OTG_DM = 19;
constexpr int PIN_USB_OTG_DP = 20;
constexpr int PIN_UART0_TX   = 43;
constexpr int PIN_UART0_RX   = 44;

constexpr bool is_reserved_s3_n16r8_pin(int gpio) {
  if (gpio < 0) return false;
  if (gpio == PIN_USB_OTG_DM || gpio == PIN_USB_OTG_DP) return true;
  if (gpio >= 22 && gpio <= 37) return true; // Unbonded (22-25), Flash (26-32), OPI PSRAM (33-37)
  if (gpio == PIN_UART0_TX || gpio == PIN_UART0_RX) return true;
  if (gpio == 45) return true; // VDD_SPI strapping
  return false;
}

// --- CAMERA_MODEL_ESP32S3_EYE DVP Pins ---
constexpr int CAM_PIN_PWDN   = -1;
constexpr int CAM_PIN_RESET  = -1;
constexpr int CAM_PIN_XCLK   = 15;
constexpr int CAM_PIN_SIOD   = 4;
constexpr int CAM_PIN_SIOC   = 5;
constexpr int CAM_PIN_Y9_D7  = 16;
constexpr int CAM_PIN_Y8_D6  = 17;
constexpr int CAM_PIN_Y7_D5  = 18;
constexpr int CAM_PIN_Y6_D4  = 12;
constexpr int CAM_PIN_Y5_D3  = 10;
constexpr int CAM_PIN_Y4_D2  = 8;
constexpr int CAM_PIN_Y3_D1  = 9;
constexpr int CAM_PIN_Y2_D0  = 11;
constexpr int CAM_PIN_VSYNC  = 6;
constexpr int CAM_PIN_HREF   = 7;
constexpr int CAM_PIN_PCLK   = 13;
constexpr int CAM_PULLUP_B   = 14;

// --- Onboard Peripherals & Expansion ---
constexpr int PIN_NEOPIXEL   = 48;
constexpr int PIN_SDMMC_CMD  = 38;
constexpr int PIN_SDMMC_CLK  = 39;
constexpr int PIN_SDMMC_D0   = 40;

// --- Audio Mic (INMP441 I2S or On-Board PDM) ---
constexpr int PIN_I2S_BCLK   = 41;
constexpr int PIN_I2S_WS     = 42;
constexpr int PIN_I2S_DIN    = 2;

// Compile-time bus protection assertions
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_XCLK),  "CAM XCLK collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_SIOD),  "CAM SIOD collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_SIOC),  "CAM SIOC collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_Y9_D7), "CAM D7 collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_Y8_D6), "CAM D6 collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_Y7_D5), "CAM D5 collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_Y6_D4), "CAM D4 collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_Y5_D3), "CAM D3 collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_Y4_D2), "CAM D2 collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_Y3_D1), "CAM D1 collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_Y2_D0), "CAM D0 collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_VSYNC), "CAM VSYNC collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_HREF),  "CAM HREF collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(CAM_PIN_PCLK),  "CAM PCLK collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(PIN_NEOPIXEL),  "NeoPixel collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(PIN_SDMMC_CMD), "SDMMC CMD collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(PIN_SDMMC_CLK), "SDMMC CLK collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(PIN_SDMMC_D0),  "SDMMC D0 collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(PIN_I2S_BCLK),  "I2S BCLK collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(PIN_I2S_WS),    "I2S WS collides with reserved S3-N16R8 bus");
static_assert(!is_reserved_s3_n16r8_pin(PIN_I2S_DIN),   "I2S DIN collides with reserved S3-N16R8 bus");

} // namespace knex_edge
