# CAD Viewer & 79100 Robotics Digital Twin — Roadmap & Tasks

> **Status:** Active side project in `cad-viewer/`  
> **Target System:** K'NEX Education Robotics Building System (Set 79484 / 79100)  
> **Last Updated:** 2026-11-14

---

## 1. Project Overview & Scope
The CAD Viewer is an independent side project providing an interactive 3D WebGL (Three.js) viewer, kinematics simulator, and Bill of Materials (BOM) engine for K'NEX models. It simulates physical models (such as the 79100 Line Tracker and Ball Factory), validates snapped assembly constraints, renders orthographic multiview SVGs, and interfaces with the K'NEX Flow DSL and hardware control protocol.

---

## 2. Completed Milestones

- [x] **Official K'NEX Parts Catalog Ingestion (`cad-viewer/src/knex-parts-data.json`, `knex-parts-data.js`):**
  - Extracted 882 non-micro parts (873 unique part numbers) from official scans/PDF (`kpartslist.pdf`).
  - Categorized into 10 groups: `connectors` (90), `rods` (81), `wheels` (73), `coaster` (46), `motors` (44), `panels` (43), `clips` (38), `computer` (21), `gears` (19), `extras` (427).
  - Fast query utilities: `getPartByNumber(pn)` and `searchParts(query, group)`.
- [x] **Interactive Bill of Materials (BOM) & Catalog Explorer (`index.html`, `styles.css`, `viewer.js`):**
  - **Model BOM Tab:** Live roll-up of part numbers, quantities, unit/subtotal masses, category breakdowns, instant text filter, and one-click CSV export (`knex-model-bom.csv`).
  - **Parts Catalog Tab:** Interactive search browser with category filter pills and color swatches.
  - **Raycast 3D Inspection:** Clicking any part in the 3D scene displays its official part number badge, color swatch, name, and gear train reduction ratio.
- [x] **79100 Line Tracker Snapped Assembly Model (`src/line-tracker-79100.js`):**
  - Snapped 63-part, 70+ link model compatible with Bench 3D and Drive Mode.
  - Verified with automated tests: world-space link coincidence, ground clearance ($Y = 12\text{ mm}$), and bilateral symmetry (`tests/line-tracker-79100.test.js`).
- [x] **Multiview Orthographic & Isometric SVG Renderer (`tools/render-multiview.mjs`):**
  - Generates 4-panel vector blueprints: Top, Side, Front, and Isometric views.
- [x] **Automated Test Suite (`cad-viewer/tests/*.test.js`):**
  - 7/7 unit tests passing via Node.js test runner (`node --test cad-viewer/tests/*.test.js`).

---

## 3. Pending Tasks & Improvements for 79100 Line Tracker

### Priority 1: Assembly Verification & Instruction Alignment
- [x] **Complete 32-Step Instruction Verification (Pages 64–81):**
  - **Steps 1–3 (Base Chassis):** Inverted Control Box (`791001`), 4× 86mm dark gray rods (`r-909532d`), 8× 5-way connectors, 6× 16mm micro-rods (`r-90960`), 2× yellow end caps (`90984Y`).
  - **Steps 4–5 (Upper Truss Ring & Outriggers):** 10× 32mm white rods, 8× blue 7-way 3D connectors, 3× 5-way connectors.
  - **Steps 6–7 (Dual-Deck Rear Outriggers):** 4× blue 54mm rods, 2× white 8-way round hubs, 2× 16mm micro-rods, 1× 32mm white rod.
  - **Steps 8–9 (Front Center Mast & Bumper Wings):** 1× 86mm vertical mast, 5× 32mm white rods, 6× 16mm micro-rods, 3× 5-way connectors, 2× blue 7-way 3D connectors.
  - **Step 10 (Optical Color Sensor Tower):** 1× Color/Light Sensor (`791002`) on central mast via 2× purple 3D sliders and 1× white 8-way faceplate, capped with 1× gray slider clip (`91441`).
  - **Steps 11–12 (Front Corner Columns & Cross-Brace):** 2× 86mm columns, 4× spacers (`90990`), 2× purple 3D sliders, 2× 32mm white rods.
  - **Steps 13–14 (Front Triangular Cowled Bumper Shield):** 4× red 3-way deflector teeth, 1× white 8-way hub, 2× 5-way, 2× 3-way, 3× 32mm white rods, 8× 16mm micro-rods.
  - **Steps 15–18 (Left Drivetrain & Motor Clamp):** 1× 60mm racing wheel (`91160`), 1× narrow hub (`91254`), 1× 86mm orange fluted axle (`91282D`), 1× tan lock clip (`90900`), suspension drop truss, 1× Robotics Motor (`92845`), 1× yellow axle bushing (`91255`).
  - **Steps 19–20 (Left Motor Torque Arm & Deck Stiffener):** 2× blue 54mm rods, 2× black Y-clips (`91440B`).
  - **Steps 21–24 (Right Drivetrain & Motor Clamp):** Symmetric mirror build of right wheel, suspension truss, fluted axle, right Robotics Motor (`92845`), and yellow axle bushing.
  - **Steps 25–26 (Right Motor Torque Arm & Deck Stiffener):** 2× blue 54mm rods, 2× black Y-clips (`91440B`).
  - **Steps 27–28 (Rear Gliding Skid Dish & 180° Inversion):** 1× Parabolic Skid Dish (`21841`), rear ladder tower, and flipping the robot right-side up onto its wheels.
  - **Steps 29–30 (Motor Wiring):** Left Motor $\rightarrow$ Motor Output D, Right Motor $\rightarrow$ Motor Output A (via 2× red modular cables `99882R`).
  - **Step 31 (Color Sensor Wiring):** Downward Color/Light Sensor $\rightarrow$ Sensor Input 2 (via red modular cable) + rear sensor mount.
  - **Step 32 (Bumper Sensor Wiring):** Rear Push-Button Bumper Sensor $\rightarrow$ Sensor Input 4 (via red modular cable). Model 100% complete!
- [x] **Closed-World Inventory Constraints Validator (`src/model-validator.js`, `src/viewer.js`, `tests/line-tracker-79100.test.js`):**
  - Enforced closed-world inventory budgeting (`validateSet79100Inventory`, `SET_79100_INVENTORY_BUDGET`) for Set 79484 / 79100:
    - 103 Black 16mm micro-rods (`resolveRoboticsRodSpec` treats `r-90960` / `r-rigid-black` as 16mm when building robotics models).
    - 33 Dark Gray 86mm rods (`r-909532d`, yellow-length equivalent).
    - 6 Red/Large 82T gears, 2 Blue 14T gears, 4 motors (`92845`), 1 control box (`791001`), 1 distance sensor (`791004`), 1 color sensor (`791002`), 1 bumper switch (`791003`), 2 LEDs (`791005`), and flags non-79100 legacy motors.

### Priority 2: Part Number Normalization
- [x] **Official 5/6-Digit Part Numbers in `robotics-79100.js` & Catalog:**
  - Replaced placeholder synthetic IDs with official catalog numbers:
    - `79100-CB` $\rightarrow$ `791001` (K'NEX Robotics Control Box)
    - `79100-MTR` $\rightarrow$ `92845` (K'NEX Robotics Control Motor)
    - `79100-CLR` $\rightarrow$ `791002` (K'NEX Robotics Color/Light Sensor)
    - `79100-BTN` $\rightarrow$ `791003` (K'NEX Robotics Push Button Sensor)
    - `79100-DST` $\rightarrow$ `791004` (K'NEX Robotics Ultrasonic Distance Sensor)
    - `79100-LED` $\rightarrow$ `791005` (K'NEX Robotics Tri-Color LED Module)
    - `79100-SKD` $\rightarrow$ `21841` (K'NEX Skid Plate / Parabolic Dish Black)
    - `79100-AXL` $\rightarrow$ `91282D` (K'NEX Fluted Drive Rod 86mm Orange)
  - Added official catalog entries in `knex-parts-data.js` and `knex-parts-data.json`.
  - Added alias resolver in `getPartByNumber()` for bidirectional compatibility.
  - Verified 100% resolution in Model BOM and unit tests.

### Priority 3: 3D Cable Harness Simulation
- [x] **Spline-Rendered Modular Wire Harnesses (`src/line-tracker-79100.js`, `src/viewer.js`, `tests/line-tracker-79100.test.js`):**
  - Implemented authentic 3D Catmull-Rom spline modular cable harnesses using official K'NEX red jacket color (`#d92b2b`, 1.5mm radius, 3mm diameter) and dark gray RJ strain-relief connector boots (`#181c22`):
    - **Port D $\rightarrow$ Left Drive Motor** (Modular Cable `99882R`, ~133 mm)
    - **Port A $\rightarrow$ Right Drive Motor** (Modular Cable `99882R`, ~133 mm)
    - **Sensor Input 2 $\rightarrow$ Downward Color/Light Sensor** (Modular Cable `99882R`, ~174 mm)
    - **Sensor Input 4 $\rightarrow$ Rear Push-Button Bumper Sensor** (Modular Cable `99882R`, ~146 mm)
  - Synchronized across both **Bench Mode** and **3D Drive Mode**:
    - Automatically hides redundant floor dummy control box when an onboard control box is present.
    - Attaches dynamic cable splines to vehicle coordinates so cables move, yaw, and bank with the chassis along the circuit in real-time.
    - Updated `dslRunner` and telemetry sensor polling to map inputs 2 and 4 seamlessly.

### Priority 4: Visual Fidelity & Texture Detailing
- [x] **Decal / Texture Maps for Electronics (`vendor/knex-studio/robotics-79100.js`, `src/viewer.js`):**
  - High-DPI canvas-baked textures for the Control Box (`512×512` top & `512×256` LCD):
    - Live 4-line transflective LCD display with active pixel-matrix contrast grid (`renderLcd` synced in Bench & 3D Drive Modes).
    - Red 5-button directional D-pad and recessed RJ-11/6P6C socket cutouts with gold contact pins.
    - Silk-screened port labels: Motor Outputs `D`, `C`, `B`, `A` on front/top; Sensor Inputs `1`..`6` on right side.
  - Motor housing detailing (`m-robotics-79100`): red keyed `+` cross-flute axle output hubs on both faces, side structural ribs, top cooling fins, and molded RJ cable socket boss.
  - Sensor housing detailing: optical emitter/lens ring (`791002`), stepped plunger collar (`791003`), and ultrasonic transducer grilles (`791004`).

### Priority 5: Calibrated Physics & Mass Distribution
- [ ] **Realistic Vehicle Dynamics:**
  - Calculate exact center-of-mass from component masses (~525 g total: Control Box ~260 g with AA batteries, 2× Motors 180 g, chassis rods & connectors ~85 g).
  - Tune rear skid dish sliding friction coefficient vs. front drive wheel traction in `driveView.step()`.
  - Validate 80 RPM direct-drive turn rate against physical Line Tracker telemetry.

---

## 4. Alternate Models from Set 79100 / 79484 to Support
- [x] **Model 2: Bi-Ped Robot (Lesson 3, Manual pp. 27–63, Steps 1–75) (`src/biped-79100.js`, `tests/biped-79100.test.js`):** — Authentic 93-part build with vertical Control Box (`791001`), 4× Control Motors (`92845`: 2 leg walking motors on Outputs `C`/`D` + 2 shoulder drive motors on Outputs `A`/`B`), `5×` 82T gears + `2×` 14T blue gears driving articulated 3-finger arms, `190mm` vertical spine rod (`90955`), all 4 sensors (Color/Light `791002` $\rightarrow$ Input `1`, Distance `791004` $\rightarrow$ Input `3`, Push Button `791003` $\rightarrow$ Input `4`, Tri-Color LED `791005` $\rightarrow$ LED `1`), 8-cable 3D spline harness (`2` black, `4` red, `1` blue, `1` yellow), and Set 79100/79484 inventory compliance.
- [ ] **Model 3: Search & Rescue Robot (Lesson 4)** — Gripper arm / mast mechanism using crown/spur gear reductions.
- [ ] **Model 4: Ball Factory (Lesson 5 / 46-Page Alt Guide)** — Automated ball elevator, color sorting gate, and return ramp.
