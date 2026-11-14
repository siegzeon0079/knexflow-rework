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
 * Builds the K'NEX Education Robotics 79100 Bi-Ped Robot (Instructions pp. 27-63)
 * with 100% connected mechanical assemblies:
 * - Left & Right wide rectangular walking feet + dual-column legs & leg motors (Steps 1-36)
 * - Hip crossbar, vertical chest Control Box & shoulder crossbar (Steps 37-44)
 * - Top shoulder arm motors, meshing spur gears (g-red34 / g-blue14) & articulated arms (Steps 45-63)
 * - Connected robot head with Distance Sensor, LED, V-antennas & shoulder Color/Button sensors (Steps 64-67)
 */
export function biped79100Model() {
  const m = emptyModel('79100 Bi-Ped Robot');

  const Y_FOOT = 18;
  const Z_SIDE = S_W; // 53.033 mm

  const hipHubs = {};
  const torsoRods = {};
  const shoulderHubs = {};
  const topArmHubs = {};
  const legMotorIds = [];
  const armMotorIds = [];

  // 1. Left (-Z) and Right (+Z) Rectangular Walking Feet, Dual-Column Legs & Leg Motors (Steps 1-36)
  for (const [sideName, signZ] of [['L', -1], ['R', 1]]) {
    const zIn = signZ * Z_SIDE;

    // Inner ankle hub at [0, Y_FOOT, zIn]
    const ankleHub = part('c-white', [0, Y_FOOT, zIn], [0, 0, 0, 1]);
    m.parts.push(ankleHub);

    // Inner foot front (+X) and rear (-X) blue rails (Steps 14-16, 32-34)
    const footFrontRod = add(m, solve(m, 'r-blue', slotToward(m, ankleHub, [1, 0, 0], 'r-blue'), 'end'));
    const footRearRod = add(m, solve(m, 'r-blue', slotToward(m, ankleHub, [-1, 0, 0], 'r-blue'), 'end'));
    const toeFrontHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === footFrontRod.id && t.key === 'end1'), 'end', { roll: 0 }));
    const heelRearHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === footRearRod.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Transverse foot cross-ties through ankle, toe, and heel holes out to outer foot rail
    const ankleCross = add(m, solve(m, 'r-white', targets(m, 'r-white', 'through').find((t) => t.partId === ankleHub.id && t.key === 'hole'), 'through', { offset: signZ * 10 }));
    const toeCross = add(m, solve(m, 'r-white', targets(m, 'r-white', 'through').find((t) => t.partId === toeFrontHub.id && t.key === 'hole'), 'through', { offset: signZ * 10 }));
    const heelCross = add(m, solve(m, 'r-white', targets(m, 'r-white', 'through').find((t) => t.partId === heelRearHub.id && t.key === 'hole'), 'through', { offset: signZ * 10 }));

    const outerAnkleHub = add(m, solve(m, 'c-yellow', targets(m, 'c-yellow', 'through').find((t) => t.partId === ankleCross.id), 'through', { offset: signZ * 10, roll: 0 }));
    add(m, solve(m, 'c-yellow', targets(m, 'c-yellow', 'through').find((t) => t.partId === toeCross.id), 'through', { offset: signZ * 10, roll: 0 }));
    add(m, solve(m, 'c-yellow', targets(m, 'c-yellow', 'through').find((t) => t.partId === heelCross.id), 'through', { offset: signZ * 10, roll: 0 }));

    // Outer parallel foot rails
    add(m, solve(m, 'r-blue', slotToward(m, outerAnkleHub, [1, 0, 0], 'r-blue'), 'end'));
    add(m, solve(m, 'r-blue', slotToward(m, outerAnkleHub, [-1, 0, 0], 'r-blue'), 'end'));

    // Lower shin vertical column (+Y from ankleHub)
    const lowerLegRod = add(m, solve(m, 'r-yellow', slotToward(m, ankleHub, [0, 1, 0], 'r-yellow'), 'end'));
    const kneeHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === lowerLegRod.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Diagonal foot braces from kneeHub down toward front/rear foot
    const frontBrace = add(m, solve(m, 'r-yellow', slotToward(m, kneeHub, [1, -1, 0], 'r-yellow'), 'end'));
    add(m, solve(m, 'c-purple', targets(m, 'c-purple', 'end').find((t) => t.partId === frontBrace.id && t.key === 'end1'), 'end', { roll: 0 }));
    const rearBrace = add(m, solve(m, 'r-yellow', slotToward(m, kneeHub, [-1, -1, 0], 'r-yellow'), 'end'));
    add(m, solve(m, 'c-purple', targets(m, 'c-purple', 'end').find((t) => t.partId === rearBrace.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Parallel rear leg column rising from heelRearHub
    const rearLowerCol = add(m, solve(m, 'r-yellow', slotToward(m, heelRearHub, [0, 1, 0], 'r-yellow'), 'end'));
    add(m, solve(m, 'c-yellow', targets(m, 'c-yellow', 'end').find((t) => t.partId === rearLowerCol.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Upper leg column (+Y from kneeHub)
    const upperLegRod = add(m, solve(m, 'r-yellow', slotToward(m, kneeHub, [0, 1, 0], 'r-yellow'), 'end'));
    const hipHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === upperLegRod.id && t.key === 'end1'), 'end', { roll: 0 }));
    hipHubs[sideName] = hipHub;

    // Leg motor mounted at kneeHub height, mechanically tied via its drive axle through kneeHub.hole
    const legMotor = part('m-robotics-79100', [0, kneeHub.pos[1], signZ * 28], [0, 0, 0, 1]);
    m.parts.push(legMotor);
    legMotorIds.push(legMotor.id);

    const legAxle = add(m, solve(m, 'r-orange-fluted', targets(m, 'r-orange-fluted', 'through').find((t) => t.partId === legMotor.id && t.key === 'hole'), 'through', { offset: -signZ * 25 }));
    m.links.push({ a: legAxle.id, ap: 'shaft', b: kneeHub.id, bp: 'hole', mode: 'through', offset: 0 });

    add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === legAxle.id), 'through', { offset: -signZ * 10 }));
    add(m, solve(m, 'g-gray14', targets(m, 'g-gray14', 'through').find((t) => t.partId === legAxle.id), 'through', { offset: -signZ * 20 }));
    const crankHub = add(m, solve(m, 'c-red', targets(m, 'c-red', 'through').find((t) => t.partId === legAxle.id), 'through', { offset: -signZ * 30, roll: 0 }));
    const crankLinkRod = add(m, solve(m, 'r-blue', slotToward(m, crankHub, [0, 1, 0], 'r-blue'), 'end'));
    add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === crankLinkRod.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Torso side vertical column (+Y from hipHub, r-yellow so Control Box rails pass along it)
    const torsoSideRod = add(m, solve(m, 'r-yellow', slotToward(m, hipHub, [0, 1, 0], 'r-yellow'), 'end'));
    torsoRods[sideName] = torsoSideRod;
    const shoulderHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === torsoSideRod.id && t.key === 'end1'), 'end', { roll: 0 }));
    shoulderHubs[sideName] = shoulderHub;

    // Upper shoulder tower (+Y from shoulderHub)
    const upperShoulderRod = add(m, solve(m, 'r-white', slotToward(m, shoulderHub, [0, 1, 0], 'r-white'), 'end'));
    const topArmHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === upperShoulderRod.id && t.key === 'end1'), 'end', { roll: 0 }));
    topArmHubs[sideName] = topArmHub;
  }

  // 2. Hip Crossbar, Vertical Chest Control Box & Shoulder Crossbars (Steps 37-44, pp. 45-48)
  const qRotY90 = Q().setFromAxisAngle(V([0, 1, 0]), Math.PI / 2).toArray();

  const hipCrossbar = part('r-red', [0, hipHubs.L.pos[1], 0], qRotY90);
  m.parts.push(hipCrossbar);
  m.links.push({ a: hipHubs.L.id, ap: 'hole', b: hipCrossbar.id, bp: 'shaft', mode: 'through', offset: -S_Y / 2 });
  m.links.push({ a: hipHubs.R.id, ap: 'hole', b: hipCrossbar.id, bp: 'shaft', mode: 'through', offset: S_Y / 2 });

  const shoulderCrossbar = part('r-red', [0, shoulderHubs.L.pos[1], 0], qRotY90);
  m.parts.push(shoulderCrossbar);
  m.links.push({ a: shoulderHubs.L.id, ap: 'hole', b: shoulderCrossbar.id, bp: 'shaft', mode: 'through', offset: -S_Y / 2 });
  m.links.push({ a: shoulderHubs.R.id, ap: 'hole', b: shoulderCrossbar.id, bp: 'shaft', mode: 'through', offset: S_Y / 2 });

  const topCrossbar = part('r-red', [0, topArmHubs.L.pos[1], 0], qRotY90);
  m.parts.push(topCrossbar);
  m.links.push({ a: topArmHubs.L.id, ap: 'hole', b: topCrossbar.id, bp: 'shaft', mode: 'through', offset: -S_Y / 2 });
  m.links.push({ a: topArmHubs.R.id, ap: 'hole', b: topCrossbar.id, bp: 'shaft', mode: 'through', offset: S_Y / 2 });

  // Vertical chest Control Box (Steps 37-38, pp. 45-46) mounted directly on torsoRods.L and torsoRods.R!
  const qControlBox = Q().setFromAxisAngle(V([0, 0, 1]), Math.PI / 2).multiply(Q().setFromAxisAngle(V([0, 1, 0]), -Math.PI / 2)).toArray();
  const Y_CHEST = (hipHubs.L.pos[1] + shoulderHubs.L.pos[1]) / 2;
  const cb = part('p-control-box-79100', [0, Y_CHEST, 0], qControlBox);
  m.parts.push(cb);
  m.links.push({ a: cb.id, ap: 'railLeft', b: torsoRods.L.id, bp: 'shaft', mode: 'through', offset: 0 });
  m.links.push({ a: cb.id, ap: 'railRight', b: torsoRods.R.id, bp: 'shaft', mode: 'through', offset: 0 });

  // 3. Top Shoulder Arm Motors, Spur Gears & Articulated Arms (Steps 45-63, pp. 49-57)
  for (const [sideName, signZ] of [['L', -1], ['R', 1]]) {
    const shoulderHub = shoulderHubs[sideName];

    // Forward shoulder bracket from shoulderHub so its center hole is free for lateral armMountBar
    const shoulderFwdRod = add(m, solve(m, 'r-white', slotToward(m, shoulderHub, [1, 0, 0], 'r-white'), 'end'));
    const shoulderFwdHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === shoulderFwdRod.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Lateral outrigger rod from shoulderFwdHub.hole out to Z = signZ * 80 where armMotor sits
    const armMountBar = add(m, solve(m, 'r-blue', targets(m, 'r-blue', 'through').find((t) => t.partId === shoulderFwdHub.id && t.key === 'hole'), 'through', { offset: -signZ * 18 }));
    const outerMountHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === armMountBar.id), 'through', { offset: -signZ * 18, roll: 0 }));

    // Top shoulder motor with horizontal lateral drive shaft passing through shoulderFwdHub / outerMountHub
    const armMotor = part('m-robotics-79100', [shoulderFwdHub.pos[0], shoulderFwdHub.pos[1] + S_W, signZ * 78], [0, 0, 0, 1]);
    m.parts.push(armMotor);
    armMotorIds.push(armMotor.id);

    const armShaft = add(m, solve(m, 'r-orange-fluted', targets(m, 'r-orange-fluted', 'through').find((t) => t.partId === armMotor.id && t.key === 'hole'), 'through', { offset: 0 }));
    add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === armShaft.id), 'through', { offset: -signZ * 12 }));
    add(m, solve(m, 'g-red34', targets(m, 'g-red34', 'through').find((t) => t.partId === armShaft.id), 'through', { offset: -signZ * 20 }));

    // Vertical strut rising from outerMountHub up to armShaft bearing hub so armMotor is 100% connected
    const armTowerRod = add(m, solve(m, 'r-white', slotToward(m, outerMountHub, [0, 1, 0], 'r-white'), 'end'));
    const armBearingHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === armTowerRod.id && t.key === 'end1'), 'end', { roll: 0 }));
    m.links.push({ a: armShaft.id, ap: 'shaft', b: armBearingHub.id, bp: 'hole', mode: 'through', offset: signZ * 7.217 });

    // Driven arm gear & hanging articulated arm with gripper claw (Steps 55-63, pp. 54-57)
    add(m, solve(m, 'g-blue14', targets(m, 'g-blue14', 'through').find((t) => t.partId === armMountBar.id), 'through', { offset: -signZ * 8 }));
    const upperArmRod = add(m, solve(m, 'r-blue', slotToward(m, outerMountHub, [0, -1, 0], 'r-blue'), 'end'));
    const elbowHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === upperArmRod.id && t.key === 'end1'), 'end', { roll: 0 }));
    const forearmRod = add(m, solve(m, 'r-white', slotToward(m, elbowHub, [1, 0, 0], 'r-white'), 'end'));
    const wristHub = add(m, solve(m, 'c-yellow', targets(m, 'c-yellow', 'end').find((t) => t.partId === forearmRod.id && t.key === 'end1'), 'end', { roll: 0 }));
    add(m, solve(m, 'r-white', slotToward(m, wristHub, [1, 1, 0], 'r-white'), 'end'));
    add(m, solve(m, 'r-white', slotToward(m, wristHub, [1, -1, 0], 'r-white'), 'end'));
  }

  // 4. Connected Robot Head with Distance Sensor, LED, V-Antennas & Shoulder Sensors (Steps 64-67, pp. 58-62)
  const headBase = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === topCrossbar.id), 'through', { offset: 0, roll: 0 }));
  const neckRod = add(m, solve(m, 'r-white', slotToward(m, headBase, [0, 1, 0], 'r-white'), 'end'));
  const headHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === neckRod.id && t.key === 'end1'), 'end', { roll: 0 }));

  const distRod = add(m, solve(m, 'r-white', slotToward(m, headHub, [1, 0, 0], 'r-white'), 'end'));
  add(m, solve(m, 's-distance-79100', targets(m, 's-distance-79100', 'through').find((t) => t.partId === distRod.id), 'through', { offset: 0, roll: 0 }));

  const ledRod = add(m, solve(m, 'r-white', slotToward(m, headHub, [1, 1, 0], 'r-white'), 'end'));
  add(m, solve(m, 's-led-79100', targets(m, 's-led-79100', 'through').find((t) => t.partId === ledRod.id), 'through', { offset: 0, roll: 0 }));

  // V-shaped blue antenna rods atop the head (Step 65, p. 58)
  const antBar = add(m, solve(m, 'r-white', targets(m, 'r-white', 'through').find((t) => t.partId === headHub.id && t.key === 'hole'), 'through', { offset: 0 }));
  const antHubL = add(m, solve(m, 'c-purple', targets(m, 'c-purple', 'end').find((t) => t.partId === antBar.id && t.key === 'end0'), 'end', { roll: 0 }));
  const antHubR = add(m, solve(m, 'c-purple', targets(m, 'c-purple', 'end').find((t) => t.partId === antBar.id && t.key === 'end1'), 'end', { roll: 0 }));
  add(m, solve(m, 'r-blue', slotToward(m, antHubL, [0, 1, 0], 'r-blue'), 'end'));
  add(m, solve(m, 'r-blue', slotToward(m, antHubR, [0, 1, 0], 'r-blue'), 'end'));

  // Right shoulder Color/Light sensor & Left shoulder Push Button sensor (pp. 60-62)
  const rightSensorRod = add(m, solve(m, 'r-white', slotToward(m, topArmHubs.R, [1, 0, 0], 'r-white'), 'end'));
  add(m, solve(m, 's-color-79100', targets(m, 's-color-79100', 'through').find((t) => t.partId === rightSensorRod.id), 'through', { offset: 0, roll: 0 }));

  const leftSensorRod = add(m, solve(m, 'r-white', slotToward(m, topArmHubs.L, [1, 0, 0], 'r-white'), 'end'));
  add(m, solve(m, 's-button-79100', targets(m, 's-button-79100', 'through').find((t) => t.partId === leftSensorRod.id), 'through', { offset: 0, roll: 0 }));

  m.sim = {
    mode: 'motor',
    active: false,
    motorIds: [...legMotorIds, ...armMotorIds],
    speed: 1
  };

  void S_B;
  return m;
}
