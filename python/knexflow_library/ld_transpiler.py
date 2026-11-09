"""IEC 61131-3 Ladder Diagram (LD) Dual-Mode Transpiler & Compiler Lowering.

Translates bidirectional representations between:
 - IEC 61131-3 Ladder Diagram (LD) Graph Models (LadderDiagram)
 - Structured KinexBasic (.kbas) PLC Scan-Cycle Code
 - Standalone 32 KB binary K'NEX controller firmware image via compiler_flow
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Set, Tuple

from .ld_model import (
    BlockType,
    Coil,
    CoilType,
    Contact,
    ContactType,
    ElementType,
    FunctionBlock,
    LadderDiagram,
    ParallelBranch,
    Rung,
)
from .parser import compile_text


def tag_to_hardware_token(tag: str, diagram: Optional[LadderDiagram] = None) -> str:
    """Maps a PLC tag or address to a sanitized variable name or hardware input token."""
    if not tag:
        return "0"

    address = tag
    if diagram and hasattr(diagram, "resolve_address"):
        resolved = diagram.resolve_address(tag)
        if resolved:
            address = resolved
    elif diagram and hasattr(diagram, "tags"):
        if isinstance(diagram.tags, dict) and tag in diagram.tags:
            tag_def = diagram.tags[tag]
            if hasattr(tag_def, "address"):
                address = tag_def.address
            elif isinstance(tag_def, dict) and "address" in tag_def:
                address = tag_def["address"]

    # Direct %I1.x port mapping -> button(x)
    m_input = re.match(r"^%I1\.([1-6])$", address, re.IGNORECASE)
    if m_input:
        return f"button({m_input.group(1)})"

    # Direct %Q0.x port mapping -> motor_a, motor_b, etc.
    m_output = re.match(r"^%Q0\.([0-3])$", address, re.IGNORECASE)
    if m_output:
        port_letter = chr(ord("a") + int(m_output.group(1)))
        return f"motor_{port_letter}"

    # Function block output bit, e.g. T1.Q -> t1_q
    if "." in tag:
        return tag.replace(".", "_").lower()

    # Sanitized identifier
    return re.sub(r"[^a-zA-Z0-9_]", "_", tag).lower()


def tag_to_motor_port(tag: str, diagram: Optional[LadderDiagram] = None) -> Optional[str]:
    """Determines motor port letter ('A', 'B', 'C', 'D') from tag or address."""
    address = tag
    if diagram and hasattr(diagram, "resolve_address"):
        resolved = diagram.resolve_address(tag)
        if resolved:
            address = resolved
    elif diagram and hasattr(diagram, "tags"):
        if isinstance(diagram.tags, dict) and tag in diagram.tags:
            tag_def = diagram.tags[tag]
            if hasattr(tag_def, "address"):
                address = tag_def.address
            elif isinstance(tag_def, dict) and "address" in tag_def:
                address = tag_def["address"]

    m_output = re.match(r"^%Q0\.([0-3])$", address, re.IGNORECASE)
    if m_output:
        return chr(ord("A") + int(m_output.group(1)))
    return None


def tag_to_edge_var(tag: str, diagram: Optional[LadderDiagram] = None) -> str:
    """Generates register name for edge detection on a contact tag."""
    token = tag_to_hardware_token(tag, diagram)
    clean = re.sub(r"[^a-zA-Z0-9_]+", "_", token).rstrip("_")
    return clean + "_prev"


def contact_to_condition(contact: Contact, diagram: Optional[LadderDiagram] = None) -> str:
    """Translates a contact into a boolean condition expression string."""
    token = tag_to_hardware_token(contact.tag, diagram)
    prev_var = tag_to_edge_var(contact.tag, diagram)

    c_type = contact.contact_type
    if isinstance(c_type, str):
        c_type = ContactType(c_type)

    if c_type == ContactType.NO:
        return f"{token} == 1"
    elif c_type == ContactType.NC:
        return f"{token} == 0"
    elif c_type == ContactType.RISING:
        return f"({token} == 1 and {prev_var} == 0)"
    elif c_type == ContactType.FALLING:
        return f"({token} == 0 and {prev_var} == 1)"
    return f"{token} == 1"


def branch_to_condition(branch: ParallelBranch, diagram: Optional[LadderDiagram] = None) -> str:
    """Translates a parallel branch into an OR-grouped boolean expression."""
    branch_conditions = []
    for path in branch.branches:
        path_conditions = []
        for el in path:
            el_type = getattr(el, "type", "")
            if el_type == ElementType.CONTACT.value or isinstance(el, Contact):
                path_conditions.append(contact_to_condition(el, diagram))
            elif el_type == ElementType.BRANCH.value or isinstance(el, ParallelBranch):
                path_conditions.append(branch_to_condition(el, diagram))
            else:
                path_conditions.append("1 == 1")

        if not path_conditions:
            branch_conditions.append("1 == 1")
        elif len(path_conditions) == 1:
            branch_conditions.append(path_conditions[0])
        else:
            branch_conditions.append(f"({' and '.join(path_conditions)})")

    if not branch_conditions:
        return "1 == 1"
    if len(branch_conditions) == 1:
        return branch_conditions[0]
    return f"({' or '.join(branch_conditions)})"


def ld_to_kinexbasic(
    diagram: LadderDiagram,
    scan_rate_hz: int = 50,
    map_motors: bool = True,
    speed: int = 100,
) -> str:
    """Transpiles an IEC 61131-3 Ladder Diagram to KinexBasic PLC scan-cycle code.

    Args:
        diagram: LadderDiagram instance
        scan_rate_hz: Scan cycle frequency in Hertz (default 50 Hz = 20ms period)
        map_motors: Automatically emit motor forward/stop commands for %Q0.x outputs
        speed: Motor speed percentage (0-100)

    Returns:
        Structured KinexBasic source string ready for parsing and bytecode compilation.
    """
    dt_sec = f"{1.0 / scan_rate_hz:.2f}"
    dt_ms = int(round(1000.0 / scan_rate_hz))

    lines: List[str] = [
        "# ===================================================================",
        "# IEC 61131-3 Ladder Diagram Transpilation",
        f"# Title: {diagram.title or 'PLC Program'}",
    ]
    if diagram.description:
        lines.append(f"# Description: {diagram.description}")
    lines.extend([
        f"# Scan Frequency: {scan_rate_hz} Hz (Scan Period: {dt_sec}s / {dt_ms}ms)",
        "# ===================================================================",
        "",
    ])

    init_vars: Set[str] = set()
    edge_contacts: List[Tuple[str, str]] = []

    def scan_for_edges(el: Any) -> None:
        el_type = getattr(el, "type", "")
        if el_type == ElementType.CONTACT.value or isinstance(el, Contact):
            c_type = el.contact_type
            if isinstance(c_type, str):
                c_type = ContactType(c_type)
            if c_type in (ContactType.RISING, ContactType.FALLING):
                var_name = tag_to_edge_var(el.tag, diagram)
                raw_token = tag_to_hardware_token(el.tag, diagram)
                init_vars.add(var_name)
                edge_contacts.append((var_name, raw_token))
        elif el_type == ElementType.BRANCH.value or isinstance(el, ParallelBranch):
            for path in el.branches:
                for b_el in path:
                    scan_for_edges(b_el)

    for rung in diagram.rungs:
        for el in rung.elements:
            scan_for_edges(el)
            el_type = getattr(el, "type", "")
            if el_type == ElementType.COIL.value or isinstance(el, Coil):
                v_name = tag_to_hardware_token(el.tag, diagram)
                if v_name and not v_name.startswith("button("):
                    init_vars.add(v_name)
            elif el_type == ElementType.BLOCK.value or isinstance(el, FunctionBlock):
                block_var = tag_to_hardware_token(el.tag, diagram)
                b_type = el.block_type
                if isinstance(b_type, str):
                    b_type = BlockType(b_type)
                if b_type in (BlockType.TON, BlockType.TOF):
                    init_vars.add(f"{block_var}_et")
                    init_vars.add(f"{block_var}_q")
                    init_vars.add(f"{block_var}_running")
                elif b_type == BlockType.CTU:
                    init_vars.add(f"{block_var}_cv")
                    init_vars.add(f"{block_var}_q")
                    init_vars.add(f"{block_var}_prev")

    lines.append("# --- Initialization ---")
    if not init_vars:
        lines.append("set scan_active = 1")
    else:
        for v in sorted(init_vars):
            lines.append(f"set {v} = 0")
    lines.append("")

    lines.append("loop:")

    for r_idx, rung in enumerate(diagram.rungs):
        rung_title = getattr(rung, "title", None) or getattr(rung, "comment", None) or f"Rung {r_idx}"
        lines.append(f"    # {rung_title}")

        logic_elements: List[Any] = []
        output_elements: List[Any] = []

        for el in rung.elements:
            el_type = getattr(el, "type", "")
            if (
                el_type in (ElementType.CONTACT.value, ElementType.BRANCH.value)
                or isinstance(el, (Contact, ParallelBranch))
            ):
                logic_elements.append(el)
            else:
                output_elements.append(el)

        rung_condition = "1 == 1"
        if logic_elements:
            cond_parts = []
            for el in logic_elements:
                el_type = getattr(el, "type", "")
                if el_type == ElementType.CONTACT.value or isinstance(el, Contact):
                    cond_parts.append(contact_to_condition(el, diagram))
                elif el_type == ElementType.BRANCH.value or isinstance(el, ParallelBranch):
                    cond_parts.append(branch_to_condition(el, diagram))
                else:
                    cond_parts.append("1 == 1")
            rung_condition = " and ".join(cond_parts)

        if not output_elements:
            lines.append(f"    # Condition: {rung_condition}")
        else:
            for out_el in output_elements:
                el_type = getattr(out_el, "type", "")
                if el_type == ElementType.COIL.value or isinstance(out_el, Coil):
                    var_name = tag_to_hardware_token(out_el.tag, diagram)
                    motor_port = tag_to_motor_port(out_el.tag, diagram) if map_motors else None
                    c_type = out_el.coil_type
                    if isinstance(c_type, str):
                        c_type = CoilType(c_type)

                    if c_type == CoilType.NORMAL:
                        lines.append(f"    if {rung_condition}:")
                        lines.append(f"        set {var_name} = 1")
                        if motor_port:
                            lines.append(f"        motor {motor_port} forward {speed}")
                        lines.append("    else:")
                        lines.append(f"        set {var_name} = 0")
                        if motor_port:
                            lines.append(f"        stop motor {motor_port}")

                    elif c_type == CoilType.SET:
                        lines.append(f"    if {rung_condition}:")
                        lines.append(f"        set {var_name} = 1")
                        if motor_port:
                            lines.append(f"        motor {motor_port} forward {speed}")

                    elif c_type == CoilType.RESET:
                        lines.append(f"    if {rung_condition}:")
                        lines.append(f"        set {var_name} = 0")
                        if motor_port:
                            lines.append(f"        stop motor {motor_port}")

                    elif c_type == CoilType.NEGATED:
                        lines.append(f"    if {rung_condition}:")
                        lines.append(f"        set {var_name} = 0")
                        if motor_port:
                            lines.append(f"        stop motor {motor_port}")
                        lines.append("    else:")
                        lines.append(f"        set {var_name} = 1")
                        if motor_port:
                            lines.append(f"        motor {motor_port} forward {speed}")

                elif el_type == ElementType.BLOCK.value or isinstance(out_el, FunctionBlock):
                    block_var = tag_to_hardware_token(out_el.tag, diagram)
                    b_type = out_el.block_type
                    if isinstance(b_type, str):
                        b_type = BlockType(b_type)

                    if b_type == BlockType.TON:
                        pt_ms = out_el.parameters.get("PT", 1000) if out_el.parameters else 1000
                        lines.append(f"    if {rung_condition}:")
                        lines.append(f"        if not {block_var}_running == 1:")
                        lines.append(f"            set {block_var}_running = 1")
                        lines.append(f"            set {block_var}_et = 0")
                        lines.append(f"        set {block_var}_et = {block_var}_et + {dt_ms}")
                        lines.append(f"        if {block_var}_et >= {pt_ms}:")
                        lines.append(f"            set {block_var}_q = 1")
                        lines.append("        else:")
                        lines.append(f"            set {block_var}_q = 0")
                        lines.append("    else:")
                        lines.append(f"        set {block_var}_running = 0")
                        lines.append(f"        set {block_var}_et = 0")
                        lines.append(f"        set {block_var}_q = 0")

                    elif b_type == BlockType.CTU:
                        pv = out_el.parameters.get("PV", 5) if out_el.parameters else 5
                        lines.append(f"    if {rung_condition}:")
                        lines.append(f"        if {block_var}_prev == 0:")
                        lines.append(f"            set {block_var}_cv = {block_var}_cv + 1")
                        lines.append(f"        set {block_var}_prev = 1")
                        lines.append("    else:")
                        lines.append(f"        set {block_var}_prev = 0")
                        lines.append(f"    if {block_var}_cv >= {pv}:")
                        lines.append(f"        set {block_var}_q = 1")
                        lines.append("    else:")
                        lines.append(f"        set {block_var}_q = 0")

        lines.append("")

    if edge_contacts:
        lines.append("    # Update edge detection registers")
        for var_name, raw_token in edge_contacts:
            lines.append(f"    set {var_name} = {raw_token}")
        lines.append("")

    lines.append(f"    # Wait for next scan cycle period ({scan_rate_hz} Hz)")
    lines.append(f"    wait {dt_sec}")
    lines.append("")

    return "\n".join(lines)


def _split_top_level(text: str, op: str) -> List[str]:
    parts = []
    depth = 0
    last = 0
    op_regex = re.compile(rf"^\s+{op}\s+", re.IGNORECASE)

    i = 0
    while i < len(text):
        if text[i] == "(":
            depth += 1
        elif text[i] == ")":
            depth -= 1
        elif depth == 0:
            m = op_regex.match(text[i:])
            if m:
                parts.append(text[last:i].strip())
                i += len(m.group(0)) - 1
                last = i + 1
        i += 1
    parts.append(text[last:].strip())
    return [p for p in parts if p]


def _parse_contact_token(token: str) -> Optional[Contact]:
    clean = token.strip()
    if clean.startswith("(") and clean.endswith(")"):
        clean = clean[1:-1].strip()

    # Match button(N) pressed/rising or released/falling
    m_btn_edge = re.match(r"^button\s*\(\s*(\d+)\s*\)\s*(pressed|rising|released|falling)$", clean, re.IGNORECASE)
    if m_btn_edge:
        port = m_btn_edge.group(1)
        edge = m_btn_edge.group(2).lower()
        is_rising = edge in ("pressed", "rising")
        return Contact(
            contact_type=ContactType.RISING if is_rising else ContactType.FALLING,
            tag=f"%I1.{port}",
            label=f"Button {port} {'Rising' if is_rising else 'Falling'}",
        )

    # Match button(N) == 1 (NO) or == 0 (NC)
    m_btn = re.match(r"^button\s*\(\s*(\d+)\s*\)\s*(==|!=)\s*([01])$", clean, re.IGNORECASE)
    if m_btn:
        port = m_btn.group(1)
        op = m_btn.group(2)
        val = m_btn.group(3)
        is_no = (op == "==" and val == "1") or (op == "!=" and val == "0")
        return Contact(
            contact_type=ContactType.NO if is_no else ContactType.NC,
            tag=f"%I1.{port}",
            label=f"Button {port}",
        )

    # Match short button(N) or not button(N)
    m_btn_short = re.match(r"^(?:not\s+|!)?button\s*\(\s*(\d+)\s*\)$", clean, re.IGNORECASE)
    if m_btn_short:
        is_neg = bool(re.match(r"^(?:not\s+|!)", clean, re.IGNORECASE))
        port = m_btn_short.group(1)
        return Contact(
            contact_type=ContactType.NC if is_neg else ContactType.NO,
            tag=f"%I1.{port}",
            label=f"Button {port}",
        )

    # Match distance(N) < T, <= T, > T, >= T
    m_dist = re.match(r"^distance\s*\(\s*(\d+)\s*\)\s*(<|<=|>|>=|==)\s*(\d+)$", clean, re.IGNORECASE)
    if m_dist:
        port = m_dist.group(1)
        cmp_op = m_dist.group(2)
        thresh = m_dist.group(3)
        return Contact(
            contact_type=ContactType.NO,
            tag=f"%I2.{port}",
            label=f"Dist {port} {cmp_op} {thresh}mm",
        )

    # Match motor_X == 1 (NO) or == 0 (NC)
    m_motor = re.match(r"^motor_([a-d])\s*(==|!=)\s*([01])$", clean, re.IGNORECASE)
    if m_motor:
        port_letter = m_motor.group(1).upper()
        port_idx = ord(port_letter) - ord("A")
        op = m_motor.group(2)
        val = m_motor.group(3)
        is_no = (op == "==" and val == "1") or (op == "!=" and val == "0")
        return Contact(
            contact_type=ContactType.NO if is_no else ContactType.NC,
            tag=f"%Q0.{port_idx}",
            label=f"Motor {port_letter} Aux",
        )

    # Match short not motor_X
    m_motor_short = re.match(r"^(?:not\s+|!)?motor_([a-d])$", clean, re.IGNORECASE)
    if m_motor_short:
        is_neg = bool(re.match(r"^(?:not\s+|!)", clean, re.IGNORECASE))
        port_letter = m_motor_short.group(1).upper()
        port_idx = ord(port_letter) - ord("A")
        return Contact(
            contact_type=ContactType.NC if is_neg else ContactType.NO,
            tag=f"%Q0.{port_idx}",
            label=f"Motor {port_letter} Aux",
        )

    # Generic variable == 1 / == 0
    m_var = re.match(r"^([a-zA-Z0-9_]+)\s*(==|!=)\s*([01])$", clean)
    if m_var:
        var_name = m_var.group(1)
        op = m_var.group(2)
        val = m_var.group(3)
        is_no = (op == "==" and val == "1") or (op == "!=" and val == "0")
        return Contact(
            contact_type=ContactType.NO if is_no else ContactType.NC,
            tag=var_name,
            label=var_name,
        )

    return Contact(
        contact_type=ContactType.NO,
        tag=clean,
        label=clean,
    )


def _parse_single_or_branch(str_part: str, rung: Rung) -> None:
    clean = str_part.strip()
    if clean.startswith("(") and clean.endswith(")"):
        clean = clean[1:-1].strip()

    or_tokens = _split_top_level(clean, "or")
    if len(or_tokens) > 1:
        branch_paths = []
        for tok in or_tokens:
            path_elements = []
            sub_ands = _split_top_level(tok.strip(), "and")
            for sub_tok in sub_ands:
                contact = _parse_contact_token(sub_tok.strip())
                if contact:
                    path_elements.append(contact)
            branch_paths.append(path_elements)
        rung.add_element(ParallelBranch(branches=branch_paths))
    else:
        contact = _parse_contact_token(clean)
        if contact:
            rung.add_element(contact)


def _parse_condition_to_elements(cond_str: str, rung: Rung) -> None:
    and_tokens = _split_top_level(cond_str, "and")
    if len(and_tokens) > 1:
        for tok in and_tokens:
            _parse_single_or_branch(tok.strip(), rung)
    else:
        _parse_single_or_branch(cond_str.strip(), rung)


def kinexbasic_to_ld(
    source: str,
    title: str = "Imported Ladder Diagram",
    description: str = "Decompiled from KinexBasic control code",
) -> LadderDiagram:
    """Reverse-transpiles KinexBasic source into an IEC 61131-3 Ladder Diagram."""
    diagram = LadderDiagram(title=title, description=description)
    if not source:
        return diagram

    lines = [l.strip() for l in source.splitlines()]
    has_loop_in_doc = any(re.match(r"^loop\s*:$", l, re.IGNORECASE) for l in lines)
    in_loop = False
    rung_count = 0

    i = 0
    while i < len(lines):
        line = lines[i]
        if re.match(r"^loop\s*:$", line, re.IGNORECASE):
            in_loop = True
            i += 1
            continue

        cond_str: Optional[str] = None

        m_if = re.match(r"^if\s+(.+)\s*:$", line, re.IGNORECASE)
        m_while = re.match(r"^while\s+(.+)\s*:$", line, re.IGNORECASE)
        m_when_btn = re.match(r"^when\s+button\s*\(\s*(\d+)\s*\)\s*(pressed|released)\s*:$", line, re.IGNORECASE)
        m_when_dist = re.match(r"^when\s+distance\s*\(\s*(\d+)\s*\)\s*(<|<=|>|>=)\s*(\d+)\s*:$", line, re.IGNORECASE)

        if m_if:
            cond_str = m_if.group(1).strip()
        elif m_while:
            cond_str = m_while.group(1).strip()
        elif m_when_btn:
            edge = m_when_btn.group(2).lower()
            cond_str = f"button({m_when_btn.group(1)}) {edge}"
        elif m_when_dist:
            cond_str = f"distance({m_when_dist.group(1)}) {m_when_dist.group(2)} {m_when_dist.group(3)}"

        if cond_str:
            motor_port: Optional[str] = None
            is_set = False
            is_reset = False
            coil_tag = "%Q0.0"

            j = i + 1
            while j < len(lines) and not re.match(r"^(?:else|elif|endif|endwhen|endwhile|when|if|while|wait|loop)\b", lines[j], re.IGNORECASE):
                act_line = lines[j]
                m_motor = re.match(r"^motor\s+([A-D])\s+(?:forward|reverse)", act_line, re.IGNORECASE)
                m_stop = re.match(r"^(?:stop\s+motor\s+([A-D])|motor\s+([A-D])\s+stop|stop(?:\s+all)?)", act_line, re.IGNORECASE)
                m_set_var = re.match(r"^set\s+([a-zA-Z0-9_]+)\s*=\s*([01])", act_line, re.IGNORECASE)

                if m_motor:
                    motor_port = m_motor.group(1).upper()
                    port_idx = ord(motor_port) - ord("A")
                    coil_tag = f"%Q0.{port_idx}"
                    is_set = True
                elif m_stop:
                    motor_port = (m_stop.group(1) or m_stop.group(2) or "A").upper()
                    port_idx = ord(motor_port) - ord("A")
                    coil_tag = f"%Q0.{port_idx}"
                    is_reset = True
                elif m_set_var:
                    coil_tag = m_set_var.group(1)
                    if m_set_var.group(2) == "1":
                        is_set = True
                    else:
                        is_reset = True
                j += 1

            has_else = False
            k = j
            end_idx = j
            while k < len(lines):
                if re.match(r"^else\s*:$", lines[k], re.IGNORECASE):
                    has_else = True
                    e = k + 1
                    while e < len(lines) and not re.match(r"^(?:if|when|while|loop|endwhen|endwhile|endif)\b", lines[e], re.IGNORECASE):
                        e += 1
                    end_idx = e
                    break
                if re.match(r"^(?:if|when|while|loop|endwhen|endwhile|endif)\b", lines[k], re.IGNORECASE):
                    end_idx = k
                    break
                k += 1
                end_idx = k

            if end_idx < len(lines) and re.match(r"^(?:endwhen|endwhile|endif)\b", lines[end_idx], re.IGNORECASE):
                end_idx += 1

            coil_type = CoilType.NORMAL
            if not has_else:
                if is_set:
                    coil_type = CoilType.SET
                elif is_reset:
                    coil_type = CoilType.RESET

            rung = diagram.add_rung(f"Rung {rung_count}: Control for {coil_tag}")
            rung_count += 1

            _parse_condition_to_elements(cond_str, rung)

            rung.add_element(Coil(
                coil_type=coil_type,
                tag=coil_tag,
                label=f"Motor {motor_port}" if motor_port else coil_tag,
            ))
            i = end_idx
            continue

        if has_loop_in_doc and not in_loop:
            i += 1
            continue

        if not re.match(r"^(?:else|elif|endif|endwhen|endwhile|loop|wait|set\s+scan_active|#|//)\b", line, re.IGNORECASE) and len(line) > 0:
            if re.match(r"^set\s+(?:[a-zA-Z0-9_]+_(?:prev|et|q|running)|motor_[a-d]|scan_active)\b", line, re.IGNORECASE):
                i += 1
                continue
            m_motor = re.match(r"^motor\s+([A-D])\s+(?:forward|reverse)", line, re.IGNORECASE)
            m_stop = re.match(r"^(?:stop\s+motor\s+([A-D])|motor\s+([A-D])\s+stop|stop(?:\s+all)?)", line, re.IGNORECASE)
            m_set_var = re.match(r"^set\s+([a-zA-Z0-9_]+)\s*=\s*([01])", line, re.IGNORECASE)
            if m_motor:
                motor_port = m_motor.group(1).upper()
                port_idx = ord(motor_port) - ord("A")
                coil_tag = f"%Q0.{port_idx}"
                rung = diagram.add_rung(f"Rung {rung_count}: Run Motor {motor_port}")
                rung_count += 1
                rung.add_element(Contact(contact_type=ContactType.NO, tag="%AlwaysTrue", label="Always ON"))
                rung.add_element(Coil(coil_type=CoilType.NORMAL, tag=coil_tag, label=f"Motor {motor_port}"))
            elif m_stop:
                motor_port = (m_stop.group(1) or m_stop.group(2) or "A").upper()
                port_idx = ord(motor_port) - ord("A")
                coil_tag = f"%Q0.{port_idx}"
                rung = diagram.add_rung(f"Rung {rung_count}: Stop Motor {motor_port}")
                rung_count += 1
                rung.add_element(Contact(contact_type=ContactType.NO, tag="%AlwaysTrue", label="Always ON"))
                rung.add_element(Coil(coil_type=CoilType.RESET, tag=coil_tag, label=f"Motor {motor_port}"))
            elif m_set_var:
                var_tag = m_set_var.group(1)
                is_high = m_set_var.group(2) == "1"
                rung = diagram.add_rung(f"Rung {rung_count}: Set {var_tag}")
                rung_count += 1
                rung.add_element(Contact(contact_type=ContactType.NO, tag="%AlwaysTrue", label="Always ON"))
                rung.add_element(Coil(coil_type=CoilType.SET if is_high else CoilType.RESET, tag=var_tag, label=var_tag))
        i += 1

    return diagram


def compile_ld_to_bytecode(
    diagram: LadderDiagram,
    scan_rate_hz: int = 50,
    map_motors: bool = True,
    speed: int = 100,
) -> bytes:
    """Lowers an IEC 61131-3 Ladder Diagram directly to K'NEX controller 32 KB bytecode."""
    kbas_source = ld_to_kinexbasic(
        diagram,
        scan_rate_hz=scan_rate_hz,
        map_motors=map_motors,
        speed=speed,
    )
    compiled = compile_text(kbas_source)
    return compiled.bytecode
