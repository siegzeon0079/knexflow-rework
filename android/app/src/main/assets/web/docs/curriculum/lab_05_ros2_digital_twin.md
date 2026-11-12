# Lab 5: ROS 2 Topics, Safety Watchdogs & RViz2 Digital Twin

> **Course Module:** Phase 105.5 — Robot Operating System (ROS 2), Coordinate Frames & Digital Twins  
> **Companion Notebook:** [`examples/notebooks/lab_05_ros2_digital_twin.ipynb`](../../examples/notebooks/lab_05_ros2_digital_twin.ipynb)  
> **Hardware Requirements:** K'NEX Control Box (or Offline Simulated ROS 2 Bridge)

---

## 1. Learning Objectives

By the end of this lab, students will be able to:
1. Map standard ROS 2 `geometry_msgs/Twist` commands $(v_x, \omega_z)$ into differential-drive wheel speed percentages $(-100\% \text{ to } +100\%)$.
2. Understand the ROS 2 topic graph published by `KnexRosBridgeCore` (`/knex/cmd_vel`, `/knex/odom`, `/knex/ultrasonic`, `/knex/joint_states`, `/knex/battery`, `/tf`).
3. Verify the **500 ms Dead-Man Safety Watchdog** that automatically halts both motors if teleop or navigation `cmd_vel` packets stop arriving.
4. Generate a complete **URDF (Unified Robot Description Format)** digital twin (`knexflow urdf`) for 3D visualization in **RViz2** and **Foxglove Studio**.

---

## 2. Theoretical Foundation

### 2.1 Unicycle Velocity Twist to Differential Wheel Speeds
In ROS 2, high-level navigation stacks (such as `Nav2` or `teleop_twist_keyboard`) command a mobile base using a `geometry_msgs/Twist` message containing:
- **Linear velocity $v_x$** (in meters per second, $\text{m/s}$) along the robot's forward axis.
- **Angular velocity $\omega_z$** (in radians per second, $\text{rad/s}$) about the vertical yaw axis.

Given track width $W_{\text{m}}$ (in meters), the kinematic wheel surface velocities $(v_L, v_R)$ in $\text{m/s}$ are:

$$v_L = v_x - \frac{\omega_z \cdot W_{\text{m}}}{2}, \qquad v_R = v_x + \frac{\omega_z \cdot W_{\text{m}}}{2}$$

Given the robot's maximum linear speed $v_{\max}$ (at $100\%$ motor power), each wheel velocity is normalized to an integer motor speed percentage $P \in [-100, +100]$, with values inside the static friction deadband ($|P| < P_{\min}$) clamped to zero.

### 2.2 Coordinate Frame Hierarchy (`tf2`)
`KnexRosBridgeCore` maintains a three-frame rigid transform tree conforming to **REP-105**:
1. **`odom` $\rightarrow$ `base_link`:** Dynamic transform updated at 20–50 Hz from integrated wheel odometry $(x, y, \theta)$ and unit quaternion $q = \left(0, 0, \sin(\theta/2), \cos(\theta/2)\right)$.
2. **`base_link` $\rightarrow$ `ultrasonic_link`:** Static transform placing the ultrasonic range cone (`sensor_msgs/Range`) at the front bumper of the K'NEX chassis.
3. **`base_link` $\rightarrow$ `left_wheel_link`, `right_wheel_link`:** Continuous revolute joint states (`sensor_msgs/JointState`) driving the 3D wheels in RViz2.

### 2.3 The 500 ms Safety Watchdog
Networked robotics systems can experience Wi-Fi drops, USB disconnects, or crashed teleop nodes. If a robot is driving at $v_x = 0.25\text{ m/s}$ when its controller disconnects, it would collide with walls unless protected by a **command timeout watchdog**:

$$\text{If } (t_{\text{now}} - t_{\text{last\_cmd}}) > \tau_{\text{watchdog}} \implies (P_L, P_R) \leftarrow (0, 0)$$

In `KnexRosConfig`, $\tau_{\text{watchdog}}$ defaults to **0.5 seconds (500 ms)**.

---

## 3. Hands-On Exercises

### Exercise 5.1: Twist Mapping & Watchdog Verification in Python
```python
from knexflow_library.ros import (
    DifferentialDriveKinematics,
    RosWatchdog,
    Twist,
    generate_rviz2_config,
)

kin = DifferentialDriveKinematics(wheel_diameter_m=0.054, track_width_m=0.135)
watchdog = RosWatchdog(timeout_sec=0.250, min_obstacle_distance_m=0.150)

# 1. Command forward motion + gentle left curve
twist = Twist.from_linear_angular(linear_x=0.175, angular_z=1.2)
sp_l, sp_r, dir_l, dir_r = kin.inverse(twist)
print(f"Left: {dir_l} {sp_l}%, Right: {dir_r} {sp_r}%")

# 2. Simulate 350 ms network drop -> Watchdog triggers!
watchdog.feed_cmd_vel(twist, timestamp=1.0)
safe_t, timed_out, vetoed = watchdog.evaluate_safe_twist(now=1.35)
print(f"TimedOut={timed_out} | Safe vx={safe_t.linear.x:.2f} m/s")

# 3. Generate RViz2 Digital Twin Config
rviz_yaml = generate_rviz2_config()
print(f"Generated RViz2 YAML ({len(rviz_yaml)} chars)")
```

### Exercise 5.2: CLI Commands for Classroom Deployment
```bash
# Export standalone URDF digital twin
python -m knexflow_library urdf --preset standard_diff_drive --output knex_robot.urdf

# Run the ROS 2 Bridge (supports --dry-run without hardware or rclpy installed)
python -m knexflow_library ros-bridge --dry-run --duration 5
```

---

## 4. Safety & Verification Checklist

- [ ] **Watchdog Timeout Test:** Never disable the 500 ms `watchdog_timeout_s` when operating with real motors.
- [ ] **Dry-Run Pre-Check:** Always verify `cmd_vel` topic scaling using `knexflow ros-bridge --dry-run` before enabling physical USB HID motor actuation.
