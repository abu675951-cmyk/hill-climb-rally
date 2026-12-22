import Matter from 'matter-js';
import { SoundEngine } from './audio';
import {
  getBridgeAt,
  getBridgeDeckY,
  getBridgesInRange,
  getSoilRenderY,
  getTerrainY,
  TerrainManager,
} from './terrain';
import type {
  CloudItem,
  ControlState,
  FloatingText,
  GameOverReason,
  GameState,
  HudSnapshot,
  Particle,
  PersistedStats,
  WoodenBridge,
} from './types';
import { PIXELS_PER_METER } from './types';

const STORAGE_KEY = 'hill_climb_rally_stats_v1';
const WHEEL_RADIUS = 23;
const WHEEL_OFFSET_X = 43;
const WHEEL_OFFSET_Y = 34;
const CHASSIS_W = 128;
const CHASSIS_H = 34;

export function loadPersistedStats(): PersistedStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedStats>;
      return {
        totalCoins: typeof parsed.totalCoins === 'number' ? Math.max(0, Math.floor(parsed.totalCoins)) : 0,
        totalGems: typeof parsed.totalGems === 'number' ? Math.max(0, Math.floor(parsed.totalGems)) : 0,
        bestDistance: typeof parsed.bestDistance === 'number' ? Math.max(0, Math.floor(parsed.bestDistance)) : 0,
        muted: Boolean(parsed.muted),
      };
    }
  } catch {
    // ignore storage errors
  }
  return { totalCoins: 0, totalGems: 0, bestDistance: 0, muted: false };
}

function savePersistedStats(stats: PersistedStats): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
}

export class HillClimbEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onHudUpdate: (snapshot: HudSnapshot) => void;

  private engine: Matter.Engine;
  private world: Matter.World;
  private terrain: TerrainManager;
  private sound: SoundEngine;

  private chassis!: Matter.Body;
  private rearWheel!: Matter.Body;
  private frontWheel!: Matter.Body;
  private carConstraints: Matter.Constraint[] = [];
  private carBodies: Matter.Body[] = [];
  private backWall!: Matter.Body;

  private state: GameState = 'TITLE_MENU';
  private gameOverReason: GameOverReason = null;
  private controls: ControlState = { gas: false, brake: false, boost: false };

  private stats: PersistedStats;
  private runCoins = 0;
  private runGems = 0;
  private distance = 0;
  private startX = 120;
  private maxCarX = 120;
  private isNewBest = false;

  private fuel = 100;
  private outOfFuelTimer = 0;
  private crashDelayTimer = 0;
  private pendingGameOverReason: GameOverReason = null;

  private rpm = 0.08;
  private rpmDisplay = 0.08;
  private boostPressure = 0.12;
  private boostDisplay = 0.12;
  private boostCharge = 65;
  private boosting = false;

  private airTime = 0;
  private airStartAngle = 0;
  private flipAccum = 0;
  private lastChassisAngle = 0;
  private flips = 0;
  private airBonusTotal = 0;
  private checkpointBonus = 0;
  private lastCheckpoint = 0;
  private wasGrounded = true;
  private rearGrounded = true;
  private frontGrounded = true;
  private headGroundedTime = 0;
  private invertedTimer = 0;

  // Driver spring-damper bobbing physics
  private headBobX = 0;
  private headBobY = 0;
  private headVelX = 0;
  private headVelY = 0;
  private prevCarVx = 0;
  private prevCarVy = 0;
  private antennaBend = 0;
  private antennaVel = 0;

  // Camera
  private camX = 120;
  private camY = 300;
  private camZoom = 1;
  private shakeTime = 0;
  private shakeStrength = 0;

  // Visual effects
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private clouds: CloudItem[] = [];
  private worldTime = 0;
  private dirtSpawnTimer = 0;
  private smokeSpawnTimer = 0;
  private hudEmitTimer = 0;
  private runCount = 1;

  // Loop
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private accumulator = 0;
  private dpr = 1;
  private viewW = 1280;
  private viewH = 720;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not acquire 2D canvas context');
    this.ctx = ctx;
    this.onHudUpdate = onHudUpdate;

    this.stats = loadPersistedStats();
    this.sound = new SoundEngine(this.stats.muted);

    this.engine = Matter.Engine.create({
      // Earth-feel gravity: weighty and snappy without gluing the car to slopes
      gravity: { x: 0, y: 2.05, scale: 0.001 },
      positionIterations: 10,
      velocityIterations: 8,
    });
    this.world = this.engine.world;
    this.terrain = new TerrainManager(this.world);

    this.backWall = Matter.Bodies.rectangle(-280, 120, 40, 1200, {
      isStatic: true,
      friction: 0.4,
      label: 'wall',
    });
    Matter.World.add(this.world, this.backWall);

    this.initClouds();
    this.setupRun();
    this.handleResize();

    this.lastFrameTime = performance.now();
    this.emitHud();
    this.loop(this.lastFrameTime);
  }

  private initClouds(): void {
    this.clouds = [
      { x: 140, y: 95, scale: 1.0, speed: 9, puffs: 3 },
      { x: 480, y: 68, scale: 0.78, speed: 6, puffs: 3 },
      { x: 820, y: 118, scale: 1.22, speed: 12, puffs: 4 },
      { x: 1190, y: 76, scale: 0.9, speed: 8, puffs: 3 },
      { x: 1520, y: 132, scale: 1.08, speed: 10, puffs: 4 },
    ];
  }

  private setupRun(): void {
    this.runCount += 1;
    // Clean up existing car bodies & constraints
    for (const c of this.carConstraints) {
      Matter.World.remove(this.world, c);
    }
    for (const b of this.carBodies) {
      Matter.World.remove(this.world, b);
    }
    this.carConstraints = [];
    this.carBodies = [];

    this.terrain.reset(this.runCount);

    const spawnX = 120;
    const groundY = getTerrainY(spawnX);
    const spawnY = groundY - WHEEL_OFFSET_Y - WHEEL_RADIUS - 3;

    const carGroup = Matter.Body.nextGroup(true);

    this.chassis = Matter.Bodies.rectangle(spawnX, spawnY, CHASSIS_W, CHASSIS_H, {
      collisionFilter: { group: carGroup, category: 0x0002, mask: 0x0001 },
      density: 0.0036,
      friction: 0.85,
      frictionAir: 0.004,
      restitution: 0.0,
      chamfer: { radius: 8 },
      label: 'chassis',
    });

    this.rearWheel = Matter.Bodies.circle(spawnX - WHEEL_OFFSET_X, spawnY + WHEEL_OFFSET_Y, WHEEL_RADIUS, {
      collisionFilter: { group: carGroup, category: 0x0002, mask: 0x0001 },
      density: 0.0042,
      friction: 1.0,
      frictionStatic: 1.0,
      frictionAir: 0.003,
      restitution: 0.0,
      label: 'rearWheel',
    });

    this.frontWheel = Matter.Bodies.circle(spawnX + WHEEL_OFFSET_X, spawnY + WHEEL_OFFSET_Y, WHEEL_RADIUS, {
      collisionFilter: { group: carGroup, category: 0x0002, mask: 0x0001 },
      density: 0.0042,
      friction: 1.0,
      frictionStatic: 1.0,
      frictionAir: 0.003,
      restitution: 0.0,
      label: 'frontWheel',
    });

    // Real spring-damper suspension with finite travel: compresses on landings, hangs free in mid-air
    const rearStrut = Matter.Constraint.create({
      bodyA: this.chassis,
      pointA: { x: -WHEEL_OFFSET_X, y: 4 },
      bodyB: this.rearWheel,
      pointB: { x: 0, y: 0 },
      stiffness: 0.22,
      damping: 0.24,
      length: WHEEL_OFFSET_Y - 3,
    });

    const rearWishbone = Matter.Constraint.create({
      bodyA: this.chassis,
      pointA: { x: -WHEEL_OFFSET_X + 26, y: 12 },
      bodyB: this.rearWheel,
      pointB: { x: 0, y: 0 },
      stiffness: 0.26,
      damping: 0.28,
      length: Math.hypot(26, WHEEL_OFFSET_Y - 12),
    });

    const frontStrut = Matter.Constraint.create({
      bodyA: this.chassis,
      pointA: { x: WHEEL_OFFSET_X, y: 4 },
      bodyB: this.frontWheel,
      pointB: { x: 0, y: 0 },
      stiffness: 0.22,
      damping: 0.24,
      length: WHEEL_OFFSET_Y - 3,
    });

    const frontWishbone = Matter.Constraint.create({
      bodyA: this.chassis,
      pointA: { x: WHEEL_OFFSET_X - 26, y: 12 },
      bodyB: this.frontWheel,
      pointB: { x: 0, y: 0 },
      stiffness: 0.26,
      damping: 0.28,
      length: Math.hypot(26, WHEEL_OFFSET_Y - 12),
    });

    this.carBodies = [this.chassis, this.rearWheel, this.frontWheel];
    this.carConstraints = [rearStrut, rearWishbone, frontStrut, frontWishbone];

    Matter.World.add(this.world, [...this.carBodies, ...this.carConstraints]);

    // Reset state
    this.startX = spawnX;
    this.maxCarX = spawnX;
    this.distance = 0;
    this.runCoins = 0;
    this.runGems = 0;
    this.isNewBest = false;
    this.fuel = 100;
    this.outOfFuelTimer = 0;
    this.crashDelayTimer = 0;
    this.pendingGameOverReason = null;
    this.gameOverReason = null;

    this.rpm = 0.08;
    this.rpmDisplay = 0.08;
    this.boostPressure = 0.1;
    this.boostDisplay = 0.1;
    this.boostCharge = 70;
    this.boosting = false;

    this.airTime = 0;
    this.airStartAngle = 0;
    this.flipAccum = 0;
    this.lastChassisAngle = 0;
    this.flips = 0;
    this.airBonusTotal = 0;
    this.checkpointBonus = 0;
    this.lastCheckpoint = 0;
    this.wasGrounded = true;
    this.rearGrounded = true;
    this.frontGrounded = true;
    this.headGroundedTime = 0;
    this.invertedTimer = 0;

    this.headBobX = 0;
    this.headBobY = 0;
    this.headVelX = 0;
    this.headVelY = 0;
    this.prevCarVx = 0;
    this.prevCarVy = 0;
    this.antennaBend = 0;
    this.antennaVel = 0;

    this.particles = [];
    this.floatingTexts = [];
    this.shakeTime = 0;
    this.shakeStrength = 0;

    this.camX = spawnX + 180;
    this.camY = groundY - 105;
    this.camZoom = this.getBaseZoom();
  }

  private getBaseZoom(): number {
    // Keep jeep & upcoming hill comfortably visible across desktop and mobile
    if (this.viewW < 640) return 0.72;
    if (this.viewW < 960) return 0.88;
    return 1.04;
  }

  handleResize(): void {
    const parent = this.canvas.parentElement;
    const width = parent ? parent.clientWidth : window.innerWidth;
    const height = parent ? parent.clientHeight : window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = Math.max(320, width);
    this.viewH = Math.max(240, height);
    this.canvas.width = Math.round(this.viewW * this.dpr);
    this.canvas.height = Math.round(this.viewH * this.dpr);
    this.canvas.style.width = `${this.viewW}px`;
    this.canvas.style.height = `${this.viewH}px`;
  }

  startGame(): void {
    this.sound.unlock();
    this.controls = { gas: false, brake: false, boost: false };
    this.setupRun();
    this.state = 'PLAYING';
    this.emitHud();
  }

  retryGame(): void {
    this.sound.unlock();
    this.controls = { gas: false, brake: false, boost: false };
    this.setupRun();
    this.state = 'PLAYING';
    this.emitHud();
  }

  togglePause(): void {
    if (this.state === 'PLAYING') {
      this.state = 'PAUSED';
      this.controls = { gas: false, brake: false, boost: false };
      this.sound.updateEngine(0, false, false, false);
      this.emitHud();
    } else if (this.state === 'PAUSED') {
      this.sound.unlock();
      this.state = 'PLAYING';
      this.lastFrameTime = performance.now();
      this.emitHud();
    }
  }

  returnToTitle(): void {
    this.controls = { gas: false, brake: false, boost: false };
    this.setupRun();
    this.state = 'TITLE_MENU';
    this.sound.updateEngine(0, false, false, false);
    this.emitHud();
  }

  toggleMute(): void {
    const next = !this.sound.isMuted();
    this.sound.setMuted(next);
    this.stats.muted = next;
    savePersistedStats(this.stats);
    this.emitHud();
  }

  setControl(key: keyof ControlState, value: boolean): void {
    if (value) this.sound.unlock();
    this.controls[key] = value;
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.sound.dispose();
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    if (this.state !== 'PAUSED') {
      this.worldTime += rawDt;
      this.updateClouds(rawDt);

      // Fixed 60Hz physics step for deterministic bouncy suspension
      const fixedDt = 1 / 60;
      this.accumulator += rawDt;
      let steps = 0;
      while (this.accumulator >= fixedDt && steps < 4) {
        this.stepSimulation(fixedDt);
        this.accumulator -= fixedDt;
        steps++;
      }

      this.updateParticlesAndTexts(rawDt);
      this.updateCamera(rawDt);
    }

    this.render();

    this.hudEmitTimer += rawDt;
    if (this.hudEmitTimer >= 0.05) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }
  };

  private updateClouds(dt: number): void {
    for (const c of this.clouds) {
      c.x -= c.speed * dt;
      if (c.x < -220) {
        c.x = 1780 + Math.random() * 140;
        c.y = 55 + Math.random() * 115;
      }
    }
  }

  private getDriverHeadWorldPos(): { x: number; y: number; radius: number } {
    const cos = Math.cos(this.chassis.angle);
    const sin = Math.sin(this.chassis.angle);
    // Base seat + torso height in local chassis coords
    const lx = -6 + this.headBobX;
    const ly = -44 + this.headBobY;
    return {
      x: this.chassis.position.x + lx * cos - ly * sin,
      y: this.chassis.position.y + lx * sin + ly * cos,
      radius: 13.5,
    };
  }

  private stepSimulation(dt: number): void {
    const isPlaying = this.state === 'PLAYING' && !this.pendingGameOverReason;

    // Exact Matter.js contact detection (zero false "grounded" glue when wheels lift off crests/bridges!)
    const rY = getTerrainY(this.rearWheel.position.x);
    const fY = getTerrainY(this.frontWheel.position.x);
    let rearContactAngle: number | null = null;
    let frontContactAngle: number | null = null;

    const pairs = (this.engine.pairs as unknown as { list: Matter.Pair[] }).list;
    for (let i = 0; i < pairs.length; i++) {
      const p = pairs[i];
      if (!p.isActive) continue;
      const a = p.bodyA;
      const b = p.bodyB;
      const aGround = a.label === 'terrain' || a.label === 'bridge';
      const bGround = b.label === 'terrain' || b.label === 'bridge';
      if (!aGround && !bGround) continue;
      const groundBody = aGround ? a : b;
      const otherBody = aGround ? b : a;
      if (otherBody === this.rearWheel) rearContactAngle = groundBody.angle;
      else if (otherBody === this.frontWheel) frontContactAngle = groundBody.angle;
    }

    this.rearGrounded = rearContactAngle !== null;
    this.frontGrounded = frontContactAngle !== null;
    const grounded = this.rearGrounded || this.frontGrounded;

    // Keep rolling terrain bodies updated around the car
    this.terrain.updateAround(this.chassis.position.x, 1000, 2200);

    // Apply player controls (two clear pedals: Brake/Reverse on left, Gas on right)
    const hasFuel = this.fuel > 0;
    const gas = isPlaying && hasFuel && this.controls.gas;
    const brake = isPlaying && hasFuel && this.controls.brake;
    this.boosting = false;

    if (this.state === 'TITLE_MENU') {
      // Subtle idling engine vibration on title hill
      this.rpm = 0.1 + Math.sin(this.worldTime * 7) * 0.018;
      this.boostPressure = 0.06;
    }

    if (isPlaying) {
      // Meaningful fuel drain so grabbing red jerrycans feels genuinely clutch
      const drainRate = 3.05 + (gas ? 2.55 : 0) + (brake ? 0.85 : 0);
      this.fuel = Math.max(0, this.fuel - drainRate * dt);

      // Pure wheel torque + contact-tangent drive on grounded wheel ONLY (zero chassis Y clamping or glue!)
      const maxForwardAV = 0.54;
      const maxReverseAV = -0.26;

      if (gas) {
        const accelAV = 0.036;
        if (this.rearWheel.angularVelocity < maxForwardAV) {
          Matter.Body.setAngularVelocity(
            this.rearWheel,
            Math.min(maxForwardAV, this.rearWheel.angularVelocity + accelAV)
          );
        }
        if (this.frontWheel.angularVelocity < maxForwardAV) {
          Matter.Body.setAngularVelocity(
            this.frontWheel,
            Math.min(maxForwardAV, this.frontWheel.angularVelocity + accelAV * 0.9)
          );
        }

        // Apply drive force strictly to each grounded WHEEL along its TRUE slope tangent (preserves upward vy off crests!)
        if (rearContactAngle !== null) {
          const tx = Math.cos(rearContactAngle);
          const ty = Math.sin(rearContactAngle);
          const f = 0.0052;
          Matter.Body.applyForce(this.rearWheel, this.rearWheel.position, { x: tx * f, y: ty * f });
        }
        if (frontContactAngle !== null) {
          const tx = Math.cos(frontContactAngle);
          const ty = Math.sin(frontContactAngle);
          const f = 0.0046;
          Matter.Body.applyForce(this.frontWheel, this.frontWheel.position, { x: tx * f, y: ty * f });
        }

        if (grounded) {
          // Subtle authentic rear squat / nose-up wheelie torque under hard throttle
          Matter.Body.setAngularVelocity(
            this.chassis,
            Math.max(-0.08, this.chassis.angularVelocity - 0.00055)
          );
        } else {
          // Mid-air GAS tilts the nose UP (counter-clockwise => negative angular velocity) with real inertia
          Matter.Body.setAngularVelocity(
            this.chassis,
            Math.max(-0.12, this.chassis.angularVelocity - 0.0054)
          );
        }
      }

      if (brake) {
        const revAccelAV = 0.034;
        if (this.rearWheel.angularVelocity > maxReverseAV) {
          Matter.Body.setAngularVelocity(
            this.rearWheel,
            Math.max(maxReverseAV, this.rearWheel.angularVelocity - revAccelAV)
          );
        }
        if (this.frontWheel.angularVelocity > maxReverseAV) {
          Matter.Body.setAngularVelocity(
            this.frontWheel,
            Math.max(maxReverseAV, this.frontWheel.angularVelocity - revAccelAV * 0.9)
          );
        }

        if (rearContactAngle !== null) {
          const tx = Math.cos(rearContactAngle);
          const ty = Math.sin(rearContactAngle);
          const f = 0.0042;
          Matter.Body.applyForce(this.rearWheel, this.rearWheel.position, { x: -tx * f, y: -ty * f });
        }
        if (frontContactAngle !== null) {
          const tx = Math.cos(frontContactAngle);
          const ty = Math.sin(frontContactAngle);
          const f = 0.0038;
          Matter.Body.applyForce(this.frontWheel, this.frontWheel.position, { x: -tx * f, y: -ty * f });
        }

        if (grounded) {
          // Mild nose-down dive under braking
          Matter.Body.setAngularVelocity(
            this.chassis,
            Math.min(0.08, this.chassis.angularVelocity + 0.00055)
          );
        } else {
          // Mid-air BRAKE tilts the nose DOWN (clockwise => positive angular velocity) with real inertia
          Matter.Body.setAngularVelocity(
            this.chassis,
            Math.min(0.12, this.chassis.angularVelocity + 0.0054)
          );
        }
      }

      // Preserve angular momentum in mid-air with gentle natural aerodynamic damping
      if (!grounded && !gas && !brake) {
        Matter.Body.setAngularVelocity(this.chassis, this.chassis.angularVelocity * 0.992);
      }

      // Engine RPM & live manifold BOOST gauge driven naturally by throttle and wheel speed
      const wheelSpeed = (Math.abs(this.rearWheel.angularVelocity) + Math.abs(this.frontWheel.angularVelocity)) * 0.5;
      const throttleRpm = gas ? 0.62 : brake ? 0.36 : 0.09;
      const speedRpm = Math.min(0.96, wheelSpeed / 0.50);
      const targetRpm = Math.min(1, Math.max(throttleRpm, speedRpm * (gas ? 1.06 : 0.7)));
      this.rpm += (targetRpm - this.rpm) * 0.14;

      const targetBoost = gas
        ? Math.min(0.96, 0.28 + speedRpm * 0.68)
        : brake
          ? Math.min(0.35, speedRpm * 0.35)
          : Math.max(0.05, speedRpm * 0.22);
      this.boostPressure += (targetBoost - this.boostPressure) * 0.12;
      this.boostCharge = Math.round(this.boostPressure * 100);
    } else {
      this.rpm *= 0.92;
      this.boostPressure *= 0.9;
    }

    // Smooth needle damping for analog dials
    this.rpmDisplay += (this.rpm - this.rpmDisplay) * 0.2;
    this.boostDisplay += (this.boostPressure - this.boostDisplay) * 0.18;

    // Step Matter.js physics freely — NO chassis position/angle clamping!
    Matter.Engine.update(this.engine, dt * 1000);

    // Emergency bump-stop only for wheel detachment/over-compression (never pulls chassis downward)
    this.clampWheelTravel(this.rearWheel, -WHEEL_OFFSET_X);
    this.clampWheelTravel(this.frontWheel, WHEEL_OFFSET_X);

    // Update driver head bobbing & antenna bend from chassis acceleration
    const accX = (this.chassis.velocity.x - this.prevCarVx) / dt;
    const accY = (this.chassis.velocity.y - this.prevCarVy) / dt;
    this.prevCarVx = this.chassis.velocity.x;
    this.prevCarVy = this.chassis.velocity.y;

    const cos = Math.cos(-this.chassis.angle);
    const sin = Math.sin(-this.chassis.angle);
    const localAccX = accX * cos - accY * sin;
    const localAccY = accX * sin + accY * cos;

    // Spring-damper head bobbing
    const headStiffness = 140;
    const headDamping = 11;
    const forceX = -localAccX * 0.032 - this.headBobX * headStiffness - this.headVelX * headDamping;
    const forceY = -localAccY * 0.025 - this.headBobY * headStiffness - this.headVelY * headDamping;
    this.headVelX += forceX * dt;
    this.headVelY += forceY * dt;
    this.headBobX = Math.max(-10, Math.min(10, this.headBobX + this.headVelX * dt));
    this.headBobY = Math.max(-7, Math.min(8, this.headBobY + this.headVelY * dt));

    // Whip antenna bending physics
    const targetBend = Math.max(-18, Math.min(26, this.chassis.velocity.x * 1.45 + localAccX * 0.035));
    const antForce = (targetBend - this.antennaBend) * 70 - this.antennaVel * 8;
    this.antennaVel += antForce * dt;
    this.antennaBend += this.antennaVel * dt;

    // Air time, flips & landing feedback
    if (isPlaying) {
      if (!grounded) {
        if (this.wasGrounded) {
          this.airTime = 0;
          this.airStartAngle = this.chassis.angle;
          this.flipAccum = 0;
          this.lastChassisAngle = this.chassis.angle;
        }
        this.airTime += dt;
        const dAngle = this.chassis.angle - this.lastChassisAngle;
        this.lastChassisAngle = this.chassis.angle;
        this.flipAccum += dAngle;

        if (Math.abs(this.flipAccum) >= Math.PI * 1.72) {
          const isBackflip = this.flipAccum < 0;
          this.flipAccum = 0;
          this.flips += 1;
          const bonus = 1000;
          this.runCoins += bonus;
          this.airBonusTotal += bonus;
          this.boostCharge = Math.min(100, this.boostCharge + 35);
          this.sound.playFlipBonus();
          this.spawnFloatingText(
            this.chassis.position.x,
            this.chassis.position.y - 88,
            isBackflip ? 'BACKFLIP!' : 'FRONTFLIP!',
            `+${bonus}`,
            '#FFE44D',
            '#3A1A0A',
            1.15
          );
        }
      } else {
        if (!this.wasGrounded && this.airTime > 0.25) {
          const impact = Math.min(1, this.airTime * 0.65);
          this.sound.playLandThud(impact);
          if (impact > 0.35) {
            this.triggerShake(impact * 5, 0.14);
          }
          // Kick up landing dust puff
          this.spawnDirtBurst(this.rearWheel.position.x, rY, 6, -this.chassis.velocity.x * 0.3);
          this.spawnDirtBurst(this.frontWheel.position.x, fY, 6, -this.chassis.velocity.x * 0.3);

          // Reward real air time over crests and wooden bridges!
          if (this.airTime >= 0.78) {
            const airBonus = Math.round(this.airTime * 2) * 125;
            this.runCoins += airBonus;
            this.airBonusTotal += airBonus;
            this.spawnFloatingText(
              this.chassis.position.x,
              this.chassis.position.y - 76,
              'AIR TIME!',
              `+${airBonus}`,
              '#7CE8FF',
              '#132B3A',
              1.08
            );
          }
        }
        this.airTime = 0;
        this.flipAccum = 0;
        this.lastChassisAngle = this.chassis.angle;
      }
      this.wasGrounded = grounded;

      // Distance tracking & 100m checkpoint milestones
      if (this.chassis.position.x > this.maxCarX) {
        this.maxCarX = this.chassis.position.x;
        this.distance = Math.max(0, Math.floor((this.maxCarX - this.startX) / PIXELS_PER_METER));
        if (this.distance > this.stats.bestDistance) {
          this.isNewBest = true;
        }
        const cp = Math.floor(this.distance / 100) * 100;
        if (cp >= 100 && cp > this.lastCheckpoint) {
          this.lastCheckpoint = cp;
          const bonus = 500;
          this.runCoins += bonus;
          this.checkpointBonus += bonus;
          this.sound.playCheckpoint();
          this.spawnSparkBurst(this.chassis.position.x, this.chassis.position.y - 30, '#FFE44D', 14, 'spark');
          this.spawnFloatingText(
            this.chassis.position.x,
            this.chassis.position.y - 102,
            `CHECKPOINT ${cp}m`,
            `+${bonus}`,
            '#A3F730',
            '#182B06',
            1.18
          );
        }
      }

      // Collectibles pickup checks
      this.checkCollectibles();

      // Particle emitters (tire dirt + exhaust smoke)
      this.emitVehicleParticles(dt, gas, false, grounded, rY, fY);

      // Audio updates
      this.sound.updateEngine(this.rpm, true, false, gas || brake);
      this.sound.updateLowFuelWarning(dt, this.fuel, true);

      // Strict rollover / driver head / roof-hit-ground Game Over detection
      const head = this.getDriverHeadWorldPos();
      const cosA = Math.cos(this.chassis.angle);
      const sinA = Math.sin(this.chassis.angle);
      const toWorld = (lx: number, ly: number) => ({
        x: this.chassis.position.x + lx * cosA - ly * sinA,
        y: this.chassis.position.y + lx * sinA + ly * cosA,
      });
      const rollbarTop = toWorld(-35, -33);
      const windshieldTop = toWorld(28, -31);

      const angleAbs = Math.abs(this.normalizeAngle(this.chassis.angle));
      const heavilyTilted = angleAbs > Math.PI * 0.46; // > ~83°
      const inverted = angleAbs > Math.PI * 0.56; // > ~101°

      const headHitGround = head.y + head.radius >= getTerrainY(head.x) - 1;
      const rollbarHitGround = rollbarTop.y + 6 >= getTerrainY(rollbarTop.x) - 1;
      const windshieldHitGround = windshieldTop.y + 6 >= getTerrainY(windshieldTop.x) - 1;
      const anyRoofHit = (rollbarHitGround || windshieldHitGround) && heavilyTilted;

      if (headHitGround || anyRoofHit) {
        this.headGroundedTime += dt;
        // Immediate Out when head/roof slams terrain while tilted/inverted, or brief contact
        if (heavilyTilted || this.chassis.velocity.y > 1.2 || this.headGroundedTime >= 0.08) {
          this.beginGameOver('HEAD_CRUSH');
        }
      } else {
        this.headGroundedTime = Math.max(0, this.headGroundedTime - dt * 2.5);
      }

      // Also fail Out if car stays upside-down/inverted past ~1.2s
      if (inverted) {
        this.invertedTimer += dt;
        if (this.invertedTimer >= 1.2) {
          this.beginGameOver('HEAD_CRUSH');
        }
      } else {
        this.invertedTimer = Math.max(0, this.invertedTimer - dt * 2);
      }

      // Out of fuel check: allow car to coast naturally before ending run
      if (this.fuel <= 0) {
        const speed = Math.hypot(this.chassis.velocity.x, this.chassis.velocity.y);
        if (speed < 1.2) {
          this.outOfFuelTimer += dt;
        } else {
          this.outOfFuelTimer += dt * 0.35;
        }
        if (this.outOfFuelTimer >= 1.35) {
          this.beginGameOver('OUT_OF_FUEL');
        }
      } else {
        this.outOfFuelTimer = 0;
      }
    } else if (this.pendingGameOverReason) {
      this.crashDelayTimer -= dt;
      this.sound.updateEngine(0, false, false, false);
      if (this.crashDelayTimer <= 0) {
        this.finalizeGameOver();
      }
    }
  }

  private clampWheelTravel(wheel: Matter.Body, offsetX: number): void {
    const cos = Math.cos(this.chassis.angle);
    const sin = Math.sin(this.chassis.angle);
    const anchorX = this.chassis.position.x + offsetX * cos - 4 * sin;
    const anchorY = this.chassis.position.y + offsetX * sin + 4 * cos;

    const dx = wheel.position.x - anchorX;
    const dy = wheel.position.y - anchorY;
    const dist = Math.hypot(dx, dy);
    const maxDist = 46;
    const minDist = 14;
    if (dist > maxDist || dist < minDist) {
      const clamped = Math.max(minDist, Math.min(maxDist, dist));
      const nx = dist > 0.001 ? dx / dist : 0;
      const ny = dist > 0.001 ? dy / dist : 1;
      Matter.Body.setPosition(wheel, {
        x: anchorX + nx * clamped,
        y: anchorY + ny * clamped,
      });
    }
  }

  private normalizeAngle(a: number): number {
    let r = a % (Math.PI * 2);
    if (r > Math.PI) r -= Math.PI * 2;
    if (r < -Math.PI) r += Math.PI * 2;
    return r;
  }

  private beginGameOver(reason: GameOverReason): void {
    if (this.pendingGameOverReason || this.state === 'GAME_OVER') return;
    this.pendingGameOverReason = reason;
    this.controls = { gas: false, brake: false, boost: false };
    this.boosting = false;

    if (reason === 'HEAD_CRUSH') {
      this.crashDelayTimer = 0.34;
      this.sound.playCrash();
      this.triggerShake(11, 0.25);
      const head = this.getDriverHeadWorldPos();
      this.spawnDirtBurst(head.x, head.y, 16, 0);
      this.spawnFloatingText(head.x, head.y - 46, 'DRIVER DOWN!', undefined, '#FF5C5C', '#2B0D0D', 1.25);
    } else {
      this.crashDelayTimer = 0.36;
      this.sound.playOutOfFuel();
      this.spawnFloatingText(
        this.chassis.position.x,
        this.chassis.position.y - 68,
        'EMPTY!',
        undefined,
        '#FFB020',
        '#2E1900',
        1.15
      );
    }
  }

  private finalizeGameOver(): void {
    this.gameOverReason = this.pendingGameOverReason;
    this.pendingGameOverReason = null;
    this.state = 'GAME_OVER';

    this.stats.totalCoins += this.runCoins;
    this.stats.totalGems += this.runGems;
    if (this.distance > this.stats.bestDistance) {
      this.stats.bestDistance = this.distance;
      this.isNewBest = true;
    }
    savePersistedStats(this.stats);
    this.emitHud();
  }

  private triggerShake(strength: number, duration: number): void {
    this.shakeStrength = Math.max(this.shakeStrength, strength);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  private checkCollectibles(): void {
    const cx = this.chassis.position.x;
    const cy = this.chassis.position.y;
    const head = this.getDriverHeadWorldPos();

    const hitsCar = (x: number, y: number, r: number): boolean => {
      const d1 = Math.hypot(x - cx, y - cy);
      const d2 = Math.hypot(x - this.rearWheel.position.x, y - this.rearWheel.position.y);
      const d3 = Math.hypot(x - this.frontWheel.position.x, y - this.frontWheel.position.y);
      const d4 = Math.hypot(x - head.x, y - head.y);
      return d1 < r + 48 || d2 < r + 26 || d3 < r + 26 || d4 < r + 20;
    };

    for (const coin of this.terrain.getCoins()) {
      if (coin.collected) continue;
      if (hitsCar(coin.x, coin.y, 24)) {
        coin.collected = true;
        this.runCoins += coin.value;
        this.boostCharge = Math.min(100, this.boostCharge + 1.8);
        this.sound.playCoin(coin.value);
        this.spawnSparkBurst(coin.x, coin.y, '#FFD633', 7, 'coin');
        if (coin.value >= 100) {
          this.spawnFloatingText(
            coin.x,
            coin.y - 20,
            `+${coin.value}`,
            undefined,
            '#FFE44D',
            '#3E2208',
            coin.value >= 500 ? 1.15 : 0.95
          );
        }
      }
    }

    for (const fuel of this.terrain.getFuels()) {
      if (fuel.collected) continue;
      if (hitsCar(fuel.x, fuel.y, 28)) {
        fuel.collected = true;
        this.fuel = 100;
        this.outOfFuelTimer = 0;
        this.sound.playFuel();
        this.spawnSparkBurst(fuel.x, fuel.y, '#FF4747', 12, 'fuel');
        this.spawnFloatingText(fuel.x, fuel.y - 28, 'FULL FUEL!', undefined, '#A3F730', '#1B2E06', 1.1);
      }
    }

    for (const gem of this.terrain.getGems()) {
      if (gem.collected) continue;
      if (hitsCar(gem.x, gem.y, 22)) {
        gem.collected = true;
        this.runGems += 1;
        this.boostCharge = Math.min(100, this.boostCharge + 15);
        this.sound.playGem();
        this.spawnSparkBurst(gem.x, gem.y, '#4FD1FF', 12, 'gem');
        this.spawnFloatingText(gem.x, gem.y - 24, '+1 GEM', undefined, '#7AE3FF', '#0C2D42', 1.0);
      }
    }
  }

  private emitVehicleParticles(
    dt: number,
    gas: boolean,
    boosting: boolean,
    grounded: boolean,
    rearGroundY: number,
    frontGroundY: number
  ): void {
    // Dirt spray behind spinning tires
    this.dirtSpawnTimer += dt;
    const wheelSpin = Math.abs(this.rearWheel.angularVelocity);
    if (grounded && wheelSpin > 0.08 && this.dirtSpawnTimer >= (boosting ? 0.02 : 0.036)) {
      this.dirtSpawnTimer = 0;
      const dir = this.rearWheel.angularVelocity >= 0 ? -1 : 1;
      if (this.rearGrounded) {
        this.particles.push({
          x: this.rearWheel.position.x + dir * 14,
          y: rearGroundY - 3,
          vx: dir * (70 + Math.random() * 110) + this.chassis.velocity.x * 18,
          vy: -(65 + Math.random() * 110),
          size: 3.5 + Math.random() * 4,
          color: Math.random() > 0.35 ? '#6B482B' : '#85BD2D',
          alpha: 0.95,
          life: 0,
          maxLife: 0.38 + Math.random() * 0.28,
          gravity: 540,
          kind: 'dirt',
        });
      }
      if (this.frontGrounded && Math.random() > 0.4) {
        this.particles.push({
          x: this.frontWheel.position.x + dir * 12,
          y: frontGroundY - 3,
          vx: dir * (55 + Math.random() * 80) + this.chassis.velocity.x * 18,
          vy: -(45 + Math.random() * 80),
          size: 3 + Math.random() * 3.5,
          color: '#6B482B',
          alpha: 0.9,
          life: 0,
          maxLife: 0.32 + Math.random() * 0.24,
          gravity: 520,
          kind: 'dirt',
        });
      }
    }

    // Exhaust puffs & nitro boost flame
    this.smokeSpawnTimer += dt;
    const smokeInterval = boosting ? 0.016 : gas ? 0.055 : 0.14;
    if (this.smokeSpawnTimer >= smokeInterval) {
      this.smokeSpawnTimer = 0;
      const cos = Math.cos(this.chassis.angle);
      const sin = Math.sin(this.chassis.angle);
      const exX = this.chassis.position.x + -68 * cos - 8 * sin;
      const exY = this.chassis.position.y + -68 * sin + 8 * cos;

      if (boosting) {
        this.particles.push({
          x: exX,
          y: exY,
          vx: -cos * (180 + Math.random() * 90) + (Math.random() - 0.5) * 35,
          vy: -sin * (180 + Math.random() * 90) + (Math.random() - 0.5) * 35,
          size: 9 + Math.random() * 8,
          color: Math.random() > 0.35 ? '#38BDF8' : '#FFE066',
          alpha: 0.95,
          life: 0,
          maxLife: 0.22 + Math.random() * 0.12,
          gravity: -20,
          kind: 'flame',
        });
      } else {
        this.particles.push({
          x: exX,
          y: exY,
          vx: -cos * (45 + Math.random() * 30),
          vy: -sin * 25 - (25 + Math.random() * 25),
          size: 6 + Math.random() * 6,
          color: '#E5E7EB',
          alpha: gas ? 0.65 : 0.38,
          life: 0,
          maxLife: 0.45 + Math.random() * 0.25,
          gravity: -40,
          kind: 'smoke',
        });
      }
    }
  }

  private spawnDirtBurst(x: number, y: number, count: number, biasVx: number): void {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 20,
        y: y - 4,
        vx: biasVx + (Math.random() - 0.5) * 190,
        vy: -(80 + Math.random() * 145),
        size: 4 + Math.random() * 4.5,
        color: Math.random() > 0.4 ? '#6B482B' : '#4E331D',
        alpha: 0.95,
        life: 0,
        maxLife: 0.4 + Math.random() * 0.3,
        gravity: 560,
        kind: 'dirt',
      });
    }
  }

  private spawnSparkBurst(
    x: number,
    y: number,
    color: string,
    count: number,
    kind: Particle['kind']
  ): void {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = 70 + Math.random() * 130;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        size: kind === 'fuel' ? 5.5 + Math.random() * 3.5 : 4.5 + Math.random() * 3.5,
        color,
        alpha: 1,
        life: 0,
        maxLife: 0.38 + Math.random() * 0.24,
        gravity: 220,
        kind,
      });
    }
  }

  private spawnFloatingText(
    x: number,
    y: number,
    text: string,
    subText: string | undefined,
    color: string,
    stroke: string,
    scale = 1
  ): void {
    this.floatingTexts.push({
      x,
      y,
      vy: -58,
      text,
      subText,
      color,
      stroke,
      life: 0,
      maxLife: 1.05,
      scale,
    });
  }

  private updateParticlesAndTexts(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'smoke') {
        p.size += dt * 16;
      } else if (p.kind === 'flame') {
        p.size = Math.max(1, p.size - dt * 24);
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const t = this.floatingTexts[i];
      t.life += dt;
      if (t.life >= t.maxLife) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      t.y += t.vy * dt;
      t.vy *= 0.96;
    }

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }
  }

  private updateCamera(dt: number): void {
    const baseZoom = this.getBaseZoom();
    // Speed-based forward look-ahead so upcoming hills, crests & bridges stay clearly framed
    const lookAhead = Math.max(150, Math.min(340, 175 + this.chassis.velocity.x * 19));
    const targetX = this.chassis.position.x + lookAhead;
    const groundAtCar = getTerrainY(this.chassis.position.x);
    const heightAboveGround = Math.max(0, groundAtCar - this.chassis.position.y);

    // Dynamic wide-angle zoom-out during big jumps and steep descents
    const speedZoom = Math.min(0.11, Math.abs(this.chassis.velocity.x) * 0.006);
    const airZoomOut = Math.min(0.30, heightAboveGround * 0.00115);
    const targetZoom = Math.max(0.54, baseZoom - airZoomOut - speedZoom);

    // Lead slightly downward when falling fast so the landing slope is always readable
    const fallLead = Math.max(0, Math.min(68, this.chassis.velocity.y * 5.2));
    const targetY = this.chassis.position.y + 18 + fallLead - Math.min(54, heightAboveGround * 0.12);

    const smooth = 1 - Math.exp(-dt * 6.0);
    this.camX += (targetX - this.camX) * smooth;
    this.camY += (targetY - this.camY) * smooth;
    this.camZoom += (targetZoom - this.camZoom) * (1 - Math.exp(-dt * 3.8));
  }

  private emitHud(): void {
    const speedKmh = Math.round(Math.abs(this.chassis.velocity.x) * 6.4);
    this.onHudUpdate({
      state: this.state,
      fuel: this.fuel,
      coins: this.runCoins,
      totalCoins: this.stats.totalCoins + (this.state === 'GAME_OVER' ? 0 : this.runCoins),
      gems: this.runGems,
      totalGems: this.stats.totalGems + (this.state === 'GAME_OVER' ? 0 : this.runGems),
      distance: this.distance,
      bestDistance: Math.max(this.stats.bestDistance, this.distance),
      isNewBest: this.isNewBest,
      rpm: this.rpmDisplay,
      boost: this.boostDisplay,
      boostCharge: this.boostCharge,
      boosting: this.boosting,
      flips: this.flips,
      airBonusTotal: this.airBonusTotal,
      checkpointBonus: this.checkpointBonus,
      lastCheckpoint: this.lastCheckpoint,
      gameOverReason: this.gameOverReason,
      muted: this.sound.isMuted(),
      speedKmh,
    });
  }

  // ===================== RENDERING =====================

  private render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Bright light-blue sky background (matches screenshot)
    const skyGrad = ctx.createLinearGradient(0, 0, 0, this.viewH);
    skyGrad.addColorStop(0, '#50CAFF');
    skyGrad.addColorStop(0.55, '#9CE6FF');
    skyGrad.addColorStop(1, '#DDF8FF');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // 2. Soft parallax cartoon clouds
    this.drawClouds(ctx);

    // 3. Soft distant silhouette rolling hills for depth
    this.drawDistantHills(ctx);

    // Apply world camera transform + subtle screen shake
    const shakeX = this.shakeTime > 0 ? (Math.random() - 0.5) * this.shakeStrength * 2 : 0;
    const shakeY = this.shakeTime > 0 ? (Math.random() - 0.5) * this.shakeStrength * 2 : 0;

    ctx.save();
    ctx.translate(this.viewW * 0.48 + shakeX, this.viewH * 0.52 + shakeY);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX, -this.camY);

    const halfW = this.viewW / this.camZoom;
    const minX = this.camX - halfW * 0.8 - 120;
    const maxX = this.camX + halfW * 0.9 + 160;
    const bottomWorldY = this.camY + this.viewH / this.camZoom + 480;

    // 4. Foreground grassy hilly terrain + soil craters/rocks + tufts
    this.drawTerrain(ctx, minX, maxX, bottomWorldY);

    // 5. Distance signpost markers every 100m
    this.drawDistanceMarkers(ctx, minX, maxX);

    // 6. Collectibles (gold coins, fuel jerrycans, blue gems)
    this.drawCollectibles(ctx, minX, maxX);

    // 7. Particles behind car
    this.drawParticles(ctx, 'behind');

    // 8. Jeep with coil suspension, bobbing driver, rotating tread wheels
    this.drawJeep(ctx);

    // 9. Particles in front of car (sparkles, flames, dirt kicks)
    this.drawParticles(ctx, 'front');

    // 10. Floating comic stunt/pickup popups
    this.drawFloatingTexts(ctx);

    ctx.restore();
    ctx.restore();
  }

  private drawClouds(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    const parallax = this.camX * 0.06;
    for (const c of this.clouds) {
      let sx = ((c.x - parallax) % (this.viewW + 420) + (this.viewW + 420)) % (this.viewW + 420) - 210;
      const sy = c.y;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(c.scale, c.scale);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.beginPath();
      ctx.arc(-28, 6, 22, 0, Math.PI * 2);
      ctx.arc(0, -6, 30, 0, Math.PI * 2);
      ctx.arc(30, 6, 23, 0, Math.PI * 2);
      if (c.puffs >= 4) {
        ctx.arc(52, 11, 16, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawDistantHills(ctx: CanvasRenderingContext2D): void {
    // Far soft pale horizon hills (gives strong motion feel while preserving clean sky)
    ctx.save();
    const parallax = this.camX * 0.14;
    ctx.fillStyle = 'rgba(130, 212, 230, 0.42)';
    ctx.beginPath();
    ctx.moveTo(0, this.viewH);
    const step = 40;
    for (let sx = 0; sx <= this.viewW + step; sx += step) {
      const wx = sx + parallax;
      const h =
        Math.sin(wx * 0.0022) * 44 +
        Math.sin(wx * 0.0049 + 1.2) * 22 +
        Math.cos(wx * 0.0011) * 30;
      ctx.lineTo(sx, this.viewH * 0.61 + h);
    }
    ctx.lineTo(this.viewW, this.viewH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawTerrain(ctx: CanvasRenderingContext2D, minX: number, maxX: number, bottomY: number): void {
    const step = 16;
    const startX = Math.floor(minX / step) * step;
    const endX = Math.ceil(maxX / step) * step;

    // 1. Main soil polygon path using getSoilRenderY (carves dramatic canyon pits under wooden bridges!)
    ctx.beginPath();
    ctx.moveTo(startX, bottomY);
    for (let x = startX; x <= endX; x += step) {
      ctx.lineTo(x, getSoilRenderY(x));
    }
    ctx.lineTo(endX, bottomY);
    ctx.closePath();

    // Warm dark brown soil fill
    const soilTop = this.camY - 140;
    const soilGrad = ctx.createLinearGradient(0, soilTop, 0, bottomY - 120);
    soilGrad.addColorStop(0, '#7E5734');
    soilGrad.addColorStop(0.28, '#6B492C');
    soilGrad.addColorStop(0.7, '#543820');
    soilGrad.addColorStop(1, '#362211');
    ctx.fillStyle = soilGrad;
    ctx.fill();

    // Clip craters & rocks strictly inside the brown soil body
    ctx.save();
    ctx.clip();

    const craters = this.terrain.getCratersInRange(startX, endX);
    for (const item of craters) {
      const surfaceY = getSoilRenderY(item.x);
      const iy = surfaceY + item.yOffset;
      if (iy > bottomY + 40) continue;

      if (item.variant === 'crater') {
        ctx.save();
        ctx.translate(item.x, iy);

        ctx.fillStyle = 'rgba(58, 36, 18, 0.38)';
        ctx.beginPath();
        ctx.arc(0, 0, item.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(164, 122, 82, 0.28)';
        ctx.lineWidth = Math.max(2, item.radius * 0.14);
        ctx.beginPath();
        ctx.arc(0, 0, item.radius - 1.5, 0.25, Math.PI * 0.95);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(42, 24, 11, 0.42)';
        ctx.lineWidth = Math.max(2.2, item.radius * 0.16);
        ctx.beginPath();
        ctx.arc(0, 0, item.radius - 1.5, Math.PI * 1.05, Math.PI * 1.9);
        ctx.stroke();

        ctx.restore();
      } else {
        ctx.save();
        ctx.translate(item.x, iy);
        ctx.rotate(item.rot);
        ctx.fillStyle = 'rgba(66, 48, 34, 0.65)';
        ctx.beginPath();
        ctx.ellipse(0, 0, item.radius * 1.25, item.radius * 0.82, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(148, 124, 102, 0.28)';
        ctx.beginPath();
        ctx.ellipse(-item.radius * 0.2, -item.radius * 0.18, item.radius * 0.55, item.radius * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();

    // 2. Darken deep ravine pit walls subtly behind each bridge
    const bridges = getBridgesInRange(startX, endX);
    for (const bridge of bridges) {
      this.drawBridgePitBackdrop(ctx, bridge);
    }

    // 3. Grass tufts poking up behind the main top lip (skip bridges)
    const tufts = this.terrain.getGrassTuftsInRange(startX, endX);
    for (const tuft of tufts) {
      const ty = getTerrainY(tuft.x);
      ctx.save();
      ctx.translate(tuft.x, ty + 2);
      ctx.rotate(tuft.lean);
      ctx.scale(tuft.scale, tuft.scale);
      ctx.fillStyle = '#7ED61D';
      ctx.strokeStyle = '#335E0B';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-10, 4);
      ctx.lineTo(-14, -12);
      ctx.lineTo(-4, -3);
      ctx.lineTo(0, -16);
      ctx.lineTo(5, -3);
      ctx.lineTo(13, -11);
      ctx.lineTo(10, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 4. Grass carpet layers broken cleanly across bridge pit openings
    const strokeGroundRuns = (offsetY: number, color: string, width: number) => {
      ctx.beginPath();
      let drawing = false;
      for (let x = startX; x <= endX; x += step) {
        if (getBridgeAt(x) !== null) {
          drawing = false;
          continue;
        }
        const y = getTerrainY(x) + offsetY;
        if (!drawing) {
          ctx.moveTo(x, y);
          drawing = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    strokeGroundRuns(12, '#3F2815', 10);
    strokeGroundRuns(6, '#4B9611', 16);
    strokeGroundRuns(1, '#89E624', 13);
    strokeGroundRuns(-3, '#BBFA5A', 4);
    strokeGroundRuns(-5, '#2F570A', 2.4);

    // 5. Render wooden bridges spanning the canyon pits (with live sag under jeep wheels!)
    for (const bridge of bridges) {
      this.drawWoodenBridge(ctx, bridge);
    }
  }

  private drawBridgePitBackdrop(ctx: CanvasRenderingContext2D, bridge: WoodenBridge): void {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(bridge.startX, bridge.leftY);
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const x = bridge.startX + ((bridge.endX - bridge.startX) * i) / steps;
      ctx.lineTo(x, getSoilRenderY(x));
    }
    ctx.lineTo(bridge.endX, bridge.rightY);
    ctx.closePath();

    // Soft abyss shadow fading into the sky gap beneath the planks
    const grad = ctx.createLinearGradient(0, Math.min(bridge.leftY, bridge.rightY), 0, Math.max(bridge.leftY, bridge.rightY) + 215);
    grad.addColorStop(0, 'rgba(32, 20, 10, 0.08)');
    grad.addColorStop(0.55, 'rgba(26, 15, 7, 0.36)');
    grad.addColorStop(1, 'rgba(18, 10, 5, 0.65)');
    ctx.fillStyle = grad;
    ctx.fill();

    // Dark outline along pit cliff walls
    ctx.strokeStyle = '#331F10';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const x = bridge.startX + ((bridge.endX - bridge.startX) * i) / steps;
      const y = getSoilRenderY(x);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawWoodenBridge(ctx: CanvasRenderingContext2D, bridge: WoodenBridge): void {
    const span = bridge.endX - bridge.startX;
    // Dynamic live plank deflection when jeep wheels drive across the bridge
    const carNear =
      (this.rearWheel.position.x > bridge.startX - 24 && this.rearWheel.position.x < bridge.endX + 24 && this.rearGrounded) ||
      (this.frontWheel.position.x > bridge.startX - 24 && this.frontWheel.position.x < bridge.endX + 24 && this.frontGrounded);

    const getDynamicPlankY = (px: number): number => {
      let y = getBridgeDeckY(bridge, px);
      if (carNear) {
        if (this.rearGrounded) {
          const d = Math.abs(px - this.rearWheel.position.x);
          if (d < 90) y += Math.cos((d / 90) * Math.PI * 0.5) * 6.5;
        }
        if (this.frontGrounded) {
          const d = Math.abs(px - this.frontWheel.position.x);
          if (d < 90) y += Math.cos((d / 90) * Math.PI * 0.5) * 6.5;
        }
      }
      return y;
    };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Timber abutment support posts & angled braces going into the ravine walls
    const drawPost = (px: number, topY: number) => {
      // Support leg down into pit
      ctx.fillStyle = '#5E3818';
      ctx.strokeStyle = '#241307';
      ctx.lineWidth = 3;
      ctx.fillRect(px - 8, topY - 40, 16, 125);
      ctx.strokeRect(px - 8, topY - 40, 16, 125);
      // Cap notch
      ctx.fillStyle = '#7C4B22';
      ctx.fillRect(px - 10, topY - 44, 20, 8);
      ctx.strokeRect(px - 10, topY - 44, 20, 8);
    };

    drawPost(bridge.startX + 4, bridge.leftY);
    drawPost(bridge.endX - 4, bridge.rightY);

    // Diagonal cross-braces anchored from outer posts toward underside deck
    ctx.strokeStyle = '#4A2B12';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(bridge.startX + 6, bridge.leftY + 62);
    ctx.lineTo(bridge.startX + 58, getDynamicPlankY(bridge.startX + 58) + 8);
    ctx.moveTo(bridge.endX - 6, bridge.rightY + 62);
    ctx.lineTo(bridge.endX - 58, getDynamicPlankY(bridge.endX - 58) + 8);
    ctx.stroke();

    // Hanging rope handrail curving cleanly across the span
    ctx.strokeStyle = '#3B2310';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(bridge.startX + 4, bridge.leftY - 34);
    ctx.quadraticCurveTo(
      bridge.startX + span * 0.5,
      (bridge.leftY + bridge.rightY) * 0.5 - 6 + bridge.sag * 0.8 + (carNear ? 5 : 0),
      bridge.endX - 4,
      bridge.rightY - 34
    );
    ctx.stroke();

    ctx.strokeStyle = '#C79B59';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Under-cable holding planks
    ctx.strokeStyle = '#2B190B';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    const deckSteps = 16;
    for (let i = 0; i <= deckSteps; i++) {
      const px = bridge.startX + (span * i) / deckSteps;
      const py = getDynamicPlankY(px) + 7;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Individual weathered wooden planks with nail heads
    const plankCount = bridge.planks;
    const plankW = span / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const x1 = bridge.startX + i * plankW;
      const x2 = x1 + plankW;
      const mx = (x1 + x2) * 0.5;
      const y1 = getDynamicPlankY(x1);
      const y2 = getDynamicPlankY(x2);
      const my = (y1 + y2) * 0.5;
      const ang = Math.atan2(y2 - y1, x2 - x1);

      // Vertical rope tie every 3rd plank
      if (i > 0 && i % 3 === 0) {
        const t = (mx - bridge.startX) / span;
        const cableY =
          (1 - t) * (1 - t) * (bridge.leftY - 34) +
          2 * (1 - t) * t * ((bridge.leftY + bridge.rightY) * 0.5 - 6 + bridge.sag * 0.8 + (carNear ? 5 : 0)) +
          t * t * (bridge.rightY - 34);
        ctx.strokeStyle = '#7C572B';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(mx, cableY);
        ctx.lineTo(mx, my + 2);
        ctx.stroke();
      }

      ctx.save();
      ctx.translate(mx, my + 4);
      ctx.rotate(ang);
      ctx.fillStyle = i % 2 === 0 ? '#A86E39' : '#965F2D';
      ctx.strokeStyle = '#2A1608';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.roundRect(-plankW * 0.49, -6.5, plankW * 0.98, 13, 2.5);
      ctx.fill();
      ctx.stroke();

      // Sunlit wood grain highlight
      ctx.fillStyle = 'rgba(255, 224, 178, 0.24)';
      ctx.fillRect(-plankW * 0.42, -4.5, plankW * 0.84, 3);

      // Iron bolt/nail heads
      ctx.fillStyle = '#332A24';
      ctx.beginPath();
      ctx.arc(-plankW * 0.32, 0.5, 1.8, 0, Math.PI * 2);
      ctx.arc(plankW * 0.32, 0.5, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawDistanceMarkers(ctx: CanvasRenderingContext2D, minX: number, maxX: number): void {
    const startM = Math.max(100, Math.floor(((minX - this.startX) / PIXELS_PER_METER) / 100) * 100);
    const endM = Math.ceil(((maxX - this.startX) / PIXELS_PER_METER) / 100) * 100;
    for (let m = startM; m <= endM; m += 100) {
      const mx = this.startX + m * PIXELS_PER_METER;
      if (mx < minX - 40 || mx > maxX + 40) continue;
      const my = getTerrainY(mx);
      const reached = this.lastCheckpoint >= m;

      ctx.save();
      ctx.translate(mx, my);
      // Tall checkpoint pole
      ctx.fillStyle = '#8F5B32';
      ctx.strokeStyle = '#2B180B';
      ctx.lineWidth = 2.6;
      ctx.fillRect(-4, -84, 8, 84);
      ctx.strokeRect(-4, -84, 8, 84);

      // Waving checkered racing flag on top!
      const wave = Math.sin(this.worldTime * 6 + m * 0.1) * 3.5;
      ctx.save();
      ctx.translate(4, -82);
      ctx.fillStyle = reached ? '#A3F730' : '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(18, wave, 36, 4 + wave * 0.5);
      ctx.lineTo(36, 22 + wave * 0.5);
      ctx.quadraticCurveTo(18, 18 + wave, 0, 20);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Checkered squares
      ctx.fillStyle = '#1E1915';
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 4; c++) {
          if ((r + c) % 2 === 0) {
            ctx.fillRect(c * 8.5 + 1, r * 9.5 + 1.5 + wave * (c / 6), 8, 8.5);
          }
        }
      }
      ctx.restore();

      // Distance sign plaque
      ctx.fillStyle = reached ? '#E8FFB5' : '#FFF8E1';
      ctx.beginPath();
      ctx.roundRect(-28, -56, 56, 25, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#2B180B';
      ctx.font = '800 15px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${m}m`, 0, -43);
      ctx.restore();
    }
  }

  private drawCollectibles(ctx: CanvasRenderingContext2D, minX: number, maxX: number): void {
    // Gold coins (exact bold cartoon style matching screenshot with 5 / 25 / 100 / 500)
    for (const coin of this.terrain.getCoins()) {
      if (coin.collected || coin.x < minX - 60 || coin.x > maxX + 60) continue;
      const bob = Math.sin(this.worldTime * 3.8 + coin.phase) * 3.5;
      this.drawCoin(ctx, coin.x, coin.y + bob, coin.value);
    }

    // Red fuel jerrycans
    for (const fuel of this.terrain.getFuels()) {
      if (fuel.collected || fuel.x < minX - 60 || fuel.x > maxX + 60) continue;
      const bob = Math.sin(this.worldTime * 3.2 + fuel.phase) * 5;
      const pulse = 1 + Math.sin(this.worldTime * 5 + fuel.phase) * 0.04;
      this.drawFuelCan(ctx, fuel.x, fuel.y + bob, pulse);
    }

    // Blue diamond gems
    for (const gem of this.terrain.getGems()) {
      if (gem.collected || gem.x < minX - 60 || gem.x > maxX + 60) continue;
      const bob = Math.sin(this.worldTime * 4.2 + gem.phase) * 4.5;
      this.drawGem(ctx, gem.x, gem.y + bob, gem.phase);
    }
  }

  private drawCoin(ctx: CanvasRenderingContext2D, x: number, y: number, value: number): void {
    const r = 21.5;
    ctx.save();
    ctx.translate(x, y);

    // Outer dark ink circle
    ctx.fillStyle = '#E8A400';
    ctx.strokeStyle = '#3D2206';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Bright golden face gradient
    const g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, '#FFF176');
    g.addColorStop(0.5, '#FFD01C');
    g.addColorStop(1, '#E09B00');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r - 3.8, 0, Math.PI * 2);
    ctx.fill();

    // Inner coin rim
    ctx.strokeStyle = '#B87800';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r - 5, 0, Math.PI * 2);
    ctx.stroke();

    // Top sheen crescent
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath();
    ctx.ellipse(-5, -9, 9, 4, -0.35, 0, Math.PI * 2);
    ctx.fill();

    // Crisp embossed coin value
    ctx.fillStyle = '#7A4300';
    ctx.font = value >= 100 ? '800 17px "Barlow Condensed", sans-serif' : '800 20px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(value), 0, 1.5);

    ctx.restore();
  }

  private drawFuelCan(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // Subtle soft glow behind fuel can so it pops against sky & grass
    const glow = ctx.createRadialGradient(0, 0, 8, 0, 0, 34);
    glow.addColorStop(0, 'rgba(255, 70, 70, 0.36)');
    glow.addColorStop(1, 'rgba(255, 70, 70, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(0.06);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Spout on top-right
    ctx.fillStyle = '#D91C1C';
    ctx.strokeStyle = '#1E0E0B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(8, -16);
    ctx.lineTo(14, -24);
    ctx.lineTo(20, -21);
    ctx.lineTo(15, -13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cap
    ctx.fillStyle = '#2B2B2B';
    ctx.beginPath();
    ctx.roundRect(12, -26, 9, 5, 2);
    ctx.fill();
    ctx.stroke();

    // Main jerrycan body
    const bodyGrad = ctx.createLinearGradient(-16, -16, 16, 20);
    bodyGrad.addColorStop(0, '#FF4747');
    bodyGrad.addColorStop(0.55, '#E21E1E');
    bodyGrad.addColorStop(1, '#A61111');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.roundRect(-17, -18, 34, 38, 6);
    ctx.fill();
    ctx.stroke();

    // Handle cutout on top left
    ctx.fillStyle = '#8CDFFF';
    ctx.beginPath();
    ctx.roundRect(-11, -13, 14, 6, 3);
    ctx.fill();
    ctx.strokeStyle = '#1E0E0B';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Iconic embossed cross/X panel on jerrycan side
    ctx.strokeStyle = '#8B0B0B';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-11, -2, 22, 16, 3);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-7, 2);
    ctx.lineTo(7, 10);
    ctx.moveTo(7, 2);
    ctx.lineTo(-7, 10);
    ctx.stroke();

    // Specular highlight
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath();
    ctx.roundRect(-13, -1, 4, 15, 2);
    ctx.fill();

    ctx.restore();
  }

  private drawGem(ctx: CanvasRenderingContext2D, x: number, y: number, phase: number): void {
    ctx.save();
    ctx.translate(x, y);

    const glow = ctx.createRadialGradient(0, 0, 5, 0, 0, 28);
    glow.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0D2F45';
    ctx.lineWidth = 2.8;

    // Classic faceted diamond silhouette
    ctx.fillStyle = '#2BB8F2';
    ctx.beginPath();
    ctx.moveTo(-10, -14);
    ctx.lineTo(10, -14);
    ctx.lineTo(18, -3);
    ctx.lineTo(0, 17);
    ctx.lineTo(-18, -3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner bright top facet
    ctx.fillStyle = '#99E9FF';
    ctx.beginPath();
    ctx.moveTo(-8, -12);
    ctx.lineTo(8, -12);
    ctx.lineTo(6, -3);
    ctx.lineTo(-6, -3);
    ctx.closePath();
    ctx.fill();

    // Lower left facet shadow
    ctx.fillStyle = '#1888CC';
    ctx.beginPath();
    ctx.moveTo(-16, -3);
    ctx.lineTo(-6, -3);
    ctx.lineTo(0, 15);
    ctx.closePath();
    ctx.fill();

    // Facet dividing lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-17, -3);
    ctx.lineTo(17, -3);
    ctx.moveTo(-6, -3);
    ctx.lineTo(0, 15);
    ctx.moveTo(6, -3);
    ctx.lineTo(0, 15);
    ctx.stroke();

    // Twinkling sparkle
    const twinkle = Math.max(0, Math.sin(this.worldTime * 6 + phase));
    if (twinkle > 0.3) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      const s = 4.5 * twinkle;
      ctx.moveTo(-10, -9 - s);
      ctx.lineTo(-10 + s * 0.35, -9 - s * 0.35);
      ctx.lineTo(-10 + s, -9);
      ctx.lineTo(-10 + s * 0.35, -9 + s * 0.35);
      ctx.lineTo(-10, -9 + s);
      ctx.lineTo(-10 - s * 0.35, -9 + s * 0.35);
      ctx.lineTo(-10 - s, -9);
      ctx.lineTo(-10 - s * 0.35, -9 - s * 0.35);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  private drawJeep(ctx: CanvasRenderingContext2D): void {
    const cx = this.chassis.position.x;
    const cy = this.chassis.position.y;
    const ang = this.chassis.angle;
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);

    const toWorld = (lx: number, ly: number) => ({
      x: cx + lx * cos - ly * sin,
      y: cy + lx * sin + ly * cos,
    });

    // 1. Coil spring suspension struts connecting wheel arches to hubs
    this.drawCoilSpring(ctx, toWorld(-WHEEL_OFFSET_X, 6), this.rearWheel.position);
    this.drawCoilSpring(ctx, toWorld(WHEEL_OFFSET_X, 6), this.frontWheel.position);

    // 2. Chassis + Driver + Whip Antenna
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);

    // Rear whip antenna (bends smoothly with speed/acceleration!)
    ctx.strokeStyle = '#1E1410';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-48, -10);
    ctx.quadraticCurveTo(-50 - this.antennaBend * 0.5, -36, -54 - this.antennaBend, -64);
    ctx.stroke();

    // Small tip ball on antenna
    ctx.fillStyle = '#E82424';
    ctx.beginPath();
    ctx.arc(-54 - this.antennaBend, -64, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Tailpipe exhaust
    ctx.fillStyle = '#4B5563';
    ctx.strokeStyle = '#1C1410';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-72, 4, 14, 7, 2);
    ctx.fill();
    ctx.stroke();

    // Driver body & bobbing head (behind windshield & door lip!)
    this.drawDriver(ctx);

    // Rollbar behind driver
    ctx.strokeStyle = '#1F1612';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-54, -10);
    ctx.lineTo(-42, -32);
    ctx.lineTo(-28, -32);
    ctx.lineTo(-24, -10);
    ctx.stroke();

    ctx.strokeStyle = '#B81414';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Windshield frame & glossy blue-white glass
    ctx.strokeStyle = '#1E1210';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(14, -10);
    ctx.lineTo(29, -30);
    ctx.stroke();

    ctx.strokeStyle = '#AEEBFF';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(16, -12);
    ctx.lineTo(28, -28);
    ctx.stroke();

    // Main red cartoon jeep body
    const bodyGrad = ctx.createLinearGradient(0, -18, 0, 18);
    bodyGrad.addColorStop(0, '#FF4747');
    bodyGrad.addColorStop(0.35, '#E41F1F');
    bodyGrad.addColorStop(1, '#9E1010');

    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = '#1C100E';
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.moveTo(-62, 13);
    ctx.lineTo(-64, -8);
    ctx.quadraticCurveTo(-64, -13, -57, -13);
    // Open cockpit rim
    ctx.lineTo(-18, -12);
    ctx.lineTo(-16, -4);
    ctx.lineTo(12, -4);
    ctx.lineTo(15, -13);
    // Sloped hood
    ctx.lineTo(54, -12);
    ctx.quadraticCurveTo(64, -12, 65, -2);
    ctx.lineTo(65, 13);
    // Wheel well cutouts along underside
    ctx.lineTo(59, 13);
    ctx.quadraticCurveTo(44, -2, 26, 13);
    ctx.lineTo(-26, 13);
    ctx.quadraticCurveTo(-43, -2, -59, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glossy top hood & door highlight stripe
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.beginPath();
    ctx.roundRect(18, -9.5, 38, 4.5, 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(-56, -10.5, 32, 4, 2);
    ctx.fill();

    // Door seam line & handle
    ctx.strokeStyle = '#750B0B';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-14, -2);
    ctx.lineTo(-14, 10);
    ctx.moveTo(14, -2);
    ctx.lineTo(14, 10);
    ctx.stroke();

    ctx.fillStyle = '#2B2B2B';
    ctx.fillRect(-8, -1, 8, 3);

    // Steering wheel visible inside cockpit
    ctx.strokeStyle = '#1E1410';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(13, -10);
    ctx.lineTo(5, -17);
    ctx.stroke();

    // Front headlight & bumper bar
    ctx.fillStyle = '#FFF59D';
    ctx.strokeStyle = '#1C100E';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(63.5, -2, 3.5, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#374151';
    ctx.beginPath();
    ctx.roundRect(62, 5, 7, 8, 2);
    ctx.fill();
    ctx.stroke();

    // Rear spare bump/tail light
    ctx.fillStyle = '#FF9933';
    ctx.beginPath();
    ctx.roundRect(-66, -4, 4, 9, 1);
    ctx.fill();
    ctx.stroke();

    // Dark undercarriage shadow bar
    ctx.fillStyle = '#261B16';
    ctx.fillRect(-26, 9, 52, 6);

    ctx.restore();

    // 3. Draw both rotating rubber off-road wheels ON TOP of wheel wells
    this.drawWheel(ctx, this.rearWheel);
    this.drawWheel(ctx, this.frontWheel);
  }

  private drawDriver(ctx: CanvasRenderingContext2D): void {
    // Torso / shirt seated in cockpit
    ctx.save();
    ctx.strokeStyle = '#1C100E';
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';

    // Shirt torso
    ctx.fillStyle = '#C94B4B';
    ctx.beginPath();
    ctx.roundRect(-15, -28, 18, 24, 6);
    ctx.fill();
    ctx.stroke();

    // Arm holding steering wheel
    ctx.strokeStyle = '#1C100E';
    ctx.lineWidth = 7.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, -20);
    ctx.lineTo(8, -15);
    ctx.stroke();

    ctx.strokeStyle = '#E0B490';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(-4, -20);
    ctx.lineTo(8, -15);
    ctx.stroke();

    // Spring-bobbing head!
    const hx = -6 + this.headBobX;
    const hy = -42 + this.headBobY;
    const headTilt = this.headBobX * 0.045;

    // Neck connecting torso to bobbing head
    ctx.strokeStyle = '#1C100E';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(-6, -24);
    ctx.lineTo(hx, hy + 8);
    ctx.stroke();
    ctx.strokeStyle = '#E5B996';
    ctx.lineWidth = 5.5;
    ctx.stroke();

    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(headTilt);

    // Face / head
    ctx.fillStyle = '#ECC19E';
    ctx.strokeStyle = '#1C100E';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cartoon nose facing right
    ctx.fillStyle = '#E6B288';
    ctx.beginPath();
    ctx.arc(11.5, 1.5, 3.8, -Math.PI * 0.5, Math.PI * 0.55);
    ctx.fill();
    ctx.stroke();

    // Expressive eye (wider if airborne or upside down!)
    const scared =
      this.airTime > 0.65 ||
      Math.abs(this.normalizeAngle(this.chassis.angle)) > Math.PI * 0.45 ||
      this.gameOverReason === 'HEAD_CRUSH';
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(6.5, -2, scared ? 4 : 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1C100E';
    ctx.beginPath();
    ctx.arc(7.5, -2, 1.4, 0, Math.PI * 2);
    ctx.fill();

    // Mouth (happy grin normally, surprised O when flying/crashing)
    ctx.strokeStyle = '#1C100E';
    ctx.lineWidth = 2;
    if (scared) {
      ctx.fillStyle = '#5B1919';
      ctx.beginPath();
      ctx.ellipse(6.5, 6, 3.2, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(5, 4.5, 4, 0.15, Math.PI * 0.58);
      ctx.stroke();
    }

    // Iconic red baseball cap facing right
    ctx.fillStyle = '#C92C2C';
    ctx.strokeStyle = '#1C100E';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(-1, -4, 12.2, Math.PI, Math.PI * 2);
    ctx.lineTo(11, -3);
    ctx.lineTo(-13, -3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cap brim
    ctx.fillStyle = '#9E1A1A';
    ctx.beginPath();
    ctx.moveTo(4, -5);
    ctx.quadraticCurveTo(14, -6, 17.5, -2);
    ctx.lineTo(14, -1);
    ctx.lineTo(4, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle ear & brown hair tuft
    ctx.fillStyle = '#6B4226';
    ctx.beginPath();
    ctx.roundRect(-10, -3, 5, 6, 2);
    ctx.fill();
    ctx.fillStyle = '#E6B288';
    ctx.beginPath();
    ctx.arc(-3, 2, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
    ctx.restore();
  }

  private drawCoilSpring(
    ctx: CanvasRenderingContext2D,
    top: { x: number; y: number },
    bottom: { x: number; y: number }
  ): void {
    const dx = bottom.x - top.x;
    const dy = bottom.y - top.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return;

    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.translate(top.x, top.y);
    ctx.rotate(ang);

    // Inner damper rod
    ctx.strokeStyle = '#2B3036';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(len, 0);
    ctx.stroke();

    // Zig-zag metallic coil spring — visually compresses wider & brighter when absorbing landings!
    const restLen = 30;
    const compression = Math.max(0, Math.min(1, (restLen - len) / 16));
    const coils = 5;
    const amp = 6.2 + compression * 4.0;
    ctx.strokeStyle = '#1C1410';
    ctx.lineWidth = 5.4 + compression * 1.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let i = 1; i <= coils * 2 - 1; i++) {
      const px = (i / (coils * 2)) * len;
      const py = i % 2 === 0 ? -amp : amp;
      ctx.lineTo(px, py);
    }
    ctx.lineTo(len, 0);
    ctx.stroke();

    ctx.strokeStyle = compression > 0.45 ? '#FDE047' : '#CBD5E1';
    ctx.lineWidth = 2.6 + compression * 0.6;
    ctx.stroke();

    ctx.restore();
  }

  private drawWheel(ctx: CanvasRenderingContext2D, wheel: Matter.Body): void {
    ctx.save();
    ctx.translate(wheel.position.x, wheel.position.y);
    ctx.rotate(wheel.angle);

    // Thick rubber tire body
    ctx.fillStyle = '#2B2E33';
    ctx.strokeStyle = '#121315';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(0, 0, WHEEL_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Tire tread notches around perimeter so spinning reads clearly
    const treads = 10;
    ctx.fillStyle = '#16181A';
    for (let i = 0; i < treads; i++) {
      const a = (i / treads) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.fillRect(-3.2, -WHEEL_RADIUS - 1, 6.4, 4.5);
      ctx.restore();
    }

    // Sidewall ring
    ctx.strokeStyle = '#5B636E';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, 0, WHEEL_RADIUS - 5.5, 0, Math.PI * 2);
    ctx.stroke();

    // Metallic rim disc
    const rimGrad = ctx.createRadialGradient(-3, -3, 2, 0, 0, 13);
    rimGrad.addColorStop(0, '#F1F5F9');
    rimGrad.addColorStop(0.65, '#B0B8C1');
    rimGrad.addColorStop(1, '#646E78');
    ctx.fillStyle = rimGrad;
    ctx.strokeStyle = '#1F2328';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Alloy spoke holes (5-spoke look)
    ctx.fillStyle = '#2B2E33';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 7.8, Math.sin(a) * 7.8, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center hub cap
    ctx.fillStyle = '#E5E7EB';
    ctx.strokeStyle = '#1F2328';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, layer: 'behind' | 'front'): void {
    for (const p of this.particles) {
      const isBehind = p.kind === 'smoke' || p.kind === 'flame';
      if ((layer === 'behind') !== isBehind) continue;

      const t = p.life / p.maxLife;
      const alpha = p.alpha * (1 - t);
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = p.color;

      if (p.kind === 'spark' || p.kind === 'gem') {
        ctx.translate(p.x, p.y);
        ctx.rotate(t * Math.PI);
        ctx.fillRect(-p.size * 0.5, -p.size * 0.5, p.size, p.size);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D): void {
    for (const ft of this.floatingTexts) {
      const t = ft.life / ft.maxLife;
      const alpha = t > 0.65 ? (1 - t) / 0.35 : 1;
      const pop = t < 0.12 ? 0.65 + (t / 0.12) * 0.45 : 1.05 - Math.min(0.05, (t - 0.12) * 0.25);
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(ft.x, ft.y);
      ctx.scale(ft.scale * pop, ft.scale * pop);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 26px "Barlow Condensed", sans-serif';
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ft.stroke;
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, 0, 0);

      if (ft.subText) {
        ctx.font = '800 22px "Barlow Condensed", sans-serif';
        ctx.lineWidth = 5;
        ctx.strokeText(ft.subText, 0, 24);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(ft.subText, 0, 24);
      }
      ctx.restore();
    }
  }
}
