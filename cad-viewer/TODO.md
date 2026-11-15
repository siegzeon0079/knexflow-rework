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
- [x] **Verified Step 1–3: Core Base Frame & Control Box Mount:**
  - Control Box (`791001`) oriented inverted (battery bay facing up during base assembly).
  - 4× Dark Gray 86mm rods (`r-909532d`): 2 longitudinal rails through the Control Box side tubes + 2 transverse end crossbars.
  - 8× 5-way connectors (`c-yellow` mold, molded in light gray in set 79100): 4 base corner joints + 4 vertical riser brackets.
  - 6× Black 16mm micro-rods (`r-90960`): vertical standoff posts.
  - 2× Yellow round end caps (`90984Y`): outer axle/rod stops.
- [ ] **Verify Step 4+ Subassemblies (Awaiting subsequent instruction pages):**
  - Motor mounting drop brackets & drivetrain linkages.
  - Front downward color sensor mount & ultrasonic distance sensor bracket.
  - Rear parabolic skid dish attachment ($Y = 12\text{ mm}$ ground contact).
- [ ] **Closed-World Inventory Constraints Validator:**
  - Enforce inventory budgeting for Set 79484 / 79100:
    - 103 Black 16mm micro-rods (ensuring color solver treats black rods as 16mm when building robotics models).
    - 33 Dark Gray 86mm rods (yellow-length equivalent).
    - Exactly 6 Red 82T gears, 2 Blue 14T gears, 4 motors, 1 control box, 1 distance sensor, 1 color sensor, 1 bumper switch.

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
- [ ] **Spline-Rendered Modular Wire Harnesses:**
  - Render physical 3D Catmull-Rom / B-spline wire curves connecting ports to components using authentic cable lengths & jacket colors:
    - Port A $\rightarrow$ Left Drive Motor (Red Cable, ~30 cm)
    - Port D $\rightarrow$ Right Drive Motor (Red Cable, ~30 cm)
    - Port 2/3 $\rightarrow$ Downward Color Sensor (Red Cable, ~30 cm)
    - Port 1 $\rightarrow$ Bumper Push-Button Switch (Black Cable, ~15 cm)
  - Animate cable endpoints when entering/exiting Drive Mode or repositioning parts.

### Priority 4: Visual Fidelity & Texture Detailing
- [ ] **Decal / Texture Maps for Electronics:**
  - High-DPI canvas-baked textures for the Control Box:
    - 4-line LCD display with active contrast grid.
    - Red 5-button directional D-pad.
    - Silk-screened port labels: Motors `A`, `B`, `C`, `D` on top; Sensors `1`..`6` on side.
  - Motor housing detailing: red keyed axle output hub and mounting clip ribs.

### Priority 5: Calibrated Physics & Mass Distribution
- [ ] **Realistic Vehicle Dynamics:**
  - Calculate exact center-of-mass from component masses (~525 g total: Control Box ~260 g with AA batteries, 2× Motors 180 g, chassis rods & connectors ~85 g).
  - Tune rear skid dish sliding friction coefficient vs. front drive wheel traction in `driveView.step()`.
  - Validate 80 RPM direct-drive turn rate against physical Line Tracker telemetry.

---

## 4. Alternate Models from Set 79100 / 79484 to Support
- [ ] **Model 2: Bi-Ped Robot (Lesson 3)** — Walking linkage with dual motor eccentric crank mechanism.
- [ ] **Model 3: Search & Rescue Robot (Lesson 4)** — Gripper arm / mast mechanism using crown/spur gear reductions.
- [ ] **Model 4: Ball Factory (Lesson 5 / 46-Page Alt Guide)** — Automated ball elevator, color sorting gate, and return ramp.
