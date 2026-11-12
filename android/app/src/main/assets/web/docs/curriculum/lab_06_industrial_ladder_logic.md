# Lab 6: Industrial Mechatronics & IEC 61131-3 Ladder Logic

> **Course Module:** Phase 105.6 — Industrial Mechatronics & PLC Automation  
> **Companion Notebook:** [`examples/notebooks/lab_06_industrial_ladder_logic.ipynb`](../../examples/notebooks/lab_06_industrial_ladder_logic.ipynb)  
> **Hardware Requirements:** K'NEX Control Box (optional for offline simulation; Motors on Port A/B, Buttons on Ports 1 & 2 for physical lab)

---

## 1. Learning Objectives

By the end of this lab, students will be able to:
1. Understand the core principles of the **IEC 61131-3 Programmable Logic Controller (PLC)** architecture: left power rail (L1), right power rail (L2), rungs, and the deterministic 3-phase **Scan Cycle** (Input Image Read $\rightarrow$ Rung Logic Solve $\rightarrow$ Output Image Write).
2. Construct and analyze classical industrial circuits using **Normally Open (`--[ ]--`)** and **Normally Closed (`--[/]--`)** contacts, **Normal (`--( )--`)**, **Negated (`--(/)--`)**, **Set/Latch (`--(S)--`)**, and **Reset/Unlatch (`--(R)--`)** coils.
3. Design and simulate a classical **3-Wire Start/Stop Motor Starter** with an auxiliary seal-in latching contact across the momentary start pushbutton.
4. Integrate industrial function blocks including **On-Delay Timers (TON)** and **Count-Up Counters (CTU)** for conveyor part indexation, batch accumulation, and reject gating.
5. Transpile visual ladder diagrams into structured **KinexBasic** scan-cycle code and lower them into standalone PIC16F1527 32 KB controller firmware binaries with hardware safety drop-out semantics.

---

## 2. Theoretical Foundation

### 2.1 The IEC 61131-3 PLC Scan Cycle
In contrast to procedural computer programs (which execute sequentially from start to end), an industrial Programmable Logic Controller operates in an infinite, time-deterministic loop called the **Scan Cycle**:

```
+-----------------------------------------------------------------+
|                       PLC SCAN CYCLE (50 Hz)                    |
|                                                                 |
|   1. INPUT SCAN:       Sample physical ports (%I1.1..%I1.6)     |
|                        Store into Input Process Image Table     |
|                                  |                              |
|                                  v                              |
|   2. LOGIC SOLVE:      Evaluate Rungs 0..N top-to-bottom        |
|                        Propagate power continuity L1 -> L2      |
|                        Compute coil and function block states   |
|                                  |                              |
|                                  v                              |
|   3. OUTPUT UPDATE:    Copy Output Process Image Table to       |
|                        physical actuators (%Q0.0..%Q0.3)        |
+-----------------------------------------------------------------+
```

On the K'NEX Control Box, the scan cycle runs at **50 Hz** ($20\text{ ms}$ period $\Delta t$). During each cycle:
- Input sensors (pushbuttons, optical sensors, distance thresholds) update the input image `%I1.x`.
- Every rung evaluates boolean continuity from the left rail (L1 $= \text{TRUE}$) to the right rail (L2).
- Actuator coils (`%Q0.0` for Motor A, `%Q0.1` for Motor B) latch or de-energize. If continuity through a normal coil drops, the output immediately shuts off—a vital industrial fail-safe.

### 2.2 Classical 3-Wire Motor Starter (Seal-In Latch)
In industrial machinery, motors must not be controlled by toggle switches because a power outage followed by grid restoration would cause dangerous spontaneous restarts. Instead, a **3-wire momentary circuit** is standard:

```
L1                                                               L2
 +---[ StartPB ]---+---[/ StopPB ]---------------------( MotorA )---+
 |     %I1.1       |     %I1.2                           %Q0.0      |
 +---[ MotorAux ]--+                                                |
       %Q0.0                                                        |
```

- **StartPB (`%I1.1`)**: A Normally Open (NO) momentary button. Pressing it conducts power.
- **StopPB (`%I1.2`)**: A Normally Closed (NC) momentary button wired for fail-safe operation. Pressing it opens the circuit, breaking continuity.
- **MotorAux (`%Q0.0`)**: A Normally Open contact reading the motor coil's own state in parallel with StartPB. Once Motor A energizes, `MotorAux` conducts, "sealing in" the power flow even after the student releases the StartPB.

### 2.3 Industrial Function Blocks: TON & CTU
- **TON (Timer On-Delay)**: When rung continuity is established at input `IN`, elapsed time `ET` increments each scan cycle ($\text{ET} \leftarrow \text{ET} + \Delta t$). When $\text{ET} \ge \text{PT}$ (Preset Time), output bit `Q` turns `TRUE`. If `IN` drops to `FALSE`, `ET` and `Q` reset to 0 immediately.
- **CTU (Count-Up Counter)**: Detects rising edges on input `CU` ($\text{CU} = 1 \text{ and } \text{prev} = 0$). When a pulse arrives, current value `CV` increments. When $\text{CV} \ge \text{PV}$ (Preset Value), done bit `Q` turns `TRUE`.

---

## 3. Hands-On Exercises

### Exercise 6.1: Creating and Simulating a 3-Wire Motor Starter in Python
Using the `knexflow_library` Ladder Diagram model:

```python
from knexflow_library import (
    LadderDiagram,
    create_3wire_motor_starter,
    evaluate_scan_cycle,
)

# Create standard 3-wire seal-in motor starter circuit
diagram = create_3wire_motor_starter(start_tag="%I1.1", stop_tag="%I1.2", motor_tag="%Q0.0")

# Initial scan: Start=0, Stop=0 (Stop button unpressed -> NC conducts)
state = {"%I1.1": 0, "%I1.2": 0, "%Q0.0": 0}
res1 = evaluate_scan_cycle(diagram, state, delta_time_ms=20)
print("Initial Motor State:", res1["outputs"]["%Q0.0"])  # 0

# Student presses momentary Start button for 1 scan cycle
state["%I1.1"] = 1
res2 = evaluate_scan_cycle(diagram, state, delta_time_ms=20)
print("Motor State with Start Pressed:", res2["outputs"]["%Q0.0"])  # 1

# Student releases Start button (Seal-in latch maintains power)
state["%I1.1"] = 0
res3 = evaluate_scan_cycle(diagram, state, delta_time_ms=20)
print("Motor State after Start Released:", res3["outputs"]["%Q0.0"])  # 1 (LATCHED!)

# Student presses Stop button (breaks continuity)
state["%I1.2"] = 1
res4 = evaluate_scan_cycle(diagram, state, delta_time_ms=20)
print("Motor State after Stop Pressed:", res4["outputs"]["%Q0.0"])  # 0 (DROPPED OUT!)
```

### Exercise 6.2: Transpilation to KinexBasic & Standalone Firmware Compilation
Lowering the ladder diagram to structured KinexBasic PLC scan code:

```python
from knexflow_library import compile_ld_to_bytecode, ld_to_kinexbasic

# Transpile diagram to KinexBasic scan-cycle source
kbas_code = ld_to_kinexbasic(diagram, scan_rate_hz=50, speed=100)
print("Transpiled KinexBasic:\n", kbas_code)

# Compile directly to PIC16F1527 32 KB controller binary firmware
bytecode = compile_ld_to_bytecode(diagram, scan_rate_hz=50)
print(f"Compiled Standalone Bytecode Length: {len(bytecode)} bytes")
```

---

## 4. Safety & Verification Checklist

Before running Ladder Diagram programs on physical K'NEX automation hardware:

- [ ] **E-Stop Verification**: Verify that pressing Stop (`%I1.2` or Spacebar in Web Studio) de-energizes all motor coils (`%Q0.0`–`%Q0.3`) within one scan cycle ($20\text{ ms}$).
- [ ] **Drop-Out Protection**: Ensure coil outputs are evaluated with drop-out de-energization (`else: stop motor X`) so broken wires or lost continuity automatically drop the motor offline.
- [ ] **Elevated Testing**: Ensure wheels or conveyor mechanisms are propped off the bench surface during initial scan cycle evaluation.
- [ ] **Scan Frequency Stability**: Verify the loop rate does not overrun the controller's communication baud rate or USB HID polling interval ($50\text{ Hz}$).
