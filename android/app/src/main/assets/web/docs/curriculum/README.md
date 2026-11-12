# K'NEX Flow Robotics — Interactive Classroom Curriculum & Lab Manual

Welcome to the **K'NEX Flow Robotics Engineering Curriculum**. This five-lab sequence takes students from basic wheel geometry and differential-drive kinematics through reactive state machines, embedded digital signal processing (ADPCM audio), dead-reckoning odometry, and industry-standard ROS 2 robotics middleware.

---

## Hardware Safety Rules (Mandatory Before Every Lab)

> [!CAUTION]
> **Every student and instructor must read and follow these four hardware safety rules before connecting a K'NEX Computer Control Box (`VID: 0x2A3A, PID: 0x03E8`):**
>
> 1. **General Hardware `START`/`RESUME` Remain Disabled:** Never use an unverified stored-slot upload followed by a direct `CP_Start` command. `CP_Start` has no slot selector and executes an unknown image from controller memory.
> 2. **Guarded Development & Stored Slot Workflow:** Motor operation requires explicit instructor/user authorization, a fresh preflight check (`knexflow probe`), a physical prop-up stand (wheels elevated off the desk for initial tests), and direct visual observation of physical movement. USB acknowledgments and telemetry packets alone do **not** prove safe physical execution.
> 3. **Loop Caps Are Not Wall-Clock Watchdogs:** Bounded loop iteration caps (`max_iterations`) protect bytecode expansion size, not wall-clock runtime or a stalled controller. Always keep the physical **STOP** membrane button on the Control Box within immediate reach.
> 4. **Sensor Semantics & Calibration:** Always verify active sensor port assignments before running closed-loop code. Use the downward-facing **Light/Colour sensor** (`light`, `light2`, `lightdiff` with white LED illumination and gain `S0`–`S2`) for surface reflectance and line following, and the **Ultrasonic sensor** (`distance(port)` in mm) for proximity detection.

---

## Curriculum Overview & Syllabus

| Lab | Title | Core Engineering Concepts | Markdown Guide | Interactive Notebook |
|:---:|:---|:---|:---|:---|
| **Lab 1** | **Differential Drive Kinematics & Wheel Geometry** | Wheel circumference ($C = \pi d$), linear-to-rotational conversion, spin-turn arc geometry, encoder homing tare (Action 4), p-code disassembly | [Lab 1 Guide](./lab_01_differential_drive_kinematics.md) | [`lab_01_differential_drive_kinematics.ipynb`](../../examples/notebooks/lab_01_differential_drive_kinematics.ipynb) |
| **Lab 2** | **Reactive Obstacle Avoidance & Flowchart State Machines** | Ultrasonic time-of-flight, 128-byte EEPROM distance tables, active-low push buttons, Light/Colour line following, IEC 61131-3 SFC state machines | [Lab 2 Guide](./lab_02_reactive_obstacle_avoidance.md) | [`lab_02_reactive_obstacle_avoidance.ipynb`](../../examples/notebooks/lab_02_reactive_obstacle_avoidance.ipynb) |
| **Lab 3** | **Procedural Audio Synthesis & ADPCM Sound Compression** | 12-TET equal temperament ($440 \cdot 2^{(n-69)/12}$), harmonic waveforms, ADSR envelopes, Nuvoton ISD2130 4-bit ADPCM flash compilation | [Lab 3 Guide](./lab_03_procedural_audio_synthesis.md) | [`lab_03_procedural_audio_synthesis.ipynb`](../../examples/notebooks/lab_03_procedural_audio_synthesis.ipynb) |
| **Lab 4** | **Dead-Reckoning Odometry & Midpoint Integration** | 2D pose $(x, y, \theta)$, midpoint Euler integration, polar waypoint navigation (`WaypointNavigator`), trajectory drift & error analysis | [Lab 4 Guide](./lab_04_dead_reckoning_odometry.md) | [`lab_04_dead_reckoning_odometry.ipynb`](../../examples/notebooks/lab_04_dead_reckoning_odometry.ipynb) |
| **Lab 5** | **ROS 2 Topics, Safety Watchdogs & RViz2 Digital Twin** | Unicycle twist $(v_x, \omega_z)$ to wheel speeds, `/cmd_vel`, `/odom`, `/scan`, `tf2` frames, 500 ms command timeout watchdog, URDF generation | [Lab 5 Guide](./lab_05_ros2_digital_twin.md) | [`lab_05_ros2_digital_twin.ipynb`](../../examples/notebooks/lab_05_ros2_digital_twin.ipynb) |
| **Lab 6** | **Industrial Mechatronics & IEC 61131-3 Ladder Logic** | PLC scan cycles, 3-wire seal-in motor latch, TON/CTU blocks, fail-safe drop-out, KinexBasic/Bytecode lowering | [Lab 6 Guide](./lab_06_industrial_ladder_logic.md) | [`lab_06_industrial_ladder_logic.ipynb`](../../examples/notebooks/lab_06_industrial_ladder_logic.ipynb) |

---

## Quick Start for Students & Educators

### 1. Offline Simulation & Notebook Mode (Zero Hardware Required)
Every lab notebook in `examples/notebooks/` runs **100% offline** using the pure-Python `knexflow_library` package (no external C extensions required):
```bash
# Run the full test and curriculum verification suite
python tools/test_all.py

# Launch the offline Web Studio IDE (Blockly + KinexBasic + SFC Preview)
python -m knexflow_library studio --port 8765
```

### 2. Live Hardware Preflight (When Connecting a Physical K'NEX Box)
Before running any physical experiment, perform a passive hardware probe:
```bash
# Passive telemetry & battery check (does not energize motors)
python -m knexflow_library probe

# Inspect ultrasonic sensor EEPROM calibration table on Port 2
python -m knexflow_library probe --eeprom 2
```

