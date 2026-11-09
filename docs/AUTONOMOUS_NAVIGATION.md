# Autonomous Waypoint Navigation & Closed-Loop Path Following

The `knexflow_library.navigation` module introduces autonomous mobile robot trajectory tracking, 2D PID motion control, continuous planar heading error wrapping, and waypoint sequencing for differential-drive K'NEX Flow rovers.

---

## 1. Overview & Architectural Boundaries

Waypoint navigation bridges high-level Cartesian coordinates $(X, Y)$ with low-level differential wheel motor outputs. To maintain modularity and zero runtime bloat:
- **`knexflow_library.navigation.pid`**: Provides `PIDController`, `PIDGains`, and angle normalization utilities (`normalize_angle_rad`, `normalize_angle_deg`, `angular_error`) with shortest-arc wrapping in $[-\pi, \pi]$ and anti-windup clamping.
- **`knexflow_library.navigation.navigator`**: Provides `PathNavigator` and `Waypoint`, calculating continuous velocity commands (`geometry_msgs/Twist`) with two-phase pursuit (in-place alignment vs curved transit), target arrival tolerances, proportional deceleration ramps, and ultrasonic obstacle safety holds.
- **`knexflow_library.navigation.plan_waypoint_maneuvers`**: Lowers sequences of Cartesian waypoints into discrete `turn` and `drive` operations, allowing offline physical Control Box stored slots to execute waypoint paths autonomously without an active PC tether.

---

## 2. Planar Heading Error & Angle Normalization

A common failure mode in mobile robotics is the $360^\circ$ redundant spin-out caused by angle wrap-around at $\pm \pi$ ($180^\circ$). If a robot currently faces $+179^\circ$ and the target waypoint is at $-179^\circ$, naïve subtraction yields $-358^\circ$, prompting the robot to execute an almost complete full rotation instead of turning $2^\circ$ across the branch cut.

`knexflow_library.navigation` computes the continuous shortest-arc error:

$$\Delta\theta = ((\theta_{\text{target}} - \theta_{\text{current}} + \pi) \pmod{2\pi}) - \pi$$

```python
from knexflow_library.navigation import angular_error, normalize_angle_deg

# Turn needed when target is at -179 deg and current heading is +179 deg
err = angular_error(math.radians(-179), math.radians(179))
# Result: +0.0349 rad (+2.0 degrees counter-clockwise), not -358 degrees!
```

---

## 3. Two-Phase Pursuit & Velocity Ramping

`PathNavigator` employs a two-phase steering strategy:
1. **In-Place Alignment (`ALIGNING_HEADING`)**: If the angular error to the next waypoint exceeds $\approx 20^\circ$ ($0.35\text{ rad}$), the robot halts forward drive ($v_x = 0$) and executes a pure spin turn until it faces the target.
2. **Curved Transit (`TRANSITING`)**: Once aligned within $20^\circ$, linear velocity ramps up while heading PID smoothly corrects minor course deviations.
3. **Proportional Arrival Ramp**: As the distance $d$ approaches the arrival tolerance radius $r_{\text{tol}}$, linear velocity scales down proportionally to prevent overshooting:

$$v_x = v_{\text{max}} \cdot \min\left(1.0, \frac{d}{3 \cdot r_{\text{tol}}}\right)$$

4. **Ultrasonic Obstacle Hold (`OBSTACLE_HOLD`)**: If the front ultrasonic sensor detects an obstacle within the threshold (default $15\text{ cm}$), the navigator halts all motion until the path clears.

---

## 4. Programming Interfaces

### 4.1 Python SDK (`KnexBox`)

```python
from knexflow_library import KnexBox

box = KnexBox("Explorer")

# Navigate to a single coordinate (X=50 cm, Y=30 cm) at 40% speed
box.navigate_to(50.0, 30.0, speed=40)

# Follow a multi-waypoint square patrol path
patrol_points = [(50.0, 0.0), (50.0, 50.0), (0.0, 50.0), (0.0, 0.0)]
box.follow_path(patrol_points, speed=45)

# Compile to physical Control Box bytecode
package = box.compile()
```

### 4.2 KinexBasic DSL

```basic
# Navigate to target coordinates
navigate to x 50 y 30 at 40
navigate x -20 y 10 cm at 50

# Halt motors
stop all
```

### 4.3 Blockly Visual Blocks

- **Block**: `navigate to X [50] Y [30] cm at speed [40] %` (`knex_navigate_waypoint`)
- **Category**: Drivetrain & Motors
- **Compilation**: Automatically expanded into differential wheel rotations and compiled into standard Control Box bytecode.

---

## 5. Live Closed-Loop Simulation with ROS 2

For real-time closed-loop tracking with odometry feedback:

```python
from knexflow_library.navigation import PathNavigator, Waypoint

waypoints = [
    Waypoint.from_cm(50, 0),
    Waypoint.from_cm(50, 50),
    Waypoint.from_cm(0, 50),
    Waypoint.from_cm(0, 0),
]

navigator = PathNavigator(waypoints, obstacle_threshold_m=0.15)

# In your control loop:
while not navigator.is_completed:
    twist, status = navigator.update(
        current_x=odom_x,
        current_y=odom_y,
        current_theta=odom_yaw,
        dt=0.05,
        front_obstacle_m=ultrasonic_distance_m,
    )
    # Publish twist to /cmd_vel
```
