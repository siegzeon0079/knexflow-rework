import subprocess
import os
import time

CHROME_PATH = os.environ.get("CHROME_PATH", r"C:\Program Files\Google\Chrome\Application\chrome.exe")
ARTIFACT_DIR = os.environ.get("ARTIFACT_DIR", os.path.abspath("artifacts"))
HELPER_HTML = os.path.abspath("tools/capture_helper.html").replace("\\", "/")

views = [
    {
        "name": "view_1080p_programming_dock_open.png",
        "url": f"file:///{HELPER_HTML}?tab=programming&mode=text&dock=open",
        "width": 1920,
        "height": 1080,
    },
    {
        "name": "view_1080p_programming_dock_closed.png",
        "url": f"file:///{HELPER_HTML}?tab=programming&mode=text&dock=closed",
        "width": 1920,
        "height": 1080,
    },
    {
        "name": "view_1080p_debugger_workbench.png",
        "url": f"file:///{HELPER_HTML}?tab=programming&mode=debugger&dock=open",
        "width": 1920,
        "height": 1080,
    },
    {
        "name": "view_1366_chromebook.png",
        "url": f"file:///{HELPER_HTML}?tab=programming&mode=text&dock=open",
        "width": 1366,
        "height": 768,
    },
    {
        "name": "view_1024_projector_stacked.png",
        "url": f"file:///{HELPER_HTML}?tab=programming&mode=text&dock=open",
        "width": 1024,
        "height": 768,
    },
    {
        "name": "view_1080p_direct_control.png",
        "url": f"file:///{HELPER_HTML}?tab=direct",
        "width": 1920,
        "height": 1080,
    },
]

for v in views:
    out_path = os.path.join(ARTIFACT_DIR, v["name"])
    cmd = [
        CHROME_PATH,
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--allow-file-access-from-files",
        f"--window-size={v['width']},{v['height']}",
        "--virtual-time-budget=3000",
        f"--screenshot={out_path}",
        v["url"]
    ]
    print(f"Capturing {v['name']} ({v['width']}x{v['height']})...")
    res = subprocess.run(cmd, capture_output=True, text=True)
    if os.path.exists(out_path):
        size = os.path.getsize(out_path)
        print(f"  OK: {out_path} ({size} bytes)")
    else:
        print(f"  FAILED: {res.stderr}")

print("All captures completed.")

