"""IEC 61131-3 Ladder Diagram (LD) Core Graph Model & Scan-Cycle Evaluator.

Pure, stdlib-only industrial ladder logic graph representation and deterministic
PLC scan-cycle simulator for K'NEX Flow mechatronics and automation.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple, Union


class ContactType(str, Enum):
    NO = "NO"            # Normally Open: --[ ]--
    NC = "NC"            # Normally Closed: --[/]--
    RISING = "RISING"    # Positive transition: --[P]--
    FALLING = "FALLING"  # Negative transition: --[N]--


class CoilType(str, Enum):
    NORMAL = "NORMAL"    # Normal coil: --( )--
    NEGATED = "NEGATED"  # Inverted coil: --(/)--
    SET = "SET"          # Latch / Set: --(S)--
    RESET = "RESET"      # Unlatch / Reset: --(R)--


class BlockType(str, Enum):
    TON = "TON"          # Timer On-Delay
    TOF = "TOF"          # Timer Off-Delay
    CTU = "CTU"          # Count-Up Counter
    CMP = "CMP"          # Comparison Block


class ElementType(str, Enum):
    CONTACT = "contact"
    COIL = "coil"
    BRANCH = "branch"
    BLOCK = "block"


_id_counter = 0


def _generate_id(prefix: str = "elem") -> str:
    global _id_counter
    _id_counter += 1
    return f"{prefix}_{int(time.time() * 1000)}_{_id_counter}"


@dataclass
class Contact:
    tag: str = "%I1.1"
    contact_type: ContactType = ContactType.NO
    id: str = field(default_factory=lambda: _generate_id("c"))
    label: str = ""
    description: str = ""
    type: str = ElementType.CONTACT.value

    def __post_init__(self) -> None:
        if isinstance(self.contact_type, str):
            val = self.contact_type.upper()
            if val == "P":
                self.contact_type = ContactType.RISING
            elif val == "N":
                self.contact_type = ContactType.FALLING
            else:
                self.contact_type = ContactType(val) if val in ContactType.__members__ else ContactType.NO
        if not self.label:
            self.label = self.tag

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "type": self.type,
            "contactType": self.contact_type.value,
            "tag": self.tag,
            "label": self.label,
            "description": self.description,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> Contact:
        ctype = data.get("contactType") or data.get("contact_type") or ContactType.NO
        return cls(
            id=data.get("id") or _generate_id("c"),
            contact_type=ctype,
            tag=str(data.get("tag", "")),
            label=str(data.get("label", "")),
            description=str(data.get("description", "")),
        )


@dataclass
class Coil:
    tag: str = "%Q0.0"
    coil_type: CoilType = CoilType.NORMAL
    id: str = field(default_factory=lambda: _generate_id("q"))
    label: str = ""
    description: str = ""
    type: str = ElementType.COIL.value

    def __post_init__(self) -> None:
        if isinstance(self.coil_type, str):
            val = self.coil_type.upper()
            if val == "COIL":
                self.coil_type = CoilType.NORMAL
            elif val == "LATCH":
                self.coil_type = CoilType.SET
            elif val == "UNLATCH":
                self.coil_type = CoilType.RESET
            else:
                self.coil_type = CoilType(val) if val in CoilType.__members__ else CoilType.NORMAL
        if not self.label:
            self.label = self.tag

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "type": self.type,
            "coilType": self.coil_type.value,
            "tag": self.tag,
            "label": self.label,
            "description": self.description,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> Coil:
        ctype = data.get("coilType") or data.get("coil_type") or CoilType.NORMAL
        return cls(
            id=data.get("id") or _generate_id("q"),
            coil_type=ctype,
            tag=str(data.get("tag", "")),
            label=str(data.get("label", "")),
            description=str(data.get("description", "")),
        )


@dataclass
class ParallelBranch:
    branches: List[List[Any]] = field(default_factory=list)
    id: str = field(default_factory=lambda: _generate_id("br"))
    type: str = ElementType.BRANCH.value

    def __post_init__(self) -> None:
        parsed_branches: List[List[Any]] = []
        for path in self.branches:
            if isinstance(path, list):
                parsed_branches.append([instantiate_element(elem) for elem in path if elem is not None])
            else:
                parsed_branches.append([])
        if not parsed_branches:
            parsed_branches = [[], []]
        self.branches = parsed_branches

    def add_branch_path(self, elements: List[Any]) -> ParallelBranch:
        self.branches.append([instantiate_element(e) for e in elements if e is not None])
        return self

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "type": self.type,
            "branches": [
                [elem.to_dict() if hasattr(elem, "to_dict") else elem for elem in path]
                for path in self.branches
            ],
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> ParallelBranch:
        return cls(
            id=data.get("id") or _generate_id("br"),
            branches=data.get("branches", []),
        )


@dataclass
class FunctionBlock:
    tag: str = "T1"
    block_type: BlockType = BlockType.TON
    parameters: Dict[str, Any] = field(default_factory=dict)
    id: str = field(default_factory=lambda: _generate_id("fb"))
    label: str = ""
    description: str = ""
    type: str = ElementType.BLOCK.value

    def __post_init__(self) -> None:
        if isinstance(self.block_type, str):
            val = self.block_type.upper()
            self.block_type = BlockType(val) if val in BlockType.__members__ else BlockType.TON
        if not self.label:
            self.label = f"{self.block_type.value} {self.tag}"
        if self.block_type in (BlockType.TON, BlockType.TOF):
            if "PT" not in self.parameters:
                self.parameters["PT"] = 1000
        elif self.block_type == BlockType.CTU:
            if "PV" not in self.parameters:
                self.parameters["PV"] = 10
            if "resetTag" not in self.parameters:
                self.parameters["resetTag"] = ""
        elif self.block_type == BlockType.CMP:
            self.parameters.setdefault("op", "<")
            self.parameters.setdefault("in1", "%I1")
            self.parameters.setdefault("in2", 100)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "type": self.type,
            "blockType": self.block_type.value,
            "tag": self.tag,
            "parameters": dict(self.parameters),
            "label": self.label,
            "description": self.description,
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> FunctionBlock:
        btype = data.get("blockType") or data.get("block_type") or BlockType.TON
        return cls(
            id=data.get("id") or _generate_id("fb"),
            block_type=btype,
            tag=str(data.get("tag", "T1")),
            parameters=dict(data.get("parameters", {})),
            label=str(data.get("label", "")),
            description=str(data.get("description", "")),
        )


def instantiate_element(data: Any) -> Any:
    if data is None:
        return None
    if isinstance(data, (Contact, Coil, ParallelBranch, FunctionBlock)):
        return data
    if isinstance(data, dict):
        elem_type = data.get("type", "")
        if not elem_type:
            if "contactType" in data or "contact_type" in data:
                elem_type = "contact"
            elif "coilType" in data or "coil_type" in data:
                elem_type = "coil"
            elif "blockType" in data or "block_type" in data:
                elem_type = "block"
            elif "branches" in data:
                elem_type = "branch"

        if elem_type in (ElementType.CONTACT.value, "contact"):
            return Contact.from_dict(data)
        if elem_type in (ElementType.COIL.value, "coil"):
            return Coil.from_dict(data)
        if elem_type in (ElementType.BRANCH.value, "branch"):
            return ParallelBranch.from_dict(data)
        if elem_type in (ElementType.BLOCK.value, "block"):
            return FunctionBlock.from_dict(data)
    return data


@dataclass
class Rung:
    id: str = field(default_factory=lambda: _generate_id("rung"))
    index: int = 0
    comment: str = ""
    enabled: bool = True
    elements: List[Any] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.elements = [instantiate_element(e) for e in self.elements if e is not None]

    @property
    def title(self) -> str:
        return self.comment

    @title.setter
    def title(self, value: str) -> None:
        self.comment = str(value)

    def add_element(self, element: Any) -> Rung:
        inst = instantiate_element(element)
        if inst is not None:
            self.elements.append(inst)
        return self

    def insert_element(self, index: int, element: Any) -> Rung:
        inst = instantiate_element(element)
        if inst is not None:
            idx = max(0, min(len(self.elements), index))
            self.elements.insert(idx, inst)
        return self

    def remove_element(self, id_or_index: Union[str, int]) -> Optional[Any]:
        if isinstance(id_or_index, int):
            if 0 <= id_or_index < len(self.elements):
                return self.elements.pop(id_or_index)
            return None
        for idx, elem in enumerate(self.elements):
            if getattr(elem, "id", None) == id_or_index:
                return self.elements.pop(idx)
        return None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "index": self.index,
            "comment": self.comment,
            "title": self.comment,
            "enabled": self.enabled,
            "elements": [
                elem.to_dict() if hasattr(elem, "to_dict") else elem for elem in self.elements
            ],
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> Rung:
        return cls(
            id=data.get("id") or _generate_id("rung"),
            index=int(data.get("index", 0)),
            comment=str(data.get("comment", "") or data.get("title", "")),
            enabled=data.get("enabled", True) is not False,
            elements=data.get("elements", []),
        )


@dataclass
class LadderDiagram:
    title: str = "Ladder Diagram"
    description: str = ""
    id: str = field(default_factory=lambda: _generate_id("ld"))
    rungs: List[Rung] = field(default_factory=list)
    tags: Dict[str, Dict[str, Any]] = field(default_factory=dict)

    def __post_init__(self) -> None:
        parsed_rungs: List[Rung] = []
        for idx, r in enumerate(self.rungs):
            rung = r if isinstance(r, Rung) else Rung.from_dict(r)
            rung.index = idx
            parsed_rungs.append(rung)
        self.rungs = parsed_rungs

    def add_rung(self, comment: str = "") -> Rung:
        rung = Rung(index=len(self.rungs), comment=comment)
        self.rungs.append(rung)
        return rung

    def insert_rung(self, index: int, rung_data: Union[Rung, Dict[str, Any]]) -> Rung:
        rung = rung_data if isinstance(rung_data, Rung) else Rung.from_dict(rung_data)
        target_idx = max(0, min(len(self.rungs), index))
        self.rungs.insert(target_idx, rung)
        self._reindex_rungs()
        return rung

    def remove_rung(self, id_or_index: Union[str, int]) -> Optional[Rung]:
        removed = None
        if isinstance(id_or_index, int):
            if 0 <= id_or_index < len(self.rungs):
                removed = self.rungs.pop(id_or_index)
        else:
            for idx, r in enumerate(self.rungs):
                if r.id == id_or_index:
                    removed = self.rungs.pop(idx)
                    break
        if removed is not None:
            self._reindex_rungs()
        return removed

    def find_rung(self, id_str: str) -> Optional[Rung]:
        for r in self.rungs:
            if r.id == id_str:
                return r
        return None

    def _reindex_rungs(self) -> None:
        for idx, r in enumerate(self.rungs):
            r.index = idx

    def add_tag(
        self,
        name: str,
        address: str,
        tag_type: str = "BOOL",
        description: str = "",
        initial_value: Any = False,
    ) -> LadderDiagram:
        self.tags[name] = {
            "name": name,
            "address": address,
            "type": tag_type,
            "description": description,
            "initialValue": initial_value,
        }
        return self

    def resolve_address(self, tag_or_name: str) -> str:
        if not tag_or_name:
            return ""
        if tag_or_name in self.tags and self.tags[tag_or_name].get("address"):
            return self.tags[tag_or_name]["address"]
        return tag_or_name

    def validate(self) -> Dict[str, Any]:
        errors: List[str] = []
        if not isinstance(self.rungs, list):
            return {"valid": False, "errors": ["Diagram rungs must be a list"]}

        for r_idx, rung in enumerate(self.rungs):
            if not isinstance(rung.elements, list):
                errors.append(f"Rung {r_idx} ({rung.id}) elements must be a list")
                continue

            def check_element(elem: Any, path: str) -> None:
                if elem is None:
                    errors.append(f"{path}: element is None")
                    return
                elem_type = getattr(elem, "type", None)
                if not elem_type:
                    errors.append(f"{path}: element missing valid type")
                    return
                if elem_type == ElementType.COIL.value:
                    if not getattr(elem, "tag", None):
                        errors.append(f"{path}: coil missing target tag")
                elif elem_type == ElementType.CONTACT.value:
                    if not getattr(elem, "tag", None):
                        errors.append(f"{path}: contact missing operand tag")
                elif elem_type == ElementType.BRANCH.value:
                    branches = getattr(elem, "branches", [])
                    if not isinstance(branches, list) or len(branches) < 2:
                        errors.append(f"{path}: parallel branch must have at least 2 paths")
                    else:
                        for b_idx, b_path in enumerate(branches):
                            for eb_idx, b_elem in enumerate(b_path):
                                check_element(b_elem, f"{path} branch[{b_idx}][{eb_idx}]")
                elif elem_type == ElementType.BLOCK.value:
                    if not getattr(elem, "tag", None):
                        errors.append(f"{path}: function block missing tag")

            for e_idx, elem in enumerate(rung.elements):
                check_element(elem, f"Rung {r_idx} element[{e_idx}]")

        return {"valid": len(errors) == 0, "errors": errors}

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "title": self.title,
            "description": self.description,
            "tags": dict(self.tags),
            "rungs": [r.to_dict() for r in self.rungs],
        }

    def to_json(self, indent: Optional[int] = 2) -> str:
        return json.dumps(self.to_dict(), indent=indent)

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> LadderDiagram:
        return cls(
            id=data.get("id") or _generate_id("ld"),
            title=str(data.get("title", "Ladder Diagram")),
            description=str(data.get("description", "")),
            tags=dict(data.get("tags", {})),
            rungs=data.get("rungs", []),
        )

    @classmethod
    def from_json(cls, json_str: str) -> LadderDiagram:
        return cls.from_dict(json.loads(json_str))

    def clone(self) -> LadderDiagram:
        return LadderDiagram.from_dict(self.to_dict())


def read_tag_value(state: Dict[str, Any], tag: str, diagram: Optional[LadderDiagram] = None) -> Any:
    if not state or tag is None:
        return 0
    if tag in ("%AlwaysTrue", "TRUE", "1"):
        return 1

    if tag in state:
        return state[tag]

    if "tags" in state and isinstance(state["tags"], dict) and tag in state["tags"]:
        return state["tags"][tag]
    if "inputs" in state and isinstance(state["inputs"], dict) and tag in state["inputs"]:
        return state["inputs"][tag]
    if "outputs" in state and isinstance(state["outputs"], dict) and tag in state["outputs"]:
        return state["outputs"][tag]
    if "memory" in state and isinstance(state["memory"], dict) and tag in state["memory"]:
        return state["memory"][tag]

    if diagram and diagram.tags and tag in diagram.tags:
        mapped_addr = diagram.tags[tag].get("address")
        if mapped_addr and mapped_addr != tag:
            return read_tag_value(state, mapped_addr, None)

    if diagram and diagram.tags:
        for sym_name, sym_def in diagram.tags.items():
            if sym_def.get("address") == tag:
                if sym_name in state:
                    return state[sym_name]
                if "tags" in state and isinstance(state["tags"], dict) and sym_name in state["tags"]:
                    return state["tags"][sym_name]

    return 0


def write_tag_value(state: Dict[str, Any], tag: str, value: Any, diagram: Optional[LadderDiagram] = None) -> None:
    if state is None or tag is None:
        return

    state[tag] = value

    if "tags" in state and isinstance(state["tags"], dict):
        state["tags"][tag] = value

    tag_upper = tag.upper()
    if tag_upper.startswith("%Q"):
        if "outputs" not in state or not isinstance(state["outputs"], dict):
            state["outputs"] = {}
        state["outputs"][tag] = value
    elif tag_upper.startswith("%M"):
        if "memory" not in state or not isinstance(state["memory"], dict):
            state["memory"] = {}
        state["memory"][tag] = value

    if diagram and diagram.tags:
        if tag in diagram.tags and diagram.tags[tag].get("address"):
            addr = diagram.tags[tag]["address"]
            state[addr] = value
            if "tags" in state and isinstance(state["tags"], dict):
                state["tags"][addr] = value
            if addr.upper().startswith("%Q"):
                if "outputs" not in state or not isinstance(state["outputs"], dict):
                    state["outputs"] = {}
                state["outputs"][addr] = value

        for sym_name, sym_def in diagram.tags.items():
            if sym_def.get("address") == tag:
                state[sym_name] = value
                if "tags" in state and isinstance(state["tags"], dict):
                    state["tags"][sym_name] = value


def _evaluate_compare(op: str, v1: Any, v2: Any) -> bool:
    try:
        n1 = float(v1)
        n2 = float(v2)
    except (ValueError, TypeError):
        return False

    if op == "<":
        return n1 < n2
    if op == "<=":
        return n1 <= n2
    if op in ("==", "="):
        return n1 == n2
    if op in ("!=", "<>"):
        return n1 != n2
    if op == ">":
        return n1 > n2
    if op == ">=":
        return n1 >= n2
    return False


def evaluate_scan_cycle(
    diagram: LadderDiagram,
    state: Optional[Dict[str, Any]] = None,
    delta_time_ms: int = 20,
    previous_state: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Execute a single deterministic scan cycle on the Ladder Diagram."""
    start_time = time.perf_counter()
    current_state = dict(state or {})
    prev_state = dict(previous_state or {})

    timers = dict(current_state.get("_timers") or prev_state.get("_timers") or {})
    counters = dict(current_state.get("_counters") or prev_state.get("_counters") or {})
    current_state["_timers"] = timers
    current_state["_counters"] = counters

    telemetry: Dict[str, Any] = {
        "elements": {},
        "rungs": {},
        "coils": {},
        "timestamp": int(time.time() * 1000),
    }

    active_rungs_count = 0

    for rung in diagram.rungs:
        if not rung.enabled:
            telemetry["rungs"][rung.id] = {
                "active": False,
                "inPower": False,
                "outPower": False,
            }
            continue

        current_power = True

        def solve_element(elem: Any, in_power: bool) -> bool:
            if elem is None:
                return False

            elem_id = getattr(elem, "id", "")
            elem_type = getattr(elem, "type", "")
            elem_telemetry: Dict[str, Any] = {
                "id": elem_id,
                "type": elem_type,
                "inPower": in_power,
                "outPower": False,
                "conducts": False,
            }

            if elem_type == ElementType.CONTACT.value:
                tag = getattr(elem, "tag", "")
                ctype = getattr(elem, "contact_type", ContactType.NO)
                if isinstance(ctype, str):
                    ctype = ContactType(ctype.upper()) if ctype.upper() in ContactType.__members__ else ContactType.NO

                curr_val = read_tag_value(current_state, tag, diagram)
                prev_val = read_tag_value(prev_state, tag, diagram)

                conducts = False
                if ctype == ContactType.NO:
                    conducts = bool(curr_val)
                elif ctype == ContactType.NC:
                    conducts = not bool(curr_val)
                elif ctype == ContactType.RISING:
                    conducts = bool(curr_val) and not bool(prev_val)
                elif ctype == ContactType.FALLING:
                    conducts = not bool(curr_val) and bool(prev_val)

                out_p = in_power and conducts
                elem_telemetry["conducts"] = conducts
                elem_telemetry["outPower"] = out_p
                elem_telemetry["tag"] = tag
                elem_telemetry["value"] = curr_val
                telemetry["elements"][elem_id] = elem_telemetry
                return out_p

            if elem_type == ElementType.BRANCH.value:
                branch_out_power = False
                branch_paths_results = []
                branches = getattr(elem, "branches", [])

                for path_idx, path_elements in enumerate(branches):
                    path_power = in_power
                    for path_elem in path_elements:
                        path_power = solve_element(path_elem, path_power)
                    branch_paths_results.append({"pathIdx": path_idx, "conducts": path_power})
                    if path_power:
                        branch_out_power = True

                out_p = in_power and branch_out_power
                elem_telemetry["conducts"] = branch_out_power
                elem_telemetry["outPower"] = out_p
                elem_telemetry["branchResults"] = branch_paths_results
                telemetry["elements"][elem_id] = elem_telemetry
                return out_p

            if elem_type == ElementType.BLOCK.value:
                b_tag = getattr(elem, "tag", elem_id)
                b_type = getattr(elem, "block_type", BlockType.TON)
                if isinstance(b_type, str):
                    b_type = BlockType(b_type.upper()) if b_type.upper() in BlockType.__members__ else BlockType.TON

                params = getattr(elem, "parameters", {})
                block_conducts = False

                if b_type == BlockType.TON:
                    timer = dict(timers.get(b_tag) or {"ET": 0, "Q": False})
                    pt = float(params.get("PT", 1000))

                    if in_power:
                        timer["ET"] = min(pt, timer["ET"] + delta_time_ms)
                        timer["Q"] = timer["ET"] >= pt
                    else:
                        timer["ET"] = 0
                        timer["Q"] = False

                    timers[b_tag] = timer
                    write_tag_value(current_state, f"{b_tag}.Q", timer["Q"], diagram)
                    write_tag_value(current_state, f"{b_tag}.ET", timer["ET"], diagram)

                    block_conducts = timer["Q"]
                    elem_telemetry["ET"] = timer["ET"]
                    elem_telemetry["PT"] = pt
                    elem_telemetry["Q"] = timer["Q"]

                elif b_type == BlockType.TOF:
                    timer = dict(timers.get(b_tag) or {"ET": 0, "Q": False})
                    pt = float(params.get("PT", 1000))

                    if in_power:
                        timer["Q"] = True
                        timer["ET"] = 0
                    elif timer.get("Q"):
                        timer["ET"] = min(pt, timer["ET"] + delta_time_ms)
                        if timer["ET"] >= pt:
                            timer["Q"] = False
                    else:
                        timer["ET"] = pt
                        timer["Q"] = False

                    timers[b_tag] = timer
                    write_tag_value(current_state, f"{b_tag}.Q", timer["Q"], diagram)
                    write_tag_value(current_state, f"{b_tag}.ET", timer["ET"], diagram)

                    block_conducts = timer["Q"]
                    elem_telemetry["ET"] = timer["ET"]
                    elem_telemetry["PT"] = pt
                    elem_telemetry["Q"] = timer["Q"]

                elif b_type == BlockType.CTU:
                    counter = dict(counters.get(b_tag) or {"CV": 0, "Q": False, "prevCU": False})
                    pv = int(params.get("PV", 10))
                    reset_tag = params.get("resetTag", "")
                    reset_val = bool(read_tag_value(current_state, reset_tag, diagram)) if reset_tag else False

                    if reset_val:
                        counter["CV"] = 0
                        counter["Q"] = False
                    else:
                        if in_power and not counter.get("prevCU", False):
                            counter["CV"] = counter.get("CV", 0) + 1
                        counter["Q"] = counter.get("CV", 0) >= pv
                    counter["prevCU"] = in_power

                    counters[b_tag] = counter
                    write_tag_value(current_state, f"{b_tag}.Q", counter["Q"], diagram)
                    write_tag_value(current_state, f"{b_tag}.CV", counter["CV"], diagram)

                    block_conducts = counter["Q"]
                    elem_telemetry["CV"] = counter["CV"]
                    elem_telemetry["PV"] = pv
                    elem_telemetry["Q"] = counter["Q"]

                elif b_type == BlockType.CMP:
                    op = params.get("op", "<")
                    raw_in1 = params.get("in1", "%I1")
                    raw_in2 = params.get("in2", 100)

                    in1 = (
                        read_tag_value(current_state, raw_in1, diagram)
                        if isinstance(raw_in1, str) and not raw_in1.replace("-", "").replace(".", "").isdigit()
                        else raw_in1
                    )
                    in2 = (
                        read_tag_value(current_state, raw_in2, diagram)
                        if isinstance(raw_in2, str) and not raw_in2.replace("-", "").replace(".", "").isdigit()
                        else raw_in2
                    )

                    cmp_res = in_power and _evaluate_compare(op, in1, in2)
                    block_conducts = cmp_res
                    elem_telemetry["in1"] = in1
                    elem_telemetry["in2"] = in2
                    elem_telemetry["op"] = op
                    elem_telemetry["Q"] = cmp_res

                out_p = in_power and block_conducts
                elem_telemetry["conducts"] = block_conducts
                elem_telemetry["outPower"] = out_p
                telemetry["elements"][elem_id] = elem_telemetry
                return out_p

            if elem_type == ElementType.COIL.value:
                energized = in_power
                c_tag = getattr(elem, "tag", "")
                c_type = getattr(elem, "coil_type", CoilType.NORMAL)
                if isinstance(c_type, str):
                    c_type = CoilType(c_type.upper()) if c_type.upper() in CoilType.__members__ else CoilType.NORMAL

                coil_val = False
                if c_type == CoilType.NORMAL:
                    coil_val = energized
                    write_tag_value(current_state, c_tag, energized, diagram)
                elif c_type == CoilType.NEGATED:
                    coil_val = not energized
                    write_tag_value(current_state, c_tag, not energized, diagram)
                elif c_type == CoilType.SET:
                    if energized:
                        write_tag_value(current_state, c_tag, True, diagram)
                    coil_val = bool(read_tag_value(current_state, c_tag, diagram))
                elif c_type == CoilType.RESET:
                    if energized:
                        write_tag_value(current_state, c_tag, False, diagram)
                    coil_val = bool(read_tag_value(current_state, c_tag, diagram))

                elem_telemetry["conducts"] = energized
                elem_telemetry["outPower"] = energized
                elem_telemetry["energized"] = energized
                elem_telemetry["tag"] = c_tag
                elem_telemetry["value"] = coil_val
                telemetry["elements"][elem_id] = elem_telemetry
                telemetry["coils"][c_tag] = coil_val
                return energized

            return in_power

        for elem in rung.elements:
            current_power = solve_element(elem, current_power)

        if current_power:
            active_rungs_count += 1

        telemetry["rungs"][rung.id] = {
            "active": current_power,
            "inPower": True,
            "outPower": current_power,
        }

    duration_ms = max(0.01, (time.perf_counter() - start_time) * 1000)

    outputs: Dict[str, Any] = {}
    for k, v in current_state.items():
        k_upper = k.upper()
        if k_upper.startswith("%Q") or k_upper.startswith("%M"):
            outputs[k] = v
    if "outputs" in current_state and isinstance(current_state["outputs"], dict):
        outputs.update(current_state["outputs"])

    return {
        "state": current_state,
        "outputs": outputs,
        "telemetry": telemetry,
        "cycleStats": {
            "deltaTimeMs": delta_time_ms,
            "scanTimeMs": duration_ms,
            "activeRungsCount": active_rungs_count,
            "totalRungsCount": len(diagram.rungs),
        },
    }


def create_3wire_motor_starter(
    start_tag: str = "%I1.1",
    stop_tag: str = "%I1.2",
    motor_tag: str = "%Q0.0",
    title: str = "3-Wire Motor Starter",
) -> LadderDiagram:
    """Create a classical 3-wire motor start/stop circuit with seal-in latch."""
    diagram = LadderDiagram(
        title=title,
        description="Classical IEC 61131-3 3-wire motor start/stop seal-in latching circuit.",
    )
    diagram.add_tag("StartPB", start_tag, "BOOL", "Normally-open start pushbutton")
    diagram.add_tag("StopPB", stop_tag, "BOOL", "Normally-closed stop pushbutton")
    diagram.add_tag("MotorA", motor_tag, "BOOL", "Main drive motor output coil")

    rung = diagram.add_rung("Rung 0: 3-wire seal-in motor latch")
    branch = ParallelBranch(
        branches=[
            [Contact(tag=start_tag, contact_type=ContactType.NO, label="Start PB")],
            [Contact(tag=motor_tag, contact_type=ContactType.NO, label="Motor Aux")],
        ]
    )
    rung.add_element(branch)
    rung.add_element(Contact(tag=stop_tag, contact_type=ContactType.NC, label="Stop PB"))
    rung.add_element(Coil(tag=motor_tag, coil_type=CoilType.NORMAL, label="Motor A"))
    return diagram


def create_timer_delayed_start(
    start_tag: str = "%I1.1",
    timer_tag: str = "T1",
    delay_ms: int = 1500,
    motor_tag: str = "%Q0.0",
    title: str = "Timer Delayed Motor Start",
) -> LadderDiagram:
    """Create a timer delayed motor starter circuit using TON on-delay block."""
    diagram = LadderDiagram(
        title=title,
        description="IEC 61131-3 TON timer delayed motor starter circuit.",
    )
    rung0 = diagram.add_rung("Rung 0: Start button activates on-delay timer")
    rung0.add_element(Contact(tag=start_tag, contact_type=ContactType.NO, label="Start PB"))
    rung0.add_element(
        FunctionBlock(
            tag=timer_tag,
            block_type=BlockType.TON,
            parameters={"PT": delay_ms},
            label=f"TON {delay_ms}ms",
        )
    )

    rung1 = diagram.add_rung("Rung 1: Timer done bit energizes motor")
    rung1.add_element(Contact(tag=f"{timer_tag}.Q", contact_type=ContactType.NO, label="Timer Done"))
    rung1.add_element(Coil(tag=motor_tag, coil_type=CoilType.NORMAL, label="Motor A"))
    return diagram


def create_conveyor_counter(
    part_sensor_tag: str = "%I1.1",
    reset_tag: str = "%I1.2",
    diverter_tag: str = "%Q0.1",
    target_count: int = 5,
    title: str = "Conveyor Part Counter (CTU)",
) -> LadderDiagram:
    """Create a part counting station circuit using CTU counter and diverter gate."""
    diagram = LadderDiagram(
        title=title,
        description="Part counting station using IEC 61131-3 CTU counter and diverter gate.",
    )
    diagram.add_tag("PartSensor", part_sensor_tag, "BOOL", "Part detect optical proximity switch")
    diagram.add_tag("ResetPB", reset_tag, "BOOL", "Counter reset pushbutton")
    diagram.add_tag("DiverterGate", diverter_tag, "BOOL", "Motor B part diverter gate")

    rung0 = diagram.add_rung("Rung 0: Optical part sensor pulses counter C1")
    rung0.add_element(Contact(tag=part_sensor_tag, contact_type=ContactType.RISING, label="Part Sensor"))
    rung0.add_element(FunctionBlock(
        tag="C1",
        block_type=BlockType.CTU,
        parameters={"PV": target_count},
        label=f"CTU PV={target_count}",
    ))

    rung1 = diagram.add_rung(f"Rung 1: When count reaches {target_count}, energize diverter gate")
    rung1.add_element(Contact(tag="C1.Q", contact_type=ContactType.NO, label="Batch Complete"))
    rung1.add_element(Coil(tag=diverter_tag, coil_type=CoilType.SET, label="Diverter Gate"))

    rung2 = diagram.add_rung("Rung 2: Reset button clears diverter gate and restarts count")
    rung2.add_element(Contact(tag=reset_tag, contact_type=ContactType.NO, label="Reset PB"))
    rung2.add_element(Coil(tag=diverter_tag, coil_type=CoilType.RESET, label="Diverter Gate"))
    return diagram


def create_sorting_cell_interlock(
    start_tag: str = "%I1.1",
    stop_tag: str = "%I1.2",
    estop_tag: str = "%I1.3",
    bin_full_tag: str = "%I2.1",
    conveyor_tag: str = "%Q0.0",
    diverter_tag: str = "%Q0.2",
    title: str = "Mechatronics Sorting Cell (Lab 06)",
) -> LadderDiagram:
    """Create Mechatronics Sorting Cell with ultrasonic proximity and emergency interlock."""
    diagram = LadderDiagram(
        title=title,
        description="Lab 06 industrial sorting cell with 3-wire seal-in, ultrasonic proximity, and E-Stop interlock.",
    )
    diagram.add_tag("StartPB", start_tag, "BOOL", "Normally-open start pushbutton")
    diagram.add_tag("StopPB", stop_tag, "BOOL", "Normally-closed stop pushbutton")
    diagram.add_tag("EStop", estop_tag, "BOOL", "Safety E-Stop barrier contact")
    diagram.add_tag("BinFull", bin_full_tag, "BOOL", "Ultrasonic bin level proximity detector")
    diagram.add_tag("ConveyorA", conveyor_tag, "BOOL", "Main feed conveyor motor A")
    diagram.add_tag("DiverterC", diverter_tag, "BOOL", "Pneumatic diverter pusher motor C")

    rung0 = diagram.add_rung("Rung 0: 3-wire seal-in feed conveyor with E-Stop interlock")
    seal_in_branch = ParallelBranch(
        branches=[
            [Contact(tag=start_tag, contact_type=ContactType.NO, label="Start PB")],
            [Contact(tag=conveyor_tag, contact_type=ContactType.NO, label="Conveyor Aux")],
        ]
    )
    rung0.add_element(seal_in_branch)
    rung0.add_element(Contact(tag=stop_tag, contact_type=ContactType.NC, label="Stop PB"))
    rung0.add_element(Contact(tag=estop_tag, contact_type=ContactType.NC, label="Safety E-Stop"))
    rung0.add_element(Coil(tag=conveyor_tag, coil_type=CoilType.NORMAL, label="Conveyor A"))

    rung1 = diagram.add_rung("Rung 1: Ultrasonic bin detect triggers sortation diverter")
    rung1.add_element(Contact(tag=bin_full_tag, contact_type=ContactType.NO, label="Bin Full"))
    rung1.add_element(Contact(tag=conveyor_tag, contact_type=ContactType.NO, label="Conveyor Active"))
    rung1.add_element(Coil(tag=diverter_tag, coil_type=CoilType.NORMAL, label="Diverter C"))
    return diagram


def create_two_hand_safety(
    hand1_tag: str = "%I1.1",
    hand2_tag: str = "%I1.2",
    press_tag: str = "%Q0.0",
    title: str = "Two-Hand Safety Interlock",
) -> LadderDiagram:
    """Create a Two-Hand Anti-Tiedown Safety Interlock circuit."""
    diagram = LadderDiagram(
        title=title,
        description="Industrial safety circuit requiring concurrent dual-pushbutton actuation.",
    )
    diagram.add_tag("HandPB1", hand1_tag, "BOOL", "Operator left-hand button")
    diagram.add_tag("HandPB2", hand2_tag, "BOOL", "Operator right-hand button")
    diagram.add_tag("PressMotor", press_tag, "BOOL", "Stamping press actuation motor")

    rung0 = diagram.add_rung("Rung 0: Dual concurrent hand pushbuttons energize press")
    rung0.add_element(Contact(tag=hand1_tag, contact_type=ContactType.NO, label="Left Hand PB"))
    rung0.add_element(Contact(tag=hand2_tag, contact_type=ContactType.NO, label="Right Hand PB"))
    rung0.add_element(Coil(tag=press_tag, coil_type=CoilType.NORMAL, label="Press Motor"))
    return diagram

