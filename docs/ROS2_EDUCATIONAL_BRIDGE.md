# ROS 2 & micro-ROS Educational Bridge (`knexflow ros`)

The **KnexFlow ROS 2 Bridge** connects educational robotics hardware (K'NEX Control Box, VEX-style drivetrains, and custom mobile platforms) to the standard ROS 2 robotics ecosystem (Humble, Iron, Jazzy) and cloud visualization tools (Foxglove Studio, RViz2).

Designed with zero bloat in mind, the bridge uses a dual-mode decoupled architecture:
1. **Standalone Pure-Python Mode**: Runs anywhere without requiring ROS 2 or `rclpy` installed. Provides pure dataclass message models matching ROS 2 standard types (`Twist`, `Odometry`, `Range`, `BatteryState`, `DiagnosticArray`), differential drive kinematics, dead-reckoning odometry, and an active safety watchdog.
2. **Native `rclpy` Node Mode**: Automatically activates when `rclpy` is available in your Linux/WSL2/Raspberry Pi environment, exposing canonical ROS 2 topics and TF transforms.

---

## Architecture Overview

```
                      ┌─────────────────────────────────────────┐
                      │    ROS 2 Ecosystem / Foxglove Studio     │
                      └────────────────────┬────────────────────┘
                                           │
         /cmd_vel (Twist)                  │ /odom (Odometry), /tf
         /range (Range), /battery_state    │ /diagnostics (DiagnosticArray)
                                           ▼
                      ┌─────────────────────────────────────────┐
                      │       KnexRosNode / KnexRosBridge       │
                      │  - Differential Drive Kinematics        │
                      │  - 250ms Communication Watchdog         │
                      │  - Active Ultrasonic Collision Guard    │
                      │  - 2nd-order Midpoint Odometry Tracker  │
                      └────────────────────┬────────────────────┘
                                           │ USB HID (0x49 0x49 / 0x49 0x4A)
                                           ▼
                      ┌─────────────────────────────────────────┐
                      │    Physical K'NEX Control Box / Sim     │
                      │  - Motor A & B Differential Drivetrain  │
                      │  - Port 2: Ultrasonic Distance Sensor   │
                      │  - Port 1: Push Button Sensor           │
                      │  - Battery Voltage Monitor (7.2V-8.4V)  │
                      └─────────────────────────────────────────┘
```

---

## Physical Robot Geometry

The default kinematics are calibrated for standard educational robotics kits:
- **Wheel Diameter**: $54.0\,\text{mm}$ ($0.054\,\text{m}$, circumference $\approx 0.1696\,\text{m}$)
- **Track Width (Wheelbase)**: $135.0\,\text{mm}$ ($0.135\,\text{m}$)
- **Top Speed (100% motor power)**: $\approx 0.35\,\text{m/s}$ linear velocity, $3.5\,\text{rad/s}$ rotational velocity

You can override these dimensions at runtime via CLI or configuration dataclass:
```bash
knexflow ros --wheel-dia 60.0 --track-width 150.0
```

---

## Safety Systems

To prevent classroom accidents and equipment damage, the bridge implements multiple layers of automated safety:

1. **Communication Watchdog (250 ms timeout)**:
   - If incoming `/cmd_vel` messages cease for more than $250\,\text{ms}$ (e.g. Wi-Fi drop, computer crash, student stops node), motor commands are immediately cut to zero.
2. **Active Collision Auto-Brake (15 cm guard)**:
   - When the front ultrasonic sensor (Port 2) detects an obstacle within $15\,\text{cm}$ ($0.15\,\text{m}$), forward velocity ($v_x > 0$) is immediately zeroed with a `WARN` diagnostic alert.
   - Reversing ($v_x < 0$) and pure spin turns ($\omega_z \neq 0$) remain enabled, allowing the robot to safely back away and turn clear of the obstacle.
3. **Brownout & Voltage Guard (7.0 V threshold)**:
   - Live telemetry monitors battery voltage; drops below $7.0\,\text{V}$ trigger a warning to prevent micro-controller brownout resets during heavy motor acceleration.

---

## Quickstart Guide

### 1. Zero-Hardware Simulation Mode (Pure Python)

Test the complete ROS pipeline without plugging in a physical robot:
```bash
knexflow ros --sim --rate 20
```

Stream odometry in real time as JSON lines:
```bash
knexflow ros --sim --json --duration 5.0
```

### 2. Live Hardware Connection (USB HID)

Connect your K'NEX Control Box via USB and start the bridge:
```bash
knexflow ros --rate 20
```

If you don't have ROS 2 installed, the bridge runs in pure-Python standalone mode and logs real-time odometry and safety status to your terminal.

### 3. Native ROS 2 Node (Linux, WSL2, or Raspberry Pi)

In a terminal with ROS 2 sourced (`source /opt/ros/humble/setup.bash`):
```bash
knexflow ros
```

The node publishes and subscribes to standard topics:
- **Subscriptions**:
  - `/cmd_vel` (`geometry_msgs/msg/Twist`)
- **Publications**:
  - `/odom` (`nav_msgs/msg/Odometry`)
  - `/tf` (`geometry_msgs/msg/TransformStamped` from `odom` to `base_footprint`)
  - `/range` (`sensor_msgs/msg/Range`)
  - `/battery_state` (`sensor_msgs/msg/BatteryState`)
  - `/diagnostics` (`diagnostic_msgs/msg/DiagnosticArray`)

Drive the robot with standard ROS 2 teleop tools:
```bash
ros2 run teleop_twist_keyboard teleop_twist_keyboard
```

---

## Visualization: RViz2 & Foxglove Studio

### Exporting RViz2 Configuration

Export an educational RViz2 profile with a pre-configured grid, TF coordinate tree, odometry arrows, and ultrasonic range cone:
```bash
knexflow ros --export-rviz classroom.rviz
```

Launch RViz2 with this configuration:
```bash
rviz2 -d classroom.rviz
```

### Exporting Foxglove Studio Layout

Export a modern browser-based Foxglove Studio layout containing a 3D robot perspective, interactive teleop joystick, and diagnostic gauges:
```bash
knexflow ros --export-foxglove classroom_foxglove.json
```

Import `classroom_foxglove.json` into [Foxglove Studio](https://foxglove.dev) or Foxglove Webviz.

---

## Python API Usage

You can also embed the bridge directly in your own Python scripts or notebook environments:

```python
from knexflow_library.ros import (
    BridgeConfig,
    KnexRosBridge,
    Twist,
    Vector3,
)

# Configure bridge for simulation or hardware
config = BridgeConfig(
    wheel_diameter_m=0.054,
    track_width_m=0.135,
    publish_rate_hz=20.0,
    autobrake_threshold_m=0.15,
    simulated=True,
)

bridge = KnexRosBridge(config=config)

# Attach event callbacks
bridge.on_odometry = lambda odom: print(f"Pose: x={odom.pose.pose.position.x:.2f}, y={odom.pose.pose.position.y:.2f}")
bridge.on_range = lambda r: print(f"Ultrasonic Distance: {r.range*100:.1f} cm")

# Command motion
bridge.set_cmd_vel(Twist.from_linear_angular(linear_x=0.2, angular_z=0.0))

# Execute a step
state = bridge.step()
print(f"Left Motor: {state['motor_left']}%, Right Motor: {state['motor_right']}%")
```
