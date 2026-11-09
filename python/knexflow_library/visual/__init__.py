"""Hardware visual representations for the K'NEX Control Box, motors, sensors, and outputs."""

from .state import (
    HardwareState,
    LcdState,
    MotorState,
    OutputState,
    SensorState,
    extract_hardware_state,
)
from .svg_view import render_svg
from .html_view import render_html, show_hardware
from .text_view import render_dashboard
from .timeline import Timeline, TimelineStep, simulate_timeline
from .telemetry_replay import (
    TelemetryDecoder,
    TelemetryState,
    replay_telemetry_to_timeline,
)
from .diagnostics import (
    DiagnosticReport,
    analyze_telemetry,
    generate_diagnostic_report,
)

__all__ = [
    "HardwareState",
    "LcdState",
    "MotorState",
    "OutputState",
    "SensorState",
    "extract_hardware_state",
    "render_svg",
    "render_html",
    "render_dashboard",
    "show_hardware",
    "Timeline",
    "TimelineStep",
    "simulate_timeline",
    "TelemetryDecoder",
    "TelemetryState",
    "replay_telemetry_to_timeline",
    "DiagnosticReport",
    "analyze_telemetry",
    "generate_diagnostic_report",
]

