#!/usr/bin/env python3
"""Unified Test Runner for K'NEX Flow (Node.js + Python test suites).

Executes both the Node.js test suite (Web Studio, Blockly, JS Text DSL, SFC, HID engine)
and the Python test suite (compiler parity, AST parser, hardware visual twin, audio,
debugger breakpoints, autonomous navigation, studio API) and reports a unified status.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run_node_tests() -> tuple[bool, int, int, float, str]:
    """Run Node.js tests via `node --test`."""
    start = time.perf_counter()
    cmd = ["node", "--test"]
    proc = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    duration = time.perf_counter() - start

    output = proc.stdout + "\n" + proc.stderr
    pass_match = re.search(r"[#ℹ]\s*pass\s+(\d+)", output)
    fail_match = re.search(r"[#ℹ]\s*fail\s+(\d+)", output)

    passed = int(pass_match.group(1)) if pass_match else 0
    failed = int(fail_match.group(1)) if fail_match else 0

    success = (proc.returncode == 0) and (failed == 0) and (passed > 0)
    return success, passed, failed, duration, output


def run_python_tests() -> tuple[bool, int, int, float, str]:
    """Run Python tests via `unittest discover`."""
    start = time.perf_counter()
    env = dict(os.environ)
    env["KNEXFLOW_DISABLE_PHYSICAL_HID"] = "1"
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    cmd = [sys.executable, "-m", "unittest", "discover", "-s", "tests/python", "-v"]
    proc = subprocess.run(
        cmd,
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    duration = time.perf_counter() - start

    output = proc.stdout + "\n" + proc.stderr
    ran_match = re.search(r"Ran\s+(\d+)\s+tests?", output)
    total_ran = int(ran_match.group(1)) if ran_match else 0

    # Look for failures or errors
    fail_match = re.search(r"FAILED\s*\((?:failures=(\d+))?(?:,?\s*errors=(\d+))?\)", output)
    failed = 0
    if fail_match:
        f_count = int(fail_match.group(1)) if fail_match.group(1) else 0
        e_count = int(fail_match.group(2)) if fail_match.group(2) else 0
        failed = f_count + e_count

    passed = total_ran - failed
    success = (proc.returncode == 0) and (failed == 0) and (total_ran > 0)
    return success, passed, failed, duration, output


def check_asset_freshness() -> tuple[bool, str]:
    """Verify that root assets and python/knexflow_library/web/ assets are synchronized."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    try:
        from sync_web_assets import check_asset_parity
        ok, mismatches = check_asset_parity()
        if ok:
            return True, "100% synchronized"
        return False, f"{len(mismatches)} desynchronized files: " + ", ".join(mismatches[:3])
    finally:
        if str(Path(__file__).resolve().parent) in sys.path:
            sys.path.remove(str(Path(__file__).resolve().parent))


def main() -> int:
    print("=" * 68)
    print("  K'NEX FLOW // UNIFIED REGRESSION & CODE HEALTH TEST RUNNER")
    print("=" * 68)
    print(f"  Working Directory: {ROOT}")
    print(f"  Python Runtime:    {sys.version.split()[0]}")
    print("-" * 68)

    print("[1/3] Checking Web Studio asset synchronization...", end="", flush=True)
    asset_ok, asset_msg = check_asset_freshness()
    if asset_ok:
        print(f" PASS ({asset_msg})")
    else:
        print(f" FAIL ({asset_msg})")

    print("[2/3] Running Node.js test suite...", end="", flush=True)
    node_ok, node_pass, node_fail, node_dur, node_out = run_node_tests()
    if node_ok:
        print(f" PASS ({node_pass} tests in {node_dur:.2f}s)")
    else:
        print(f" FAIL ({node_fail} failed, {node_pass} passed in {node_dur:.2f}s)")
        print(node_out)

    print("[3/3] Running Python test suite...", end="", flush=True)
    py_ok, py_pass, py_fail, py_dur, py_out = run_python_tests()
    if py_ok:
        print(f" PASS ({py_pass} tests in {py_dur:.2f}s)")
    else:
        print(f" FAIL ({py_fail} failed, {py_pass} passed in {py_dur:.2f}s)")
        print(py_out)

    total_pass = node_pass + py_pass
    total_fail = node_fail + py_fail
    total_time = node_dur + py_dur

    print("=" * 68)
    if asset_ok and node_ok and py_ok:
        print(f"  RESULT: ALL PASS! ({total_pass}/{total_pass} tests passed in {total_time:.2f}s)")
        print("=" * 68)
        return 0
    else:
        print(f"  RESULT: FAILED ({total_fail} test failures detected!)")
        print("=" * 68)
        return 1


if __name__ == "__main__":
    sys.exit(main())
