# K'NEX 3D CAD Viewer + Programmable Control Box (Side Project)

Standalone 3D viewer prototype that:
- Uses **`Ed-GPT/knex-studio`** part definitions, Three.js geometry (`makeRenderPart`), and gear/axle kinematics (`motorDrive`, `stepMotor`) vendored in `cad-viewer/vendor/knex-studio/`.
- Uses **K'NEX Flow's KinexBasic DSL** (`../js/text-lexer.js`, `../js/text-programming.js`, `../js/text-runtime.js`) read-only—**no existing repository files are modified**.
- Renders a **3D Programmable Control Box** alongside the loaded `.knex.json` model, mapping motors to Ports **A–D** and driving them via KinexBasic programs, manual port buttons, or `model.controller` keyboard bindings.

## Running Locally

Serve from the repository root (`knexflow-rework/`) so `../js/` resolves:

```powershell
python -m http.server 8080
```

Then open:

```text
http://localhost:8080/cad-viewer/
```

You can drag-and-drop any `.knex.json` file (such as `Three-axis crown gearbox.knex.json`) directly onto the 3D viewport, or select from the built-in K'NEX Studio examples.
