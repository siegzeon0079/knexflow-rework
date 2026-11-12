# K'NEX Flow — Cross-Platform USB HID Permissions & Setup Guide

This guide covers setup and permission provisioning for the K'NEX Flow Robotics Control Box (VID: `0x2A3A`, PID: `0x03E8`) across Linux, macOS, and Windows.

---

## 1. Linux & Raspberry Pi (udev Rules)

On Linux, raw USB HID access (`/dev/hidraw*`) is restricted to the `root` superuser by default. Non-root users or classroom lab environments must install udev permission rules.

### Quick Setup via CLI (Recommended)
Run the built-in setup helper with `sudo`:
```bash
sudo knexflow setup-linux-permissions
```
This automatically writes the rules file to `/etc/udev/rules.d/99-knexflow.rules` and reloads the udev subsystem.

### Manual Setup
1. Copy [tools/99-knexflow.rules](../tools/99-knexflow.rules) to `/etc/udev/rules.d/`:
   ```bash
   sudo cp tools/99-knexflow.rules /etc/udev/rules.d/99-knexflow.rules
   ```
2. Reload udev rules and trigger device updates:
   ```bash
   sudo udevadm control --reload-rules
   sudo udevadm trigger
   ```
3. If your user does not have seat/console session access, ensure your user is part of the `plugdev` group:
   ```bash
   sudo usermod -a -G plugdev $USER
   ```
4. Unplug and replug the K'NEX Control Box.

### Required Shared Libraries
On Debian, Ubuntu, and Raspberry Pi OS, ensure `libhidapi-hidraw0` is installed:
```bash
sudo apt update && sudo apt install -y libhidapi-hidraw0
```

---

## 2. macOS (Input Monitoring & HID Permissions)

On macOS 10.15 (Catalina) and newer, Apple requires user consent for applications reading raw USB Human Interface Devices.

1. **Permission Prompt:** When launching `knexflow app` or running Python scripts interacting with the Control Box, macOS may display an authorization prompt for **Input Monitoring**.
2. **System Settings:** If connection fails with `Access Denied`, navigate to:
   - **System Settings** $\rightarrow$ **Privacy & Security** $\rightarrow$ **Input Monitoring**.
   - Enable permission for **Terminal**, **Python**, or your IDE (e.g. VS Code).
3. **Retina DPI Scaling:** The 2D Virtual Arena and 128×64 LCD canvases automatically adapt to `devicePixelRatio` on high-DPI Retina displays.

---

## 3. Windows 10 & 11 (Driverless USB HID)

The K'NEX Control Box enumerates as a standard USB HID class device.
- **Zero Third-Party Drivers:** No WinUSB, Zadig, or vendor drivers are needed. Windows loads the native `hidclass.sys` and `hidusb.sys` system drivers automatically.
- **Transport Engine:** Python communicates natively via `pywinusb` over system HID report buffers (`0x49`, `0x01`, `0xFF`), completely bypassing browser WebHID prompts.

---

## 4. Hardware Verification Checklist

Verify your controller connection:
```bash
# Probe USB HID status
knexflow probe

# Ping controller (flashes TriLED and plays ready chime)
knexflow ping
```
