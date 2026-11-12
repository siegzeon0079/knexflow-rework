"""Unit tests for 128x64 monochrome LCD graphics, GIF conversion, and animation opcodes."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

import knexflow_library as library
from knexflow_library.image import (
    FRAME_BYTES,
    FRAME_HEIGHT,
    FRAME_WIDTH,
    MAX_FRAMES,
    build_image_area,
    convert_gif_to_frames,
    create_blank_grid,
    decode_bitmap_frame,
    draw_circle,
    draw_line,
    draw_rectangle,
    encode_bitmap_frame,
    frame_to_ascii,
    generate_lion_mascot_animation,
    generate_lion_mascot_frame,
    generate_oiia_spinning_cat_animation,
    generate_radar_sweep_animation,
    generate_robot_eyes_animation,
)


try:
    from PIL import Image
    HAS_PILLOW = True
except ImportError:
    HAS_PILLOW = False


class LcdImageTests(unittest.TestCase):
    def test_grid_creation_and_encoding_roundtrip(self) -> None:
        grid = create_blank_grid(0)
        self.assertEqual(len(grid), 64)
        self.assertEqual(len(grid[0]), 128)

        # Draw a test pattern
        draw_rectangle(grid, 10, 10, 20, 15, fill=True)
        draw_circle(grid, 80, 32, 10, fill=True)
        draw_line(grid, 0, 0, 127, 63)

        encoded = encode_bitmap_frame(grid)
        self.assertEqual(len(encoded), FRAME_BYTES)

        decoded = decode_bitmap_frame(encoded)
        self.assertEqual(len(decoded), 64)
        self.assertEqual(len(decoded[0]), 128)

        # Verify pixel-exact equality
        for y in range(64):
            for x in range(128):
                self.assertEqual(grid[y][x], decoded[y][x], f"Mismatch at ({x}, {y})")

    def test_native_hardware_band_bit_ordering(self) -> None:
        # Verify the documented hardware layout:
        # Top row of band 0 (y=0) at column x=0 must set bit 7 (0x80) of byte 0.
        grid = create_blank_grid(0)
        grid[0][0] = 1
        encoded = encode_bitmap_frame(grid)
        self.assertEqual(encoded[0], 0x80)

        # Bottom row of band 0 (y=7) at column x=0 must set bit 0 (0x01) of byte 0.
        grid[0][0] = 0
        grid[7][0] = 1
        encoded = encode_bitmap_frame(grid)
        self.assertEqual(encoded[0], 0x01)

        # Row 8 is band 1 (y=8), column 5 must be byte 128 + 5 = 133 with bit 7 set.
        grid[7][0] = 0
        grid[8][5] = 1
        encoded = encode_bitmap_frame(grid)
        self.assertEqual(encoded[128 + 5], 0x80)

    def test_build_image_area(self) -> None:
        f1 = bytes([0xAA] * FRAME_BYTES)
        f2 = bytes([0x55] * FRAME_BYTES)

        area, length = build_image_area([f1, f2])
        self.assertEqual(len(area), 32768)
        self.assertEqual(length, 2048)
        self.assertEqual(area[:FRAME_BYTES], f1)
        self.assertEqual(area[FRAME_BYTES : FRAME_BYTES * 2], f2)
        self.assertEqual(area[FRAME_BYTES * 2 :], bytes(32768 - 2048))

        # Enforce 32 frames cap
        with self.assertRaisesRegex(ValueError, "Maximum supported frames is 32"):
            build_image_area([f1] * 33)

    def test_frame_to_ascii_preview(self) -> None:
        grid = create_blank_grid(0)
        draw_rectangle(grid, 20, 10, 16, 8, fill=True)
        frame = encode_bitmap_frame(grid)

        ascii_art = frame_to_ascii(frame, scale_x=2, border=True)
        self.assertIn("┌", ascii_art)
        self.assertIn("┐", ascii_art)
        self.assertIn("█", ascii_art)

    def test_procedural_animations(self) -> None:
        eyes = generate_robot_eyes_animation()
        self.assertGreaterEqual(len(eyes), 8)
        self.assertLessEqual(len(eyes), MAX_FRAMES)
        for frame in eyes:
            self.assertEqual(len(frame), FRAME_BYTES)

        radar = generate_radar_sweep_animation(steps=12)
        self.assertEqual(len(radar), 12)
        for frame in radar:
            self.assertEqual(len(frame), FRAME_BYTES)

    @unittest.skipUnless(HAS_PILLOW, "Pillow is required for GIF conversion")
    def test_synthetic_gif_conversion(self) -> None:
        from PIL import Image

        # Create a synthetic 2-frame animated GIF in a temp dir
        with tempfile.TemporaryDirectory() as temp_dir:
            gif_path = Path(temp_dir) / "test_anim.gif"

            im1 = Image.new("RGB", (100, 100), (255, 255, 255))
            im2 = Image.new("RGB", (100, 100), (0, 0, 0))

            im1.save(
                gif_path,
                save_all=True,
                append_images=[im2],
                duration=100,
                loop=0,
            )

            frames = convert_gif_to_frames(gif_path, max_frames=10, dither=False)
            self.assertEqual(len(frames), 2)
            for f in frames:
                self.assertEqual(len(f), FRAME_BYTES)

    def test_box_image_animation_compilation_and_disasm(self) -> None:
        box = library.KnexBox("ImageAnimationBot")
        box.generate_procedural_animation("eyes")

        # Play animation sequence
        box.display_image(0)
        box.wait(0.2)
        box.display_image(1)
        box.wait(0.2)
        box.clear_image()

        compiled = box.compile()
        self.assertEqual(compiled.image_length, len(box._images) * FRAME_BYTES)
        self.assertEqual(len(compiled.image_area), 32768)

        # Extract images roundtrip
        extracted = compiled.extract_images()
        self.assertEqual(len(extracted), len(box._images))
        self.assertEqual(extracted[0], box._images[0])

        # Verify disassembly
        disasm = box.disassemble()
        self.assertIn("OUTPUT_IMAGE", disasm)
        self.assertIn("img=0", disasm)
        self.assertIn("img=1", disasm)
        self.assertIn("clear", disasm)

    def test_box_play_animation_helper(self) -> None:
        box = library.KnexBox("LoopAnim")
        f1 = bytes([0] * FRAME_BYTES)
        f2 = bytes([1] * FRAME_BYTES)
        f3 = bytes([2] * FRAME_BYTES)
        box.set_images([f1, f2, f3])

        box.play_animation(start_frame=0, end_frame=2, frame_duration=0.15)
        disasm = box.disassemble()

        self.assertIn("img=0", disasm)
        self.assertIn("img=1", disasm)
        self.assertIn("img=2", disasm)

    def test_procedural_oiia_spinning_cat_animation(self) -> None:
        frames = generate_oiia_spinning_cat_animation(steps=16)
        self.assertEqual(len(frames), 16)
        for frame in frames:
            self.assertEqual(len(frame), FRAME_BYTES)
            ascii_preview = frame_to_ascii(frame)
            self.assertIn("┌", ascii_preview)
            self.assertGreater(len(ascii_preview), 1000)

        # Test KnexBox integration with oiia preset
        box = library.KnexBox("OiiaPresetTest")
        box.generate_procedural_animation("oiia")
        self.assertEqual(len(box._images), 16)

    def test_oiia_oiia_rtttl_preset(self) -> None:
        self.assertIn("oiia_oiia", library.RTTTL_PRESETS)
        name, notes = library.parse_rtttl("oiia_oiia")
        self.assertEqual(name, "OiiaOiia")
        self.assertGreaterEqual(len(notes), 12)
        self.assertAlmostEqual(notes[0][0], 659.3, delta=1.0)

    def test_procedural_dashboard_frames(self) -> None:
        frames = library.generate_dashboard_frames()
        self.assertEqual(len(frames), 4)
        for frame in frames:
            self.assertEqual(len(frame), FRAME_BYTES)
            ascii_preview = frame_to_ascii(frame)
            self.assertIn("┌", ascii_preview)
            self.assertGreater(len(ascii_preview), 1000)

        box = library.KnexBox("DashPresetTest")
        box.generate_procedural_animation("dashboard")
        self.assertEqual(len(box._images), 4)

        from examples.lcd_dashboard import build_dashboard_program
        dash_box = build_dashboard_program(frames)
        compiled = dash_box.compile()
        self.assertGreater(compiled.control_program_length, 300)
        self.assertEqual(len(compiled.image_area), 32768)
        disasm = compiled.disassemble()
        self.assertNotIn("0x0000", disasm)
        self.assertNotIn("else 0x0000", disasm)

    def test_reaction_benchmark_frames_and_program(self) -> None:
        frames = library.generate_reaction_timer_frames()
        self.assertEqual(len(frames), 4)
        for frame in frames:
            self.assertEqual(len(frame), FRAME_BYTES)
            ascii_preview = frame_to_ascii(frame)
            self.assertIn("┌", ascii_preview)
            self.assertGreater(len(ascii_preview), 1000)

        box = library.KnexBox("ReactionPresetTest")
        box.generate_procedural_animation("reaction")
        self.assertEqual(len(box._images), 4)

        from examples.reaction_stopwatch import build_reaction_benchmark_program
        bench_box = build_reaction_benchmark_program(frames)
        compiled = bench_box.compile()
        self.assertGreater(compiled.control_program_length, 300)
        self.assertEqual(len(compiled.image_area), 32768)
        disasm = compiled.disassemble()
        self.assertIn("elapsed_time()", disasm)
        self.assertIn("random()", disasm)
        self.assertNotIn("0x0000", disasm)
        self.assertNotIn("else 0x0000", disasm)

    def test_lion_mascot_frame_generation(self) -> None:
        proud_frame = generate_lion_mascot_frame(roaring=False)
        self.assertEqual(len(proud_frame), FRAME_BYTES)
        ascii_proud = frame_to_ascii(proud_frame)
        self.assertIn("┌", ascii_proud)
        self.assertGreater(len(ascii_proud), 1000)

        roar_frame = generate_lion_mascot_frame(roaring=True)
        self.assertEqual(len(roar_frame), FRAME_BYTES)
        ascii_roar = frame_to_ascii(roar_frame)
        self.assertIn("┌", ascii_roar)
        self.assertGreater(len(ascii_roar), 1000)
        self.assertNotEqual(proud_frame, roar_frame)

    def test_lion_mascot_animation_generation(self) -> None:
        frames = generate_lion_mascot_animation(steps=16)
        self.assertEqual(len(frames), 16)
        for frame in frames:
            self.assertEqual(len(frame), FRAME_BYTES)

        box = library.KnexBox("LionMascotTest")
        box.generate_procedural_animation("lion")
        self.assertEqual(len(box._images), 16)

        box_mascot = library.KnexBox("MascotAliasTest")
        box_mascot.generate_procedural_animation("mascot")
        self.assertEqual(len(box_mascot._images), 16)

    def test_lion_mascot_box_and_devices_helpers(self) -> None:
        box = library.KnexBox("LionHelpers")
        box.show_mascot(animated=False)
        self.assertEqual(len(box._images), 1)

        box.show_mascot(animated=True)
        self.assertEqual(len(box._images), 16)

        box_roar = library.KnexBox("RoarSolo")
        box_roar.roar()
        self.assertEqual(len(box_roar._images), 1)

        from knexflow_library.devices import Brain, SoundType
        brain = Brain("LionBrainTest")
        brain.show_mascot(animated=False)
        self.assertEqual(len(brain.box._images), 1)
        brain.roar(play_sound=True)

        self.assertIn("lion_roar", library.RTTTL_PRESETS)
        self.assertIn("lion_fanfare", library.RTTTL_PRESETS)

        from examples.lion_mascot import run_lion_mascot_demo
        demo_box = run_lion_mascot_demo(preview=False)
        compiled = demo_box.compile()
        self.assertGreater(compiled.control_program_length, 200)
        self.assertEqual(len(compiled.image_area), 32768)

    def test_robot_eyes_and_dashboard_presets(self) -> None:
        box = library.KnexBox("EyesTest")
        box.use_robot_eyes()
        self.assertGreaterEqual(len(box._images), 12)
        box.show_expression("happy")
        box.show_expression("alert")
        box.show_expression("blink")
        compiled = box.compile()
        self.assertGreater(compiled.control_program_length, 136)
        self.assertGreater(compiled.image_length, 1024)

        box_dash = library.KnexBox("DashTest")
        box_dash.use_dashboard_images()
        self.assertEqual(len(box_dash._images), 4)
        box_dash.display_image("system")
        box_dash.display_image("radar")
        compiled_dash = box_dash.compile()
        self.assertGreater(compiled_dash.control_program_length, 136)
        self.assertEqual(compiled_dash.image_length, 4096)

    def test_kbasic_images_directive_and_named_expressions(self) -> None:
        from knexflow_library.parser import parse_kbasic

        kbas_code = """
images robot_eyes
display image neutral
wait 0.5
display image happy
wait 0.5
display image alert
wait 0.5
display image clear
"""
        box = parse_kbasic(kbas_code, name="EyesKbas")
        self.assertGreaterEqual(len(box._images), 12)
        compiled = box.compile()
        self.assertGreater(compiled.control_program_length, 136)
        self.assertGreater(compiled.image_length, 1024)

        # Test auto-attaching eyes when display image <expression> is used without images directive
        auto_kbas = """
display image happy
wait 1.0
display image alert
"""
        auto_box = parse_kbasic(auto_kbas, name="AutoEyes")
        self.assertGreaterEqual(len(auto_box._images), 12)
        compiled_auto = auto_box.compile()
        self.assertGreater(compiled_auto.image_length, 1024)


if __name__ == "__main__":
    unittest.main()

