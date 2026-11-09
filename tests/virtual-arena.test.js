'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const KnexVirtualArena = require('../js/virtual-arena.js');
const MockKnexController = require('../js/mock-controller.js');

test('KnexVirtualArena initializes with default geometry and calibrated physical constants', () => {
  const arena = new KnexVirtualArena();

  assert.equal(arena.widthMm, 1000);
  assert.equal(arena.heightMm, 700);
  assert.equal(arena.robot.x, 200);
  assert.equal(arena.robot.y, 350);
  assert.equal(arena.robot.heading, 0);
  assert.equal(arena.robot.rotationsA, 0);
  assert.equal(arena.robot.rotationsB, 0);
  assert.ok(arena.obstacles.length > 0);
});

test('KnexVirtualArena computes forward linear kinematics correctly', () => {
  const arena = new KnexVirtualArena({ startX: 200, startY: 350, startHeading: 0 });

  // Set Motor A and Motor B forward at 50% speed
  arena.setMotor('A', 'fwd', 50);
  arena.setMotor('B', 'fwd', 50);

  // Step 1.0 second
  arena.update(1.0);

  // At 50% speed, max velocity is 220 mm/s, so v = 110 mm/s
  // Distance moved in 1.0s should be ~110 mm along x axis (heading 0)
  assert.ok(Math.abs(arena.robot.x - 310) < 5, `Expected x ~ 310, got ${arena.robot.x}`);
  assert.ok(Math.abs(arena.robot.y - 350) < 1, `Expected y ~ 350, got ${arena.robot.y}`);
  assert.ok(Math.abs(arena.robot.heading) < 0.01, `Expected heading ~ 0, got ${arena.robot.heading}`);

  // Wheel revolutions: distance ~110 mm / circumference (pi * 54 = 169.646) ~ 0.648 rotations
  const expectedRotations = 110.0 / (Math.PI * 54.0);
  assert.ok(Math.abs(arena.robot.rotationsA - expectedRotations) < 0.05, `Expected ~${expectedRotations}, got ${arena.robot.rotationsA}`);
  assert.ok(Math.abs(arena.robot.rotationsB - expectedRotations) < 0.05, `Expected ~${expectedRotations}, got ${arena.robot.rotationsB}`);
});

test('KnexVirtualArena computes differential spin turns correctly', () => {
  const arena = new KnexVirtualArena({ startX: 300, startY: 350, startHeading: 0 });

  // Spin in place: Motor A forward 50%, Motor B reverse 50%
  arena.setMotor('A', 'fwd', 50);
  arena.setMotor('B', 'rev', 50);

  // Step 0.5s
  arena.update(0.5);

  // x, y should remain virtually identical
  assert.ok(Math.abs(arena.robot.x - 300) < 2);
  assert.ok(Math.abs(arena.robot.y - 350) < 2);

  // Heading should rotate clockwise (or negative depending on coordinate system)
  assert.ok(arena.robot.heading !== 0);
  assert.ok(arena.robot.angularVelocity !== 0);
});

test('KnexVirtualArena raycasts ultrasonic distance accurately against obstacles', () => {
  const arena = new KnexVirtualArena({ preset: 'open', startX: 200, startY: 350, startHeading: 0 });

  // Place a rectangular obstacle directly in front at x=500
  arena.obstacles = [
    { id: 'wall', type: 'rect', x: 500, y: 250, width: 40, height: 200, color: '#ef4444' }
  ];

  arena._updateSensors();

  // Robot center is at x=200, chassis front is at x = 200 + 80 = 280.
  // Obstacle left boundary is at x=500.
  // Distance from front of chassis to obstacle: 500 - 280 = 220 mm (~22 cm)
  const measuredMm = arena.sensors.ultrasonicMm;
  assert.ok(Math.abs(measuredMm - 220) < 10, `Expected ~220 mm, got ${measuredMm}`);

  // Place obstacle closer (at x=350)
  arena.obstacles[0].x = 350;
  arena._updateSensors();
  const measuredCloser = arena.sensors.ultrasonicMm;
  assert.ok(Math.abs(measuredCloser - 70) < 10, `Expected ~70 mm, got ${measuredCloser}`);
});

test('KnexVirtualArena handles bumper collisions with walls and triggers bumper sensors', () => {
  // Place robot near right boundary (x = 940, width = 1000)
  const arena = new KnexVirtualArena({ preset: 'open', startX: 900, startY: 350, startHeading: 0 });

  arena.setMotor('A', 'fwd', 100);
  arena.setMotor('B', 'fwd', 100);

  // Drive forward into the wall
  arena.update(1.0);

  // Robot should be clamped and bumper triggered
  assert.ok(arena.robot.x <= arena.widthMm - 20, `Robot exceeded boundary: ${arena.robot.x}`);
  assert.equal(arena.sensors.bumperLeft, true);
  assert.equal(arena.sensors.bumperRight, true);
});

test('KnexVirtualArena detects black line vs white floor on track preset', () => {
  const arena = new KnexVirtualArena({ preset: 'track' });

  // In 'track' preset, robot starts on the line
  arena._updateSensors();
  // Left and right light sensors should see low reflectance (~210)
  assert.ok(arena.sensors.light1 < 400, `Expected dark line reflection, got ${arena.sensors.light1}`);
  assert.ok(arena.sensors.light2 < 400, `Expected dark line reflection, got ${arena.sensors.light2}`);

  // Move robot off the line into open center
  arena.robot.x = 500;
  arena.robot.y = 350;
  arena._updateSensors();

  assert.ok(arena.sensors.light1 > 700, `Expected bright floor reflection, got ${arena.sensors.light1}`);
  assert.ok(arena.sensors.light2 > 700, `Expected bright floor reflection, got ${arena.sensors.light2}`);
});

test('KnexVirtualArena detects color zones on colors preset', () => {
  const arena = new KnexVirtualArena({ preset: 'colors' });

  // Move robot inside RED ZONE (x: 100..350, y: 100..300)
  arena.robot.x = 150;
  arena.robot.y = 150;
  arena._updateSensors();
  assert.equal(arena.sensors.color, 'red');

  // Move robot inside GREEN ZONE (x: 650..900, y: 100..300)
  arena.robot.x = 750;
  arena.robot.y = 150;
  arena._updateSensors();
  assert.equal(arena.sensors.color, 'green');

  // Move robot inside BLUE ZONE (x: 650..900, y: 400..600)
  arena.robot.x = 750;
  arena.robot.y = 450;
  arena._updateSensors();
  assert.equal(arena.sensors.color, 'blue');
});

test('KnexVirtualArena synchronizes sensor readings to MockKnexController without zeroing motor velocities', () => {
  const controller = new MockKnexController();
  const arena = new KnexVirtualArena({ preset: 'open' });

  arena.bindToController(controller);
  arena.setMotor('A', 'fwd', 30);
  arena.setMotor('B', 'fwd', 30);

  // Step arena physics
  arena.update(0.1);

  // Motors should remain active at commanded speed and not be overwritten by controller state
  assert.equal(arena.robot.leftMotor.speed, 30);
  assert.equal(arena.robot.rightMotor.speed, 30);
  assert.equal(arena.robot.leftMotor.dir, 1);
  assert.equal(arena.robot.rightMotor.dir, 1);

  // Arena sensor reading should be reflected in controller sensors
  const expectedCm = +(arena.sensors.ultrasonicMm / 10.0).toFixed(1);
  assert.equal(controller.sensors.ultrasonicCm, expectedCm);
  assert.equal(controller.ultrasonicMotionEnabled, false); // arena governs physics
  assert.equal(controller.sensors.btn1, arena.sensors.bumperLeft);
  assert.equal(controller.sensors.btn2, arena.sensors.bumperRight);
});

test('KnexVirtualArena sustains full 10-second drive matching user command without freezing', () => {
  const controller = new MockKnexController();
  const arena = new KnexVirtualArena({ preset: 'open', startX: 100, startY: 350 });
  arena.bindToController(controller);

  // User command: motor A forward 30, motor B forward 30
  arena.setMotor('A', 'fwd', 30);
  arena.setMotor('B', 'fwd', 30);

  const startX = arena.robot.x;
  // Simulate 10 seconds of physics at 60 FPS (dt = 1/60s)
  const dt = 1.0 / 60.0;
  for (let frame = 0; frame < 600; frame++) {
    arena.update(dt);
  }

  // At speed 30% with MAX_SPEED_MM_S = 220, velocity is 66 mm/s.
  // Over 10 seconds, distance traveled should be 660 mm.
  const distanceTraveled = arena.robot.x - startX;
  assert.ok(Math.abs(distanceTraveled - 660) < 5, `Expected ~660mm traveled, but was ${distanceTraveled.toFixed(1)}mm`);

  // Stop motors
  arena.setMotor('A', 'stop', 0);
  arena.setMotor('B', 'stop', 0);
  arena.update(dt);
  assert.equal(arena.robot.leftMotor.speed, 0);
  assert.equal(arena.robot.rightMotor.speed, 0);
});

test('KnexVirtualArena pointer drag and drop moves robot and obstacles', () => {
  const arena = new KnexVirtualArena({ preset: 'obstacles', startX: 200, startY: 350 });

  const canvasWidth = 800;
  const canvasHeight = 560;

  // Pointer down on robot
  const hit = arena.handlePointerDown(160, 280, canvasWidth, canvasHeight); // maps to ~200, 350
  assert.equal(hit.target, 'robot');
  assert.equal(arena.isDraggingRobot, true);

  // Drag to new coordinate
  arena.handlePointerMove(240, 280, canvasWidth, canvasHeight); // moves right ~100mm
  assert.ok(arena.robot.x > 250);

  // Release
  arena.handlePointerUp();
  assert.equal(arena.isDraggingRobot, false);
});

test('KnexVirtualArena renders cleanly to Canvas 2D context', () => {
  const arena = new KnexVirtualArena({ preset: 'obstacles' });

  const operations = [];
  const mockCtx = {
    save() { operations.push('save'); },
    restore() { operations.push('restore'); },
    clearRect() { operations.push('clearRect'); },
    fillRect() { operations.push('fillRect'); },
    strokeRect() { operations.push('strokeRect'); },
    beginPath() { operations.push('beginPath'); },
    moveTo() { operations.push('moveTo'); },
    lineTo() { operations.push('lineTo'); },
    stroke() { operations.push('stroke'); },
    fill() { operations.push('fill'); },
    arc() { operations.push('arc'); },
    closePath() { operations.push('closePath'); },
    setLineDash() {},
    fillText() { operations.push('fillText'); },
    translate() {},
    rotate() {},
    roundRect() {}
  };

  const mockCanvas = { width: 800, height: 560 };
  arena.render(mockCanvas, mockCtx);

  assert.ok(operations.includes('fillRect'));
  assert.ok(operations.includes('strokeRect'));
  assert.ok(operations.includes('fillText'));
});

test('KnexVirtualArena supports 4 motors (A, B, C, D) simultaneously with quad kinematics', () => {
  const arena = new KnexVirtualArena({ widthMm: 1000, heightMm: 700 });
  arena.resetRobot(500, 350, 0);

  // 4WD configuration: Left side = A & C forward 40%, Right side = B & D forward 40%
  arena.setMotor('A', 'fwd', 40);
  arena.setMotor('B', 'fwd', 40);
  arena.setMotor('C', 'fwd', 40);
  arena.setMotor('D', 'fwd', 40);

  assert.equal(arena.robot.motors.A.speed, 40);
  assert.equal(arena.robot.motors.B.speed, 40);
  assert.equal(arena.robot.motors.C.speed, 40);
  assert.equal(arena.robot.motors.D.speed, 40);

  // Simulate 1.0 second of motion
  arena.update(1.0);

  // Linear speed = 40% of 220 mm/s = 88 mm/s
  // Expected rotations = 88 mm / (pi * 54 mm = 169.646 mm) ~ 0.5187
  const expectedRots = 88.0 / (Math.PI * 54.0);
  assert.ok(Math.abs(arena.robot.rotations.A - expectedRots) < 0.05, `Expected A ~${expectedRots}, got ${arena.robot.rotations.A}`);
  assert.ok(Math.abs(arena.robot.rotations.B - expectedRots) < 0.05, `Expected B ~${expectedRots}, got ${arena.robot.rotations.B}`);
  assert.ok(Math.abs(arena.robot.rotations.C - expectedRots) < 0.05, `Expected C ~${expectedRots}, got ${arena.robot.rotations.C}`);
  assert.ok(Math.abs(arena.robot.rotations.D - expectedRots) < 0.05, `Expected D ~${expectedRots}, got ${arena.robot.rotations.D}`);

  // Robot should have moved forward ~88 mm along X axis (heading = 0)
  assert.ok(Math.abs(arena.robot.x - 588.0) < 1.0, `Expected x ~588, got ${arena.robot.x}`);
  assert.equal(arena.robot.y, 350.0);
});

test('KnexVirtualArena auto-grades all 4 classroom challenges and detects collisions', () => {
  const arena = new KnexVirtualArena();
  assert.ok(KnexVirtualArena.CHALLENGES.parking_bay);
  assert.ok(KnexVirtualArena.CHALLENGES.obstacle_slalom);
  assert.ok(KnexVirtualArena.CHALLENGES.oval_lap);
  assert.ok(KnexVirtualArena.CHALLENGES.color_explorer);

  // 1. Mission 1: Parking Bay Precision (requires stopping inside (800, 350, r=75))
  let status = arena.startChallenge('parking_bay');
  assert.equal(status.state, 'ACTIVE');
  assert.equal(status.checkpointsReached, 0);
  assert.equal(status.checkpointsTotal, 1);

  // Move into parking bay while still moving -> should not pass until stopped
  arena.robot.x = 795;
  arena.robot.y = 350;
  arena.setMotor('A', 'fwd', 50);
  arena.setMotor('B', 'fwd', 50);
  arena.update(0.05);
  assert.equal(arena.getChallengeStatus().state, 'ACTIVE');

  // Stop motors inside bay -> should PASS!
  arena.setMotor('A', 'stop', 0);
  arena.setMotor('B', 'stop', 0);
  arena.update(0.05);
  status = arena.getChallengeStatus();
  assert.equal(status.state, 'PASSED');
  assert.equal(status.checkpointsReached, 1);
  assert.match(status.summaryText, /PASSED ★/);

  // 2. Mission 2: Obstacle Slalom — test collision failure
  arena.startChallenge('obstacle_slalom');
  // Place robot against left arena boundary wall and drive into it
  arena.robot.x = 90;
  arena.robot.y = 350;
  arena.robot.heading = Math.PI;
  arena.setMotor('A', 'fwd', 100);
  arena.setMotor('B', 'fwd', 100);
  arena.update(0.2);
  status = arena.getChallengeStatus();
  assert.equal(status.state, 'FAILED');
  assert.ok(status.collisions >= 1);

  // Restart Mission 2 and visit both checkpoints cleanly
  arena.startChallenge('obstacle_slalom');
  arena.setMotor('A', 'stop', 0);
  arena.setMotor('B', 'stop', 0);
  arena.robot.x = 450;
  arena.robot.y = 340;
  arena.update(0.05);
  assert.equal(arena.getChallengeStatus().checkpointsReached, 1);
  arena.robot.x = 880;
  arena.robot.y = 300;
  arena.update(0.05);
  assert.equal(arena.getChallengeStatus().state, 'PASSED');

  // 3. Mission 3: Oval Track Lap Patrol (4 checkpoints in sequence)
  arena.startChallenge('oval_lap');
  for (const pt of [
    { x: 820, y: 350 },
    { x: 500, y: 530 },
    { x: 180, y: 350 },
    { x: 500, y: 173 }
  ]) {
    arena.robot.x = pt.x;
    arena.robot.y = pt.y;
    arena.update(0.05);
  }
  assert.equal(arena.getChallengeStatus().state, 'PASSED');

  // 4. Mission 4: Color Zone Explorer (Red -> Green -> Blue)
  arena.startChallenge('color_explorer');
  for (const pt of [
    { x: 225, y: 200 },
    { x: 775, y: 200 },
    { x: 775, y: 500 }
  ]) {
    arena.robot.x = pt.x;
    arena.robot.y = pt.y;
    arena.update(0.05);
  }
  assert.equal(arena.getChallengeStatus().state, 'PASSED');

  // Stop challenge returns to IDLE
  const idle = arena.stopChallenge();
  assert.equal(idle.state, 'IDLE');
});

test('KnexVirtualArena tracks needsRender dirty-flag lifecycle and throttling correctly', () => {
  const arena = new KnexVirtualArena({ preset: 'open' });
  assert.equal(arena.needsRender, true, 'Initially needsRender should be true');

  const mockCtx = {
    save() {},
    restore() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    fill() {},
    arc() {},
    closePath() {},
    setLineDash() {},
    translate() {},
    rotate() {},
    roundRect() {},
    fillText() {}
  };
  const mockCanvas = { width: 800, height: 560 };

  // Render should clear the dirty flag
  arena.render(mockCanvas, mockCtx);
  assert.equal(arena.needsRender, false, 'After render, needsRender should be false');

  // Explicit requestRender
  arena.requestRender();
  assert.equal(arena.needsRender, true, 'requestRender() should set needsRender to true');
  arena.render(mockCanvas, mockCtx);
  assert.equal(arena.needsRender, false);

  // setMotor should set needsRender when changed
  arena.setMotor('A', 'fwd', 75);
  assert.equal(arena.needsRender, true, 'setMotor change should set needsRender');
  arena.render(mockCanvas, mockCtx);
  assert.equal(arena.needsRender, false);

  // update() with active motors should set needsRender
  arena.update(0.016);
  assert.equal(arena.needsRender, true, 'update() with motor motion should set needsRender');
  arena.render(mockCanvas, mockCtx);
  assert.equal(arena.needsRender, false);

  // Stop motors and update
  arena.setMotor('A', 'stop', 0);
  arena.render(mockCanvas, mockCtx);
  assert.equal(arena.needsRender, false);
  arena.update(0.016);
  assert.equal(arena.needsRender, false, 'update() with stationary robot should not trigger needsRender');

  // resetRobot should trigger needsRender
  arena.resetRobot(300, 300, 0);
  assert.equal(arena.needsRender, true, 'resetRobot should set needsRender');
  arena.render(mockCanvas, mockCtx);
  assert.equal(arena.needsRender, false);

  // loadPreset should trigger needsRender
  arena.loadPreset('colors');
  assert.equal(arena.needsRender, true, 'loadPreset should set needsRender');
  arena.render(mockCanvas, mockCtx);
  assert.equal(arena.needsRender, false);

  // Pointer drag interaction triggers needsRender
  const clickResult = arena.handlePointerDown(200 * (800 / 1000), 350 * (560 / 700), 800, 560);
  assert.equal(clickResult && clickResult.target, 'robot');
  assert.equal(arena.needsRender, true, 'handlePointerDown on robot should set needsRender');
  arena.render(mockCanvas, mockCtx);

  arena.handlePointerMove(250 * (800 / 1000), 350 * (560 / 700), 800, 560);
  assert.equal(arena.needsRender, true, 'handlePointerMove while dragging should set needsRender');
  arena.render(mockCanvas, mockCtx);

  arena.handlePointerUp();
  assert.equal(arena.needsRender, true, 'handlePointerUp after drag should set needsRender');
});


