"""Typed Intermediate Representation (IR) for K'NEX controller bytecode.

Defines a clean, symbolic instruction model conforming to the PIC microcontroller
bytecode specification documented in REVERSE_ENGINEERING_GUIDE.md and disassembler.py.

Instead of manual byte counting, offset tracking, and ad-hoc fixup tables,
compilation passes can emit symbolic Instructions and Labels, which the two-pass
assembler (codegen.py) resolves into byte-exact machine code.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import IntEnum
from typing import Any, Sequence, Union


class Opcode(IntEnum):
    """K'NEX bytecode opcodes (low 7 bits of instruction header byte)."""
    THREAD_START = 0x01
    PROCEDURE_START = 0x02
    STOP_THREAD = 0x03
    STOP_ALL_THREADS = 0x04
    GOSUB = 0x05
    RETURN = 0x06
    NOP = 0x07
    SET_OUTPUTS = 0x08
    SET_MOTORS = 0x09
    OUTPUT_SOUND = 0x0A
    OUTPUT_IMAGE = 0x0B
    WAIT = 0x0C
    MAKE = 0x0D
    DECISION = 0x0E
    OUTPUT_TEXT = 0x0F


GOTO_FLAG = 0x80
PROGRAM_HEADER_LENGTH = 136
CONTROL_PROGRAM_CAPACITY = 0x8000  # 32 KB flash slot limit


@dataclass(frozen=True)
class Label:
    """Symbolic branch target label."""
    name: str

    def __repr__(self) -> str:
        return f"Label({self.name!r})"


OperandItem = Union[bytes, bytearray, int, Label]


@dataclass
class Instruction:
    """A symbolic bytecode instruction before address resolution.

    Attributes:
        opcode: Microcontroller opcode (1..15).
        compile_id: 16-bit flowchart step/item ID.
        operands: Raw byte chunks or symbolic Labels (e.g. false_target in DECISION).
        goto_target: Optional symbolic Label for an unconditional next/branch target (sets bit 7).
        comment: Human-readable diagnostic description.
        source_line: Optional high-level language source line number.
    """
    opcode: Opcode | int
    compile_id: int
    operands: list[OperandItem] = field(default_factory=list)
    goto_target: Label | None = None
    comment: str = ""
    source_line: int | None = None


@dataclass(frozen=True)
class DebugSymbol:
    """A compiled instruction address symbol for remote debugging and breakpoint traps."""
    address: int
    compile_id: int
    opcode: int
    mnemonic: str
    length: int
    source_line: int | None = None
    comment: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "address": self.address,
            "compile_id": self.compile_id,
            "opcode": int(self.opcode),
            "mnemonic": self.mnemonic,
            "length": self.length,
            "source_line": self.source_line,
            "comment": self.comment,
        }

    def add_operand_bytes(self, data: bytes | bytearray | Sequence[int]) -> Instruction:
        self.operands.append(bytes(data))
        return self

    def add_operand_label(self, label: Label) -> Instruction:
        self.operands.append(label)
        return self

    def set_goto(self, label: Label) -> Instruction:
        self.goto_target = label
        return self


@dataclass
class ProgramIR:
    """Container holding a sequence of symbolic instructions, labels, and hardware metadata."""
    instructions: list[Instruction | Label] = field(default_factory=list)
    program_name: str = "Blockly Program"
    required_motors: set[int] = field(default_factory=set)
    required_outputs: set[int] = field(default_factory=set)
    required_sensors: dict[int, int] = field(default_factory=dict)
    configured_sensor_leds: dict[int, bool] = field(default_factory=dict)
    configured_sensor_gains: dict[int, int] = field(default_factory=dict)
    subcharts: dict[str, Label] = field(default_factory=dict)
    thread_entries: list[Label] = field(default_factory=list)

    def add_instruction(self, instr: Instruction) -> Instruction:
        self.instructions.append(instr)
        return self

    def add_label(self, name_or_label: str | Label) -> Label:
        lbl = name_or_label if isinstance(name_or_label, Label) else Label(name_or_label)
        self.instructions.append(lbl)
        return lbl

    def mark_subchart(self, name: str, label: Label) -> None:
        self.subcharts[name] = label

    def add_thread_entry(self, label: Label) -> None:
        self.thread_entries.append(label)
