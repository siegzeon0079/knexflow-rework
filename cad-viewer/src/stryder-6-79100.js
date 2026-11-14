import { V, Q, part, targets, solve, add, emptyModel } from '../vendor/knex-studio/engine.js';

const S_W = 37.5 * Math.SQRT2;       // 53.033 mm
const S_B = 37.5 * 2;                // 75.0 mm (blue rod center-to-center)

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
 * Builds the K'NEX Education Robotics 79100 Stryder 6 (PDF pp. 7-26)
 * as a snapped knex-studio v1 model compatible with Bench 3D and Drive Mode.
 *
 * Orientation: +X = forward, +Y = up, Z = lateral (left = -Z, right = +Z).
 */
export function stryder6Model() {
  const m = emptyModel('79100 Stryder 6');

  const Y_AXLE = 96;
  const Y_TOP = Y_AXLE + S_W; // 149.033 mm

  // 1. Control Box on top (Steps 1-2, pp. 7-8): LCD facing +Y, A-D facing forward (+X)
  const qRotY90Neg = Q().setFromAxisAngle(V([0, 1, 0]), -Math.PI / 2).toArray();
  const cb = part('p-control-box-79100', [0, Y_TOP, 0], qRotY90Neg);
  m.parts.push(cb);

  // Upper yellow side rails along X through railLeft (-Z) and railRight (+Z)
  const topRailA = add(m, solve(m, 'r-yellow', targets(m, 'r-yellow', 'through').find((t) => t.partId === cb.id && t.key === 'railLeft'), 'through'));
  const topRailB = add(m, solve(m, 'r-yellow', targets(m, 'r-yellow', 'through').find((t) => t.partId === cb.id && t.key === 'railRight'), 'through'));
  const topRailL = topRailA.pos[2] < 0 ? topRailA : topRailB;
  const topRailR = topRailA.pos[2] < 0 ? topRailB : topRailA;

  // 4 corner 8-way connectors (front = end0 at +X, rear = end1 at -X)
  const upperCorners = {};
  for (const [sideName, rail] of [['L', topRailL], ['R', topRailR]]) {
    for (const [endName, endKey] of [['front', 'end0'], ['rear', 'end1']]) {
      const target = targets(m, 'c-white', 'end').find((t) => t.partId === rail.id && t.key === endKey);
      upperCorners[`${endName}_${sideName}`] = add(m, solve(m, 'c-white', target, 'end', { roll: 0 }));
    }
  }

  // Front & rear outrigger arches (Steps 9-13, pp. 12-14)
  for (const [endName, dirX] of [['front', 1], ['rear', -1]]) {
    const extL = add(m, solve(m, 'r-blue', slotToward(m, upperCorners[`${endName}_L`], [dirX, 0, 0], 'r-blue'), 'end'));
    const extR = add(m, solve(m, 'r-blue', slotToward(m, upperCorners[`${endName}_R`], [dirX, 0, 0], 'r-blue'), 'end'));
    const cL = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === extL.id && t.key === 'end1'), 'end', { roll: 0 }));
    const cR = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === extR.id && t.key === 'end1'), 'end', { roll: 0 }));
    const crossbar = part('r-red', [cL.pos[0], cL.pos[1], 0], Q().setFromAxisAngle(V([0, 1, 0]), Math.PI / 2).toArray());
    m.parts.push(crossbar);
    m.links.push({ a: cL.id, ap: 'hole', b: crossbar.id, bp: 'shaft', mode: 'through', offset: -S_W });
    m.links.push({ a: cR.id, ap: 'hole', b: crossbar.id, bp: 'shaft', mode: 'through', offset: S_W });
  }

  // 2. Twin 79100 Motors side-by-side underneath + 6 walking legs (Steps 3-28, pp. 9-21)
  const motorIds = [];
  for (const [sideName, signZ] of [['L', -1], ['R', 1]]) {
    const topRail = sideName === 'L' ? topRailL : topRailR;

    // Vertical drop strut from topRail at X = 0 down to axle bearing at Y_AXLE
    const railHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === topRail.id), 'through', { offset: 0, roll: 90 }));
    const dropStrut = add(m, solve(m, 'r-white', slotToward(m, railHub, [0, -1, 0]), 'end'));
    const axleBearing = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === dropStrut.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Motor under Control Box at Z = signZ * 28
    const motor = part('m-robotics-79100', [0, Y_AXLE, signZ * 28], [0, 0, 0, 1]);
    m.parts.push(motor);
    motorIds.push(motor.id);

    // Fluted orange drive axle extending outward through motor.hole -> axleBearing (Z = ±53) -> outer crank frame (Z = ±78)
    const axle = add(m, solve(m, 'r-orange-fluted', targets(m, 'r-orange-fluted', 'through').find((t) => t.partId === motor.id && t.key === 'hole'), 'through', { offset: -signZ * 25 }));
    m.links.push({ a: axle.id, ap: 'shaft', b: axleBearing.id, bp: 'hole', mode: 'through', offset: 0 });
    add(m, solve(m, 's-silver', targets(m, 's-silver', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 12 }));

    // Outer crank hub at Z = signZ * 78 + cap
    const crankHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 25, roll: 0 }));
    add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 35 }));

    // Rocker rail along X at Z = ±78 carrying 3 legs per side (front +60, mid 0, rear -60)
    const crankForward = add(m, solve(m, 'r-red', slotToward(m, crankHub, [1, 0, 0], 'r-red'), 'end'));
    const crankRear = add(m, solve(m, 'r-red', slotToward(m, crankHub, [-1, 0, 0], 'r-red'), 'end'));

    for (const [legIdx, xLeg] of [[0, 60], [1, 0], [2, -60]]) {
      let hipHub;
      if (legIdx === 1) {
        hipHub = crankHub;
      } else {
        const refRod = legIdx === 0 ? crankForward : crankRear;
        hipHub = add(m, solve(m, 'c-yellow', targets(m, 'c-yellow', 'through').find((t) => t.partId === refRod.id), 'through', { offset: legIdx === 0 ? 15 : -15, roll: 0 }));
      }
      // Vertical gray leg down to groundY = 12 (r-blue 75mm center-to-center: 96 - 75 = 21mm)
      const legRod = add(m, solve(m, 'r-blue', slotToward(m, hipHub, [0, -1, 0], 'r-blue'), 'end'));
      const footHub = add(m, solve(m, 'c-yellow', targets(m, 'c-yellow', 'end').find((t) => t.partId === legRod.id && t.key === 'end1'), 'end', { roll: 0 }));
      add(m, solve(m, 'g-gray14', targets(m, 'g-gray14', 'through').find((t) => t.partId === legRod.id), 'through', { offset: 25 }));

      // Diagonal red brace from upper corner to hip (front & rear legs)
      if (legIdx !== 1) {
        const upC = upperCorners[legIdx === 0 ? `front_${sideName}` : `rear_${sideName}`];
        add(m, solve(m, 'r-white', slotToward(m, upC, [0, -1, 0], 'r-white'), 'end'));
      }
      void footHub;
    }
  }

  // 3. Sensors (Steps 29-35, pp. 22-26)
  // Front Distance Sensor pointing forward (+X)
  const frontTopL = upperCorners.front_L;
  const distPost = add(m, solve(m, 'r-white', slotToward(m, frontTopL, [0, 1, 0]), 'end'));
  add(m, solve(m, 's-distance-79100', targets(m, 's-distance-79100', 'through').find((t) => t.partId === distPost.id), 'through', { offset: 0 }));

  // Front-right Push Button Sensor
  add(m, solve(m, 's-button-79100', targets(m, 's-button-79100', 'through').find((t) => t.partId === topRailR.id), 'through', { offset: -25, roll: 180 }));

  // Rear-left LED
  add(m, solve(m, 's-led-79100', targets(m, 's-led-79100', 'through').find((t) => t.partId === topRailL.id), 'through', { offset: 25 }));

  // 4. Controller bindings (Port A = Left, Port D = Right)
  m.controller = [
    { motorId: motorIds[0], channel: 'left', forward: 'KeyQ', reverse: 'KeyA', invert: false },
    { motorId: motorIds[1], channel: 'right', forward: 'KeyE', reverse: 'KeyD', invert: false },
  ];

  return m;
}
