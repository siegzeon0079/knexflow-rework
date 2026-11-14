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
 * Builds the K'NEX Education Robotics 79100 Bi-Ped Robot (PDF pp. 27-63 + 11 K'NEXtra Videos):
 * - Left & Right wide flat snowshoe walking feet + dual-column 4-bar legs & vertical leg motors C/D (Tip 1, Tip 2, Tip 10, Tip 11)
 * - Vertical chest Control Box (ports A-D on top, 1-6 left, LED 1-2 right) with white side locking pins (Tip 2)
 * - Wide horizontal shoulder deck with horizontal arm motors A/B, vertical shafts, and 5x g-red34 + 2x g-blue14 overhead spur gear train (Tips 3-11)
 * - Outer 3-claw vertical arm assemblies + under-shoulder Color/Light Sensor (right, Input 1) & Push Button Sensor (left, Input 4) (Tips 3, 4, 6)
 * - 3D rectangular head cage (4x c-red + 4x r-blue vertical pillars) housing stacked Distance Sensor eyes (Input 3) + LED mouth (Output 1) + 3 antennas (Tips 5, 7, 8)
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

  // 1. Left (-Z) and Right (+Z) Wide Flat Snowshoe Feet, Dual-Column 4-Bar Legs & Leg Motors C/D (Tips 1, 2, 10, 11)
  for (const [sideName, signZ] of [['L', -1], ['R', 1]]) {
    const zIn = signZ * Z_SIDE;

    // Inner ankle hub at [0, Y_FOOT, zIn]
    const ankleHub = part('c-white', [0, Y_FOOT, zIn], [0, 0, 0, 1]);
    m.parts.push(ankleHub);

    // Inner foot front (+X) and rear (-X) blue rails
    const footFrontRod = add(m, solve(m, 'r-blue', slotToward(m, ankleHub, [1, 0, 0], 'r-blue'), 'end'));
    const footRearRod = add(m, solve(m, 'r-blue', slotToward(m, ankleHub, [-1, 0, 0], 'r-blue'), 'end'));
    const toeFrontHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === footFrontRod.id && t.key === 'end1'), 'end', { roll: 0 }));
    const heelRearHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === footRearRod.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Transverse foot cross-ties through ankle, toe, and heel holes out to outer foot rail
    const ankleCross = add(m, solve(m, 'r-white', targets(m, 'r-white', 'through').find((t) => t.partId === ankleHub.id && t.key === 'hole'), 'through', { offset: signZ * 10 }));
    const toeCross = add(m, solve(m, 'r-white', targets(m, 'r-white', 'through').find((t) => t.partId === toeFrontHub.id && t.key === 'hole'), 'through', { offset: signZ * 10 }));
    const heelCross = add(m, solve(m, 'r-white', targets(m, 'r-white', 'through').find((t) => t.partId === heelRearHub.id && t.key === 'hole'), 'through', { offset: signZ * 10 }));

    const outerAnkleHub = add(m, solve(m, 'c-yellow', targets(m, 'c-yellow', 'through').find((t) => t.partId === ankleCross.id), 'through', { offset: signZ * 10, roll: 0 }));
    add(m, solve(m, 'c-red', targets(m, 'c-red', 'through').find((t) => t.partId === toeCross.id), 'through', { offset: signZ * 10, roll: 0 }));
    add(m, solve(m, 'c-red', targets(m, 'c-red', 'through').find((t) => t.partId === heelCross.id), 'through', { offset: signZ * 10, roll: 0 }));

    // Outer parallel foot rails
    add(m, solve(m, 'r-blue', slotToward(m, outerAnkleHub, [1, 0, 0], 'r-blue'), 'end'));
    add(m, solve(m, 'r-blue', slotToward(m, outerAnkleHub, [-1, 0, 0], 'r-blue'), 'end'));

    // Lower shin vertical column (+Y from ankleHub)
    const lowerLegRod = add(m, solve(m, 'r-yellow', slotToward(m, ankleHub, [0, 1, 0], 'r-yellow'), 'end'));
    const kneeHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === lowerLegRod.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Diagonal foot/leg braces (Tip 1 & Tip 2: red 3-way connectors + blue/purple linkages)
    const frontBrace = add(m, solve(m, 'r-yellow', slotToward(m, kneeHub, [1, -1, 0], 'r-yellow'), 'end'));
    add(m, solve(m, 'c-purple', targets(m, 'c-purple', 'end').find((t) => t.partId === frontBrace.id && t.key === 'end1'), 'end', { roll: 0 }));
    const rearBrace = add(m, solve(m, 'r-yellow', slotToward(m, kneeHub, [-1, -1, 0], 'r-yellow'), 'end'));
    add(m, solve(m, 'c-purple', targets(m, 'c-purple', 'end').find((t) => t.partId === rearBrace.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Parallel rear leg column rising from heelRearHub
    const rearLowerCol = add(m, solve(m, 'r-yellow', slotToward(m, heelRearHub, [0, 1, 0], 'r-yellow'), 'end'));
    add(m, solve(m, 'c-red', targets(m, 'c-red', 'end').find((t) => t.partId === rearLowerCol.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Upper leg column (+Y from kneeHub)
    const upperLegRod = add(m, solve(m, 'r-yellow', slotToward(m, kneeHub, [0, 1, 0], 'r-yellow'), 'end'));
    const hipHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === upperLegRod.id && t.key === 'end1'), 'end', { roll: 0 }));
    hipHubs[sideName] = hipHub;

    // Leg motor C/D (Tip 1 Page 28: X-rod through motor with s-silver spacer, c-red rear crank, k-tan yellow clip, and c-lgray front crank)
    const legMotor = part('m-robotics-79100', [0, kneeHub.pos[1], signZ * 28], [0, 0, 0, 1]);
    m.parts.push(legMotor);
    legMotorIds.push(legMotor.id);

    const legAxle = add(m, solve(m, 'r-orange-fluted', targets(m, 'r-orange-fluted', 'through').find((t) => t.partId === legMotor.id && t.key === 'hole'), 'through', { offset: -signZ * 25 }));
    m.links.push({ a: legAxle.id, ap: 'shaft', b: kneeHub.id, bp: 'hole', mode: 'through', offset: 0 });

    add(m, solve(m, 's-silver', targets(m, 's-silver', 'through').find((t) => t.partId === legAxle.id), 'through', { offset: -signZ * 12 }));
    add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === legAxle.id), 'through', { offset: -signZ * 20 }));
    const crankHub = add(m, solve(m, 'c-red', targets(m, 'c-red', 'through').find((t) => t.partId === legAxle.id), 'through', { offset: -signZ * 30, roll: 0 }));
    const crankLinkRod = add(m, solve(m, 'r-blue', slotToward(m, crankHub, [0, 1, 0], 'r-blue'), 'end'));
    add(m, solve(m, 'c-lgray', targets(m, 'c-lgray', 'end').find((t) => t.partId === crankLinkRod.id && t.key === 'end1'), 'end', { roll: 0 }));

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

  // 2. Hip Crossbar, Vertical Chest Control Box & Shoulder Deck Crossbars (Tip 2 Page 47)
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

  // Vertical chest Control Box (Tip 2 Page 47: LCD facing +X, ports A-D on top +Y)
  const qControlBox = Q().setFromAxisAngle(V([0, 0, 1]), Math.PI / 2).multiply(Q().setFromAxisAngle(V([0, 1, 0]), -Math.PI / 2)).toArray();
  const Y_CHEST = (hipHubs.L.pos[1] + shoulderHubs.L.pos[1]) / 2;
  const cb = part('p-control-box-79100', [0, Y_CHEST, 0], qControlBox);
  m.parts.push(cb);
  m.links.push({ a: cb.id, ap: 'railLeft', b: torsoRods.L.id, bp: 'shaft', mode: 'through', offset: 0 });
  m.links.push({ a: cb.id, ap: 'railRight', b: torsoRods.R.id, bp: 'shaft', mode: 'through', offset: 0 });

  // 3. Wide Horizontal Shoulder Deck, Overhead 5-Gear Train (g-red34 / g-blue14), Under-Shoulder Sensors & 3-Claw Vertical Arms (Tips 3-11)
  for (const [sideName, signZ] of [['L', -1], ['R', 1]]) {
    const shoulderHub = shoulderHubs[sideName];

    // Forward shoulder bracket from shoulderHub so its center hole carries the lateral shoulder deck beam
    const shoulderFwdRod = add(m, solve(m, 'r-white', slotToward(m, shoulderHub, [1, 0, 0], 'r-white'), 'end'));
    const shoulderFwdHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === shoulderFwdRod.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Lateral shoulder outrigger beam extending out to Z = signZ * 88
    const armMountBar = add(m, solve(m, 'r-blue', targets(m, 'r-blue', 'through').find((t) => t.partId === shoulderFwdHub.id && t.key === 'hole'), 'through', { offset: -signZ * 18 }));
    const midGearHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === armMountBar.id), 'through', { offset: signZ * 4, roll: 0 }));
    const outerMountHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === armMountBar.id), 'through', { offset: -signZ * 18, roll: 0 }));

    // Under-shoulder Sensors (Tip 3 Page 52 & Tip 4 Page 59):
    // Right (+Z): Color/Light Sensor (Input 1); Left (-Z): Push Button Sensor (Input 4)
    const sensorPost = add(m, solve(m, 'r-white', slotToward(m, midGearHub, [0, 1, 0], 'r-white'), 'end'));
    const sensorType = sideName === 'R' ? 's-color-79100' : 's-button-79100';
    add(m, solve(m, sensorType, targets(m, sensorType, 'through').find((t) => t.partId === sensorPost.id), 'through', { offset: -8, roll: 0 }));

    // Top horizontal shoulder motor (Motor A right, Motor B left) with overhead spur gear train (Tips 4-9)
    const armMotor = part('m-robotics-79100', [shoulderFwdHub.pos[0], shoulderFwdHub.pos[1] + S_W, signZ * 78], [0, 0, 0, 1]);
    m.parts.push(armMotor);
    armMotorIds.push(armMotor.id);

    const armShaft = add(m, solve(m, 'r-orange-fluted', targets(m, 'r-orange-fluted', 'through').find((t) => t.partId === armMotor.id && t.key === 'hole'), 'through', { offset: 0 }));
    add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === armShaft.id), 'through', { offset: -signZ * 12 }));
    add(m, solve(m, 'g-red34', targets(m, 'g-red34', 'through').find((t) => t.partId === armShaft.id), 'through', { offset: -signZ * 20 }));

    // Vertical bearing strut rising from outerMountHub to armShaft so armMotor is 100% mechanically connected
    const armTowerRod = add(m, solve(m, 'r-white', slotToward(m, outerMountHub, [0, 1, 0], 'r-white'), 'end'));
    const armBearingHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === armTowerRod.id && t.key === 'end1'), 'end', { roll: 0 }));
    m.links.push({ a: armShaft.id, ap: 'shaft', b: armBearingHub.id, bp: 'hole', mode: 'through', offset: signZ * 7.217 });

    // Overhead vertical gear post on armBearingHub with meshing g-red34 + g-blue14 + k-tan (Tips 4-9)
    const topGearPost = add(m, solve(m, 'r-blue', slotToward(m, armBearingHub, [0, 1, 0], 'r-blue'), 'end'));
    add(m, solve(m, 'g-red34', targets(m, 'g-red34', 'through').find((t) => t.partId === topGearPost.id), 'through', { offset: -16 }));
    add(m, solve(m, 'g-blue14', targets(m, 'g-blue14', 'through').find((t) => t.partId === topGearPost.id), 'through', { offset: -8 }));
    add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === topGearPost.id), 'through', { offset: 0 }));

    // Outer 3-Claw Vertical Arm Assembly hanging from outerMountHub (Tips 4, 8, 9: 3 stacked claws with white rods)
    const upperArmRod = add(m, solve(m, 'r-blue', slotToward(m, outerMountHub, [0, -1, 0], 'r-blue'), 'end'));
    const clawTop = add(m, solve(m, 'c-lgray', targets(m, 'c-lgray', 'through').find((t) => t.partId === upperArmRod.id), 'through', { offset: -12, roll: 0 }));
    const clawMid = add(m, solve(m, 'c-lgray', targets(m, 'c-lgray', 'through').find((t) => t.partId === upperArmRod.id), 'through', { offset: 4, roll: 0 }));
    const clawBot = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === upperArmRod.id && t.key === 'end1'), 'end', { roll: 0 }));
    add(m, solve(m, 'r-white', slotToward(m, clawTop, [1, 0, 0], 'r-white'), 'end'));
    add(m, solve(m, 'r-white', slotToward(m, clawMid, [1, 0, 0], 'r-white'), 'end'));
    add(m, solve(m, 'r-white', slotToward(m, clawBot, [1, 0, 0], 'r-white'), 'end'));
  }

  // 4. 3D Rectangular Head Cage (4x c-red + r-blue pillars), Center Neck g-red34 Gear, Stacked Distance Eyes + LED Mouth & 3 Antennas (Tips 4, 5, 7, 8)
  const headBase = add(m, solve(m, 'c-white', targets(m, 'c-white', 'through').find((t) => t.partId === topCrossbar.id), 'through', { offset: 0, roll: 0 }));
  const neckRod = add(m, solve(m, 'r-blue', slotToward(m, headBase, [0, 1, 0], 'r-blue'), 'end'));
  // Center neck red 34-tooth gear + tan clip + silver spacer (Tip 5 @ 00:11)
  add(m, solve(m, 'g-red34', targets(m, 'g-red34', 'through').find((t) => t.partId === neckRod.id), 'through', { offset: -18 }));
  add(m, solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === neckRod.id), 'through', { offset: -10 }));
  add(m, solve(m, 's-silver', targets(m, 's-silver', 'through').find((t) => t.partId === neckRod.id), 'through', { offset: 0 }));

  const headHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === neckRod.id && t.key === 'end1'), 'end', { roll: 0 }));

  // Transverse head frame bar carrying left/right c-red head cage frames + vertical blue cage pillars (Tip 5 @ 00:08)
  const headCageBar = add(m, solve(m, 'r-white', targets(m, 'r-white', 'through').find((t) => t.partId === headHub.id && t.key === 'hole'), 'through', { offset: 0 }));
  const cageBotL = add(m, solve(m, 'c-red', targets(m, 'c-red', 'end').find((t) => t.partId === headCageBar.id && t.key === 'end0'), 'end', { roll: 0 }));
  const cageBotR = add(m, solve(m, 'c-red', targets(m, 'c-red', 'end').find((t) => t.partId === headCageBar.id && t.key === 'end1'), 'end', { roll: 0 }));
  const cagePillarL = add(m, solve(m, 'r-blue', slotToward(m, cageBotL, [0, 1, 0], 'r-blue'), 'end'));
  const cagePillarR = add(m, solve(m, 'r-blue', slotToward(m, cageBotR, [0, 1, 0], 'r-blue'), 'end'));
  add(m, solve(m, 'c-red', targets(m, 'c-red', 'end').find((t) => t.partId === cagePillarL.id && t.key === 'end1'), 'end', { roll: 0 }));
  add(m, solve(m, 'c-red', targets(m, 'c-red', 'end').find((t) => t.partId === cagePillarR.id && t.key === 'end1'), 'end', { roll: 0 }));

  // Center head column inside cage carrying LED mouth (lower) + Distance Sensor eyes (upper) + 3 top antennas (Tips 5, 7, 8)
  const headInnerCol = add(m, solve(m, 'r-blue', slotToward(m, headHub, [0, 1, 0], 'r-blue'), 'end'));
  add(m, solve(m, 's-led-79100', targets(m, 's-led-79100', 'through').find((t) => t.partId === headInnerCol.id), 'through', { offset: -14, roll: 0 }));
  add(m, solve(m, 's-distance-79100', targets(m, 's-distance-79100', 'through').find((t) => t.partId === headInnerCol.id), 'through', { offset: 10, roll: 0 }));

  const headCrownHub = add(m, solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === headInnerCol.id && t.key === 'end1'), 'end', { roll: 0 }));
  // 3 top antenna rods (Tip 5 @ 00:08)
  add(m, solve(m, 'r-blue', slotToward(m, headCrownHub, [0, 1, 0], 'r-blue'), 'end'));
  add(m, solve(m, 'r-white', slotToward(m, headCrownHub, [1, 1, 0], 'r-white'), 'end'));
  add(m, solve(m, 'r-white', slotToward(m, headCrownHub, [-1, 1, 0], 'r-white'), 'end'));

  m.sim = {
    mode: 'motor',
    active: false,
    motorIds: [...legMotorIds, ...armMotorIds],
    speed: 1
  };

  void S_B;
  return m;
}
