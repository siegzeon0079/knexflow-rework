import { V, Q, DEG, part, targets, solve, add, emptyModel } from '../vendor/knex-studio/engine.js';

const S_W = 37.5 * Math.SQRT2;       // 53.033 mm (white rod center-to-center)
const S_Y = 37.5 * Math.SQRT2 ** 3;  // 106.066 mm (yellow/dark-gray rod center-to-center)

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
 * Builds the K'NEX Education Robotics 79100 Bi-Ped Robot (Lesson 3)
 * as a snapped knex-studio v1 model with dual hip motors, 180°-phased
 * eccentric walking cranks + ski-feet, front Ultrasonic Distance Sensor,
 * and rear Push Button Sensor.
 *
 * Orientation: +X = forward, +Y = up, Z = lateral (left = -Z, right = +Z).
 */
export function biped79100Model() {
  const m = emptyModel('79100 Bi-Ped Robot');

  const Y_AXLE = 120;
  const Y_BASE = Y_AXLE + S_W;       // 173.033 mm (lower hip chassis rails)
  const Y_TOP = Y_BASE + S_W;        // 226.066 mm (upper rails + Control Box)

  // Rotate -90 deg around Y so Control Box railLeft is -Z and railRight is +Z
  const qRotY90Neg = Q().setFromAxisAngle(V([0, 1, 0]), -Math.PI / 2).toArray();

  // 1. Control Box on TOP torso
  const cb = part('p-control-box-79100', [0, Y_TOP, 0], qRotY90Neg);
  m.parts.push(cb);

  // Upper dark-gray (86mm) side rails through Control Box railLeft (-Z) / railRight (+Z)
  const topRailA = add(m, solve(m, 'r-909532d', targets(m, 'r-909532d', 'through').find((t) => t.partId === cb.id && t.key === 'railLeft'), 'through'));
  const topRailB = add(m, solve(m, 'r-909532d', targets(m, 'r-909532d', 'through').find((t) => t.partId === cb.id && t.key === 'railRight'), 'through'));
  const topRailL = topRailA.pos[2] < 0 ? topRailA : topRailB;
  const topRailR = topRailA.pos[2] < 0 ? topRailB : topRailA;

  // 4 upper corner 8-way connectors
  const upperCorners = {};
  for (const [sideName, rail] of [['L', topRailL], ['R', topRailR]]) {
    for (const [endName, endKey] of [['front', 'end0'], ['rear', 'end1']]) {
      const target = targets(m, 'c-white', 'end').find((t) => t.partId === rail.id && t.key === endKey);
      upperCorners[`${endName}_${sideName}`] = add(m, solve(m, 'c-white', target, 'end', { roll: 0 }));
    }
  }

  // 2. Vertical white posts down to lower hip rails
  const corners = {};
  for (const sideName of ['L', 'R']) {
    for (const endName of ['rear', 'front']) {
      const topC = upperCorners[`${endName}_${sideName}`];
      const post = add(m, solve(m, 'r-white', slotToward(m, topC, [0, -1, 0]), 'end'));
      const baseC = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === post.id && t.key === 'end1'), 'end', { roll: 0 }));
      corners[`${endName}_${sideName}`] = baseC;
    }
  }

  // Lower side dark-gray (86mm) rails along X
  for (const sideName of ['L', 'R']) {
    add(m, solve(m, 'r-909532d', slotToward(m, corners[`rear_${sideName}`], [1, 0, 0], 'r-909532d'), 'end'));
  }

  // Front & Rear lower crossbars (r-red along Z spanning both left & right corners)
  for (const endName of ['rear', 'front']) {
    const cL = corners[`${endName}_L`];
    const cR = corners[`${endName}_R`];
    const rod = part('r-red', [cL.pos[0], cL.pos[1], 0], Q().setFromAxisAngle(V([0, 1, 0]), Math.PI / 2).toArray());
    m.parts.push(rod);
    m.links.push({ a: cL.id, ap: 'hole', b: rod.id, bp: 'shaft', mode: 'through', offset: -S_Y / 2 });
    m.links.push({ a: cR.id, ap: 'hole', b: rod.id, bp: 'shaft', mode: 'through', offset: S_Y / 2 });
  }

  // 3. Dual Hip Motors (outside frame at Z = ±78) + 180°-Phased Eccentric Walking Cranks & Ski-Feet
  const motorIds = [];
  for (const [sideName, signZ] of [['L', -1], ['R', 1]]) {
    const lowerRail = m.parts.find(
      (p) => p.type === 'r-909532d' && Math.abs(p.pos[1] - Y_BASE) < 1 && Math.sign(p.pos[2]) === signZ
    );

    // Hip bearing hub on lower side rail at X = 0, Z = signZ * S_W
    const railHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === lowerRail.id), 'through', { offset: 0, roll: 90 }));
    const dropStrut = add(m, solve(m, 'r-white', slotToward(m, railHub, [0, -1, 0]), 'end'));
    const axleBearing = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === dropStrut.id && t.key === 'end1'), 'end', { roll: 0 }));

    // 79100 Robotics Motor OUTSIDE the hip frame at Z = signZ * 78, tilted -45 deg
    const zMotor = signZ * 78;
    const qMotor = Q().setFromAxisAngle(V([0, 0, 1]), -45 * DEG).toArray();
    const motor = part('m-robotics-79100', [0, axleBearing.pos[1], zMotor], qMotor);
    m.parts.push(motor);
    motorIds.push(motor.id);

    // Motor torque tie-rod to lower rail
    const mountTie = add(m, solve(m, 'r-blue', targets(m, 'r-blue', 'through').find((t) => t.partId === motor.id && t.key === 'mount0'), 'through', { offset: signZ * 12 }));
    const mountHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === mountTie.id), 'through', { offset: -signZ * 13 }));
    m.links.push({ a: lowerRail.id, ap: 'shaft', b: mountHub.id, bp: 'slot2', mode: 'side', offset: -37.5 });

    // Fluted orange hip axle along Z: crank (-32/+32) -> s-silver (±44) -> axleBearing (±53) -> motor.hole (±78)
    const axle = add(m, solve(m, 'r-orange-fluted', targets(m, 'r-orange-fluted', 'through').find((t) => t.partId === motor.id && t.key === 'hole'), 'through', { offset: signZ * 24 }));
    m.links.push({ a: axle.id, ap: 'shaft', b: axleBearing.id, bp: 'hole', mode: 'through', offset: -signZ * 1 });

    // Silver spacer between hip bearing and crank hub
    add(m, solve(m, 's-silver', targets(m, 's-silver', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 10 }));

    // Tan drive clip + 8-way eccentric crank hub (180° phase offset between Left and Right)
    const phaseRoll = sideName === 'L' ? 0 : 180;
    const clip = add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 24, roll: phaseRoll }));
    const crankHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 24, roll: phaseRoll }));
    m.links.push({ a: crankHub.id, ap: 'key', b: clip.id, bp: 'key', mode: 'keyed' });

    // Leg strut (blue 54mm rod) extending radially from crank hub downward/outward
    const legDir = sideName === 'L' ? [0, -1, 0] : [0, -1, 0];
    const legRod = add(m, solve(m, 'r-blue', slotToward(m, crankHub, legDir, 'r-blue'), 'end'));
    const ankleHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === legRod.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Ski-foot runner (front toe + rear heel white rods snapped to ankle hub)
    add(m, solve(m, 'r-white', slotToward(m, ankleHub, [1, 0, 0], 'r-white'), 'end'));
    add(m, solve(m, 'r-white', slotToward(m, ankleHub, [-1, 0, 0], 'r-white'), 'end'));
  }

  // 4. Front "Head" Tower + Ultrasonic Distance Sensor (791004)
  const frontCrossbar = m.parts.find(
    (p) => p.type === 'r-red' && Math.abs(p.pos[0] - S_Y / 2) < 1 && Math.abs(p.pos[1] - Y_BASE) < 1
  );
  const headHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === frontCrossbar.id), 'through', { offset: 0 }));
  const headNeck = add(m, solve(m, 'r-white', slotToward(m, headHub, [1, 0, 0]), 'end'));
  const headMount = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === headNeck.id && t.key === 'end1'), 'end', { roll: 0 }));
  const headPost = add(m, solve(m, 'r-white', slotToward(m, headMount, [0, 1, 0]), 'end'));
  const distanceSensor = add(m, solve(m, 's-distance-79100', targets(m, 's-distance-79100', 'through').find((t) => t.partId === headPost.id), 'through', { offset: 14, roll: 90 }));

  // 5. Rear Push Button Sensor (791003) on upper left rail
  const buttonSensor = add(m, solve(m, 's-button-79100', targets(m, 's-button-79100', 'through').find((t) => t.partId === topRailL.id), 'through', { offset: 36, roll: 180 }));

  // 6. Controller bindings: Left Hip Motor = Port D (Q/A), Right Hip Motor = Port A (E/D)
  m.controller = [
    { motorId: motorIds[0], channel: 'left', port: 'D', forward: 'KeyQ', reverse: 'KeyA', invert: false },
    { motorId: motorIds[1], channel: 'right', port: 'A', forward: 'KeyE', reverse: 'KeyD', invert: false },
  ];

  m.wiring = [
    { type: 'motor', port: 'D', partId: motorIds[0], label: 'Left Hip Motor (92845)', cable: '99882R', color: '#d92b2b' },
    { type: 'motor', port: 'A', partId: motorIds[1], label: 'Right Hip Motor (92845)', cable: '99882R', color: '#d92b2b' },
    { type: 'sensor', port: 2, partId: distanceSensor.id, label: 'Ultrasonic Distance Sensor (791004)', cable: '99882R', color: '#d92b2b' },
    { type: 'sensor', port: 4, partId: buttonSensor.id, label: 'Push Button Sensor (791003)', cable: '99882R', color: '#d92b2b' },
  ];

  return m;
}

/**
 * Returns 3D Catmull-Rom spline cable definitions for the 79100 Bi-Ped Robot.
 */
export function getBipedCables(groundY = 0, center = [0, 0, 0]) {
  const cx = center[0] || 0;
  const cy = (center[1] || 0) + groundY;
  const cz = center[2] || 0;

  const adj = (pts) => pts.map(([x, y, z]) => [x - cx, y - cy, z - cz]);

  return [
    {
      id: 'biped-cable-motor-left',
      name: 'Port D -> Left Hip Motor',
      port: 'D',
      color: 0xd92b2b,
      radius: 1.5,
      points: adj([
        [-49, 226, -30],
        [-58, 220, -36],
        [-48, 185, -64],
        [-24, 150, -76],
        [-10, 128, -78]
      ])
    },
    {
      id: 'biped-cable-motor-right',
      name: 'Port A -> Right Hip Motor',
      port: 'A',
      color: 0xd92b2b,
      radius: 1.5,
      points: adj([
        [-49, 226, 30],
        [-58, 220, 36],
        [-48, 185, 64],
        [-24, 150, 76],
        [-10, 128, 78]
      ])
    },
    {
      id: 'biped-cable-sensor-distance',
      name: 'Sensor 2 -> Ultrasonic Distance Sensor',
      port: '2',
      color: 0xd92b2b,
      radius: 1.4,
      points: adj([
        [-10, 226, 48],
        [-8, 220, 58],
        [24, 206, 48],
        [68, 200, 22],
        [98, 204, 0]
      ])
    },
    {
      id: 'biped-cable-sensor-button',
      name: 'Sensor 4 -> Push Button Sensor',
      port: '4',
      color: 0xd92b2b,
      radius: 1.4,
      points: adj([
        [20, 226, 48],
        [22, 220, 58],
        [8, 212, 46],
        [-12, 216, 8],
        [-28, 224, -30],
        [-34, 228, -53]
      ])
    }
  ];
}
