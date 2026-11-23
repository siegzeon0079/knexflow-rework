# K'NEX 3D CAD Viewer + Programmable Control Box (Side Project)

Standalone 3D WebGL (Three.js) viewer, kinematics simulator, and Bill of Materials (BOM) engine that:
- Uses **`Ed-GPT/knex-studio`** part definitions, Three.js geometry (`makeRenderPart`), and gear/axle kinematics (`motorDrive`, `stepMotor`) vendored in `cad-viewer/vendor/knex-studio/`.
- Uses **K'NEX Flow's KinexBasic DSL** (`../js/text-lexer.js`, `../js/text-programming.js`, `../js/text-runtime.js`) read-only—**no existing repository files are modified**.
- Renders a **3D Programmable Control Box** alongside the loaded `.knex.json` or Set 79100/79484 robotics model, mapping motors to Ports **A–D** and driving them via KinexBasic programs, manual port buttons, or `model.controller` keyboard bindings.

## Features

- **Official K'NEX Parts Catalog & Interactive BOM (`src/knex-parts-data.json`, `src/knex-parts-data.js`):**
  - 882 non-micro parts (873 unique part numbers across 10 categories) with **Model BOM** mass roll-ups, text filtering, 1-click `knex-model-bom.csv` export, **Parts Catalog** search, and 3D raycast part inspection.
- **Set 79100 / 79484 Digital Twin Models & 3D Spline Wire Harnesses:**
  - **79100 Line Tracker (`src/line-tracker-79100.js`):** Verified 32-step snapped assembly (63 parts, 70+ links), 4-cable Catmull-Rom 3D wire harness (`99882R`), and Bench + 3D Drive Mode kinematics.
  - **79100 Bi-Ped Robot (`src/biped-79100.js`):** Authentic 75-step, 93-part build with vertical Control Box (`791001`), 4× Control Motors (`92845`), 5× 82T + 2× 14T gears driving articulated arms, all 4 sensors (`791002`–`791005`), and 8-cable 3D spline harness.
  - **Closed-World Inventory Validator (`src/model-validator.js`):** Enforces Set 79100/79484 part budgets (`validateSet79100Inventory`).
- **Electronics Decal/Texture Maps & Multiview SVG Blueprints:**
  - High-DPI canvas-baked 4-line transflective Control Box LCD, directional D-pad, and port silkscreens (`vendor/knex-studio/robotics-79100.js`), plus 4-panel Top/Side/Front/Isometric vector blueprint exporter (`tools/render-multiview.mjs`).
- **Material Design 3 + WIS Blue/Gold Theme:**
  - Dark/Light mode toggle (`#themeModeBtn`, `[data-theme="light"]`) with `localStorage` persistence and WIS Royal Blue/Gold accents (`data-house="blue"`).

## Running Locally

Serve from the repository root (`knexflow-rework/`) so `../js/` resolves:

```powershell
python -m http.server 8080
```

Then open:

```text
http://localhost:8080/cad-viewer/
```

You can drag-and-drop any `.knex.json` file (such as `Three-axis crown gearbox.knex.json`) directly onto the 3D viewport, or select from the built-in K'NEX Studio and Set 79100 examples.

## Running Automated Tests

```powershell
node --test cad-viewer/tests/*.test.js
```

Total: **19 / 19 tests passing** across `line-tracker-79100.test.js`, `biped-79100.test.js`, `parts-catalog.test.js`, and `theme-parity.test.js`.
