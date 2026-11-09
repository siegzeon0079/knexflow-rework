"""Two-pass label-resolving assembler for K'NEX controller bytecode.

Converts a symbolic ProgramIR into byte-exact machine code, calculating instruction
boundaries and resolving all branch/goto target Labels to their absolute 16-bit
flash memory addresses.
"""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from .ir import (
    CONTROL_PROGRAM_CAPACITY,
    GOTO_FLAG,
    Instruction,
    Label,
    Opcode,
    ProgramIR,
    PROGRAM_HEADER_LENGTH,
)

MAX_COMPILER_NAME_LENGTH = 25


class AssemblyError(ValueError):
    """Raised when symbolic IR fails assembly or validation."""


def assemble_ir(
    ir: ProgramIR,
    base_address: int = PROGRAM_HEADER_LENGTH,
) -> tuple[bytearray, dict[str, int]]:
    """Assemble a ProgramIR into raw bytecode using a two-pass algorithm.

    Args:
        ir: ProgramIR instance containing instructions and symbolic labels.
        base_address: Starting flash memory address (default 136 for main bytecode).

    Returns:
        tuple of (assembled_bytecode, resolved_label_addresses)

    Raises:
        AssemblyError: If an undefined label is referenced or instruction format is invalid.
    """
    label_addresses: dict[str, int] = {}

    # ─────────────────────────────────────────────────────────────
    # PASS 1: Calculate instruction boundaries and record label addresses
    # ─────────────────────────────────────────────────────────────
    current_address = base_address

    for item in ir.instructions:
        if isinstance(item, Label):
            if item.name in label_addresses:
                raise AssemblyError(f"Duplicate label definition: {item.name!r}")
            label_addresses[item.name] = current_address
            continue

        if not isinstance(item, Instruction):
            raise AssemblyError(f"Unexpected item in ProgramIR instructions: {type(item)}")

        # 1 byte header + 2 bytes compile_id
        instr_len = 3

        # Add operands length
        for op in item.operands:
            if isinstance(op, (bytes, bytearray)):
                instr_len += len(op)
            elif isinstance(op, int):
                instr_len += 1
            elif isinstance(op, Label):
                instr_len += 2  # 16-bit big-endian address
            else:
                raise AssemblyError(f"Unsupported operand type: {type(op)} in instruction {item}")

        # Add 2-byte goto address if goto_target is present
        if item.goto_target is not None:
            instr_len += 2

        current_address += instr_len

    # ─────────────────────────────────────────────────────────────
    # PASS 2: Emit binary machine code, resolving symbolic labels
    # ─────────────────────────────────────────────────────────────
    code = bytearray()

    for item in ir.instructions:
        if isinstance(item, Label):
            continue

        # Header byte (low 7 bits = opcode, bit 7 = goto flag)
        opcode_val = int(item.opcode)
        if not (1 <= opcode_val <= 0x0F):
            raise AssemblyError(f"Opcode out of range (1..15): {opcode_val}")

        header = opcode_val
        if item.goto_target is not None:
            header |= GOTO_FLAG
        code.append(header)

        # 2 bytes compile ID
        code.extend(item.compile_id.to_bytes(2, "big"))

        # Operands
        for op in item.operands:
            if isinstance(op, (bytes, bytearray)):
                code.extend(op)
            elif isinstance(op, int):
                code.append(op & 0xFF)
            elif isinstance(op, Label):
                if op.name not in label_addresses:
                    raise AssemblyError(f"Undefined label referenced in operand: {op.name!r}")
                target_addr = label_addresses[op.name]
                code.extend(target_addr.to_bytes(2, "big"))

        # Goto target address
        if item.goto_target is not None:
            target_name = item.goto_target.name
            if target_name not in label_addresses:
                raise AssemblyError(f"Undefined goto target label: {target_name!r}")
            target_addr = label_addresses[target_name]
            code.extend(target_addr.to_bytes(2, "big"))

    expected_len = current_address - base_address
    if len(code) != expected_len:
        raise AssemblyError(
            f"Pass 2 length ({len(code)}) does not match Pass 1 calculated length ({expected_len})."
        )

    return code, label_addresses


def build_control_program(
    ir: ProgramIR,
    timestamp: datetime | None = None,
    base_address: int = PROGRAM_HEADER_LENGTH,
) -> tuple[bytearray, dict[str, int]]:
    """Assemble ProgramIR and wrap with the official 136-byte controller header.

    Args:
        ir: ProgramIR instance.
        timestamp: Compilation timestamp (default: datetime.now().astimezone()).
        base_address: Base bytecode address (default 136).

    Returns:
        tuple of (full_control_program_bytes, resolved_labels)
    """
    code, label_map = assemble_ir(ir, base_address=base_address)

    total_len = base_address + len(code)
    if total_len > CONTROL_PROGRAM_CAPACITY:
        raise AssemblyError(f"Compiled control program exceeds controller capacity ({total_len} > {CONTROL_PROGRAM_CAPACITY}).")

    ts = timestamp or datetime.now().astimezone()
    safe_name = (ir.program_name.strip() or "Blockly Program")[:MAX_COMPILER_NAME_LENGTH]

    control = bytearray(CONTROL_PROGRAM_CAPACITY)
    control[0:2] = base_address.to_bytes(2, "big")

    # Timestamp in header: YY, MM, DD, HH, MM, SS
    control[65:71] = bytes((
        ts.year % 100,
        ts.month,
        ts.day,
        ts.hour,
        ts.minute,
        ts.second,
    ))

    # UTF-16BE encoded program name
    encoded_name = safe_name.encode("utf-16-be")
    control[71] = len(safe_name)
    control[72 : 72 + len(encoded_name)] = encoded_name

    # Payload bytecode
    control[base_address : base_address + len(code)] = code

    # Hardware configuration bitmasks
    for motor_index in ir.required_motors:
        if 0 <= motor_index < 4:
            control[40 + motor_index] = 16  # Active motor mask

    for output_channel in ir.required_outputs:
        if 0 <= output_channel < 4:
            control[48 + output_channel] = 32  # Active output mask

    for port, sensor_id in ir.required_sensors.items():
        if 1 <= port <= 6:
            control[31 + port] = sensor_id

    for port in range(1, 7):
        val = 0
        if ir.configured_sensor_leds.get(port, False):
            val |= 0x80  # White illumination LED active
        val |= ir.configured_sensor_gains.get(port, 0)
        control[56 + (port - 1)] = val

    return control, label_map
