# Lab 4: Dead-Reckoning Odometry & Midpoint Coordinate Integration

> **Course Module:** Phase 105.4 — State Estimation, Localization & Autonomous Waypoint Navigation  
> **Companion Notebook:** [`examples/notebooks/lab_04_dead_reckoning_odometry.ipynb`](../../examples/notebooks/lab_04_dead_reckoning_odometry.ipynb)  
> **Hardware Requirements:** K'NEX Differential Drive Chassis (Motors A & B, Port 2 Ultrasonic Sensor)

---

## 1. Learning Objectives

By the end of this lab, students will be able to:
1. Represent a mobile robot's 2D pose as a state vector $\mathbf{p} = (x, y, \theta)^T$ in a right-handed Cartesian plane.
2. Derive and implement **Midpoint (Second-Order Runge-Kutta) Odometry Integration** from left and right wheel arc displacements ($\Delta s_L, \Delta s_R$).
3. Decompose Cartesian waypoints $(x_{\text{target}}, y_{\text{target}})$ into polar heading and distance commands ($\Delta \theta, \Delta D$) using `atan2` and Euclidean norm.
4. Quantify dead-reckoning drift caused by wheel slip and systematic wheel-diameter mismatch, and mitigate obstacle collisions using closed-loop ultrasonic hold/resume (`WaypointNavigator`).

---

## 2. Theoretical Foundation

### 2.1 Differential Drive Pose Kinematics
Let the robot's pose at time step $k$ be $(x_k, y_k, \theta_k)$, where $(x, y)$ are in millimeters and $\theta$ is the heading angle in radians ($\theta = 0$ pointing along the $+X$ axis).

Over a time interval $\Delta t$, suppose the left wheel advances by linear arc distance $\Delta s_L$ and the right wheel advances by $\Delta s_R$. The forward displacement of the chassis center $\Delta s$ and the change in heading $\Delta \theta$ are:

$$\Delta s = \frac{\Delta s_L + \Delta s_R}{2}, \qquad \Delta \theta = \frac{\Delta s_R - \Delta s_L}{W}$$

where $W$ is the track width between the wheels.

### 2.2 Midpoint Integration vs. Euler Integration
Simple first-order Euler integration assumes the heading remains constant at $\theta_k$ throughout the entire step, introducing systematic tangential drift during curved trajectories. **Midpoint integration** evaluates the translation along the average heading $\bar{\theta} = \theta_k + \frac{\Delta \theta}{2}$:

$$\begin{aligned}
x_{k+1} &= x_k + \Delta s \cdot \cos\left(\theta_k + \frac{\Delta \theta}{2}\right) \\
y_{k+1} &= y_k + \Delta s \cdot \sin\left(\theta_k + \frac{\Delta \theta}{2}\right) \\
\theta_{k+1} &= \theta_k + \Delta \theta
\end{aligned}$$

### 2.3 Polar Waypoint Decomposition
To navigate from current pose $(x, y, \theta)$ to a target waypoint $(x^*, y^*)$:
1. Compute the displacement vector: $\Delta x = x^* - x$, $\Delta y = y^* - y$.
2. Compute Euclidean distance: $D = \sqrt{(\Delta x)^2 + (\Delta y)^2}$.
3. Compute target bearing: $\theta^* = \operatorname{atan2}(\Delta y, \Delta x)$.
4. Compute shortest wrapped turn angle: $\delta \theta = \operatorname{wrap}_{[-\pi, \pi]}(\theta^* - \theta)$.

---

## 3. Hands-On Exercises

### Exercise 4.1: Waypoint Navigation in KinexBasic
```basic
# Navigate through a 3-point triangle survey course (coordinates in cm)
navigate to x 40 y 0 at 45
navigate to x 40 y 30 at 45
navigate to x 0 y 0 at 45
stop all
```

### Exercise 4.2: Multi-Waypoint Planning & Odometry Integration in Python
```python
from knexflow_library.navigation import AutonomousNavigator, plan_waypoint_maneuvers
from knexflow_library.ros import DifferentialDriveKinematics, OdometryTracker

waypoints_cm = [(40.0, 0.0), (40.0, 30.0), (0.0, 0.0)]
maneuvers = plan_waypoint_maneuvers(waypoints_cm, start_pose=(0.0, 0.0, 0.0))
for action, val in maneuvers:
    print(f"Maneuver: {action.upper()} {val:+.1f}")

# Compile into a hardware-ready K'NEX package with Port 2 ultrasonic obstacle hold
auto_nav = AutonomousNavigator(waypoints=[(0.40, 0.0), (0.40, 0.30), (0.0, 0.0)])
pkg = auto_nav.generate_box_program(speed=45, turn_speed=35, obstacle_threshold_mm=180.0).compile()
print(f"Compiled waypoint patrol: {pkg.control_program_length} bytes")
```

---

## 4. Safety & Verification Checklist

- [ ] **Floor Workspace Clearance:** Ensure a clear $1.0\text{ m} \times 1.0\text{ m}$ flat surface before running physical multi-waypoint navigation.
- [ ] **Obstacle Hold Guard:** Always enable `obstacle_port=2` when running autonomous multi-waypoint paths so the robot pauses automatically if a student or object enters its path.
