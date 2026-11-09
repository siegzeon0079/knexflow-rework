"""Interactive HTML5 presentation and browser preview for K'NEX hardware."""

from __future__ import annotations

import tempfile
import webbrowser
from pathlib import Path
from typing import Any

from .state import extract_hardware_state
from .svg_view import render_svg


def render_html(source: Any) -> str:
    """Generate a standalone HTML5 page displaying the hardware graphic."""
    state = extract_hardware_state(source)
    svg_content = render_svg(state)

    html_page = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>K'NEX Hardware Monitor - {state.program_name}</title>
  <style>
    * {{ box-sizing: border-box; margin: 0; padding: 0; }}
    body {{
      background-color: #0b0f19;
      color: #f1f5f9;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 24px;
    }}
    .container {{
      max-width: 960px;
      width: 100%;
      background: #0f172a;
      border: 1px solid #1e293b;
      border-radius: 16px;
      box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5);
      overflow: hidden;
    }}
    .header {{
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 16px 24px;
      border-bottom: 1px solid #1e293b;
      background: #111827;
    }}
    .title {{
      font-size: 1.1rem;
      font-weight: 700;
      color: #38bdf8;
      letter-spacing: 0.05em;
    }}
    .badge {{
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      border-radius: 9999px;
      font-size: 0.75rem;
      font-weight: 700;
      background: rgba(16, 185, 129, 0.15);
      color: #10b981;
      border: 1px solid rgba(16, 185, 129, 0.3);
    }}
    .svg-wrapper {{
      padding: 20px;
      display: flex;
      justify-content: center;
      align-items: center;
    }}
    .footer {{
      display: flex;
      justify-content: space-between;
      padding: 12px 24px;
      font-size: 0.8rem;
      color: #64748b;
      border-top: 1px solid #1e293b;
      background: #111827;
    }}
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="title">K'NEX FLOW HARDWARE DIGITAL TWIN</div>
      <div class="badge">
        <span style="width: 6px; height: 6px; border-radius: 50%; background: #10b981;"></span>
        {state.status.upper()}
      </div>
    </div>
    <div class="svg-wrapper">
      {svg_content}
    </div>
    <div class="footer">
      <span>Target: K'NEX Robotics Control Box (USB HID)</span>
      <span>4 Motors | 6 Sensors | 2 TriLEDs | 4-Line LCD</span>
    </div>
  </div>
</body>
</html>
"""
    return html_page


def show_hardware(source: Any, filepath: str | Path | None = None) -> str:
    """Save the HTML presentation to disk and open it in the default web browser."""
    content = render_html(source)
    if filepath is None:
        temp_dir = tempfile.gettempdir()
        target_path = Path(temp_dir) / "knex_hardware_preview.html"
    else:
        target_path = Path(filepath)

    target_path.write_text(content, encoding="utf-8")
    webbrowser.open(target_path.as_uri())
    return str(target_path)
