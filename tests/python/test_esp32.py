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
    can_offload_audio_descriptors,
    decode_rx_line,
    discover_esp32_ble_devices,
    discover_esp32_ports,
    encode_tx_line,
    format_audio_offload_spec,
)
from knexflow_library.box import KnexBox  # noqa: E402
from knexflow_library.packages import CompiledProgram  # noqa: E402
from knexflow_library.parser import compile_text  # noqa: E402
from knexflow_library.transport import (  # noqa: E402
    REPORT_SIZE,
    DemuxedTransport,
    ProgramUploader,
    _make_report,
    clear_dev_sound_cache,
)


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
        fake_list_ports = types.SimpleNamespace(comports=mock.Mock(return_value=fake_ports))
        fake_tools = types.SimpleNamespace(list_ports=fake_list_ports)
        fake_serial_pkg = types.SimpleNamespace(tools=fake_tools)
        with mock.patch.dict(
            sys.modules,
            {
                "serial": fake_serial_pkg,
                "serial.tools": fake_tools,
                "serial.tools.list_ports": fake_list_ports,
            },
        ):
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

    def test_compiled_program_preserves_sound_descriptors_and_sample_rate(self) -> None:
        box = KnexBox("OffloadBox")
        box.synth("laser")
        prog = box.compile()
        self.assertTrue(prog.sound_descriptors)
        self.assertEqual(prog.sound_sample_rate, 5333)
        self.assertTrue(prog.sound_descriptors[0]["offloadable"])

        # Round-trip through to_manifest() / from_manifest()
        manifest = prog.to_manifest()
        self.assertEqual(manifest["soundSampleRate"], 5333)
        self.assertEqual(len(manifest["soundDescriptors"]), len(prog.sound_descriptors))
        reloaded = CompiledProgram.from_manifest(manifest)
        self.assertEqual(reloaded.sound_descriptors, prog.sound_descriptors)
        self.assertEqual(reloaded.sound_sample_rate, 5333)

        # Preserved across with_images()
        with_img = prog.with_images([bytes(1024)])
        self.assertEqual(with_img.sound_descriptors, prog.sound_descriptors)
        self.assertEqual(with_img.sound_sample_rate, 5333)

        # compile_text() also preserves descriptors
        text_prog = compile_text("synth laser\n", name="TextOffload")
        self.assertTrue(text_prog.sound_descriptors)
        self.assertEqual(text_prog.sound_sample_rate, 5333)

    def test_audio_offload_spec_formatting_and_stage_command(self) -> None:
        self.assertEqual(
            format_audio_offload_spec({"type": "melody", "preset": "Tetris"}),
            "M:tetris",
        )
        self.assertEqual(
            format_audio_offload_spec({"type": "melody", "name": "star_wars"}),
            "M:star_wars",
        )
        self.assertEqual(
            format_audio_offload_spec({"type": "note", "freq": 440.0, "durationSec": 0.5}),
            "N:44000:500",
        )
        self.assertEqual(
            format_audio_offload_spec({"type": "tone", "freq": 523.25, "durationMs": 250}),
            "N:52325:250",
        )
        self.assertEqual(
            format_audio_offload_spec(
                {
                    "type": "synth",
                    "startFreq": 150,
                    "endFreq": 600,
                    "durationMs": 250,
                    "waveform": "triangle",
                }
            ),
            "S:15000:60000:250:t",
        )
        self.assertEqual(
            format_audio_offload_spec({"type": "pairs", "notes": [[440, 200], [880, 300]]}),
            "P:440,200;880,300",
        )
        self.assertEqual(
            format_audio_offload_spec({"type": "pairs", "pairs": [(440, 0.2), (880, 0.3)]}),
            "P:440,200;880,300",
        )
        self.assertIsNone(format_audio_offload_spec({"type": "cue", "name": "ready"}))
        self.assertIsNone(format_audio_offload_spec({"type": "voice", "name": "hello"}))
        self.assertIsNone(format_audio_offload_spec({"type": "melody", "name": "tetris", "offloadable": False}))

        self.assertFalse(can_offload_audio_descriptors([]))
        self.assertFalse(can_offload_audio_descriptors([{"type": "melody", "name": "tetris"}, {"type": "cue", "name": "ready"}]))
        self.assertTrue(can_offload_audio_descriptors([{"type": "melody", "name": "tetris"}, {"type": "note", "freq": 440, "durationMs": 200}]))

        fake_serial = _FakeSerial()
        orig_write = fake_serial.write

        def write_with_stage(data: bytes) -> int:
            text = data.decode("ascii", errors="replace").strip()
            if text.startswith("AUDIO_STAGE "):
                fake_serial.writes.append(bytes(data))
                fake_serial._rx_lines.put(b"OK 4096 123456\n")
                return len(data)
            return orig_write(data)

        fake_serial.write = write_with_stage  # type: ignore[method-assign]
        fake_pyserial = types.SimpleNamespace(Serial=mock.Mock(return_value=fake_serial))
        with mock.patch.dict(sys.modules, {"serial": fake_pyserial}):
            transport = Esp32SerialTransport("COM7", boot_holdoff_sec=0.0)
            try:
                res = transport.stage_audio_offload(
                    255,
                    [{"type": "melody", "name": "tetris"}],
                    sample_rate=5333,
                )
                self.assertEqual(res, {"slot": 255, "sound_length": 4096, "sound_checksum": 123456})
                sent = [w.decode("ascii").strip() for w in fake_serial.writes]
                self.assertIn("AUDIO_STAGE 255 5333 M:tetris", sent)
            finally:
                transport.close()

    def test_program_uploader_esp32_audio_offload_dev_slot_cache_slot0_and_fallback(self) -> None:
        class _FakeOffloadEsp32Transport:
            def __init__(self) -> None:
                self.sent_reports: list[bytes] = []
                self.stage_calls: list[tuple[int, tuple[dict[str, object], ...], int]] = []
                self._rx: queue.Queue[bytes] = queue.Queue()

            def stage_audio_offload(
                self,
                slot: int,
                descriptors: tuple[dict[str, object], ...],
                sample_rate: int = 8000,
                timeout_sec: float = 45.0,
            ) -> dict[str, int]:
                self.stage_calls.append((slot, tuple(descriptors), sample_rate))
                return {"slot": slot, "sound_length": 2048, "sound_checksum": 0x123456}

            def send_report(self, report: bytes) -> None:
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
                # Ack last packet of every 256-byte chunk (when 4th-previous packet was 'MD' phase 1 or 'ME' sub 1)
                if len(self.sent_reports) >= 5:
                    prev4 = self.sent_reports[-5]
                    if (prev4[:2] == b"\x4D\x44" and prev4[2] == 1) or (prev4[:2] == b"\x4D\x45" and prev4[2] == 1):
                        self._rx.put(_make_report(0x4D, 0x4F, b"\x00"))

            def receive_report(self, timeout_ms: int = 500) -> bytes | None:
                try:
                    return self._rx.get(timeout=0.005)
                except queue.Empty:
                    return None

        box = KnexBox("UploaderOffload")
        box.synth("laser")
        prog = box.compile()

        # 1. Slot 255 through DemuxedTransport + session cache
        raw_t = _FakeOffloadEsp32Transport()
        demux = DemuxedTransport(raw_t)
        demux.start()
        try:
            clear_dev_sound_cache(demux)
            uploader = ProgramUploader(demux, ack_timeout_ms=500)
            res1 = uploader.upload_dev(prog)
            self.assertTrue(res1.verified)
            self.assertFalse(res1.sound_skipped)
            self.assertEqual(len(raw_t.stage_calls), 1)
            self.assertEqual(raw_t.stage_calls[0][0], 255)
            # Ensure no 'ME' (0x4D, 0x45) packets were sent
            self.assertFalse(any(r[0] == 0x4D and r[1] == 0x45 for r in raw_t.sent_reports))
            # Check phase 3 finalize carries ESP32's returned checksum & length
            phase3 = [r for r in raw_t.sent_reports if r[:3] == b"\x4D\x44\x03"]
            self.assertEqual(len(phase3), 1)
            self.assertEqual(int.from_bytes(phase3[0][10:13], "big"), 0x123456)
            self.assertEqual(int.from_bytes(phase3[0][13:16], "big"), 2048)

            # Second upload_dev hits session cache -> skips stage_audio_offload
            res2 = uploader.upload_dev(prog)
            self.assertTrue(res2.sound_skipped)
            self.assertEqual(len(raw_t.stage_calls), 1)

            # force_sound_reload=True bypasses cache
            res3 = uploader.upload_dev(prog, force_sound_reload=True)
            self.assertFalse(res3.sound_skipped)
            self.assertEqual(len(raw_t.stage_calls), 2)
        finally:
            demux.stop()

        # 2. Slot 0 offload + phase 3 finalize checksum
        raw_t0 = _FakeOffloadEsp32Transport()
        uploader0 = ProgramUploader(raw_t0, ack_timeout_ms=500)
        with mock.patch.dict("os.environ", {"KNEXFLOW_DISABLE_PHYSICAL_HID": "1"}):
            res_slot0 = uploader0.upload_to_slot(0, prog)
        self.assertTrue(res_slot0.verified)
        self.assertEqual(len(raw_t0.stage_calls), 1)
        self.assertEqual(raw_t0.stage_calls[0][0], 0)
        # Ensure Area 2 ('MD' phase 0 with area=2) was NOT transferred from host
        area_setups = [r[3] for r in raw_t0.sent_reports if r[:3] == b"\x4D\x44\x00"]
        self.assertNotIn(2, area_setups)
        phase3_0 = [r for r in raw_t0.sent_reports if r[:3] == b"\x4D\x44\x03"]
        self.assertEqual(int.from_bytes(phase3_0[0][10:13], "big"), 0x123456)
        self.assertEqual(int.from_bytes(phase3_0[0][13:16], "big"), 2048)

        # 3. Fallback when cue/voice descriptors are present or audio_offload=False
        cue_box = KnexBox("CueFallback")
        cue_box.cue("ready")
        cue_prog = cue_box.compile()
        raw_fallback = _FakeOffloadEsp32Transport()
        clear_dev_sound_cache(raw_fallback)
        uploader_fb = ProgramUploader(raw_fallback, ack_timeout_ms=500)
        uploader_fb.upload_dev(cue_prog)
        self.assertEqual(len(raw_fallback.stage_calls), 0)
        self.assertTrue(any(r[0] == 0x4D and r[1] == 0x45 for r in raw_fallback.sent_reports))

        raw_disabled = _FakeOffloadEsp32Transport()
        clear_dev_sound_cache(raw_disabled)
        ProgramUploader(raw_disabled, ack_timeout_ms=500).upload_dev(prog, audio_offload=False)
        self.assertEqual(len(raw_disabled.stage_calls), 0)
        self.assertTrue(any(r[0] == 0x4D and r[1] == 0x45 for r in raw_disabled.sent_reports))

    def test_esp32_wireless_bridge_example_dry_run(self) -> None:
        examples_dir = str(ROOT / "examples")
        if examples_dir not in sys.path:
            sys.path.insert(0, examples_dir)
        import esp32_wireless_bridge  # noqa: E402

        exit_code = esp32_wireless_bridge.main(["--dry-run"])
        self.assertEqual(exit_code, 0)

        # Verify combined RTTTL + synth descriptors and box.run(transport=...) / box.upload(0, transport=...)
        rover_box = esp32_wireless_bridge.build_wireless_rover_program()
        rover_compiled = rover_box.compile()
        self.assertGreater(len(rover_compiled.sound_descriptors), 1)
        self.assertTrue(can_offload_audio_descriptors(rover_compiled.sound_descriptors))

        dry_t = esp32_wireless_bridge.DryRunEsp32BridgeTransport()
        clear_dev_sound_cache(dry_t)
        run_res = rover_box.run(transport=dry_t)
        self.assertTrue(run_res.verified)
        self.assertEqual(len(dry_t.staged_audio), 1)
        self.assertEqual(dry_t.staged_audio[0]["slot"], 255)
        self.assertFalse(dry_t.closed)

    def test_cpp_esp32_audio_offload_header_end_to_end_synthesis_and_framing(self) -> None:
        import shutil
        import subprocess
        import tempfile
        from knexflow_library.isd2130 import isd2130_decode
        from knexflow_library.packages import parse_sound_area

        gpp = shutil.which("g++")
        if not gpp:
            self.skipTest("g++ not available on PATH")

        hdr = (ROOT / "firmware" / "esp32_knex_bridge" / "esp32_audio_offload.h").resolve()
        cpp_stub = """
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <string>
#include <vector>
#include <algorithm>
using std::min;
using std::max;
#define MALLOC_CAP_SPIRAM 1
#define MALLOC_CAP_8BIT 2
static inline void* heap_caps_malloc(size_t s, int) { return malloc(s); }
#ifdef _WIN32
#define strcasecmp _stricmp
#endif
class String {
public:
    std::string s;
    String() {}
    String(const char* c) : s(c ? c : "") {}
    String(const std::string& st) : s(st) {}
    int length() const { return (int)s.size(); }
    const char* c_str() const { return s.c_str(); }
    int indexOf(char ch, int from = 0) const {
        if (from < 0 || from >= (int)s.size()) return -1;
        size_t p = s.find(ch, (size_t)from);
        return p == std::string::npos ? -1 : (int)p;
    }
    String substring(int a) const {
        if (a < 0) a = 0;
        if (a >= (int)s.size()) return String("");
        return String(s.substr((size_t)a));
    }
    String substring(int a, int b) const {
        if (a < 0) a = 0;
        if (b <= a || a >= (int)s.size()) return String("");
        return String(s.substr((size_t)a, (size_t)(b - a)));
    }
    void trim() {
        while (!s.empty() && (s.front() == ' ' || s.front() == '\\t' || s.front() == '\\r' || s.front() == '\\n')) s.erase(s.begin());
        while (!s.empty() && (s.back() == ' ' || s.back() == '\\t' || s.back() == '\\r' || s.back() == '\\n')) s.pop_back();
    }
    bool startsWith(const char* pfx) const {
        size_t n = strlen(pfx);
        return s.size() >= n && s.compare(0, n, pfx) == 0;
    }
    float toFloat() const { return strtof(s.c_str(), nullptr); }
    char charAt(int i) const { return (i >= 0 && i < (int)s.size()) ? s[(size_t)i] : 0; }
};
"""
        cpp_main = """
static std::vector<std::vector<uint8_t>> g_reports;
static bool cap_send(const uint8_t* r64) {
    g_reports.emplace_back(r64, r64 + 64);
    return true;
}
static bool cap_ack(uint32_t) { return true; }
int main(int argc, char** argv) {
    int slot = atoi(argv[1]);
    uint32_t len = 0, sum = 0;
    String err;
    bool ok = esp32_stage_audio_offload(
        slot,
        5333,
        String("M:star_wars|N:44000:250|S:15000:60000:200:t|P:262,150;0,80;330,150"),
        cap_send,
        cap_ack,
        &len,
        &sum,
        err
    );
    if (!ok) {
        fprintf(stderr, "ERR %s\\n", err.c_str());
        return 1;
    }
    FILE* f = fopen(argv[2], "wb");
    for (auto& r : g_reports) fwrite(r.data(), 1, 64, f);
    fclose(f);
    printf("%u %u %zu\\n", (unsigned)len, (unsigned)sum, g_reports.size());
    return 0;
}
"""
        with tempfile.TemporaryDirectory() as td:
            td_p = Path(td)
            (td_p / "Arduino.h").write_text("// stub\n", encoding="utf-8")
            (td_p / "esp_heap_caps.h").write_text("// stub\n", encoding="utf-8")
            main_cpp = td_p / "test_offload.cpp"
            main_cpp.write_text(
                cpp_stub + f'\n#include "{hdr.as_posix()}"\n' + cpp_main,
                encoding="utf-8",
            )
            exe = td_p / "test_offload.exe"
            subprocess.run([gpp, "-O2", "-I", str(td_p), str(main_cpp), "-o", str(exe)], check=True)

            # 1. Verify Slot 255 ('ME') framing & ADPCM soundArea integrity
            out255 = td_p / "reports255.bin"
            res255 = subprocess.run([str(exe), "255", str(out255)], capture_output=True, text=True, check=True)
            slen, ssum, _ = map(int, res255.stdout.strip().split())
            raw255 = out255.read_bytes()
            reports255 = [raw255[i : i + 64] for i in range(0, len(raw255), 64)]
            self.assertEqual(reports255[0][:3], b"\x4d\x45\x00")
            self.assertEqual(reports255[-1][:3], b"\x4d\x45\x02")
            area255 = bytearray(0x20000)
            idx = 1
            while idx < len(reports255) - 1:
                hdr_pkt = reports255[idx]
                self.assertEqual(hdr_pkt[:3], b"\x4d\x45\x01")
                off = int.from_bytes(hdr_pkt[3:6], "big")
                for s in range(4):
                    area255[off + s * 64 : off + (s + 1) * 64] = reports255[idx + 1 + s]
                idx += 5

            fin_len = int.from_bytes(reports255[-1][3:6], "big")
            fin_sum = int.from_bytes(reports255[-1][6:10], "big")
            self.assertEqual(fin_len, slen)
            self.assertEqual(fin_sum, sum(area255[:slen]) & 0xFFFFFFFF)

            entries = parse_sound_area(bytes(area255), slen, ssum)
            self.assertEqual(len(entries), 4)
            for entry in entries:
                self.assertEqual((entry.payload[0] >> 5) & 0x07, 1)  # 5333 Hz code = 1
                pcm = isd2130_decode(entry.payload)
                self.assertGreater(len(pcm), 100)

            # 2. Verify Slot 0 ('MD' Area 2) framing matches identical soundArea
            out0 = td_p / "reports0.bin"
            res0 = subprocess.run([str(exe), "0", str(out0)], capture_output=True, text=True, check=True)
            slen0, ssum0, _ = map(int, res0.stdout.strip().split())
            self.assertEqual(slen0, slen)
            self.assertEqual(ssum0, ssum)
            raw0 = out0.read_bytes()
            reports0 = [raw0[i : i + 64] for i in range(0, len(raw0), 64)]
            area0 = bytearray(0x20000)
            idx = 0
            while idx < len(reports0):
                pkt = reports0[idx]
                if pkt[:3] == b"\x4d\x44\x00":
                    self.assertEqual(pkt[3:5], b"\x00\x02")
                    idx += 1
                    continue
                self.assertEqual(pkt[:5], b"\x4d\x44\x02\x00\x02")
                off = int.from_bytes(pkt[5:8], "big")
                for s in range(4):
                    area0[off + s * 64 : off + (s + 1) * 64] = reports0[idx + 1 + s]
                idx += 5
            self.assertEqual(bytes(area0), bytes(area255))


if __name__ == "__main__":
    unittest.main()
