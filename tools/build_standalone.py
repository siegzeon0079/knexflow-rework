#!/usr/bin/env python3
"""Build Standalone Desktop Executable for K'NEX Flow using PyInstaller.

Automates building onefile or onedir standalone bundles:
  - Windows: dist/knexflow-app.exe
  - Linux:   dist/knexflow-app.bin
  - macOS:   dist/K'NEX Flow.app

Bundles knexflow_library, embedded Web Studio assets (index.html, css, js, vendor),
and optional pywebview/desktop launcher components.
"""

from __future__ import annotations

import argparse
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOOLS_DIR = Path(__file__).resolve().parent
PYTHON_DIR = ROOT / "python"
WEB_ASSETS_DIR = PYTHON_DIR / "knexflow_library" / "web"
ENTRY_POINT = TOOLS_DIR / "standalone_entrypoint.py"


def ensure_web_assets_synced() -> None:
    """Run asset synchronization to ensure bundled assets are fresh."""
    sys.path.insert(0, str(TOOLS_DIR))
    try:
        import sync_web_assets

        print("[PREFLIGHT] Synchronizing and verifying web assets...")
        sync_web_assets.sync_assets()
    finally:
        if str(TOOLS_DIR) in sys.path:
            sys.path.remove(str(TOOLS_DIR))


def generate_entrypoint_if_missing() -> Path:
    """Create a minimal entrypoint wrapper for PyInstaller."""
    if not ENTRY_POINT.exists():
        content = (
            '"""PyInstaller standalone executable entrypoint for K\'NEX Flow."""\n'
            "import sys\n"
            "from knexflow_library.__main__ import main\n\n"
            "if __name__ == '__main__':\n"
            "    # Default standalone executable invocation launches 'app' subcommand if no arguments\n"
            "    argv = sys.argv[1:] if len(sys.argv) > 1 else ['app']\n"
            "    sys.exit(main(argv))\n"
        )
        ENTRY_POINT.write_text(content, encoding="utf-8")
    return ENTRY_POINT


def build_standalone(
    mode: str = "onefile",
    dist_dir: Path | None = None,
    build_dir: Path | None = None,
    clean: bool = True,
) -> int:
    """Execute PyInstaller build with configured metadata and data trees."""
    ensure_web_assets_synced()
    entry = generate_entrypoint_if_missing()

    dist = dist_dir or (ROOT / "dist")
    work = build_dir or (ROOT / "build")

    system = platform.system()
    if system == "Windows":
        app_name = "knexflow-app"
    elif system == "Darwin":
        app_name = "K'NEX Flow"
    else:
        app_name = "knexflow-app"

    # Separator for PyInstaller --add-data: ';' on Windows, ':' on Unix
    sep = ";" if system == "Windows" else ":"
    data_spec = f"{WEB_ASSETS_DIR.resolve()}{sep}knexflow_library/web"

    cmd: list[str] = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--name",
        app_name,
        f"--{mode}",
        "--add-data",
        data_spec,
        "--paths",
        str(PYTHON_DIR.resolve()),
        "--distpath",
        str(dist.resolve()),
        "--workpath",
        str(work.resolve()),
        "--specpath",
        str((ROOT / "build").resolve()),
    ]

    # Icon if available
    icon_path = ROOT / "favicon.ico"
    if icon_path.exists() and system == "Windows":
        cmd.extend(["--icon", str(icon_path.resolve())])

    # Hidden imports that dynamic loaders or optional backends might use
    cmd.extend([
        "--hidden-import", "knexflow_library",
        "--hidden-import", "knexflow_library.studio",
        "--hidden-import", "knexflow_library.desktop",
        "--hidden-import", "knexflow_library.transport",
        "--hidden-import", "knexflow_library.esp32",
        "--hidden-import", "pywinusb",
        "--hidden-import", "pywinusb.hid",
        "--hidden-import", "hid",
        "--hidden-import", "serial",
        "--hidden-import", "serial.tools.list_ports",
    ])

    if clean:
        cmd.append("--clean")

    cmd.append(str(entry.resolve()))

    print("=" * 68)
    print("  K'NEX FLOW // STANDALONE EXECUTABLE BUILDER")
    print("=" * 68)
    print(f"  Target OS:   {system} ({platform.machine()})")
    print(f"  Mode:        {mode}")
    print(f"  Entry Point: {entry}")
    print(f"  Assets:      {WEB_ASSETS_DIR}")
    print(f"  Output Dir:  {dist}")
    print("=" * 68)

    try:
        proc = subprocess.run(cmd, cwd=ROOT)
        if proc.returncode != 0:
            print(f"\n[ERROR] PyInstaller build failed with exit code {proc.returncode}", file=sys.stderr)
            return proc.returncode
    except FileNotFoundError:
        print(
            "\n[ERROR] PyInstaller is not installed in the current Python environment.\n"
            "Install with: pip install pyinstaller\n",
            file=sys.stderr,
        )
        return 2

    print("\n[SUCCESS] Standalone executable build completed!")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build K'NEX Flow standalone executable.")
    parser.add_argument(
        "--mode",
        choices=["onefile", "onedir"],
        default="onefile",
        help="PyInstaller output mode (default: onefile)",
    )
    parser.add_argument("--dist", type=Path, help="Override dist output directory")
    parser.add_argument("--build", type=Path, help="Override build working directory")
    parser.add_argument("--no-clean", action="store_true", help="Skip --clean flag")
    args = parser.parse_args(argv)

    return build_standalone(
        mode=args.mode,
        dist_dir=args.dist,
        build_dir=args.build,
        clean=not args.no_clean,
    )


if __name__ == "__main__":
    raise SystemExit(main())
