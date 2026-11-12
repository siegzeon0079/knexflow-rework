'use strict';

/**
 * K'NEX Flow Studio — 2D Virtual Robot Arena & Physics Digital Twin
 *
 * Implements calibrated differential-drive kinematics, 2D bounding-box/circle
 * collision detection, raycast ultrasonic rangefinding, dual-channel optical
 * surface reflection sampling, and interactive HTML5 canvas rendering.
 *
 * Designed under clean-room engineering principles with zero external dependencies.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KnexVirtualArena = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  // Calibrated Physical Constants matching kinematics.py & official K'NEX Control Box
  const WHEEL_DIAMETER_MM = 54.0;
  const WHEEL_CIRCUMFERENCE_MM = Math.PI * WHEEL_DIAMETER_MM; // ~169.646 mm
  const TRACK_WIDTH_MM = 135.0; // Distance between left and right wheel contacts
  const CHASSIS_LENGTH_MM = 160.0;
  const CHASSIS_WIDTH_MM = 145.0;
  const MAX_SPEED_MM_S = 220.0; // Calibrated linear velocity at 100% motor speed (~220 mm/s)
  const MAX_ULTRASONIC_RANGE_MM = 2500.0; // 250 cm

  const CLASSROOM_CHALLENGES = {
    parking_bay: {
      id: 'parking_bay',
      title: 'Mission 1: Parking Bay Precision',
      description: 'Drive forward from start and come to a full stop inside the green Parking Bay with 0 collisions.',
      preset: 'open',
      startX: 200.0,
      startY: 350.0,
      startHeading: 0.0,
      maxCollisions: 0,
      checkpoints: [
        { id: 'parking_bay', x: 800.0, y: 350.0, radius: 75.0, label: 'PARKING BAY', requireStop: true }
      ]
    },
    obstacle_slalom: {
      id: 'obstacle_slalom',
      title: 'Mission 2: Obstacle Slalom',
      description: 'Navigate past the central obstacle blocks through Gate 1 and reach the Goal Beacon with 0 collisions.',
      preset: 'obstacles',
      startX: 160.0,
      startY: 350.0,
      startHeading: 0.0,
      maxCollisions: 0,
      checkpoints: [
        { id: 'gate_1', x: 450.0, y: 340.0, radius: 75.0, label: 'GATE 1', requireStop: false },
        { id: 'goal_beacon', x: 880.0, y: 300.0, radius: 75.0, label: 'GOAL BEACON', requireStop: false }
      ]
    },
    oval_lap: {
      id: 'oval_lap',
      title: 'Mission 3: Oval Track Lap Patrol',
      description: 'Follow the oval track through all 4 quadrant checkpoints in sequence and return to Start/Finish.',
      preset: 'track',
      startX: 500.0,
      startY: 173.0,
      startHeading: 0.0,
      maxCollisions: 2,
      checkpoints: [
        { id: 'cp_east', x: 820.0, y: 350.0, radius: 85.0, label: 'CP1 EAST', requireStop: false },
        { id: 'cp_south', x: 500.0, y: 530.0, radius: 85.0, label: 'CP2 SOUTH', requireStop: false },
        { id: 'cp_west', x: 180.0, y: 350.0, radius: 85.0, label: 'CP3 WEST', requireStop: false },
        { id: 'cp_finish', x: 500.0, y: 173.0, radius: 85.0, label: 'FINISH', requireStop: false }
      ]
    },
    color_explorer: {
      id: 'color_explorer',
      title: 'Mission 4: Color Zone Explorer',
      description: 'Visit the Red, Green, and Blue floor zones in order to collect all 3 color beacons.',
      preset: 'colors',
      startX: 500.0,
      startY: 350.0,
      startHeading: 0.0,
      maxCollisions: 1,
      checkpoints: [
        { id: 'zone_red', x: 225.0, y: 200.0, radius: 95.0, color: 'red', label: '1: RED', requireStop: false },
        { id: 'zone_green', x: 775.0, y: 200.0, radius: 95.0, color: 'green', label: '2: GREEN', requireStop: false },
        { id: 'zone_blue', x: 775.0, y: 500.0, radius: 95.0, color: 'blue', label: '3: BLUE', requireStop: false }
      ]
    }
  };

  class KnexVirtualArena {
    static get CHALLENGES() {
      return CLASSROOM_CHALLENGES;
    }
    constructor(options = {}) {
      this.widthMm = options.widthMm || 1000.0;
      this.heightMm = options.heightMm || 700.0;

      // Robot state
      this.robot = {
        x: 500.0,
        y: 350.0,
        heading: 0.0, // radians (0 = East/Right)
        linearVelocity: 0.0,
        angularVelocity: 0.0,
        motors: {
          A: { dir: 0, speed: 0 },
          B: { dir: 0, speed: 0 },
          C: { dir: 0, speed: 0 },
          D: { dir: 0, speed: 0 }
        },
        leftMotor: { dir: 0, speed: 0 },  // Motor A: dir 1=fwd, 2=rev, 0=stop
        rightMotor: { dir: 0, speed: 0 }, // Motor B: dir 1=fwd, 2=rev, 0=stop
        rotations: {
          A: 0.0,
          B: 0.0,
          C: 0.0,
          D: 0.0
        },
        rotationsA: 0.0, // Wheel A revolutions
        rotationsB: 0.0, // Wheel B revolutions
        rotationsC: 0.0, // Wheel C revolutions
        rotationsD: 0.0, // Wheel D revolutions
        trail: [],       // Historical position points
        maxTrailLength: 150
      };

      // Sensors
      this.sensors = {
        ultrasonicMm: MAX_ULTRASONIC_RANGE_MM,
        ultrasonicPort: 2,
        bumperLeft: false,  // Port 1 (active-low push-button in hardware)
        bumperRight: false, // Port 2
        light1: 800,        // Left optical reflection (0..1023)
        light2: 800,        // Right optical reflection (0..1023)
        lightDiff: 0,
        color: 'white'
      };

      // Environment elements
      this.obstacles = [];
      this.lineSegments = [];
      this.colorZones = [];
      this.selectedObstacle = null;
      this.isDraggingRobot = false;
      this.dragOffset = { x: 0, y: 0 };

      // Load initial preset
      this.preset = options.preset || 'obstacles';
      this.loadPreset(this.preset);

      // Apply initial override coordinates if specified
      if (options.startX !== undefined) this.robot.x = options.startX;
      if (options.startY !== undefined) this.robot.y = options.startY;
      if (options.startHeading !== undefined) this.robot.heading = options.startHeading;
      this._updateSensors();

      // Controller hook
      this.boundController = null;

      // Classroom Challenge & Auto-Grader state
      this._wasColliding = false;
      this.challenge = {
        id: null,
        title: 'Free Drive',
        description: '',
        state: 'IDLE',
        checkpoints: [],
        currentCheckpointIndex: 0,
        collisions: 0,
        maxCollisions: 0,
        elapsedSeconds: 0,
        reason: '',
        summaryText: 'Select a classroom mission to activate auto-grading.'
      };
      // Dirty flag to avoid unnecessary redraws when idle
      this.needsRender = true;
      this.onWake = typeof options.onWake === 'function' ? options.onWake : null;

      if (options.challenge) {
        this.startChallenge(options.challenge);
      }
    }

    /**
     * Register a wake callback invoked when motors start or an active challenge begins
     */
    setWakeHandler(handler) {
      this.onWake = typeof handler === 'function' ? handler : null;
    }

    /**
     * Return true if any drive motor (A..D) has non-zero direction and speed
     */
    hasActiveMotion() {
      const r = this.robot;
      if (!r) return false;
      if (r.motors) {
        for (const port of ['A', 'B', 'C', 'D']) {
          const m = r.motors[port];
          if (m && m.dir !== 0 && (m.speed === undefined || m.speed > 0)) {
            return true;
          }
        }
      }
      if (r.leftMotor && r.leftMotor.dir !== 0 && (r.leftMotor.speed === undefined || r.leftMotor.speed > 0)) return true;
      if (r.rightMotor && r.rightMotor.dir !== 0 && (r.rightMotor.speed === undefined || r.rightMotor.speed > 0)) return true;
      return false;
    }

    /**
     * Request a canvas redraw on next frame
     */
    requestRender() {
      this.needsRender = true;
    }

    /**
     * Start a built-in classroom challenge mission and reset the robot to the mission start pose.
     */
    startChallenge(challengeId) {
      const def = CLASSROOM_CHALLENGES[challengeId];
      if (!def) {
        throw new Error(`Unknown arena challenge: ${challengeId}`);
      }
      this.loadPreset(def.preset);
      this.resetRobot(def.startX, def.startY, def.startHeading);
      this._wasColliding = false;
      this.challenge = {
        id: def.id,
        title: def.title,
        description: def.description,
        state: 'ACTIVE',
        checkpoints: def.checkpoints.map(cp => Object.assign({}, cp, { reached: false })),
        currentCheckpointIndex: 0,
        collisions: 0,
        maxCollisions: def.maxCollisions,
        elapsedSeconds: 0,
        reason: '',
        summaryText: `Checkpoints: 0/${def.checkpoints.length} | Collisions: 0 | Time: 0.0s | Status: ACTIVE`
      };
      this.needsRender = true;
      if (typeof this.onWake === 'function') this.onWake();
      return this.getChallengeStatus();
    }

    /**
     * Stop the active classroom challenge and return to Free Drive mode.
     */
    stopChallenge() {
      this._wasColliding = false;
      this.challenge = {
        id: null,
        title: 'Free Drive',
        description: '',
        state: 'IDLE',
        checkpoints: [],
        currentCheckpointIndex: 0,
        collisions: 0,
        maxCollisions: 0,
        elapsedSeconds: 0,
        reason: '',
        summaryText: 'Select a classroom mission to activate auto-grading.'
      };
      this.needsRender = true;
      return this.getChallengeStatus();
    }

    /**
     * Return a read-only status snapshot of the current classroom challenge.
     */
    getChallengeStatus() {
      const c = this.challenge;
      return {
        id: c.id,
        title: c.title,
        description: c.description,
        state: c.state,
        checkpointsReached: c.currentCheckpointIndex,
        checkpointsTotal: c.checkpoints.length,
        collisions: c.collisions,
        maxCollisions: c.maxCollisions,
        elapsedSeconds: c.elapsedSeconds,
        reason: c.reason,
        summaryText: c.summaryText,
        checkpoints: c.checkpoints.map(cp => Object.assign({}, cp))
      };
    }

    _evaluateChallenge(dt, collided) {
      const c = this.challenge;
      if (!c || c.state !== 'ACTIVE') return;

      c.elapsedSeconds = +(c.elapsedSeconds + dt).toFixed(3);
      if (collided && !this._wasColliding) {
        c.collisions += 1;
      }
      this._wasColliding = Boolean(collided);

      if (c.collisions > c.maxCollisions) {
        c.state = 'FAILED';
        c.reason = `Collision limit exceeded (${c.collisions}/${c.maxCollisions})`;
        c.summaryText = `Checkpoints: ${c.currentCheckpointIndex}/${c.checkpoints.length} | Collisions: ${c.collisions} | Time: ${c.elapsedSeconds.toFixed(1)}s | Status: FAILED`;
        return;
      }

      while (c.currentCheckpointIndex < c.checkpoints.length) {
        const cp = c.checkpoints[c.currentCheckpointIndex];
        const dist = Math.hypot(this.robot.x - cp.x, this.robot.y - cp.y);
        const inZone = dist <= cp.radius || (cp.color && this.sensors.color === cp.color && dist <= cp.radius * 1.35);
        if (!inZone) break;

        if (cp.requireStop) {
          const isStopped = Math.abs(this.robot.linearVelocity) < 1.0 && Math.abs(this.robot.angularVelocity) < 0.05;
          if (!isStopped) break;
        }

        cp.reached = true;
        c.currentCheckpointIndex += 1;
      }

      if (c.currentCheckpointIndex >= c.checkpoints.length && c.checkpoints.length > 0) {
        c.state = 'PASSED';
        c.reason = 'All mission checkpoints completed!';
      }

      c.summaryText = `Checkpoints: ${c.currentCheckpointIndex}/${c.checkpoints.length} | Collisions: ${c.collisions} | Time: ${c.elapsedSeconds.toFixed(1)}s | Status: ${c.state}${c.state === 'PASSED' ? ' ★' : ''}`;
    }

    /**
     * Load preset arena layout
     */
    loadPreset(presetName) {
      this.preset = presetName;
      this.obstacles = [];
      this.lineSegments = [];
      this.colorZones = [];
      this.robot.trail = [];
      this.needsRender = true;

      switch (presetName) {
        case 'open':
          this.robot.x = this.widthMm / 2;
          this.robot.y = this.heightMm / 2;
          this.robot.heading = 0;
          break;

        case 'obstacles':
          // Standard classroom obstacle course with draggable blocks (staggered slalom layout)
          this.robot.x = 200.0;
          this.robot.y = this.heightMm / 2;
          this.robot.heading = 0;

          this.obstacles = [
            { id: 'b1', type: 'rect', x: 450, y: 150, width: 80, height: 80, label: 'Block 1', color: '#f59e0b' },
            { id: 'b2', type: 'rect', x: 640, y: 480, width: 90, height: 90, label: 'Block 2', color: '#ef4444' },
            { id: 'b3', type: 'rect', x: 450, y: 520, width: 80, height: 80, label: 'Block 3', color: '#3b82f6' },
            { id: 'c1', type: 'circle', x: 780, y: 200, radius: 45, label: 'Pylon A', color: '#10b981' },
            { id: 'c2', type: 'circle', x: 860, y: 480, radius: 45, label: 'Pylon B', color: '#8b5cf6' }
          ];
          break;

        case 'track':
          // Oval line-following loop: top point (cx=500, cy=350, ry=180 -> optical sensor at forward offset 60mm centers at y=173)
          this.robot.x = 500.0;
          this.robot.y = 173.0;
          this.robot.heading = 0;

          this._generateOvalTrack(500, 350, 320, 180, 32);
          break;

        case 'figure8':
          // Dual-loop Figure-8 line track
          this.robot.x = 500.0;
          this.robot.y = 350.0;
          this.robot.heading = 0;

          this._generateFigure8Track(500, 350, 200, 150, 48);
          break;

        case 'colors':
          // Color tile sorting arena
          this.robot.x = 200.0;
          this.robot.y = this.heightMm / 2;
          this.robot.heading = 0;

          this.colorZones = [
            { id: 'z_red', x: 100, y: 100, width: 250, height: 200, color: 'red', hex: '#ef4444', label: 'RED ZONE' },
            { id: 'z_green', x: 650, y: 100, width: 250, height: 200, color: 'green', hex: '#10b981', label: 'GREEN ZONE' },
            { id: 'z_yellow', x: 100, y: 400, width: 250, height: 200, color: 'yellow', hex: '#eab308', label: 'YELLOW ZONE' },
            { id: 'z_blue', x: 650, y: 400, width: 250, height: 200, color: 'blue', hex: '#3b82f6', label: 'BLUE ZONE' }
          ];
          break;

        default:
          this.loadPreset('open');
          break;
      }

      this._updateSensors();
    }

    _generateOvalTrack(cx, cy, rx, ry, segments) {
      this.lineSegments = [];
      const pts = [];
      for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * 2 * Math.PI;
        pts.push({
          x: cx + rx * Math.cos(angle),
          y: cy + ry * Math.sin(angle)
        });
      }
      for (let i = 0; i < pts.length; i++) {
        const next = pts[(i + 1) % pts.length];
        this.lineSegments.push({ x1: pts[i].x, y1: pts[i].y, x2: next.x, y2: next.y, width: 30 });
      }
    }

    _generateFigure8Track(cx, cy, rx, ry, segments) {
      this.lineSegments = [];
      const pts = [];
      for (let i = 0; i < segments; i++) {
        const t = (i / segments) * 2 * Math.PI;
        pts.push({
          x: cx + rx * Math.sin(t),
          y: cy + ry * Math.sin(t) * Math.cos(t) * 1.5
        });
      }
      for (let i = 0; i < pts.length; i++) {
        const next = pts[(i + 1) % pts.length];
        this.lineSegments.push({ x1: pts[i].x, y1: pts[i].y, x2: next.x, y2: next.y, width: 30 });
      }
    }

    /**
     * Reset robot pose
     */
    resetRobot(x, y, heading = 0) {
      this.robot.x = x !== undefined ? x : 200.0;
      this.robot.y = y !== undefined ? y : this.heightMm / 2;
      this.robot.heading = heading;
      this.robot.linearVelocity = 0;
      this.robot.angularVelocity = 0;
      for (const m of ['A', 'B', 'C', 'D']) {
        this.robot.motors[m] = { dir: 0, speed: 0 };
        this.robot.rotations[m] = 0;
      }
      this.robot.leftMotor = this.robot.motors.A;
      this.robot.rightMotor = this.robot.motors.B;
      this.robot.rotationsA = 0;
      this.robot.rotationsB = 0;
      this.robot.rotationsC = 0;
      this.robot.rotationsD = 0;
      this.robot.trail = [];
      this.needsRender = true;
      this._updateSensors();
    }

    /**
     * Update motor state from host or simulator
     * motorId: 'A'..'D'
     * dir: 'fwd' | 'rev' | 'stop' (or 1=fwd, 2=rev, 0=stop)
     * speed: 0..100
     */
    setMotor(motorId, dir, speed) {
      const port = (motorId || 'A').toUpperCase();
      if (!this.robot.motors[port]) return;

      const normalizedDir = typeof dir === 'string'
        ? (dir === 'fwd' ? 1 : dir === 'rev' ? 2 : 0)
        : (dir === 1 ? 1 : dir === 2 ? 2 : 0);
      const normalizedSpeed = Math.max(0, Math.min(100, Number(speed) || 0));

      const changed = this.robot.motors[port].dir !== normalizedDir || this.robot.motors[port].speed !== normalizedSpeed;
      if (changed) {
        this.needsRender = true;
      }

      this.robot.motors[port] = { dir: normalizedDir, speed: normalizedSpeed };
      if (port === 'A') this.robot.leftMotor = this.robot.motors.A;
      if (port === 'B') this.robot.rightMotor = this.robot.motors.B;

      if (changed && typeof this.onWake === 'function') {
        this.onWake();
      }
    }

    /**
     * Bind arena to MockKnexController instance
     */
    bindToController(controller) {
      this.boundController = controller;
      if (!controller) return;

      // Sync initial sensor readings
      this._syncToController();
    }

    /**
     * Step the physics simulation by delta-time dt (seconds)
     */
    update(dt) {
      if (dt <= 0 || !Number.isFinite(dt)) return;

      // Calculate individual wheel linear speeds (mm/s) for all 4 motors
      const vMmS = {};
      for (const m of ['A', 'B', 'C', 'D']) {
        const motor = this.robot.motors[m];
        const dir = motor.dir === 1 ? 1 : motor.dir === 2 ? -1 : 0;
        const v = dir * (motor.speed / 100.0) * MAX_SPEED_MM_S;
        vMmS[m] = v;

        // Accumulate individual motor rotations
        const deltaMm = v * dt;
        this.robot.rotations[m] += deltaMm / WHEEL_CIRCUMFERENCE_MM;
      }

      this.robot.rotationsA = this.robot.rotations.A;
      this.robot.rotationsB = this.robot.rotations.B;
      this.robot.rotationsC = this.robot.rotations.C;
      this.robot.rotationsD = this.robot.rotations.D;

      // Effective left side: Port A (primary) + Port C (secondary / 4WD)
      let vL = 0;
      if (this.robot.motors.A.dir !== 0 && this.robot.motors.C.dir !== 0) {
        vL = (vMmS.A + vMmS.C) / 2.0;
      } else if (this.robot.motors.A.dir !== 0) {
        vL = vMmS.A;
      } else if (this.robot.motors.C.dir !== 0) {
        vL = vMmS.C;
      }

      // Effective right side: Port B (primary) + Port D (secondary / 4WD)
      let vR = 0;
      if (this.robot.motors.B.dir !== 0 && this.robot.motors.D.dir !== 0) {
        vR = (vMmS.B + vMmS.D) / 2.0;
      } else if (this.robot.motors.B.dir !== 0) {
        vR = vMmS.B;
      } else if (this.robot.motors.D.dir !== 0) {
        vR = vMmS.D;
      }

      // Differential drive kinematics
      const linearV = (vR + vL) / 2.0;
      const angularW = (vR - vL) / TRACK_WIDTH_MM;

      this.robot.linearVelocity = linearV;
      this.robot.angularVelocity = angularW;

      // Compute prospective displacement
      let newHeading = this.robot.heading + angularW * dt;
      // Normalize heading to [-PI, PI]
      while (newHeading > Math.PI) newHeading -= 2 * Math.PI;
      while (newHeading < -Math.PI) newHeading += 2 * Math.PI;

      const avgHeading = this.robot.heading + (angularW * dt) / 2.0;
      let newX = this.robot.x + linearV * Math.cos(avgHeading) * dt;
      let newY = this.robot.y + linearV * Math.sin(avgHeading) * dt;

      // Bounding box collision handling
      const halfL = CHASSIS_LENGTH_MM / 2.0;
      const halfW = CHASSIS_WIDTH_MM / 2.0;
      const chassisRadius = Math.sqrt(halfL * halfL + halfW * halfW);

      let collided = false;

      // Arena walls collision
      const margin = 20.0;
      if (newX - halfL < margin) {
        newX = margin + halfL;
        collided = true;
      } else if (newX + halfL > this.widthMm - margin) {
        newX = this.widthMm - margin - halfL;
        collided = true;
      }

      if (newY - halfW < margin) {
        newY = margin + halfW;
        collided = true;
      } else if (newY + halfW > this.heightMm - margin) {
        newY = this.heightMm - margin - halfW;
        collided = true;
      }

      // Obstacle collision
      for (const obs of this.obstacles) {
        if (obs.type === 'rect') {
          // AABB / OBB proximity check
          const closestX = Math.max(obs.x, Math.min(newX, obs.x + obs.width));
          const closestY = Math.max(obs.y, Math.min(newY, obs.y + obs.height));
          const distX = newX - closestX;
          const distY = newY - closestY;
          const distSq = distX * distX + distY * distY;
          const minSafe = halfW * 0.9;
          if (distSq < minSafe * minSafe) {
            collided = true;
            // Push back
            const dist = Math.sqrt(distSq) || 1;
            const overlap = minSafe - dist;
            newX += (distX / dist) * overlap;
            newY += (distY / dist) * overlap;
          }
        } else if (obs.type === 'circle') {
          const dx = newX - obs.x;
          const dy = newY - obs.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const minSafe = obs.radius + halfW * 0.9;
          if (dist < minSafe) {
            collided = true;
            const overlap = minSafe - dist;
            const factor = dist > 0 ? overlap / dist : 0;
            newX += dx * factor;
            newY += dy * factor;
          }
        }
      }

      // Update bumper states based on forward collision
      this.sensors.bumperLeft = collided && linearV >= 0;
      this.sensors.bumperRight = collided && linearV >= 0;

      // Commit pose
      this.robot.x = newX;
      this.robot.y = newY;
      this.robot.heading = newHeading;

      // Record trail if moved significantly
      if (Math.abs(linearV) > 1 || Math.abs(angularW) > 0.05) {
        const lastPt = this.robot.trail[this.robot.trail.length - 1];
        if (!lastPt || Math.hypot(lastPt.x - newX, lastPt.y - newY) > 8) {
          this.robot.trail.push({ x: newX, y: newY });
          if (this.robot.trail.length > this.robot.maxTrailLength) {
            this.robot.trail.shift();
          }
        }
      }

      if (Math.abs(linearV) > 0.001 || Math.abs(angularW) > 0.001 || this.isDraggingRobot || Boolean(this.selectedObstacle)) {
        this.needsRender = true;
      }
      if (this.challenge && this.challenge.state === 'ACTIVE') {
        this.needsRender = true;
      }

      // Update synthetic sensor raycasting & surface sampling
      this._updateSensors();

      // Evaluate active classroom challenge / auto-grader
      this._evaluateChallenge(dt, collided);

      // Synchronize with bound controller if present
      if (this.boundController) {
        this._syncToController();
      }
    }

    /**
     * Compute raycast distance and optical readings
     */
    _updateSensors() {
      // 1. Ultrasonic Sensor (Front Bumper Raycast)
      const halfL = CHASSIS_LENGTH_MM / 2.0;
      const sensorX = this.robot.x + halfL * Math.cos(this.robot.heading);
      const sensorY = this.robot.y + halfL * Math.sin(this.robot.heading);

      // Perform cone raycasting (3 rays: center, -12 deg, +12 deg)
      let minDistanceMm = MAX_ULTRASONIC_RANGE_MM;
      const rayAngles = [
        this.robot.heading,
        this.robot.heading - 0.2, // ~11.5 deg
        this.robot.heading + 0.2
      ];

      for (const angle of rayAngles) {
        const dist = this._raycastDistance(sensorX, sensorY, angle, MAX_ULTRASONIC_RANGE_MM);
        if (dist < minDistanceMm) {
          minDistanceMm = dist;
        }
      }

      this.sensors.ultrasonicMm = Math.max(30.0, Math.min(MAX_ULTRASONIC_RANGE_MM, minDistanceMm));

      // 2. Optical Reflectance & Color Sensor (Mounted under front chassis)
      const opticalOffset = halfL * 0.75;
      const spotSpacing = 12.0; // mm between left and right optical spots
      const forwardX = this.robot.x + opticalOffset * Math.cos(this.robot.heading);
      const forwardY = this.robot.y + opticalOffset * Math.sin(this.robot.heading);

      const normX = -Math.sin(this.robot.heading);
      const normY = Math.cos(this.robot.heading);

      const leftSpotX = forwardX + normX * spotSpacing;
      const leftSpotY = forwardY + normY * spotSpacing;

      const rightSpotX = forwardX - normX * spotSpacing;
      const rightSpotY = forwardY - normY * spotSpacing;

      // Sample floor reflection (line = dark ~200, floor = light ~820)
      const leftOverLine = this._isOverLine(leftSpotX, leftSpotY);
      const rightOverLine = this._isOverLine(rightSpotX, rightSpotY);

      this.sensors.light1 = leftOverLine ? 210 : 820;
      this.sensors.light2 = rightOverLine ? 210 : 820;
      this.sensors.lightDiff = this.sensors.light1 - this.sensors.light2;

      // Sample floor color zone
      this.sensors.color = this._sampleColorZone(forwardX, forwardY);
    }

    /**
     * Raycast against walls and obstacles
     */
    _raycastDistance(originX, originY, angle, maxDist) {
      let closest = maxDist;
      const dirX = Math.cos(angle);
      const dirY = Math.sin(angle);

      // Wall lines
      const walls = [
        { x1: 20, y1: 20, x2: this.widthMm - 20, y2: 20 },
        { x1: this.widthMm - 20, y1: 20, x2: this.widthMm - 20, y2: this.heightMm - 20 },
        { x1: this.widthMm - 20, y1: this.heightMm - 20, x2: 20, y2: this.heightMm - 20 },
        { x1: 20, y1: this.heightMm - 20, x2: 20, y2: 20 }
      ];

      for (const w of walls) {
        const hit = this._lineIntersection(originX, originY, originX + dirX * maxDist, originY + dirY * maxDist, w.x1, w.y1, w.x2, w.y2);
        if (hit !== null && hit < closest) closest = hit;
      }

      // Obstacles
      for (const obs of this.obstacles) {
        if (obs.type === 'rect') {
          const rectLines = [
            { x1: obs.x, y1: obs.y, x2: obs.x + obs.width, y2: obs.y },
            { x1: obs.x + obs.width, y1: obs.y, x2: obs.x + obs.width, y2: obs.y + obs.height },
            { x1: obs.x + obs.width, y1: obs.y + obs.height, x2: obs.x, y2: obs.y + obs.height },
            { x1: obs.x, y1: obs.y + obs.height, x2: obs.x, y2: obs.y }
          ];
          for (const rl of rectLines) {
            const hit = this._lineIntersection(originX, originY, originX + dirX * maxDist, originY + dirY * maxDist, rl.x1, rl.y1, rl.x2, rl.y2);
            if (hit !== null && hit < closest) closest = hit;
          }
        } else if (obs.type === 'circle') {
          // Ray-circle intersection
          const ocX = originX - obs.x;
          const ocY = originY - obs.y;
          const b = 2 * (ocX * dirX + ocY * dirY);
          const c = ocX * ocX + ocY * ocY - obs.radius * obs.radius;
          const disc = b * b - 4 * c;
          if (disc >= 0) {
            const sqrtDisc = Math.sqrt(disc);
            const t1 = (-b - sqrtDisc) / 2;
            const t2 = (-b + sqrtDisc) / 2;
            if (t1 > 0 && t1 < closest) closest = t1;
            else if (t2 > 0 && t2 < closest) closest = t2;
          }
        }
      }

      return closest;
    }

    _lineIntersection(x1, y1, x2, y2, x3, y3, x4, y4) {
      const denom = (y4 - y3) * (x2 - x1) - (x4 - x3) * (y2 - y1);
      if (Math.abs(denom) < 1e-6) return null; // parallel

      const ua = ((x4 - x3) * (y1 - y3) - (y4 - y3) * (x1 - x3)) / denom;
      const ub = ((x2 - x1) * (y1 - y3) - (y2 - y1) * (x1 - x3)) / denom;

      if (ua >= 0 && ua <= 1 && ub >= 0 && ub <= 1) {
        return ua * Math.hypot(x2 - x1, y2 - y1);
      }
      return null;
    }

    _isOverLine(px, py) {
      for (const seg of this.lineSegments) {
        // Distance from point to line segment
        const l2 = (seg.x2 - seg.x1) * (seg.x2 - seg.x1) + (seg.y2 - seg.y1) * (seg.y2 - seg.y1);
        if (l2 === 0) continue;
        let t = ((px - seg.x1) * (seg.x2 - seg.x1) + (py - seg.y1) * (seg.y2 - seg.y1)) / l2;
        t = Math.max(0, Math.min(1, t));
        const projX = seg.x1 + t * (seg.x2 - seg.x1);
        const projY = seg.y1 + t * (seg.y2 - seg.y1);
        const dist = Math.hypot(px - projX, py - projY);
        if (dist <= seg.width / 2.0) {
          return true;
        }
      }
      return false;
    }

    _sampleColorZone(px, py) {
      for (const zone of this.colorZones) {
        if (px >= zone.x && px <= zone.x + zone.width &&
            py >= zone.y && py <= zone.y + zone.height) {
          return zone.color;
        }
      }
      return 'white';
    }

    /**
     * Synchronize virtual sensor readings to MockKnexController
     */
    _syncToController() {
      if (!this.boundController) return;

      // Update ultrasonic distance
      const distanceCm = +(this.sensors.ultrasonicMm / 10.0).toFixed(1);
      this.boundController.sensors.ultrasonicCm = distanceCm;
      this.boundController.ultrasonicMotionEnabled = false; // Arena controls physics

      // Update push-button bumpers (active-low push-button in hardware)
      this.boundController.sensors.btn1 = this.sensors.bumperLeft;
      this.boundController.sensors.btn2 = this.sensors.bumperRight;

      // Update light value
      this.boundController.sensors.lightValue = Math.round((this.sensors.light1 + this.sensors.light2) / 2);
    }

    /**
     * Render the arena onto an HTML5 Canvas
     */
    render(canvas, ctx) {
      if (!canvas || !ctx) return;

      const scaleX = canvas.width / this.widthMm;
      const scaleY = canvas.height / this.heightMm;

      ctx.save();
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // 1. Background Grid & Outer Boundary
      ctx.fillStyle = '#070d18';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Draw faint metric coordinate grid (100 mm intervals)
      ctx.strokeStyle = '#0e1c31';
      ctx.lineWidth = 1;
      for (let x = 100; x < this.widthMm; x += 100) {
        ctx.beginPath();
        ctx.moveTo(x * scaleX, 0);
        ctx.lineTo(x * scaleX, canvas.height);
        ctx.stroke();
      }
      for (let y = 100; y < this.heightMm; y += 100) {
        ctx.beginPath();
        ctx.moveTo(0, y * scaleY);
        ctx.lineTo(canvas.width, y * scaleY);
        ctx.stroke();
      }

      // Outer Arena Boundary Wall
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 3;
      ctx.strokeRect(20 * scaleX, 20 * scaleY, (this.widthMm - 40) * scaleX, (this.heightMm - 40) * scaleY);

      // 2. Color Zones
      for (const zone of this.colorZones) {
        ctx.fillStyle = zone.hex + '22'; // 13% opacity tint
        ctx.fillRect(zone.x * scaleX, zone.y * scaleY, zone.width * scaleX, zone.height * scaleY);
        ctx.strokeStyle = zone.hex + '88';
        ctx.lineWidth = 2;
        ctx.strokeRect(zone.x * scaleX, zone.y * scaleY, zone.width * scaleX, zone.height * scaleY);

        ctx.fillStyle = zone.hex;
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText(zone.label, (zone.x + 8) * scaleX, (zone.y + 16) * scaleY);
      }

      // 3. Line Track Segments
      for (const seg of this.lineSegments) {
        ctx.strokeStyle = '#020617';
        ctx.lineWidth = seg.width * scaleX;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(seg.x1 * scaleX, seg.y1 * scaleY);
        ctx.lineTo(seg.x2 * scaleX, seg.y2 * scaleY);
        ctx.stroke();

        // High-contrast border for line
        ctx.strokeStyle = '#38bdf822';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // 4. Robot Trail
      if (this.robot.trail.length > 1) {
        ctx.strokeStyle = '#38bdf855';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < this.robot.trail.length; i++) {
          const pt = this.robot.trail[i];
          if (i === 0) ctx.moveTo(pt.x * scaleX, pt.y * scaleY);
          else ctx.lineTo(pt.x * scaleX, pt.y * scaleY);
        }
        ctx.stroke();
      }

      // 5. Obstacles
      for (const obs of this.obstacles) {
        if (obs.type === 'rect') {
          ctx.fillStyle = obs.color + '33';
          ctx.fillRect(obs.x * scaleX, obs.y * scaleY, obs.width * scaleX, obs.height * scaleY);
          ctx.strokeStyle = obs === this.selectedObstacle ? '#f59e0b' : obs.color;
          ctx.lineWidth = obs === this.selectedObstacle ? 3 : 2;
          ctx.strokeRect(obs.x * scaleX, obs.y * scaleY, obs.width * scaleX, obs.height * scaleY);

          ctx.fillStyle = obs.color;
          ctx.font = 'bold 9px "JetBrains Mono", monospace';
          ctx.fillText(obs.label || 'Block', (obs.x + 6) * scaleX, (obs.y + 16) * scaleY);
        } else if (obs.type === 'circle') {
          ctx.fillStyle = obs.color + '33';
          ctx.beginPath();
          ctx.arc(obs.x * scaleX, obs.y * scaleY, obs.radius * scaleX, 0, 2 * Math.PI);
          ctx.fill();
          ctx.strokeStyle = obs === this.selectedObstacle ? '#f59e0b' : obs.color;
          ctx.lineWidth = obs === this.selectedObstacle ? 3 : 2;
          ctx.stroke();

          ctx.fillStyle = obs.color;
          ctx.font = 'bold 9px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(obs.label || 'Pylon', obs.x * scaleX, (obs.y + 3) * scaleY);
          ctx.textAlign = 'left';
        }
      }

      // 5b. Classroom Challenge Checkpoints & Goal Rings
      if (this.challenge && this.challenge.state !== 'IDLE') {
        for (let i = 0; i < this.challenge.checkpoints.length; i++) {
          const cp = this.challenge.checkpoints[i];
          const isCurrent = i === this.challenge.currentCheckpointIndex && this.challenge.state === 'ACTIVE';
          const strokeColor = cp.reached ? '#10b981' : isCurrent ? '#f59e0b' : '#64748b';
          ctx.fillStyle = strokeColor + '22';
          ctx.beginPath();
          ctx.arc(cp.x * scaleX, cp.y * scaleY, cp.radius * scaleX, 0, 2 * Math.PI);
          ctx.fill();
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = isCurrent ? 2.5 : 1.5;
          ctx.stroke();

          ctx.fillStyle = strokeColor;
          ctx.font = 'bold 9px "JetBrains Mono", monospace';
          ctx.fillText(cp.label || `CP ${i + 1}`, (cp.x - 24) * scaleX, (cp.y + 3) * scaleY);
        }
      }

      // 6. Ultrasonic Sensor Raycast Visualization
      const halfL = CHASSIS_LENGTH_MM / 2.0;
      const sensorX = this.robot.x + halfL * Math.cos(this.robot.heading);
      const sensorY = this.robot.y + halfL * Math.sin(this.robot.heading);

      const targetX = sensorX + this.sensors.ultrasonicMm * Math.cos(this.robot.heading);
      const targetY = sensorY + this.sensors.ultrasonicMm * Math.sin(this.robot.heading);

      // Sonar cone
      ctx.fillStyle = '#06b6d418'; // faint cyan cone
      ctx.beginPath();
      ctx.moveTo(sensorX * scaleX, sensorY * scaleY);
      const coneLeftX = sensorX + this.sensors.ultrasonicMm * Math.cos(this.robot.heading - 0.2);
      const coneLeftY = sensorY + this.sensors.ultrasonicMm * Math.sin(this.robot.heading - 0.2);
      const coneRightX = sensorX + this.sensors.ultrasonicMm * Math.cos(this.robot.heading + 0.2);
      const coneRightY = sensorY + this.sensors.ultrasonicMm * Math.sin(this.robot.heading + 0.2);
      ctx.lineTo(coneLeftX * scaleX, coneLeftY * scaleY);
      ctx.lineTo(coneRightX * scaleX, coneRightY * scaleY);
      ctx.closePath();
      ctx.fill();

      // Center distance beam
      ctx.strokeStyle = this.sensors.ultrasonicMm < 200 ? '#ef4444' : '#06b6d4';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(sensorX * scaleX, sensorY * scaleY);
      ctx.lineTo(targetX * scaleX, targetY * scaleY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Beam target point & Distance Badge
      ctx.fillStyle = this.sensors.ultrasonicMm < 200 ? '#ef4444' : '#06b6d4';
      ctx.beginPath();
      ctx.arc(targetX * scaleX, targetY * scaleY, 4, 0, 2 * Math.PI);
      ctx.fill();

      // 7. Render Robot Chassis
      ctx.save();
      ctx.translate(this.robot.x * scaleX, this.robot.y * scaleY);
      ctx.rotate(this.robot.heading);

      const chassisW = (CHASSIS_WIDTH_MM * scaleX);
      const chassisL = (CHASSIS_LENGTH_MM * scaleY);

      // Wheels (A = Front Left, C = Rear Left, B = Front Right, D = Rear Right)
      const wheelL = 36 * scaleY;
      const wheelW = 12 * scaleX;
      const frontOffset = chassisL / 4;
      const rearOffset = -chassisL / 4;

      // Front Left wheel (Motor A)
      ctx.fillStyle = this.robot.motors.A.dir !== 0 ? '#10b981' : '#334155';
      ctx.fillRect(frontOffset - wheelL / 2, -chassisW / 2 - wheelW + 4, wheelL, wheelW);
      ctx.strokeStyle = '#64748b';
      ctx.strokeRect(frontOffset - wheelL / 2, -chassisW / 2 - wheelW + 4, wheelL, wheelW);

      // Rear Left wheel (Motor C)
      ctx.fillStyle = this.robot.motors.C.dir !== 0 ? '#10b981' : '#334155';
      ctx.fillRect(rearOffset - wheelL / 2, -chassisW / 2 - wheelW + 4, wheelL, wheelW);
      ctx.strokeStyle = '#64748b';
      ctx.strokeRect(rearOffset - wheelL / 2, -chassisW / 2 - wheelW + 4, wheelL, wheelW);

      // Front Right wheel (Motor B)
      ctx.fillStyle = this.robot.motors.B.dir !== 0 ? '#10b981' : '#334155';
      ctx.fillRect(frontOffset - wheelL / 2, chassisW / 2 - 4, wheelL, wheelW);
      ctx.strokeStyle = '#64748b';
      ctx.strokeRect(frontOffset - wheelL / 2, chassisW / 2 - 4, wheelL, wheelW);

      // Rear Right wheel (Motor D)
      ctx.fillStyle = this.robot.motors.D.dir !== 0 ? '#10b981' : '#334155';
      ctx.fillRect(rearOffset - wheelL / 2, chassisW / 2 - 4, wheelL, wheelW);
      ctx.strokeStyle = '#64748b';
      ctx.strokeRect(rearOffset - wheelL / 2, chassisW / 2 - 4, wheelL, wheelW);

      // Chassis Main Body
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(-chassisL / 2, -chassisW / 2, chassisL, chassisW, 8);
      } else {
        ctx.rect(-chassisL / 2, -chassisW / 2, chassisL, chassisW);
      }
      ctx.fill();
      ctx.strokeStyle = this.sensors.bumperLeft || this.sensors.bumperRight ? '#ef4444' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Front bumper highlight
      ctx.fillStyle = this.sensors.bumperLeft || this.sensors.bumperRight ? '#ef4444' : '#1e293b';
      ctx.fillRect(chassisL / 2 - 8, -chassisW / 2 + 6, 8, chassisW - 12);

      // Ultrasonic transducer "eyes" on front
      ctx.fillStyle = '#06b6d4';
      ctx.beginPath();
      ctx.arc(chassisL / 2 - 2, -14, 5, 0, 2 * Math.PI);
      ctx.arc(chassisL / 2 - 2, 14, 5, 0, 2 * Math.PI);
      ctx.fill();

      // Optical sensor spots on underside (front center)
      ctx.fillStyle = this.sensors.light1 < 400 ? '#f59e0b' : '#334155';
      ctx.beginPath();
      ctx.arc(chassisL / 4, -8, 3, 0, 2 * Math.PI);
      ctx.fill();

      ctx.fillStyle = this.sensors.light2 < 400 ? '#f59e0b' : '#334155';
      ctx.beginPath();
      ctx.arc(chassisL / 4, 8, 3, 0, 2 * Math.PI);
      ctx.fill();

      // Center K'NEX Logo / Direction Chevron
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(chassisL / 6, 0);
      ctx.lineTo(-chassisL / 6, -10);
      ctx.lineTo(-chassisL / 12, 0);
      ctx.lineTo(-chassisL / 6, 10);
      ctx.closePath();
      ctx.fill();

      ctx.restore();

      // 8. On-Screen HUD Overlay (Distance, Coordinates, Rotations)
      ctx.fillStyle = '#020617bb';
      ctx.fillRect(10, canvas.height - 30, canvas.width - 20, 24);
      ctx.strokeStyle = '#1e293b';
      ctx.strokeRect(10, canvas.height - 30, canvas.width - 20, 24);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px "JetBrains Mono", monospace';
      const distCm = (this.sensors.ultrasonicMm / 10).toFixed(1);
      const poseStr = `POS: (${Math.round(this.robot.x)}, ${Math.round(this.robot.y)}) θ: ${(this.robot.heading * 180 / Math.PI).toFixed(0)}°`;
      const distStr = `DIST: ${distCm}cm`;
      const lightStr = `OPTICAL: L=${this.sensors.light1} R=${this.sensors.light2} (Δ=${this.sensors.lightDiff})`;
      const rotStr = `ROTS: A=${this.robot.rotations.A.toFixed(1)} B=${this.robot.rotations.B.toFixed(1)} C=${this.robot.rotations.C.toFixed(1)} D=${this.robot.rotations.D.toFixed(1)}`;

      ctx.fillText(`${poseStr} | ${distStr} | ${lightStr} | ${rotStr}`, 18, canvas.height - 14);

      this.needsRender = false;
      ctx.restore();
    }

    /**
     * Mouse & Touch Dragging Support
     */
    handlePointerDown(canvasX, canvasY, canvasWidth, canvasHeight) {
      const worldX = (canvasX / canvasWidth) * this.widthMm;
      const worldY = (canvasY / canvasHeight) * this.heightMm;

      // Check if clicked robot
      const distToRobot = Math.hypot(worldX - this.robot.x, worldY - this.robot.y);
      if (distToRobot < CHASSIS_WIDTH_MM / 1.5) {
        this.isDraggingRobot = true;
        this.dragOffset = { x: worldX - this.robot.x, y: worldY - this.robot.y };
        this.needsRender = true;
        return { target: 'robot' };
      }

      // Check if clicked an obstacle
      for (let i = this.obstacles.length - 1; i >= 0; i--) {
        const obs = this.obstacles[i];
        if (obs.type === 'rect') {
          if (worldX >= obs.x && worldX <= obs.x + obs.width &&
              worldY >= obs.y && worldY <= obs.y + obs.height) {
            this.selectedObstacle = obs;
            this.dragOffset = { x: worldX - obs.x, y: worldY - obs.y };
            this.needsRender = true;
            return { target: 'obstacle', obstacle: obs };
          }
        } else if (obs.type === 'circle') {
          if (Math.hypot(worldX - obs.x, worldY - obs.y) <= obs.radius) {
            this.selectedObstacle = obs;
            this.dragOffset = { x: worldX - obs.x, y: worldY - obs.y };
            this.needsRender = true;
            return { target: 'obstacle', obstacle: obs };
          }
        }
      }

      this.selectedObstacle = null;
      return null;
    }

    handlePointerMove(canvasX, canvasY, canvasWidth, canvasHeight) {
      const worldX = (canvasX / canvasWidth) * this.widthMm;
      const worldY = (canvasY / canvasHeight) * this.heightMm;

      if (this.isDraggingRobot) {
        this.robot.x = Math.max(80, Math.min(this.widthMm - 80, worldX - this.dragOffset.x));
        this.robot.y = Math.max(80, Math.min(this.heightMm - 80, worldY - this.dragOffset.y));
        this._updateSensors();
        if (this.boundController) this._syncToController();
        this.needsRender = true;
        return true;
      }

      if (this.selectedObstacle) {
        if (this.selectedObstacle.type === 'rect') {
          this.selectedObstacle.x = Math.max(20, Math.min(this.widthMm - this.selectedObstacle.width - 20, worldX - this.dragOffset.x));
          this.selectedObstacle.y = Math.max(20, Math.min(this.heightMm - this.selectedObstacle.height - 20, worldY - this.dragOffset.y));
        } else if (this.selectedObstacle.type === 'circle') {
          this.selectedObstacle.x = Math.max(this.selectedObstacle.radius + 20, Math.min(this.widthMm - this.selectedObstacle.radius - 20, worldX - this.dragOffset.x));
          this.selectedObstacle.y = Math.max(this.selectedObstacle.radius + 20, Math.min(this.heightMm - this.selectedObstacle.radius - 20, worldY - this.dragOffset.y));
        }
        this._updateSensors();
        if (this.boundController) this._syncToController();
        this.needsRender = true;
        return true;
      }

      return false;
    }

    handlePointerUp() {
      if (this.isDraggingRobot || this.selectedObstacle) {
        this.needsRender = true;
      }
      this.isDraggingRobot = false;
      this.selectedObstacle = null;
    }
  }

  return KnexVirtualArena;
});
