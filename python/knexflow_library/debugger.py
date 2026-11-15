"""Remote In-Flight Debugging Protocol for K'NEX Control Box.

Implements host-side debugging commands over USB HID documented in
REVERSE_ENGINEERING_GUIDE.md (Section 5.9):
  - 'CA' (0x4341) Start: Starts loaded control program (single-step flag optional).
  - 'CB' (0x4342) Stop: Emergency halts active interpreter program.
  - 'CD' (0x4344) Pause: Halts active interpreter execution threads.
  - 'CE' (0x4345) Resume: Resumes execution from current program counter.
  - 'CC' (0x4343) SingleStep: Advances active thread by exactly one instruction.
  - 'CG' (0x4347) SetVariable: Injects a 32-bit float value into a PIC RAM register in real time.
  - 'CF' (0x4346) SetBreakPoints: Registers up to 30 hardware program counter breakpoints.
  - 'CH' (0x4348) RunUntilThread: Halts execution when a background thread terminates.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import IntEnum
import struct
import time
from typing import TYPE_CHECKING, Any, Callable, Sequence

from .transport import DEV_SLOT, ProgramUploader, ReportTransport, _make_report

if TYPE_CHECKING:
    from .packages import CompiledProgram


class DebuggerError(Exception):
    """Raised when an in-flight debugging operation fails or is rejected."""


class InterpreterState(IntEnum):
    """Execution state of the on-box PIC microcontroller interpreter."""
    STOPPED = 0
    RUNNING = 1
    PAUSED = 2


class StopCode(IntEnum):
    """Reason code reported when interpreter pauses or halts."""
    NO_ERROR = 0
    FINISHED_NORMALLY = 1
    NO_PROGRAM_TO_RUN = 2
    INVALID_THREAD = 3
    GO_STOPPED_IT = 4
    MENU_STOPPED_IT = 5


@dataclass
class DebuggerTelemetryState:
    """Real-time interpreter telemetry snapshot decoded from Packet 2 and Packet 3."""
    state: InterpreterState = InterpreterState.STOPPED
    program_number: int = 0
    error_code: StopCode = StopCode.NO_ERROR
    error_parameter: int = 0
    error_index: int = 0
    battery_voltage: float = 0.0
    power_band: bool = False
    thread_items: list[int] = field(default_factory=lambda: [0xFFFF] * 16)
    variables: dict[int, float] = field(default_factory=dict)
    last_updated: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "state": int(self.state),
            "state_name": self.state.name,
            "program_number": self.program_number,
            "error_code": int(self.error_code),
            "error_code_name": self.error_code.name,
            "error_parameter": self.error_parameter,
            "error_index": self.error_index,
            "battery_voltage": round(self.battery_voltage, 2),
            "power_band": self.power_band,
            "thread_items": list(self.thread_items),
            "variables": {str(k): round(v, 4) for k, v in self.variables.items()},
            "last_updated": self.last_updated,
        }


class ControllerDebugger:
    """Manages interactive in-flight debugging commands over an active ReportTransport."""

    def __init__(self, transport: ReportTransport) -> None:
        self._transport = transport
        self.telemetry = DebuggerTelemetryState()
        self._active_breakpoints: list[int] = []

        # Auto-register telemetry hook if transport supports callbacks (e.g. DemuxedTransport)
        if hasattr(transport, "add_telemetry_callback") and callable(getattr(transport, "add_telemetry_callback")):
            transport.add_telemetry_callback(self.process_report)

    @property
    def active_breakpoints(self) -> tuple[int, ...]:
        """Currently registered hardware breakpoint bytecode addresses."""
        return tuple(self._active_breakpoints)

    def process_report(self, report: bytes) -> bool:
        """Decode incoming Packet 2 or Packet 3 telemetry reports to update debugger state.

        Returns:
            True if report was a recognized debugging/telemetry packet, False otherwise.
        """
        if len(report) < 2 or report[0] != 0xFF:
            return False

        subtype = report[1]
        now = time.monotonic()

        if subtype == 2:
            # Packet 2: Motors, battery, interpreter state
            # byte 15: battery, byte 16: power_band, byte 17: state, byte 18: prog, byte 19: err
            if len(report) >= 23:
                self.telemetry.battery_voltage = report[15] / 16.0
                self.telemetry.power_band = report[16] != 0
                raw_state = report[17]
                self.telemetry.state = (
                    InterpreterState(raw_state)
                    if raw_state in (0, 1, 2)
                    else InterpreterState.STOPPED
                )
                self.telemetry.program_number = report[18]
                raw_err = report[19]
                self.telemetry.error_code = (
                    StopCode(raw_err)
                    if raw_err in StopCode._value2member_map_
                    else StopCode.NO_ERROR
                )
                self.telemetry.error_parameter = report[20]
                self.telemetry.error_index = report[21] * 256 + report[22]
                self.telemetry.last_updated = now
                return True

        elif subtype == 3:
            # Packet 3: 16 Thread Item IDs + Variable updates
            if len(report) >= 34:
                for i in range(16):
                    self.telemetry.thread_items[i] = report[2 + i * 2] * 256 + report[2 + i * 2 + 1]

                # Up to 5 variable updates (5 bytes each: var_id byte + float32)
                for j in range(5):
                    offset = 34 + j * 5
                    if offset + 5 <= len(report):
                        var_idx = report[offset]
                        if var_idx < 0xFF:
                            try:
                                val = struct.unpack(">f", report[offset + 1 : offset + 5])[0]
                                self.telemetry.variables[var_idx] = val
                            except struct.error:
                                pass
                self.telemetry.last_updated = now
                return True

        return False

    def _send_acknowledged(self, report: bytes, op_name: str, timeout_ms: int = 500) -> bytes:
        """Send a report and wait for acknowledgment with second byte 'O' (0x4F)."""
        self._transport.send_report(report)
        deadline = time.monotonic() + (timeout_ms / 1000.0)
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise DebuggerError(f"{op_name} timed out waiting for controller acknowledgment.")
            resp = self._transport.receive_report(timeout_ms=max(1, int(remaining * 1000)))
            if resp is None:
                continue

            # Route telemetry packets into telemetry state decoder
            if len(resp) >= 2 and resp[0] == 0xFF and resp[1] in (0, 1, 2, 3):
                self.process_report(resp)
                continue

            # Non-success response
            if len(resp) >= 2 and (resp[1] == 0x4E or resp[:2] == b"\xffN"):
                raise DebuggerError(f"{op_name} rejected with NACK: {resp[:6].hex(' ')}")
            # Acknowledged
            if len(resp) >= 2 and (resp[1] == 0x4F or resp[:2] == b"\xffO"):
                return resp

    def start(self, single_step: bool = False) -> None:
        """Start loaded control program execution (Opcode 'CA').

        Args:
            single_step: If True, boots interpreter in paused single-step mode.
        """
        payload = bytes([1 if single_step else 0])
        report = _make_report(0x43, 0x41, payload)
        self._send_acknowledged(report, f"Start ('CA', single_step={single_step})")

    def stop(self) -> None:
        """Emergency halt active interpreter program execution (Opcode 'CB')."""
        report = _make_report(0x43, 0x42)
        self._send_acknowledged(report, "Stop ('CB')")

    def pause(self, timeout_ms: int = 500) -> None:
        """Pause active interpreter execution on the controller (Opcode 'CD')."""
        report = _make_report(0x43, 0x44)
        self._send_acknowledged(report, "Pause ('CD')", timeout_ms=timeout_ms)

    def resume(self) -> None:
        """Resume execution of paused interpreter threads (Opcode 'CE')."""
        report = _make_report(0x43, 0x45)
        self._send_acknowledged(report, "Resume ('CE')")

    def single_step(self) -> None:
        """Advance active thread by exactly one bytecode instruction (Opcode 'CC')."""
        report = _make_report(0x43, 0x43)
        self._send_acknowledged(report, "SingleStep ('CC')")

    def step_over(self) -> None:
        """Advance execution to next instruction in flow (alias for single_step)."""
        self.single_step()

    def set_variable(self, var_index: int, value: float) -> None:
        """Inject a 32-bit floating-point value into a PIC RAM register (Opcode 'CG').

        Args:
            var_index: PIC RAM variable index (typically 0..15).
            value: Float value to store in the variable register.
        """
        if not (0 <= var_index <= 255):
            raise ValueError(f"Variable index must be 0..255, got {var_index}.")
        payload = bytes([var_index]) + struct.pack(">f", float(value))
        report = _make_report(0x43, 0x47, payload)
        self._send_acknowledged(report, f"SetVariable ('CG') var{var_index}={value:g}")

    def set_breakpoints(self, addresses: Sequence[int]) -> None:
        """Register hardware program counter breakpoints on the controller (Opcode 'CF').

        Args:
            addresses: Sequence of up to 30 16-bit program counter memory addresses.
        """
        if len(addresses) > 30:
            raise ValueError(f"Hardware breakpoints capped at 30, got {len(addresses)}.")
        payload = bytearray([len(addresses)])
        for addr in addresses:
            if not (0 <= addr <= 0xFFFF):
                raise ValueError(f"Breakpoint address must be 0..0xFFFF, got 0x{addr:04X}.")
            payload.extend(struct.pack(">H", addr))
        report = _make_report(0x43, 0x46, bytes(payload))
        self._send_acknowledged(report, f"SetBreakPoints ('CF') count={len(addresses)}")
        self._active_breakpoints = list(addresses)

    def clear_breakpoints(self) -> None:
        """Clear all active hardware breakpoints on the controller."""
        self.set_breakpoints([])

    def run_until_thread_change(self, thread_flags: Sequence[int | bool]) -> None:
        """Freeze execution when specified background threads terminate (Opcode 'CH').

        Args:
            thread_flags: Sequence of up to 16 thread mask flags (1 byte per thread).
        """
        if len(thread_flags) > 16:
            raise ValueError("Thread flags list must have at most 16 entries.")
        payload = bytearray(16)
        for i, val in enumerate(thread_flags):
            payload[i] = 1 if val else 0
        report = _make_report(0x43, 0x48, bytes(payload))
        self._send_acknowledged(report, "RunUntilThread ('CH')")

    def upload_and_debug(
        self,
        program: CompiledProgram,
        breakpoints: Sequence[int] | None = None,
        single_step: bool = False,
    ) -> None:
        """Convenience workflow: upload program to Dev Slot 255, configure breakpoints, and start.

        Args:
            program: Validated CompiledProgram package.
            breakpoints: Optional sequence of 16-bit bytecode entry addresses.
            single_step: If True, starts the interpreter already paused at the first instruction.
        """
        uploader = ProgramUploader(self._transport)
        uploader.upload_dev(program)

        if breakpoints is not None:
            self.set_breakpoints(breakpoints)

        self.start(single_step=single_step)

    def wait_for_state(
        self, target_state: InterpreterState | int, timeout_ms: int = 5000
    ) -> DebuggerTelemetryState:
        """Block until the interpreter transitions to target_state or timeout elapses.

        Args:
            target_state: Expected InterpreterState (e.g., InterpreterState.PAUSED).
            timeout_ms: Milliseconds before raising TimeoutError.

        Returns:
            Latest DebuggerTelemetryState snapshot.
        """
        expected = (
            InterpreterState(target_state)
            if isinstance(target_state, int)
            else target_state
        )
        deadline = time.monotonic() + (timeout_ms / 1000.0)
        while time.monotonic() < deadline:
            if self.telemetry.state == expected:
                return self.telemetry
            # Poll transport if transport is queue-backed
            resp = self._transport.receive_report(timeout_ms=50)
            if resp:
                self.process_report(resp)
            else:
                time.sleep(0.01)

        raise TimeoutError(
            f"Timed out waiting for interpreter to reach state {expected.name} "
            f"(current state: {self.telemetry.state.name})."
        )

    def wait_for_trap(self, timeout_ms: int = 5000) -> tuple[int, int]:
        """Wait for execution to hit a registered hardware breakpoint trap.

        Returns:
            Tuple of (thread_index, active_item_id).
        """
        self.wait_for_state(InterpreterState.PAUSED, timeout_ms=timeout_ms)
        # Drain any immediate subsequent telemetry report (e.g. Packet 3 containing thread items)
        resp = self._transport.receive_report(timeout_ms=50)
        if resp:
            self.process_report(resp)
        # Find first thread not idle (0xFFFF)
        for idx, item_id in enumerate(self.telemetry.thread_items):
            if item_id != 0xFFFF:
                return idx, item_id
        return 0, 0
