# Lab 2: Reactive Obstacle Avoidance & Flowchart State Machines

> **Course Module:** Phase 105.2 — Sensor Fusion, Closed-Loop Control & IEC 61131-3 State Machines  
> **Companion Notebook:** [`examples/notebooks/lab_02_reactive_obstacle_avoidance.ipynb`](../../examples/notebooks/lab_02_reactive_obstacle_avoidance.ipynb)  
> **Hardware Requirements:** Port 1 Push Button, Port 2 Ultrasonic Sensor, Port 3 Light/Colour Sensor (for line following)

---

## 1. Learning Objectives

By the end of this lab, students will be able to:
1. Understand the physical signal encoding of the three K'NEX sensors:
   - **Active-Low Push Button (Sensor ID 3):** Raw 16-bit ADC $< 32768 \implies \text{PRESSED } (1)$, $\ge 32768 \implies \text{RELEASED } (0)$.
   - **Ultrasonic Distance Sensor (Sensor ID 1):** 128-byte onboard sensor EEPROM piecewise calibration table (`knexflow probe --eeprom`) mapping raw echo time-of-flight ($173\text{–}14251$) to millimeters ($30\text{–}2500\text{ mm}$).
   - **Downward-Facing Light/Colour Sensor (Sensor ID 2):** Optical reflectance (`light`, `light2`, `lightdiff`) with white LED illumination (`sensor-led port on`) and sensitivity gain (`S0`–`S2`) for closed-loop surface and line tracking.
2. Design a reactive Finite State Machine (FSM) and inspect its **IEC 61131-3 Sequential Function Chart (SFC)** representation.
3. Understand how the PIC16F1527 microcontroller executes native flowchart loops (`Opcode 0x0E DECISION` and `0x80` backward jump offsets) and concurrent background threads (`Opcode 0x01 THREAD_START`).

---

## 2. Theoretical Foundation

### 2.1 Sensor Calibration & Piecewise EEPROM Interpolation
When an intelligent sensor is plugged into Ports 1–6, the K'NEX Control Box reads a **128-byte calibration EEPROM** over the sensor's $I^2C$/serial bus (`'XH'` command). For the Ultrasonic Distance Sensor, this EEPROM stores 31 `(raw_adc, mm)` coordinate pairs:

$$d(x) = \text{mm}_i + \frac{x - \text{raw}_i}{\text{raw}_{i+1} - \text{raw}_i} \cdot (\text{mm}_{i+1} - \text{mm}_i) \quad \text{for } \text{raw}_i \le x \le \text{raw}_{i+1}$$

This piecewise-linear interpolation compensates for acoustic transducer ring-down at short range ($< 100\text{ mm}$) and beam divergence at long range ($> 1500\text{ mm}$).

### 2.2 Optical Line Following with the Light/Colour Sensor
For surface tracking and line following, the robot uses the **Light/Colour Sensor** mounted facing downward $5\text{–}12\text{ mm}$ above the floor:
- **White LED Illumination (`sensor-led 3 on`):** Floods the surface beneath the sensor so ambient room lighting does not corrupt reflectance readings.
- **Photodiode Sensitivity Gain (`sensor-gain 3 S1`):** Configures the internal transimpedance amplifier (`S0` = low, `S1` = medium, `S2` = high).
- **Dual-Channel Differential Tracking (`lightdiff(3)`):** Measures the difference between primary and secondary reflectance channels to detect the edge of a dark tape line with high noise immunity.

### 2.3 IEC 61131-3 Sequential Function Charts (SFC)
Every reactive robot program can be modeled as a bipartite graph of **Steps** (states where actions occur) and **Transitions** (sensor conditions guarding the next state):
- **Selection Branch (OR-Divergence):** `if distance(2) < 200:` splits execution into mutually exclusive `TRUE` (Evade) and `FALSE` (Cruise) paths.
- **Simultaneous Branch (AND-Divergence):** `thread beacon:` spawns a parallel execution thread in the PIC's 16-slot round-robin scheduler (`control[0:32]`).

---

## 3. Hands-On Exercises

### Exercise 2.1: Multi-Threaded Obstacle Avoidance with Kill Switch (KinexBasic)
```basic
# Configure downward optical sensor on Port 3
sensor-led 3 on
sensor-gain 3 S1

# Background Thread: Warning Beacon & Status Monitor
thread safety_monitor:
    loop:
        if distance(2) < 200:
            output 1 red
        else:
            output 1 green
        wait 0.1

# Main Thread: Reactive Patrol with Button 1 Kill Switch
display line 1 "PRESS BTN 1 START"
Wait Until button(1) == 1 Max 50
display line 1 "PATROL ACTIVE"

while button(1) == 0 max 40:
    if distance(2) < 200:
        stop all
        display line 2 "OBSTACLE < 20CM!"
        drive reverse 15 cm at 40
        turn right 90 deg at 40
    else:
        display line 2 "PATH CLEAR"
        motors A forward 45 and B forward 45
        wait 0.2

stop all
stop all threads
display line 1 "SAFE HALT"
```

### Exercise 2.2: Closed-Loop Optical Line Follower in Python
```python
from knexflow_library import KnexBox

box = KnexBox()
# Single-port differential reflectance line follower on Port 3
box.line_follower(
    left_port=3,
    threshold=35,
    base_speed=35,
    turn_speed=20,
    max_steps=30,
    channel="lightdiff",
    enable_led=True,
    gain="S1",
)
pkg = box.compile()
print(f"Compiled {pkg.usable_length} bytes | Sensors: {pkg.sensor_requirements}")
```

---

## 4. Safety & Verification Checklist

- [ ] **Kill-Switch Verification:** Always test the Port 1 push-button abort condition while the robot is elevated on blocks before placing it on the floor.
- [ ] **CFG Jump Validation:** Verify that `validate_bytecode_cfg` passes with zero misaligned jump targets across all `DECISION` (`0x0E`) and `GOTO` (`0x89`) instructions.

