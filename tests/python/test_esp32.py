"""Automated tests for ESP32-S3 Serial & TCP Bridge Transport (Milestone 49)."""

from __future__ import annotations

import queue
import sys
import types
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))

from knexflow_library.esp32 import (  # noqa: E402
    ESP32_BOOT_HOLDOFF_SEC,
    ESP32_DEFAULT_TCP_PORT,
    KNEX_BLE_CHAR_RX_UUID,
    KNEX_BLE_CHAR_TX_UUID,
    KNEX_BLE_SERVICE_UUID,
    Esp32BleTransport,
    Esp32SerialTransport,
    Esp32TcpTransport,
    build_littlefs_partition,
    decode_rx_line,
    discover_esp32_ble_devices,
    discover_esp32_ports,
    encode_tx_line,
)
from knexflow_library.transport import REPORT_SIZE, _make_report  # noqa: E402


class _FakeSerial:
    def __init__(self, **kwargs: object) -> None:
        self.kwargs = kwargs
        self.dtr = True
        self.rts = True
        self.closed = False
        self.writes: list[bytes] = []
        self._rx_lines: queue.Queue[bytes] = queue.Queue()

    def write(self, data: bytes) -> int:
        self.writes.append(bytes(data))
        text = data.decode("ascii", errors="replace").strip()
        if text == "PING":
            self._rx_lines.put(b"PONG\n")
        elif text == "STATUS":
            self._rx_lines.put(
                b'STATUS {"board":"ESP32-S3-N16R8","hid_ready":true,"vid":10810,"pid":1000}\n'
            )
        elif text.startswith("TX "):
            self._rx_lines.put(b"OK\n")
        return len(data)

    def flush(self) -> None:
        pass

    def readline(self) -> bytes:
        if self.closed:
            return b""
        try:
            return self._rx_lines.get(timeout=0.02)
        except queue.Empty:
            return b""

    def close(self) -> None:
        self.closed = True


class _FakeSocketFile:
    def __init__(self, sock: _FakeSocket) -> None:
        self._sock = sock
        self.closed = False

    def readline(self) -> str:
        if self.closed or self._sock.closed:
            return ""
        try:
            return self._sock._rx_lines.get(timeout=0.02)
        except queue.Empty as exc:
            raise TimeoutError("timed out") from exc

    def close(self) -> None:
        self.closed = True


class _FakeSocket:
    def __init__(self) -> None:
        self.timeouts: list[float] = []
        self.connected_to: tuple[str, int] | None = None
        self.closed = False
        self.writes: list[bytes] = []
        self._rx_lines: queue.Queue[str] = queue.Queue()

    def settimeout(self, timeout: float) -> None:
        self.timeouts.append(timeout)

    def connect(self, address: tuple[str, int]) -> None:
        self.connected_to = address

    def makefile(self, mode: str, encoding: str = "utf-8", errors: str = "replace") -> _FakeSocketFile:
        return _FakeSocketFile(self)

    def sendall(self, data: bytes) -> None:
        self.writes.append(bytes(data))
        text = data.decode("ascii", errors="replace").strip()
        if text == "PING":
            self._rx_lines.put("PONG\n")
        elif text == "STATUS":
            self._rx_lines.put(
                'STATUS {"board":"ESP32-S3-N16R8","hid_ready":true,"sta_ip":"192.168.1.50"}\n'
            )
        elif text.startswith("TX "):
            self._rx_lines.put("OK\n")

    def close(self) -> None:
        self.closed = True


class Esp32BridgeTests(unittest.TestCase):
    def test_hex_line_framing_roundtrip(self) -> None:
        report = _make_report(0x49, 0x41)
        tx = encode_tx_line(report)
        self.assertTrue(tx.startswith(b"TX 4941"))
        self.assertTrue(tx.endswith(b"\n"))

        rx_line = f"RX {report.hex()}\n"
        decoded = decode_rx_line(rx_line)
        self.assertEqual(decoded, report)
        self.assertIsNone(decode_rx_line("RX invalid"))

    def test_serial_transport_disables_dtr_rts_and_bridges_reports(self) -> None:
        self.assertGreaterEqual(ESP32_BOOT_HOLDOFF_SEC, 2.5)
        created: list[_FakeSerial] = []

        def factory(**kwargs: object) -> _FakeSerial:
            ser = _FakeSerial(**kwargs)
            created.append(ser)
            return ser

        transport = Esp32SerialTransport("COM3", boot_holdoff_sec=0.0, serial_factory=factory)
        try:
            ser = created[0]
            self.assertFalse(ser.dtr)
            self.assertFalse(ser.rts)
            self.assertEqual(ser.kwargs.get("dsrdtr"), False)
            self.assertEqual(ser.kwargs.get("rtscts"), False)

            self.assertTrue(transport.ping())
            status = transport.get_status()
            self.assertEqual(status["board"], "ESP32-S3-N16R8")
            self.assertTrue(status["hid_ready"])

            out_pkt = _make_report(0x49, 0x42, b"\x01")
            transport.send_report(out_pkt)
            self.assertTrue(any(w.startswith(b"TX 494201") for w in ser.writes))

            in_pkt = _make_report(0xFF, 0x02, b"\x11\x22")
            ser._rx_lines.put(f"RX {in_pkt.hex()}\n".encode("ascii"))
            received = transport.receive_report(timeout_ms=500)
            self.assertEqual(received, in_pkt)
        finally:
            transport.close()
            self.assertTrue(created[0].closed)

    def test_tcp_transport_connects_and_bridges_reports(self) -> None:
        created: list[_FakeSocket] = []

        def socket_factory() -> _FakeSocket:
            sock = _FakeSocket()
            created.append(sock)
            return sock

        transport = Esp32TcpTransport("192.168.1.50", socket_factory=socket_factory)
        try:
            sock = created[0]
            self.assertEqual(sock.connected_to, ("192.168.1.50", ESP32_DEFAULT_TCP_PORT))
            self.assertEqual(sock.timeouts, [3.0, 0.1])

            self.assertTrue(transport.ping())
            status = transport.get_status()
            self.assertEqual(status["board"], "ESP32-S3-N16R8")
            self.assertEqual(status["sta_ip"], "192.168.1.50")
            self.assertTrue(status["hid_ready"])

            out_pkt = _make_report(0x49, 0x43, b"\x05")
            transport.send_report(out_pkt)
            self.assertTrue(any(w.startswith(b"TX 494305") for w in sock.writes))

            in_pkt = _make_report(0xFF, 0x04, b"\xaa\xbb")
            sock._rx_lines.put(f"RX {in_pkt.hex()}\n")
            received = transport.receive_report(timeout_ms=500)
            self.assertEqual(received, in_pkt)
        finally:
            transport.close()
            self.assertTrue(created[0].closed)

    def test_discover_esp32_ports_filters_ch343_and_espressif(self) -> None:
        fake_ports = [
            types.SimpleNamespace(device="COM3", description="USB-Enhanced-SERIAL CH343 (COM3)", hwid="USB\\VID_1A86&PID_55D3", vid=0x1A86, pid=0x55D3),
            types.SimpleNamespace(device="COM1", description="Standard Serial Port", hwid="ACPI\\PNP0501", vid=None, pid=None),
        ]
        with mock.patch("serial.tools.list_ports.comports", return_value=fake_ports):
            found = discover_esp32_ports()
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0].device, "COM3")
        self.assertEqual(found[0].vid, 0x1A86)

    def test_build_littlefs_partition_invokes_packager_mklittlefs_and_esptool(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            (tmp_path / "tools").mkdir()
            (tmp_path / "tools" / "build_esp32_web_fs.py").write_text("print('ok')", encoding="utf-8")
            (tmp_path / "firmware" / "esp32_knex_bridge" / "data").mkdir(parents=True)

            calls: list[list[str]] = []

            def fake_runner(cmd: list[str], check: bool = True) -> None:
                self.assertTrue(check)
                calls.append([str(c) for c in cmd])

            res = build_littlefs_partition(
                repo_root=tmp_path,
                mklittlefs_path="C:/tools/mklittlefs.exe",
                esptool_path="C:/tools/esptool.exe",
                flash=True,
                port="COM9",
                runner=fake_runner,
            )
            self.assertTrue(res["flashed"])
            self.assertEqual(res["port"], "COM9")
            self.assertEqual(len(calls), 3)
            self.assertIn("build_esp32_web_fs.py", calls[0][1])
            self.assertEqual(calls[1][0], "C:/tools/mklittlefs.exe")
            self.assertEqual(calls[2][0], "C:/tools/esptool.exe")
            self.assertIn("COM9", calls[2])

            with self.assertRaises(ValueError):
                build_littlefs_partition(
                    repo_root=tmp_path,
                    mklittlefs_path="C:/tools/mklittlefs.exe",
                    flash=True,
                    port=None,
                    runner=fake_runner,
                )

    def test_discover_esp32_ble_devices_filters_by_name_and_service_uuid(self) -> None:
        class _FakeScanner:
            @staticmethod
            async def discover(timeout: float = 4.0, return_adv: bool = True):
                dev1 = types.SimpleNamespace(name="KNEXFlow-Bridge", address="AA:BB:CC:DD:EE:01", metadata={})
                adv1 = types.SimpleNamespace(local_name="KNEXFlow-Bridge", rssi=-52, service_uuids=[KNEX_BLE_SERVICE_UUID])
                dev2 = types.SimpleNamespace(name="OtherDevice", address="11:22:33:44:55:66", metadata={})
                adv2 = types.SimpleNamespace(local_name="OtherDevice", rssi=-80, service_uuids=["0000180f-0000-1000-8000-00805f9b34fb"])
                return {dev1.address: (dev1, adv1), dev2.address: (dev2, adv2)}

        found = discover_esp32_ble_devices(timeout_sec=1.0, scanner_cls=_FakeScanner)
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0].name, "KNEXFlow-Bridge")
        self.assertEqual(found[0].address, "AA:BB:CC:DD:EE:01")
        self.assertEqual(found[0].rssi, -52)

    def test_esp32_ble_transport_mock_adapter_chunks_tx_and_reassembles_rx(self) -> None:
        class _FakeBleAdapter:
            def __init__(self) -> None:
                self.connected_to: str | None = None
                self.on_notify = None
                self.chunks: list[bytes] = []
                self.disconnected = False
                self._buf = ""

            def connect(self, address_or_name: str, on_notify) -> None:
                self.connected_to = address_or_name
                self.on_notify = on_notify

            def write(self, chunk: bytes) -> None:
                assert len(chunk) <= 20
                self.chunks.append(chunk)
                self._buf += chunk.decode("utf-8")
                while "\n" in self._buf:
                    line, self._buf = self._buf.split("\n", 1)
                    line = line.strip()
                    if line == "PING":
                        self.on_notify(0, b"PONG\n")
                    elif line == "STATUS":
                        self.on_notify(0, b'STATUS {"board":"ESP32-S3-N16R8","hid_ready":true}\n')
                    elif line.startswith("TX "):
                        self.on_notify(0, b"OK\n")

            def disconnect(self) -> None:
                self.disconnected = True

        adapter = _FakeBleAdapter()
        transport = Esp32BleTransport("KNEXFlow-Bridge", chunk_size=20, ble_adapter=adapter)
        try:
            self.assertEqual(adapter.connected_to, "KNEXFlow-Bridge")
            self.assertTrue(transport.ping())
            status = transport.get_status()
            self.assertEqual(status["board"], "ESP32-S3-N16R8")
            self.assertTrue(status["hid_ready"])

            adapter.chunks.clear()
            out_pkt = _make_report(0x49, 0x49, b"\x7f")
            transport.send_report(out_pkt)
            self.assertEqual(len(adapter.chunks), 7)
            self.assertEqual(b"".join(adapter.chunks), f"TX {out_pkt.hex()}\n".encode("ascii"))

            in_pkt = _make_report(0xFF, 0x02, b"\x11\x22")
            rx_bytes = f"RX {in_pkt.hex()}\n".encode("ascii")
            for i in range(0, len(rx_bytes), 20):
                adapter.on_notify(0, rx_bytes[i : i + 20])
            received = transport.receive_report(timeout_ms=500)
            self.assertEqual(received, in_pkt)
        finally:
            transport.close()
            self.assertTrue(adapter.disconnected)

    def test_esp32_ble_transport_async_bleak_client_bridge(self) -> None:
        import concurrent.futures

        created_clients: list[object] = []

        class _FakeBleakClient:
            def __init__(self, target, timeout: float = 10.0) -> None:
                self.target = target
                self.timeout = timeout
                self.notify_cb = None
                self.writes: list[tuple[str, bytes, bool]] = []
                self.stopped_notify = False
                self.disconnected = False
                self._buf = ""
                created_clients.append(self)

            async def connect(self) -> None:
                return None

            async def start_notify(self, uuid: str, cb) -> None:
                assert uuid == KNEX_BLE_CHAR_RX_UUID
                self.notify_cb = cb

            async def write_gatt_char(self, uuid: str, data: bytes, response: bool = False) -> None:
                assert uuid == KNEX_BLE_CHAR_TX_UUID
                self.writes.append((uuid, data, response))
                self._buf += data.decode("utf-8")
                if "\n" in self._buf:
                    line, self._buf = self._buf.split("\n", 1)
                    if line.strip() == "PING":
                        self.notify_cb(uuid, b"PONG\n")

            async def stop_notify(self, uuid: str) -> None:
                assert uuid == KNEX_BLE_CHAR_RX_UUID
                self.stopped_notify = True

            async def disconnect(self) -> None:
                self.disconnected = True

        class _FakeLoop:
            def __init__(self) -> None:
                self.stopped = False

            def run_forever(self) -> None:
                return None

            def close(self) -> None:
                return None

            def call_soon_threadsafe(self, fn, *args) -> None:
                fn(*args)

            def stop(self) -> None:
                self.stopped = True

        def _fake_run_coro_threadsafe(coro, _loop):
            fut: concurrent.futures.Future = concurrent.futures.Future()
            try:
                while True:
                    coro.send(None)
            except StopIteration as done:
                fut.set_result(done.value)
            except BaseException as exc:
                fut.set_exception(exc)
            return fut

        with (
            mock.patch("asyncio.new_event_loop", side_effect=_FakeLoop),
            mock.patch("asyncio.set_event_loop"),
            mock.patch("asyncio.run_coroutine_threadsafe", side_effect=_fake_run_coro_threadsafe),
        ):
            transport = Esp32BleTransport(
                "AA:BB:CC:DD:EE:01",
                client_cls=_FakeBleakClient,
            )
            try:
                self.assertEqual(len(created_clients), 1)
                self.assertTrue(transport.ping())
            finally:
                transport.close()
                self.assertTrue(created_clients[0].stopped_notify)
                self.assertTrue(created_clients[0].disconnected)

    def test_platformio_config_and_builder_for_esp32_s3_n16r8(self) -> None:
        import configparser
        import tempfile
        from knexflow_library.esp32 import build_firmware_platformio, find_arduino_esp32_tool
        from knexflow_library.compiler import compile_workspace

        repo_root = Path(__file__).resolve().parents[2]
        pio_ini = repo_root / "firmware" / "esp32_knex_bridge" / "platformio.ini"
        self.assertTrue(pio_ini.is_file(), "Expected firmware/esp32_knex_bridge/platformio.ini")

        cfg = configparser.ConfigParser()
        cfg.read(pio_ini, encoding="utf-8")
        self.assertIn("env:esp32-s3-n16r8", cfg.sections())
        env_sec = cfg["env:esp32-s3-n16r8"]
        self.assertEqual(env_sec.get("board_build.mcu"), "esp32s3")
        self.assertEqual(env_sec.get("board_build.psram_type"), "opi")
        self.assertEqual(env_sec.get("board_build.arduino.memory_type"), "qio_opi")
        self.assertEqual(env_sec.get("board_upload.flash_size"), "16MB")
        self.assertEqual(env_sec.get("board_build.partitions"), "partitions.csv")
        self.assertEqual(env_sec.get("board_build.filesystem"), "littlefs")
        self.assertIn("-DARDUINO_USB_CDC_ON_BOOT=0", env_sec.get("build_flags", ""))
        self.assertIn("tanakamasayuki/EspUsbHost", env_sec.get("lib_deps", ""))

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            fw_dir = tmp_path / "firmware" / "esp32_knex_bridge"
            fw_dir.mkdir(parents=True)
            (fw_dir / "platformio.ini").write_text("[env:esp32-s3-n16r8]\n", encoding="utf-8")

            pio_pkg = tmp_path / ".pio_core" / "packages" / "tool-mklittlefs"
            pio_pkg.mkdir(parents=True)
            fake_mklittlefs = pio_pkg / "mklittlefs.exe"
            fake_mklittlefs.write_bytes(b"MZ")
            with (
                mock.patch.dict("os.environ", {"PLATFORMIO_CORE_DIR": str(tmp_path / ".pio_core")}),
                mock.patch("shutil.which", return_value=None),
            ):
                found_tool = find_arduino_esp32_tool("mklittlefs")
                self.assertEqual(found_tool, str(fake_mklittlefs))

            calls: list[list[str]] = []

            def fake_runner(cmd: list[str], check: bool = True) -> None:
                self.assertTrue(check)
                calls.append([str(c) for c in cmd])

            res = build_firmware_platformio(
                repo_root=tmp_path,
                pio_path="C:/pio/pio.exe",
                upload=True,
                port="COM5",
                runner=fake_runner,
            )
            self.assertTrue(res["uploaded"])
            self.assertEqual(res["environment"], "esp32-s3-n16r8")
            self.assertEqual(calls[0][:5], ["C:/pio/pio.exe", "run", "-d", str(fw_dir), "-e"])
            self.assertIn("upload", calls[0])
            self.assertIn("COM5", calls[0])

        manifest = compile_workspace(
            """<xml xmlns="https://developers.google.com/blockly/xml">
              <block type="knex_start">
                <statement name="DO">
                  <block type="knex_play_melody">
                    <field name="MELODY">star_wars</field>
                    <field name="VOLUME">80</field>
                  </block>
                </statement>
              </block>
            </xml>""",
            "PioAudioOffload",
        )
        self.assertIn("soundDescriptors", manifest)
        self.assertEqual(len(manifest["soundDescriptors"]), 1)
        self.assertTrue(manifest["soundDescriptors"][0]["offloadable"])
        self.assertEqual(manifest["soundSampleRate"], 5333)


if __name__ == "__main__":
    unittest.main()
