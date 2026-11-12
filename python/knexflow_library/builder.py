"""AST BlockNode hierarchy and Python context managers for KnexBox program construction."""

from __future__ import annotations

import re
import xml.sax.saxutils
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .box import KnexBox


ASCII_ANIMATIONS: dict[str, list[str]] = {
    "blink": ["(  o   o  )", "(  -   -  )", "(  o   o  )"],
    "look_around": ["( o     o )", "(  o   o  )", "(   o   o )", "(  o   o  )"],
    "happy": ["(  ^   ^  )", "(  >   <  )", "(  ^   ^  )"],
    "wink": ["(  o   -  )", "(  o   o  )"],
    "surprised": ["(  O   O  )", "(  o   o  )"],
    "sleepy": ["(  -   -  )", "(  -   -  ) z", "(  -   -  ) zZ"],
    "spinner": ["[ | ]", "[ / ]", "[ - ]", "[ \\ ]"],
    "progress": ["[    ]", "[=   ]", "[==  ]", "[=== ]", "[====]"],
    "bounce": [">        <", " >      < ", "  >    <  ", "   ><   ", "  <    >  ", " <      > ", "<        >"],
    "scan": ["[---       ]", "[ ---      ]", "[  ---     ]", "[   ---    ]", "[    ---   ]", "[     ---  ]", "[      --- ]", "[       ---]"],
    "lion": ["(/\\.-.-./\\)  *pride*", "(/\\.o.o./\\)  *curious*", "(=/\\.O.O./\\=) *ROAR!*", "(/\\.^.^./\\)  *proud*"],
    "roar": ["  /\\.../\\   ", " (= .O. =)  ", "(== .OO. ==)", "  /\\.../\\   "],
}


class _BlockNode:
    """Represents a single Blockly block in a flowchart chain."""

    def __init__(
        self,
        block_type: str,
        fields: dict[str, str] | None = None,
        statements: dict[str, list[_BlockNode]] | None = None,
    ):
        self.block_type = block_type
        self.fields = fields or {}
        self.statements = statements or {}

    def to_xml(self, hardware_sound_map: dict[int, int] | None = None) -> str:
        out = [f'<block type="{self.block_type}">']
        for name, value in self.fields.items():
            out.append(f'<field name="{name}">{xml.sax.saxutils.escape(str(value))}</field>')
        for name, branch in self.statements.items():
            if branch:
                out.append(f'<statement name="{name}">')
                out.append(_render_chain(branch, hardware_sound_map=hardware_sound_map))
                out.append('</statement>')
        out.append('</block>')
        return "".join(out)


def _render_chain(
    blocks: list[_BlockNode], hardware_sound_map: dict[int, int] | None = None
) -> str:
    """Nest a sequential list of blocks with <next> connections."""
    if not blocks:
        return ""
    head = blocks[0]
    b_type = head.block_type
    fields = dict(head.fields)
    if b_type == "knex_tone":
        if hardware_sound_map is not None and id(head) in hardware_sound_map:
            b_type = "knex_sound_output"
            fields = {
                "SOUND_INDEX": str(hardware_sound_map[id(head)]),
                "ACTION": "1",  # play once and wait for completion
                "VOLUME": fields.get("VOLUME", "100"),
            }
        else:
            b_type = "knex_wait"
            fields = {"SECONDS": fields.get("DURATION", "0.5")}
    out = [f'<block type="{b_type}">']
    for name, value in fields.items():
        out.append(f'<field name="{name}">{xml.sax.saxutils.escape(str(value))}</field>')
    for name, branch in head.statements.items():
        if branch:
            out.append(f'<statement name="{name}">')
            out.append(_render_chain(branch, hardware_sound_map=hardware_sound_map))
            out.append('</statement>')
    if len(blocks) > 1:
        out.append('<next>')
        out.append(_render_chain(blocks[1:], hardware_sound_map=hardware_sound_map))
        out.append('</next>')
    out.append('</block>')
    return "".join(out)


def _collect_tone_nodes(blocks: list[_BlockNode]) -> list[_BlockNode]:
    """Recursively collect all knex_tone nodes within a block hierarchy."""
    tones: list[_BlockNode] = []
    for b in blocks:
        if b.block_type == "knex_tone":
            tones.append(b)
        for branch in b.statements.values():
            tones.extend(_collect_tone_nodes(branch))
    return tones


class _RepeatContext:
    """Context manager for bounded repeat loops."""

    def __init__(self, box: KnexBox, times: int):
        self.box = box
        self.times = times
        self.sub_blocks: list[_BlockNode] = []

    def __enter__(self) -> _RepeatContext:
        self.box._scope_stack.append(self.sub_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.box._scope_stack.pop()
        node = _BlockNode(
            "knex_repeat",
            fields={"TIMES": str(self.times)},
            statements={"DO": self.sub_blocks},
        )
        self.box._current_scope.append(node)


class _WhileContext:
    """Context manager for bounded while loops."""

    def __init__(self, box: KnexBox, condition: str, max_iterations: int = 10):
        self.box = box
        self.condition = condition
        self.max_iterations = max_iterations
        self.sub_blocks: list[_BlockNode] = []

    def __enter__(self) -> _WhileContext:
        self.box._scope_stack.append(self.sub_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.box._scope_stack.pop()
        node = _BlockNode(
            "knex_while",
            fields={
                "CONDITION": self.condition,
                "MAX_ITERATIONS": str(self.max_iterations),
            },
            statements={"DO": self.sub_blocks},
        )
        self.box._current_scope.append(node)


class _LoopForeverContext:
    """Context manager for infinite continuous back-edge loops."""

    def __init__(self, box: KnexBox):
        self.box = box
        self.sub_blocks: list[_BlockNode] = []

    def __enter__(self) -> _LoopForeverContext:
        self.box._scope_stack.append(self.sub_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.box._scope_stack.pop()
        if not self.sub_blocks:
            raise ValueError("Infinite loops need at least one command in the loop body.")
        node = _BlockNode(
            "knex_loop_forever",
            statements={"DO": self.sub_blocks},
        )
        self.box._current_scope.append(node)


class _IfConditionContext:
    """Context manager for reactive conditional branches (if / else)."""

    def __init__(self, box: KnexBox, condition: str):
        self.box = box
        self.condition = condition.strip()
        if not self.condition:
            raise ValueError("Condition must not be empty.")
        self.then_blocks: list[_BlockNode] = []
        self.else_blocks: list[_BlockNode] = []
        self._node: _BlockNode | None = None

    def __enter__(self) -> _IfConditionContext:
        self.box._scope_stack.append(self.then_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.box._scope_stack.pop()
        statements: dict[str, list[_BlockNode]] = {"THEN": self.then_blocks}
        if self.else_blocks:
            statements["ELSE"] = self.else_blocks
        self._node = _BlockNode(
            "knex_if_condition",
            fields={"CONDITION": self.condition},
            statements=statements,
        )
        self.box._current_scope.append(self._node)
        self.box._last_if_context = self

    def elif_condition(self, condition: str) -> _ElifConditionContext:
        """Context manager to specify an else-if branch for this condition."""
        return _ElifConditionContext(self.box, condition, self)

    def else_branch(self) -> _ElseBranchContext:
        """Context manager to specify the else branch for this condition."""
        return _ElseBranchContext(self)


class _ElifConditionContext:
    """Context manager for chained else-if branches."""

    def __init__(self, box: KnexBox, condition: str, prev_if: _IfConditionContext):
        self.box = box
        self.condition = condition.strip()
        if not self.condition:
            raise ValueError("Elif condition must not be empty.")
        self.prev_if = prev_if
        self.new_if = _IfConditionContext(box, self.condition)

    def __enter__(self) -> _ElifConditionContext:
        self.box._scope_stack.append(self.new_if.then_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.box._scope_stack.pop()
        statements: dict[str, list[_BlockNode]] = {"THEN": self.new_if.then_blocks}
        if self.new_if.else_blocks:
            statements["ELSE"] = self.new_if.else_blocks
        self.new_if._node = _BlockNode(
            "knex_if_condition",
            fields={"CONDITION": self.condition},
            statements=statements,
        )
        self.prev_if.else_blocks.append(self.new_if._node)
        if self.prev_if._node is not None:
            self.prev_if._node.statements["ELSE"] = self.prev_if.else_blocks
        self.box._last_if_context = self.new_if

    def elif_condition(self, condition: str) -> _ElifConditionContext:
        return _ElifConditionContext(self.box, condition, self.new_if)

    def else_branch(self) -> _ElseBranchContext:
        return _ElseBranchContext(self.new_if)


class _ElseBranchContext:
    """Context manager for the else branch of an if condition."""

    def __init__(self, if_context: _IfConditionContext):
        self.if_context = if_context
        self.box = if_context.box
        self.sub_blocks: list[_BlockNode] = []

    def __enter__(self) -> _ElseBranchContext:
        self.box._scope_stack.append(self.sub_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.box._scope_stack.pop()
        self.if_context.else_blocks.extend(self.sub_blocks)
        if self.if_context._node is not None:
            self.if_context._node.statements["ELSE"] = self.if_context.else_blocks


class _RepeatUntilContext:
    """Context manager for bounded repeat-until loops."""

    def __init__(self, box: KnexBox, condition: str, max_iterations: int = 10):
        self.box = box
        self.condition = condition.strip()
        if not self.condition:
            raise ValueError("Repeat-until condition must not be empty.")
        if max_iterations < 1 or max_iterations > 100:
            raise ValueError("Repeat-until max iterations must be an integer from 1 to 100.")
        self.max_iterations = max_iterations
        self.sub_blocks: list[_BlockNode] = []

    def __enter__(self) -> _RepeatUntilContext:
        self.box._scope_stack.append(self.sub_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.box._scope_stack.pop()
        if not self.sub_blocks:
            raise ValueError("Repeat-until loops need at least one command in the loop body.")
        cond_str = self.condition
        inv_cond = f"not ({cond_str})" if not cond_str.lower().startswith("not ") else cond_str[4:].strip(" ()")
        node = _BlockNode(
            "knex_while",
            fields={"CONDITION": inv_cond, "MAX_ITERATIONS": str(self.max_iterations)},
            statements={"DO": self.sub_blocks},
        )
        self.box._current_scope.append(node)


class _ForRangeContext:
    """Context manager for bounded numeric for loops with an index variable."""

    def __init__(self, box: KnexBox, var_name: str, start: int, stop: int, step: int = 1):
        self.box = box
        self.var_name = var_name.strip()
        if not re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_]{0,31}", self.var_name):
            raise ValueError(f"Loop variable name '{var_name}' is invalid.")
        self.start = int(start)
        self.stop = int(stop)
        self.step = int(step)
        if self.step == 0:
            raise ValueError("For loop step cannot be 0.")
        self.sub_blocks: list[_BlockNode] = []

    def __enter__(self) -> _ForRangeContext:
        self.box._scope_stack.append(self.sub_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.box._scope_stack.pop()
        if self.step > 0:
            count = max(0, (self.stop - self.start) // self.step + 1)
            cond = f"{self.var_name} <= {self.stop}"
        else:
            count = max(0, (self.start - self.stop) // (-self.step) + 1)
            cond = f"{self.var_name} >= {self.stop}"
        count = min(100, max(1, count))

        # Initialize variable before loop
        init_node = _BlockNode(
            "knex_variable_set",
            fields={"NAME": self.var_name, "VALUE": str(self.start)},
        )
        self.box._current_scope.append(init_node)

        # Loop body: user blocks followed by increment
        step_str = f"+ {self.step}" if self.step > 0 else f"- {abs(self.step)}"
        inc_node = _BlockNode(
            "knex_variable_set",
            fields={"NAME": self.var_name, "VALUE": f"{self.var_name} {step_str}"},
        )
        body = list(self.sub_blocks) + [inc_node]
        while_node = _BlockNode(
            "knex_while",
            fields={"CONDITION": cond, "MAX_ITERATIONS": str(count)},
            statements={"DO": body},
        )
        self.box._current_scope.append(while_node)


class _SwitchContext:
    """Context manager for switch/case/default multi-branch control flow."""

    def __init__(self, box: KnexBox, expr: str):
        self.box = box
        self.expr = expr.strip()
        if not self.expr:
            raise ValueError("Switch expression cannot be empty.")
        self.cases: list[tuple[str, list[_BlockNode]]] = []
        self.default_blocks: list[_BlockNode] | None = None

    def case(self, *values: int | float | str) -> _CaseContext:
        """Create a case branch matching one or more specific values."""
        conds = [f"{self.expr} == {val}" for val in values]
        return _CaseContext(self, " or ".join(conds))

    def case_range(self, low: int | float, high: int | float) -> _CaseContext:
        """Create a case branch matching an inclusive numeric range [low, high]."""
        cond = f"({self.expr} >= {low} and {self.expr} <= {high})"
        return _CaseContext(self, cond)

    def default(self) -> _DefaultContext:
        """Create a default fallback branch."""
        return _DefaultContext(self)

    def __enter__(self) -> _SwitchContext:
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        if not self.cases and not self.default_blocks:
            return
        curr_else: list[_BlockNode] = list(self.default_blocks) if self.default_blocks else []
        for cond, body in reversed(self.cases):
            statements: dict[str, list[_BlockNode]] = {"THEN": body}
            if curr_else:
                statements["ELSE"] = curr_else
            node = _BlockNode(
                "knex_if_condition",
                fields={"CONDITION": cond},
                statements=statements,
            )
            curr_else = [node]
        if curr_else:
            self.box._current_scope.extend(curr_else)


class _CaseContext:
    def __init__(self, switch_ctx: _SwitchContext, condition: str):
        self.switch_ctx = switch_ctx
        self.condition = condition
        self.sub_blocks: list[_BlockNode] = []

    def __enter__(self) -> _CaseContext:
        self.switch_ctx.box._scope_stack.append(self.sub_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.switch_ctx.box._scope_stack.pop()
        self.switch_ctx.cases.append((self.condition, list(self.sub_blocks)))


class _DefaultContext:
    def __init__(self, switch_ctx: _SwitchContext):
        self.switch_ctx = switch_ctx
        self.sub_blocks: list[_BlockNode] = []

    def __enter__(self) -> _DefaultContext:
        self.switch_ctx.box._scope_stack.append(self.sub_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.switch_ctx.box._scope_stack.pop()
        self.switch_ctx.default_blocks = list(self.sub_blocks)


class _ProcedureContext:
    """Context manager for defining a named procedure with optional parameters."""

    def __init__(self, box: KnexBox, name: str, params: tuple[str, ...] = ()):
        self.box = box
        self.name = name.strip()
        if not re.match(r"^[A-Za-z_][A-Za-z0-9_]{0,31}$", self.name):
            raise ValueError(
                "Procedure names must start with a letter or underscore and contain at most 32 letters, digits, or underscores."
            )
        self.params: list[str] = []
        for p in params:
            p_clean = str(p).strip().lower()
            if not re.match(r"^[a-z_][a-z0-9_]{0,31}$", p_clean):
                raise ValueError(
                    f"Parameter '{p}' must start with a letter/underscore and contain at most 32 letters/digits/underscores."
                )
            self.params.append(p_clean)
        self.box._procedure_params[self.name] = self.params
        self.sub_blocks: list[_BlockNode] = []

    def __enter__(self) -> _ProcedureContext:
        self.box._scope_stack.append(self.sub_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.box._scope_stack.pop()
        if not self.sub_blocks:
            raise ValueError(f"Procedure '{self.name}' needs at least one command.")

        # Self-Tail-Call Optimization (TCO): lower tail-recursive procedures with a base case into a bounded while loop
        proc_key = self.name.lower()

        def _is_self_call(b: _BlockNode) -> bool:
            return (
                b.block_type == "knex_procedure_call"
                and b.fields.get("NAME", "").strip().lower() == proc_key
                and b.fields.get("TIMES", "1").strip() == "1"
            )

        def _contains_self_call(nodes: list[_BlockNode]) -> bool:
            for b in nodes:
                if _is_self_call(b):
                    return True
                for child_list in b.statements.values():
                    if _contains_self_call(child_list):
                        return True
            return False

        def _contains_return(nodes: list[_BlockNode]) -> bool:
            for b in nodes:
                if b.block_type == "knex_procedure_return":
                    return True
                for child_list in b.statements.values():
                    if _contains_return(child_list):
                        return True
            return False

        tco_applied = False
        last_node = self.sub_blocks[-1]
        if _is_self_call(last_node) and len(self.sub_blocks) > 1 and _contains_return(self.sub_blocks[:-1]):
            prefix = self.sub_blocks[:-1]
            if not _contains_self_call(prefix):
                self.sub_blocks = prefix
                tco_applied = True
        elif last_node.block_type == "knex_if_condition":
            then_list = list(last_node.statements.get("THEN", []))
            else_list = list(last_node.statements.get("ELSE", []))
            then_is_tail = bool(then_list) and _is_self_call(then_list[-1])
            else_is_tail = bool(else_list) and _is_self_call(else_list[-1])
            if then_is_tail != else_is_tail:
                prefix = self.sub_blocks[:-1]
                stripped_then = then_list[:-1] if then_is_tail else then_list
                stripped_else = else_list[:-1] if else_is_tail else else_list
                if (
                    not _contains_self_call(prefix)
                    and not _contains_self_call(stripped_then)
                    and not _contains_self_call(stripped_else)
                ):
                    if then_is_tail:
                        last_node.statements["THEN"] = stripped_then or [
                            _BlockNode("knex_wait", fields={"SECONDS": "0"})
                        ]
                        if not else_list or else_list[-1].block_type != "knex_procedure_return":
                            last_node.statements["ELSE"] = else_list + [_BlockNode("knex_procedure_return")]
                    else:
                        last_node.statements["ELSE"] = stripped_else or [
                            _BlockNode("knex_wait", fields={"SECONDS": "0"})
                        ]
                        if not then_list or then_list[-1].block_type != "knex_procedure_return":
                            last_node.statements["THEN"] = then_list + [_BlockNode("knex_procedure_return")]
                    tco_applied = True

        if tco_applied:
            max_iter = max(2, min(20, 150 // max(1, len(self.sub_blocks) + 2)))
            self.sub_blocks = [
                _BlockNode(
                    "knex_while",
                    fields={"CONDITION": "1 == 1", "MAX_ITERATIONS": str(max_iter)},
                    statements={"DO": self.sub_blocks},
                )
            ]

        node = _BlockNode(
            "knex_procedure_def",
            fields={"NAME": self.name},
            statements={"DO": self.sub_blocks},
        )
        self.box._procedures.append(node)
        self.box._procedure_params[self.name] = list(self.params)


class _ThreadContext:
    """Context manager for defining a parallel background thread."""

    def __init__(self, box: KnexBox, name: str | None = None):
        self.box = box
        default_name = f"thread_{len(self.box._threads) + 1}"
        self.name = (name or default_name).strip()
        if not re.match(r"^[A-Za-z_][A-Za-z0-9_]{0,31}$", self.name):
            raise ValueError(
                "Thread names must start with a letter or underscore and contain at most 32 letters, digits, or underscores."
            )
        self.sub_blocks: list[_BlockNode] = []

    def __enter__(self) -> _ThreadContext:
        self.box._scope_stack.append(self.sub_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.box._scope_stack.pop()
        if not self.sub_blocks:
            raise ValueError(f"Thread '{self.name}' needs at least one command.")
        node = _BlockNode(
            "knex_thread_def",
            fields={"NAME": self.name},
            statements={"DO": self.sub_blocks},
        )
        self.box._threads.append(node)


class _EventHandlerContext:
    """Context manager and decorator for VEX-style event-driven interrupt handlers."""

    def __init__(
        self,
        box: KnexBox,
        event_type: str,
        port: int | None = None,
        operator: str | None = None,
        threshold: float | None = None,
        seconds: float | None = None,
        name: str | None = None,
        fn: Any | None = None,
    ):
        self.box = box
        self.event_type = event_type.strip().lower()
        self.port = port
        self.operator = operator
        self.threshold = threshold
        self.seconds = seconds
        self.name = name
        self.sub_blocks: list[_BlockNode] = []
        if fn is not None:
            self._invoke_fn(fn)

    def _invoke_fn(self, fn: Any) -> Any:
        with self:
            fn()
        return fn

    def __call__(self, fn: Any) -> Any:
        return self._invoke_fn(fn)

    def __enter__(self) -> _EventHandlerContext:
        self.box._scope_stack.append(self.sub_blocks)
        return self

    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        self.box._scope_stack.pop()
        if exc_type is not None:
            return False
        if not self.sub_blocks:
            raise ValueError(f"Event handler for '{self.event_type}' needs at least one command.")

        if self.event_type == "started":
            self.box._blocks.extend(self.sub_blocks)
            return

        t_id = len(self.box._threads) + 1
        t_name = self.name or f"event_{self.event_type}_{t_id}"

        if self.event_type == "button_pressed":
            port = self.port or 1
            body = [
                _BlockNode(
                    "knex_if_condition",
                    fields={"CONDITION": f"button({port}) == 1"},
                    statements={
                        "THEN": list(self.sub_blocks) + [_BlockNode("knex_wait", fields={"SECONDS": "0.2"})]
                    },
                ),
                _BlockNode("knex_wait", fields={"SECONDS": "0.05"}),
            ]
            thread_body = [_BlockNode("knex_loop_forever", statements={"DO": body})]

        elif self.event_type == "button_released":
            port = self.port or 1
            body = [
                _BlockNode(
                    "knex_if_condition",
                    fields={"CONDITION": f"button({port}) == 0"},
                    statements={
                        "THEN": list(self.sub_blocks) + [_BlockNode("knex_wait", fields={"SECONDS": "0.2"})]
                    },
                ),
                _BlockNode("knex_wait", fields={"SECONDS": "0.05"}),
            ]
            thread_body = [_BlockNode("knex_loop_forever", statements={"DO": body})]

        elif self.event_type in ("distance_less_than", "distance_below"):
            port = self.port or 2
            thresh = float(self.threshold if self.threshold is not None else 150.0)
            body = [
                _BlockNode(
                    "knex_if_condition",
                    fields={"CONDITION": f"distance({port}) < {thresh}"},
                    statements={
                        "THEN": list(self.sub_blocks) + [_BlockNode("knex_wait", fields={"SECONDS": "0.2"})]
                    },
                ),
                _BlockNode("knex_wait", fields={"SECONDS": "0.05"}),
            ]
            thread_body = [_BlockNode("knex_loop_forever", statements={"DO": body})]

        elif self.event_type in ("distance_greater_than", "distance_above"):
            port = self.port or 2
            thresh = float(self.threshold if self.threshold is not None else 300.0)
            body = [
                _BlockNode(
                    "knex_if_condition",
                    fields={"CONDITION": f"distance({port}) > {thresh}"},
                    statements={
                        "THEN": list(self.sub_blocks) + [_BlockNode("knex_wait", fields={"SECONDS": "0.2"})]
                    },
                ),
                _BlockNode("knex_wait", fields={"SECONDS": "0.05"}),
            ]
            thread_body = [_BlockNode("knex_loop_forever", statements={"DO": body})]

        elif self.event_type in ("sound_greater_than", "sound_above", "sound", "loud"):
            thresh = float(self.threshold if self.threshold is not None else 70.0)
            body = [
                _BlockNode(
                    "knex_if_condition",
                    fields={"CONDITION": f"mic() > {thresh}"},
                    statements={
                        "THEN": list(self.sub_blocks) + [_BlockNode("knex_wait", fields={"SECONDS": "0.2"})]
                    },
                ),
                _BlockNode("knex_wait", fields={"SECONDS": "0.05"}),
            ]
            thread_body = [_BlockNode("knex_loop_forever", statements={"DO": body})]

        elif self.event_type in ("timer", "timer_elapsed"):
            sec = float(self.seconds if self.seconds is not None else 5.0)
            thread_body = [
                _BlockNode("knex_wait", fields={"SECONDS": str(sec)}),
                *self.sub_blocks,
                _BlockNode("knex_stop_thread"),
            ]

        elif self.event_type in ("every", "periodic_timer"):
            sec = float(self.seconds if self.seconds is not None else 1.0)
            body = [
                _BlockNode("knex_wait", fields={"SECONDS": str(sec)}),
                *self.sub_blocks,
            ]
            thread_body = [_BlockNode("knex_loop_forever", statements={"DO": body})]

        else:
            raise ValueError(f"Unknown event type: '{self.event_type}'")

        node = _BlockNode(
            "knex_thread_def",
            fields={"NAME": t_name},
            statements={"DO": thread_body},
        )
        self.box._threads.append(node)
