# CAD Viewer & 79100 Robotics Digital Twin — Roadmap & Tasks

> **Status:** Active side project in `cad-viewer/`  
> **Target System:** K'NEX Education Robotics Building System (Set 79484 / 79100)  
> **Live Demo:** https://siegzeon0079.github.io/knexflow-rework/cad-viewer/  
> **Last Updated:** 2026-12-10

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
  - 19/19 unit tests passing across 4 suites (`line-tracker-79100.test.js`, `biped-79100.test.js`, `parts-catalog.test.js`, `theme-parity.test.js`) via Node.js test runner (`node --test cad-viewer/tests/*.test.js`).
- [x] **79100 Line Tracker 32-Step Verification, Inventory Validator & Part Number Normalization (`src/model-validator.js`, `vendor/knex-studio/robotics-79100.js`, `src/knex-parts-data.js`):**
  - Verified all 32 manual steps (pp. 64–81), enforced Set 79484/79100 closed-world inventory budgeting (`validateSet79100Inventory`), and normalized synthetic part IDs to official catalog numbers (`791001`–`791005`, `92845`, `21841`, `91282D`) with bidirectional alias lookup.
- [x] **3D Catmull-Rom Cable Harness Simulation & Electronics Texture Maps (`src/line-tracker-79100.js`, `vendor/knex-studio/robotics-79100.js`, `src/viewer.js`):**
  - Implemented dynamic 3D spline modular cables (`99882R`) synced across Bench Mode and 3D Drive Mode, plus high-DPI canvas-baked Control Box LCD/D-pad/port labels and detailed motor/sensor housings.
- [x] **Model 2: Bi-Ped Robot (Lesson 3, Manual pp. 27–63, Steps 1–75) (`src/biped-79100.js`, `tests/biped-79100.test.js`):**
  - Authentic 93-part build with vertical Control Box (`791001`), 4× Control Motors (`92845`), 5× 82T gears + 2× 14T blue gears, 190mm spine rod (`90955`), all 4 sensors (`791002`–`791005`), 8-cable 3D spline harness, and Set 79100/79484 inventory compliance.
- [x] **Material Design 3 + WIS Blue/Gold Theme Port (`index.html`, `styles.css`, `src/viewer.js`, `tests/theme-parity.test.js`):**
  - Ported M3 semantic tokens, Dark/Light mode toggle (`#themeModeBtn`, `[data-theme="light"]`), and unified `data-house="blue"` WIS Royal Blue/Gold accents matching the main Web Studio (`631c8e2`, `63cda79`).

---

## 3. Pending Tasks & Improvements

### Calibrated Physics & Mass Distribution (79100 Line Tracker)
- [ ] **Realistic Vehicle Dynamics:**
  - Calculate exact center-of-mass from component masses (~525 g total: Control Box ~260 g with AA batteries, 2× Motors 180 g, chassis rods & connectors ~85 g).
  - Tune rear skid dish sliding friction coefficient vs. front drive wheel traction in `driveView.step()`.
  - Validate 80 RPM direct-drive turn rate against physical Line Tracker telemetry.

---

## 4. Alternate Models from Set 79100 / 79484 to Support
- [ ] **Model 3: Search & Rescue Robot (Lesson 4)** — Gripper arm / mast mechanism using crown/spur gear reductions.
- [ ] **Model 4: Ball Factory (Lesson 5 / 46-Page Alt Guide)** — Automated ball elevator, color sorting gate, and return ramp.
