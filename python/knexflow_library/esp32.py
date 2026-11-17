"""ESP32-S3 Serial & Wi-Fi TCP Bridge Transport for K'NEX Flow (Milestone 49).

Implements the host-side `ReportTransport` protocol over:
  1. USB-UART Serial (`Esp32SerialTransport`, e.g. COM3 CH343 on ESP32-S3-N16R8)
  2. Wi-Fi TCP Socket (`Esp32TcpTransport`, port 3333)

Hardware Constraints Enforced:
  - Serial Signal Policy: DTR and RTS are kept de-asserted (`dtr=False, rts=False`)
    when opening the serial port to prevent ESP32 auto-program transistor resets.
  - Connection Holdoff: Waits >= 2.5s (`ESP32_BOOT_HOLDOFF_SEC`) after opening a
    physical bridge connection before issuing handshake or HID commands.
"""

from __future__ import annotations

import json
import queue
import re
import socket
import threading
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Callable

from .transport import REPORT_SIZE

ESP32_DEFAULT_BAUD = 115200
ESP32_DEFAULT_TCP_PORT = 3333
ESP32_BOOT_HOLDOFF_SEC = 2.5
KNEX_BLE_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
KNEX_BLE_CHAR_TX_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e"
KNEX_BLE_CHAR_RX_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"
ESP32_DEFAULT_BLE_CHUNK_SIZE = 180

# Common USB-UART / Native USB VIDs for ESP32-S3 DevKitC-1 boards
ESP32_KNOWN_VIDS: frozenset[int] = frozenset({
    0x1A86,  # WCH CH343 / CH340
    0x303A,  # Espressif Native USB / JTAG
    0x10C4,  # Silicon Labs CP210x
    0x0403,  # FTDI
})


@dataclass(frozen=True)
class Esp32PortInfo:
    """Metadata for a discovered ESP32-S3 serial bridge port."""

    device: str
    description: str
    hwid: str = ""
    vid: int | None = None
    pid: int | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "device": self.device,
            "description": self.description,
            "hwid": self.hwid,
            "vid": self.vid,
            "pid": self.pid,
        }


def discover_esp32_ports(include_all: bool = False) -> list[Esp32PortInfo]:
    """List serial ports matching known ESP32-S3 USB-UART bridges."""
    try:
        import serial.tools.list_ports as list_ports
    except ImportError as exc:
        raise RuntimeError(
            "ESP32 serial discovery requires 'pyserial'. Install with: pip install pyserial"
        ) from exc

    results: list[Esp32PortInfo] = []
    for port in list_ports.comports():
        vid = getattr(port, "vid", None)
        pid = getattr(port, "pid", None)
        desc = getattr(port, "description", "") or ""
        if include_all or (vid in ESP32_KNOWN_VIDS) or ("ESP32" in desc.upper()) or ("CH343" in desc.upper()):
            results.append(
                Esp32PortInfo(
                    device=port.device,
                    description=desc,
                    hwid=getattr(port, "hwid", "") or "",
                    vid=vid,
                    pid=pid,
                )
            )
    return results


def encode_tx_line(report: bytes) -> bytes:
    """Format a 64-byte HID report as a `TX <hex>\\n` bridge command."""
    if len(report) != REPORT_SIZE:
        raise ValueError(f"Expected {REPORT_SIZE}-byte HID report, got {len(report)} bytes.")
    return f"TX {report.hex()}\n".encode("ascii")


def decode_rx_line(line: str) -> bytes | None:
    """Parse an `RX <128-hex-chars>` line into a 64-byte HID report, or None."""
    text = line.strip()
    if not text.upper().startswith("RX "):
        return None
    hex_part = text[3:].strip()
    if len(hex_part) != REPORT_SIZE * 2:
        return None
    try:
        data = bytes.fromhex(hex_part)
    except ValueError:
        return None
    return data if len(data) == REPORT_SIZE else None


_OFFLOAD_WAVEFORM_CODES: dict[str, str] = {
    "square": "q",
    "sine": "s",
    "sawtooth": "w",
    "triangle": "t",
    "noise": "n",
}


def format_audio_offload_spec(desc: dict[str, Any]) -> str | None:
    """Format a single sound descriptor dict into an ESP32 `AUDIO_STAGE` spec token."""
    if not isinstance(desc, dict) or desc.get("offloadable") is False:
        return None
    dtype = desc.get("type")
    if dtype == "melody":
        raw_name = desc.get("preset") or desc.get("name")
        if not raw_name:
            return None
        clean = re.sub(r"[^a-zA-Z0-9_]", "", str(raw_name)).lower()
        return f"M:{clean}" if clean else None
    if dtype in ("note", "tone"):
        freq = desc.get("freq") if desc.get("freq") is not None else desc.get("freq_hz")
        if freq is None:
            return None
        if desc.get("durationMs") is not None:
            dur_ms = max(1, round(float(desc["durationMs"])))
        elif desc.get("duration_ms") is not None:
            dur_ms = max(1, round(float(desc["duration_ms"])))
        elif desc.get("durationSec") is not None:
            dur_ms = max(1, round(float(desc["durationSec"]) * 1000))
        elif desc.get("duration_sec") is not None:
            dur_ms = max(1, round(float(desc["duration_sec"]) * 1000))
        else:
            dur_ms = 500
        return f"N:{max(0, round(float(freq) * 100))}:{dur_ms}"
    if dtype in ("synth", "sweep"):
        sf = desc.get("startFreq") if desc.get("startFreq") is not None else desc.get("start_hz")
        ef = desc.get("endFreq") if desc.get("endFreq") is not None else desc.get("end_hz")
        if sf is None or ef is None:
            return None
        if desc.get("durationMs") is not None:
            dur_ms = max(1, round(float(desc["durationMs"])))
        elif desc.get("duration_ms") is not None:
            dur_ms = max(1, round(float(desc["duration_ms"])))
        elif desc.get("durationSec") is not None:
            dur_ms = max(1, round(float(desc["durationSec"]) * 1000))
        elif desc.get("duration_sec") is not None:
            dur_ms = max(1, round(float(desc["duration_sec"]) * 1000))
        else:
            dur_ms = 250
        wf_code = _OFFLOAD_WAVEFORM_CODES.get(str(desc.get("waveform", "square")).strip().lower(), "q")
        return f"S:{max(0, round(float(sf) * 100))}:{max(0, round(float(ef) * 100))}:{dur_ms}:{wf_code}"
    if dtype == "pairs":
        notes = desc.get("notes")
        if isinstance(notes, (list, tuple)) and len(notes) > 0:
            parts = [f"{max(0, round(float(f)))},{max(1, round(float(d)))}" for f, d in notes]
            return "P:" + ";".join(parts)
        pairs = desc.get("pairs")
        if isinstance(pairs, (list, tuple)) and len(pairs) > 0:
            parts = [f"{max(0, round(float(f)))},{max(1, round(float(d) * 1000))}" for f, d in pairs]
            return "P:" + ";".join(parts)
        return None
    return None


def can_offload_audio_descriptors(descriptors: Sequence[dict[str, Any]] | None) -> bool:
    """Return True iff descriptors is non-empty and every entry is offloadable to ESP32-S3."""
    if not descriptors:
        return False
    return all(format_audio_offload_spec(d) is not None for d in descriptors)


class _LineBridgeBase:
    """Shared hex-line protocol implementation for Serial and TCP ESP32 transports."""

    def __init__(self, boot_holdoff_sec: float = ESP32_BOOT_HOLDOFF_SEC) -> None:
        self._rx_queue: queue.Queue[bytes] = queue.Queue()
        self._ctrl_queue: queue.Queue[str] = queue.Queue()
        self._write_lock = threading.Lock()
        self._closed = False
        self._stop_event = threading.Event()
        self._hid_ready = False
        self._events: list[str] = []

        if boot_holdoff_sec > 0:
            time.sleep(boot_holdoff_sec)

    def _write_raw(self, payload: bytes) -> None:
        raise NotImplementedError

    def _read_line_raw(self) -> str | None:
        raise NotImplementedError

    def _close_raw(self) -> None:
        raise NotImplementedError

    def _start_reader(self) -> None:
        self._reader_thread = threading.Thread(
            target=self._reader_loop,
            name="knex-esp32-reader",
            daemon=True,
        )
        self._reader_thread.start()

    def _reader_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                line = self._read_line_raw()
            except Exception:
                break
            if not line:
                continue
            self._handle_incoming_line(line)

    def _handle_incoming_line(self, line: str) -> None:
        stripped = line.strip()
        if not stripped:
            return
        report = decode_rx_line(stripped)
        if report is not None:
            self._rx_queue.put(report)
            return
        if stripped.startswith("HID READY"):
            self._hid_ready = True
            self._events.append(stripped)
            return
        if stripped.startswith("HID DISCONNECTED"):
            self._hid_ready = False
            self._events.append(stripped)
            return
        if stripped == "KNEXFLOW_BRIDGE READY":
            self._events.append(stripped)
            return
        self._ctrl_queue.put(stripped)

    def _send_command(
        self,
        cmd: str,
        timeout_sec: float = 1.5,
        predicate: Callable[[str], bool] | None = None,
    ) -> str:
        if self._closed:
            raise OSError("ESP32 bridge transport is closed.")
        # Drain stale control replies
        while not self._ctrl_queue.empty():
            try:
                self._ctrl_queue.get_nowait()
            except queue.Empty:
                break
        with self._write_lock:
            self._write_raw((cmd.rstrip("\r\n") + "\n").encode("ascii"))
        deadline = time.monotonic() + timeout_sec
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError(f"ESP32 bridge timed out waiting for reply to '{cmd}'.")
            try:
                reply = self._ctrl_queue.get(timeout=remaining)
            except queue.Empty as exc:
                raise TimeoutError(f"ESP32 bridge timed out waiting for reply to '{cmd}'.") from exc
            if predicate is None or predicate(reply):
                return reply

    def ping(self, timeout_sec: float = 1.5) -> bool:
        """Verify bridge responsiveness via `PING` -> `PONG`."""
        reply = self._send_command(
            "PING",
            timeout_sec=timeout_sec,
            predicate=lambda r: r.strip() == "PONG" or r.startswith("ERR "),
        )
        return reply.strip() == "PONG"

    def get_status(self, timeout_sec: float = 1.5) -> dict[str, Any]:
        """Query ESP32-S3 bridge and USB-OTG HID status JSON."""
        reply = self._send_command(
            "STATUS",
            timeout_sec=timeout_sec,
            predicate=lambda r: r.startswith("STATUS ") or r.startswith("ERR "),
        )
        if not reply.startswith("STATUS "):
            raise OSError(f"Unexpected STATUS reply from ESP32: {reply}")
        data = json.loads(reply[7:].strip())
        self._hid_ready = bool(data.get("hid_ready", False))
        return data

    def configure_wifi(self, ssid: str, password: str, timeout_sec: float = 10.0) -> str:
        """Connect the ESP32-S3 bridge to Wi-Fi STA and start TCP port 3333."""
        reply = self._send_command(f"WIFI {ssid} {password}", timeout_sec=timeout_sec)
        if not reply.startswith("OK"):
            raise OSError(f"ESP32 Wi-Fi configuration failed: {reply}")
        return reply[3:].strip()

    def stage_audio_offload(
        self,
        slot: int,
        descriptors: Sequence[dict[str, Any]],
        sample_rate: int = 8000,
        timeout_sec: float = 45.0,
    ) -> dict[str, int]:
        """Offload audio synthesis & ISD2130 encoding to the ESP32-S3 via `AUDIO_STAGE`."""
        slot_num = int(slot)
        if slot_num != 255 and not (0 <= slot_num <= 9):
            raise ValueError("ESP32 audio offload slot must be 0..9 or 255.")
        specs: list[str] = []
        for desc in descriptors:
            spec = format_audio_offload_spec(desc)
            if spec is None:
                raise ValueError("Audio descriptors cannot be offloaded to ESP32-S3.")
            specs.append(spec)
        if not specs:
            raise ValueError("Audio descriptors cannot be empty.")
        spec_str = "|".join(specs)
        rate = int(sample_rate) if sample_rate else 8000
        reply = self._send_command(
            f"AUDIO_STAGE {slot_num} {rate} {spec_str}",
            timeout_sec=timeout_sec,
            predicate=lambda r: r.startswith("OK ") or r.startswith("ERR "),
        )
        if reply.startswith("ERR "):
            raise OSError(f"ESP32 audio offload failed: {reply[4:].strip()}")
        match = re.match(r"^OK\s+(\d+)\s+(\d+)$", reply.strip())
        if not match:
            raise OSError(f"Unexpected AUDIO_STAGE reply: {reply}")
        return {
            "slot": slot_num,
            "sound_length": int(match.group(1)),
            "sound_checksum": int(match.group(2)) & 0xFFFFFF,
        }

    def send_report(self, report: bytes) -> None:
        """Send a 64-byte K'NEX HID OUT report through the ESP32 USB Host bridge."""
        if self._closed:
            raise OSError("ESP32 bridge transport is closed.")
        line = encode_tx_line(report)
        with self._write_lock:
            self._write_raw(line)
        try:
            reply = self._ctrl_queue.get(timeout=1.5)
        except queue.Empty as exc:
            raise TimeoutError("ESP32 bridge timed out waiting for TX acknowledgment.") from exc
        if reply.startswith("ERR "):
            raise OSError(f"ESP32 HID transmit error: {reply[4:]}")

    def receive_report(self, timeout_ms: int = 1000) -> bytes | None:
        """Receive the next 64-byte K'NEX HID IN report from the queue."""
        try:
            return self._rx_queue.get(timeout=max(0.001, timeout_ms / 1000.0))
        except queue.Empty:
            return None

    def close(self) -> None:
        """Stop the reader thread and close the underlying connection."""
        if self._closed:
            return
        self._closed = True
        self._stop_event.set()
        try:
            self._close_raw()
        except Exception:
            pass

    def __enter__(self) -> _LineBridgeBase:
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.close()


class Esp32SerialTransport(_LineBridgeBase):
    """USB-UART Serial `ReportTransport` to an ESP32-S3-N16R8 bridge."""

    def __init__(
        self,
        port: str,
        baudrate: int = ESP32_DEFAULT_BAUD,
        *,
        boot_holdoff_sec: float = ESP32_BOOT_HOLDOFF_SEC,
        serial_factory: Callable[..., Any] | None = None,
    ) -> None:
        if serial_factory is None:
            try:
                import serial
            except ImportError as exc:
                raise RuntimeError(
                    "Esp32SerialTransport requires 'pyserial'. Install with: pip install pyserial"
                ) from exc
            serial_factory = serial.Serial

        self.port = port
        self.baudrate = baudrate
        # Serial Signal Policy: Keep DTR and RTS de-asserted to avoid auto-reset loops
        self._serial = serial_factory(
            port=port,
            baudrate=baudrate,
            timeout=0.05,
            dsrdtr=False,
            rtscts=False,
        )
        try:
            self._serial.dtr = False
            self._serial.rts = False
        except Exception:
            pass

        super().__init__(boot_holdoff_sec=boot_holdoff_sec)
        if hasattr(self._serial, "reset_input_buffer"):
            try:
                self._serial.reset_input_buffer()
            except Exception:
                pass
        self._start_reader()

    def _write_raw(self, payload: bytes) -> None:
        self._serial.write(payload)
        if hasattr(self._serial, "flush"):
            self._serial.flush()

    def _read_line_raw(self) -> str | None:
        raw = self._serial.readline()
        if not raw:
            return None
        if isinstance(raw, (bytes, bytearray)):
            return raw.decode("utf-8", errors="replace")
        return str(raw)

    def _close_raw(self) -> None:
        self._serial.close()


class Esp32TcpTransport(_LineBridgeBase):
    """Wi-Fi TCP socket `ReportTransport` to an ESP32-S3-N16R8 bridge."""

    def __init__(
        self,
        host: str,
        port: int = ESP32_DEFAULT_TCP_PORT,
        *,
        boot_holdoff_sec: float = 0.0,
        connect_timeout: float = 3.0,
        socket_factory: Callable[[], socket.socket] | None = None,
    ) -> None:
        self.host = host
        self.port = port
        sock = socket_factory() if socket_factory is not None else socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(connect_timeout)
        sock.connect((host, port))
        sock.settimeout(0.1)
        self._sock = sock
        self._file = sock.makefile("r", encoding="utf-8", errors="replace")
        super().__init__(boot_holdoff_sec=boot_holdoff_sec)
        self._start_reader()

    def _write_raw(self, payload: bytes) -> None:
        self._sock.sendall(payload)

    def _read_line_raw(self) -> str | None:
        try:
            line = self._file.readline()
            return line if line else None
        except TimeoutError:
            return None
        except socket.timeout:
            return None

    def _close_raw(self) -> None:
        try:
            self._file.close()
        finally:
            self._sock.close()


@dataclass(frozen=True)
class Esp32BleDeviceInfo:
    """Metadata for a discovered ESP32-S3 BLE GATT bridge."""

    name: str
    address: str
    rssi: int | None = None
    service_uuids: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "address": self.address,
            "rssi": self.rssi,
            "service_uuids": list(self.service_uuids),
        }


def _run_coro_sync(coro: Any) -> Any:
    """Execute an asyncio coroutine synchronously, even if a loop is active in this thread."""
    import asyncio
    import inspect

    if not inspect.isawaitable(coro):
        return coro

    # Fast-path for simple coroutines (e.g. unit test mocks) that complete without awaiting I/O.
    if inspect.iscoroutine(coro):
        try:
            first_yielded = coro.send(None)
        except StopIteration as done:
            return done.value

        async def _resume() -> Any:
            val = await first_yielded
            while True:
                try:
                    nxt = coro.send(val)
                except StopIteration as done:
                    return done.value
                val = await nxt

        coro = _resume()

    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)

    result_box: list[Any] = []
    error_box: list[BaseException] = []

    def _runner() -> None:
        try:
            result_box.append(asyncio.run(coro))
        except BaseException as exc:
            error_box.append(exc)

    t = threading.Thread(target=_runner, daemon=True)
    t.start()
    t.join()
    if error_box:
        raise error_box[0]
    return result_box[0]


def discover_esp32_ble_devices(
    timeout_sec: float = 4.0,
    scanner_cls: Any = None,
) -> list[Esp32BleDeviceInfo]:
    """Scan for ESP32-S3 KNEXFlow BLE GATT bridges using bleak."""
    if scanner_cls is None:
        try:
            from bleak import BleakScanner
        except ImportError as exc:
            raise RuntimeError(
                "ESP32 BLE discovery requires 'bleak'. Install with: pip install bleak"
            ) from exc
        scanner_cls = BleakScanner

    async def _scan() -> Any:
        try:
            return await scanner_cls.discover(timeout=timeout_sec, return_adv=True)
        except TypeError:
            return await scanner_cls.discover(timeout=timeout_sec)

    raw = _run_coro_sync(_scan())
    items: list[tuple[Any, Any]] = []
    if isinstance(raw, dict):
        items = list(raw.values())
    else:
        items = [(dev, None) for dev in (raw or [])]

    results: list[Esp32BleDeviceInfo] = []
    target_uuid = KNEX_BLE_SERVICE_UUID.lower()
    for dev, adv in items:
        name = (getattr(dev, "name", None) or getattr(adv, "local_name", None) or "")
        address = str(getattr(dev, "address", "") or "")
        uuids_raw = (
            getattr(adv, "service_uuids", None)
            or getattr(dev, "metadata", {}).get("uuids", [])
            or []
        )
        uuids = tuple(str(u).lower() for u in uuids_raw)
        rssi = getattr(adv, "rssi", None) if adv is not None else getattr(dev, "rssi", None)
        if (
            target_uuid in uuids
            or name.upper().startswith("KNEXFLOW")
            or "KNEX" in name.upper()
        ):
            results.append(
                Esp32BleDeviceInfo(
                    name=name,
                    address=address,
                    rssi=rssi,
                    service_uuids=uuids,
                )
            )
    return results


class Esp32BleTransport(_LineBridgeBase):
    """BLE GATT NUS `ReportTransport` to an ESP32-S3-N16R8 bridge via bleak."""

    def __init__(
        self,
        address_or_name: str,
        *,
        boot_holdoff_sec: float = 0.0,
        connect_timeout: float = 10.0,
        chunk_size: int = ESP32_DEFAULT_BLE_CHUNK_SIZE,
        ble_adapter: Any | None = None,
        client_cls: Any | None = None,
        scanner_cls: Any | None = None,
    ) -> None:
        self.address_or_name = address_or_name
        self.chunk_size = max(20, int(chunk_size))
        self._ble_adapter = ble_adapter
        self._rx_line_buf = ""
        self._rx_buf_lock = threading.Lock()
        self._loop: Any = None
        self._loop_thread: threading.Thread | None = None
        self._bleak_client: Any = None

        super().__init__(boot_holdoff_sec=boot_holdoff_sec)

        if ble_adapter is not None:
            ble_adapter.connect(address_or_name, on_notify=self._on_ble_notify)
            return

        if client_cls is None:
            try:
                from bleak import BleakClient, BleakScanner
            except ImportError as exc:
                raise RuntimeError(
                    "Esp32BleTransport requires 'bleak'. Install with: pip install bleak"
                ) from exc
            client_cls = BleakClient
            if scanner_cls is None:
                scanner_cls = BleakScanner

        import asyncio

        loop_ready = threading.Event()

        def _loop_main() -> None:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
            self._loop = loop
            loop_ready.set()
            try:
                loop.run_forever()
            finally:
                loop.close()

        self._loop_thread = threading.Thread(
            target=_loop_main,
            name="knex-esp32-ble-loop",
            daemon=True,
        )
        self._loop_thread.start()
        loop_ready.wait(timeout=2.0)

        async def _connect_async() -> None:
            target: Any = address_or_name
            if scanner_cls is not None and ":" not in address_or_name and "-" not in address_or_name:
                found = await scanner_cls.find_device_by_name(address_or_name, timeout=connect_timeout)
                if found is not None:
                    target = found
            client = client_cls(target, timeout=connect_timeout)
            await client.connect()
            await client.start_notify(KNEX_BLE_CHAR_RX_UUID, self._on_ble_notify)
            self._bleak_client = client

        fut = asyncio.run_coroutine_threadsafe(_connect_async(), self._loop)
        fut.result(timeout=connect_timeout + 3.0)

    def _on_ble_notify(self, _sender: Any, data: bytes | bytearray) -> None:
        text = bytes(data).decode("utf-8", errors="replace")
        lines: list[str] = []
        with self._rx_buf_lock:
            self._rx_line_buf += text
            while "\n" in self._rx_line_buf:
                line, self._rx_line_buf = self._rx_line_buf.split("\n", 1)
                lines.append(line)
        for line in lines:
            self._handle_incoming_line(line)

    def _write_raw(self, payload: bytes) -> None:
        if self._ble_adapter is not None:
            for offset in range(0, len(payload), self.chunk_size):
                self._ble_adapter.write(payload[offset : offset + self.chunk_size])
            return

        if self._loop is None or self._bleak_client is None:
            raise OSError("ESP32 BLE transport is not connected.")

        import asyncio

        async def _write_async() -> None:
            for offset in range(0, len(payload), self.chunk_size):
                chunk = payload[offset : offset + self.chunk_size]
                await self._bleak_client.write_gatt_char(
                    KNEX_BLE_CHAR_TX_UUID,
                    chunk,
                    response=False,
                )

        fut = asyncio.run_coroutine_threadsafe(_write_async(), self._loop)
        fut.result(timeout=3.0)

    def _read_line_raw(self) -> str | None:
        return None

    def _close_raw(self) -> None:
        if self._ble_adapter is not None:
            self._ble_adapter.disconnect()
            return

        if self._loop is not None:
            import asyncio

            async def _disconnect_async() -> None:
                if self._bleak_client is not None:
                    try:
                        await self._bleak_client.stop_notify(KNEX_BLE_CHAR_RX_UUID)
                    except Exception:
                        pass
                    try:
                        await self._bleak_client.disconnect()
                    except Exception:
                        pass
                    self._bleak_client = None

            try:
                fut = asyncio.run_coroutine_threadsafe(_disconnect_async(), self._loop)
                fut.result(timeout=3.0)
            except Exception:
                pass
            try:
                self._loop.call_soon_threadsafe(self._loop.stop)
            except Exception:
                pass


def find_platformio_cli() -> str | None:
    """Locate PlatformIO CLI (`pio` or `platformio`) on PATH or user install dirs."""
    import os
    import shutil
    from pathlib import Path

    for candidate in ("pio", "pio.exe", "platformio", "platformio.exe"):
        found = shutil.which(candidate)
        if found:
            return found

    home = Path.home()
    extra_bins = [
        home / ".platformio" / "penv" / "Scripts" / "pio.exe",
        home / ".platformio" / "penv" / "bin" / "pio",
    ]
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        extra_bins.append(Path(local_app_data) / "Programs" / "Python" / "Python312" / "Scripts" / "pio.exe")
    for p in extra_bins:
        try:
            if p.is_file():
                return str(p)
        except OSError:
            continue
    return None


def find_arduino_esp32_tool(tool_name: str) -> str | None:
    """Locate an ESP32 CLI tool (e.g. mklittlefs, esptool) in PlatformIO packages, PATH, or Arduino15."""
    import os
    import shutil
    from pathlib import Path

    for candidate in (tool_name, f"{tool_name}.exe"):
        found = shutil.which(candidate)
        if found:
            return found

    home = Path.home()
    pio_pkg_dirs = [
        Path(os.environ["PLATFORMIO_CORE_DIR"]) / "packages"
        if os.environ.get("PLATFORMIO_CORE_DIR")
        else home / ".platformio" / "packages",
        home / ".platformio" / "packages",
    ]
    for pkg_root in pio_pkg_dirs:
        try:
            if not pkg_root.is_dir():
                continue
            pkg_dirs = sorted(pkg_root.glob(f"tool-{tool_name}*"), reverse=True)
        except OSError:
            continue
        for pkg_dir in pkg_dirs:
            for exe_name in (f"{tool_name}.exe", tool_name, f"{tool_name}.py"):
                cand = pkg_dir / exe_name
                try:
                    if cand.is_file():
                        return str(cand)
                except OSError:
                    continue

    search_roots = []
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        search_roots.append(Path(local_app_data) / "Arduino15" / "packages" / "esp32" / "tools" / tool_name)
    search_roots.extend([
        home / "AppData" / "Local" / "Arduino15" / "packages" / "esp32" / "tools" / tool_name,
        home / ".arduino15" / "packages" / "esp32" / "tools" / tool_name,
        home / "Library" / "Arduino15" / "packages" / "esp32" / "tools" / tool_name,
    ])

    for root in search_roots:
        try:
            if not root.is_dir():
                continue
            for exe_name in (f"{tool_name}.exe", tool_name):
                matches = sorted(root.glob(f"*/{exe_name}"), reverse=True)
                if matches:
                    return str(matches[0])
        except OSError:
            continue
    return None


def build_firmware_platformio(
    *,
    repo_root: str | object | None = None,
    environment: str = "esp32-s3-n16r8",
    upload: bool = False,
    port: str | None = None,
    pio_path: str | object | None = None,
    runner: Callable[..., Any] | None = None,
) -> dict[str, Any]:
    """Compile (and optionally upload) ESP32-S3-N16R8 bridge firmware via PlatformIO."""
    import subprocess
    from pathlib import Path

    root = Path(repo_root) if repo_root is not None else Path(__file__).resolve().parents[2]
    fw_dir = root / "firmware" / "esp32_knex_bridge"
    ini_path = fw_dir / "platformio.ini"
    if not ini_path.is_file():
        raise FileNotFoundError(f"PlatformIO config not found: {ini_path}")

    pio_bin = str(pio_path) if pio_path is not None else find_platformio_cli()
    if not pio_bin:
        raise RuntimeError("PlatformIO CLI ('pio') not found on PATH. Install with: pip install platformio")

    if upload and not port:
        raise ValueError("Serial --port is required when upload=True.")

    cmd = [pio_bin, "run", "-d", str(fw_dir), "-e", environment]
    if upload:
        cmd.extend(["-t", "upload", "--upload-port", str(port)])

    run_fn = runner if runner is not None else subprocess.run
    run_fn(cmd, check=True)

    firmware_bin = fw_dir / ".pio" / "build" / environment / "firmware.bin"
    return {
        "firmware_dir": str(fw_dir),
        "environment": environment,
        "pio": pio_bin,
        "firmware_bin": str(firmware_bin),
        "uploaded": bool(upload),
        "port": port,
    }


def build_littlefs_partition(
    *,
    repo_root: str | object | None = None,
    output_bin: str | object | None = None,
    partition_size: int = 0x200000,
    block_size: int = 4096,
    page_size: int = 256,
    flash_offset: int = 0x610000,
    mklittlefs_path: str | object | None = None,
    esptool_path: str | object | None = None,
    flash: bool = False,
    port: str | None = None,
    runner: Callable[..., Any] | None = None,
) -> dict[str, Any]:
    """Package Web Studio assets and build (optionally flash) the ESP32 LittleFS partition."""
    import subprocess
    import sys
    from pathlib import Path

    root = Path(repo_root) if repo_root is not None else Path(__file__).resolve().parents[2]
    fw_dir = root / "firmware" / "esp32_knex_bridge"
    data_dir = fw_dir / "data"
    bin_path = Path(output_bin) if output_bin is not None else (fw_dir / "build" / "littlefs.bin")
    bin_path.parent.mkdir(parents=True, exist_ok=True)

    run_fn = runner if runner is not None else subprocess.run

    build_script = root / "tools" / "build_esp32_web_fs.py"
    if not build_script.is_file():
        raise FileNotFoundError(f"Asset packager script not found: {build_script}")

    run_fn([sys.executable, str(build_script), "--output-dir", str(fw_dir)], check=True)

    mklittlefs_bin = str(mklittlefs_path) if mklittlefs_path is not None else find_arduino_esp32_tool("mklittlefs")
    if not mklittlefs_bin:
        raise RuntimeError(
            "mklittlefs binary not found on PATH or in PlatformIO/Arduino15 packages."
        )

    run_fn(
        [
            mklittlefs_bin,
            "-c",
            str(data_dir),
            "-b",
            str(block_size),
            "-p",
            str(page_size),
            "-s",
            str(partition_size),
            str(bin_path),
        ],
        check=True,
    )

    flashed = False
    if flash:
        if not port:
            raise ValueError("Serial --port is required when flash=True.")
        esptool_bin = str(esptool_path) if esptool_path is not None else find_arduino_esp32_tool("esptool")
        if esptool_bin and esptool_bin.lower().endswith(".py"):
            flash_cmd = [sys.executable, esptool_bin]
        elif esptool_bin:
            flash_cmd = [esptool_bin]
        else:
            flash_cmd = [sys.executable, "-m", "esptool"]
        flash_cmd.extend([
            "--chip",
            "esp32s3",
            "--port",
            str(port),
            "--baud",
            "460800",
            "write_flash",
            hex(flash_offset),
            str(bin_path),
        ])
        run_fn(flash_cmd, check=True)
        flashed = True

    return {
        "firmware_dir": str(fw_dir),
        "data_dir": str(data_dir),
        "image_path": str(bin_path),
        "partition_size": partition_size,
        "flash_offset": hex(flash_offset),
        "mklittlefs": mklittlefs_bin,
        "flashed": flashed,
        "port": port,
    }
