"""Embedded Local Web Studio and Live Telemetry Server for K'NEX Flow.

Provides a cross-platform HTTP server replacing the legacy 32-bit Windows PowerShell
server (tools/legacy/server.ps1). Serves the full visual/text programming IDE, exposes
the pure-Python compiler API (/api/compile), and provides live USB HID controller telemetry
streaming (/api/telemetry, /api/status, /api/upload).
"""

from __future__ import annotations

import base64
import json
import logging
import os
import re
import sys
import tempfile
import threading
import time
import urllib.parse
import webbrowser
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from .compiler import compile_workspace
from .parser import compile_text
from .packages import CompiledProgram
from .transport import HidApiTransport, ProgramUploader, _make_report
from .probe import probe_controller, ping_controller
from .drive import make_motor_report

logger = logging.getLogger("knexflow.studio")

# Thread lock to serialize physical controller access across concurrent SSE streaming and HTTP POSTs
_controller_lock = threading.Lock()

# Persistent pooled transport instance to bypass the 270ms USB HID acquisition sleep on repeated commands
_pooled_transport: Any | None = None


def get_pooled_transport(*, force_reconnect: bool = False) -> Any:
    """Return an active pooled USB HID transport, opening and initializing only on first use or reconnect."""
    global _pooled_transport
    if force_reconnect and _pooled_transport is not None:
        close_pooled_transport()
    if _pooled_transport is not None and getattr(_pooled_transport, "closed", False):
        _pooled_transport = None
    if _pooled_transport is None:
        _pooled_transport = HidApiTransport.open_first()
    return _pooled_transport


def close_pooled_transport() -> None:
    """Close and clear the pooled USB HID transport (and its session sound staging cache)."""
    global _pooled_transport
    if _pooled_transport is not None:
        try:
            _pooled_transport.close()
        except Exception:
            pass
        _pooled_transport = None


def set_pooled_transport(transport: Any) -> Any:
    """Attach a custom pooled transport (e.g. Esp32SerialTransport or Esp32TcpTransport)."""
    global _pooled_transport
    close_pooled_transport()
    _pooled_transport = transport
    return _pooled_transport


def _run_with_pooled_transport(action: Any) -> Any:
    """Execute a callable with the pooled transport; on OSError/TimeoutError, reconnect once and retry."""
    transport = get_pooled_transport()
    try:
        return action(transport)
    except (OSError, TimeoutError, RuntimeError):
        close_pooled_transport()
        transport = get_pooled_transport(force_reconnect=True)
        try:
            return action(transport)
        except BaseException:
            close_pooled_transport()
            raise


MAX_BODY_BYTES = 10 * 1024 * 1024
_LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1", "tauri.localhost"})
_CANONICAL_LOOPBACK_HOSTS = {
    "localhost": "localhost",
    "127.0.0.1": "127.0.0.1",
    "::1": "[::1]",
    "tauri.localhost": "tauri.localhost",
}
_SUBDOMAIN_LOCALHOST_RE = re.compile(r"^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.localhost$")


def _hostname_of(host_header: str) -> str:
    """Extract the lowercase hostname from a Host header value (handles ports and [IPv6])."""
    host = host_header.strip().lower()
    if host.startswith("["):
        return host[1:].split("]", 1)[0]
    return host.rsplit(":", 1)[0] if host.count(":") == 1 else host


def _canonical_local_origin(origin: str) -> str | None:
    """Validate and canonically reconstruct a loopback/Tauri Origin header.

    Rejects CR/LF/control characters, userinfo, paths, queries, fragments, and
    non-loopback hosts so reflected CORS headers cannot cause response splitting.
    """
    if not origin or any(ord(ch) < 0x21 or ord(ch) >= 0x7F for ch in origin):
        return None
    if "\r" in origin or "\n" in origin:
        return None
    parsed = urllib.parse.urlsplit(origin)
    if parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
        return None
    scheme = parsed.scheme.lower()
    if scheme == "tauri":
        hostname = (parsed.hostname or "").lower()
        if hostname == "localhost" and parsed.port is None:
            return "tauri://localhost"
        return None
    if scheme not in ("http", "https"):
        return None
    canonical_scheme = "http" if scheme == "http" else "https"
    hostname = (parsed.hostname or "").lower()
    if not hostname:
        return None
    try:
        port = parsed.port
    except ValueError:
        return None
    if port is not None and not (1 <= port <= 65535):
        return None
    if hostname in _CANONICAL_LOOPBACK_HOSTS:
        canonical_host = _CANONICAL_LOOPBACK_HOSTS[hostname]
    elif _SUBDOMAIN_LOCALHOST_RE.fullmatch(hostname):
        canonical_host = hostname
    else:
        return None
    if port is not None:
        return f"{canonical_scheme}://{canonical_host}:{int(port)}"
    return f"{canonical_scheme}://{canonical_host}"


def _is_local_origin(origin: str) -> bool:
    """True when an Origin header refers to a loopback web page or local desktop shell."""
    return _canonical_local_origin(origin) is not None


def _allow_remote(handler: Any) -> bool:
    """True when the server was explicitly started with remote access enabled."""
    return bool(getattr(getattr(handler, "server", None), "allow_remote", False))


def find_document_root(override_dir: Path | str | None = None) -> Path:
    """Find the root directory containing index.html and web assets."""
    if override_dir:
        p = Path(override_dir).resolve()
        if (p / "index.html").exists():
            return p

    # 1. Packaged web assets inside knexflow_library (standard pip install location)
    pkg_web = Path(__file__).resolve().parent / "web"
    if (pkg_web / "index.html").exists():
        return pkg_web

    # 2. Check current working directory (ensures running inside active workspace serves it)
    cwd = Path.cwd().resolve()
    if (cwd / "index.html").exists():
        return cwd

    # 3. Check repo root relative to this file: knexflow_lib/python/knexflow_library/studio.py
    candidate = Path(__file__).resolve().parents[2]
    if (candidate / "index.html").exists():
        return candidate

    # 4. Check parent of cwd
    if (cwd.parent / "index.html").exists():
        return cwd.parent

    if pkg_web.exists():
        return pkg_web
    return candidate


def compile_payload(payload: dict[str, Any]) -> dict[str, Any]:
    """Compile Blockly XML workspace or KinexBasic text script payload to manifest dict."""
    workspace_xml = payload.get("workspaceXml")
    source_text = payload.get("sourceText")
    program_name = payload.get("programName") or payload.get("name") or "Studio Program"

    if not workspace_xml and not source_text:
        raise ValueError("Compile request requires 'workspaceXml' or 'sourceText'.")

    if workspace_xml:
        manifest = compile_workspace(str(workspace_xml), program_name)
    else:
        compiled = compile_text(str(source_text), name=program_name)
        manifest = compiled.to_manifest()
    image_area = payload.get("imageArea")
    image_length = payload.get("imageLength")
    if image_area:
        manifest["imageArea"] = str(image_area)
        if image_length is not None:
            manifest["imageLength"] = int(image_length)
        else:
            try:
                manifest["imageLength"] = len(base64.b64decode(str(image_area)))
            except Exception:
                manifest["imageLength"] = 32768
    return manifest


class StudioRequestHandler(SimpleHTTPRequestHandler):
    """HTTP request handler for K'NEX Flow Studio web assets and compiler API."""

    def __init__(self, *args: Any, directory: str | None = None, **kwargs: Any) -> None:
        if directory is None:
            directory = str(find_document_root())
        super().__init__(*args, directory=directory, **kwargs)

    def log_message(self, format: str, *args: Any) -> None:
        """Quiet default logging unless debug is enabled."""
        if os.environ.get("KNEXFLOW_DEBUG"):
            sys.stderr.write(f"[STUDIO] {format % args}\n")

    def end_headers(self) -> None:
        """Disable browser caching for static assets so UI and Blockly updates appear immediately."""
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def _send_cors(self) -> None:
        # Only reflect loopback origins; never use a wildcard. A hostile web page must not be
        # able to read responses from, or drive, the local controller API.
        origin = self.headers.get("Origin")
        safe_origin = _canonical_local_origin(origin) if origin else None
        if safe_origin:
            safe_origin = safe_origin.replace("\r", "").replace("\n", "")
            self.send_header("Access-Control-Allow-Origin", safe_origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Max-Age", "600")

    def _request_allowed(self) -> bool:
        """Reject DNS-rebinding (bad Host) and cross-site (non-local Origin) requests."""
        host = self.headers.get("Host")
        if host and _hostname_of(host) not in _LOOPBACK_HOSTS and not _allow_remote(self):
            self._send_json(HTTPStatus.FORBIDDEN, {"error": "Forbidden Host header."})
            return False
        origin = self.headers.get("Origin")
        if origin and not _is_local_origin(origin) and not _allow_remote(self):
            self._send_json(HTTPStatus.FORBIDDEN, {"error": "Forbidden cross-origin request."})
            return False
        return True

    def _read_json_body(self) -> dict[str, Any] | None:
        """Read and validate a JSON object body. Sends an error and returns None on failure."""
        try:
            content_length = int(self.headers.get("Content-Length", 0))
        except (TypeError, ValueError):
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid Content-Length."})
            return None
        if content_length < 0:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid Content-Length."})
            return None
        if content_length > MAX_BODY_BYTES:
            self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": "Payload exceeds 10 MB limit."})
            return None
        body = self.rfile.read(content_length) if content_length > 0 else b""
        if not body:
            return {}
        try:
            payload = json.loads(body.decode("utf-8"))
        except (UnicodeError, json.JSONDecodeError) as err:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Invalid JSON body: {err}"})
            return None
        if not isinstance(payload, dict):
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "JSON body must be an object."})
            return None
        return payload

    def _send_json(self, status: int, data: Any) -> None:
        raw_bytes = json.dumps(data, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw_bytes)))
        self._send_cors()
        self.end_headers()
        self.wfile.write(raw_bytes)

    def do_OPTIONS(self) -> None:
        """Handle CORS pre-flight requests."""
        if not self._request_allowed():
            return
        self.send_response(HTTPStatus.NO_CONTENT)
        self._send_cors()
        self.end_headers()

    _POST_ROUTES = {
        "/api/compile": "_post_compile",
        "/api/upload": "_post_upload",
        "/api/run-dev": "_post_run_dev",
        "/api/play-on-box": "_post_run_dev",
        "/api/dev-run": "_post_run_dev",
        "/api/ping": "_post_ping",
        "/api/emergency-stop": "_post_emergency_stop",
        "/api/drive": "_post_drive",
        "/api/synth/generate": "_post_synth_generate",
        "/api/synth/export": "_post_synth_export",
        "/api/synth/flash": "_post_synth_flash",
        "/api/esp32/connect": "_post_esp32_connect",
        "/api/esp32/disconnect": "_post_esp32_disconnect",
        "/api/e-stop": "_post_emergency_stop",
        "/api/stop": "_post_emergency_stop",
        "/api/motor": "_post_drive",
    }

    def do_POST(self) -> None:
        """Dispatch API endpoints for compilation, program upload, and controller actions."""
        if not self._request_allowed():
            return
        path = urllib.parse.urlparse(self.path).path.rstrip("/")

        payload = self._read_json_body()
        if payload is None:
            return

        handler_name = self._POST_ROUTES.get(path)
        if handler_name is None:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown POST endpoint '{path}'."})
            return
        getattr(self, handler_name)(payload)

    def _post_compile(self, payload: dict[str, Any]) -> None:
        """POST /api/compile: Compile Blockly XML workspace or text script"""
        try:
            manifest = compile_payload(payload)
            self._send_json(HTTPStatus.OK, manifest)
        except ValueError as err:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(err)})
        except Exception as err:
            self._send_json(HTTPStatus.UNPROCESSABLE_ENTITY, {"error": str(err)})

    def _post_upload(self, payload: dict[str, Any]) -> None:
        """POST /api/upload: Upload compiled package to controller slot"""
        slot = payload.get("slot")
        if slot is None or not (slot in (255, -1) or (0 <= slot <= 9)):
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Upload requires 'slot' between 0 and 9, or 255 for development slot."})
            return

        pkg_data = payload.get("package") or payload.get("manifest")
        if not pkg_data:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Upload requires 'package' or 'manifest' object."})
            return

        try:
            prog = CompiledProgram.from_manifest(pkg_data)
            force_sound_reload = bool(payload.get("forceSoundReload", False))
            with _controller_lock:
                def _do_upload(transport: Any) -> Any:
                    uploader = ProgramUploader(transport)
                    if slot in (255, -1):
                        upload_res = uploader.upload_dev(prog, force_sound_reload=force_sound_reload)
                        if payload.get("start", False) and upload_res.success:
                            from .debugger import ControllerDebugger
                            debugger = ControllerDebugger(transport)
                            debugger.start(single_step=bool(payload.get("singleStep", False)))
                        return upload_res
                    return uploader.upload_to_slot(slot, prog, force_sound_reload=force_sound_reload)

                res = _run_with_pooled_transport(_do_upload)

            if res.success:
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "success": True,
                        "slot": res.slot,
                        "programName": res.program_name,
                        "soundLength": prog.sound_length,
                        "soundSkipped": getattr(res, "sound_skipped", False),
                        "message": f"Uploaded '{res.program_name}' to slot {res.slot}.",
                    },
                )
            else:
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"success": False, "error": getattr(res, "message", "Upload failed")})
        except Exception as err:
            self._send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"success": False, "error": str(err)})

    def _post_run_dev(self, payload: dict[str, Any]) -> None:
        """POST /api/run-dev: Stage compiled program into Dev Slot 255 and start remote execution."""
        from .debugger import ControllerDebugger

        audio_quality = str(payload.get("audioQuality", payload.get("quality", "fast")))
        pkg_data = payload.get("package") or payload.get("manifest")
        if not pkg_data:
            workspace_xml = payload.get("workspaceXml")
            source_text = payload.get("sourceText")
            program_name = payload.get("programName") or payload.get("name") or "Dev Run"
            if workspace_xml:
                try:
                    pkg_data = compile_workspace(workspace_xml, program_name, audio_quality=audio_quality)
                except Exception as err:
                    self._send_json(HTTPStatus.UNPROCESSABLE_ENTITY, {"error": f"Compilation failed: {err}"})
                    return
            elif source_text:
                try:
                    compiled = compile_text(str(source_text), name=program_name, audio_quality=audio_quality)
                    pkg_data = compiled.to_manifest()
                except Exception as err:
                    self._send_json(HTTPStatus.UNPROCESSABLE_ENTITY, {"error": f"Compilation failed: {err}"})
                    return
            else:
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "Request requires 'package', 'manifest', 'workspaceXml', or 'sourceText'."},
                )
                return

        try:
            prog = CompiledProgram.from_manifest(pkg_data)
            force_sound_reload = bool(payload.get("forceSoundReload", False))
            with _controller_lock:
                def _do_run_dev(transport: Any) -> Any:
                    uploader = ProgramUploader(transport)
                    upload_res = uploader.upload_dev(prog, force_sound_reload=force_sound_reload)
                    if upload_res.success:
                        debugger = ControllerDebugger(transport)
                        debugger.start(single_step=bool(payload.get("singleStep", False)))
                    return upload_res

                res = _run_with_pooled_transport(_do_run_dev)
                if not res.success:
                    self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"success": False, "error": getattr(res, "message", "Upload failed")})
                    return

            self._send_json(
                HTTPStatus.OK,
                {
                    "success": True,
                    "slot": 255,
                    "programName": res.program_name,
                    "soundLength": prog.sound_length,
                    "soundSkipped": getattr(res, "sound_skipped", False),
                    "message": f"Remotely executing '{res.program_name}' on physical Control Box (Slot 255) with audio.",
                },
            )
        except Exception as err:
            self._send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"success": False, "error": str(err)})

    def _post_ping(self, payload: dict[str, Any]) -> None:
        """POST /api/ping: Ping controller, chime and flash LED"""
        timeout_sec = float(payload.get("timeout", 1.5))
        try:
            with _controller_lock:
                res = _run_with_pooled_transport(
                    lambda t: ping_controller(transport=t, timeout_sec=timeout_sec)
                )
            self._send_json(HTTPStatus.OK, res.to_dict())
        except Exception as err:
            self._send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"connected": False, "error": str(err)})

    def _post_emergency_stop(self, payload: dict[str, Any]) -> None:
        """POST /api/emergency-stop: Immediate motor halt"""
        try:
            with _controller_lock:
                def _do_estop(transport: Any) -> None:
                    # CP_Stop command (0x49 0x48 0x02)
                    transport.send_report(_make_report(0x49, 0x48, b"\x02"))
                    # Clear all motor speeds
                    transport.send_report(make_motor_report(0, 0, 0, 0))

                _run_with_pooled_transport(_do_estop)
            self._send_json(HTTPStatus.OK, {"success": True, "message": "Emergency stop dispatched."})
        except Exception as err:
            self._send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"success": False, "error": str(err)})

    def _post_drive(self, payload: dict[str, Any]) -> None:
        """POST /api/drive: Direct real-time motor control for teleop"""
        # Accept various shapes: {"motorA": 50, "motorB": -50}, {"a": 50, "b": -50}, or {"motors": {"A": 50, "B": -50}}
        motors_dict = payload.get("motors", {})
        a = payload.get("motorA", payload.get("a", motors_dict.get("A", 0)))
        b = payload.get("motorB", payload.get("b", motors_dict.get("B", 0)))
        c = payload.get("motorC", payload.get("c", motors_dict.get("C", 0)))
        d = payload.get("motorD", payload.get("d", motors_dict.get("D", 0)))

        try:
            a_speed = max(-100, min(100, int(a)))
            b_speed = max(-100, min(100, int(b)))
            c_speed = max(-100, min(100, int(c)))
            d_speed = max(-100, min(100, int(d)))
        except (ValueError, TypeError) as err:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Invalid motor speed value: {err}"})
            return

        try:
            report = make_motor_report(a_speed, b_speed, c_speed, d_speed)
            with _controller_lock:
                _run_with_pooled_transport(lambda t: t.send_report(report))
            self._send_json(
                HTTPStatus.OK,
                {
                    "success": True,
                    "motors": {"A": a_speed, "B": b_speed, "C": c_speed, "D": d_speed},
                },
            )
        except Exception as err:
            self._send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"success": False, "error": str(err)})

    def _post_synth_generate(self, payload: dict[str, Any]) -> None:
        """POST /api/synth/generate: Synthesize procedural audio and return base64 WAV"""
        from .synth import SynthParams, get_preset, synthesize_wav, render_waveform_ascii, render_spectrogram_ascii

        preset_name = payload.get("preset")
        if preset_name:
            try:
                params = get_preset(preset_name)
            except ValueError as err:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(err)})
                return
        elif "params" in payload:
            params = SynthParams.from_dict(payload["params"])
        else:
            params = SynthParams.from_dict(payload)

        sr = int(payload.get("sampleRate", payload.get("sample_rate", 8000)))
        wav_bytes = synthesize_wav(params, sample_rate=sr)
        b64_wav = base64.b64encode(wav_bytes).decode("ascii")

        resp: dict[str, Any] = {
            "success": True,
            "name": params.name,
            "sampleRate": sr,
            "duration": params.duration,
            "sizeBytes": len(wav_bytes),
            "wavBase64": b64_wav,
            "dataUri": f"data:audio/wav;base64,{b64_wav}",
        }
        if payload.get("ascii", False):
            resp["waveformAscii"] = render_waveform_ascii(wav_bytes)
            resp["spectrogramAscii"] = render_spectrogram_ascii(wav_bytes)
        self._send_json(HTTPStatus.OK, resp)

    def _post_synth_export(self, payload: dict[str, Any]) -> None:
        """POST /api/synth/export: Build .knexsound bundle archive and return base64"""
        from .synth import SynthParams, get_preset, build_retro_sound_bank

        bundle_name = payload.get("name", "Retro SFX")
        preset_inputs = payload.get("presets")
        presets_to_build = []
        if preset_inputs:
            for item in preset_inputs:
                if isinstance(item, str):
                    presets_to_build.append(get_preset(item))
                elif isinstance(item, dict):
                    presets_to_build.append(SynthParams.from_dict(item))
        else:
            presets_to_build = None

        try:
            with tempfile.NamedTemporaryFile(suffix=".knexsound", delete=False) as tf:
                temp_path = Path(tf.name)
            try:
                bank_path = build_retro_sound_bank(temp_path, presets=presets_to_build, name=bundle_name)
                bundle_bytes = bank_path.read_bytes()
            finally:
                if temp_path.exists():
                    temp_path.unlink()

            b64_bundle = base64.b64encode(bundle_bytes).decode("ascii")
            self._send_json(
                HTTPStatus.OK,
                {
                    "success": True,
                    "filename": f"{bundle_name.lower().replace(' ', '_')}.knexsound",
                    "soundBundleBase64": b64_bundle,
                    "sizeBytes": len(bundle_bytes),
                    "assetCount": len(presets_to_build) if presets_to_build else 6,
                },
            )
        except Exception as err:
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"success": False, "error": str(err)})

    def _post_synth_flash(self, payload: dict[str, Any]) -> None:
        """POST /api/synth/flash: Compile synthesized sound bank and flash to controller slot"""
        slot = payload.get("slot")
        if slot is None or not (0 <= slot <= 9):
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Flash requires 'slot' between 0 and 9."})
            return

        from .synth import SynthParams, get_preset, build_retro_sound_bank
        from .box import KnexBox
        from .transport import HidApiTransport, ProgramUploader

        bundle_name = payload.get("name", "Retro SFX")
        preset_inputs = payload.get("presets")
        presets_to_build = []
        if preset_inputs:
            for item in preset_inputs:
                if isinstance(item, str):
                    presets_to_build.append(get_preset(item))
                elif isinstance(item, dict):
                    presets_to_build.append(SynthParams.from_dict(item))
        else:
            presets_to_build = None

        try:
            with tempfile.NamedTemporaryFile(suffix=".knexsound", delete=False) as tf:
                temp_path = Path(tf.name)
            try:
                bank_path = build_retro_sound_bank(temp_path, presets=presets_to_build, name=bundle_name)
                box = KnexBox(bundle_name[:25])
                box.load_sound_bundle(bank_path)
                box.sound(0, action=1, volume=100)
                prog = box.compile()
            finally:
                if temp_path.exists():
                    temp_path.unlink()

            with _controller_lock:
                res = _run_with_pooled_transport(
                    lambda t: ProgramUploader(t).upload_to_slot(slot, prog)
                )

            if res.success:
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "success": True,
                        "slot": res.slot,
                        "programName": res.program_name,
                        "soundLength": prog.sound_length,
                        "message": f"Successfully flashed sound bank '{res.program_name}' to slot {res.slot}.",
                    },
                )
            else:
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"success": False, "error": res.message})
        except Exception as err:
            self._send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"success": False, "error": str(err)})

    def _post_esp32_connect(self, payload: dict[str, Any]) -> None:
        """POST /api/esp32/connect: Bind Studio pooled transport to an ESP32-S3 Serial or TCP bridge."""
        try:
            from .esp32 import Esp32SerialTransport, Esp32TcpTransport

            host = str(payload.get("host") or "").strip()
            port = str(payload.get("port") or "").strip()
            holdoff = float(payload.get("bootHoldoffSec", 2.5))
            with _controller_lock:
                if host:
                    tcp_port = int(payload.get("tcpPort", 3333))
                    transport = Esp32TcpTransport(host=host, port=tcp_port, boot_holdoff_sec=holdoff)
                    mode = "tcp"
                    target = f"{host}:{tcp_port}"
                elif port:
                    baudrate = int(payload.get("baudrate", 115200))
                    transport = Esp32SerialTransport(port=port, baudrate=baudrate, boot_holdoff_sec=holdoff)
                    mode = "serial"
                    target = port
                else:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"success": False, "error": "Specify 'port' or 'host'."})
                    return
                set_pooled_transport(transport)
                status = transport.get_status() if hasattr(transport, "get_status") else {}
            self._send_json(
                HTTPStatus.OK,
                {"success": True, "mode": mode, "target": target, "esp32Status": status},
            )
        except Exception as err:
            self._send_json(HTTPStatus.SERVICE_UNAVAILABLE, {"success": False, "error": str(err)})

    def _post_esp32_disconnect(self, payload: dict[str, Any]) -> None:
        """POST /api/esp32/disconnect: Close the active pooled ESP32 bridge transport."""
        _ = payload
        with _controller_lock:
            close_pooled_transport()
        self._send_json(HTTPStatus.OK, {"success": True})

    def do_GET(self) -> None:
        """Handle static files and GET API routes (status, info, live telemetry stream)."""
        if not self._request_allowed():
            return
        parsed_url = urllib.parse.urlparse(self.path)
        path = parsed_url.path.rstrip("/")
        query = urllib.parse.parse_qs(parsed_url.query)

        # 1. GET /api/info: Studio server metadata
        if path == "/api/info":
            self._send_json(
                HTTPStatus.OK,
                {
                    "name": "K'NEX Flow Studio",
                    "version": "0.4.0",
                    "compiler": "knexflow-python",
                    "statusEndpoint": "/api/status",
                    "telemetryStream": "/api/telemetry",
                    "endpoints": [
                        "/api/compile",
                        "/api/status",
                        "/api/telemetry",
                        "/api/upload",
                        "/api/emergency-stop",
                        "/api/drive",
                        "/api/ping",
                        "/api/info",
                        "/api/synth/presets",
                        "/api/synth/generate",
                        "/api/synth/export",
                        "/api/synth/flash",
                    ],
                    "root": str(self.directory),
                },
            )
            return

        # 2. GET /api/esp32/ports: List candidate ESP32-S3 COM ports
        if path == "/api/esp32/ports":
            try:
                from .esp32 import discover_esp32_ports
                ports = [p.to_dict() for p in discover_esp32_ports()]
                self._send_json(HTTPStatus.OK, {"ports": ports})
            except Exception as err:
                self._send_json(HTTPStatus.OK, {"ports": [], "error": str(err)})
            return

        # 2b. GET /api/synth/presets: List all procedural retro presets and parameter templates
        if path == "/api/synth/presets":
            from .synth import RETRO_PRESETS

            presets_map = {name: p.to_dict() for name, p in RETRO_PRESETS.items()}
            self._send_json(
                HTTPStatus.OK,
                {
                    "presets": presets_map,
                    "names": list(RETRO_PRESETS.keys()),
                },
            )
            return

        # 2. GET /api/status: Check physical controller connectivity & battery
        if path == "/api/status":
            timeout_sec = float(query.get("timeout", [1.0])[0])
            try:
                with _controller_lock:
                    res = _run_with_pooled_transport(
                        lambda t: probe_controller(transport=t, timeout_sec=timeout_sec, raise_on_error=True)
                    )
                self._send_json(HTTPStatus.OK, res.to_dict())
            except Exception as err:
                self._send_json(HTTPStatus.OK, {"connected": False, "error": str(err)})
            return

        # 3. GET /api/telemetry: Server-Sent Events (SSE) live telemetry feed
        if path == "/api/telemetry":
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self._send_cors()
            self.end_headers()

            once = query.get("once", ["false"])[0].lower() in ("true", "1", "yes")

            try:
                while True:
                    try:
                        with _controller_lock:
                            probe = _run_with_pooled_transport(
                                lambda t: probe_controller(transport=t, timeout_sec=0.2, raise_on_error=True)
                            )
                        data = {
                            "type": "telemetry",
                            "timestamp": time.time(),
                            "connected": probe.connected,
                            "battery": probe.battery_voltage,
                            "isHighPower": probe.is_high_power,
                            "state": probe.interpreter_state,
                            "errorCode": probe.error_code,
                            "errorDescription": probe.error_description,
                            "readyForUpload": probe.ready_for_upload,
                            "motors": probe.motors_detected,
                            "motorsDetail": probe.motors_detail,
                            "sensors": probe.sensors_detail,
                            "outputs": probe.outputs_detected,
                            "warning": probe.warning,
                        }
                    except Exception as err:
                        data = {
                            "type": "telemetry",
                            "timestamp": time.time(),
                            "connected": False,
                            "error": str(err),
                        }

                    packet = f"data: {json.dumps(data)}\n\n"
                    self.wfile.write(packet.encode("utf-8"))
                    self.wfile.flush()

                    if once:
                        break
                    time.sleep(0.1)
            except (ConnectionResetError, BrokenPipeError, TimeoutError, OSError):
                return
            return

        # Default: serve static web assets from document root
        if not path or path == "":
            self.path = "/index.html"

        if self.path == "/index.html":
            index_file = Path(self.directory) / "index.html"
            if not index_file.exists():
                self._send_fallback_dashboard()
                return

        super().do_GET()

    def _send_fallback_dashboard(self) -> None:
        """Serve built-in HTML dashboard when index.html is missing from document root."""
        html = (
            "<!DOCTYPE html>\n"
            "<html lang=\"en\">\n"
            "<head>\n"
            "  <meta charset=\"utf-8\">\n"
            "  <title>K'NEX Flow Studio // Controller API Active</title>\n"
            "  <style>\n"
            "    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, monospace; background: #020617; color: #f8fafc; padding: 2rem; max-width: 800px; margin: 0 auto; line-height: 1.6; }\n"
            "    h1 { color: #f97316; margin-bottom: 0.5rem; }\n"
            "    .badge { display: inline-block; background: #1e293b; color: #38bdf8; padding: 0.25rem 0.75rem; border-radius: 9999px; font-size: 0.85rem; font-weight: bold; border: 1px solid #334155; }\n"
            "    .card { background: #0f172a; border: 1px solid #1e293b; border-radius: 0.75rem; padding: 1.5rem; margin: 1.5rem 0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.5); }\n"
            "    a { color: #f97316; text-decoration: none; font-weight: 500; }\n"
            "    a:hover { text-decoration: underline; }\n"
            "    code { background: #1e293b; padding: 0.2rem 0.4rem; border-radius: 0.25rem; font-size: 0.9em; color: #fbbf24; }\n"
            "    ul { list-style: none; padding-left: 0; }\n"
            "    li { padding: 0.4rem 0; border-bottom: 1px solid #1e293b; }\n"
            "  </style>\n"
            "</head>\n"
            "<body>\n"
            "  <h1>K'NEX Flow Studio // Local Server</h1>\n"
            "  <p class=\"badge\">API ACTIVE // PORT 8080</p>\n"
            "  <div class=\"card\">\n"
            "    <h3>Local Compiler &amp; Controller Endpoints</h3>\n"
            "    <p>The K'NEX Flow backend server is running and ready to accept compilation, telemetry, and controller requests.</p>\n"
            "    <ul>\n"
            "      <li><strong>Server Info:</strong> <a href=\"/api/info\">/api/info</a></li>\n"
            "      <li><strong>Hardware Status:</strong> <a href=\"/api/status\">/api/status</a></li>\n"
            "      <li><strong>Live Telemetry Stream:</strong> <a href=\"/api/telemetry\">/api/telemetry</a></li>\n"
            "      <li><strong>Synth Presets:</strong> <a href=\"/api/synth/presets\">/api/synth/presets</a></li>\n"
            "    </ul>\n"
            "  </div>\n"
            "  <div class=\"card\">\n"
            "    <h3>Custom UI Assets Location</h3>\n"
            "    <p>To serve custom Studio web assets, pass the directory via command line:</p>\n"
            "    <p><code>knexflow studio --dir path/to/assets</code></p>\n"
            "  </div>\n"
            "</body>\n"
            "</html>\n"
        )
        raw_bytes = html.encode("utf-8")
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(raw_bytes)))
        self._send_cors()
        self.end_headers()
        self.wfile.write(raw_bytes)


class StudioServer(ThreadingHTTPServer):
    """Threaded HTTP Server for K'NEX Flow Studio with daemon request handlers."""

    daemon_threads = True
    allow_reuse_address = True
    #: Set when the user explicitly binds a non-loopback interface; relaxes Host/Origin checks.
    allow_remote = False


def start_studio_server(
    host: str = "localhost",
    port: int = 8080,
    doc_root: Path | str | None = None,
) -> tuple[StudioServer, str]:
    """Create and start the Studio server on a background thread.

    Returns:
        (server_instance, url)
    """
    if doc_root is None:
        root_path = find_document_root()
    else:
        root_path = Path(doc_root).resolve()

    def handler_factory(*args: Any, **kwargs: Any) -> StudioRequestHandler:
        return StudioRequestHandler(*args, directory=str(root_path), **kwargs)

    server = StudioServer((host, port), handler_factory)
    if host.lower() not in _LOOPBACK_HOSTS:
        server.allow_remote = True
        logger.warning(
            "Studio bound to non-loopback host %r: anyone on the network can drive the controller.", host
        )
        print(
            f"WARNING: Studio bound to {host!r}; the controller API is exposed to your network.",
            file=sys.stderr,
        )
    actual_port = server.server_address[1]
    server_thread = threading.Thread(target=server.serve_forever, daemon=True, name="knexflow-studio")
    server_thread.start()
    url = f"http://{host}:{actual_port}/"
    return server, url


def run_studio(
    host: str = "localhost",
    port: int = 8080,
    open_browser: bool = True,
    doc_root: Path | str | None = None,
) -> int:
    """Run K'NEX Flow Local Web Studio interactively until interrupted."""
    resolved_root = find_document_root(doc_root)
    try:
        server, url = start_studio_server(host=host, port=port, doc_root=resolved_root)
    except OSError as err:
        print(f"Failed to start K'NEX Flow Studio on {host}:{port}: {err}", file=sys.stderr)
        return 1

    print("=" * 64)
    print("  K'NEX FLOW STUDIO // LOCAL WEB SERIAL & TELEMETRY DASHBOARD")
    print("=" * 64)
    print(f"  URL:         {url}")
    print(f"  Assets:      {resolved_root}")
    print("  Compiler:    Pure-Python (Cross-Platform, Zero DLLs)")
    print("  Endpoints:   /api/compile  /api/status  /api/telemetry  /api/upload")
    print("  Press Ctrl+C to stop the local studio server.")
    print("=" * 64)

    if open_browser:
        try:
            webbrowser.open(url)
        except Exception:
            pass

    try:
        while True:
            time.sleep(0.5)
    except KeyboardInterrupt:
        print("\nStopping K'NEX Flow Studio...")
        close_pooled_transport()
        server.shutdown()
        server.server_close()
        print("Studio stopped.")

    return 0
