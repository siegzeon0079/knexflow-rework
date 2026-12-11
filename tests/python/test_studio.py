"""Unit tests for the K'NEX Flow Local Web Studio request handler.

Tests all API endpoints (GET /api/info, GET /api/status, GET /api/telemetry,
POST /api/compile, POST /api/upload, OPTIONS) in-memory using mocked streams,
ensuring 100% test reliability without requiring network sockets or open ports.
"""

from __future__ import annotations

import email
import io
import json
import sys
import unittest
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

from knexflow_library.studio import (
    StudioRequestHandler,
    find_document_root,
)


class DummyHandler(StudioRequestHandler):
    """Subclass of StudioRequestHandler allowing direct in-memory invocation."""

    def __init__(
        self,
        method: str,
        path: str,
        body: bytes = b"",
        headers: dict[str, str] | None = None,
    ) -> None:
        self.command = method
        self.path = path
        self.request_version = "HTTP/1.1"
        self.requestline = f"{method} {path} HTTP/1.1"
        self.close_connection = True
        self.extra_response_headers = None
        self.rfile = io.BytesIO(body)
        self.wfile = io.BytesIO()
        self.directory = str(find_document_root())

        req_headers = dict(headers or {})
        if body and "Content-Length" not in req_headers:
            req_headers["Content-Length"] = str(len(body))

        raw_headers = "".join(f"{k}: {v}\r\n" for k, v in req_headers.items()) + "\r\n"
        self.headers = email.message_from_string(raw_headers)

    def dispatch(self) -> tuple[int, dict[str, str], bytes]:
        """Execute request and parse status, headers, and response body."""
        if self.command == "GET":
            self.do_GET()
        elif self.command == "POST":
            self.do_POST()
        elif self.command == "OPTIONS":
            self.do_OPTIONS()
        else:
            raise ValueError(f"Unsupported method: {self.command}")

        output = self.wfile.getvalue()
        parts = output.split(b"\r\n\r\n", 1)
        header_part = parts[0].decode("utf-8", errors="replace")
        body_part = parts[1] if len(parts) > 1 else b""

        lines = header_part.split("\r\n")
        status_line = lines[0]
        status_code = int(status_line.split(" ")[1])

        resp_headers = {}
        for line in lines[1:]:
            if ": " in line:
                k, v = line.split(": ", 1)
                resp_headers[k.lower()] = v

        return status_code, resp_headers, body_part


class StudioHandlerTests(unittest.TestCase):
    def test_find_document_root(self) -> None:
        root = find_document_root()
        self.assertTrue(root.exists())
        self.assertTrue((root / "index.html").exists())

    def test_get_index_html(self) -> None:
        handler = DummyHandler("GET", "/index.html")
        status, headers, body = handler.dispatch()
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers.get("content-type", ""))
        self.assertIn(b"K'NEX", body)
        self.assertIn(b"CONTROL BOX", body)

    def test_get_vendored_assets(self) -> None:
        for path in (
            "/vendor/tailwind.css",
            "/vendor/lucide/lucide.min.js",
            "/vendor/blockly/blockly_compressed.js",
            "/vendor/fonts/fonts.css",
        ):
            handler = DummyHandler("GET", path)
            status, _, body = handler.dispatch()
            self.assertEqual(status, 200, f"Expected 200 for {path}")
            self.assertGreater(len(body), 500, f"Expected non-empty body for {path}")

    def test_get_api_info(self) -> None:
        handler = DummyHandler("GET", "/api/info", headers={"Origin": "http://127.0.0.1:3000"})
        status, headers, body = handler.dispatch()
        self.assertEqual(status, 200)
        self.assertIn("application/json", headers.get("content-type", ""))
        self.assertEqual(headers.get("access-control-allow-origin"), "http://127.0.0.1:3000")
        data = json.loads(body.decode("utf-8"))
        self.assertEqual(data["name"], "K'NEX Flow Studio")
        self.assertEqual(data["compiler"], "knexflow-python")

    def test_get_api_status_passive(self) -> None:
        handler = DummyHandler("GET", "/api/status?timeout=0.1")
        status, headers, body = handler.dispatch()
        self.assertEqual(status, 200)
        data = json.loads(body.decode("utf-8"))
        self.assertIn("connected", data)

    def test_get_api_telemetry_sse_once(self) -> None:
        handler = DummyHandler("GET", "/api/telemetry?once=true")
        status, headers, body = handler.dispatch()
        self.assertEqual(status, 200)
        self.assertIn("text/event-stream", headers.get("content-type", ""))
        content = body.decode("utf-8")
        self.assertTrue(content.startswith("data: "))
        data_json = json.loads(content[len("data: "):].strip())
        self.assertEqual(data_json.get("type"), "telemetry")
        self.assertIn("connected", data_json)

    def test_post_api_compile_workspace_xml(self) -> None:
        xml_code = (
            '<xml xmlns="https://developers.google.com/blockly/xml">'
            '<block type="knex_start"><statement name="DO">'
            '<block type="knex_wait"><field name="TIME">1</field></block>'
            '</statement></block></xml>'
        )
        payload = json.dumps({"workspaceXml": xml_code, "programName": "ServerWaitTest"}).encode("utf-8")
        handler = DummyHandler(
            "POST",
            "/api/compile",
            body=payload,
            headers={"Content-Type": "application/json"},
        )
        status, headers, body = handler.dispatch()
        self.assertEqual(status, 200)
        manifest = json.loads(body.decode("utf-8"))
        self.assertEqual(manifest["name"], "ServerWaitTest")
        self.assertIn("controlProgram", manifest)
        self.assertGreater(manifest["controlProgramLength"], 136)

    def test_post_api_compile_source_text(self) -> None:
        text_code = (
            "motor A forward rotations 1 at 40\n"
            "wait 0.5\n"
            "stop all\n"
        )
        payload = json.dumps({"sourceText": text_code, "programName": "ServerTextTest"}).encode("utf-8")
        handler = DummyHandler(
            "POST",
            "/api/compile",
            body=payload,
            headers={"Content-Type": "application/json"},
        )
        status, headers, body = handler.dispatch()
        self.assertEqual(status, 200)
        manifest = json.loads(body.decode("utf-8"))
        self.assertEqual(manifest["name"], "ServerTextTest")
        self.assertIn("controlProgram", manifest)

    def test_post_api_compile_invalid_payload(self) -> None:
        payload = json.dumps({"invalidKey": "val"}).encode("utf-8")
        handler = DummyHandler(
            "POST",
            "/api/compile",
            body=payload,
            headers={"Content-Type": "application/json"},
        )
        status, headers, body = handler.dispatch()
        self.assertEqual(status, 400)
        err = json.loads(body.decode("utf-8"))
        self.assertIn("error", err)

    def test_post_api_upload_validation(self) -> None:
        # Missing package
        payload = json.dumps({"slot": 1}).encode("utf-8")
        handler = DummyHandler("POST", "/api/upload", body=payload, headers={"Content-Type": "application/json"})
        status, _, body = handler.dispatch()
        self.assertEqual(status, 400)

        # Invalid slot
        payload2 = json.dumps({"slot": 99, "package": {}}).encode("utf-8")
        handler2 = DummyHandler("POST", "/api/upload", body=payload2, headers={"Content-Type": "application/json"})
        status2, _, body2 = handler2.dispatch()
        self.assertEqual(status2, 400)

    def test_post_api_drive_validation(self) -> None:
        # Invalid speed type
        payload = json.dumps({"motorA": "invalid_speed"}).encode("utf-8")
        handler = DummyHandler("POST", "/api/drive", body=payload, headers={"Content-Type": "application/json"})
        status, _, body = handler.dispatch()
        self.assertEqual(status, 400)

        # Valid speeds when no physical controller is attached returns 503 Service Unavailable cleanly
        payload2 = json.dumps({"motorA": 50, "motorB": -50}).encode("utf-8")
        handler2 = DummyHandler("POST", "/api/drive", body=payload2, headers={"Content-Type": "application/json"})
        status2, _, body2 = handler2.dispatch()
        self.assertIn(status2, (200, 503))

    def test_post_api_emergency_stop(self) -> None:
        # When no controller attached, returns 503 Service Unavailable cleanly
        handler = DummyHandler("POST", "/api/emergency-stop")
        status, _, body = handler.dispatch()
        self.assertIn(status, (200, 503))

    def test_options_cors_preflight(self) -> None:
        handler = DummyHandler(
            "OPTIONS", "/api/compile", headers={"Origin": "http://localhost:8080", "Host": "localhost:8080"}
        )
        status, headers, _ = handler.dispatch()
        self.assertEqual(status, 204)
        self.assertEqual(headers.get("access-control-allow-origin"), "http://localhost:8080")
        self.assertIn("POST", headers.get("access-control-allow-methods", ""))

    def test_options_cors_preflight_tauri(self) -> None:
        for origin in ("http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"):
            handler = DummyHandler(
                "OPTIONS", "/api/compile", headers={"Origin": origin, "Host": "127.0.0.1:8080"}
            )
            status, headers, _ = handler.dispatch()
            self.assertEqual(status, 204, f"Failed preflight for origin {origin}")
            self.assertEqual(headers.get("access-control-allow-origin"), origin)
            self.assertIn("POST", headers.get("access-control-allow-methods", ""))

    def test_cross_origin_post_rejected(self) -> None:
        handler = DummyHandler(
            "POST",
            "/api/emergency-stop",
            headers={"Origin": "https://evil.example", "Host": "localhost:8080"},
        )
        status, headers, _ = handler.dispatch()
        self.assertEqual(status, 403)
        self.assertNotIn("access-control-allow-origin", headers)

    def test_dns_rebinding_host_rejected(self) -> None:
        handler = DummyHandler("GET", "/api/info", headers={"Host": "evil.example:8080"})
        status, _, _ = handler.dispatch()
        self.assertEqual(status, 403)

    def test_loopback_host_variants_allowed(self) -> None:
        for host in ("127.0.0.1:8080", "[::1]:8080", "localhost"):
            status, _, _ = DummyHandler("GET", "/api/info", headers={"Host": host}).dispatch()
            self.assertEqual(status, 200, host)

    def test_invalid_content_length_and_non_object_body(self) -> None:
        h1 = DummyHandler("POST", "/api/compile", headers={"Content-Length": "abc"})
        self.assertEqual(h1.dispatch()[0], 400)
        h2 = DummyHandler("POST", "/api/compile", headers={"Content-Length": "-5"})
        self.assertEqual(h2.dispatch()[0], 400)
        h3 = DummyHandler("POST", "/api/compile", body=b"[1,2]")
        self.assertEqual(h3.dispatch()[0], 400)
        h4 = DummyHandler("POST", "/api/compile", headers={"Content-Length": str(11 * 1024 * 1024)})
        self.assertEqual(h4.dispatch()[0], 413)

    def test_fallback_dashboard_when_index_missing(self) -> None:
        import tempfile
        with tempfile.TemporaryDirectory() as empty_dir:
            handler = DummyHandler("GET", "/")
            handler.directory = empty_dir
            status, headers, body = handler.dispatch()
            self.assertEqual(status, 200)
            self.assertIn("text/html", headers.get("content-type", ""))
            self.assertIn(b"K'NEX Flow Studio // Local Server", body)
            self.assertIn(b"/api/info", body)

    def test_packaged_web_assets_exist(self) -> None:
        pkg_web = Path(__file__).resolve().parents[2] / "python" / "knexflow_library" / "web"
        self.assertTrue((pkg_web / "index.html").exists(), "Packaged index.html missing")
        self.assertTrue((pkg_web / "css" / "custom.css").exists(), "Packaged custom.css missing")
        self.assertTrue((pkg_web / "vendor" / "tailwind.css").exists(), "Packaged tailwind.css missing")
        self.assertTrue((pkg_web / "js" / "app.js").exists(), "Packaged app.js missing")

    def test_compile_payload_and_cli_stdin(self) -> None:
        from knexflow_library.studio import compile_payload
        manifest = compile_payload({
            "sourceText": "motor A forward rotations 1 at 40\nwait 0.5\nstop all\n",
            "programName": "CliStdinTest",
        })
        self.assertEqual(manifest["name"], "CliStdinTest")
        self.assertIn("controlProgram", manifest)

        # Test CLI invocation with stdin pipe
        import subprocess, sys
        proc = subprocess.run(
            [sys.executable, "-m", "knexflow_library", "compile", "--stdin"],
            input=json.dumps({
                "sourceText": "motor A forward rotations 1 at 40\nwait 0.5\nstop all\n",
                "programName": "CliPipeTest"
            }),
            text=True,
            capture_output=True,
        )
        self.assertEqual(proc.returncode, 0, f"CLI stdin failed: {proc.stderr}")
        cli_manifest = json.loads(proc.stdout)
        self.assertEqual(cli_manifest["name"], "CliPipeTest")
        self.assertIn("controlProgram", cli_manifest)

    def test_cors_rejects_crlf_and_malformed_origins(self) -> None:
        from knexflow_library.studio import _canonical_local_origin

        self.assertEqual(_canonical_local_origin("http://localhost:8080"), "http://localhost:8080")
        self.assertEqual(_canonical_local_origin("https://127.0.0.1:8443"), "https://127.0.0.1:8443")
        self.assertEqual(_canonical_local_origin("http://[::1]:8080"), "http://[::1]:8080")
        self.assertEqual(_canonical_local_origin("http://app.localhost:5173"), "http://app.localhost:5173")
        self.assertEqual(_canonical_local_origin("tauri://localhost"), "tauri://localhost")
        self.assertEqual(_canonical_local_origin("http://tauri.localhost"), "http://tauri.localhost")

        for bad_origin in (
            "http://localhost:8080\r\nSet-Cookie: evil=1",
            "http://localhost:8080\nX-Evil: 1",
            "tauri://localhost\r\nX-Injected: 1",
            "http://localhost:8080/evil",
            "http://user@localhost:8080",
            "https://evil.example",
        ):
            self.assertIsNone(_canonical_local_origin(bad_origin), bad_origin)

        preflight = DummyHandler(
            "OPTIONS",
            "/api/compile",
            headers={"Origin": "http://localhost:8080", "Host": "localhost:8080"},
        )
        preflight.headers.replace_header("Origin", "http://localhost:8080\r\nSet-Cookie: evil=1")
        status, headers, _ = preflight.dispatch()
        self.assertEqual(status, 403)
        self.assertNotIn("access-control-allow-origin", headers)

        post = DummyHandler(
            "POST",
            "/api/emergency-stop",
            headers={"Origin": "http://localhost:8080", "Host": "localhost:8080"},
        )
        post.headers.replace_header("Origin", "http://localhost:8080\r\nSet-Cookie: evil=1")
        post_status, post_headers, _ = post.dispatch()
        self.assertEqual(post_status, 403)
        self.assertNotIn("access-control-allow-origin", post_headers)

    def test_index_html_fallback_without_path_join(self) -> None:
        import tempfile
        with tempfile.TemporaryDirectory() as empty_dir:
            handler = DummyHandler("GET", "/index.html")
            handler.directory = empty_dir
            status, headers, body = handler.dispatch()
            self.assertEqual(status, 200)
            self.assertIn("text/html", headers.get("content-type", ""))
            self.assertIn(b"K'NEX Flow Studio // Local Server", body)

        studio_src = (Path(__file__).resolve().parents[2] / "python" / "knexflow_library" / "studio.py").read_text(encoding="utf-8")
        self.assertNotIn('Path(self.directory) / self.path.lstrip("/")', studio_src)
        self.assertIn('Path(self.directory) / "index.html"', studio_src)



if __name__ == "__main__":
    unittest.main()
