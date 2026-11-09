"""Bytecode disassembler for K'NEX controller packages.

The opcode table and operand layouts follow the encodings documented in
``REVERSE_ENGINEERING_GUIDE.md`` ("Interpreter opcode map" and
"Sound-output instruction") and the byte emitters in ``compiler.py``, which
are verified byte-for-byte against official compiler fixtures.

Instruction layout::

    header (1 byte)   low 7 bits = opcode, bit 7 = a 2-byte goto address
                      follows the operands
    compile ID (2)    big-endian flowchart item ID
    operands (n)      opcode-specific; numeric operands are RPN expressions
    goto (2, opt.)    big-endian absolute address when header bit 7 is set

RPN expressions are byte streams terminated by ``0x10``::

    01 +   02 -   03 *   04 /   05 negate
    06 <var-id>        read variable
    07 <float32 BE>    push constant
    08 <input-id>      read input (port-1 = sensor value, 0x60+port-1 = button)

The disassembler never guesses. Any byte outside ``0x01..0x0F`` stops
decoding. With ``strict=True`` this raises :class:`DisassemblyError`;
otherwise the remaining bytes are reported as one ``DATA`` record.
"""

from __future__ import annotations

import struct
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .packages import CompiledProgram

PROGRAM_HEADER_LENGTH = 136

#: Interpreter opcode map (low seven bits of the instruction header byte).
OPCODE_NAMES: dict[int, str] = {
    0x01: "THREAD_START",
    0x02: "PROCEDURE_START",
    0x03: "STOP_THREAD",
    0x04: "STOP_ALL_THREADS",
    0x05: "GOSUB",
    0x06: "RETURN",
    0x07: "NOP",
    0x08: "SET_OUTPUTS",
    0x09: "SET_MOTORS",
    0x0A: "OUTPUT_SOUND",
    0x0B: "OUTPUT_IMAGE",
    0x0C: "WAIT",
    0x0D: "MAKE",
    0x0E: "DECISION",
    0x0F: "OUTPUT_TEXT",
}

GOTO_FLAG = 0x80
RPN_END = 0x10

COMPARISONS = {0: "==", 1: "!=", 2: ">", 3: ">=", 4: "<", 5: "<="}
MOTOR_ACTIONS = {1: "run", 3: "rotations"}
MOTOR_DIRECTIONS = {0: "stop", 1: "fwd", 2: "rev"}
OUTPUT_VALUES = {0: "off", 1: "red", 4: "green", 5: "yellow", 0x80: "unchanged"}
SOUND_ACTIONS = {0: "once", 1: "once-wait", 2: "loop", 3: "stop"}
_RPN_BINARY = {0x01: "+", 0x02: "-", 0x03: "*", 0x04: "/"}


class DisassemblyError(ValueError):
    """Raised when bytecode cannot be decoded without guessing."""


@dataclass(frozen=True)
class DisassembledInstruction:
    """A decoded instruction within K'NEX controller bytecode."""

    offset: int
    opcode: int
    mnemonic: str
    raw_bytes: bytes
    description: str
    compile_id: int | None = None
    goto_target: int | None = None
    operands: dict[str, Any] = field(default_factory=dict)

    @property
    def length(self) -> int:
        return len(self.raw_bytes)

    def branch_targets(self) -> list[int]:
        """Absolute addresses this instruction may transfer control to."""
        targets = []
        for key in ("false_target", "target"):
            if isinstance(self.operands.get(key), int):
                targets.append(self.operands[key])
        if self.goto_target is not None:
            targets.append(self.goto_target)
        return targets

    def format_line(self) -> str:
        """Format as a single assembly listing line."""
        hex_str = self.raw_bytes.hex().upper()
        if len(hex_str) > 16:
            hex_str = hex_str[:14] + ".."
        text = f"0x{self.offset:04X}:  {hex_str:<16}  {self.mnemonic:<17} {self.description}"
        if self.goto_target is not None:
            text += f"  -> goto 0x{self.goto_target:04X}"
        return text.rstrip()


@dataclass(frozen=True)
class ProgramHeader:
    """Fields decoded from the fixed 136-byte control-program header."""

    header_length: int
    name: str
    compiled_at: tuple[int, int, int, int, int, int]
    motor_ports: tuple[str, ...]
    output_channels: tuple[int, ...]
    sensor_ids: dict[int, int]
    sensor_config: dict[int, dict[str, Any]]
    thread_entries: tuple[int, ...] = field(default_factory=tuple)


def parse_program_header(control_program: bytes | bytearray) -> ProgramHeader:
    """Decode the control-program header fields written by the compiler."""
    data = bytes(control_program)
    if len(data) < PROGRAM_HEADER_LENGTH:
        raise DisassemblyError("Control program is shorter than the 136-byte header.")
    name_length = min(data[71], (PROGRAM_HEADER_LENGTH - 72) // 2)
    name = data[72 : 72 + name_length * 2].decode("utf-16-be", errors="replace")
    sensor_config = {}
    for port in range(1, 7):
        value = data[56 + port - 1]
        if value:
            sensor_config[port] = {"led": bool(value & 0x80), "gain": value & 0x03}
    thread_entries = tuple(
        int.from_bytes(data[i * 2 : i * 2 + 2], "big")
        for i in range(16)
    )
    return ProgramHeader(
        header_length=int.from_bytes(data[0:2], "big"),
        name=name,
        compiled_at=tuple(data[65:71]),  # type: ignore[arg-type]
        motor_ports=tuple("ABCD"[i] for i in range(4) if data[40 + i]),
        output_channels=tuple(ch for ch in range(2) if data[48 + ch]),
        sensor_ids={port: data[31 + port] for port in range(1, 7) if data[31 + port]},
        sensor_config=sensor_config,
        thread_entries=thread_entries,
    )


class _Reader:
    def __init__(self, data: bytes, position: int, end: int) -> None:
        self.data = data
        self.position = position
        self.end = end

    def byte(self, what: str) -> int:
        if self.position >= self.end:
            raise DisassemblyError(f"Truncated instruction while reading {what}.")
        value = self.data[self.position]
        self.position += 1
        return value

    def word(self, what: str) -> int:
        return (self.byte(what) << 8) | self.byte(what)

    def take(self, count: int, what: str) -> bytes:
        if self.position + count > self.end:
            raise DisassemblyError(f"Truncated instruction while reading {what}.")
        value = self.data[self.position : self.position + count]
        self.position += count
        return value

    def rpn(self, what: str) -> str:
        """Decode an RPN expression and return it as infix text."""
        stack: list[str] = []
        while True:
            op = self.byte(what)
            if op == RPN_END:
                break
            if op == 0x07:
                (value,) = struct.unpack(">f", self.take(4, what))
                stack.append(f"{value:g}")
            elif op == 0x06:
                var_idx = self.byte(what)
                if var_idx == 0xFA:
                    stack.append("elapsed_time()")
                elif var_idx == 0xFB:
                    stack.append("random()")
                elif var_idx == 0xFC:
                    stack.append("token_fc()")
                elif var_idx == 0xFD:
                    stack.append("token_fd()")
                else:
                    stack.append(f"var{var_idx}")
            elif op == 0x08:
                stack.append(_input_name(self.byte(what)))
            elif op in _RPN_BINARY:
                if len(stack) < 2:
                    raise DisassemblyError(f"Stack underflow in {what} expression.")
                right, left = stack.pop(), stack.pop()
                stack.append(f"({left} {_RPN_BINARY[op]} {right})")
            elif op == 0x05:
                if not stack:
                    raise DisassemblyError(f"Stack underflow in {what} expression.")
                stack.append(f"-{stack.pop()}")
            else:
                raise DisassemblyError(f"Unknown RPN opcode 0x{op:02X} in {what} expression.")
        if len(stack) != 1:
            raise DisassemblyError(f"{what} expression leaves {len(stack)} values on the stack.")
        text = stack[0]
        return text[1:-1] if text.startswith("(") and text.endswith(")") else text


def _input_name(input_id: int) -> str:
    op_type = input_id & 0xF0
    channel = input_id & 0x0F
    port = channel + 1
    if op_type == 0x00:
        return f"sensor({port})"
    elif op_type == 0x10:
        return f"color1({port})"
    elif op_type == 0x20:
        return f"color2({port})"
    elif op_type == 0x30:
        return f"light1({port})"
    elif op_type == 0x40:
        return f"light2({port})"
    elif op_type == 0x50:
        return f"light_diff({port})"
    elif op_type == 0x60:
        return f"button({port})"
    elif op_type == 0x70:
        if channel == 6:
            return "mic()"
        return f"sound({port})"
    elif op_type == 0x90:
        motor_char = "ABCD"[channel] if channel < 4 else str(channel)
        return f"motor_speed('{motor_char}')"
    elif op_type == 0xA0:
        motor_char = "ABCD"[channel] if channel < 4 else str(channel)
        return f"motor_dir('{motor_char}')"
    elif op_type == 0xB0:
        return f"output_color({channel})"
    elif op_type == 0xC0:
        return f"color_range({port})"
    return f"input(0x{input_id:02X})"


def _decode_operands(op: int, r: _Reader) -> tuple[str, dict[str, Any]]:
    if op in (0x01, 0x02, 0x03, 0x04, 0x06, 0x07):
        return "", {}

    if op == 0x05:
        target = r.word("gosub target")
        count = r.rpn("call count")
        return f"call 0x{target:04X} x {count}", {"target": target, "count": count}

    if op == 0x08:
        values = [r.byte("output value") for _ in range(2)]
        parts = [
            f"ch{ch}={OUTPUT_VALUES.get(v, f'0x{v:02X}')}" for ch, v in enumerate(values)
        ]
        return " ".join(parts), {"outputs": values}

    if op == 0x09:
        action = r.byte("motor action")
        amount = r.rpn("motor action amount")
        wait_mask = r.byte("motor wait mask")
        count = r.byte("motor count")
        motors = []
        for _ in range(count):
            index = r.byte("motor index")
            direction = r.byte("motor direction")
            speed = r.rpn("motor speed")
            motors.append({"port": "ABCD"[index] if index < 4 else index,
                           "direction": MOTOR_DIRECTIONS.get(direction, direction),
                           "speed": speed})
        action_name = MOTOR_ACTIONS.get(action, f"action{action}")
        text = action_name + (f" {amount}" if action == 3 else "")
        text += " " + ", ".join(f"{m['port']}:{m['direction']}@{m['speed']}" for m in motors)
        if wait_mask:
            waits = "".join("ABCD"[i] for i in range(4) if wait_mask & (1 << i))
            text += f" wait={waits}"
        return text, {"action": action, "amount": amount, "wait_mask": wait_mask, "motors": motors}

    if op == 0x0A:
        sound_id = r.byte("sound ID")
        action = r.byte("sound action")
        volume = r.byte("sound volume")
        return (
            f"sound={sound_id} {SOUND_ACTIONS.get(action, f'action{action}')} volume={volume}",
            {"sound_id": sound_id, "action": action, "volume": volume},
        )

    if op == 0x0C:
        seconds = r.rpn("wait duration")
        return f"{seconds} s", {"seconds": seconds}

    if op == 0x0D:
        mode = r.byte("make mode")
        variable = r.byte("variable ID")
        value = r.rpn("make value")
        prefix = "" if mode == 1 else f"mode{mode} "
        return f"{prefix}var{variable} = {value}", {"mode": mode, "variable": variable, "value": value}

    if op == 0x0E:
        comparison = r.byte("comparison")
        left = r.rpn("decision left")
        right = r.rpn("decision right")
        false_target = r.word("decision false target")
        symbol = COMPARISONS.get(comparison, f"cmp{comparison}")
        return (
            f"if {left} {symbol} {right} else 0x{false_target:04X}",
            {"comparison": comparison, "left": left, "right": right, "false_target": false_target},
        )

    if op == 0x0B:
        selector = r.byte("image selector")
        if selector == 0xFF:
            return "clear", {"selector": 0xFF, "clear": True}
        return f"img={selector}", {"selector": selector, "image_index": selector}

    if op == 0x0F:
        line_count = r.byte("text line count")
        if line_count == 0:
            return "clear", {"lines": {}}
        lines: dict[int, str] = {}
        for line in range(line_count):
            if r.byte("text line flag"):
                length = r.byte("text length") & 0x7F
                lines[line] = r.take(length * 2, "text").decode("utf-16-be", errors="replace")
        text = " ".join(f"L{n}={value!r}" for n, value in lines.items())
        return text, {"lines": lines}

    raise DisassemblyError(
        f"Operand layout for opcode 0x{op:02X} ({OPCODE_NAMES.get(op, 'unknown')}) is not documented."
    )


def disassemble_bytecode(
    control_program: bytes | bytearray,
    usable_length: int | None = None,
    *,
    strict: bool = False,
) -> list[DisassembledInstruction]:
    """Disassemble K'NEX controller bytecode into structured instructions.

    ``usable_length`` is the package's ``controlProgramLength``. When omitted,
    decoding stops at the first zero byte where an instruction is expected
    (the unused capacity is zero-filled).
    """
    data = bytes(control_program)
    end = len(data) if usable_length is None else min(usable_length, len(data))
    instructions: list[DisassembledInstruction] = []
    offset = PROGRAM_HEADER_LENGTH

    while offset < end:
        header = data[offset]
        if header == 0 and usable_length is None:
            break
        op = header & 0x7F
        try:
            if op not in OPCODE_NAMES:
                raise DisassemblyError(f"Invalid opcode byte 0x{header:02X} at 0x{offset:04X}.")
            reader = _Reader(data, offset + 1, end)
            compile_id = reader.word("compile ID")
            description, operands = _decode_operands(op, reader)
            goto_target = reader.word("goto address") if header & GOTO_FLAG else None
        except DisassemblyError as error:
            if strict:
                raise DisassemblyError(f"At 0x{offset:04X}: {error}") from error
            instructions.append(
                DisassembledInstruction(
                    offset=offset,
                    opcode=header,
                    mnemonic="DATA",
                    raw_bytes=data[offset:end],
                    description=f"{end - offset} undecoded byte(s): {error}",
                )
            )
            break

        prefix = f"id={compile_id}"
        instructions.append(
            DisassembledInstruction(
                offset=offset,
                opcode=op,
                mnemonic=OPCODE_NAMES[op],
                raw_bytes=data[offset : reader.position],
                description=f"{prefix} {description}".rstrip(),
                compile_id=compile_id,
                goto_target=goto_target,
                operands=operands,
            )
        )
        offset = reader.position

    return instructions


def disassemble_program(program: CompiledProgram, *, strict: bool = False) -> str:
    """Disassemble a CompiledProgram into a formatted assembly listing."""
    header = parse_program_header(program.control_program)
    instructions = disassemble_bytecode(
        program.control_program, usable_length=program.control_program_length, strict=strict
    )
    year, month, day, hour, minute, second = header.compiled_at
    sensors = ", ".join(f"{port}:id{sid}" for port, sid in header.sensor_ids.items()) or "none"
    lines = [
        "; ===================================================================",
        f"; Disassembly: {program.name}",
        f"; Compiler:    {program.compiler}",
        f"; Header name: {header.name!r}  compiled 20{year:02d}-{month:02d}-{day:02d} "
        f"{hour:02d}:{minute:02d}:{second:02d}",
        f"; Size:        {program.control_program_length} bytes "
        f"(header {PROGRAM_HEADER_LENGTH}, code {max(0, program.control_program_length - PROGRAM_HEADER_LENGTH)})",
        f"; Requires:    motors {''.join(header.motor_ports) or 'none'}; "
        f"outputs {list(header.output_channels) or 'none'}; sensors {sensors}",
        f"; Sounds:      {len(program.sounds)} asset(s) ({program.sound_length} bytes)",
    ]
    active_threads = [(idx, addr) for idx, addr in enumerate(header.thread_entries) if addr != 0]
    if len(active_threads) > 1:
        thread_info = ", ".join(f"Thread {idx} @ 0x{addr:04X}" for idx, addr in active_threads)
        lines.append(f"; Threads:     {len(active_threads)} active ({thread_info})")
    lines.extend([
        "; ===================================================================",
        "",
        "; Offset   Hex                Mnemonic          Operands",
        "; -------------------------------------------------------------------",
    ])
    targets = {t for inst in instructions for t in inst.branch_targets()}
    thread_entry_map = {addr: idx for idx, addr in enumerate(header.thread_entries) if addr != 0}
    for inst in instructions:
        if inst.offset in thread_entry_map:
            t_idx = thread_entry_map[inst.offset]
            lines.append(f"THREAD_{t_idx}_ENTRY:")
        elif inst.offset in targets:
            lines.append(f"L_{inst.offset:04X}:")
        lines.append(inst.format_line())
    undecoded = [inst for inst in instructions if inst.mnemonic == "DATA"]
    if undecoded:
        lines.append("")
        lines.append(f"; WARNING: decoding stopped at 0x{undecoded[0].offset:04X}; see DATA record.")
    return "\n".join(lines)
