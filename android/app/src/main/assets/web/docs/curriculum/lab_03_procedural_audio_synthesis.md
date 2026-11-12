# Lab 3: Procedural Audio Synthesis & ADPCM Sound Compression

> **Course Module:** Phase 105.3 — Embedded Digital Signal Processing (DSP) & Acoustics  
> **Companion Notebook:** [`examples/notebooks/lab_03_procedural_audio_synthesis.ipynb`](../../examples/notebooks/lab_03_procedural_audio_synthesis.ipynb)  
> **Hardware Requirements:** K'NEX Control Box onboard speaker (Nuvoton ISD2130YYI Voice Macro Controller)

---

## 1. Learning Objectives

By the end of this lab, students will be able to:
1. Compute musical note frequencies using the **12-Tone Equal Temperament (12-TET)** pitch formula relative to concert pitch $A_4 = 440\text{ Hz}$.
2. Synthesize custom digital waveforms (Sine, Square, Triangle, Sawtooth) with **ADSR (Attack-Decay-Sustain-Release)** envelopes to eliminate acoustic click artifacts.
3. Understand how `knexflow_library` compresses 16-bit PCM waveforms into **4-bit IMA ADPCM** payloads and packs them into the **131,072-byte (128 KB) Sound Flash Area** with 24-bit directory checksums.
4. Trigger hardware sound playback via native bytecode `Opcode 0x0A OUTPUT_SOUND` (`once-wait`, `once-background`, and `stop`).

---

## 2. Theoretical Foundation

### 2.1 12-Tone Equal Temperament (12-TET) Pitch Math
In Western musical acoustics, each octave doubles the fundamental frequency, divided into 12 logarithmically spaced semitones. Given a MIDI note number $n$ (where $C_4 = 60$ and $A_4 = 69$), its fundamental frequency $f(n)$ in Hertz is:

$$f(n) = 440.0 \times 2^{\left(\frac{n - 69}{12}\right)}\text{ Hz}$$

For example:
- **Middle C ($C_4$, $n = 60$):** $f = 440 \times 2^{-9/12} \approx 261.63\text{ Hz}$.
- **Concert A ($A_4$, $n = 69$):** $f = 440.00\text{ Hz}$.
- **High C ($C_5$, $n = 72$):** $f = 440 \times 2^{3/12} \approx 523.25\text{ Hz}$.

### 2.2 Harmonic Waveforms & Chiptune Synthesis
Given a sample rate $f_s = 8000\text{ Hz}$ and instantaneous phase $\phi(t) = (f \cdot t) \bmod 1.0$:
- **Sine Wave:** $y(t) = \sin(2\pi \phi(t))$ — Pure fundamental frequency, warm flute-like tone.
- **Square Wave (50% Duty):** $y(t) = +1 \text{ if } \phi(t) < 0.5 \text{ else } -1$ — Rich odd harmonics ($3f, 5f, 7f$), classic 8-bit chiptune voice.
- **Triangle Wave:** $y(t) = 1 - 4|\phi(t) - 0.5|$ — Softer odd harmonics ($1/k^2$ roll-off).
- **Sawtooth Wave:** $y(t) = 2\phi(t) - 1$ — Both even and odd harmonics ($1/k$ roll-off), bright brassy timbre.

### 2.3 Nuvoton ISD2130 Sound Flash Architecture
The K'NEX Control Box includes an onboard **Nuvoton ISD2130YYI** audio processor connected to a 128 KB ($131,072$-byte) flash region:
1. **Directory Header (`offset 0x0000`):** Stores the entry count, individual sound asset start offsets, byte lengths, and a **24-bit additive checksum** over all payload bytes.
2. **ADPCM Compression:** Compressing 16-bit PCM down to 4-bit ADPCM achieves a $4:1$ compression ratio, allowing dozens of multi-second melodies and sound effects to reside in flash simultaneously.
3. **Bytecode Execution (`Opcode 0x0A OUTPUT_SOUND`):**
   - `action = 1`: Play sound index $k$ and **wait** for completion before advancing the flowchart.
   - `action = 2`: Play sound index $k$ asynchronously in the **background** while motors move.
   - `action = 3`: Immediately **stop** active audio playback.

---

## 3. Hands-On Exercises

### Exercise 3.1: Synthesizing Notes, Melodies & Retro Effects in KinexBasic
```basic
# Play a 12-TET musical phrase
play note C4 for 0.25
play note E4 for 0.25
play note G4 for 0.25
play note C5 for 0.5

# Trigger a procedural retro synthesizer effect
play synth powerup

# Play a built-in polyphonic melody
play melody "lion_fanfare"
stop all
```

### Exercise 3.2: Inspecting Waveforms & Compiling Hardware Sound Areas in Python
```python
from knexflow_library import KnexBox, parse_note_frequency, get_preset, synthesize_pcm

# 1. Verify 12-TET pitch math
for note in ["C4", "E4", "G4", "A4", "C5"]:
    print(f"{note}: {parse_note_frequency(note):.2f} Hz")

# 2. Compile a program with hardware ISD2130 sound generation enabled
box = KnexBox("Lab 3 Audio")
box.tone("C5", duration=0.3)
box.tone("G5", duration=0.5)
box.stop_all()

pkg = box.compile(hardware_sound=True)
print(f"Sound entries compiled: {len(pkg.sounds)}")
for entry in pkg.sounds:
    print(f"  Sound #{entry.index}: {entry.length} bytes (start={entry.start_offset})")
```

---

## 4. Safety & Verification Checklist

- [ ] **Acoustic Checksum Integrity:** Confirm that `pkg.sound_area_usable_length` is non-zero when `hardware_sound=True` and that `parse_sound_area` verifies every directory entry without truncation.
- [ ] **Port 7 Onboard Microphone:** Remember that the onboard condenser microphone on Port 7 (`mic()`) can detect acoustic claps or tones emitted during lab exercises!
