#!/usr/bin/env python3
"""Synchronize and verify Web Studio assets between root and knexflow_library.

Ensures that index.html, css/, js/, and vendor/ remain bit-for-bit identical between
the repository root and python/knexflow_library/web/.
"""

from __future__ import annotations

import argparse
import filecmp
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = ROOT
DST_DIR = ROOT / "python" / "knexflow_library" / "web"

ANDROID_DST_DIR = ROOT / "android" / "app" / "src" / "main" / "assets" / "web"

SYNC_ITEMS = [
    "index.html",
    "favicon.ico",
    "css",
    "js",
    "vendor",
    "docs",
]


def check_asset_parity() -> tuple[bool, list[str]]:
    """Compare root assets against python/knexflow_library/web/ assets."""
    mismatches: list[str] = []

    for item in SYNC_ITEMS:
        src_path = SRC_DIR / item
        dst_path = DST_DIR / item

        if not src_path.exists():
            continue

        if src_path.is_file():
            if not dst_path.exists() or not filecmp.cmp(src_path, dst_path, shallow=False):
                mismatches.append(f"File mismatch or missing: {item}")
        elif src_path.is_dir():
            for src_file in src_path.rglob("*"):
                if src_file.is_file():
                    rel = src_file.relative_to(SRC_DIR)
                    dst_file = DST_DIR / rel
                    if not dst_file.exists() or not filecmp.cmp(src_file, dst_file, shallow=False):
                        mismatches.append(f"Asset mismatch: {rel.as_posix()}")

    return len(mismatches) == 0, mismatches


def sync_assets(dry_run: bool = False) -> int:
    """Copy root web assets into python/knexflow_library/web/."""
    DST_DIR.mkdir(parents=True, exist_ok=True)
    synced_count = 0

    for item in SYNC_ITEMS:
        src = SRC_DIR / item
        dst = DST_DIR / item

        if not src.exists():
            continue

        if src.is_file():
            if not dst.exists() or not filecmp.cmp(src, dst, shallow=False):
                synced_count += 1
                if not dry_run:
                    shutil.copy2(src, dst)
                print(f"{'[DRY-RUN] ' if dry_run else ''}Synced file: {item}")
        elif src.is_dir():
            for src_file in src.rglob("*"):
                if src_file.is_file():
                    rel = src_file.relative_to(SRC_DIR)
                    dst_file = DST_DIR / rel
                    dst_file.parent.mkdir(parents=True, exist_ok=True)
                    if not dst_file.exists() or not filecmp.cmp(src_file, dst_file, shallow=False):
                        synced_count += 1
                        if not dry_run:
                            shutil.copy2(src_file, dst_file)
                        print(f"{'[DRY-RUN] ' if dry_run else ''}Synced: {rel.as_posix()}")

    print(f"Asset sync complete. {synced_count} asset(s) {'would be ' if dry_run else ''}updated.")
    return 0


def sync_android_assets(dry_run: bool = False) -> int:
    """Copy root web assets into android/app/src/main/assets/web/."""
    ANDROID_DST_DIR.mkdir(parents=True, exist_ok=True)
    synced_count = 0

    for item in SYNC_ITEMS:
        src = SRC_DIR / item
        dst = ANDROID_DST_DIR / item

        if not src.exists():
            continue

        if src.is_file():
            if not dst.exists() or not filecmp.cmp(src, dst, shallow=False):
                synced_count += 1
                if not dry_run:
                    shutil.copy2(src, dst)
                print(f"{'[DRY-RUN] ' if dry_run else ''}Synced Android asset: {item}")
        elif src.is_dir():
            for src_file in src.rglob("*"):
                if src_file.is_file():
                    rel = src_file.relative_to(SRC_DIR)
                    dst_file = ANDROID_DST_DIR / rel
                    dst_file.parent.mkdir(parents=True, exist_ok=True)
                    if not dst_file.exists() or not filecmp.cmp(src_file, dst_file, shallow=False):
                        synced_count += 1
                        if not dry_run:
                            shutil.copy2(src_file, dst_file)
                        print(f"{'[DRY-RUN] ' if dry_run else ''}Synced Android: {rel.as_posix()}")

    print(f"Android asset sync complete. {synced_count} asset(s) {'would be ' if dry_run else ''}updated.")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Synchronize and verify Web Studio assets.")
    parser.add_argument("--check", action="store_true", help="Verify assets match without copying")
    parser.add_argument("--dry-run", action="store_true", help="Simulate sync without modifying files")
    parser.add_argument("--android", action="store_true", help="Also synchronize to Android assets directory")
    args = parser.parse_args(argv)

    if args.check:
        ok, mismatches = check_asset_parity()
        if ok:
            print("Web asset parity check: PASS (100% synchronized)")
            return 0
        print("Web asset parity check: FAIL", file=sys.stderr)
        for m in mismatches:
            print(f"  - {m}", file=sys.stderr)
        print("\nRun 'python tools/sync_web_assets.py' to synchronize assets.", file=sys.stderr)
        return 1

    code = sync_assets(dry_run=args.dry_run)
    if args.android and code == 0:
        code = sync_android_assets(dry_run=args.dry_run)
    return code


if __name__ == "__main__":
    raise SystemExit(main())
