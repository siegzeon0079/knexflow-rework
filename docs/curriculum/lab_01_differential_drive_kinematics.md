# Lab 1: Differential Drive Kinematics & Wheel Geometry

> **Course Module:** Phase 105.1 — Foundations of Mobile Robotics  
> **Companion Notebook:** [`examples/notebooks/lab_01_differential_drive_kinematics.ipynb`](../../examples/notebooks/lab_01_differential_drive_kinematics.ipynb)  
> **Hardware Requirements:** K'NEX Control Box (optional for offline simulation; Motors on Ports A & B for physical lab)

---

## 1. Learning Objectives

By the end of this lab, students will be able to:
1. Derive the mathematical relationship between wheel diameter ($d$), wheel circumference ($C = \pi \cdot d$), and linear travel distance ($D$).
2. Calculate exact motor encoder rotation targets for straight-line motion and in-place spin turns given a robot's track width ($W$).
3. Inspect compiled PIC16F1527 bytecode (`Opcode 0x09 SET_MOTORS`) to verify motor port bitmasks, rotation completion flags, and **Action 4 (`RotationsResetPosition`)** closed-loop encoder homing tares.
4. Compare **KinexBasic** text programs with the fluent **Python `KnexBox` SDK**.

---

## 2. Theoretical Foundation

### 2.1 Linear Distance to Wheel Rotations
A differential-drive robot propels itself using two independently driven wheels (typically mounted on **Port A** for the left wheel and **Port B** or **Port D** for the right wheel) sharing a common axis of rotation.

Given a wheel of diameter $d$ (in millimeters), one full revolution ($1.0\text{ rotation}$) advances the wheel contact patch by its circumference:

$$C = \pi \cdot d$$

To drive a linear distance $D$ (in millimeters) with a gear ratio $G = \frac{\text{motor turns}}{\text{wheel turns}}$, the required motor encoder rotations $R_{\text{linear}}$ is:

$$R_{\text{linear}} = \frac{D}{\pi \cdot d} \cdot G$$

For the standard K'NEX medium drive wheel ($d = 56.0\text{ mm}$, direct drive $G = 1.0$):
- $C = \pi \times 56.0\text{ mm} \approx 175.93\text{ mm}$ ($17.59\text{ cm}$ per rotation).
- Driving forward $D = 350\text{ mm}$ ($35\text{ cm}$) requires $R = \frac{350}{175.93} \approx 1.99\text{ rotations}$.

### 2.2 In-Place Spin Turn Geometry
When the left and right wheels rotate at equal speed in **opposite directions** (e.g., Left forward, Right reverse), the robot pivots in place around the midpoint of its axle.

If the distance between the left and right wheel contact patches (the **track width**) is $W$ (in millimeters), the wheels trace a circle of diameter $W$ and circumference $\pi \cdot W$. Rotating the robot chassis by an angle $\theta$ (in degrees) requires each wheel to travel an arc length $s_{\text{arc}}$:

$$s_{\text{arc}} = \pi \cdot W \cdot \left(\frac{|\theta|}{360^\circ}\right)$$

Dividing the arc length by the wheel circumference $\pi \cdot d$ cancels $\pi$, yielding a clean geometric ratio:

$$R_{\text{turn}} = \frac{W \cdot |\theta|}{360^\circ \cdot d} \cdot G$$

For a standard K'NEX classroom chassis ($W = 140.0\text{ mm}$, $d = 56.0\text{ mm}$, $G = 1.0$):
- A $90^\circ$ right turn requires $R_{\text{turn}} = \frac{140.0 \times 90}{360 \times 56.0} = 0.625\text{ rotations}$.
- A $180^\circ$ U-turn requires $R_{\text{turn}} = 1.25\text{ rotations}$.

---

## 3. Hands-On Exercises

### Exercise 1.1: KinexBasic High-Level Navigation vs. Explicit Rotations
In Web Studio or KinexBasic, you can express a square patrol path using either explicit wheel rotations or high-level chassis kinematics:

```basic
# Method A: Explicit Coordinated Rotations (d=56mm, W=140mm)
repeat 4:
    motors A forward 50 and B forward 50 for 2.0 rotations
    wait 0.5
    motors A forward 40 and B reverse 40 for 0.625 rotations
    wait 0.5
stop all
```

```basic
# Method B: High-Level Drivetrain Kinematics
repeat 4:
    drive forward 35 cm at 50
    wait 0.5
    turn right 90 deg at 40
    wait 0.5
stop all
```

### Exercise 1.2: Python SDK & CAD Chassis Presets
In Python, `KnexBox` and `create_standard_rover_model` compute these geometric ratios automatically:

```python
from knexflow_library import KnexBox
from knexflow_library.cad import create_standard_rover_model

# Load the standard 2-wheel differential rover CAD model
rover = create_standard_rover_model()
geom = rover.extract_drivetrain_geometry()
print(f"Wheel d={geom.wheel_diameter_mm} mm, Track W={geom.track_width_mm} mm")

box = KnexBox("Lab 1 Kinematics")
box.drive_distance(34.0, speed=50, direction="forward", wheel_diameter_mm=geom.wheel_diameter_mm)
box.turn_degrees(90.0, speed=40, direction="right", track_width_mm=geom.track_width_mm, wheel_diameter_mm=geom.wheel_diameter_mm)
box.stop_all()

pkg = box.compile()
print(pkg.disassemble())
```

---

## 4. Safety & Verification Checklist

- [ ] **Preflight Check:** Before testing on hardware, place the robot on a prop block so wheels spin freely in the air.
- [ ] **Encoder Tare Verification:** Confirm in disassembly that `reset_encoders` emits `SET_MOTORS` with Action `4` (`RotationsResetPosition`) and completion wait mask `0x00`.
- [ ] **Terminal Stop Guard:** Confirm that every motor program concludes with `stop all` (`SET_MOTORS` stopping all active ports).
