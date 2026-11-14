import { V, Q, part, targets, solve, add, emptyModel } from '../vendor/knex-studio/engine.js';

const S_W = 37.5 * Math.SQRT2;       // 53.033 mm
const S_B = 37.5 * 2;                // 75.0 mm
const S_Y = 37.5 * Math.SQRT2 ** 3;  // 106.066 mm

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
 * Builds the K'NEX Education Robotics 79100 Stryder 6 (PDF pp. 7-26 + 7 K'NEXtra Videos)
 * matching the official CAD layout:
 * - Control Box on top (A-D forward +X, 1-6 left -Z, LED 1-2 right +Z)
 * - Side-by-side motors underneath in red/black cradle with double-disc eccentric cams
 * - 4 overhead A-frame rockers (purple apex clips, paired red pushrods + paired black/gray rockers)
 * - 6 dual-rod walking legs with red/black lower linkages and gear foot pads
 * - Front elevated Distance Sensor arch (Video 6), front-right LED post (Video 7), rear tilted Push Button (Video 3)
 */
export function stryder6Model() {
  const m = emptyModel('79100 Stryder 6');

  const Y_AXLE = 108;
  const Y_TOP = Y_AXLE + S_W; // 161.033 mm

  // 1. Control Box on top (Videos 1, 3-7): LCD facing +Y, A-D facing forward (+X)
  const qRotY90Neg = Q().setFromAxisAngle(V([0, 1, 0]), -Math.PI / 2).toArray();
  const cb = part('p-control-box-79100', [0, Y_TOP, 0], qRotY90Neg);
  m.parts.push(cb);

  // Side rails along X through railLeft (-Z) and railRight (+Z)
  const topRailA = add(m, solve(m, 'r-yellow', targets(m, 'r-yellow', 'through').find((t) => t.partId === cb.id && t.key === 'railLeft'), 'through'));
  const topRailB = add(m, solve(m, 'r-yellow', targets(m, 'r-yellow', 'through').find((t) => t.partId === cb.id && t.key === 'railRight'), 'through'));
  const topRailL = topRailA.pos[2] < 0 ? topRailA : topRailB;
  const topRailR = topRailA.pos[2] < 0 ? topRailB : topRailA;

  // 4 upper corner connectors (front = end0 at +X, rear = end1 at -X)
  const upperCorners = {};
  for (const [sideName, rail] of [['L', topRailL], ['R', topRailR]]) {
    for (const [endName, endKey] of [['front', 'end0'], ['rear', 'end1']]) {
      const target = targets(m, 'c-white', 'end').find((t) => t.partId === rail.id && t.key === endKey);
      upperCorners[`${endName}_${sideName}`] = add(m, solve(m, 'c-white', target, 'end', { roll: 0 }));
    }
  }

  // 2. Front & Rear Outrigger Trusses + Lower Leg Pivot Shafts (Steps 9-13, Videos 3-7)
  const outriggers = {};
  for (const [endName, dirX] of [['front', 1], ['rear', -1]]) {
    const extL = add(m, solve(m, 'r-blue', slotToward(m, upperCorners[`${endName}_L`], [dirX, 0, 0], 'r-blue'), 'end'));
    const extR = add(m, solve(m, 'r-blue', slotToward(m, upperCorners[`${endName}_R`], [dirX, 0, 0], 'r-blue'), 'end'));
    const cL = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === extL.id && t.key === 'end1'), 'end', { roll: 0 }));
    const cR = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === extR.id && t.key === 'end1'), 'end', { roll: 0 }));
    outriggers[`${endName}_L`] = cL;
    outriggers[`${endName}_R`] = cR;

    // Crossbar spanning Z = -53.033 to +53.033
    const crossbar = part('r-red', [cL.pos[0], cL.pos[1], 0], Q().setFromAxisAngle(V([0, 1, 0]), Math.PI / 2).toArray());
    m.parts.push(crossbar);
    m.links.push({ a: cL.id, ap: 'hole', b: crossbar.id, bp: 'shaft', mode: 'through', offset: -S_Y / 2 });
    m.links.push({ a: cR.id, ap: 'hole', b: crossbar.id, bp: 'shaft', mode: 'through', offset: S_Y / 2 });
    outriggers[`${endName}_bar`] = crossbar;
  }

  // 3. Twin Under-Chassis Motors + Double-Disc Eccentric Cams + 4 Overhead A-Frames + 6 Dual-Rod Legs (Videos 1-5)
  const motorIds = [];
  for (const [sideName, signZ] of [['L', -1], ['R', 1]]) {
    const topRail = sideName === 'L' ? topRailL : topRailR;

    // Vertical drop strut from topRail at X = 0 down to axle bearing at Y_AXLE
    const railHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === topRail.id), 'through', { offset: 0, roll: 90 }));
    const dropStrut = add(m, solve(m, 'r-white', slotToward(m, railHub, [0, -1, 0]), 'end'));
    const axleBearing = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === dropStrut.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Motor under Control Box at Z = signZ * 28 (Videos 2, 4, 5)
    const motor = part('m-robotics-79100', [0, Y_AXLE, signZ * 28], [0, 0, 0, 1]);
    m.parts.push(motor);
    motorIds.push(motor.id);

    // Fluted orange X-rod (Video 2: inner c-white + blue rail -> s-silver -> 2x c-white cam discs -> yellow k-tan cap)
    const axle = add(m, solve(m, 'r-orange-fluted', targets(m, 'r-orange-fluted', 'through').find((t) => t.partId === motor.id && t.key === 'hole'), 'through', { offset: -signZ * 25 }));
    m.links.push({ a: axle.id, ap: 'shaft', b: axleBearing.id, bp: 'hole', mode: 'through', offset: 0 });

    // Inner motor frame hub (Video 2 @ 00:08: blue rod running along X on inner c-white)
    const innerMotorHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === axle.id), 'through', { offset: signZ * 10, roll: 0 }));
    const motorFrameF = add(m, solve(m, 'r-white', slotToward(m, innerMotorHub, [1, 0, 0]), 'end'));
    const motorFrameR = add(m, solve(m, 'r-white', slotToward(m, innerMotorHub, [-1, 0, 0]), 'end'));
    add(m, solve(m, 'c-lgray', targets(m, 'c-lgray', 'end').find((t) => t.partId === motorFrameF.id && t.key === 'end1'), 'end', { roll: 0 }));
    add(m, solve(m, 'c-lgray', targets(m, 'c-lgray', 'end').find((t) => t.partId === motorFrameR.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Under-motor red cradle bracket (Step 8, Video 4 @ 00:15)
    const cradleDrop = add(m, solve(m, 'r-green', slotToward(m, innerMotorHub, [0, -1, 0], 'r-green'), 'end'));
    add(m, solve(m, 'c-red', targets(m, 'c-red', 'end').find((t) => t.partId === cradleDrop.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Double-disc cam on X-rod + spacers + yellow/tan end clip (Video 1 @ 00:11 & Video 2 @ 00:21)
    add(m, solve(m, 's-silver', targets(m, 's-silver', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 10 }));
    const camInner = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 18, roll: 0 }));
    add(m, solve(m, 's-silver', targets(m, 's-silver', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 24 }));
    const camOuter = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 30, roll: 0 }));
    add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === axle.id), 'through', { offset: -signZ * 36 }));
    void camInner;

    // Eccentric crank pin extending outward along Z from camOuter + purple pushrod hub (Video 1 @ 00:10-00:12)
    const crankForward = add(m, solve(m, 'r-red', slotToward(m, camOuter, [1, 0, 0], 'r-red'), 'end'));
    const crankRear = add(m, solve(m, 'r-red', slotToward(m, camOuter, [-1, 0, 0], 'r-red'), 'end'));

    // Build 3 Dual-Rod Walking Legs per side + 2 Overhead Crank-Rocker A-Frames per side (Videos 1, 3, 4)
    for (const [legIdx, endKey] of [[0, 'front'], [1, 'mid'], [2, 'rear']]) {
      let hipHub;
      if (legIdx === 1) {
        hipHub = camOuter;
      } else {
        const refRod = legIdx === 0 ? crankForward : crankRear;
        hipHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === refRod.id), 'through', { offset: legIdx === 0 ? 32 : -32, roll: 0 }));

        // Overhead Crank-Rocker A-Frame (Video 1 @ 00:13, Video 4 @ 00:20):
        // Paired red pushrod + black/gray rocker meeting at purple apex connector
        const pushrodRed = add(m, solve(m, 'r-red', slotToward(m, hipHub, [0, 1, 0], 'r-red'), 'end'));
        const apexPurple = add(m, solve(m, 'c-purple', targets(m, 'c-purple', 'end').find((t) => t.partId === pushrodRed.id && t.key === 'end1'), 'end', { roll: 0 }));
        const apexPin = add(m, solve(m, 'r-green', slotToward(m, apexPurple, [1, 0, 0], 'r-green'), 'end'));
        add(m, solve(m, 'c-purple', targets(m, 'c-purple', 'end').find((t) => t.partId === apexPin.id && t.key === 'end1'), 'end', { roll: 0 }));

        // Second rocker leg from outrigger corner up to purple apex
        const outCorner = outriggers[`${endKey}_${sideName}`];
        const cornerRocker = add(m, solve(m, 'r-blue', slotToward(m, outCorner, [0, 1, 0], 'r-blue'), 'end'));
        add(m, solve(m, 'c-purple', targets(m, 'c-purple', 'end').find((t) => t.partId === cornerRocker.id && t.key === 'end1'), 'end', { roll: 0 }));
      }

      // Dual-rod walking leg assembly (Step 22-23, p. 19 & Video 4 @ 00:12):
      // Main vertical rod + parallel secondary rod + red/yellow lower linkage + black/gray 14mm gear foot pad
      const mainLegRod = add(m, solve(m, 'r-yellow', slotToward(m, hipHub, [0, -1, 0], 'r-yellow'), 'end'));
      const lowerBlock = add(m, solve(m, 'c-red', targets(m, 'c-red', 'through').find((t) => t.partId === mainLegRod.id), 'through', { offset: 14, roll: 0 }));
      const crossPin = add(m, solve(m, 'r-green', slotToward(m, lowerBlock, [legIdx === 2 ? -1 : 1, 0, 0], 'r-green'), 'end'));
      const secondBlock = add(m, solve(m, 'c-yellow', targets(m, 'c-yellow', 'end').find((t) => t.partId === crossPin.id && t.key === 'end1'), 'end', { roll: 0 }));

      // Parallel second leg rod rising alongside mainLegRod
      const secondLegRod = add(m, solve(m, 'r-blue', slotToward(m, secondBlock, [0, 1, 0], 'r-blue'), 'end'));
      add(m, solve(m, 'c-lgray', targets(m, 'c-lgray', 'end').find((t) => t.partId === secondLegRod.id && t.key === 'end1'), 'end', { roll: 0 }));

      // Foot pad at bottom of mainLegRod (Y ≈ 15, touching groundY = 12)
      add(m, solve(m, 'g-gray14', targets(m, 'g-gray14', 'through').find((t) => t.partId === mainLegRod.id), 'through', { offset: 34 }));
      add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === mainLegRod.id), 'through', { offset: 28 }));
    }
  }

  // 4. Video-Accurate Sensors (Videos 3, 6, 7)
  // Video 6 (p. 25): Front elevated arch (2 blue struts + red corners + white crossbar) holding Distance Sensor facing +X
  const archStrutL = add(m, solve(m, 'r-blue', slotToward(m, outriggers.front_L, [0, 1, 0], 'r-blue'), 'end'));
  const archStrutR = add(m, solve(m, 'r-blue', slotToward(m, outriggers.front_R, [0, 1, 0], 'r-blue'), 'end'));
  const archRedL = add(m, solve(m, 'c-red', targets(m, 'c-red', 'end').find((t) => t.partId === archStrutL.id && t.key === 'end1'), 'end', { roll: 0 }));
  const archRedR = add(m, solve(m, 'c-red', targets(m, 'c-red', 'end').find((t) => t.partId === archStrutR.id && t.key === 'end1'), 'end', { roll: 0 }));
  const archBar = part('r-red', [archRedL.pos[0], archRedL.pos[1], 0], Q().setFromAxisAngle(V([0, 1, 0]), Math.PI / 2).toArray());
  m.parts.push(archBar);
  m.links.push({ a: archRedL.id, ap: 'hole', b: archBar.id, bp: 'shaft', mode: 'through', offset: -S_Y / 2 });
  m.links.push({ a: archRedR.id, ap: 'hole', b: archBar.id, bp: 'shaft', mode: 'through', offset: S_Y / 2 });
  add(m, solve(m, 's-distance-79100', targets(m, 's-distance-79100', 'through').find((t) => t.partId === archBar.id), 'through', { offset: 0, roll: -90 }));

  // Video 7 (p. 26): Front-right vertical white post holding LED facing forward (+X)
  const ledPost = add(m, solve(m, 'r-white', slotToward(m, upperCorners.front_R, [0, 1, 0]), 'end'));
  add(m, solve(m, 's-led-79100', targets(m, 's-led-79100', 'through').find((t) => t.partId === ledPost.id), 'through', { offset: 10 }));

  // Video 3 (p. 22): Rear center Push Button Sensor on rear outrigger crossbar
  add(m, solve(m, 's-button-79100', targets(m, 's-button-79100', 'through').find((t) => t.partId === outriggers.rear_bar.id), 'through', { offset: 0, roll: 180 }));

  // 5. Controller bindings (Video 4: Port D = Right, Video 5: Port A = Left)
  m.controller = [
    { motorId: motorIds[0], channel: 'left', forward: 'KeyQ', reverse: 'KeyA', invert: false },
    { motorId: motorIds[1], channel: 'right', forward: 'KeyE', reverse: 'KeyD', invert: false },
  ];

  void S_B;
  return m;
}
