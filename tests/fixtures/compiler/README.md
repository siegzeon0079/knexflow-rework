# Official compiler fixtures

## `wait-1`

- Input: [`wait-1.xml`](./wait-1.xml), a motor-free start → wait 1 second → stop-all chart.
- Output: [`wait-1.official.json`](./wait-1.official.json), captured from the installed official compiler (`K'Nex Robotics.exe`, version `1.0.6058.26531`).
- Output area: 32,768 control-program bytes; usable length 195; image length 0; no sound area.
- Reproducibility check: two consecutive official compiles produced identical control-program bytes. A later compile differed only at offsets 69 and 70 in this fixture, the minute and second fields.
- Volatile bytes: control-program offsets 65–70 encode local year, month, day, hour, minute, and second. Compiler parity comparisons should ignore these six date bytes; the executable bytecode begins at offset 136.
- Stable executable bytecode SHA-256: `cc9109cc93d687bb9a582e56958d6f48415a0a51a73dbae97ce960e56bab3d1b`.

The fixture contains compiled output only. Tests must not upload it or start it on a controller.

## `motor-a-forward-30`

- Input: [`motor-a-forward-30.xml`](./motor-a-forward-30.xml), motor A forward at 30%, wait 1 second, stop all.
- Output: [`motor-a-forward-30.official.json`](./motor-a-forward-30.official.json), captured from the same installed official compiler.
- Output area: 32,768 control-program bytes; usable length 215; port A requirement set; image length 0; no sound area.
- Reproducibility check: two consecutive official compiles differed only at offset 70 (the seconds field in the local timestamp).
- Volatile bytes are control-program offsets 65–70, as described above.
- Stable executable bytecode SHA-256: `fe0d471c23f600f9dfa3e488c6e740dc9fd054bf897b88f5916e58fff77d7e89`.

The motor command appears only in compiler output fixtures and unit tests. These fixtures were not uploaded or executed.

## `motor-d-reverse-55`

- Input: [`motor-d-reverse-55.xml`](./motor-d-reverse-55.xml), motor D reverse at 55%, wait 2 seconds, stop all.
- Output: [`motor-d-reverse-55.official.json`](./motor-d-reverse-55.official.json), captured from the same installed official compiler.
- Output area: 32,768 control-program bytes; usable length 215; port D requirement set; image length 0; no sound area.
- Reproducibility check: two consecutive official compiles differed only at offset 70 (the seconds field in the local timestamp).
- Volatile bytes are control-program offsets 65–70.
- Stable executable bytecode SHA-256: `cc62a1510a17273b6d7105e07713878652216116921f219f956d015b06cc5604`.

The fixture exercises reverse direction and the highest-numbered motor port. It was not uploaded or executed.

## `motor-b-forward-1`

- Input: [`motor-b-forward-1.xml`](./motor-b-forward-1.xml), motor B forward at 1%, wait 1 second, stop all.
- Output: [`motor-b-forward-1.official.json`](./motor-b-forward-1.official.json).
- Output area: 32,768 control-program bytes; usable length 215; port B requirement set; image length 0; no sound area.
- Reproducibility check: two consecutive compiles produced identical bytes.
- Volatile bytes are control-program offsets 65–70.
- Stable executable bytecode SHA-256: `57a6cb3d497e59ffa27537839a578d613c490e1ffe29ae09e4f7798fdf7cb13f`.

## `motor-c-forward-100`

- Input: [`motor-c-forward-100.xml`](./motor-c-forward-100.xml), motor C forward at 100%, wait 1 second, stop all.
- Output: [`motor-c-forward-100.official.json`](./motor-c-forward-100.official.json).
- Output area: 32,768 control-program bytes; usable length 215; port C requirement set; image length 0; no sound area.
- Reproducibility check: two consecutive compiles produced identical bytes.
- Volatile bytes are control-program offsets 65–70.
- Stable executable bytecode SHA-256: `98d527c6da623da1e637f85ca26689feefe4bdeb2d1617d8f6cea9deabb7ecab`.

Both fixtures cover the motor speed endpoints and verify their respective header port bit. They are offline compiler output only and were not uploaded or executed.

## `expression-arithmetic`

- Input: [`expression-arithmetic.xml`](./expression-arithmetic.xml), motor A speed `10 + 20`, wait `0.5 + 0.5`, then stop all.
- Output: [`expression-arithmetic.official.json`](./expression-arithmetic.official.json).
- Output area: 32,768 control-program bytes; usable length 227; port A requirement set; image length 0; no sound area.
- Reproducibility check: repeated official compiles differed only at offset 70 (the seconds field).
- Volatile bytes are control-program offsets 65–70.
- Stable executable bytecode SHA-256: `f8c3f8ec0f8028fa854b97d887a92757762c726548f9bf2a946d00b92265f237`.
- Numeric addition is emitted as two RPN constants, opcode `0x01` (plus), then opcode `0x10` (read result).

The expression fixture is offline compiler output only and was not uploaded or executed.

## `motor-a-reverse-rotations-2`

- Input: [`motor-a-reverse-rotations-2.xml`](./motor-a-reverse-rotations-2.xml), motor A reverse for 2 rotations at 40% power.
- Output: [`motor-a-reverse-rotations-2.official.json`](./motor-a-reverse-rotations-2.official.json).
- Output area: 32,768 control-program bytes; usable length 182; port A requirement set; image length 0; no sound area.
- A repeat official compile matched every byte except volatile timestamp offsets 65–70.
- The native motor action is `3` (`Rotations`), the requested rotations are a big-endian float, and the instruction waits for motor completion.
- The chart omits an explicit stop block. The official compiler appends a safety stop for the selected motor port before the normal program stop.
- Volatile bytes are control-program offsets 65–70.
- Stable executable bytecode SHA-256: `a8f07c4929b0416d19244a6cee325cbbee5026c8e2595c6f4cb10380409a4abf`.

This fixture is offline compiler output only and was not uploaded or executed.

## `motor-pair-a-forward-d-reverse-rotations`

- Input: [`motor-pair-a-forward-d-reverse-rotations.xml`](./motor-pair-a-forward-d-reverse-rotations.xml), Port A forward at 80% with Port D reverse at 70%, together for 1.5 rotations.
- Output: [`motor-pair-a-forward-d-reverse-rotations.official.json`](./motor-pair-a-forward-d-reverse-rotations.official.json).
- Output area: 32,768 control-program bytes; usable length 198; ports A and D required; image length 0; no sound area.
- Native action is `3` (`Rotations`). The wait mask is `0x09`, selecting both A and D; each motor retains its own direction and power.
- Volatile bytes are control-program offsets 65–70.
- Stable executable bytecode SHA-256: `52eb29127fa2ec0a7aad1cbd290063b89ed23cdb67e3b68464cd19bcc00a50d4`.

## `motor-pair-b-reverse-c-forward-continuous`

- Input: [`motor-pair-b-reverse-c-forward-continuous.xml`](./motor-pair-b-reverse-c-forward-continuous.xml), Port B reverse at 25% with Port C forward at 90%, continuously.
- Output: [`motor-pair-b-reverse-c-forward-continuous.official.json`](./motor-pair-b-reverse-c-forward-continuous.official.json).
- Output area: 32,768 control-program bytes; usable length 206; ports B and C required; image length 0; no sound area.
- Native action is `1` (`Indefinite`), with no completion wait. The official compiler's generated safety stop includes Port A as well as B and C in this case; the Python port preserves this emitted behavior.
- Volatile bytes are control-program offsets 65–70.
- Stable executable bytecode SHA-256: `6ccd232e7a60bab021c7455230f53bb8368c9f231c56bec194eebfaa3567eb98`.

Both fixtures are offline official-compiler output only and were not uploaded or executed.

## `repeat-wait-1-twice-then-wait-2`

- Input: [`repeat-wait-1-twice-then-wait-2.xml`](./repeat-wait-1-twice-then-wait-2.xml), repeat wait 1 second twice, then wait 2 seconds.
- Output: [`repeat-wait-1-twice-then-wait-2.official.json`](./repeat-wait-1-twice-then-wait-2.official.json).
- Output area: 32,768 control-program bytes; usable length 169; no motor requirements, image assets, or sound area.
- A repeat official compile matched every byte except volatile timestamp offsets 65–70.
- The repeat is expanded into two wait instructions, followed by the continuation. Flow-item IDs are assigned in reverse order after expansion.
- Volatile bytes are control-program offsets 65–70.
- Stable executable bytecode SHA-256: `5332cd7c6736a45141c8068f0d3b6dcd2e7d7d1e44c9363683224be3125f6e98`.

This fixture is offline official-compiler output only and was not uploaded or executed.

## Numeric conditional branch fixtures

These fixtures exercise the native comparison opcode and branch/link fixups
using numeric literal expressions. The Python subset supports waits and
motor actions in branch bodies, with motor branches requiring an explicit
shared stop-all continuation. Variable names, nested decisions, and multiple
decisions remain outside the numeric-only conditional subset.

| Fixture | Shape | Usable length | Stable executable SHA-256 |
|---|---|---:|---|
| [`if-numeric-true-branch-only.xml`](./if-numeric-true-branch-only.xml) | One then wait; no else or continuation | 172 | `d30ebd1da8dbe510eaa9bdea52550532e92adb8d6d2059c9651060806ca951bc` |
| [`if-numeric-two-branches-no-continuation.xml`](./if-numeric-two-branches-no-continuation.xml) | Then/else waits; no continuation | 180 | `1527d80a9da64e492ad38551d1121e2a51cc764a1e3c82becb932ea2090af00c` |
| [`if-numeric-both-branches-with-continuation.xml`](./if-numeric-both-branches-with-continuation.xml) | Then/else waits and shared wait continuation | 189 | `5d05ef7416132230ec3989792e6a7e781c79262661225ebe44fd23c436b94ec0` |
| [`if-numeric-true-branch-with-continuation.xml`](./if-numeric-true-branch-with-continuation.xml) | Then wait and continuation, implicit false path | 189 | `b58ee7a02fbc788e1741cb6c32d6fab0fc4ba8c35c2d90f297c136f2697920eb` |
| [`if-numeric-motor-then-wait-else-stop.xml`](./if-numeric-motor-then-wait-else-stop.xml) | Then motor A forward at 30%, else wait 1 second, shared stop-all continuation | 235 | `d09d774cbfc37d4c34a417fef9dd6fe62b27da85bd835e2b3cdd34833a093b43` |

Official outputs are stored beside each input XML. For each fixture, timestamp
bytes at control-program offsets 65–70 are volatile; tests compare the full
package with the fixture timestamp reconstructed.

The motor branch fixture declares Port A as required and emits a shared
stop-all instruction before the normal program stop. A repeat official compile
matched all bytes outside volatile timestamp offsets 65–70.

These branch fixtures are offline compiler output only and were not uploaded or executed.

## Distance conditional motor branch fixtures

| Fixture | Shape | Usable length | Motors | Stable executable SHA-256 |
|---|---|---:|---|---|
| [`if-distance-rotation-then-wait-stop-all.xml`](./if-distance-rotation-then-wait-stop-all.xml) | Port 2 `< 100`; then Port A reverse, 2 rotations at 40%; else wait; stop-all | 232 | A | `a9cac8282b61c9348b1131eef5021b1e04e9cc2ff80c11ecb24ab808298f4e15` |
| [`if-distance-rotation-else-wait-stop-all.xml`](./if-distance-rotation-else-wait-stop-all.xml) | Port 4 `>= 200`; then wait; else Port D forward, 1.5 rotations at 60%; stop-all | 232 | D | `b47f95d9934056b2fb72841242ac4928635dac4a38426b234295cde52fec7faa` |
| [`if-distance-motor-pair-rotations-then-stop-all.xml`](./if-distance-motor-pair-rotations-then-stop-all.xml) | Port 3 `<= 300`; then A/D coordinated rotations; else wait; stop-all | 240 | A, D | `5624d5653aa1d75eca78cbe22db73b2db659c889872694f59e3ea86237f253b1` |
| [`if-distance-motor-pair-continuous-else-stop-all.xml`](./if-distance-motor-pair-continuous-else-stop-all.xml) | Port 5 `> 500`; then wait; else B/C coordinated continuous action; stop-all | 240 | B, C | `28622f2882a5b435a7c87685a5191d60528cb9d0407312ecd6b457c79869a2d9` |
| [`if-distance-rotation-then-wait-stop-all-port-b.xml`](./if-distance-rotation-then-wait-stop-all-port-b.xml) | Port 6 `!= 0`; then Port B rotation followed by wait; else wait; stop-all | 241 | B | `7216e054d15a633633445fa64502fcbcf861ce6229d49a77cd9a338d7c2adcaa` |

These fixtures validate rotation completion masks, coordinated motor
parameters, branch layout, motor-port requirements, and explicit stop-all
continuations. Timestamp bytes at control-program offsets 65–70 are volatile.
All outputs are offline compiler results; none were uploaded or executed.

## `if-variable-assignment-then-wait-else-wait`

- Input: [`if-variable-assignment-then-wait-else-wait.xml`](./if-variable-assignment-then-wait-else-wait.xml), assign `count = 3`, compare `count > 2`, then wait 1 second or wait 2 seconds.
- Output: [`if-variable-assignment-then-wait-else-wait.official.json`](./if-variable-assignment-then-wait-else-wait.official.json).
- Output area: 32,768 control-program bytes; usable length 188; no motor requirements, image assets, or sound area.
- The fixture covers numeric assignment opcode `0x0D` and variable-read expression opcode `0x06`; the compiler assigns the variable the process-item ID used by its read.
- Volatile bytes are control-program offsets 65–70.
- Stable executable bytecode SHA-256: `073a6607185393c4d23e3c9b3742bc934819bf5ad6c2944b6c7edb98d4d0ed2f`.

The fixture is offline compiler output only and was not uploaded or executed.

## `if-distance-waits-port-1`

- Input: [`if-distance-waits-port-1.xml`](./if-distance-waits-port-1.xml), compare distance sensor port 1 against 100 mm, then wait 1 second or wait 2 seconds.
- Output: [`if-distance-waits-port-1.official.json`](./if-distance-waits-port-1.official.json).
- Output area: 32,768 control-program bytes; usable length 177; sensor port 1 requires sensor ID 1 (distance, millimetres); no motors, image assets, or sound area.
- The fixture covers the native distance-read expression (`0x08`, zero-based port index) in a conditional and the sensor requirement/header metadata.
- Volatile bytes are control-program offsets 65–70.
- Stable executable bytecode SHA-256: `1e6d8226025c5111930af9b674d2dfe54e9ab6272c74825540aea99ebb328f65`.

The fixture is offline compiler output only and was not uploaded or executed.

## `if-distance-greater-equal-port-4`

- Input: [`if-distance-greater-equal-port-4.xml`](./if-distance-greater-equal-port-4.xml), compare distance sensor port 4 with `100 + 20` mm using `>=`, then wait 1 second or wait 2 seconds.
- Output: [`if-distance-greater-equal-port-4.official.json`](./if-distance-greater-equal-port-4.official.json).
- Output area: 32,768 control-program bytes; usable length 183; sensor port 4 requires sensor ID 1 (distance, millimetres); no motors, image assets, or sound area.
- The fixture verifies the port-index encoding, `>=` comparison enum, and arithmetic threshold expression.
- Volatile bytes are control-program offsets 65–70.
- Stable executable bytecode SHA-256: `a6ffe3270651382414a0351c2977d2835f7c3d40c472f04b060cf298bba7ef66`.

The fixture is offline compiler output only and was not uploaded or executed.

## Additional distance conditional fixtures

| Fixture | Shape | Usable length | Stable executable SHA-256 |
|---|---|---:|---|
| [`if-distance-variable-threshold-port-2.xml`](./if-distance-variable-threshold-port-2.xml) | Assign `limit = 100 + 20`; compare port 2 distance `< limit` | 191 | `3d2fc07a3cd4da1de08310984351fd2bbecc7e66eb166754937137e79120194a` |
| [`if-distance-less-equal-port-6.xml`](./if-distance-less-equal-port-6.xml) | Compare port 6 distance `<= 2500` | 177 | `cb70cff2dd15f9da8292fe453ba766651347fee02277e34cb654cb0ece94b385` |
| [`if-distance-not-equal-port-3.xml`](./if-distance-not-equal-port-3.xml) | Compare port 3 distance `!= 0` | 177 | `b0cefb9b0837bd73926862a6701ef6af61f887117a5ad112113d282491b6e89c` |

Outputs are stored beside the inputs. These fixtures verify reading an
assigned variable as the distance threshold, the last supported sensor port,
and another comparison enum. All require a distance sensor in millimetres;
timestamp bytes at control-program offsets 65–70 are volatile. These are
offline compiler outputs only and were not uploaded or executed.

## Further distance conditional fixtures

| Fixture | Shape | Usable length | Stable executable SHA-256 |
|---|---|---:|---|
| [`if-distance-equal-port-1.xml`](./if-distance-equal-port-1.xml) | Port 1 `== 100`, then/else waits | 177 | `6292bf54228e5e5b9dbdb597db5d244fa39a87acf7fa04303ddbb713a879929d` |
| [`if-distance-greater-port-5.xml`](./if-distance-greater-port-5.xml) | Port 5 `> 2000`, then/else waits | 177 | `af0d9bc8b78fc2ebc435bb02f6319b05de14952f33e5017b30c185bb30b00525` |
| [`if-distance-variable-arithmetic-threshold-port-2.xml`](./if-distance-variable-arithmetic-threshold-port-2.xml) | Assign `limit = 100`; port 2 `< limit + 20` | 191 | `a2389b218434a5c7d3559a9cad159502a17508af663e4fec81a6ec5292f8710a` |
| [`if-distance-waits-with-continuation-port-3.xml`](./if-distance-waits-with-continuation-port-3.xml) | Port 3 `< 100`, then/else waits and shared wait continuation | 186 | `c95fb180afe6cce0819a22fb0c8593bab998e0c9d8a7615c391b44a8c75e24f0` |
| [`if-distance-motor-then-wait-stop-all.xml`](./if-distance-motor-then-wait-stop-all.xml) | Port 2 `< 100`, then motor A forward at 30%, else wait, explicit stop-all | 232 | `b9148ebbe13cf555ea4dbd1559a438be52d694db6a0c2405c3c8c292d3eda5ac` |

Outputs are stored beside the inputs. These fixtures verify all six native
distance comparison enums, arithmetic on an assigned threshold variable,
shared continuation links, motor requirement metadata, and the explicit
stop-all safety gate. Timestamp bytes at control-program offsets 65–70 are
volatile. Offline compiler outputs only; none were uploaded or executed.

## Distance conditional motor branch fixtures

| Fixture | Shape | Usable length | Motors | Stable executable SHA-256 |
|---|---|---:|---|---|
| [`if-distance-rotation-then-wait-stop-all.xml`](./if-distance-rotation-then-wait-stop-all.xml) | Port 2 `< 100`; then Port A reverse, 2 rotations at 40%; else wait; stop-all | 232 | A | `a9cac8282b61c9348b1131eef5021b1e04e9cc2ff80c11ecb24ab808298f4e15` |
| [`if-distance-rotation-else-wait-stop-all.xml`](./if-distance-rotation-else-wait-stop-all.xml) | Port 4 `>= 200`; then wait; else Port D forward, 1.5 rotations at 60%; stop-all | 232 | D | `b47f95d9934056b2fb72841242ac4928635dac4a38426b234295cde52fec7faa` |
| [`if-distance-motor-pair-rotations-then-stop-all.xml`](./if-distance-motor-pair-rotations-then-stop-all.xml) | Port 3 `<= 300`; then A/D coordinated rotations; else wait; stop-all | 240 | A, D | `5624d5653aa1d75eca78cbe22db73b2db659c889872694f59e3ea86237f253b1` |
| [`if-distance-motor-pair-continuous-else-stop-all.xml`](./if-distance-motor-pair-continuous-else-stop-all.xml) | Port 5 `> 500`; then wait; else B/C coordinated continuous action; stop-all | 240 | B, C | `28622f2882a5b435a7c87685a5191d60528cb9d0407312ecd6b457c79869a2d9` |
| [`if-distance-rotation-then-wait-stop-all-port-b.xml`](./if-distance-rotation-then-wait-stop-all-port-b.xml) | Port 6 `!= 0`; then Port B rotation followed by wait; else wait; stop-all | 241 | B | `7216e054d15a633633445fa64502fcbcf861ce6229d49a77cd9a338d7c2adcaa` |



## Multiple variable assignment and reassignment fixtures

| Fixture | Shape | Usable length | Stable executable SHA-256 |
|---|---|---:|---|
| [`if-multiple-variable-assignments.xml`](./if-multiple-variable-assignments.xml) | Assign `count = 3`, then `offset = 2`; compare `count + offset > 4` | 202 | `bb3690d21b05c1100701b3d300d0f454915b2b19de970ff57f69b240da799372` |
| [`if-variable-reassignment-arithmetic.xml`](./if-variable-reassignment-arithmetic.xml) | Assign `count = 3`, then `count = count + 1`; compare `count > 3` | 202 | `fa0ca856024c7492fdf4841a11d7a13c7d554b9a77103de9540f8113feee7a95` |

Outputs are stored beside the inputs. These fixtures verify distinct variable
IDs across multiple assignments, repeated assignment to an existing variable,
and arithmetic reads from previously assigned variables. Volatile timestamp
bytes are control-program offsets 65–70. The fixtures are offline compiler
output only and were not uploaded or executed.


## Button sensor conditional fixtures

| Fixture | Shape | Usable length | Motors | Stable executable SHA-256 |
|---|---|---:|---|---|
| [`if-button-pressed-port-1.xml`](./if-button-pressed-port-1.xml) | Port 1 button `== 1`, then/else waits, stop-all continuation | 221 | none | `84482e25d761e5eb8ae82fe53eae48018da2d2ef22a7de5e05b66bfb25141aef` |
| [`if-button-released-port-3.xml`](./if-button-released-port-3.xml) | Port 3 button `== 0`, then wait, implicit false path, stop-all continuation | 256 | none | `99636c6aab439d0de586a721147fefac01efac094664085bc551acd3242185f4` |
| [`if-button-motor-branch-port-2.xml`](./if-button-motor-branch-port-2.xml) | Port 2 button `== 1`, then motor A fwd 30%, else wait, stop-all continuation | 232 | A | `cc09bfd619ad51806acc1da46d8e944e39e98ea0a030911f30d85b3235bd12fb` |
| [`if-button-not-equal-port-6.xml`](./if-button-not-equal-port-6.xml) | Port 6 button `!= 0`, then/else waits, stop-all continuation | 221 | none | `11b3254da70385374a8febb7b2fb29f4edb9214660bf3c9e1e36e79df34e7185` |

Outputs are stored beside the inputs. These fixtures verify the native
Push-Button sensor requirement (`sensorId = 3`, `type = "push-button"`), port indices 1 to 6
mapped into the header at offset `31 + port`, `==` and `!=` comparison enums against 0 or 1,
pcode input read opcode `0x08` with port byte `0x60 + (port - 1)`, motor branch linking,
and explicit stop-all continuations. Timestamp bytes at control-program offsets 65–70 are
volatile. These are offline official-compiler outputs only and were not uploaded or executed.


## TriLED output value fixtures

| Fixture | Shape | Usable length | Outputs | Stable executable SHA-256 |
|---|---|---:|---|---|
| [`output-value-ch0-red-wait.xml`](./output-value-ch0-red-wait.xml) | Output channel 0 red, wait 1s, normal stop | 156 | 0 | `d9eadfb3293bf9356139609d63f41059ea16c748aa28b9d08ebfea141468f493` |
| [`output-value-ch0-ch1-sequence.xml`](./output-value-ch0-ch1-sequence.xml) | Output 0 red, Output 1 green, wait 1s, normal stop | 161 | 0, 1 | `07012688a8bb081157cfeca54fdf744a2256e07405b6ed0b28f0dbcd066e77bf` |
| [`output-value-all-colors.xml`](./output-value-all-colors.xml) | Cycle yellow, off, green, red across outputs 0 and 1 | 171 | 0, 1 | `7276fa85b9491145f4aec581d0da8d0857bc9c3aeff648932e274bb4c12ba3ab` |
| [`if-distance-output-branches.xml`](./if-distance-output-branches.xml) | Port 1 distance `< 100`, then Output 0 green, else Output 0 red, stop-all | 213 | 0 | `16c7ccd2f0785294e4b06dca73fa52b0c766ae870d7c8b2e3842703d6ddf2dc8` |

Outputs are stored beside the inputs. These fixtures verify the native
SetOutputs instruction (`opcode 0x08`), channel targeting (0 and 1), native
color values (off = 0, red = 1, green = 4, yellow = 5, notset = 128),
header requirements at offsets `48 + channel` set to `32` (`0x20`),
and integration in both linear charts and conditional branch paths.
Timestamp bytes at control-program offsets 65–70 are volatile.
Offline official-compiler outputs only; none were uploaded or executed.
## Sensor configuration fixtures

| Fixture | Shape | Usable length | Ports | Stable executable SHA-256 |
|---|---|---:|---|---|
| [`sensor-config-led-on-gain-0-port-1.xml`](./sensor-config-led-on-gain-0-port-1.xml) | Port 1 colour-light LED ON gain 0, wait 1s | 151 | 1 | `2c3d80ac607f5646dd29b31cc3bab81da0bac454f9eb098c870e2a6d35d06862` |
| [`sensor-config-led-off-gain-2-port-3.xml`](./sensor-config-led-off-gain-2-port-3.xml) | Port 3 colour-light LED OFF gain 2, motor A fwd 50% | 182 | 3 | `fdb5d072062434819c6d80b7c7d5ed05c3bda0a106d2072540c4ecbec5e7164d` |
| [`sensor-config-multiport.xml`](./sensor-config-multiport.xml) | Multiport: Port 2 LED ON gain 1, Port 4 LED OFF gain 2, Output 0 red, wait 2s | 156 | 2, 4 | `3532654d114820e7fe46ae9f31a93e2a1107c141f14147a8bd771ff18864b9ef` |
| [`sensor-config-conditional-distance.xml`](./sensor-config-conditional-distance.xml) | Port 1 colour-light LED ON gain 0, Port 2 distance `<= 100` conditional | 177 | 1, 2 | `a3f1320dee6f72e83bd1d82093017c5d6112ecb12caf3574a8194b58bbb50585` |

Outputs are stored beside the inputs. These fixtures verify the compile-time
sensor configuration blocks `knex_sensor_led` (ports 1-6; state ON/OFF) and
`knex_sensor_gain` (ports 1-6; gain 0, 1, or 2). Sensor config blocks configure
sensor ID 2 (`colour-light`) in header byte `31 + port`, and encode the LED state
in bit 7 (`0x80`) and sensitivity gain in bits 0-1 in header byte `56 + (port - 1)`.
They generate no runtime flowchart opcodes. Manifest metadata reports configured ports
in `sensorPorts` and typed sensor requirements (`sensorId: 2, type: "colour-light", units: null`).
Integration is verified across linear execution, motor auto-stops, outputs, and conditional branches.
Timestamp bytes at control-program offsets 65-70 are volatile.
Offline official-compiler outputs only; none were uploaded or executed.

## Display block fixtures

| Fixture | Shape | Usable length | Stable executable SHA-256 |
|---|---|---:|---|
| [`display-clear-wait-1.xml`](./display-clear-wait-1.xml) | Display clear, wait 1s, normal stop | 155 | `fe513c73df5421358e817534ebfff1d58b2f8807f9b5fb83d1a530a63ff0dcdf` |
| [`display-text-line-0-hello.xml`](./display-text-line-0-hello.xml) | Line 0 "Hello K'NEX", wait 2s, normal stop | 182 | `878079261b94b80a796325011fc69f5101e539cbfaff663e387273fdc7a3ea4d` |
| [`display-multiline-text.xml`](./display-multiline-text.xml) | Clear, Line 0 "Line 0", Line 2 "Line 2", wait 1s, normal stop | 197 | `d3de2d5035a659384c86a887217e762674298839a0ddc34c3ba4d0be7ebcc908` |
| [`if-distance-display-branches.xml`](./if-distance-display-branches.xml) | Port 1 distance `<= 100`, then Line 1 "Near", else Line 1 "Far", stop-all | 253 | `4523fae5dfb71ba800478447de4cd5ffdf4b3ebaf25e3498c15cd0f6ac282097` |

Outputs are stored beside the inputs. These fixtures verify the native
Display instructions (`opcode 0x0F` / 15):
- `knex_display_clear`: Opcode `0x0F`, item ID, followed by `0x00`. Emits 4 bytes.
- `knex_display_text`: Opcode `0x0F`, item ID, followed by line count `0x04`, and 4 line slots. Each slot is `0x00` if unused, or `0x01` (1 segment) + `((len & 0xFF) | 0x80)` + UTF-16-BE string bytes.
- Item ID allocation in reverse chain order.
- Manifest metadata and validation rules (LCD line 0–3, maximum 120 characters, no control characters).
- Integration across linear sequences and conditional branch paths.
Timestamp bytes at control-program offsets 65–70 are volatile.
Offline official-compiler outputs only; none were uploaded or executed.

## Bounded while loop fixtures

| Fixture | Shape | Usable length | Ports | Stable executable SHA-256 |
|---|---|---:|---|---|
| [`while-distance-wait.xml`](./while-distance-wait.xml) | While `distance(1) > 100` (max 2 iterations), wait 1s, loop exit | 326 | Port 1 | `c05c0936109478a412ef9f406d4e02ba774d3402e2aec4c537bbc4daa4af7ef4` |
| [`while-variable-count-wait.xml`](./while-variable-count-wait.xml) | Assign `count = 3`, while `count > 0` (max 3), decrement `count`, wait 1s | 449 | — | `6a6d9780ddc14aed7a80e5f40acc53c7be68f2a2a6e35dff0d48bb0903c7cd10` |
| [`while-motor-run-wait.xml`](./while-motor-run-wait.xml) | Assign `count = 0`, while `count < 2` (max 2), motor A fwd 40%, wait 1s | 392 | Port A | `d10b65b5bff6ad44f4a34c8c231fe76b434561eb9258a53689f931804770850a` |
| [`while-button-wait.xml`](./while-button-wait.xml) | While `button(1) == 0` (max 2 iterations), wait 1s, loop exit | 326 | Port 1 | `42f1cfb695dadcb40ea6f102b8802fec9193f5495f8b1d00b403be882ffe5c4a` |

Outputs are stored beside the inputs. These fixtures verify the native
flowchart while loop expansion matching the official compiler (`CompileImage.cs` Pass 2):
- Each iteration compiles a Decision item (`opcode 0x0E`) checking the condition.
- The true branch flows directly to that iteration's body and onwards to the next iteration decision (or loop exit).
- The false branch is enqueued as a small-chain decision goto targeting the loop exit.
- Loop exit begins with an all-motor safety stop (`0x89` / `0x80 | op` with 2-byte target fixup) followed by continuation.
- Fixup addresses link each false decision path back to the loop exit.
- Verified condition predicates include distance sensors (`0x08`, port - 1, float threshold), button sensors (`0x08`, `0x60 + port - 1`, float 0/1), runtime variable expressions, and arithmetic comparisons.
- Manifest metadata and validation rules (`MAX_ITERATIONS` 1–100, non-empty condition, expansion limits).
Timestamp bytes at control-program offsets 65–70 are volatile.
Offline official-compiler outputs only; none were uploaded or executed.

## Procedure block fixtures

| Fixture | Shape | Usable length | Ports | Stable executable SHA-256 |
|---|---|---:|---|---|
| [`procedure-call-wait.xml`](./procedure-call-wait.xml) | Call `blink` (times 1), wait 1s, stop; procedure `blink` waits 2s, returns | 177 | — | `671785604bd458824568547bb321a7c264700ddbaac1c64075a0e00f2f6c5340` |
| [`procedure-call-times-3.xml`](./procedure-call-times-3.xml) | Call `step` (times 3), wait 1s, stop; procedure `step` waits 1s, returns | 177 | — | `a5ffb45f48e41d402fbdbf01aad4c8d807cb35e79d2d4035e7375702dcf83ff6` |
| [`procedure-multi-call.xml`](./procedure-multi-call.xml) | Main calls `first`; `first` calls `second`; `second` waits 2s | 194 | — | `df4b9a377236373dcd753e8bbf2a6bccfd733a1b75544926f68c7b09eac67456` |
| [`procedure-motor-run.xml`](./procedure-motor-run.xml) | Main calls `drive`, stops all; procedure `drive` runs Motor A fwd 50% for 1s | 232 | Port A | `875ac14a1ef891d702f0281bbf731b2676a2fbed002fd992f9f7231eecb8a908` |

Outputs are stored beside the inputs. These fixtures verify the native
flowchart multi-chart procedure compilation matching the official compiler:
- `knex_procedure_def` compiles to separate secondary FlowChart instances with `ProcedureStart` (`opcode 0x02`, 16-bit compile ID) and terminates with `ReturnFromSub` (`opcode 0x06`, 16-bit compile ID). Unlike the main start chart, procedures do not receive auto-stop insertions.
- `knex_procedure_call` compiles to `Gosub` (`opcode 0x05`, 16-bit compile ID), 2-byte target address fixup linking to the target procedure's `ProcedureStart` byte offset, and a compiled RPN repeat expression.
- Reverse item ID allocation per chart (Start item, Stop item, then chain blocks in reverse order).
- Call graph cycle detection, non-recursive verification, nesting depth limits ($\le 14$), and total block caps ($\le 250$).
- Hardware requirements (motor ports, output channels, sensor ports) aggregated across all procedure bodies into the master package header.
Timestamp bytes at control-program offsets 65–70 are volatile.
Offline official-compiler outputs only; none were uploaded or executed.
