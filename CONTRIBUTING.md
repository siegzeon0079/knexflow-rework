# Contributing to K'NEX Flow

Thank you for your interest in contributing to K'NEX Flow! We welcome bug reports, feature enhancements, documentation improvements, and classroom curriculum ideas.

---

## Code of Conduct

Please maintain a respectful, constructive, and educational environment for students, teachers, and developers alike.

---

## Licensing Architecture

K'NEX Flow uses a **tiered open-source licensing model**:

1. **Web Studio IDE & Compiler Toolchain**: Licensed under the **GNU General Public License v3.0 (GPL-3.0)** ([LICENSE](LICENSE)).
   * Any distribution, fork, or derivative of the Web Studio frontend, offline server, or compiler tooling must remain open-source under GPL-3.0.
2. **Python SDK & ROS 2 Bridge (`knexflow-library`)**: Licensed under the **Apache License, Version 2.0** ([python/LICENSE](python/LICENSE)).
   * Contributions to `python/knexflow_library/` are licensed under Apache-2.0 to ensure educational, competition robotics, and research users can embed and subclass the library without copyleft constraints.

---

## Development Setup

### Prerequisites
* **Node.js 20+** (native `node --test` runner is used; no extra test runner npm packages needed)
* **Python 3.10+** (stdlib-only design; no external runtime dependencies required for core compilation)

### Getting Started
```bash
# Clone the repository
git clone https://github.com/siegzeon0079/knexflow-rework.git
cd knexflow-rework

# Install the Python SDK in editable development mode
pip install -e python

# Launch the offline Web Studio IDE
python -m knexflow_library.studio
# Or use the CLI:
knexflow studio
```

---

## Running Tests

All contributions must pass the complete unified test suite:

```bash
# Run both Node.js and Python test suites in unified runner:
python tools/test_all.py

# Or run test suites individually:
node --test
python -m unittest discover -s tests/python -v
```

---

## Pull Request Guidelines

1. **Keep it self-contained**: The core Python compiler and Web Studio are designed to be offline-first and dependency-free. Avoid introducing heavy or unvendored external dependencies without discussion.
2. **Preserve safety limits**: Any changes to motor controls, flash commits, or battery threshold logic must respect the hardware safety limits documented in [todo.md](todo.md) and [README.md](README.md).
3. **Add automated tests**: Include unit tests for new blocks, AST syntax, compiler lowerings, or device abstractions in `tests/` or `tests/python/`.
