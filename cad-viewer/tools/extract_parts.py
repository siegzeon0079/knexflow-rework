"""Extract official K'NEX parts list from kpartslist.pdf into structured JSON."""

import json
import os
import re
import zlib

PDF_PATH = r"C:\Users\David\Downloads\kpartslist.pdf"
OUTPUT_PATH = r"cad-viewer\src\knex-parts-data.json"
OUTPUT_JS_PATH = r"cad-viewer\src\knex-parts-data.js"


def parse_pdf_strings(text):
    out = []
    i = 0
    n = len(text)
    while i < n:
        if text[i] == "(":
            i += 1
            buf = []
            while i < n:
                if text[i] == "\\" and i + 1 < n:
                    if text[i + 1] in ("(", ")"):
                        buf.append(text[i + 1])
                    elif text[i + 1] == "\\":
                        buf.append("\\")
                    else:
                        buf.append(text[i + 1])
                    i += 2
                elif text[i] == ")":
                    i += 1
                    break
                else:
                    buf.append(text[i])
                    i += 1
            out.append("".join(buf))
        else:
            i += 1
    return "".join(out)


def parse_blocks(decomp):
    blocks = []
    for bt in re.finditer(r"BT\s*(.*?)\s*ET", decomp, re.DOTALL):
        content = bt.group(1)
        tm_match = re.search(
            r"([0-9.]+)\s+([0-9.]+)\s+([0-9.-]+)\s+([0-9.-]+)\s+([0-9.]+)\s+([0-9.]+)\s+Tm",
            content,
        )
        x, y = 0.0, 0.0
        if tm_match:
            x, y = float(tm_match.group(5)), float(tm_match.group(6))

        text_parts = []
        for tj in re.finditer(r"\[(.*?)\]\s*TJ", content, re.DOTALL):
            parsed = parse_pdf_strings(tj.group(1))
            if parsed.strip():
                text_parts.append(parsed.strip())
        for tj in re.finditer(r"(?<!\[)(\(.*?\))\s*Tj", content, re.DOTALL):
            parsed = parse_pdf_strings(tj.group(1))
            if parsed.strip():
                text_parts.append(parsed.strip())

        full_text = " ".join(text_parts).strip()
        if full_text:
            blocks.append((round(x, 1), round(y, 1), full_text))
    return blocks


COLOR_PALETTE = {
    "black": "#202325",
    "blue": "#1f6bd8",
    "light blue": "#38bdf8",
    "mid blue": "#257abd",
    "dark blue": "#1c3d7a",
    "metallic blue": "#4a7a9e",
    "translucent blue": "#38bdf8aa",
    "gray": "#8c969a",
    "grey": "#8c969a",
    "light gray": "#b0b8bc",
    "light grey": "#b0b8bc",
    "dark gray": "#3a3e40",
    "dark grey": "#3a3e40",
    "silver": "#949da2",
    "green": "#1b8a4f",
    "light green": "#84cc16",
    "dark green": "#14532d",
    "fluor. green": "#4ade80",
    "fluorescent green": "#4ade80",
    "orange": "#f97316",
    "fluorescent orange": "#fb923c",
    "fluor. orange": "#fb923c",
    "red": "#dc2626",
    "translucent red": "#dc2626aa",
    "yellow": "#eab308",
    "translucent yellow": "#fef08aaa",
    "fluorescent yellow": "#facc15",
    "fluor. yellow": "#facc15",
    "white": "#edebe6",
    "tan": "#c8ac7e",
    "brown": "#78350f",
    "purple": "#7e22ce",
    "light purple": "#a855f7",
    "gold": "#d97706",
    "bronze": "#92400e",
    "pink": "#ec4899",
    "teal": "#0d9488",
    "translucent": "#e2e8f088",
}


def guess_color(name):
    lower = name.lower()
    for col_name, hex_val in COLOR_PALETTE.items():
        # Match whole word or exact substring
        pattern = r"\b" + re.escape(col_name) + r"\b"
        if re.search(pattern, lower):
            return col_name.title(), hex_val
    return "Default", "#64748b"


def guess_group(category, name):
    cat_lower = category.lower()
    name_lower = name.lower()
    if "clip" in cat_lower or "clip" in name_lower or "hinge" in name_lower:
        return "clips"
    if "connector" in cat_lower or "connector" in name_lower or "cross tie" in name_lower:
        return "connectors"
    if "coaster" in cat_lower or "coaster" in name_lower or "track" in name_lower:
        return "coaster"
    if "gear" in cat_lower or "gear" in name_lower or "chain" in name_lower or "sprocket" in name_lower:
        return "gears"
    if "wheel" in cat_lower or "wheel" in name_lower or "tire" in name_lower or "tyre" in name_lower or "hub" in name_lower or "pulley" in name_lower:
        return "wheels"
    if "panel" in cat_lower or "panel" in name_lower:
        return "panels"
    if "motor" in cat_lower or "motor" in name_lower:
        return "motors"
    if "computer" in cat_lower or "sensor" in name_lower or "cyber" in name_lower or "cable" in name_lower:
        return "computer"
    if "rod" in cat_lower or "rod" in name_lower:
        return "rods"
    return "extras"


def guess_mold(group, name, part_num):
    nl = name.lower()
    p = str(part_num).upper()
    if group == "connectors":
        if "8-way" in nl or "8 way" in nl or "white" in nl or p.startswith("90908"):
            return "c-white"
        if "7-way" in nl or "3d blue" in nl or "blue 3d" in nl or p.startswith("90907"):
            return "c-blue"
        if "5-way" in nl or "yellow" in nl or p.startswith("90906"):
            return "c-yellow"
        if "4-way 3d" in nl or "3d purple" in nl or "purple 3d" in nl or p.startswith("90909"):
            return "c-purple"
        if "4-way" in nl or "green" in nl or p.startswith("90905"):
            return "c-green"
        if "3-way" in nl or "red" in nl or p.startswith("90904"):
            return "c-red"
        if "straight" in nl or "orange" in nl or p.startswith("90902") or p.startswith("91902"):
            return "c-orange"
        if "2-way" in nl or "light gray" in nl or "light grey" in nl or p.startswith("90903") or p.startswith("91903"):
            return "c-lgray"
        if "1-way" in nl or "gray" in nl or "grey" in nl or p.startswith("90901") or p.startswith("909012"):
            return "c-gray"
    elif group == "rods":
        if "16mm" in nl or "green" in nl or p.startswith("90950") or p == "90960":
            return "r-green"
        if "32mm" in nl or "white" in nl or p.startswith("90951") or p.startswith("90961"):
            return "r-white"
        if "54mm" in nl or "blue" in nl or p.startswith("90952"):
            return "r-blue"
        if "86mm" in nl or "yellow" in nl or "orange fluted" in nl or p.startswith("90953") or p == "79100-AXL":
            return "r-yellow"
        if "128mm" in nl or "red" in nl or p.startswith("90954"):
            return "r-red"
        if "190mm" in nl or "grey" in nl or "gray" in nl or p.startswith("90955") or p.startswith("91956"):
            return "r-gray"
    return None


def main():
    with open(PDF_PATH, "rb") as f:
        data = f.read()

    streams = re.findall(b"stream[\r\n]+(.*?)[\r\n]+endstream", data, re.DOTALL)
    pages = []
    for s in streams:
        try:
            decomp = zlib.decompress(s).decode("latin1", errors="replace")
        except Exception:
            continue
        blocks = parse_blocks(decomp)
        if blocks and any("Copyright" in b[2] for b in blocks):
            pages.append(blocks)

    print(f"Total pages parsed: {len(pages)}")

    all_parts = []
    seen_part_numbers = set()

    for p_idx, blocks in enumerate(pages):
        p_num = p_idx + 1
        # Skip Micro K'NEX (P29-P36) as requested
        if 29 <= p_num <= 36:
            continue

        # Header is at y > 800
        title_b = [b[2] for b in blocks if b[1] > 800]
        category = " ".join(title_b).strip() if title_b else "Classic K'NEX"

        # Content blocks
        items = [b for b in blocks if 50 < b[1] < 800 and "Copyright" not in b[2]]

        # Sort top to bottom, left to right
        items.sort(key=lambda b: (-b[1], b[0]))

        visited = set()
        for i, bi in enumerate(items):
            if i in visited:
                continue
            cluster = [bi]
            visited.add(i)
            for j, bj in enumerate(items):
                if j in visited:
                    continue
                if abs(bi[0] - bj[0]) < 25 and abs(bi[1] - bj[1]) < 35:
                    cluster.append(bj)
                    visited.add(j)

            cluster.sort(key=lambda b: -b[1])
            full_text = " ".join(b[2] for b in cluster)
            full_text = full_text.replace("\\", "").strip()

            pn_match = re.search(r"\(([^)]+)\)", full_text)
            part_num = pn_match.group(1).strip() if pn_match else ""
            name = re.sub(r"\([^)]*\)", "", full_text).strip()
            name = re.sub(r"\s+", " ", name)

            if not name and not part_num:
                continue

            # Standardize name
            if not name.startswith("K'NEX") and not name.startswith("Classic"):
                name = "K'NEX " + name

            color_name, hex_color = guess_color(name)
            group = guess_group(category, name)
            base_mold = guess_mold(group, name, part_num)

            entry = {
                "partNumber": part_num,
                "name": name,
                "category": category,
                "group": group,
                "colorName": color_name,
                "hexColor": hex_color,
                "baseMold": base_mold,
                "page": p_num,
                "fullLabel": f"{name} ({part_num})" if part_num else name,
            }
            all_parts.append(entry)
            if part_num:
                seen_part_numbers.add(part_num)

    print(f"Extracted {len(all_parts)} parts ({len(seen_part_numbers)} unique part numbers).")

    # Group counts
    group_counts = {}
    for p in all_parts:
        g = p["group"]
        group_counts[g] = group_counts.get(g, 0) + 1
    print("Parts by group:")
    for g, count in sorted(group_counts.items(), key=lambda x: -x[1]):
        print(f"  {g:12s}: {count}")

    # Save to JSON
    os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(all_parts, f, indent=2)
    print(f"Wrote JSON to {OUTPUT_PATH}")

    # Save as JS module with lookup index and catalog helpers
    js_content = f"""/**
 * Official K'NEX Parts & Color Variants Catalog
 * Extracted from K'NEX User Group Reference & Parts Service Data.
 * Total parts: {len(all_parts)} ({len(seen_part_numbers)} unique part numbers)
 */

export const KNEX_PARTS_CATALOG = {json.dumps(all_parts, indent=2)};

export const KNEX_PARTS_BY_NUMBER = new Map();
export const KNEX_PARTS_BY_GROUP = new Map();

for (const part of KNEX_PARTS_CATALOG) {{
  if (part.partNumber) {{
    KNEX_PARTS_BY_NUMBER.set(part.partNumber.toUpperCase(), part);
  }}
  const grp = part.group || 'extras';
  if (!KNEX_PARTS_BY_GROUP.has(grp)) {{
    KNEX_PARTS_BY_GROUP.set(grp, []);
  }}
  KNEX_PARTS_BY_GROUP.get(grp).push(part);
}}

/**
 * Find part details by part number (case-insensitive)
 */
export function getPartByNumber(partNumber) {{
  if (!partNumber) return null;
  return KNEX_PARTS_BY_NUMBER.get(String(partNumber).trim().toUpperCase()) || null;
}}

/**
 * Search parts by query string (matches part number, name, color, or category)
 */
export function searchParts(query, groupFilter = null) {{
  const q = String(query || '').trim().toLowerCase();
  return KNEX_PARTS_CATALOG.filter((p) => {{
    if (groupFilter && p.group !== groupFilter) return false;
    if (!q) return true;
    return (
      (p.partNumber && p.partNumber.toLowerCase().includes(q)) ||
      p.name.toLowerCase().includes(q) ||
      p.colorName.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  }});
}}
"""
    with open(OUTPUT_JS_PATH, "w", encoding="utf-8") as f:
        f.write(js_content)
    print(f"Wrote JS module to {OUTPUT_JS_PATH}")


if __name__ == "__main__":
    main()
