"""ESP32-S3 Wireless Bridge Example (Serial, Wi-Fi TCP & BLE GATT with Audio Offload).

Usage:
    python examples/esp32_wireless_bridge.py --dry-run
    python examples/esp32_wireless_bridge.py --port COM3
    python examples/esp32_wireless_bridge.py --host 192.168.4.1
    python examples/esp32_wireless_bridge.py --ble KNEXFlow-Bridge --slot 255
"""

from __future__ import annotations

import argparse
import queue
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
PYTHON_DIR = REPO_ROOT / "python"
if str(PYTHON_DIR) not in sys.path:
    sys.path.insert(0, str(PYTHON_DIR))

from knexflow_library import (  # noqa: E402
    ControllerDebugger,
    Esp32BleTransport,
    Esp32SerialTransport,
    Esp32TcpTransport,
    KnexBox,
    ProgramUploader,
    discover_esp32_ble_devices,
    discover_esp32_ports,
)
from knexflow_library.transport import REPORT_SIZE, _make_report  # noqa: E402


class DryRunEsp32BridgeTransport:
    """In-memory mock ESP32-S3 bridge transport for hardware-free `--dry-run` testing."""

    def __init__(self) -> None:
        self._rx: queue.Queue[bytes] = queue.Queue()
        self.staged_audio: list[dict[str, Any]] = []
        self.sent_reports: list[bytes] = []
        self.closed = False

    def ping(self) -> bool:
        return True

    def get_status(self) -> dict[str, Any]:
        return {"board": "ESP32-S3-N16R8 (dry-run)", "hid_ready": True}

    def stage_audio_offload(
        self,
        slot: int,
        descriptors: tuple[dict[str, Any], ...] | list[dict[str, Any]],
        sample_rate: int = 8000,
        timeout_sec: float = 45.0,
    ) -> dict[str, int]:
        self.staged_audio.append(
            {"slot": slot, "count": len(descriptors), "sample_rate": sample_rate}
        )
        return {"slot": int(slot), "sound_length": 2048, "sound_checksum": 0x1A2B3C}

    def send_report(self, report: bytes) -> None:
        if len(report) != REPORT_SIZE:
            raise ValueError(f"Expected {REPORT_SIZE}-byte HID report.")
        self.sent_reports.append(bytes(report))
        cmd, sub = report[0], report[1]
        if cmd == 0x4D and sub == 0x43:
            self._rx.put(_make_report(0x4D, 0x4F, b"\x00"))
        elif cmd == 0x4D and sub == 0x44:
            phase = report[2]
            if phase in (0, 1, 2, 3):
                self._rx.put(_make_report(0x4D, 0x4F, bytes((phase, 0))))
        elif cmd == 0x4D and sub == 0x45:
            if report[2] in (0, 2):
                self._rx.put(_make_report(0x4D, 0x4F, b"\x00"))
        elif cmd == 0x4D and sub == 0x41:
            self._rx.put(_make_report(0x4D, 0x4F, b"\x01"))
        elif cmd == 0x43 and sub == 0x41:
            # 'CA' start acknowledgment
            self._rx.put(_make_report(0x43, 0x4F, b"\x00"))

        if len(self.sent_reports) >= 5:
            prev4 = self.sent_reports[-5]
            if (prev4[:2] == b"\x4D\x44" and prev4[2] == 1) or (
                prev4[:2] == b"\x4D\x45" and prev4[2] == 1
            ):
                self._rx.put(_make_report(0x4D, 0x4F, b"\x00"))

    def receive_report(self, timeout_ms: int = 500) -> bytes | None:
        try:
            return self._rx.get(timeout=max(0.001, timeout_ms / 1000.0))
        except queue.Empty:
            return None

    def close(self) -> None:
        self.closed = True


def build_wireless_rover_program() -> KnexBox:
    """Build the example ESP32 Wireless Rover program."""
    box = KnexBox("ESP32 Wireless Rover")
    box.display_clear()
    box.display_text(0, "ESP32 Bridge")
    box.display_text(2, "Rover Ready!")
    box.play_rtttl("tetris")
    box.synth("laser")
    box.motor("A", speed=80)
    box.motor("B", speed=80)
    box.wait(1.0)
    box.stop_all()
    return box


def open_bridge_transport(args: argparse.Namespace) -> Any:
    """Open the requested ESP32-S3 bridge transport (or DryRun mock)."""
    if args.dry_run:
        return DryRunEsp32BridgeTransport()
    if args.port:
        return Esp32SerialTransport(args.port)
    if args.host:
        return Esp32TcpTransport(args.host, port=args.tcp_port)
    if args.ble:
        devices = discover_esp32_ble_devices(name_prefix=args.ble)
        target = devices[0].address if devices else args.ble
        return Esp32BleTransport(target)

    # Auto-discover serial port first, then fallback to SoftAP Wi-Fi TCP
    ports = discover_esp32_ports()
    if ports:
        return Esp32SerialTransport(ports[0].device)
    return Esp32TcpTransport("192.168.4.1", port=args.tcp_port)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Upload and run a K'NEX Flow program over the ESP32-S3 wireless bridge."
    )
    parser.add_argument("--port", help="Serial port for USB-UART bridge (e.g. COM3)")
    parser.add_argument("--host", help="Wi-Fi TCP host (e.g. 192.168.4.1)")
    parser.add_argument("--tcp-port", type=int, default=3333, help="Wi-Fi TCP port (default: 3333)")
    parser.add_argument("--ble", help="BLE GATT device name or address (e.g. KNEXFlow-Bridge)")
    parser.add_argument(
        "--slot",
        type=int,
        default=255,
        help="Target slot: 255 for volatile dev slot (default) or 0..9 for stored slots",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Use an in-memory mock ESP32 bridge transport without hardware",
    )
    args = parser.parse_args(argv)

    box = build_wireless_rover_program()
    compiled = box.compile()

    transport = open_bridge_transport(args)
    try:
        if hasattr(transport, "ping"):
            transport.ping()
        uploader = ProgramUploader(transport)
        if args.slot == 255:
            result = uploader.upload_dev(compiled)
            if result.verified:
                ControllerDebugger(transport).start()
        else:
            result = uploader.upload_to_slot(args.slot, compiled)
        print(
            f"Uploaded '{result.program_name}' to slot {result.slot} "
            f"(verified={result.verified}, sound_skipped={result.sound_skipped})"
        )
    finally:
        transport.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
