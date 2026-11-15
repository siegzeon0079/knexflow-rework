import { V, Q, DEG, part, targets, solve, add, emptyModel } from '../vendor/knex-studio/engine.js';

const S_W = 37.5 * Math.SQRT2;       // 53.033 mm (white rod center-to-center)
const S_Y = 37.5 * Math.SQRT2 ** 3;  // 106.066 mm (yellow rod center-to-center)

function slotToward(m, node, targetDir, rodType = 'r-white') {
  const dir = V(targetDir).normalize();
  const avail = targets(m, rodType, 'end').filter((t) => t.partId === node.id);
  let best = null;
  let bestDot = -2;
  for (const t of avail) {
    const d = V(t.dir).dot(dir);
    if (d > bestDot) {
      bestDot = d;
      best = t;
    }
  }
  return best;
}

/**
 * Builds the K'NEX Education Robotics 79100 Line Tracker (pp. 64-81 + Video Tips)
 * as a snapped knex-studio v1 model compatible with Bench 3D and Drive Mode.
 *
 * Orientation: +X = forward, +Y = up, Z = lateral (left = -Z, right = +Z).
 */
export function lineTracker79100Model() {
  const m = emptyModel('79100 Line Tracker');

  const Y_AXLE = 30;
  const Y_BASE = Y_AXLE + S_W;       // 83.033 mm (lower chassis rails)
  const Y_TOP = Y_BASE + S_W;        // 136.066 mm (upper rails + Control Box)

  // Rotate -90 deg around Y so Control Box front (A-D) faces +X and railLeft is -Z, railRight is +Z
  const qRotY90Neg = Q().setFromAxisAngle(V([0, 1, 0]), -Math.PI / 2).toArray();

  // 1. Control Box on TOP (Videos 2-4), LCD facing +Y, side rails along X at Z = ±53.033
  const cb = part('p-control-box-79100', [0, Y_TOP + 12, 0], qRotY90Neg);
  m.parts.push(cb);

  // Upper dark-gray (yellow-length 86mm) side rails along X passing through Control Box railLeft (-Z) / railRight (+Z)
  const topRailA = add(m, solve(m, 'r-909532d', targets(m, 'r-909532d', 'through').find((t) => t.partId === cb.id && t.key === 'railLeft'), 'through'));
  const topRailB = add(m, solve(m, 'r-909532d', targets(m, 'r-909532d', 'through').find((t) => t.partId === cb.id && t.key === 'railRight'), 'through'));
  const topRailL = topRailA.pos[2] < 0 ? topRailA : topRailB;
  const topRailR = topRailA.pos[2] < 0 ? topRailB : topRailA;

  // 4 upper corner 8-way connectors (in XY plane so slot2 = +Y, slot6 = -Y, slot0 = +X, slot4 = -X)
  const upperCorners = {};
  for (const [sideName, rail] of [['L', topRailL], ['R', topRailR]]) {
    for (const [endName, endKey] of [['front', 'end0'], ['rear', 'end1']]) {
      const target = targets(m, 'c-white', 'end').find((t) => t.partId === rail.id && t.key === endKey);
      upperCorners[`${endName}_${sideName}`] = add(m, solve(m, 'c-white', target, 'end', { roll: 0 }));
    }
  }

  // 2. Vertical white posts down to lower chassis rails at Y_BASE (p. 65 steps 4-5)
  const corners = {};
  for (const sideName of ['L', 'R']) {
    for (const endName of ['rear', 'front']) {
      const topC = upperCorners[`${endName}_${sideName}`];
      const post = add(m, solve(m, 'r-white', slotToward(m, topC, [0, -1, 0]), 'end'));
      const baseC = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === post.id && t.key === 'end1'), 'end', { roll: 0 }));
      corners[`${endName}_${sideName}`] = baseC;
    }
  }

  // Lower side dark-gray (yellow-length) rails along X (autoLinks connects far end)
  for (const sideName of ['L', 'R']) {
    add(m, solve(m, 'r-909532d', slotToward(m, corners[`rear_${sideName}`], [1, 0, 0], 'r-909532d'), 'end'));
  }

  // Front & Rear lower crossbars (r-red along Z so shaft spans both cL/cR holes at Z = ±53.033)
  for (const endName of ['rear', 'front']) {
    const cL = corners[`${endName}_L`];
    const cR = corners[`${endName}_R`];
    const rod = part('r-red', [cL.pos[0], cL.pos[1], 0], Q().setFromAxisAngle(V([0, 1, 0]), Math.PI / 2).toArray());
    m.parts.push(rod);
    m.links.push({ a: cL.id, ap: 'hole', b: rod.id, bp: 'shaft', mode: 'through', offset: -S_Y / 2 });
    m.links.push({ a: cR.id, ap: 'hole', b: rod.id, bp: 'shaft', mode: 'through', offset: S_Y / 2 });
  }

  // 3. Drive Wheels INSIDE frame (Z = ±32) + 79100 Motors OUTSIDE frame (Z = ±78), tilted -45 deg (Video 1)
  const motorIds = [];
  for (const [sideName, signZ] of [['L', -1], ['R', 1]]) {
    const topRail = sideName === 'L' ? topRailL : topRailR;
    const lowerRail = m.parts.find((p) => p.type === 'r-909532d' && Math.abs(p.pos[1] - (Y_BASE + 12)) < 1 && Math.sign(p.pos[2]) === signZ);

    // Bearing hub on lower side rail at X = 0, Z = signZ * S_W
    const railHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === lowerRail.id), 'through', { offset: 0, roll: 90 }));
    const dropStrut = add(m, solve(m, 'r-white', slotToward(m, railHub, [0, -1, 0]), 'end'));
    const axleBearing = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === dropStrut.id && t.key === 'end1'), 'end', { roll: 0 }));

    // 79100 Robotics Motor OUTSIDE the side frame at Z = signZ * 78, tilted -45 deg (Video 1)
    const zMotor = signZ * 78;
    const qMotor = Q().setFromAxisAngle(V([0, 0, 1]), -45 * DEG).toArray();
    const motor = part('m-robotics-79100', [0, Y_AXLE + 12, zMotor], qMotor);
    m.parts.push(motor);
    motorIds.push(motor.id);

    // Connect motor mount0 ([-37.5, 79.5, ±78]) to lowerRail (Y=95, Z=±53.033) via blue rod + connector
    const mountTie = add(m, solve(m, 'r-blue', targets(m, 'r-blue', 'through').find((t) => t.partId === motor.id && t.key === 'mount0'), 'through', { offset: signZ * 12 }));
    const mountHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === mountTie.id), 'through', { offset: -signZ * 13 }));
    m.links.push({ a: lowerRail.id, ap: 'shaft', b: mountHub.id, bp: 'slot2', mode: 'side', offset: -37.5 });

    // Fluted orange drive axle along Z: wheel (Z = ±32) -> s-silver (±44) -> axleBearing (±53) -> motor.hole (±78)
    const axle = add(m, solve(m, 'r-orange-fluted', targets(m, 'r-orange-fluted', 'through').find((t) => t.partId === motor.id && t.key === 'hole'), 'through', { offset: signZ * 24 }));
    m.links.push({ a: axle.id, ap: 'shaft', b: axleBearing.id, bp: 'hole', mode: 'through', offset: -signZ * 1 });

    // Silver spacer inside frame between bearing and wheel
    add(m, solve(m, 's-silver', targets(m, 's-silver', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 10 }));

    // Narrow 50mm wheel hub + tan drive clip + 60mm racing tyre INSIDE frame at Z = ±32 (symmetric ±27 tire center)
    const hubProp = solve(m, 'h-narrow50-gray', targets(m, 'h-narrow50-gray', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 22 });
    if (signZ > 0) hubProp.part.quat = Q(hubProp.part.quat).multiply(Q().setFromAxisAngle(V([0, 1, 0]), Math.PI)).toArray();
    const hub = add(m, hubProp);
    const clip = add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 29 }));
    m.links.push({ a: hub.id, ap: 'key', b: clip.id, bp: 'key', mode: 'keyed' });
    add(m, solve(m, 't-racing50', targets(m, 't-racing50', 'tire').find((t) => t.partId === hub.id), 'tire'));
  }

  // 4. Front Color/Light Sensor pointing DOWN with red 3-way V-brackets + dual yellow LED posts (Line Tracker Videos 2, 3, 4)
  const frontBridgeL = add(m, solve(m, 'r-white', slotToward(m, corners.front_L, [1, 0, 0]), 'end'));
  const frontBridgeR = add(m, solve(m, 'r-white', slotToward(m, corners.front_R, [1, 0, 0]), 'end'));
  const frontC_L = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === frontBridgeL.id && t.key === 'end1'), 'end', { roll: 90 }));
  const frontC_R = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === frontBridgeR.id && t.key === 'end1'), 'end', { roll: 90 }));
  const frontCross = add(m, solve(m, 'r-909532d', slotToward(m, frontC_L, [0, 0, 1], 'r-909532d'), 'end'));
  const frontHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === frontCross.id), 'through', { offset: 0 }));
  add(m, solve(m, 'c-red', targets(m, 'c-red', 'through').find((t) => t.partId === frontCross.id), 'through', { offset: -18, roll: 0 }));
  add(m, solve(m, 'c-red', targets(m, 'c-red', 'through').find((t) => t.partId === frontCross.id), 'through', { offset: 18, roll: 0 }));
  const frontPost = add(m, solve(m, 'r-white', slotToward(m, frontHub, [0, -1, 0]), 'end'));
  const colorSensor = add(m, solve(m, 's-color-79100', targets(m, 's-color-79100', 'through').find((t) => t.partId === frontPost.id), 'through', { offset: 14 }));
  void frontC_R;

  // Dual front corner LED posts (Line Tracker Video 2 @ 00:15 & Video 4 @ 00:10)
  for (const sideName of ['L', 'R']) {
    const ledPost = add(m, solve(m, 'r-white', slotToward(m, upperCorners[`front_${sideName}`], [1, 0, 0]), 'end'));
    add(m, solve(m, 's-led-79100', targets(m, 's-led-79100', 'through').find((t) => t.partId === ledPost.id), 'through', { offset: 12 }));
  }

  // 5. Rear Parabolic Skid Dish pointing DOWN + Rear Vertical V-Shield + Push Button Sensor pointing UP (Line Tracker Video 5)
  const rearCrossbar = m.parts.find((p) => p.type === 'r-red' && Math.abs(p.pos[0] + S_Y / 2) < 1 && Math.abs(p.pos[1] - (Y_BASE + 12)) < 1);
  const skidHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === rearCrossbar.id), 'through', { offset: 0 }));
  const skidStrut = add(m, solve(m, 'r-blue', slotToward(m, skidHub, [0, -1, 0], 'r-blue'), 'end'));
  add(m, solve(m, 'w-skid-dish', targets(m, 'w-skid-dish', 'end').find((t) => t.partId === skidStrut.id && t.key === 'end1'), 'end'));

  const rearVPost = add(m, solve(m, 'r-blue', slotToward(m, skidHub, [0, 1, 0], 'r-blue'), 'end'));
  const rearVApex = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === rearVPost.id && t.key === 'end1'), 'end', { roll: 0 }));
  add(m, solve(m, 'r-white', slotToward(m, rearVApex, [-1, 1, 0], 'r-white'), 'end'));
  add(m, solve(m, 'r-white', slotToward(m, rearVApex, [-1, -1, 0], 'r-white'), 'end'));

  const buttonSensor = add(m, solve(m, 's-button-79100', targets(m, 's-button-79100', 'through').find((t) => t.partId === topRailL.id), 'through', { offset: 36, roll: 180 }));

  // 6. Controller bindings: Left Motor = Port D (Q/A), Right Motor = Port A (E/D)
  // Step 29: Left Motor -> Motor Output D
  // Step 30: Right Motor -> Motor Output A
  m.controller = [
    { motorId: motorIds[0], channel: 'left', port: 'D', forward: 'KeyQ', reverse: 'KeyA', invert: false },
    { motorId: motorIds[1], channel: 'right', port: 'A', forward: 'KeyE', reverse: 'KeyD', invert: false },
  ];

  // Verified 32-step wiring ground truth (Set 79100 / 79484 Manual pp. 79-81)
  m.wiring = [
    { type: 'motor', port: 'D', partId: motorIds[0], label: 'Left Drive Motor (92845)', cable: '99882R', color: '#d92b2b' },
    { type: 'motor', port: 'A', partId: motorIds[1], label: 'Right Drive Motor (92845)', cable: '99882R', color: '#d92b2b' },
    { type: 'sensor', port: 2, partId: colorSensor.id, label: 'Downward Color/Light Sensor (791002)', cable: '99882R', color: '#d92b2b' },
    { type: 'sensor', port: 4, partId: buttonSensor.id, label: 'Rear Push-Button Sensor (791003)', cable: '99882R', color: '#d92b2b' },
  ];

  return m;
}

/**
 * Returns authentic 3D spline definitions for the 79100 Line Tracker cable harness.
 * Coordinates are in model space (or offset by center and groundY for Drive Mode).
 */
export function getLineTrackerCables(groundY = 0, center = [0, 0, 0]) {
  const cx = center[0] || 0;
  const cy = (center[1] || 0) + groundY;
  const cz = center[2] || 0;

  const adj = (pts) => pts.map(([x, y, z]) => [x - cx, y - cy, z - cz]);

  return [
    {
      id: 'cable-motor-left',
      name: 'Port D -> Left Motor',
      port: 'D',
      color: 0xd92b2b,
      radius: 1.5,
      points: adj([
        [-49, 148, -30],
        [-58, 144, -34],
        [-50, 115, -60],
        [-28, 80, -72],
        [-16, 58, -78],
        [-8, 48, -78]
      ])
    },
    {
      id: 'cable-motor-right',
      name: 'Port A -> Right Motor',
      port: 'A',
      color: 0xd92b2b,
      radius: 1.5,
      points: adj([
        [-49, 148, 30],
        [-58, 144, 34],
        [-50, 115, 60],
        [-28, 80, 72],
        [-16, 58, 78],
        [-8, 48, 78]
      ])
    },
    {
      id: 'cable-sensor-color',
      name: 'Sensor 2 -> Color/Light Sensor',
      port: '2',
      color: 0xd92b2b,
      radius: 1.4,
      points: adj([
        [-10, 148, 48],
        [-8, 144, 58],
        [15, 120, 52],
        [50, 95, 30],
        [80, 78, 5],
        [100, 72, -10],
        [106, 63, -12]
      ])
    },
    {
      id: 'cable-sensor-button',
      name: 'Sensor 4 -> Push Button Sensor',
      port: '4',
      color: 0xd92b2b,
      radius: 1.4,
      points: adj([
        [20, 148, 48],
        [22, 144, 58],
        [10, 130, 48],
        [-10, 135, 10],
        [-26, 145, -30],
        [-34, 150, -53]
      ])
    }
  ];
}
