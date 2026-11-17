"""Time-series timeline simulation and replay for K'NEX Flow hardware."""

from __future__ import annotations

import copy
import dataclasses
import html
import json
import tempfile
import webbrowser
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .state import HardwareState, MotorState, SensorState, OutputState, LcdState
from .svg_view import render_svg


@dataclass(frozen=True)
class TimelineStep:
    """A discrete hardware snapshot at a specific point in simulated time."""

    step_index: int
    time_seconds: float
    action: str
    state: HardwareState
    tone: dict[str, Any] | None = None


@dataclass
class Timeline:
    """A recorded sequence of hardware state changes over simulated execution time."""

    name: str
    steps: list[TimelineStep] = field(default_factory=list)
    duration_seconds: float = 0.0

    def render_dashboard(self) -> str:
        """Render a formatted Unicode table showing step-by-step hardware progression."""
        lines = [
            f"Hardware Simulation Timeline: {self.name}",
            f"Total Duration: {self.duration_seconds:.2f}s | Steps: {len(self.steps)}",
            "",
            "┌──────┬──────────┬─────────────────────────────────┬──────────────────┬──────────────┬────────────────┐",
            "│ Step │ Time (s) │ Action                          │ Motors           │ Outputs      │ LCD Top Line   │",
            "├──────┼──────────┼─────────────────────────────────┼──────────────────┼──────────────┼────────────────┤",
        ]

        for s in self.steps:
            # Format active motors
            active_motors = []
            for p in ("A", "B", "C", "D"):
                m = s.state.motors[p]
                if m.connected and m.speed > 0:
                    sign = "+" if m.direction in ("fwd", "forward") else "-"
                    active_motors.append(f"{p}:{sign}{m.speed}%")
            motors_str = ", ".join(active_motors) if active_motors else "-"

            # Format active outputs
            active_outs = []
            for ch in (0, 1):
                out = s.state.outputs[ch]
                if out.color != "off":
                    active_outs.append(f"{ch}:{out.color}")
            outs_str = ", ".join(active_outs) if active_outs else "-"

            # Format LCD top line
            lcd_str = s.state.lcd.lines[0].strip() if s.state.lcd.lines[0].strip() else "-"
            if len(lcd_str) > 14:
                lcd_str = lcd_str[:13] + "…"

            act_str = s.action
            if len(act_str) > 31:
                act_str = act_str[:30] + "…"

            lines.append(
                f"│ {s.step_index:<4} │ {s.time_seconds:<8.3f} │ {act_str:<31} │ {motors_str:<16} │ {outs_str:<12} │ {lcd_str:<14} │"
            )

        lines.append(
            "└──────┴──────────┴─────────────────────────────────┴──────────────────┴──────────────┴────────────────┘"
        )
        return "\n".join(lines)

    def render_html(self) -> str:
        """Render a standalone, zero-dependency HTML5 player with interactive playback controls."""
        steps_data = []
        for s in self.steps:
            st = s.state
            step_dict = {
                "step": s.step_index,
                "time": round(s.time_seconds, 3),
                "action": s.action,
                "tone": s.tone,
                "motors": {
                    p: {
                        "active": m.connected,
                        "speed": m.speed,
                        "direction": m.direction,
                        "rotations": m.rotations,
                    }
                    for p, m in st.motors.items()
                },
                "sensors": {
                    str(p): {
                        "type": sn.sensor_type,
                        "value": sn.value,
                        "led_on": sn.led_on,
                        "gain": sn.gain,
                    }
                    for p, sn in st.sensors.items()
                },
                "outputs": {
                    str(ch): {"color": out.color} for ch, out in st.outputs.items()
                },
                "lcd": {"lines": list(st.lcd.lines)},
            }
            steps_data.append(step_dict)

        initial_svg = render_svg(self.steps[0].state if self.steps else None)
        steps_json = json.dumps(steps_data)

        return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Timeline Replay: {html.escape(self.name)}</title>
<style>
  :root {{
    --bg-color: #0f172a;
    --panel-bg: #1e293b;
    --card-bg: #334155;
    --accent: #38bdf8;
    --accent-hover: #0ea5e9;
    --text-primary: #f8fafc;
    --text-muted: #94a3b8;
    --border: #475569;
  }}
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: var(--bg-color);
    color: var(--text-primary);
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 24px 16px;
  }}
  .container {{
    width: 100%;
    max-width: 1100px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }}
  header {{
    background: var(--panel-bg);
    padding: 16px 24px;
    border-radius: 12px;
    border: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
  }}
  h1 {{ font-size: 1.35rem; font-weight: 700; color: #fff; }}
  .badge {{
    font-size: 0.8rem;
    font-weight: 600;
    padding: 4px 10px;
    border-radius: 9999px;
    background: rgba(56, 189, 248, 0.15);
    color: var(--accent);
    border: 1px solid rgba(56, 189, 248, 0.3);
  }}
  .controls-panel {{
    background: var(--panel-bg);
    padding: 16px 24px;
    border-radius: 12px;
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }}
  .scrubber-row {{
    display: flex;
    align-items: center;
    gap: 14px;
  }}
  input[type="range"] {{
    flex: 1;
    height: 8px;
    accent-color: var(--accent);
    border-radius: 4px;
    cursor: pointer;
  }}
  .time-badge {{
    font-family: monospace;
    font-size: 1rem;
    color: var(--accent);
    min-width: 130px;
    text-align: right;
  }}
  .buttons-row {{
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
  }}
  .button-group {{
    display: flex;
    gap: 8px;
  }}
  button {{
    background: var(--card-bg);
    color: var(--text-primary);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 6px 14px;
    font-size: 0.9rem;
    cursor: pointer;
    font-weight: 600;
    transition: all 0.15s ease;
  }}
  button:hover {{
    background: var(--accent);
    color: #0f172a;
    border-color: var(--accent);
  }}
  .action-banner {{
    background: var(--card-bg);
    border-left: 4px solid var(--accent);
    padding: 8px 16px;
    border-radius: 4px;
    font-size: 0.95rem;
    color: #fff;
  }}
  .main-content {{
    display: grid;
    grid-template-columns: 1fr 320px;
    gap: 16px;
  }}
  @media (max-width: 850px) {{
    .main-content {{ grid-template-columns: 1fr; }}
  }}
  .visual-wrapper {{
    background: var(--panel-bg);
    padding: 16px;
    border-radius: 12px;
    border: 1px solid var(--border);
    display: flex;
    justify-content: center;
    align-items: center;
  }}
  .log-wrapper {{
    background: var(--panel-bg);
    border-radius: 12px;
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    max-height: 540px;
    overflow: hidden;
  }}
  .log-header {{
    padding: 12px 16px;
    font-weight: 700;
    font-size: 0.9rem;
    border-bottom: 1px solid var(--border);
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }}
  .log-list {{
    overflow-y: auto;
    flex: 1;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }}
  .log-item {{
    padding: 8px 12px;
    border-radius: 6px;
    font-size: 0.82rem;
    cursor: pointer;
    display: flex;
    justify-content: space-between;
    align-items: center;
    transition: background 0.1s;
  }}
  .log-item:hover {{ background: rgba(255,255,255,0.05); }}
  .log-item.active {{
    background: rgba(56, 189, 248, 0.2);
    border: 1px solid var(--accent);
  }}
  .log-time {{ font-family: monospace; color: var(--accent); font-weight: 600; }}
</style>
</head>
<body>
<div class="container">
  <header>
    <div>
      <h1>Timeline Replay: {html.escape(self.name)}</h1>
      <span style="color: var(--text-muted); font-size: 0.85rem;">Total simulated time: {self.duration_seconds:.2f}s</span>
    </div>
    <span class="badge">{len(self.steps)} Simulation Steps</span>
  </header>

  <div class="controls-panel">
    <div class="scrubber-row">
      <input type="range" id="scrubber" min="0" max="{max(0, len(self.steps) - 1)}" value="0">
      <span class="time-badge" id="timeBadge">0.000s / {self.duration_seconds:.2f}s</span>
    </div>
    <div class="buttons-row">
      <div class="button-group">
        <button id="btnFirst" title="First Step">⏮</button>
        <button id="btnPrev" title="Previous Step">◀</button>
        <button id="btnPlay" title="Play / Pause">▶ Play</button>
        <button id="btnNext" title="Next Step">▶</button>
        <button id="btnLast" title="Last Step">⏭</button>
      </div>
      <div class="button-group">
        <button id="btnSpeed" title="Playback Speed">1.0x</button>
      </div>
    </div>
    <div class="action-banner" id="actionBanner">{html.escape(self.steps[0].action if self.steps else "No Steps")}</div>
    <div id="tonePad" style="display:flex; gap:6px; flex-wrap:wrap; align-items:center; background:var(--card-bg); padding:8px 12px; border-radius:6px;">
      <span style="font-size:0.8rem; font-weight:700; color:var(--accent); margin-right:6px;">🎵 TONE PAD:</span>
      <button class="tone-btn" onclick="playTone(261.63, 0.35)">C4</button>
      <button class="tone-btn" onclick="playTone(293.66, 0.35)">D4</button>
      <button class="tone-btn" onclick="playTone(329.63, 0.35)">E4</button>
      <button class="tone-btn" onclick="playTone(349.23, 0.35)">F4</button>
      <button class="tone-btn" onclick="playTone(392.00, 0.35)">G4</button>
      <button class="tone-btn" onclick="playTone(440.00, 0.35)">A4</button>
      <button class="tone-btn" onclick="playTone(493.88, 0.35)">B4</button>
      <button class="tone-btn" onclick="playTone(523.25, 0.35)">C5</button>
    </div>
  </div>

  <div class="main-content">
    <div class="visual-wrapper" id="visualContainer">
      {initial_svg}
    </div>
    <div class="log-wrapper">
      <div class="log-header">Step Event Log</div>
      <div class="log-list" id="logList"></div>
    </div>
  </div>
</div>

<script>
  const steps = {steps_json};
  let currentStep = 0;
  let isPlaying = false;
  let playInterval = null;
  let speedMultiplier = 1.0;

  const scrubber = document.getElementById('scrubber');
  const timeBadge = document.getElementById('timeBadge');
  const actionBanner = document.getElementById('actionBanner');
  const btnPlay = document.getElementById('btnPlay');
  const btnFirst = document.getElementById('btnFirst');
  const btnPrev = document.getElementById('btnPrev');
  const btnNext = document.getElementById('btnNext');
  const btnLast = document.getElementById('btnLast');
  const btnSpeed = document.getElementById('btnSpeed');
  const logList = document.getElementById('logList');
  const totalDuration = {self.duration_seconds};

  let audioCtx = null;
  function getAudioContext() {{
    if (!audioCtx) {{
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }}
    if (audioCtx.state === 'suspended') {{
      audioCtx.resume();
    }}
    return audioCtx;
  }}

  function playTone(freq, durationSec) {{
    if (!freq || freq <= 0) return;
    try {{
      const ctx = getAudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (durationSec || 0.3));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (durationSec || 0.3));
    }} catch (e) {{
      console.warn('Audio playback error:', e);
    }}
  }}

  steps.forEach((s, idx) => {{
    const item = document.createElement('div');
    item.className = 'log-item' + (idx === 0 ? ' active' : '');
    item.id = 'logItem-' + idx;
    item.innerHTML = `<span>${{s.action}}</span><span class="log-time">${{s.time.toFixed(2)}}s</span>`;
    item.onclick = () => setStep(idx);
    logList.appendChild(item);
  }});

  function setStep(idx) {{
    if (idx < 0) idx = 0;
    if (idx >= steps.length) idx = steps.length - 1;
    currentStep = idx;
    scrubber.value = idx;

    const s = steps[idx];
    timeBadge.textContent = `${{s.time.toFixed(3)}}s / ${{totalDuration.toFixed(2)}}s`;
    actionBanner.textContent = `[Step ${{s.step}}] ${{s.action}}`;

    if (s.tone && s.tone.freq) {{
      playTone(s.tone.freq, s.tone.duration || 0.3);
    }}
    document.querySelectorAll('.log-item').forEach(el => el.classList.remove('active'));
    const activeItem = document.getElementById('logItem-' + idx);
    if (activeItem) {{
      activeItem.classList.add('active');
      activeItem.scrollIntoView({{ block: 'nearest' }});
    }}
  }}

  scrubber.addEventListener('input', (e) => {{
    setStep(parseInt(e.target.value, 10));
  }});

  btnFirst.onclick = () => setStep(0);
  btnPrev.onclick = () => setStep(currentStep - 1);
  btnNext.onclick = () => setStep(currentStep + 1);
  btnLast.onclick = () => setStep(steps.length - 1);

  function togglePlay() {{
    isPlaying = !isPlaying;
    btnPlay.textContent = isPlaying ? '⏸ Pause' : '▶ Play';
    if (isPlaying) {{
      if (currentStep >= steps.length - 1) setStep(0);
      playInterval = setInterval(() => {{
        if (currentStep < steps.length - 1) {{
          setStep(currentStep + 1);
        }} else {{
          togglePlay();
        }}
      }}, 800 / speedMultiplier);
    }} else {{
      clearInterval(playInterval);
    }}
  }}
  btnPlay.onclick = togglePlay;

  const speeds = [0.5, 1.0, 2.0];
  let speedIdx = 1;
  btnSpeed.onclick = () => {{
    speedIdx = (speedIdx + 1) % speeds.length;
    speedMultiplier = speeds[speedIdx];
    btnSpeed.textContent = speedMultiplier.toFixed(1) + 'x';
    if (isPlaying) {{
      clearInterval(playInterval);
      playInterval = setInterval(() => {{
        if (currentStep < steps.length - 1) setStep(currentStep + 1);
        else togglePlay();
      }}, 800 / speedMultiplier);
    }}
  }};
</script>
</body>
</html>"""

    def show(self, filepath: str | Path | None = None) -> str:
        """Save the timeline replay HTML and open it in the default web browser."""
        html_content = self.render_html()
        if filepath is None:
            with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".html", delete=False) as f:
                filepath = f.name
                f.write(html_content)
        else:
            Path(filepath).write_text(html_content, encoding="utf-8")
        webbrowser.open(Path(filepath).as_uri())
        return str(filepath)


def _init_simulation_state(program_name: str) -> HardwareState:
    """Create a blank hardware state ready for stepped execution."""
    return HardwareState(
        program_name=program_name,
        status="Running",
        battery_level="100%",
        motors={p: MotorState(port=p, connected=False, speed=0, direction="fwd") for p in ("A", "B", "C", "D")},
        sensors={p: SensorState(port=p, sensor_type="none") for p in range(1, 7)},
        outputs={0: OutputState(channel=0, color="off"), 1: OutputState(channel=1, color="off")},
        lcd=LcdState(),
    )


def simulate_timeline(box_or_blocks: Any, default_step_time: float = 0.5) -> Timeline:
    """Simulate execution through the recorded commands in KnexBox and record state transitions."""
    blocks: list[Any] = []
    procedures: dict[str, list[Any]] = {}
    box_name = "Simulation"

    if hasattr(box_or_blocks, "_blocks"):
        blocks = list(box_or_blocks._blocks)
        box_name = getattr(box_or_blocks, "name", "Simulation")
        for p in getattr(box_or_blocks, "_procedures", []):
            name = p.fields.get("NAME")
            if name:
                procedures[name] = p.statements.get("DO", [])
    elif isinstance(box_or_blocks, list):
        blocks = box_or_blocks

    state = _init_simulation_state(box_name)
    steps: list[TimelineStep] = []
    current_time = 0.0

    steps.append(
        TimelineStep(
            step_index=0,
            time_seconds=current_time,
            action="Program Start / Initial State",
            state=copy.deepcopy(state),
        )
    )

    def _execute_blocks(seq: list[Any]) -> None:
        nonlocal current_time
        for b in seq:
            b_type = getattr(b, "block_type", "")
            fields = getattr(b, "fields", {})

            if b_type in ("knex_motor", "knex_motor_run", "knex_motor_rotations"):
                port = fields.get("MOTOR", fields.get("PORT", "A")).upper()
                speed = int(fields.get("SPEED", "40"))
                direction = "fwd" if fields.get("DIRECTION", "fwd") in ("fwd", "forward") else "rev"
                rotations = float(fields["ROTATIONS"]) if "ROTATIONS" in fields else None
                state.motors[port] = MotorState(
                    port=port,
                    connected=True,
                    speed=speed,
                    direction=direction,
                    rotations=rotations,
                    action="rotations" if rotations is not None else "running",
                )
                action = f"Motor {port} {'forward' if direction == 'fwd' else 'reverse'} {speed}%" + (
                    f" ({rotations} rot)" if rotations else ""
                )
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action=action,
                        state=copy.deepcopy(state),
                    )
                )

            elif b_type == "knex_motor_pair":
                ports = fields.get("PORTS", "AB").upper()
                speed = int(fields.get("SPEED", "40"))
                direction = "fwd" if fields.get("DIRECTION", "fwd") in ("fwd", "forward") else "rev"
                rotations = float(fields["ROTATIONS"]) if "ROTATIONS" in fields else None
                for port in ports:
                    if port in state.motors:
                        state.motors[port] = MotorState(
                            port=port,
                            connected=True,
                            speed=speed,
                            direction=direction,
                            rotations=rotations,
                            action="rotations" if rotations is not None else "running",
                        )
                action = f"Motor Pair {ports} {'forward' if direction == 'fwd' else 'reverse'} {speed}%"
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action=action,
                        state=copy.deepcopy(state),
                    )
                )

            elif b_type == "knex_stop_all":
                for p in state.motors:
                    state.motors[p] = MotorState(port=p, connected=False, speed=0, direction="fwd", action="idle")
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action="Stop All Motors",
                        state=copy.deepcopy(state),
                    )
                )

            elif b_type == "knex_stop_motor":
                port = fields.get("MOTOR", fields.get("PORT", "A")).upper()
                if port in state.motors:
                    state.motors[port] = MotorState(port=port, connected=False, speed=0, direction="fwd", action="idle")
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action=f"Stop Motor {port}",
                        state=copy.deepcopy(state),
                    )
                )

            elif b_type == "knex_wait":
                secs = float(fields.get("SECONDS", "1.0"))
                current_time += secs
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action=f"Wait {secs:.2f}s finished",
                        state=copy.deepcopy(state),
                    )
                )

            elif b_type == "knex_output_value":
                ch = int(fields.get("OUTPUT", fields.get("CHANNEL", "0")))
                val = fields.get("VALUE", "off")
                if ch in state.outputs:
                    state.outputs[ch] = OutputState(channel=ch, color=val)
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action=f"TriLED {ch} -> {val}",
                        state=copy.deepcopy(state),
                    )
                )

            elif b_type == "knex_beacon":
                raw_val = fields.get("VALUE", fields.get("COLOR", "green")).lower()
                val = {"ok": "green", "caution": "yellow", "alert": "red"}.get(raw_val, raw_val)
                for ch in (0, 1):
                    if ch in state.outputs:
                        state.outputs[ch] = OutputState(channel=ch, color=val)
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action=f"Beacon (TriLED 0 & 1) -> {val}",
                        state=copy.deepcopy(state),
                    )
                )

            elif b_type == "knex_sensor_led":
                port = int(fields.get("PORT", "1"))
                val = fields.get("STATE", fields.get("VALUE", "OFF"))
                if port in state.sensors:
                    s = state.sensors[port]
                    state.sensors[port] = SensorState(
                        port=port,
                        sensor_type="colour-light" if s.sensor_type == "none" else s.sensor_type,
                        value=s.value,
                        led_on=(val == "ON"),
                        gain=s.gain,
                    )
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action=f"Sensor {port} LED {val}",
                        state=copy.deepcopy(state),
                    )
                )

            elif b_type == "knex_sensor_gain":
                port = int(fields.get("PORT", "1"))
                gain = int(fields.get("GAIN", fields.get("VALUE", "0")))
                if port in state.sensors:
                    s = state.sensors[port]
                    state.sensors[port] = SensorState(
                        port=port,
                        sensor_type="colour-light" if s.sensor_type == "none" else s.sensor_type,
                        value=s.value,
                        led_on=s.led_on,
                        gain=gain,
                    )
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action=f"Sensor {port} Gain {gain}",
                        state=copy.deepcopy(state),
                    )
                )

            elif b_type == "knex_display_text":
                line = int(fields.get("LINE", "0"))
                txt = fields.get("TEXT", "")
                if 0 <= line <= 3:
                    state.lcd.lines[line] = txt
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action=f'LCD Line {line}: "{txt}"',
                        state=copy.deepcopy(state),
                    )
                )

            elif b_type == "knex_display_clear":
                state.lcd.lines = ["", "", "", ""]
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action="LCD Clear",
                        state=copy.deepcopy(state),
                    )
                )

            elif b_type == "knex_repeat":
                times = int(fields.get("TIMES", "1"))
                sub = getattr(b, "statements", {}).get("DO", [])
                for i in range(times):
                    steps.append(
                        TimelineStep(
                            step_index=len(steps),
                            time_seconds=current_time,
                            action=f"Repeat loop iteration {i + 1}/{times}",
                            state=copy.deepcopy(state),
                        )
                    )
                    _execute_blocks(sub)

            elif b_type == "knex_procedure_call":
                proc_name = fields.get("NAME", "")
                times = int(fields.get("TIMES", "1"))
                sub = procedures.get(proc_name, [])
                for i in range(times):
                    steps.append(
                        TimelineStep(
                            step_index=len(steps),
                            time_seconds=current_time,
                            action=f"Call procedure '{proc_name}' ({i + 1}/{times})",
                            state=copy.deepcopy(state),
                        )
                    )
                    _execute_blocks(sub)

            elif b_type == "knex_tone":
                freq = float(fields.get("FREQ", "440.0"))
                duration = float(fields.get("DURATION", "0.5"))
                note_name = fields.get("NOTE", f"{freq:.1f}Hz")
                action = f"Tone {note_name} ({freq:.0f}Hz) {duration:.2f}s"
                current_time += duration
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action=action,
                        state=copy.deepcopy(state),
                        tone={"freq": freq, "duration": duration, "note": note_name},
                    )
                )

            elif b_type == "knex_while":
                # For simulation of bounded while, execute the body once or up to max_iterations
                sub = getattr(b, "statements", {}).get("DO", [])
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=current_time,
                        action=f"While loop: {fields.get('CONDITION', '')}",
                        state=copy.deepcopy(state),
                    )
                )
                _execute_blocks(sub)

    _execute_blocks(blocks)

    # Automatic safety stop at program end (if any motors still running)
    any_active_motor = any(m.connected and m.speed > 0 for m in state.motors.values())
    if any_active_motor:
        for p in state.motors:
            state.motors[p] = MotorState(port=p, connected=False, speed=0, direction="fwd", action="idle")
        steps.append(
            TimelineStep(
                step_index=len(steps),
                time_seconds=current_time,
                action="End of Program: Auto Safety Stop",
                state=copy.deepcopy(state),
            )
        )

    return Timeline(name=box_name, steps=steps, duration_seconds=current_time)
