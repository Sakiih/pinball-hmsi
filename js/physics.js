export const TABLE_WIDTH = 480;
export const TABLE_HEIGHT = 800;
export const PLAYFIELD_CX = 218;
export const BALL_RADIUS = 11;
export const MAX_BALL_SPEED = 24;

const SUBSTEPS = 3;
const SHOOTER_X = 440;
const SHOOTER_Y = 725;
const PLUNGER_TOP_REST = 746;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function triangleCentroid(verts) {
  return {
    x: (verts[0].x + verts[1].x + verts[2].x) / 3,
    y: (verts[0].y + verts[1].y + verts[2].y) / 3
  };
}

function makeAngledWall(Bodies, x1, y1, x2, y2, thickness, options = {}) {
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const length = Math.hypot(x2 - x1, y2 - y1);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  return Bodies.rectangle(cx, cy, length, thickness, {
    isStatic: true,
    angle,
    restitution: 0.45,
    friction: 0.01,
    frictionStatic: 0,
    ...options
  });
}

/**
 * Wraps Matter.js world setup, substepped simulation, flipper kinematics,
 * plunger charging, one-way shooter gate, and collision event dispatch.
 */
export class PinballPhysics {
  constructor(callbacks = {}) {
    const Matter = window.Matter;
    if (!Matter) {
      throw new Error('Matter.js belum dimuat.');
    }

    this.Matter = Matter;
    this.callbacks = callbacks;

    this.engine = Matter.Engine.create({
      gravity: { x: 0, y: 1.15, scale: 0.001 },
      positionIterations: 10,
      velocityIterations: 8
    });

    this.world = this.engine.world;
    this.staticBodies = [];
    this.bumpers = [];
    this.slingshots = [];
    this.rollovers = [];
    this.rolloverDividers = [];
    this.deflectors = [];
    this.flippers = [];

    this.ball = null;
    this.ballInShooter = true;
    this.plungerCharging = false;
    this.plungerCharge = 0;
    this.stuckTimerMs = 0;
    this.drainTriggered = false;

    this.#buildTable();
    this.#spawnBall();
    this.#bindCollisions();
  }

  #buildTable() {
    const { Bodies, Composite } = this.Matter;
    const wallOpts = {
      isStatic: true,
      restitution: 0.42,
      friction: 0.005,
      frictionStatic: 0
    };

    // Outer left & right walls
    const leftWall = Bodies.rectangle(12, 427, 24, 398, { ...wallOpts, label: 'wall-left' });
    const rightWall = Bodies.rectangle(468, 508, 24, 560, { ...wallOpts, label: 'wall-right' });

    // Plunger lane divider + rounded cap to avoid flat top dead spot
    const dividerWall = Bodies.rectangle(418, 496, 12, 584, { ...wallOpts, label: 'wall-divider' });
    const dividerCap = Bodies.circle(418, 204, 6, { ...wallOpts, label: 'wall-divider-cap' });

    // Top curved arch (28 overlapping segments from right wall x=456 to left wall x=24)
    const archSegments = [];
    const archCx = 240;
    const archCy = 228;
    const archCenterR = 228;
    const archThickness = 24;
    const steps = 28;
    const segLen = (Math.PI * archCenterR) / steps + 8;

    for (let i = 0; i < steps; i++) {
      const a0 = -(i / steps) * Math.PI;
      const a1 = -((i + 1) / steps) * Math.PI;
      const mid = (a0 + a1) / 2;
      const sx = archCx + Math.cos(mid) * archCenterR;
      const sy = archCy + Math.sin(mid) * archCenterR;
      archSegments.push(
        Bodies.rectangle(sx, sy, segLen, archThickness, {
          ...wallOpts,
          angle: mid + Math.PI / 2,
          friction: 0.002,
          restitution: 0.35,
          label: 'wall-arch'
        })
      );
    }

    // One-way gate across shooter exit (sensor while ball is launching)
    this.oneWayGate = makeAngledWall(Bodies, 418, 204, 452, 182, 6, {
      isSensor: true,
      restitution: 0.55,
      label: 'one-way-gate'
    });

    // Plunger floor block inside right shooter lane
    this.plungerBase = Bodies.rectangle(440, 758, 36, 24, {
      ...wallOpts,
      restitution: 0.25,
      label: 'plunger-base'
    });

    // Sloped lower aprons (32 deg funnel to flippers, thick to prevent tunneling)
    const leftApron = makeAngledWall(Bodies, 18, 632, 126, 700, 28, {
      ...wallOpts,
      restitution: 0.3,
      label: 'apron-left'
    });
    const rightApron = makeAngledWall(Bodies, 418, 632, 310, 700, 28, {
      ...wallOpts,
      restitution: 0.3,
      label: 'apron-right'
    });

    // Side triangular deflectors to eliminate vertical wall hugging
    const leftDeflectorVerts = [
      { x: 24, y: 315 },
      { x: 42, y: 355 },
      { x: 24, y: 395 }
    ];
    const rightDeflectorVerts = [
      { x: 412, y: 315 },
      { x: 412, y: 395 },
      { x: 394, y: 355 }
    ];
    const leftDefC = triangleCentroid(leftDeflectorVerts);
    const rightDefC = triangleCentroid(rightDeflectorVerts);
    const leftDeflector = Bodies.fromVertices(leftDefC.x, leftDefC.y, [leftDeflectorVerts], {
      ...wallOpts,
      restitution: 0.65,
      label: 'deflector-left'
    });
    const rightDeflector = Bodies.fromVertices(rightDefC.x, rightDefC.y, [rightDeflectorVerts], {
      ...wallOpts,
      restitution: 0.65,
      label: 'deflector-right'
    });
    this.deflectors.push(leftDeflector, rightDeflector);

    // 3 Rollover lanes at top center
    const dividerXs = [138, 191, 245, 298];
    dividerXs.forEach((dx, idx) => {
      const bar = Bodies.rectangle(dx, 118, 10, 40, { ...wallOpts, label: `lane-wall-${idx}` });
      const topCap = Bodies.circle(dx, 98, 5, { ...wallOpts, label: `lane-cap-top-${idx}` });
      const botCap = Bodies.circle(dx, 138, 5, { ...wallOpts, label: `lane-cap-bot-${idx}` });
      this.rolloverDividers.push(bar, topCap, botCap);
    });

    const laneXs = [164.5, 218, 271.5];
    laneXs.forEach((lx, index) => {
      const sensor = Bodies.circle(lx, 118, 12, {
        isStatic: true,
        isSensor: true,
        label: `rollover-${index}`
      });
      this.rollovers.push({
        id: index,
        x: lx,
        y: 118,
        r: 12,
        lit: false,
        flash: 0,
        body: sensor
      });
    });

    // 4 Main Bumpers in upper-middle zone
    const bumperSpecs = [
      { x: 218, y: 208, r: 21 },
      { x: 142, y: 260, r: 23 },
      { x: 294, y: 260, r: 23 },
      { x: 218, y: 314, r: 23 }
    ];
    bumperSpecs.forEach((spec, index) => {
      const body = Bodies.circle(spec.x, spec.y, spec.r, {
        isStatic: true,
        restitution: 1.0,
        friction: 0,
        label: `bumper-${index}`
      });
      this.bumpers.push({
        id: index,
        x: spec.x,
        y: spec.y,
        r: spec.r,
        pulse: 0,
        body
      });
    });

    // 2 Triangular Slingshots above flippers
    const slingSpecs = [
      {
        id: 'left',
        label: 'slingshot-left',
        verts: [
          { x: 72, y: 538 },
          { x: 130, y: 646 },
          { x: 72, y: 616 }
        ],
        kickNormal: { x: 0.88, y: -0.47 }
      },
      {
        id: 'right',
        label: 'slingshot-right',
        verts: [
          { x: 364, y: 538 },
          { x: 364, y: 616 },
          { x: 306, y: 646 }
        ],
        kickNormal: { x: -0.88, y: -0.47 }
      }
    ];
    slingSpecs.forEach((spec) => {
      const c = triangleCentroid(spec.verts);
      const body = Bodies.fromVertices(c.x, c.y, [spec.verts], {
        isStatic: true,
        restitution: 0.9,
        friction: 0,
        label: spec.label
      });
      this.slingshots.push({
        id: spec.id,
        pulse: 0,
        kickNormal: spec.kickNormal,
        body
      });
    });

    // 2 Kinematic Flippers
    const flipperSpecs = [
      {
        side: 'left',
        pivotX: 132,
        pivotY: 692,
        armOffset: 31,
        restAngle: 0.49,
        upAngle: -0.49
      },
      {
        side: 'right',
        pivotX: 304,
        pivotY: 692,
        armOffset: -31,
        restAngle: -0.49,
        upAngle: 0.49
      }
    ];
    flipperSpecs.forEach((spec) => {
      const body = Bodies.rectangle(spec.pivotX + spec.armOffset, spec.pivotY, 78, 16, {
        isStatic: true,
        chamfer: { radius: 8 },
        restitution: 0.35,
        friction: 0.02,
        label: `flipper-${spec.side}`
      });
      const flipper = {
        ...spec,
        angle: spec.restAngle,
        prevAngle: spec.restAngle,
        pressed: false,
        rising: false,
        body
      };
      this.#syncFlipperBody(flipper, 1);
      this.flippers.push(flipper);
    });

    this.staticBodies = [
      leftWall,
      rightWall,
      dividerWall,
      dividerCap,
      ...archSegments,
      this.oneWayGate,
      this.plungerBase,
      leftApron,
      rightApron,
      ...this.deflectors,
      ...this.rolloverDividers
    ];

    Composite.add(this.world, [
      ...this.staticBodies,
      ...this.rollovers.map((r) => r.body),
      ...this.bumpers.map((b) => b.body),
      ...this.slingshots.map((s) => s.body),
      ...this.flippers.map((f) => f.body)
    ]);
  }

  #spawnBall() {
    const { Bodies, Composite } = this.Matter;
    if (this.ball) {
      Composite.remove(this.world, this.ball);
    }
    this.ball = Bodies.circle(SHOOTER_X, SHOOTER_Y, BALL_RADIUS, {
      density: 0.0028,
      restitution: 0.48,
      friction: 0.004,
      frictionAir: 0.0012,
      frictionStatic: 0,
      slop: 0.01,
      label: 'pinball'
    });
    this.ballInShooter = true;
    this.drainTriggered = false;
    this.stuckTimerMs = 0;
    this.oneWayGate.isSensor = true;
    Composite.add(this.world, this.ball);
  }

  resetBallToShooter() {
    const { Body } = this.Matter;
    Body.setPosition(this.ball, { x: SHOOTER_X, y: SHOOTER_Y });
    Body.setVelocity(this.ball, { x: 0, y: 0 });
    Body.setAngularVelocity(this.ball, 0);
    this.ballInShooter = true;
    this.drainTriggered = false;
    this.stuckTimerMs = 0;
    this.plungerCharging = false;
    this.plungerCharge = 0;
    this.oneWayGate.isSensor = true;
  }

  resetRollovers() {
    this.rollovers.forEach((lane) => {
      lane.lit = false;
      lane.flash = 1;
    });
  }

  resetTableState() {
    this.bumpers.forEach((b) => {
      b.pulse = 0;
    });
    this.slingshots.forEach((s) => {
      s.pulse = 0;
    });
    this.rollovers.forEach((r) => {
      r.lit = false;
      r.flash = 0;
    });
    this.flippers.forEach((f) => {
      f.pressed = false;
      f.angle = f.restAngle;
      f.prevAngle = f.restAngle;
      this.#syncFlipperBody(f, 1);
    });
    this.resetBallToShooter();
  }

  setFlipper(side, isPressed) {
    const target = this.flippers.find((f) => f.side === side);
    if (!target) {
      return false;
    }
    const changed = target.pressed !== Boolean(isPressed);
    target.pressed = Boolean(isPressed);
    return changed && target.pressed;
  }

  setPlungerCharging(isCharging) {
    this.plungerCharging = Boolean(isCharging);
  }

  isBallInShooterZone() {
    if (!this.ball) {
      return false;
    }
    return this.ball.position.x > 418 && this.ball.position.y > 670;
  }

  releasePlunger() {
    const power = this.plungerCharge;
    this.plungerCharging = false;
    this.plungerCharge = 0;

    if (!this.ball || !this.isBallInShooterZone() || power < 0.04) {
      return 0;
    }

    const { Body } = this.Matter;
    const launchSpeed = 13.5 + power * 10.2;
    const jitter = (Math.random() - 0.5) * 0.35;
    Body.setVelocity(this.ball, { x: jitter, y: -launchSpeed });
    return power;
  }

  #syncFlipperBody(flipper, subDt) {
    const { Body } = this.Matter;
    const cx = flipper.pivotX + Math.cos(flipper.angle) * flipper.armOffset;
    const cy = flipper.pivotY + Math.sin(flipper.angle) * flipper.armOffset;
    const dAngle = flipper.angle - flipper.prevAngle;
    const prevCx = flipper.pivotX + Math.cos(flipper.prevAngle) * flipper.armOffset;
    const prevCy = flipper.pivotY + Math.sin(flipper.prevAngle) * flipper.armOffset;
    const invSteps = subDt > 0 ? 16.666 / subDt : 1;

    Body.setPosition(flipper.body, { x: cx, y: cy });
    Body.setAngle(flipper.body, flipper.angle);
    Body.setVelocity(flipper.body, {
      x: (cx - prevCx) * invSteps,
      y: (cy - prevCy) * invSteps
    });
    Body.setAngularVelocity(flipper.body, dAngle * invSteps);
  }

  #bindCollisions() {
    const { Events, Body } = this.Matter;
    Events.on(this.engine, 'collisionStart', (event) => {
      for (const pair of event.pairs) {
        const { bodyA, bodyB } = pair;
        const other = bodyA === this.ball ? bodyB : bodyB === this.ball ? bodyA : null;
        if (!other || !other.label) {
          continue;
        }

        if (other.label.startsWith('bumper-')) {
          const idx = Number(other.label.split('-')[1]);
          const bumper = this.bumpers[idx];
          if (bumper) {
            bumper.pulse = 1;
            const dx = this.ball.position.x - bumper.x;
            const dy = this.ball.position.y - bumper.y;
            const dist = Math.hypot(dx, dy) || 1;
            const kickSpeed = 12.6;
            Body.setVelocity(this.ball, {
              x: (dx / dist) * kickSpeed,
              y: (dy / dist) * kickSpeed - 1.2
            });
            this.callbacks.onBumperHit?.(bumper);
          }
          continue;
        }

        if (other.label.startsWith('slingshot-')) {
          const sling = this.slingshots.find((s) => s.body === other);
          if (sling) {
            sling.pulse = 1;
            const kick = 13.4;
            Body.setVelocity(this.ball, {
              x: sling.kickNormal.x * kick,
              y: sling.kickNormal.y * kick
            });
            this.callbacks.onSlingshotHit?.(sling);
          }
          continue;
        }

        if (other.label.startsWith('rollover-')) {
          const idx = Number(other.label.split('-')[1]);
          const lane = this.rollovers[idx];
          if (lane) {
            const newlyLit = !lane.lit;
            lane.lit = true;
            lane.flash = 1;
            this.callbacks.onRolloverHit?.(lane, newlyLit);
          }
          continue;
        }

        if (other.label.startsWith('flipper-')) {
          const side = other.label.split('-')[1];
          const flipper = this.flippers.find((f) => f.side === side);
          if (flipper && flipper.rising) {
            const distFromPivot = Math.hypot(
              this.ball.position.x - flipper.pivotX,
              this.ball.position.y - flipper.pivotY
            );
            const leverRatio = clamp(distFromPivot / 68, 0.35, 1.05);
            const hitAngle = flipper.angle - (side === 'left' ? Math.PI / 2 : -Math.PI / 2);
            const outwardX = side === 'left' ? (this.ball.position.x - flipper.pivotX) * 0.055 : (this.ball.position.x - flipper.pivotX) * 0.055;
            const strikeSpeed = 12.8 + leverRatio * 5.6;
            Body.setVelocity(this.ball, {
              x: clamp(Math.cos(hitAngle) * strikeSpeed * 0.45 + outwardX, -13, 13),
              y: -clamp(strikeSpeed, 12, 18.5)
            });
          }
        }
      }
    });
  }

  #clampBallVelocity() {
    const { Body } = this.Matter;
    const vx = this.ball.velocity.x;
    const vy = this.ball.velocity.y;
    const speed = Math.hypot(vx, vy);
    if (speed > MAX_BALL_SPEED) {
      const scale = MAX_BALL_SPEED / speed;
      Body.setVelocity(this.ball, { x: vx * scale, y: vy * scale });
    }
  }

  step(dtMs) {
    const { Engine, Body } = this.Matter;
    const clampedDt = clamp(dtMs, 4, 33);
    const subDt = clampedDt / SUBSTEPS;
    const dtSec = clampedDt / 1000;

    // Charge plunger smoothly while held and ball is resting in shooter
    if (this.plungerCharging && this.isBallInShooterZone()) {
      this.plungerCharge = clamp(this.plungerCharge + dtSec * 1.15, 0, 1);
      const restY = PLUNGER_TOP_REST - BALL_RADIUS + this.plungerCharge * 18;
      Body.setPosition(this.ball, { x: SHOOTER_X, y: Math.min(restY, 744) });
      Body.setVelocity(this.ball, { x: 0, y: 0 });
    } else if (!this.plungerCharging && this.plungerCharge > 0) {
      this.plungerCharge = Math.max(0, this.plungerCharge - dtSec * 4);
    }

    // Decay visual pulses
    this.bumpers.forEach((b) => {
      if (b.pulse > 0) b.pulse = Math.max(0, b.pulse - dtSec * 5.2);
    });
    this.slingshots.forEach((s) => {
      if (s.pulse > 0) s.pulse = Math.max(0, s.pulse - dtSec * 5.5);
    });
    this.rollovers.forEach((r) => {
      if (r.flash > 0) r.flash = Math.max(0, r.flash - dtSec * 2.8);
    });

    for (let s = 0; s < SUBSTEPS; s++) {
      for (const flipper of this.flippers) {
        flipper.prevAngle = flipper.angle;
        const target = flipper.pressed ? flipper.upAngle : flipper.restAngle;
        const diff = target - flipper.angle;
        const speed = flipper.pressed ? 0.24 : 0.13;

        if (Math.abs(diff) <= speed) {
          flipper.angle = target;
        } else {
          flipper.angle += Math.sign(diff) * speed;
        }

        const dir = flipper.side === 'left' ? -1 : 1;
        flipper.rising = flipper.pressed && (flipper.angle - flipper.prevAngle) * dir > 0.001;
        this.#syncFlipperBody(flipper, subDt);
      }

      Engine.update(this.engine, subDt);
      this.#clampBallVelocity();

      // Close one-way shooter gate once ball clears the lane
      if (this.ballInShooter && this.ball.position.x < 402) {
        this.ballInShooter = false;
        this.oneWayGate.isSensor = false;
      }
    }

    // Anti-stuck watchdog outside shooter lane
    if (!this.ballInShooter && !this.drainTriggered) {
      const speed = Math.hypot(this.ball.velocity.x, this.ball.velocity.y);
      if (speed < 0.08) {
        this.stuckTimerMs += clampedDt;
        if (this.stuckTimerMs > 2500) {
          const nudgeX = this.ball.position.x < PLAYFIELD_CX ? 1.4 : -1.4;
          Body.setVelocity(this.ball, { x: nudgeX, y: -1.8 });
          this.stuckTimerMs = 0;
        }
      } else {
        this.stuckTimerMs = 0;
      }
    }

    // Drain detection
    if (!this.drainTriggered && this.ball.position.y > TABLE_HEIGHT + BALL_RADIUS) {
      this.drainTriggered = true;
      this.callbacks.onDrain?.();
    }
  }
}
