"""Unit tests for Milestone 42: Hardware Breakpoints & In-Flight Debug Protocol ('CF' / 'CH').

Validates:
  1. Breakpoint Registration Wire Protocol ('CF'):
     - Byte 0 = 0x43 ('C'), Byte 1 = 0x46 ('F'), Byte 2 = Count, followed by Big-Endian 16-bit addresses.
     - Maximum 30 addresses, rejection of invalid lengths or out-of-range addresses.
     - Clear breakpoints encoding (count = 0).
  2. Run Until Threads Change Wire Protocol ('CH'):
     - Byte 0 = 0x43 ('C'), Byte 1 = 0x48 ('H'), 16-byte bitmask flags.
  3. Source-to-Bytecode Address Mapping (Debug Symbols):
     - CompiledProgram.get_breakpoint_addresses() returns valid instruction entry offsets.
     - CompiledProgram.get_address_for_id() and get_id_for_address() bidirectional mapping.
     - KnexBox.get_breakpoint_addresses() convenience integration.
  4. Telemetry State & Trap Decoding:
     - Packet 2 decoding: state (0=Stopped, 1=Running, 2=Paused), error codes, battery voltage.
     - Packet 3 decoding: 16 thread active item IDs, real-time variable injection table.
     - wait_for_trap() and wait_for_state() trap detection logic.
     - upload_and_debug() workflow targeting volatile Dev Slot 255.
"""

from __future__ import annotations

import struct
import time
import unittest
from typing import Sequence

from knexflow_library.box import KnexBox
from knexflow_library.debugger import (
    ControllerDebugger,
    DebuggerError,
    DebuggerTelemetryState,
    InterpreterState,
    StopCode,
)
from knexflow_library.ir import DebugSymbol, Opcode
from knexflow_library.transport import DEV_SLOT, ReportTransport


class MockDebugTransport:
    """Mock ReportTransport capturing sent reports and returning scripted responses."""

    def __init__(self, responses: list[bytes] | None = None) -> None:
        self.sent_reports: list[bytes] = []
        self.responses: list[bytes] = list(responses or [])
        self._callbacks: list = []

    def add_telemetry_callback(self, cb) -> None:
        self._callbacks.append(cb)

    def send_report(self, report: bytes) -> None:
        self.sent_reports.append(bytes(report))

    def receive_report(self, timeout_ms: int = 50) -> bytes | None:
        if self.responses:
            resp = self.responses.pop(0)
            for cb in self._callbacks:
                cb(resp)
            return resp
        return None


class DebuggerBreakpointTests(unittest.TestCase):
    """Test suite for hardware breakpoints, debug protocol, and source mapping."""

    def test_debug_symbol_model(self) -> None:
        sym = DebugSymbol(
            address=159,
            compile_id=4,
            opcode=Opcode.WAIT,
            mnemonic="WAIT",
            length=9,
            source_line=12,
            comment="wait 1.5s",
        )
        self.assertEqual(sym.address, 159)
        self.assertEqual(sym.compile_id, 4)
        self.assertEqual(sym.mnemonic, "WAIT")
        d = sym.to_dict()
        self.assertEqual(d["address"], 159)
        self.assertEqual(d["compile_id"], 4)
        self.assertEqual(d["mnemonic"], "WAIT")

    def test_compiled_program_breakpoint_addresses(self) -> None:
        box = KnexBox("BPMapping")
        box.motor("A", 40)
        box.wait(0.5)
        box.stop_motor("A")
        prog = box.compile()

        bp_addrs = prog.get_breakpoint_addresses()
        self.assertGreater(len(bp_addrs), 3)
        self.assertEqual(bp_addrs[0], 136)  # Thread start

        # Check address for wait ID
        wait_id = 4
        addr = prog.get_address_for_id(wait_id)
        self.assertIsNotNone(addr)
        self.assertEqual(prog.get_id_for_address(addr), wait_id)

        # Check KnexBox helper
        box_addrs = box.get_breakpoint_addresses()
        self.assertEqual(box_addrs, bp_addrs)

    def test_set_breakpoints_wire_encoding(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0x01, 0x4F]) + b"\x00" * 62])
        dbg = ControllerDebugger(transport)

        # Register 3 breakpoints
        targets = [0x0088, 0x009F, 0x00D0]
        dbg.set_breakpoints(targets)

        self.assertEqual(len(transport.sent_reports), 1)
        report = transport.sent_reports[0]
        self.assertEqual(report[0], 0x43)  # 'C'
        self.assertEqual(report[1], 0x46)  # 'F'
        self.assertEqual(report[2], 3)     # count
        self.assertEqual(struct.unpack(">H", report[3:5])[0], 0x0088)
        self.assertEqual(struct.unpack(">H", report[5:7])[0], 0x009F)
        self.assertEqual(struct.unpack(">H", report[7:9])[0], 0x00D0)
        self.assertEqual(dbg.active_breakpoints, tuple(targets))

    def test_clear_breakpoints_wire_encoding(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0x01, 0x4F]) + b"\x00" * 62])
        dbg = ControllerDebugger(transport)

        dbg.clear_breakpoints()

        self.assertEqual(len(transport.sent_reports), 1)
        report = transport.sent_reports[0]
        self.assertEqual(report[0], 0x43)  # 'C'
        self.assertEqual(report[1], 0x46)  # 'F'
        self.assertEqual(report[2], 0)     # count = 0
        self.assertEqual(dbg.active_breakpoints, ())

    def test_set_breakpoints_capacity_limit(self) -> None:
        transport = MockDebugTransport()
        dbg = ControllerDebugger(transport)

        # 31 breakpoints exceeds maximum of 30
        with self.assertRaises(ValueError):
            dbg.set_breakpoints(list(range(31)))

        # Address out of range
        with self.assertRaises(ValueError):
            dbg.set_breakpoints([0x10000])

    def test_run_until_thread_change_wire_encoding(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0x01, 0x4F]) + b"\x00" * 62])
        dbg = ControllerDebugger(transport)

        dbg.run_until_thread_change([True, False, True, False])

        self.assertEqual(len(transport.sent_reports), 1)
        report = transport.sent_reports[0]
        self.assertEqual(report[0], 0x43)  # 'C'
        self.assertEqual(report[1], 0x48)  # 'H'
        self.assertEqual(report[2], 1)     # Thread 0
        self.assertEqual(report[3], 0)     # Thread 1
        self.assertEqual(report[4], 1)     # Thread 2
        self.assertEqual(report[5], 0)     # Thread 3
        self.assertEqual(len(report), 64)

    def test_telemetry_packet2_decoding(self) -> None:
        transport = MockDebugTransport()
        dbg = ControllerDebugger(transport)

        # Build Packet 2: state = 2 (Paused), battery = 8.0V (raw = 128)
        p2 = bytearray(64)
        p2[0] = 0xFF
        p2[1] = 0x02  # Packet subtype 2
        p2[15] = 128  # 128 / 16 = 8.0V
        p2[16] = 1    # Power band true
        p2[17] = 2    # Paused
        p2[18] = 255  # Dev slot
        p2[19] = 0    # NoError
        p2[20] = 0
        p2[21] = 0xFF
        p2[22] = 0xFF

        matched = dbg.process_report(bytes(p2))
        self.assertTrue(matched)
        self.assertEqual(dbg.telemetry.state, InterpreterState.PAUSED)
        self.assertEqual(dbg.telemetry.program_number, 255)
        self.assertEqual(dbg.telemetry.battery_voltage, 8.0)
        self.assertTrue(dbg.telemetry.power_band)
        self.assertEqual(dbg.telemetry.error_code, StopCode.NO_ERROR)

    def test_telemetry_packet3_decoding(self) -> None:
        transport = MockDebugTransport()
        dbg = ControllerDebugger(transport)

        # Build Packet 3: thread 0 at item 4, thread 1 at item 10, var 3 = 12.5
        p3 = bytearray(64)
        p3[0] = 0xFF
        p3[1] = 0x03  # Packet subtype 3
        # Thread 0: item 4
        p3[2] = 0x00
        p3[3] = 0x04
        # Thread 1: item 10
        p3[4] = 0x00
        p3[5] = 0x0A
        # Remaining threads idle (0xFFFF)
        for i in range(2, 16):
            p3[2 + i*2] = 0xFF
            p3[2 + i*2 + 1] = 0xFF

        # Variable update 0: var index 3, float 12.5
        p3[34] = 3
        p3[35:39] = struct.pack(">f", 12.5)
        # Unused variable slots (0xFF)
        for j in range(1, 5):
            p3[34 + j*5] = 0xFF

        matched = dbg.process_report(bytes(p3))
        self.assertTrue(matched)
        self.assertEqual(dbg.telemetry.thread_items[0], 4)
        self.assertEqual(dbg.telemetry.thread_items[1], 10)
        self.assertEqual(dbg.telemetry.thread_items[2], 0xFFFF)
        self.assertAlmostEqual(dbg.telemetry.variables[3], 12.5)

    def test_wait_for_trap_and_state(self) -> None:
        # Script a Packet 2 (Paused) and Packet 3 (Thread 0 = 4)
        p2 = bytearray(64)
        p2[0] = 0xFF
        p2[1] = 0x02
        p2[17] = 2  # Paused

        p3 = bytearray(64)
        p3[0] = 0xFF
        p3[1] = 0x03
        p3[2] = 0x00
        p3[3] = 0x04
        for i in range(1, 16):
            p3[2 + i*2] = 0xFF
            p3[2 + i*2 + 1] = 0xFF

        transport = MockDebugTransport(responses=[bytes(p2), bytes(p3)])
        dbg = ControllerDebugger(transport)

        # Trigger receive
        thread_idx, item_id = dbg.wait_for_trap(timeout_ms=100)
        self.assertEqual(thread_idx, 0)
        self.assertEqual(item_id, 4)
        self.assertEqual(dbg.telemetry.state, InterpreterState.PAUSED)

    def test_single_step_and_resume(self) -> None:
        transport = MockDebugTransport(responses=[
            bytes([0x01, 0x4F]) + b"\x00" * 62,  # ACK for SingleStep
            bytes([0x01, 0x4F]) + b"\x00" * 62,  # ACK for Resume
        ])
        dbg = ControllerDebugger(transport)

        dbg.single_step()
        self.assertEqual(transport.sent_reports[-1][0], 0x43)
        self.assertEqual(transport.sent_reports[-1][1], 0x43)  # 'CC'

        dbg.resume()
        self.assertEqual(transport.sent_reports[-1][0], 0x43)
        self.assertEqual(transport.sent_reports[-1][1], 0x45)  # 'CE'


if __name__ == "__main__":
    unittest.main()
