#!/usr/bin/env python3
"""Package Web Studio assets into gzipped LittleFS files and a C++ route table.

ESP32 Arduino LittleFS defaults to CONFIG_LITTLEFS_OBJ_NAME_LEN = 32 (31-char
object name limit). Long Web Studio asset paths such as
`/vendor/fonts/jetbrains-mono-latin-400-normal.woff2` would be truncated if
stored directly on LittleFS. This tool deterministically gzips each asset into
short indexed files `/w/000.gz` .. `/w/NNN.gz` inside `<output-dir>/data/w/`
and generates `<output-dir>/web_fs_routes.h` + `<output-dir>/manifest.json`.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import mimetypes
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT_DIR = ROOT / "firmware" / "esp32_knex_bridge"

WEB_FS_ITEMS = (
    "index.html",
    "favicon.ico",
    "css",
    "js",
    "vendor",
)

MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".ico": "image/x-icon",
    ".cur": "image/x-icon",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
    ".txt": "text/plain; charset=utf-8",
}

TEXT_EXTENSIONS = {
    ".html",
    ".htm",
    ".css",
    ".js",
    ".mjs",
    ".json",
    ".svg",
    ".txt",
    ".xml",
    ".md",
    ".map",
}


@dataclass(frozen=True)
class PackagedAsset:
    url_path: str
    fs_path: str
    mime_type: str
    raw_size: int
    gz_size: int
    raw_sha256: str
    gz_sha256: str
    gz_bytes: bytes


def guess_mime_type(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in MIME_TYPES:
        return MIME_TYPES[ext]
    guessed, _ = mimetypes.guess_type(path.name)
    return guessed or "application/octet-stream"


def collect_web_assets(src_root: Path = ROOT) -> list[Path]:
    """Return sorted relative Paths for all canonical Web Studio assets."""
    rels: list[Path] = []
    for item in WEB_FS_ITEMS:
        target = src_root / item
        if not target.exists():
            continue
        if target.is_file():
            rels.append(target.relative_to(src_root))
        elif target.is_dir():
            for child in target.rglob("*"):
                if child.is_file():
                    rels.append(child.relative_to(src_root))
    rels.sort(key=lambda p: p.as_posix())
    return rels


def _raw_asset_matches(path: Path, a: bytes, b: bytes) -> bool:
    """Compare raw asset payloads, ignoring CRLF vs LF differences on text assets."""
    if a == b:
        return True
    if path.suffix.lower() in TEXT_EXTENSIONS:
        return a.replace(b"\r\n", b"\n") == b.replace(b"\r\n", b"\n")
    return False


def build_packaged_assets(
    src_root: Path = ROOT,
    output_dir: Path | None = None,
) -> list[PackagedAsset]:
    """Read and deterministically gzip all canonical Web Studio assets."""
    rels = collect_web_assets(src_root)
    assets: list[PackagedAsset] = []
    for idx, rel in enumerate(rels):
        src_file = src_root / rel
        raw_bytes = src_file.read_bytes()
        gz_bytes: bytes | None = None
        if output_dir is not None:
            existing_gz_path = output_dir / "data" / "w" / f"{idx:03d}.gz"
            if existing_gz_path.is_file():
                try:
                    existing_gz = existing_gz_path.read_bytes()
                    if len(existing_gz) >= 10 and existing_gz[4:8] == b"\x00\x00\x00\x00":
                        existing_raw = gzip.decompress(existing_gz)
                        if _raw_asset_matches(src_file, existing_raw, raw_bytes):
                            raw_bytes = existing_raw
                            gz_bytes = existing_gz
                except Exception:
                    gz_bytes = None
        if gz_bytes is None:
            gz_bytes = gzip.compress(raw_bytes, compresslevel=9, mtime=0)
        url_path = "/" + rel.as_posix()
        fs_path = f"/w/{idx:03d}.gz"
        assets.append(
            PackagedAsset(
                url_path=url_path,
                fs_path=fs_path,
                mime_type=guess_mime_type(src_file),
                raw_size=len(raw_bytes),
                gz_size=len(gz_bytes),
                raw_sha256=hashlib.sha256(raw_bytes).hexdigest(),
                gz_sha256=hashlib.sha256(gz_bytes).hexdigest(),
                gz_bytes=gz_bytes,
            )
        )
    return assets


def _c_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace('"', '\\"')


def render_routes_header(assets: list[PackagedAsset]) -> str:
    """Render C++ header mapping URL paths to short LittleFS gzipped paths."""
    lines = [
        "// Auto-generated by tools/build_esp32_web_fs.py — DO NOT EDIT.",
        "#pragma once",
        "",
        "#include <stddef.h>",
        "#include <stdint.h>",
        "#include <string.h>",
        "",
        "struct WebFsRoute {",
        "  const char *url_path;",
        "  const char *fs_path;",
        "  const char *mime_type;",
        "  uint32_t gz_size;",
        "};",
        "",
        f"static constexpr size_t WEB_FS_ROUTE_COUNT = {len(assets)};",
        "",
        "static const WebFsRoute WEB_FS_ROUTES[] = {",
    ]
    for asset in assets:
        lines.append(
            f'  {{ "{_c_escape(asset.url_path)}", "{_c_escape(asset.fs_path)}", '
            f'"{_c_escape(asset.mime_type)}", {asset.gz_size}u }},'
        )
    if not assets:
        lines.append('  { "", "", "", 0u }')
    lines.extend(
        [
            "};",
            "",
            "inline const WebFsRoute *find_web_fs_route(const char *url_path) {",
            "  if (!url_path) return nullptr;",
            "  for (size_t i = 0; i < WEB_FS_ROUTE_COUNT; ++i) {",
            "    if (strcmp(WEB_FS_ROUTES[i].url_path, url_path) == 0) {",
            "      return &WEB_FS_ROUTES[i];",
            "    }",
            "  }",
            "  return nullptr;",
            "}",
            "",
        ]
    )
    return "\n".join(lines)


def render_manifest(assets: list[PackagedAsset]) -> str:
    """Render deterministic JSON manifest for packaged LittleFS web assets."""
    payload = {
        "file_count": len(assets),
        "total_raw_bytes": sum(a.raw_size for a in assets),
        "total_gz_bytes": sum(a.gz_size for a in assets),
        "routes": [
            {
                "url_path": a.url_path,
                "fs_path": a.fs_path,
                "mime_type": a.mime_type,
                "raw_size": a.raw_size,
                "gz_size": a.gz_size,
                "raw_sha256": a.raw_sha256,
                "gz_sha256": a.gz_sha256,
            }
            for a in assets
        ],
    }
    return json.dumps(payload, indent=2) + "\n"


def check_esp32_web_fs(
    src_root: Path = ROOT,
    output_dir: Path = DEFAULT_OUTPUT_DIR,
) -> tuple[bool, list[str]]:
    """Verify generated LittleFS assets, header, and manifest match src_root."""
    assets = build_packaged_assets(src_root, output_dir=output_dir)
    errors: list[str] = []

    data_w_dir = output_dir / "data" / "w"
    expected_files: dict[Path, bytes] = {
        output_dir / "web_fs_routes.h": render_routes_header(assets).encode("utf-8"),
        output_dir / "manifest.json": render_manifest(assets).encode("utf-8"),
    }
    expected_gz_names: set[str] = set()
    for asset in assets:
        rel_name = Path(asset.fs_path.lstrip("/")).name
        expected_gz_names.add(rel_name)
        expected_files[data_w_dir / rel_name] = asset.gz_bytes

    for path, expected_bytes in expected_files.items():
        if not path.is_file():
            errors.append(f"Missing generated file: {path}")
        else:
            actual_bytes = path.read_bytes()
            if path.suffix.lower() in {".h", ".json"}:
                actual_cmp = actual_bytes.replace(b"\r\n", b"\n")
                expected_cmp = expected_bytes.replace(b"\r\n", b"\n")
            else:
                actual_cmp = actual_bytes
                expected_cmp = expected_bytes
            if actual_cmp != expected_cmp:
                errors.append(f"Stale generated file: {path}")

    if data_w_dir.is_dir():
        for existing in sorted(data_w_dir.iterdir()):
            if existing.is_file() and existing.name not in expected_gz_names:
                errors.append(f"Orphaned LittleFS file: {existing}")

    return len(errors) == 0, errors


def build_esp32_web_fs(
    src_root: Path = ROOT,
    output_dir: Path = DEFAULT_OUTPUT_DIR,
) -> dict[str, int]:
    """Write gzipped LittleFS assets, C++ route header, and manifest.json."""
    assets = build_packaged_assets(src_root, output_dir=output_dir)
    data_w_dir = output_dir / "data" / "w"
    data_w_dir.mkdir(parents=True, exist_ok=True)

    expected_names: set[str] = set()
    for asset in assets:
        gz_name = Path(asset.fs_path.lstrip("/")).name
        expected_names.add(gz_name)
        target = data_w_dir / gz_name
        if not target.is_file() or target.read_bytes() != asset.gz_bytes:
            target.write_bytes(asset.gz_bytes)

    for existing in data_w_dir.iterdir():
        if existing.is_file() and existing.name not in expected_names:
            existing.unlink()

    header_path = output_dir / "web_fs_routes.h"
    header_bytes = render_routes_header(assets).encode("utf-8")
    if not header_path.is_file() or header_path.read_bytes() != header_bytes:
        header_path.write_bytes(header_bytes)

    manifest_path = output_dir / "manifest.json"
    manifest_bytes = render_manifest(assets).encode("utf-8")
    if not manifest_path.is_file() or manifest_path.read_bytes() != manifest_bytes:
        manifest_path.write_bytes(manifest_bytes)

    return {
        "file_count": len(assets),
        "total_raw_bytes": sum(a.raw_size for a in assets),
        "total_gz_bytes": sum(a.gz_size for a in assets),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build gzipped LittleFS Web Studio assets and C++ route table for ESP32-S3."
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify generated LittleFS assets and route header are up to date.",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_OUTPUT_DIR,
        help="Output firmware directory (default: firmware/esp32_knex_bridge).",
    )
    args = parser.parse_args(argv)

    if args.check:
        ok, errors = check_esp32_web_fs(ROOT, args.output_dir)
        if not ok:
            print("ESP32 web FS check failed:", file=sys.stderr)
            for err in errors[:20]:
                print(f"  - {err}", file=sys.stderr)
            return 1
        print("ESP32 web FS assets are up to date.")
        return 0

    summary = build_esp32_web_fs(ROOT, args.output_dir)
    print(
        f"Packaged {summary['file_count']} files "
        f"({summary['total_raw_bytes']:,} -> {summary['total_gz_bytes']:,} bytes gzipped) "
        f"into {args.output_dir}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
