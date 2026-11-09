"""Unit tests for the compile-time CFG jump target and thread entry validator.

Verifies that the compiler detects dangling, unaligned, or corrupt jump targets
and thread table entries at compile time before packages are uploaded or run.
"""

from __future__ import annotations

import base64
import unittest
from knexflow_library.box import KnexBox
from knexflow_library.compiler import validate_bytecode_cfg


class CompilerCFGValidationTests(unittest.TestCase):
    def test_valid_program_passes_cfg_validation(self) -> None:
        box = KnexBox("ValidCFG")
        box.motor("A", speed=40)
        box.wait(1.0)
        box.stop_all()
        compiled = box.compile()
        manifest = compiled.to_manifest()
        # Should not raise
        validate_bytecode_cfg(manifest)

    def test_corrupt_goto_target_rejected(self) -> None:
        box = KnexBox("WhileLoop")
        with box.while_loop("distance(1) > 100", max_iterations=3):
            box.wait(1.0)
        compiled = box.compile()
        manifest = compiled.to_manifest()

        raw_control = bytearray(base64.b64decode(manifest["controlProgram"]))

        from knexflow_library.disassembler import disassemble_bytecode

        instructions = disassemble_bytecode(raw_control, usable_length=manifest["controlProgramLength"], strict=True)
        goto_inst = next((inst for inst in instructions if inst.goto_target is not None and inst.goto_target > 0), None)
        self.assertIsNotNone(goto_inst, "Expected at least one instruction with a goto target")

        # Corrupt the trailing 2-byte goto target to 0x0099 (153 is unaligned / middle of instruction)
        target_offset = goto_inst.offset + len(goto_inst.raw_bytes) - 2
        raw_control[target_offset] = 0x00
        raw_control[target_offset + 1] = 0x99
        manifest["controlProgram"] = base64.b64encode(raw_control).decode("ascii")

        with self.assertRaises(ValueError) as ctx:
            validate_bytecode_cfg(manifest)
        self.assertIn("does not land on a valid instruction boundary", str(ctx.exception))

    def test_corrupt_thread_entry_rejected(self) -> None:
        box = KnexBox("ThreadCheck")
        box.wait(0.5)
        box.stop_all()
        compiled = box.compile()
        manifest = compiled.to_manifest()

        raw_control = bytearray(base64.b64decode(manifest["controlProgram"]))
        # Thread 0 entry is at bytes 0..1 (0x0088 = 136)
        # Corrupt Thread 0 entry address to 0x0089 (137, unaligned)
        raw_control[0] = 0x00
        raw_control[1] = 0x89
        manifest["controlProgram"] = base64.b64encode(raw_control).decode("ascii")

        with self.assertRaises(ValueError) as ctx:
            validate_bytecode_cfg(manifest)
        self.assertIn("Thread 0 entry address", str(ctx.exception))
        self.assertIn("does not land on a valid instruction boundary", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
