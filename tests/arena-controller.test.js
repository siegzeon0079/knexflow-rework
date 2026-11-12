'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const KnexArenaController = require('../js/arena-controller.js');
const { createMockElement } = require('./helpers/mock-dom.js');

function buildMockArena() {
  const calls = {
    rendered: 0,
    updated: 0,
    reset: 0,
    presetLoaded: null,
    challengeStarted: null,
    challengeStopped: 0,
    pointerDown: null,
    pointerMove: null,
    pointerUp: 0
  };

  return {
    calls,
    preset: 'open',
    needsRender: true,
    isDraggingRobot: false,
    selectedObstacle: null,
    robot: {
      trail: [{ x: 1, y: 2 }],
      leftMotor: { dir: 0, speed: 0 },
      rightMotor: { dir: 0, speed: 0 }
    },
    sensors: {
      ultrasonicMm: 345,
      light1: 420,
      light2: 610,
      bumperLeft: false,
      bumperRight: false,
      color: 'green'
    },
    challengeState: { state: 'IDLE', title: '', summaryText: '' },
    requestRender() {
      this.needsRender = true;
    },
    render() {
      calls.rendered++;
    },
    update(dt) {
      calls.updated++;
      this.lastDt = dt;
    },
    loadPreset(preset) {
      this.preset = preset;
      calls.presetLoaded = preset;
    },
    startChallenge(cid) {
      this.preset = 'maze';
      calls.challengeStarted = cid;
    },
    stopChallenge() {
      calls.challengeStopped++;
    },
    resetRobot() {
      calls.reset++;
    },
    getChallengeStatus() {
      return this.challengeState;
    },
    handlePointerDown(x, y, w, h) {
      this.isDraggingRobot = true;
      calls.pointerDown = { x, y, w, h };
    },
    handlePointerMove(x, y, w, h) {
      calls.pointerMove = { x, y, w, h };
    },
    handlePointerUp() {
      this.isDraggingRobot = false;
      calls.pointerUp++;
    }
  };
}

test('KnexArenaController toggles dock views and updates HUD sensor & challenge status', () => {
  const virtualArena = buildMockArena();
  const dockTabBrick = createMockElement('button');
  const dockTabArena = createMockElement('button');
  const dockBrickView = createMockElement('div');
  const dockArenaView = createMockElement('div');
  dockArenaView.classList.add('hidden');

  const virtualArenaCanvas = createMockElement('canvas');
  virtualArenaCanvas.width = 400;
  virtualArenaCanvas.height = 300;
  virtualArenaCanvas.getContext = () => ({});

  const arenaUltrasonicText = createMockElement('span');
  const arenaOpticalText = createMockElement('span');
  const arenaBumperText = createMockElement('span');
  const arenaColorText = createMockElement('span');
  const arenaChallengeStatus = createMockElement('div');

  const controller = new KnexArenaController({
    virtualArena,
    autoStartLoop: false,
    elements: {
      dockTabBrick,
      dockTabArena,
      dockBrickView,
      dockArenaView,
      virtualArenaCanvas,
      arenaUltrasonicText,
      arenaOpticalText,
      arenaBumperText,
      arenaColorText,
      arenaChallengeStatus
    }
  });

  assert.equal(controller.isArenaActive, false);

  // Switch to arena view via click
  dockTabArena.dispatchEvent({ type: 'click' });
  assert.equal(controller.isArenaActive, true);
  assert.equal(dockBrickView.classList.contains('hidden'), true);
  assert.equal(dockArenaView.classList.contains('hidden'), false);
  assert.equal(dockTabArena.getAttribute('aria-selected'), 'true');
  assert.equal(arenaUltrasonicText.textContent, '34.5 cm');
  assert.equal(arenaOpticalText.textContent, 'L: 420 | R: 610');
  assert.equal(arenaBumperText.textContent, 'RELEASED');
  assert.equal(arenaColorText.textContent, 'GREEN');
  assert.match(arenaChallengeStatus.textContent, /Select a classroom mission/);

  // Test bumper collision states and PASSED challenge state
  virtualArena.sensors.bumperLeft = true;
  virtualArena.sensors.bumperRight = true;
  virtualArena.challengeState = { state: 'PASSED', title: 'Line Track', summaryText: 'Mission Complete!' };
  controller.renderArena();
  assert.equal(arenaBumperText.textContent, 'COLLISION (P1+P2)');
  assert.equal(arenaChallengeStatus.textContent, 'Mission Complete!');
  assert.match(arenaChallengeStatus.className, /text-emerald-400/);

  // Switch back to brick view
  dockTabBrick.dispatchEvent({ type: 'click' });
  assert.equal(controller.isArenaActive, false);
  assert.equal(dockBrickView.classList.contains('hidden'), false);
  assert.equal(dockArenaView.classList.contains('hidden'), true);
});

test('KnexArenaController handles preset, challenge, reset, trail clear, and physics loop', () => {
  const virtualArena = buildMockArena();
  const arenaPresetSelect = createMockElement('select');
  const arenaChallengeSelect = createMockElement('select');
  const arenaResetBtn = createMockElement('button');
  const arenaClearTrailBtn = createMockElement('button');
  const virtualArenaCanvas = createMockElement('canvas');
  virtualArenaCanvas.width = 400;
  virtualArenaCanvas.height = 300;
  virtualArenaCanvas.getContext = () => ({});
  virtualArenaCanvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 150 });

  let simulated = false;
  const controller = new KnexArenaController({
    virtualArena,
    autoStartLoop: false,
    callbacks: { isSimulated: () => simulated },
    elements: {
      arenaPresetSelect,
      arenaChallengeSelect,
      arenaResetBtn,
      arenaClearTrailBtn,
      virtualArenaCanvas
    }
  });

  // Challenge selection updates preset
  arenaChallengeSelect.value = 'challenge_1';
  arenaChallengeSelect.dispatchEvent({ type: 'change' });
  assert.equal(virtualArena.calls.challengeStarted, 'challenge_1');
  assert.equal(arenaPresetSelect.value, 'maze');

  // Preset selection clears active challenge
  arenaPresetSelect.value = 'slalom';
  arenaPresetSelect.dispatchEvent({ type: 'change' });
  assert.equal(arenaChallengeSelect.value, '');
  assert.equal(virtualArena.calls.challengeStopped, 1);
  assert.equal(virtualArena.calls.presetLoaded, 'slalom');

  // Reset button resets robot when no challenge is active
  arenaResetBtn.dispatchEvent({ type: 'click' });
  assert.equal(virtualArena.calls.reset, 1);

  // Clear trail button empties robot.trail
  assert.equal(virtualArena.robot.trail.length, 1);
  arenaClearTrailBtn.dispatchEvent({ type: 'click' });
  assert.equal(virtualArena.robot.trail.length, 0);

  // Pointer down scales coordinates from bounding rect (200x150 -> 400x300)
  virtualArenaCanvas.dispatchEvent({ type: 'mousedown', clientX: 50, clientY: 30 });
  assert.deepEqual(virtualArena.calls.pointerDown, { x: 100, y: 60, w: 400, h: 300 });

  // Physics loop only updates when simulated, moving, or arena active
  const prevUpdated = virtualArena.calls.updated;
  controller.arenaPhysicsLoop();
  assert.equal(virtualArena.calls.updated, prevUpdated);

  simulated = true;
  controller.arenaPhysicsLoop();
  assert.equal(virtualArena.calls.updated, prevUpdated + 1);
});

test('KnexArenaController sleeps rAF loop when idle and wakes on motor motion or active challenge (GPU 3D fix)', () => {
  const KnexVirtualArena = require('../js/virtual-arena.js');
  const arena = new KnexVirtualArena({ preset: 'open' });
  const virtualArenaCanvas = createMockElement('canvas');
  virtualArenaCanvas.width = 400;
  virtualArenaCanvas.height = 300;
  let drawCount = 0;
  virtualArenaCanvas.getContext = () => ({
    save() {},
    restore() {},
    clearRect() {},
    fillRect() { drawCount++; },
    strokeRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    fill() {},
    arc() {},
    closePath() {},
    fillText() {},
    setLineDash() {},
    translate() {},
    rotate() {},
    rect() {}
  });

  const origRaf = global.requestAnimationFrame;
  const origCaf = global.cancelAnimationFrame;
  const origDoc = global.document;

  let rafScheduled = 0;
  let rafCancelled = 0;
  let lastRafCb = null;
  let nextId = 1;
  const docListeners = new Map();
  const mockDoc = {
    hidden: false,
    getElementById: () => null,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatch(type) {
      for (const fn of (docListeners.get(type) || [])) fn();
    }
  };

  global.requestAnimationFrame = (cb) => {
    rafScheduled++;
    lastRafCb = cb;
    return nextId++;
  };
  global.cancelAnimationFrame = () => {
    rafCancelled++;
  };
  global.document = mockDoc;

  try {
    const controller = new KnexArenaController({
      virtualArena: arena,
      autoStartLoop: true,
      elements: { virtualArenaCanvas }
    });

    // 1. On initial load with stationary robot, rAF loop must NOT run continuously (0 frames scheduled)
    assert.equal(controller.loopState, 'IDLE_SLEEP');
    assert.equal(controller.isLoopRunning, false);
    assert.equal(rafScheduled, 0, 'Idle Studio launch must schedule 0 requestAnimationFrame callbacks');

    // 2. Switching to Arena view renders 1 static frame and stays in IDLE_SLEEP (0 rAF scheduled)
    controller.setDockView('arena');
    assert.ok(drawCount > 0, 'Switching to Arena view renders static scene once');
    assert.equal(controller.loopState, 'IDLE_SLEEP');
    assert.equal(rafScheduled, 0, 'Stationary Arena view must not start continuous rAF loop');

    // 3. Starting motor motion automatically wakes the rAF physics loop
    arena.setMotor('A', 'fwd', 60);
    assert.equal(controller.loopState, 'RUNNING');
    assert.equal(controller.isLoopRunning, true);
    assert.equal(rafScheduled, 1, 'Motor motion wakes requestAnimationFrame loop');

    // Execute one physics tick while motor is running -> schedules next frame
    lastRafCb();
    assert.equal(rafScheduled, 2, 'Active motor motion continues scheduling next rAF frame');

    // 4. Stopping motor motion renders final stopped state and puts loop back to IDLE_SLEEP
    arena.setMotor('A', 'stop', 0);
    lastRafCb();
    assert.equal(controller.loopState, 'IDLE_SLEEP');
    assert.equal(controller.isLoopRunning, false);
    assert.equal(rafScheduled, 2, 'Stopped motors put physics loop back to sleep with 0 extra rAFs');

    // 5. Hiding document while running suspends and cancels pending rAF
    arena.setMotor('B', 'fwd', 50);
    assert.equal(rafScheduled, 3);
    mockDoc.hidden = true;
    mockDoc.dispatch('visibilitychange');
    assert.equal(controller.loopState, 'SUSPENDED');
    assert.equal(controller.isLoopRunning, false);
    assert.equal(rafCancelled, 1);
  } finally {
    global.requestAnimationFrame = origRaf;
    global.cancelAnimationFrame = origCaf;
    global.document = origDoc;
  }
});
