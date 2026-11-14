import { V, Q, part, targets, solve, add, emptyModel } from '../vendor/knex-studio/engine.js';

const S_W = 37.5 * Math.SQRT2;       // 53.033 mm
const S_B = 37.5 * 2;                // 75.0 mm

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
 * Builds the K'NEX Education Robotics 79100 Bi-Ped Robot (PDF pp. 27-63)
 * as a snapped knex-studio v1 model compatible with Bench 3D and Drive Mode.
 *
 * Orientation: +X = forward, +Y = up, Z = lateral (left = -Z, right = +Z).
 */
export function biped79100Model() {
  const m = emptyModel('79100 Bi-Ped Robot');

  const Y_FOOT = 21;
  const Y_LEG_MID = Y_FOOT + S_W;     // 74.033 mm
  const Y_HIP = Y_LEG_MID + S_B;      // 149.033 mm
  const Y_CHEST = 200;
  const Y_SHOULDER = 253;

  // 1. Control Box mounted VERTICALLY in chest (Step 38, p. 46):
  //    LCD/buttons face forward (+X), A-D ports at top (+Y), side rails vertical at Z = ±53.033
  const qVertBox = Q()
    .setFromAxisAngle(V([0, 0, 1]), -Math.PI / 2)
    .multiply(Q().setFromAxisAngle(V([0, 1, 0]), Math.PI / 2))
    .toArray();
  const cb = part('p-control-box-79100', [0, Y_CHEST, 0], qVertBox);
  m.parts.push(cb);

  // Vertical chest rails through railLeft / railRight
  const chestRailA = add(m, solve(m, 'r-yellow', targets(m, 'r-yellow', 'through').find((t) => t.partId === cb.id && t.key === 'railLeft'), 'through'));
  const chestRailB = add(m, solve(m, 'r-yellow', targets(m, 'r-yellow', 'through').find((t) => t.partId === cb.id && t.key === 'railRight'), 'through'));
  const chestRailL = chestRailA.pos[2] < 0 ? chestRailA : chestRailB;
  const chestRailR = chestRailA.pos[2] < 0 ? chestRailB : chestRailA;

  // 2. Left & Right Leg Frames, Flat Walking Feet, and Leg Motors (Steps 1-37, pp. 27-45)
  const legMotorIds = [];
  const armMotorIds = [];

  for (const [sideName, signZ] of [['L', -1], ['R', 1]]) {
    const chestRail = sideName === 'L' ? chestRailL : chestRailR;

    // Hip hub on lower end of vertical chest rail (end0 = +Y or -Y; pick lower end)
    const end0 = targets(m, 'c-white', 'end').find((t) => t.partId === chestRail.id && t.key === 'end0');
    const end1 = targets(m, 'c-white', 'end').find((t) => t.partId === chestRail.id && t.key === 'end1');
    const lowerTarget = end0.pos[1] < end1.pos[1] ? end0 : end1;
    const upperTarget = end0.pos[1] < end1.pos[1] ? end1 : end0;

    const hipHub = add(m, solve(m, 'c-white', lowerTarget, 'end', { roll: 0 }));
    const shoulderHub = add(m, solve(m, 'c-white', upperTarget, 'end', { roll: 0 }));

    // Vertical leg strut down to foot level
    const legUpper = add(m, solve(m, 'r-blue', slotToward(m, hipHub, [0, -1, 0], 'r-blue'), 'end'));
    const kneeHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === legUpper.id && t.key === 'end1'), 'end', { roll: 0 }));
    const legLower = add(m, solve(m, 'r-white', slotToward(m, kneeHub, [0, -1, 0]), 'end'));
    const ankleHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === legLower.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Flat walking foot (forward & rear toe rails at ankle level)
    const footFrontRod = add(m, solve(m, 'r-blue', slotToward(m, ankleHub, [1, 0, 0], 'r-blue'), 'end'));
    const footRearRod = add(m, solve(m, 'r-blue', slotToward(m, ankleHub, [-1, 0, 0], 'r-blue'), 'end'));
    add(m, solve(m, 'c-red', targets(m, 'c-red', 'end').find((t) => t.partId === footFrontRod.id && t.key === 'end1'), 'end', { roll: 0 }));
    add(m, solve(m, 'c-red', targets(m, 'c-red', 'end').find((t) => t.partId === footRearRod.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Leg motor mounted at kneeHub height, driving lateral crank axle
    const legMotor = part('m-robotics-79100', [0, kneeHub.pos[1], signZ * 28], [0, 0, 0, 1]);
    m.parts.push(legMotor);
    legMotorIds.push(legMotor.id);

    const legAxle = add(m, solve(m, 'r-orange-fluted', targets(m, 'r-orange-fluted', 'through').find((t) => t.partId === legMotor.id && t.key === 'hole'), 'through', { offset: -signZ * 25 }));
    m.links.push({ a: legAxle.id, ap: 'shaft', b: kneeHub.id, bp: 'hole', mode: 'through', offset: 0 });
    add(m, solve(m, 's-silver', targets(m, 's-silver', 'through').find((t) => t.partId === legAxle.id), 'through', { offset: -signZ * 12 }));
    add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === legAxle.id), 'through', { offset: -signZ * 35 }));

    // 3. Top Shoulder/Arm Motor + Spur Gears + Arm (Steps 50-59, pp. 52-56)
    const armOutRod = add(m, solve(m, 'r-white', slotToward(m, shoulderHub, [0, 1, 0]), 'end'));
    const topArmHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === armOutRod.id && t.key === 'end1'), 'end', { roll: 0 }));

    const armMotor = part('m-robotics-79100', [0, topArmHub.pos[1], signZ * 78], Q().setFromAxisAngle(V([1, 0, 0]), Math.PI / 2).toArray());
    m.parts.push(armMotor);
    armMotorIds.push(armMotor.id);

    const armAxle = add(m, solve(m, 'r-orange-fluted', targets(m, 'r-orange-fluted', 'through').find((t) => t.partId === armMotor.id && t.key === 'hole'), 'through', { offset: 20 }));
    add(m, solve(m, 'g-red34', targets(m, 'g-red34', 'through').find((t) => t.partId === armAxle.id), 'through', { offset: 25 }));
    add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === armAxle.id), 'through', { offset: 32 }));

    // Shoulder tie from topArmHub toward arm motor
    add(m, solve(m, 'r-white', slotToward(m, topArmHub, [1, 0, 0]), 'end'));
  }

  // 4. Shoulder Sensors (Steps 49 & 51, pp. 52-53) & Head with Distance Sensor + LED (Steps 64-67, pp. 58-59)
  const shoulderL = m.parts.find((p) => p.type === 'c-white' && Math.abs(p.pos[1] - chestRailL.pos[1]) < 60 && p.pos[1] > Y_CHEST && p.pos[2] < 0);
  const shoulderR = m.parts.find((p) => p.type === 'c-white' && Math.abs(p.pos[1] - chestRailR.pos[1]) < 60 && p.pos[1] > Y_CHEST && p.pos[2] > 0);

  if (shoulderL) {
    const btnPost = add(m, solve(m, 'r-white', slotToward(m, shoulderL, [1, 0, 0]), 'end'));
    add(m, solve(m, 's-button-79100', targets(m, 's-button-79100', 'through').find((t) => t.partId === btnPost.id), 'through', { offset: 0 }));
  }
  if (shoulderR) {
    const colPost = add(m, solve(m, 'r-white', slotToward(m, shoulderR, [1, 0, 0]), 'end'));
    add(m, solve(m, 's-color-79100', targets(m, 's-color-79100', 'through').find((t) => t.partId === colPost.id), 'through', { offset: 0 }));
  }

  // Center head mast above Control Box
  const headBase = part('c-white', [0, Y_SHOULDER + 45, 0], [0, 0, 0, 1]);
  m.parts.push(headBase);
  const headMast = add(m, solve(m, 'r-white', slotToward(m, headBase, [0, 1, 0]), 'end'));
  add(m, solve(m, 's-distance-79100', targets(m, 's-distance-79100', 'through').find((t) => t.partId === headMast.id), 'through', { offset: 0 }));
  add(m, solve(m, 's-led-79100', targets(m, 's-led-79100', 'through').find((t) => t.partId === headMast.id), 'through', { offset: -14 }));

  // 5. Controller bindings (Port A = Left Leg, Port D = Right Leg, B/C = Arms)
  m.controller = [
    { motorId: legMotorIds[0], channel: 'left', forward: 'KeyQ', reverse: 'KeyA', invert: false },
    { motorId: legMotorIds[1], channel: 'right', forward: 'KeyE', reverse: 'KeyD', invert: false },
    { motorId: armMotorIds[0], channel: 'aux', forward: 'KeyW', reverse: 'KeyS', invert: false },
    { motorId: armMotorIds[1], channel: 'aux', forward: 'KeyR', reverse: 'KeyF', invert: false },
  ];

  void Y_HIP;
  return m;
}
