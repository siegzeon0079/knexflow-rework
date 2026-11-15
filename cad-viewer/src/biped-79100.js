import { V, Q, DEG, part, targets, solve, add, emptyModel } from '../vendor/knex-studio/engine.js';

const S_W = 37.5 * Math.SQRT2;       // 53.033 mm (white rod center-to-center)
const S_B = 37.5 * 2;                // 75.000 mm (blue rod center-to-center)
const S_Y = 37.5 * Math.SQRT2 ** 3;  // 106.066 mm (dark-gray / yellow rod center-to-center)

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
 * Builds the authentic K'NEX Education Robotics 79100 Bi-Ped Robot
 * (Manual pp. 27-63, Steps 1-75) as a snapped knex-studio v1 model.
 *
 * Orientation: +X = forward, +Y = up, Z = lateral (viewer's left = +Z, viewer's right = -Z).
 */
export function biped79100Model() {
  const m = emptyModel('79100 Bi-Ped Robot');

  // Vertical layout constants (mm)
  const Y_FOOT = 14;                 // Foot base frame (4 traction pins/feet at ground)
  const Y_ANKLE = Y_FOOT + S_W;      // 67.033 mm (ankle axle height)
  const Y_HIP = Y_ANKLE + S_W;       // 120.066 mm (hip crossbar height)
  const Y_CB = Y_HIP + S_W + 10;     // 183.099 mm (vertical Control Box center)
  const Y_SHOULDER = Y_CB + S_W;     // 236.132 mm (shoulder crossbar height)
  const Y_GEAR_DECK = Y_SHOULDER + 28;

  const qRotY90 = Q().setFromAxisAngle(V([0, 1, 0]), Math.PI / 2).toArray();
  const qRotX90 = Q().setFromAxisAngle(V([1, 0, 0]), Math.PI / 2).toArray();
  const qRotZ90 = Q().setFromAxisAngle(V([0, 0, 1]), Math.PI / 2).toArray();
  const qRotZ90Neg = Q().setFromAxisAngle(V([0, 0, 1]), -Math.PI / 2).toArray();

  // Vertical Control Box: LCD facing +X (forward), Motor Outputs A-D at +Y (top),
  // railLeft at +Z (Sensor Inputs 1-6), railRight at -Z (LED Outputs 1-2)
  const qCB = Q()
    .setFromAxisAngle(V([0, 1, 0]), Math.PI / 2)
    .multiply(Q().setFromAxisAngle(V([1, 0, 0]), Math.PI / 2))
    .toArray();

  const cb = part('p-control-box-79100', [0, Y_CB, 0], qCB);
  m.parts.push(cb);

  // Vertical 86mm dark-gray torso rails through Control Box railLeft (+Z) & railRight (-Z)
  const torsoRailA = add(
    m,
    solve(m, 'r-909532d', targets(m, 'r-909532d', 'through').find((t) => t.partId === cb.id && t.key === 'railLeft'), 'through')
  );
  const torsoRailB = add(
    m,
    solve(m, 'r-909532d', targets(m, 'r-909532d', 'through').find((t) => t.partId === cb.id && t.key === 'railRight'), 'through')
  );
  const torsoRailPosZ = torsoRailA.pos[2] > 0 ? torsoRailA : torsoRailB; // +Z (viewer's left)
  const torsoRailNegZ = torsoRailA.pos[2] > 0 ? torsoRailB : torsoRailA; // -Z (viewer's right)

  // Hip & Shoulder 8-way hubs on top and bottom of the vertical torso rails
  // Use roll: 90 so their 8 slots lie in the YZ plane (±Y, ±Z) and hole is along X
  const hipHubs = {};
  const shoulderHubs = {};
  for (const [sideName, rail] of [['L', torsoRailPosZ], ['R', torsoRailNegZ]]) {
    const tLow = targets(m, 'c-white', 'end').filter((t) => t.partId === rail.id);
    tLow.sort((a, b) => a.pos[1] - b.pos[1]);
    hipHubs[sideName] = add(m, solve(m, 'c-white', tLow[0], 'end', { roll: 90 }));
    shoulderHubs[sideName] = add(m, solve(m, 'c-white', tLow[1], 'end', { roll: 90 }));
  }

  // Lateral 86mm dark-gray hip crossbar joining hipHubs.L (+Z) and hipHubs.R (-Z) via their ±Z slots (auto-links end1)
  const hipRod = add(m, solve(m, 'r-909532d', slotToward(m, hipHubs.L, [0, 0, -1], 'r-909532d'), 'end'));

  // Lateral 86mm dark-gray shoulder crossbar joining shoulderHubs.L (+Z) and shoulderHubs.R (-Z) via their ±Z slots
  const shoulderBar = add(m, solve(m, 'r-909532d', slotToward(m, shoulderHubs.L, [0, 0, -1], 'r-909532d'), 'end'));
  const shEndR = targets(m, 'c-white', 'end').find((t) => t.partId === shoulderBar.id && t.key === 'end1');
  if (shEndR) {
    // Link shoulderBar end1 to shoulderHubs.R inward slot
    const rSlot = slotToward(m, shoulderHubs.R, [0, 0, 1], 'r-909532d');
    if (rSlot) m.links.push({ a: shoulderBar.id, ap: 'end1', b: shoulderHubs.R.id, bp: rSlot.key, mode: 'end' });
  }

  // -------------------------------------------------------------------------
  // 1. TWO ARTICULATED WALKING LEGS (Steps 1-37) + LEG MOTORS #1 (-Z, D) & #2 (+Z, C)
  // -------------------------------------------------------------------------
  const legMotorIds = {};
  for (const [sideName, signZ, portName] of [
    ['L', 1, 'C'],  // +Z (viewer's left): Motor #2 -> Output C (Step 74)
    ['R', -1, 'D'], // -Z (viewer's right): Motor #1 -> Output D (Step 75)
  ]) {
    const hipHub = hipHubs[sideName];
    const zCenter = signZ * S_W;

    // Ankle hub directly below hip hub
    const hipDrop = add(m, solve(m, 'r-white', slotToward(m, hipHub, [0, -1, 0]), 'end'));
    const ankleHub = add(
      m,
      solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === hipDrop.id && t.key === 'end1'), 'end', { roll: 0 })
    );

    // Foot center hub directly below ankle hub at Y_FOOT
    const ankleDrop = add(m, solve(m, 'r-white', slotToward(m, ankleHub, [0, -1, 0]), 'end'));
    const footHub = add(
      m,
      solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === ankleDrop.id && t.key === 'end1'), 'end', { roll: 0 })
    );

    // Wide Foot Base Frame (Steps 14-16): 86mm dark-gray longitudinal foot rail + front/rear 54mm blue crossbars
    const footRail = part('r-909532d', [0, footHub.pos[1], zCenter], [0, 0, 0, 1]);
    m.parts.push(footRail);
    m.links.push({ a: footHub.id, ap: 'hole', b: footRail.id, bp: 'shaft', mode: 'through', offset: 0 });

    for (const [endKey, signX] of [
      ['end0', -1],
      ['end1', 1],
    ]) {
      const endTarget = targets(m, 'c-white', 'end').find((t) => t.partId === footRail.id && t.key === endKey);
      const endConn = add(m, solve(m, 'c-white', endTarget, 'end', { roll: 0 }));

      // Front/rear 32mm white foot toes extending laterally
      const toeBar = part('r-white', [endConn.pos[0], endConn.pos[1], zCenter], qRotY90);
      m.parts.push(toeBar);
      m.links.push({ a: endConn.id, ap: 'hole', b: toeBar.id, bp: 'shaft', mode: 'through', offset: 0 });

      // Diagonal V-brace up to ankleHub (Steps 17-18; r-blue auto-links to ankleHub)
      add(m, solve(m, 'r-blue', slotToward(m, endConn, [-signX, 1, 0], 'r-blue'), 'end'));
    }

    // 86mm orange fluted axle through ankleHub along Z + Leg Motor mounted cleanly on legAxle
    const legAxle = add(
      m,
      solve(m, 'r-orange-fluted', targets(m, 'r-orange-fluted', 'through').find((t) => t.partId === ankleHub.id), 'through', { offset: 0 })
    );
    const legMotor = add(
      m,
      solve(m, 'm-robotics-79100', targets(m, 'm-robotics-79100', 'through').find((t) => t.partId === legAxle.id), 'through', {
        offset: signZ * 26,
        roll: 0,
      })
    );
    legMotorIds[portName] = legMotor.id;

    // Rotating walking crank on legAxle (end-snapped so motorDrive stays single-axle)
    const crankHub = add(
      m,
      solve(m, 'c-red', targets(m, 'c-red', 'through').find((t) => t.partId === legAxle.id), 'through', {
        offset: -signZ * 16,
        roll: sideName === 'L' ? 0 : 180,
      })
    );
    const crankPin = add(m, solve(m, 'r-90960', slotToward(m, crankHub, [sideName === 'L' ? 1 : -1, -1, 0], 'r-90960'), 'end'));
    add(m, solve(m, 'c-lgray', targets(m, 'c-lgray', 'end').find((t) => t.partId === crankPin.id && t.key === 'end1'), 'end', { roll: 0 }));

    // Silver spacer & tan lock clip on the orange fluted axle
    add(
      m,
      solve(m, 's-silver', targets(m, 's-silver', 'through').find((t) => t.partId === legAxle.id), 'through', {
        offset: signZ * 8,
        roll: 0,
      })
    );
    add(
      m,
      solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === legAxle.id), 'through', {
        offset: -signZ * 32,
        roll: 0,
      })
    );
  }

  // -------------------------------------------------------------------------
  // 2. SHOULDERS, 4-MOTOR GEAR TRAIN (5x 82T + 2x 14T) & ARMS (Steps 39-63)
  // -------------------------------------------------------------------------
  const shoulderMotorIds = {};
  const shoulderOutZ = S_W + S_W; // 106.066 mm (outer arm-drive gear center)

  // Center 190mm vertical spine rod rising from hip crossbar through shoulder & neck up to head
  const spineCenterHub = part('c-white', [0, hipHubs.L.pos[1], 0], [0, 0, 0, 1]);
  m.parts.push(spineCenterHub);
  m.links.push({ a: spineCenterHub.id, ap: 'hole', b: hipRod.id, bp: 'shaft', mode: 'through', offset: 0 });

  const spineRod = add(m, solve(m, 'r-gray', slotToward(m, spineCenterHub, [0, 1, 0], 'r-gray'), 'end'));

  // Central Red 82T neck gear (#1 of 5) on spineRod at Y_GEAR_DECK (staggered vertically from inner/outer gears)
  add(
    m,
    solve(m, 'g-red82', targets(m, 'g-red82', 'through').find((t) => t.partId === spineRod.id), 'through', {
      offset: Y_GEAR_DECK - spineRod.pos[1],
      roll: 0,
    })
  );

  for (const [sideName, signZ, portName] of [
    ['L', 1, 'A'],  // +Z (viewer's left): Motor #3 -> Output A (Step 72)
    ['R', -1, 'B'], // -Z (viewer's right): Motor #4 -> Output B (Step 73)
  ]) {
    const shHub = shoulderHubs[sideName];

    // Inner vertical white shaft rising from shoulderHub to hold inner Red 82T idler gear (#2, #3) at Y_GEAR_DECK + 11
    const innerPost = add(m, solve(m, 'r-white', slotToward(m, shHub, [0, 1, 0]), 'end'));
    add(
      m,
      solve(m, 'g-red82', targets(m, 'g-red82', 'through').find((t) => t.partId === innerPost.id), 'through', {
        offset: Y_GEAR_DECK + 11 - innerPost.pos[1],
        roll: 0,
      })
    );
    add(
      m,
      solve(m, 'c-lgray', targets(m, 'c-lgray', 'end').find((t) => t.partId === innerPost.id && t.key === 'end1'), 'end', { roll: 0 })
    );

    // Shoulder outrigger extending from shoulderHub laterally to outer arm shaft (Z = signZ * 106.066)
    const outBar = add(m, solve(m, 'r-white', slotToward(m, shHub, [0, 0, signZ]), 'end'));
    const outHub = add(
      m,
      solve(m, 'c-white', targets(m, 'c-white', 'end').find((t) => t.partId === outBar.id && t.key === 'end1'), 'end', { roll: 90 })
    );

    // Outer 86mm dark-gray vertical arm shaft through outHub + outer Red 82T gear (#4, #5) at Y_GEAR_DECK - 11
    const armShaft = add(
      m,
      solve(m, 'r-909532d', targets(m, 'r-909532d', 'through').find((t) => t.partId === outHub.id), 'through', { offset: -12 })
    );
    add(
      m,
      solve(m, 'g-red82', targets(m, 'g-red82', 'through').find((t) => t.partId === armShaft.id), 'through', {
        offset: Y_GEAR_DECK - 11 - armShaft.pos[1],
        roll: 0,
      })
    );

    // Articulated 3-finger Arm/Claw at bottom of armShaft (Steps 56-59)
    const tArmLow = targets(m, 'c-white', 'end').filter((t) => t.partId === armShaft.id);
    tArmLow.sort((a, b) => a.pos[1] - b.pos[1]);
    const wristHub = add(m, solve(m, 'c-white', tArmLow[0], 'end', { roll: 0 }));
    for (const fDir of [
      [1, -0.3, 0],
      [0.8, -1, 0],
      [-0.6, -1, 0],
    ]) {
      const finger = add(m, solve(m, 'r-90960', slotToward(m, wristHub, fDir, 'r-90960'), 'end'));
      add(m, solve(m, 'c-red', targets(m, 'c-red', 'end').find((t) => t.partId === finger.id && t.key === 'end1'), 'end', { roll: 0 }));
    }

    // Longitudinal 86mm dark-gray shoulder rail through shHub along X:
    //  - rear end (X = -53): holds Shoulder Motor vertically with orange fluted shaft & Blue 14T gear
    //  - front end (X = +36): holds Color/Light Sensor (+Z) or Push Button Sensor (-Z) cleanly in front
    const shRail = add(
      m,
      solve(m, 'r-909532d', targets(m, 'r-909532d', 'through').find((t) => t.partId === shHub.id), 'through', { offset: 0 })
    );
    const shRearHub = add(
      m,
      solve(m, 'c-white', targets(m, 'c-white', 'end').filter((t) => t.partId === shRail.id).sort((a, b) => a.pos[0] - b.pos[0])[0], 'end', {
        roll: 90,
      })
    );
    const shAxle = add(
      m,
      solve(m, 'r-orange-fluted', targets(m, 'r-orange-fluted', 'through').find((t) => t.partId === shRearHub.id), 'through', {
        offset: 0,
      })
    );
    const shMotor = add(
      m,
      solve(m, 'm-robotics-79100', targets(m, 'm-robotics-79100', 'through').find((t) => t.partId === shAxle.id), 'through', {
        offset: -26,
        roll: 0,
      })
    );
    shoulderMotorIds[portName] = shMotor.id;

    const blueGear = add(
      m,
      solve(m, 'g-blue14', targets(m, 'g-blue14', 'through').find((t) => t.partId === shAxle.id), 'through', {
        offset: Y_GEAR_DECK - 11 - shAxle.pos[1],
        roll: 0,
      })
    );
    const shClip = add(
      m,
      solve(m, 'k-tan', targets(m, 'k-tan', 'through').find((t) => t.partId === shAxle.id), 'through', {
        offset: Y_GEAR_DECK - 11 - shAxle.pos[1] + 8,
        roll: 0,
      })
    );
    m.links.push({ a: blueGear.id, ap: 'key', b: shClip.id, bp: 'key', mode: 'keyed' });
  }

  // -------------------------------------------------------------------------
  // 3. SHOULDER SENSORS: COLOR/LIGHT (+Z, Input 1) & PUSH BUTTON (-Z, Input 4)
  // -------------------------------------------------------------------------
  const shRails = m.parts.filter((p) => p.type === 'r-909532d' && Math.abs(p.pos[1] - shoulderHubs.L.pos[1]) < 1 && Math.abs(p.pos[2]) > 40);
  const shRailL = shRails.find((p) => p.pos[2] > 0);
  const shRailR = shRails.find((p) => p.pos[2] < 0);
  const fwdOffsetL = targets(m, 's-color-79100', 'through').find((t) => t.partId === shRailL.id).dir[0] > 0 ? 34 : -34;
  const fwdOffsetR = targets(m, 's-button-79100', 'through').find((t) => t.partId === shRailR.id).dir[0] > 0 ? 34 : -34;

  const colorSensor = add(
    m,
    solve(m, 's-color-79100', targets(m, 's-color-79100', 'through').find((t) => t.partId === shRailL.id), 'through', {
      offset: fwdOffsetL,
      roll: 0,
    })
  );
  const buttonSensor = add(
    m,
    solve(m, 's-button-79100', targets(m, 's-button-79100', 'through').find((t) => t.partId === shRailR.id), 'through', {
      offset: fwdOffsetR,
      roll: 0,
    })
  );

  // -------------------------------------------------------------------------
  // 4. HEAD: TRI-COLOR LED (LED 1) + ULTRASONIC DISTANCE SENSOR (Input 3) + ANTENNAE
  // -------------------------------------------------------------------------
  const tSpineTop = targets(m, 'c-white', 'end').filter((t) => t.partId === spineRod.id);
  tSpineTop.sort((a, b) => b.pos[1] - a.pos[1]);
  const headHub = add(m, solve(m, 'c-white', tSpineTop[0], 'end', { roll: 90 }));

  // Twin antenna rods on headHub splayed symmetrically left/right in YZ plane (Steps 66-67)
  add(m, solve(m, 'r-blue', slotToward(m, headHub, [0, 1, 1], 'r-blue'), 'end'));
  add(m, solve(m, 'r-blue', slotToward(m, headHub, [0, 1, -1], 'r-blue'), 'end'));

  // Ultrasonic Distance Sensor (791004) facing forward (+X) at head level
  const distSensor = add(
    m,
    solve(m, 's-distance-79100', targets(m, 's-distance-79100', 'through').find((t) => t.partId === spineRod.id), 'through', {
      offset: 78,
      roll: 90,
    })
  );

  // Tri-Color LED Module (791005) facing forward (+X) below Distance Sensor
  const ledSensor = add(
    m,
    solve(m, 's-led-79100', targets(m, 's-led-79100', 'through').find((t) => t.partId === spineRod.id), 'through', {
      offset: 50,
      roll: 90,
    })
  );

  // -------------------------------------------------------------------------
  // 5. CONTROLLER & 8-CABLE WIRING METADATA (Steps 68-75)
  // -------------------------------------------------------------------------
  m.controller = [
    { motorId: shoulderMotorIds.A, port: 'A', channel: 'leftShoulder', defaultRpm: 60 },
    { motorId: shoulderMotorIds.B, port: 'B', channel: 'rightShoulder', defaultRpm: 60 },
    { motorId: legMotorIds.C, port: 'C', channel: 'rightLeg', defaultRpm: 60 },
    { motorId: legMotorIds.D, port: 'D', channel: 'leftLeg', defaultRpm: 60 },
  ];

  m.wiring = [
    { port: 'A', type: 'motor', partId: shoulderMotorIds.A, label: 'Left Shoulder Motor (Black)', cableColor: 'black' },
    { port: 'B', type: 'motor', partId: shoulderMotorIds.B, label: 'Right Shoulder Motor (Black)', cableColor: 'black' },
    { port: 'C', type: 'motor', partId: legMotorIds.C, label: 'Left Leg Motor (Red)', cableColor: 'red' },
    { port: 'D', type: 'motor', partId: legMotorIds.D, label: 'Right Leg Motor (Red)', cableColor: 'red' },
    { port: 1, type: 'sensor', partId: colorSensor.id, label: 'Color/Light Sensor (Red)', cableColor: 'red' },
    { port: 3, type: 'sensor', partId: distSensor.id, label: 'Distance Sensor (Blue)', cableColor: 'blue' },
    { port: 4, type: 'sensor', partId: buttonSensor.id, label: 'Push Button Sensor (Yellow)', cableColor: 'yellow' },
    { port: 'LED1', type: 'led', partId: ledSensor.id, label: 'Tri-Color LED (Red)', cableColor: 'red' },
  ];

  return m;
}

/**
 * Returns all 8 flexible 3D cable splines for the Bi-Ped Robot (Steps 68-75):
 *  - Step 68: Push Button -> Sensor Input 4 (Yellow)
 *  - Step 69: Distance Sensor -> Sensor Input 3 (Blue)
 *  - Step 70: Color/Light Sensor -> Sensor Input 1 (Red)
 *  - Step 71: Tri-Color LED -> LED Output 1 (Red)
 *  - Step 72: Left Shoulder Motor -> Motor Output A (Black)
 *  - Step 73: Right Shoulder Motor -> Motor Output B (Black)
 *  - Step 74: Left Leg Motor -> Motor Output C (Red)
 *  - Step 75: Right Leg Motor -> Motor Output D (Red)
 */
export function getBipedCables() {
  const BLACK = 0x22262c;
  const RED = 0xd92b2b;
  const BLUE = 0x2574c7;
  const YELLOW = 0xe8b923;

  return [
    // Step 72: Motor Output A -> Left Shoulder Motor (+Z)
    {
      color: BLACK,
      points: [
        [-6, 224, 30],
        [-14, 240, 48],
        [-22, 232, 68],
        [-20, 220, 80],
        [-16, 218, 80],
      ],
    },
    // Step 73: Motor Output B -> Right Shoulder Motor (-Z)
    {
      color: BLACK,
      points: [
        [-6, 224, 10],
        [-16, 242, -16],
        [-24, 234, -52],
        [-20, 220, -78],
        [-16, 218, -80],
      ],
    },
    // Step 74: Motor Output C -> Leg Motor #2 (+Z)
    {
      color: RED,
      points: [
        [-6, 224, -10],
        [-18, 228, 18],
        [-22, 175, 65],
        [-14, 125, 84],
        [0, 89, 79],
      ],
    },
    // Step 75: Motor Output D -> Leg Motor #1 (-Z)
    {
      color: RED,
      points: [
        [-6, 224, -30],
        [-18, 226, -42],
        [-24, 170, -68],
        [-14, 120, -84],
        [0, 89, -79],
      ],
    },
    // Step 70: Color/Light Sensor (+Z shoulder) -> Sensor Input 1
    {
      color: RED,
      points: [
        [24, 224, 53],
        [34, 214, 62],
        [20, 198, 60],
        [6, 194, 48],
        [0, 194, 44],
      ],
    },
    // Step 69: Distance Sensor (Head) -> Sensor Input 3
    {
      color: BLUE,
      points: [
        [18, 303, 0],
        [-8, 306, 24],
        [-18, 260, 56],
        [-10, 200, 62],
        [0, 184, 44],
      ],
    },
    // Step 68: Push Button Sensor (-Z shoulder) -> Sensor Input 4
    {
      color: YELLOW,
      points: [
        [24, 224, -53],
        [34, 206, -64],
        [16, 162, -52],
        [-6, 152, 18],
        [0, 174, 44],
      ],
    },
    // Step 71: Tri-Color LED (Head lower) -> LED Output 1
    {
      color: RED,
      points: [
        [18, 273, 0],
        [-8, 276, -24],
        [-16, 232, -52],
        [-6, 194, -52],
        [0, 190, -44],
      ],
    },
  ];
}
