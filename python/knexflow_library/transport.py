"""Cross-platform HID transport and stored-slot program upload."""

from __future__ import annotations

import importlib
import os
import queue
import sys
import threading
import time

from dataclasses import dataclass

from typing import Any, Callable, Protocol

from .packages import CompiledProgram

REPORT_SIZE = 64

VENDOR_ID = 0x2A3A

PRODUCT_ID = 0x03E8

PROGRAM_CHUNK_SIZE = 256
DEV_SLOT = 255

def _make_report(first: int, second: int, payload: bytes | int = b"") -> bytes:
    if isinstance(payload, int):
        payload = bytes((payload,))
    if len(payload) > REPORT_SIZE - 2:
        raise ValueError("Command payload exceeds the 64-byte HID report.")

    return bytes((first, second)) + payload + bytes(REPORT_SIZE - 2 - len(payload))

class ReportTransport(Protocol):
    def send_report(self, report: bytes) -> None: ...

    def receive_report(self, timeout_ms: int) -> bytes | None: ...


class MockReportTransport:
    """Mock report transport for offline simulation and automated testing."""

    def __init__(self, incoming_reports: list[bytes] | None = None) -> None:
        self.sent_reports: list[bytes] = []
        self.incoming_reports: list[bytes] = list(incoming_reports or [])
        self.closed: bool = False

    def send_report(self, report: bytes) -> None:
        self.sent_reports.append(bytes(report))

    def receive_report(self, timeout_ms: int = 1000) -> bytes | None:
        if self.incoming_reports:
            return self.incoming_reports.pop(0)
        return None

    def close(self) -> None:
        clear_dev_sound_cache(self)
        self.closed = True

class PyWinUsbTransport:
    """Adapter for Windows using ``pywinusb``."""

    def __init__(self, device: Any):
        import queue

        self._device = device

        self._queue: queue.Queue[bytes] = queue.Queue()

        self._device.open()

        out_reports = self._device.find_output_reports()

        if not out_reports:
            raise OSError("No HID output reports found on device.")

        self._out_report = out_reports[0]

        self._device.set_raw_data_handler(lambda data: self._queue.put(bytes(data)))

    @classmethod

    def open_first(cls) -> PyWinUsbTransport:
        if os.environ.get("KNEXFLOW_DISABLE_PHYSICAL_HID") == "1":
            raise OSError("Physical HID disabled for offline testing.")
        try:
            import pywinusb.hid as hid

        except ImportError as error:
            raise RuntimeError(
                "HID transport requires the 'pywinusb' package on Windows. "

                "Install it with: pip install pywinusb"

            ) from error

        filter_ = hid.HidDeviceFilter(vendor_id=VENDOR_ID, product_id=PRODUCT_ID)

        devices = filter_.get_devices()

        if not devices:
            raise OSError("No K'NEX control box was found.")

        transport = cls(devices[0])

        try:
            transport.initialize()

        except BaseException:
            transport.close()

            raise

        return transport

    def initialize(self) -> None:
        """Perform the controller acquisition handshake before transfers."""

        self.send_report(_make_report(0x49, 0x41))

        time.sleep(0.150)

        self.send_report(_make_report(0x41, 0x41))

        time.sleep(0.060)

        self.send_report(_make_report(0x41, 0x43))

        time.sleep(0.060)

        self.send_report(_make_report(0x49, 0x42, b"\x01"))

    def send_report(self, report: bytes) -> None:
        if not isinstance(report, bytes) or len(report) != REPORT_SIZE:
            raise ValueError("HID output reports must be exactly 64 bytes.")

        self._out_report.set_raw_data([0] + list(report))

        self._out_report.send()

    def receive_report(self, timeout_ms: int) -> bytes | None:
        import queue

        try:
            data = self._queue.get(timeout=max(0.001, timeout_ms / 1000.0))

            if len(data) == REPORT_SIZE + 1 and data[0] == 0:
                data = data[1:]

            if len(data) != REPORT_SIZE:
                raise OSError(f"Unexpected HID input report length: {len(data)} bytes.")

            return data

        except queue.Empty:
            return None

    def close(self) -> None:
        clear_dev_sound_cache(self)
        try:
            self._device.close()

        except Exception:
            pass

def format_hid_open_error(
    platform_name: str | None = None,
    hid_device_seen: bool = False,
    detail: str = "",
    missing_package: bool = True,
) -> str:
    """Build an actionable cross-OS HID connection error message."""
    plat = (sys.platform if platform_name is None else platform_name).lower()
    if not missing_package or getattr(sys, "frozen", False):
        base = "No K'NEX Control Box connected via USB HID ('hidapi' / 'pywinusb' ready)."
    else:
        base = (
            "HID communication requires the 'hidapi' or 'pywinusb' package, and a connected Control Box. "
            "Install with: pip install pywinusb or pip install knexflow-library[hid]"
        )
    hints: list[str] = []
    if plat.startswith("linux") and hid_device_seen:
        hints.append(
            "Linux USB HID permission denied: run `knexflow setup-linux-permissions` or install "
            "`tools/99-knexflow.rules` (see docs/OS_USB_PERMISSIONS.md)."
        )
    elif plat == "darwin" and hid_device_seen:
        hints.append(
            "macOS USB HID open failed: grant Input Monitoring / USB permissions in System Settings "
            "(see docs/OS_USB_PERMISSIONS.md)."
        )
    elif plat == "win32":
        hints.append(
            "Windows uses driverless USB HID via `pywinusb` (no Zadig/WinUSB replacement needed; "
            "close K'NEX vendor software if it holds the device)."
        )
    if detail:
        hints.append(f"Detail: {detail}")
    return f"{base} " + " ".join(hints) if hints else base


class HidApiTransport:
    """Adapter for the optional cross-platform ``hid`` (hidapi) package with pywinusb fallback."""

    def __init__(self, device: Any):
        self._device = device

    @classmethod

    def open_first(cls) -> Any:
        if os.environ.get("KNEXFLOW_DISABLE_PHYSICAL_HID") == "1":
            raise RuntimeError("Physical HID disabled for offline testing.")
        hid_device_seen = False
        last_detail = ""
        try:
            hid = importlib.import_module("hid")

            matches = [

                item for item in hid.enumerate(VENDOR_ID, PRODUCT_ID)

                if item.get("vendor_id") == VENDOR_ID

                and item.get("product_id") == PRODUCT_ID

            ]

            if matches:
                hid_device_seen = True
                device = hid.device()

                device.open_path(matches[0]["path"])

                transport = cls(device)

                try:
                    transport.initialize()

                except BaseException:
                    transport.close()

                    raise

                return transport

        except (ImportError, Exception) as exc:
            last_detail = str(exc)

        # Fallback to pywinusb on Windows
        pywinusb_ready = False
        try:
            return PyWinUsbTransport.open_first()

        except OSError as exc:
            pywinusb_ready = True
            last_detail = str(exc)
        except Exception as exc:
            if not last_detail:
                last_detail = str(exc)

        raise RuntimeError(
            format_hid_open_error(
                hid_device_seen=hid_device_seen,
                detail=last_detail,
                missing_package=not pywinusb_ready,
            )
        )

    def initialize(self) -> None:
        """Perform the controller acquisition handshake before transfers."""

        self.send_report(_make_report(0x49, 0x41))

        time.sleep(0.150)

        self.send_report(_make_report(0x41, 0x41))

        time.sleep(0.060)

        self.send_report(_make_report(0x41, 0x43))

        time.sleep(0.060)

        self.send_report(_make_report(0x49, 0x42, b"\x01"))

    def send_report(self, report: bytes) -> None:
        if not isinstance(report, bytes) or len(report) != REPORT_SIZE:
            raise ValueError("HID output reports must be exactly 64 bytes.")

        # hidapi includes the report ID as byte zero; this device uses report ID 0.

        written = self._device.write(b"\x00" + report)

        if written != REPORT_SIZE + 1:
            raise OSError(f"HID write was incomplete ({written} of 65 bytes).")

    def receive_report(self, timeout_ms: int) -> bytes | None:
        report = bytes(self._device.read(REPORT_SIZE + 1, timeout_ms))

        if not report:
            return None

        if len(report) == REPORT_SIZE + 1 and report[0] == 0:
            report = report[1:]

        if len(report) != REPORT_SIZE:
            raise OSError(f"Unexpected HID input report length: {len(report)} bytes.")

        return report

    def close(self) -> None:
        clear_dev_sound_cache(self)
        self._device.close()

@dataclass(frozen=True)
class UploadResult:
    slot: int
    program_name: str
    verified: bool
    sound_skipped: bool = False

    @property
    def success(self) -> bool:
        return self.verified


# Session-scoped cache for differential sound staging on Development Slot 255 (keyed by transport id)
_DEV_SOUND_SESSION_CACHE: dict[int, tuple[int, int]] = {}
_DEV_OFFLOAD_SESSION_CACHE: dict[int, tuple[tuple[int, str], tuple[int, int]]] = {}


def clear_dev_sound_cache(transport: Any | None = None) -> None:
    """Clear cached Development Slot 255 sound state for a transport (or all transports)."""
    if transport is None:
        _DEV_SOUND_SESSION_CACHE.clear()
        _DEV_OFFLOAD_SESSION_CACHE.clear()
    else:
        _DEV_SOUND_SESSION_CACHE.pop(id(transport), None)
        _DEV_OFFLOAD_SESSION_CACHE.pop(id(transport), None)


class ProgramUploader:
    """Uploads validated packages to stored slots; it never starts a program."""

    def __init__(self, transport: ReportTransport, ack_timeout_ms: int = 2000):
        if not isinstance(ack_timeout_ms, int) or ack_timeout_ms <= 0:
            raise ValueError("ack_timeout_ms must be a positive integer.")

        self._transport = transport

        self._ack_timeout_ms = ack_timeout_ms

    @staticmethod

    def _packet(first: int, second: int, payload: bytes = b"") -> bytes:
        return _make_report(first, second, payload)

    @staticmethod

    def _checksum24(data: bytes) -> int:
        return sum(data) & 0xFFFFFF

    def _send_acknowledged(self, report: bytes, command: str) -> bytes:
        self._transport.send_report(report)

        deadline = time.monotonic() + self._ack_timeout_ms / 1000

        while True:
            remaining = deadline - time.monotonic()

            if remaining <= 0:
                raise TimeoutError(f"{command} acknowledgement timed out.")

            response = self._transport.receive_report(max(1, int(remaining * 1000)))

            if response is None:
                continue

            if len(response) != REPORT_SIZE:
                raise OSError(f"{command} received an invalid HID report.")

            # The report ID may be included by custom/mock transports.

            if response[0] == 0 and len(response) > 2 and response[1:3] in (b"\xffO", b"\xffN"):
                response = response[1:]

            elif response[0] == 0 and len(response) > 1 and response[1] in (0x4F, 0x4E):
                response = response[1:]

            # Ignore residual telemetry reports (packet types 0, 1, 2, 3)

            if len(response) >= 2 and response[0] == 0xFF and response[1] in (0, 1, 2, 3):
                continue

            if len(response) >= 2 and (response[1] == 0x4E or response[:2] == b"\xffN"):
                raise OSError(
                    f"{command} received a non-success response: "

                    f"{response[:8].hex(' ')}."

                )

            if len(response) >= 2 and (response[1] == 0x4F or response[:2] == b"\xffO"):
                return response

    def _transfer_area(self, area: int, slot: int, data: bytes, usable_length: int) -> None:
        padded_length = ((usable_length + PROGRAM_CHUNK_SIZE - 1) // PROGRAM_CHUNK_SIZE) * PROGRAM_CHUNK_SIZE

        if padded_length > len(data):
            raise ValueError("The program area is too small for final chunk padding.")

        for offset in range(0, padded_length, PROGRAM_CHUNK_SIZE):
            if offset % 4096 == 0:
                payload = bytes((0, slot, area)) + offset.to_bytes(3, "big")

                self._send_acknowledged(
                    self._packet(0x4D, 0x44, payload),

                    f"Area {area} transfer setup at {offset}",

                )

            payload = bytes((2, slot, area)) + offset.to_bytes(3, "big")

            self._transport.send_report(self._packet(0x4D, 0x44, payload))

            for report_offset in range(0, PROGRAM_CHUNK_SIZE, REPORT_SIZE):
                report = data[offset + report_offset : offset + report_offset + REPORT_SIZE]

                if report_offset == PROGRAM_CHUNK_SIZE - REPORT_SIZE:
                    self._send_acknowledged(report, f"Area {area} data at {offset}")

                else:
                    self._transport.send_report(report)

    def _get_esp32_offload_transport(self) -> Any | None:
        """Unwrap DemuxedTransport (if present) and return underlying transport if it supports audio offload."""
        t: Any = self._transport
        while isinstance(t, DemuxedTransport):
            t = t._transport
        if hasattr(t, "stage_audio_offload"):
            return t
        return None

    def upload_to_slot(
        self,
        slot: int,
        program: CompiledProgram,
        *,
        force_sound_reload: bool = False,
        audio_offload: bool = True,
    ) -> UploadResult:
        if type(slot) is not int or not (0 <= slot <= 9 or slot in (-1, DEV_SLOT)):
            raise ValueError(f"Program slot must be an integer from 0 to 9 or {DEV_SLOT} (dev slot).")

        target_slot = DEV_SLOT if slot in (-1, DEV_SLOT) else slot

        if not isinstance(program, CompiledProgram):
            raise TypeError("program must be a validated CompiledProgram.")

        telemetry_disabled = False
        sound_skipped = False

        primary_error: BaseException | None = None

        try:
            self._transport.send_report(self._packet(0x49, 0x42, b"\x00"))

            telemetry_disabled = True

            # Drain any residual telemetry reports in transit before preflight
            while self._transport.receive_report(40) is not None:
                pass

            self._send_acknowledged(
                self._packet(0x4D, 0x43, bytes((target_slot,))),

                f"Program download preflight for slot {target_slot}",

            )

            esp32_transport = self._get_esp32_offload_transport() if audio_offload else None
            can_offload = False
            if esp32_transport is not None and program.sound_descriptors:
                from .esp32 import can_offload_audio_descriptors, format_audio_offload_spec
                can_offload = can_offload_audio_descriptors(program.sound_descriptors)

            final_sound_length = program.sound_length
            final_sound_checksum = program.sound_checksum if program.sound_length else 0

            if can_offload and esp32_transport is not None:
                self._transfer_area(0, target_slot, program.control_program, program.control_program_length)
                if program.image_length:
                    self._transfer_area(1, target_slot, program.image_area, program.image_length)

                if target_slot == DEV_SLOT:
                    specs_joined = "|".join(
                        spec
                        for d in program.sound_descriptors
                        if (spec := format_audio_offload_spec(d)) is not None
                    )
                    offload_sig = (int(program.sound_sample_rate), specs_joined)
                    cache_key = id(self._transport)
                    cached_offload = _DEV_OFFLOAD_SESSION_CACHE.get(cache_key)
                    if not force_sound_reload and cached_offload is not None and cached_offload[0] == offload_sig:
                        sound_skipped = True
                        final_sound_length, final_sound_checksum = cached_offload[1]
                    else:
                        _DEV_OFFLOAD_SESSION_CACHE.pop(cache_key, None)
                        staged = esp32_transport.stage_audio_offload(
                            DEV_SLOT,
                            program.sound_descriptors,
                            sample_rate=program.sound_sample_rate,
                        )
                        final_sound_length = int(staged["sound_length"])
                        final_sound_checksum = int(staged["sound_checksum"]) & 0xFFFFFF
                        _DEV_OFFLOAD_SESSION_CACHE[cache_key] = (
                            offload_sig,
                            (final_sound_length, final_sound_checksum),
                        )
                else:
                    staged = esp32_transport.stage_audio_offload(
                        target_slot,
                        program.sound_descriptors,
                        sample_rate=program.sound_sample_rate,
                    )
                    final_sound_length = int(staged["sound_length"])
                    final_sound_checksum = int(staged["sound_checksum"]) & 0xFFFFFF

            elif target_slot == DEV_SLOT and program.sound_length:
                # Area 0 (control program) and Area 1 (image) use standard _transfer_area
                self._transfer_area(0, target_slot, program.control_program, program.control_program_length)
                if program.image_length:
                    self._transfer_area(1, target_slot, program.image_area, program.image_length)

                sound_checksum_val = program.sound_checksum if program.sound_length else 0
                cache_key = id(self._transport)
                cached_sig = _DEV_SOUND_SESSION_CACHE.get(cache_key)
                current_sig = (sound_checksum_val, program.sound_length)

                if not force_sound_reload and cached_sig == current_sig:
                    sound_skipped = True
                else:
                    # Invalidate until transfer completes cleanly
                    _DEV_SOUND_SESSION_CACHE.pop(cache_key, None)

                    # Development sound upload protocol ('ME' / 0x4D, 0x45)
                    padded_length = (
                        (program.sound_length + PROGRAM_CHUNK_SIZE - 1) // PROGRAM_CHUNK_SIZE
                    ) * PROGRAM_CHUNK_SIZE
                    sound_byte_sum = sum(program.sound_area[: program.sound_length]) & 0xFFFFFFFF
                    self._send_acknowledged(
                        self._packet(0x4D, 0x45, b"\x00"),
                        "Development sound upload setup",
                    )
                    for offset in range(0, padded_length, PROGRAM_CHUNK_SIZE):
                        self._transport.send_report(
                            self._packet(0x4D, 0x45, b"\x01" + offset.to_bytes(3, "big"))
                        )
                        for report_offset in range(0, PROGRAM_CHUNK_SIZE, REPORT_SIZE):
                            report = program.sound_area[
                                offset + report_offset : offset + report_offset + REPORT_SIZE
                            ]
                            if report_offset == PROGRAM_CHUNK_SIZE - REPORT_SIZE:
                                self._send_acknowledged(
                                    report, f"Development sound data at {offset}"
                                )
                            else:
                                self._transport.send_report(report)

                    self._send_acknowledged(
                        self._packet(
                            0x4D,
                            0x45,
                            b"\x02"
                            + program.sound_length.to_bytes(3, "big")
                            + sound_byte_sum.to_bytes(4, "big"),
                        ),
                        "Development sound upload finalize",
                    )
                    _DEV_SOUND_SESSION_CACHE[cache_key] = current_sig
            else:
                areas = (
                    (0, program.control_program, program.control_program_length),
                    (1, program.image_area, program.image_length),
                    (2, program.sound_area, program.sound_length),
                )
                for area, data, usable_length in areas:
                    if usable_length:
                        self._transfer_area(area, target_slot, data, usable_length)

            finalize_payload = bytes((3, target_slot))

            finalize_payload += self._checksum24(program.control_program).to_bytes(3, "big")

            finalize_payload += self._checksum24(program.image_area).to_bytes(3, "big")

            finalize_payload += final_sound_checksum.to_bytes(3, "big")

            finalize_payload += final_sound_length.to_bytes(3, "big")

            self._send_acknowledged(
                self._packet(0x4D, 0x44, finalize_payload),

                f"Program download finalize for slot {target_slot}",

            )

            if target_slot == DEV_SLOT:
                return UploadResult(DEV_SLOT, program.name, verified=True, sound_skipped=sound_skipped)

            if os.environ.get("KNEXFLOW_DISABLE_PHYSICAL_HID") != "1":
                time.sleep(0.150)
            metadata = self._send_acknowledged(
                self._packet(0x4D, 0x41, bytes((target_slot,))),

                f"Program slot {target_slot} verification",

            )

            if len(metadata) < 3 or metadata[2] == 0:
                raise OSError(f"Controller did not confirm a program in slot {target_slot}.")

            return UploadResult(target_slot, program.name, verified=True, sound_skipped=False)

        except BaseException as error:
            primary_error = error
            if target_slot == DEV_SLOT:
                clear_dev_sound_cache(self._transport)

            raise

        finally:
            if telemetry_disabled:
                try:
                    self._transport.send_report(self._packet(0x49, 0x42, b"\x01"))

                except Exception as restore_error:
                    if primary_error is None:
                        raise

                    raise RuntimeError(
                        f"Upload failed ({primary_error}); telemetry could not be restored "

                        f"({restore_error})."

                    ) from primary_error

    def upload_dev(
        self,
        program: CompiledProgram,
        *,
        force_sound_reload: bool = False,
        audio_offload: bool = True,
    ) -> UploadResult:
        """Upload a program directly to the volatile development/debug slot (Slot 255)."""
        return self.upload_to_slot(
            DEV_SLOT,
            program,
            force_sound_reload=force_sound_reload,
            audio_offload=audio_offload,
        )


class DemuxedTransport:
    """Thread-safe transport wrapper demultiplexing command responses from telemetry streams."""

    def __init__(self, transport: ReportTransport) -> None:
        self._transport = transport
        self._cmd_queue: queue.Queue[bytes] = queue.Queue()
        self._telemetry_callbacks: list[Callable[[bytes], None]] = []
        self._running = False
        self._reader_thread: threading.Thread | None = None

    def start(self) -> None:
        """Start the background report demultiplexer thread."""
        if self._running:
            return
        self._running = True
        self._reader_thread = threading.Thread(target=self._reader_loop, daemon=True)
        self._reader_thread.start()

    def stop(self) -> None:
        """Stop the background report demultiplexer thread."""
        self._running = False
        if self._reader_thread:
            self._reader_thread.join(timeout=0.5)
            self._reader_thread = None

    def add_telemetry_callback(self, callback: Callable[[bytes], None]) -> None:
        """Register a callback for incoming 0xFF telemetry packets."""
        if callback not in self._telemetry_callbacks:
            self._telemetry_callbacks.append(callback)

    def remove_telemetry_callback(self, callback: Callable[[bytes], None]) -> None:
        """Remove a previously registered telemetry callback."""
        if callback in self._telemetry_callbacks:
            self._telemetry_callbacks.remove(callback)

    def send_report(self, report: bytes) -> None:
        """Transmit an HID report to the controller."""
        self._transport.send_report(report)

    def receive_report(self, timeout_ms: int = 500) -> bytes | None:
        """Receive the next command response report, blocking up to timeout_ms."""
        try:
            return self._cmd_queue.get(timeout=max(0.001, timeout_ms / 1000.0))
        except queue.Empty:
            return None

    def _reader_loop(self) -> None:
        while self._running:
            try:
                report = self._transport.receive_report(timeout_ms=50)
            except Exception:
                break
            if report is None:
                continue
            if len(report) >= 2 and report[0] == 0xFF and report[1] in (0, 1, 2, 3):
                for cb in self._telemetry_callbacks:
                    try:
                        cb(report)
                    except Exception:
                        pass
            else:
                self._cmd_queue.put(report)

    def close(self) -> None:
        """Stop demultiplexer and close underlying transport."""
        clear_dev_sound_cache(self)
        self.stop()
        if hasattr(self._transport, "close"):
            self._transport.close()


