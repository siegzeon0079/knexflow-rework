#!/usr/bin/env python3
"""Synchronize and verify Web Studio assets between root, Python wheel, and Android.

Ensures that index.html, favicon.ico, css/, js/, vendor/, and docs/ remain
bit-for-bit identical across the repository root, python/knexflow_library/web/,
and android/app/src/main/assets/web/, pruning orphaned files when modules are
renamed or removed.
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


def prune_stale_assets(
    dst_root: Path,
    dry_run: bool = False,
    src_root: Path = SRC_DIR,
) -> int:
    """Remove files in managed subdirectories of dst_root that no longer exist in src_root."""
    pruned_count = 0
    for item in SYNC_ITEMS:
        src_dir = src_root / item
        dst_dir = dst_root / item
        if not src_dir.is_dir() or not dst_dir.is_dir():
            continue

        for dst_file in sorted(dst_dir.rglob("*"), reverse=True):
            if dst_file.is_file():
                rel = dst_file.relative_to(dst_root)
                if not (src_root / rel).is_file():
                    pruned_count += 1
                    if not dry_run:
                        dst_file.unlink()
                    print(f"{'[DRY-RUN] ' if dry_run else ''}Pruned stale asset: {rel.as_posix()}")
            elif dst_file.is_dir() and not dry_run:
                try:
                    dst_file.rmdir()
                except OSError:
                    pass

    return pruned_count


def check_asset_parity(
    src_root: Path = SRC_DIR,
    dst_root: Path = DST_DIR,
) -> tuple[bool, list[str]]:
    """Compare root assets against dst_root assets, including orphaned stale files."""
    mismatches: list[str] = []

    for item in SYNC_ITEMS:
        src_path = src_root / item
        dst_path = dst_root / item

        if not src_path.exists():
            continue

        if src_path.is_file():
            if not dst_path.exists() or not filecmp.cmp(src_path, dst_path, shallow=False):
                mismatches.append(f"File mismatch or missing: {item}")
        elif src_path.is_dir():
            for src_file in src_path.rglob("*"):
                if src_file.is_file():
                    rel = src_file.relative_to(src_root)
                    dst_file = dst_root / rel
                    if not dst_file.exists() or not filecmp.cmp(src_file, dst_file, shallow=False):
                        mismatches.append(f"Asset mismatch: {rel.as_posix()}")

            if dst_path.is_dir():
                for dst_file in dst_path.rglob("*"):
                    if dst_file.is_file():
                        rel = dst_file.relative_to(dst_root)
                        if not (src_root / rel).is_file():
                            mismatches.append(f"Orphaned stale asset: {rel.as_posix()}")

    return len(mismatches) == 0, mismatches


def _sync_to_target(
    dst_root: Path,
    label: str,
    dry_run: bool = False,
    src_root: Path = SRC_DIR,
) -> int:
    """Copy SYNC_ITEMS from src_root into dst_root and prune stale files."""
    if not dry_run:
        dst_root.mkdir(parents=True, exist_ok=True)
    synced_count = 0

    for item in SYNC_ITEMS:
        src = src_root / item
        dst = dst_root / item

        if not src.exists():
            continue

        if src.is_file():
            if not dst.exists() or not filecmp.cmp(src, dst, shallow=False):
                synced_count += 1
                if not dry_run:
                    shutil.copy2(src, dst)
                print(f"{'[DRY-RUN] ' if dry_run else ''}Synced {label}file: {item}")
        elif src.is_dir():
            for src_file in src.rglob("*"):
                if src_file.is_file():
                    rel = src_file.relative_to(src_root)
                    dst_file = dst_root / rel
                    if not dst_file.exists() or not filecmp.cmp(src_file, dst_file, shallow=False):
                        synced_count += 1
                        if not dry_run:
                            dst_file.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copy2(src_file, dst_file)
                        print(f"{'[DRY-RUN] ' if dry_run else ''}Synced {label}: {rel.as_posix()}")

    pruned_count = prune_stale_assets(dst_root, dry_run=dry_run, src_root=src_root)
    return synced_count + pruned_count


def sync_assets(dry_run: bool = False, include_android: bool = True) -> int:
    """Copy root web assets into python/knexflow_library/web/ (and Android when present)."""
    changed = _sync_to_target(DST_DIR, label="", dry_run=dry_run)
    print(f"Asset sync complete. {changed} asset(s) {'would be ' if dry_run else ''}updated.")
    if include_android and (ROOT / "android").is_dir():
        sync_android_assets(dry_run=dry_run)
    return 0


def sync_android_assets(dry_run: bool = False) -> int:
    """Copy root web assets into android/app/src/main/assets/web/."""
    changed = _sync_to_target(ANDROID_DST_DIR, label="Android ", dry_run=dry_run)
    print(f"Android asset sync complete. {changed} asset(s) {'would be ' if dry_run else ''}updated.")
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

    # sync_assets already syncs Android when android/ exists; avoid double-syncing when --android is passed
    return sync_assets(dry_run=args.dry_run, include_android=args.android or (ROOT / "android").is_dir())


if __name__ == "__main__":
    raise SystemExit(main())
