# Third-Party Notices & Attributions

K'NEX Flow is licensed under the GNU General Public License v3.0 ([LICENSE](LICENSE)) for the Web Studio IDE, standalone desktop app, and compiler toolchain, and the Apache License 2.0 ([python/LICENSE](python/LICENSE)) for the Python SDK (`knexflow-library`).

The third-party and upstream components listed below retain their own copyrights and license terms and are **not** relicensed under K'NEX Flow's GPL-3.0 or Apache-2.0 licenses.

---

## 1. K'NEX Studio (`Ed-GPT/knex-studio`) — 3D CAD Viewer Engine & Part Models

* **Upstream Author:** `Ed-GPT` (Ed van der Molen)
* **Upstream Repository:** https://github.com/Ed-GPT/knex-studio
* **Live Upstream Editor:** https://ed-gpt.github.io/knex-studio/
* **License:** MIT License (`Copyright (c) 2026 Ed van der Molen`, [`cad-viewer/vendor/knex-studio/LICENSE`](cad-viewer/vendor/knex-studio/LICENSE))
* **Location in this repository:** `cad-viewer/vendor/knex-studio/`

### Scope & Attribution
The `cad-viewer/` side project builds on **Ed-GPT/knex-studio** for:
* 3D K'NEX part geometry, meshes, and `makeRenderPart` rendering (`render-part.js`, `*-geometry.js`, `*-models.js`)
* Snapping, constraint, and assembly engine (`engine.js`, `part-specs.js`, `bores.js`)
* Gear, motor, and drive kinematics (`motor.js`, `gears.js`, `classic-motors.js`)
* 3D driving arena and examples (`playground.js`, `playground-view.js`, `examples.js`)

### Original K'NEX Flow Additions vs. Upstream Modifications
* **Original K'NEX Flow code (`cad-viewer/src/*` and `cad-viewer/vendor/knex-studio/robotics-79100.js`):**
  * Set 79100 Control Box 3D mesh, canvas-baked LCD/decal textures, Line Tracker & Bi-Ped models, closed-world inventory validator, Parts/BOM catalog, and KinexBasic DSL runtime integration.
* **Local compatibility patches to upstream files:**
  * `cad-viewer/vendor/knex-studio/engine.js` and `cad-viewer/vendor/knex-studio/part-specs.js`: minimal hooks to register Set 79100 robotics parts and red 82T gears.

### License Status Notice
Upstream `Ed-GPT/knex-studio` is licensed under the **MIT License** ([`cad-viewer/vendor/knex-studio/LICENSE`](cad-viewer/vendor/knex-studio/LICENSE), confirmed in [Ed-GPT/knex-studio#3](https://github.com/Ed-GPT/knex-studio/issues/3)). Upstream source files in `cad-viewer/vendor/knex-studio/` are vendored under the MIT License and retain their original copyright and MIT permission notice.

---

## 2. Bundled Dependencies in `cad-viewer/vendor/knex-studio/`

| Component | Author / Copyright | License | License File |
|---|---|---|---|
| **Three.js** | `Copyright © 2010-2025 three.js authors` | MIT License | [THREE-LICENSE](cad-viewer/vendor/knex-studio/vendor/THREE-LICENSE) |
| **cannon-es** | `Copyright (c) 2015 cannon.js Authors` | MIT License | [cannon-es.LICENSE](cad-viewer/vendor/knex-studio/vendor/cannon-es.LICENSE) |
| **three-mesh-bvh** | `Copyright (c) 2018 Garrett Johnson` | MIT License | [three-mesh-bvh.LICENSE](cad-viewer/vendor/knex-studio/vendor/three-mesh-bvh.LICENSE) |
| **Raleway** font | The Raleway Project Authors | SIL Open Font License 1.1 | [RALEWAY-OFL.txt](cad-viewer/vendor/knex-studio/fonts/RALEWAY-OFL.txt) |
| **Space Grotesk / Space** font | Florian Karsten | SIL Open Font License 1.1 | [SPACE-OFL.txt](cad-viewer/vendor/knex-studio/fonts/SPACE-OFL.txt) |

---

## 3. Web Studio Bundled Dependencies (`vendor/`)

| Component | Project | License | Location |
|---|---|---|---|
| **Google Blockly** | https://github.com/google/blockly | Apache License 2.0 | `vendor/blockly/` |
| **Lucide Icons** | https://github.com/lucide-icons/lucide | ISC License | `vendor/lucide/` |
| **Tailwind CSS** | https://github.com/tailwindlabs/tailwindcss | MIT License | `vendor/tailwind.css` |
| **JetBrains Mono & Rajdhani** fonts | JetBrains / Indian Type Foundry | SIL Open Font License 1.1 | `vendor/fonts/` |
