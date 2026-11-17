"""Hardware session, USB HID upload/run, and 50 Hz tethered RPC execution service."""

from __future__ import annotations

import os
import time
from typing import TYPE_CHECKING, Any, Callable

if TYPE_CHECKING:
    from .box import KnexBox
    from .uploader import UploadResult


def upload_dev(
    box: KnexBox,
    name: str | None = None,
    *,
    audio_quality: str = "fast",
    force_sound_reload: bool = False,
    transport: Any | None = None,
    audio_offload: bool = True,
    transport_cls: Any = None,
    uploader_cls: Any = None,
) -> UploadResult:
    """Compile and upload the program to volatile Development Slot 255."""
    from .transport import HidApiTransport, ProgramUploader

    if name:
        box.name = name
    compiled = box.compile(audio_quality=audio_quality)
    t_cls = transport_cls or HidApiTransport
    u_cls = uploader_cls or ProgramUploader
    own_transport = transport is None
    active_transport = t_cls.open_first() if own_transport else transport
    try:
        uploader = u_cls(active_transport)
        try:
            return uploader.upload_dev(
                compiled,
                force_sound_reload=force_sound_reload,
                audio_offload=audio_offload,
            )
        except TypeError:
            return uploader.upload_dev(compiled, force_sound_reload=force_sound_reload)
    finally:
        if own_transport:
            active_transport.close()


def run(
    box: KnexBox,
    name: str | None = None,
    *,
    single_step: bool = False,
    audio_quality: str = "fast",
    force_sound_reload: bool = False,
    transport: Any | None = None,
    audio_offload: bool = True,
    transport_cls: Any = None,
    uploader_cls: Any = None,
) -> UploadResult:
    """Compile, stage to Development Slot 255, and remotely start execution."""
    from .debugger import ControllerDebugger
    from .transport import HidApiTransport, ProgramUploader

    if name:
        box.name = name
    compiled = box.compile(audio_quality=audio_quality)
    t_cls = transport_cls or HidApiTransport
    u_cls = uploader_cls or ProgramUploader
    own_transport = transport is None
    active_transport = t_cls.open_first() if own_transport else transport
    try:
        uploader = u_cls(active_transport)
        try:
            res = uploader.upload_dev(
                compiled,
                force_sound_reload=force_sound_reload,
                audio_offload=audio_offload,
            )
        except TypeError:
            res = uploader.upload_dev(compiled, force_sound_reload=force_sound_reload)
        if res.success:
            debugger = ControllerDebugger(active_transport)
            debugger.start(single_step=single_step)
        return res
    finally:
        if own_transport:
            active_transport.close()


def upload(
    box: KnexBox,
    slot: int = 0,
    name: str | None = None,
    *,
    transport: Any | None = None,
    audio_offload: bool = True,
    transport_cls: Any = None,
    uploader_cls: Any = None,
) -> UploadResult:
    """Compile and upload the program to a controller slot (0-9) via USB HID or ESP32 bridge."""
    from .transport import HidApiTransport, ProgramUploader

    if name:
        box.name = name
    compiled = box.compile()
    t_cls = transport_cls or HidApiTransport
    u_cls = uploader_cls or ProgramUploader
    own_transport = transport is None
    active_transport = t_cls.open_first() if own_transport else transport
    try:
        uploader = u_cls(active_transport)
        try:
            return uploader.upload_to_slot(slot, compiled, audio_offload=audio_offload)
        except TypeError:
            return uploader.upload_to_slot(slot, compiled)
    finally:
        if own_transport:
            active_transport.close()


def run_tethered(
    box: KnexBox,
    transport: Any | None = None,
    poll_interval: float = 0.02,
    max_duration: float | None = None,
    on_telemetry: Callable[[dict[str, Any]], None] | None = None,
) -> KnexBox:
    """Execute the program in USB HID tethered hardware RPC mode."""
    from .drive import make_motor_action_report, make_motor_report, make_triled_report
    from .transport import HidApiTransport, MockReportTransport, _make_report

    own_transport = False
    active_transport = transport
    if active_transport is None:
        try:
            active_transport = HidApiTransport.open_first()
            own_transport = True
        except Exception:
            active_transport = MockReportTransport()

    try:
        hs_delay = 0.0 if os.environ.get("KNEXFLOW_DISABLE_PHYSICAL_HID") == "1" else 0.02
        active_transport.send_report(_make_report(0x49, 0x41))  # 'IA'
        if hs_delay > 0:
            time.sleep(hs_delay)
        active_transport.send_report(_make_report(0x41, 0x41))  # 'AA'
        if hs_delay > 0:
            time.sleep(hs_delay)
        active_transport.send_report(_make_report(0x41, 0x43))  # 'AC'
        if hs_delay > 0:
            time.sleep(hs_delay)
        active_transport.send_report(_make_report(0x49, 0x42, b"\x01"))  # 'IB 1'

        start_time = time.monotonic()

        def check_deadline() -> bool:
            if max_duration is not None and (time.monotonic() - start_time) >= max_duration:
                return False
            return True

        for block in box._blocks:
            if not check_deadline():
                break

            btype = block.block_type
            if btype == "knex_motor_run":
                m_port = block.fields.get("MOTOR", "A").upper()
                m_dir = block.fields.get("DIRECTION", "fwd").lower()
                spd_val = int(block.fields.get("SPEED", "50"))
                signed_spd = spd_val if m_dir == "fwd" else -spd_val
                actions = {m_port: (1, 0.0, signed_spd)}
                active_transport.send_report(make_motor_action_report(actions))

            elif btype == "knex_motor_rotations":
                m_port = block.fields.get("MOTOR", "A").upper()
                m_dir = block.fields.get("DIRECTION", "fwd").lower()
                spd_val = int(block.fields.get("SPEED", "50"))
                signed_spd = spd_val if m_dir == "fwd" else -spd_val
                rot_val = float(block.fields.get("ROTATIONS", "1.0"))
                actions = {m_port: (3, rot_val, signed_spd)}
                active_transport.send_report(make_motor_action_report(actions))

            elif btype == "knex_motor_pair":
                m1 = block.fields.get("MOTOR1", "A").upper()
                m2 = block.fields.get("MOTOR2", "B").upper()
                d1 = block.fields.get("DIRECTION1", "fwd").lower()
                d2 = block.fields.get("DIRECTION2", "fwd").lower()
                s1 = int(block.fields.get("SPEED1", "50"))
                s2 = int(block.fields.get("SPEED2", "50"))
                signed_s1 = s1 if d1 == "fwd" else -s1
                signed_s2 = s2 if d2 == "fwd" else -s2
                act_type = block.fields.get("ACTION", "indefinite")
                if act_type == "rotations":
                    rot_val = float(block.fields.get("ROTATIONS", "1.0"))
                    actions = {m1: (3, rot_val, signed_s1), m2: (3, rot_val, signed_s2)}
                else:
                    actions = {m1: (1, 0.0, signed_s1), m2: (1, 0.0, signed_s2)}
                active_transport.send_report(make_motor_action_report(actions))

            elif btype == "knex_stop_motors":
                target = block.fields.get("MOTOR", "all").lower()
                if target in ("all", "*"):
                    active_transport.send_report(make_motor_report(0, 0, 0, 0))
                elif target in ("a", "b", "c", "d"):
                    actions = {target.upper(): (1, 0.0, 0)}
                    active_transport.send_report(make_motor_action_report(actions))

            elif btype == "knex_output_value":
                ch = int(block.fields.get("OUTPUT", block.fields.get("CHANNEL", "0")))
                val_str = block.fields.get("VALUE", "0")
                col_map = {
                    "0": "off", "1": "green", "2": "red", "4": "yellow",
                    "off": "off", "red": "red", "green": "green", "yellow": "yellow",
                }
                color_name = col_map.get(val_str.lower(), "off")
                active_transport.send_report(make_triled_report(ch, color_name))

            elif btype == "knex_beacon":
                val_str = block.fields.get("VALUE", block.fields.get("COLOR", "green")).strip().lower()
                col_map = {
                    "0": "off", "1": "green", "2": "red", "4": "yellow",
                    "off": "off", "red": "red", "green": "green", "yellow": "yellow",
                    "ok": "green", "caution": "yellow", "alert": "red",
                }
                color_name = col_map.get(val_str, "off")
                active_transport.send_report(make_triled_report(0, color_name))
                active_transport.send_report(make_triled_report(1, color_name))

            elif btype == "knex_wait":
                wait_sec = float(block.fields.get("SECONDS", "1"))
                end_wait = time.monotonic() + wait_sec
                while time.monotonic() < end_wait and check_deadline():
                    raw_pkt = active_transport.receive_report(int(poll_interval * 1000))
                    if raw_pkt and on_telemetry:
                        on_telemetry({"raw": raw_pkt})
                    time.sleep(poll_interval)

        active_transport.send_report(make_motor_report(0, 0, 0, 0))

    finally:
        if own_transport and hasattr(active_transport, "close"):
            active_transport.close()

    return box


def status(transport: Any = None, timeout_sec: float = 1.5) -> Any:
    """Check status of connected Control Box, battery health, and attached hardware."""
    from .probe import probe_controller
    return probe_controller(transport=transport, timeout_sec=timeout_sec)


def ping(
    transport: Any = None,
    timeout_sec: float = 1.5,
    flash_led: bool = True,
    play_chime: bool = True,
) -> Any:
    """Ping the Control Box, flash visual indicators, play audio chime, and verify ready status."""
    from .probe import ping_controller
    return ping_controller(
        transport=transport,
        timeout_sec=timeout_sec,
        flash_led=flash_led,
        play_chime=play_chime,
    )


def production_diagnostics(
    transport: Any = None,
    active_ports: tuple[int, ...] = (2,),
    *,
    inter_byte_delay: float = 0.015,
) -> Any:
    """Run non-destructive factory production tests and sensor calibration reads."""
    from .production import ProductionDiagnostics
    from .transport import HidApiTransport

    t = transport or HidApiTransport.open_first()
    should_close = transport is None
    try:
        diag = ProductionDiagnostics(t)
        return diag.run_full_diagnostics(active_ports=active_ports, inter_byte_delay=inter_byte_delay)
    finally:
        if should_close:
            t.close()


def read_sensor_eeprom(
    port_or_channel: int = 2,
    count: int = 128,
    transport: Any = None,
) -> bytes:
    """Read factory EEPROM bytes from a smart sensor (e.g. ultrasonic on Port 2)."""
    from .production import ProductionDiagnostics
    from .transport import HidApiTransport

    t = transport or HidApiTransport.open_first()
    should_close = transport is None
    try:
        diag = ProductionDiagnostics(t)
        return diag.read_sensor_eeprom(port_or_channel, count=count)
    finally:
        if should_close:
            t.close()


def monitor_sensors(
    duration: float = 10.0,
    transport: Any = None,
    *,
    callback: Any = None,
    show_dashboard: bool = True,
    emit_json: bool = False,
) -> Any:
    """Monitor real-time sensor telemetry from the connected Control Box."""
    from .monitor import monitor_sensors as _monitor_sensors
    return _monitor_sensors(
        transport=transport,
        duration=duration,
        callback=callback,
        show_dashboard=show_dashboard,
        emit_json=emit_json,
    )


def drive_interactive(
    default_speed: int = 35,
    *,
    max_duration_sec: float | None = None,
    autobrake: bool = True,
    autobrake_threshold_cm: float = 15.0,
) -> None:
    """Launch interactive keyboard teleoperation session (W/A/S/D/Space) over USB HID."""
    from .drive import drive_interactive as _drive_interactive
    _drive_interactive(
        default_speed=default_speed,
        max_duration_sec=max_duration_sec,
        autobrake=autobrake,
        autobrake_threshold_cm=autobrake_threshold_cm,
    )
