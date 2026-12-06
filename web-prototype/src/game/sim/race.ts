import RAPIER from "@dimforge/rapier3d-compat";
import { compoundById, getSeries, type CarClassConfig, type SeriesConfig, type TeamConfig } from "../config/series.ts";
import { forwardDelta, mulberry32, quatFromYaw, rotateQuat, wrapRange, type Quat } from "../math.ts";
import type { Track } from "../track/circuit.ts";
import type {
  CarPhase,
  CarPublic,
  CompoundId,
  LightState,
  PitLive,
  PitReport,
  RaceResult,
  ResultRow,
  SessionPhase,
  StartOptions,
  WheelFault,
} from "../types.ts";
import { DamageModel } from "./damage.ts";
import { driveDecision, type Traffic } from "./driver.ts";
import { planPitStop, releaseIsUnsafe, stopLabel, wheelService, type PitStopPlan } from "./pitstop.ts";
import { buildForecast, localWetness, paceAt, slickCompound, tickWeather } from "./weather.ts";
import {
  CAR,
  driveChassis,
  GROUND,
  holdKinematic,
  interactionGroups,
  setCrashPhysicsEnabled,
  spawnChassis,
  wakeDynamic,
  WALL,
  type Chassis,
} from "./vehicle.ts";

const DEBRIS = 0x0008;

interface PitRecord {
  lap: number;
  from: CompoundId;
  to: CompoundId;
  duration: number;
  wheels: [number, number, number, number];
  faults: [WheelFault, WheelFault, WheelFault, WheelFault];
  wing: boolean;
  underSc: boolean;
  penaltyNote: string;
}

interface SimCar {
  id: number;
  team: TeamConfig;
  teamIndex: number;
  driverIndex: number;
  player: boolean;
  chassis: Chassis;
  damage: DamageModel;
  skillPace: number;
  aggression: number;
  consistency: number;
  reaction: number;
  pitJitter: number;
  plan: { lap: number; compound: CompoundId }[];
  nextStop: number;
  s: number;
  hint: number;
  lateral: number;
  progress: number;
  lapsCompleted: number;
  lapStart: number;
  lastLap: number | null;
  bestLap: number | null;
  sector: 0 | 1 | 2;
  sectorStart: number;
  lastSectors: [number | null, number | null, number | null];
  compound: CompoundId;
  wear: [number, number, number, number];
  stintProgress: number;
  fuelKg: number;
  phase: CarPhase;
  pitArmed: boolean;
  pitCompound: CompoundId | null;
  pitStopUntil: number;
  pitStarted: number;
  pitLaneEntered: number;
  stop: PitStopPlan | null;
  holdExtra: number;
  releaseChecked: boolean;
  penaltyKind: PitLive["penalty"];
  penaltyNote: string;
  penaltyUntil: number;
  driveThrough: boolean;
  driveThroughPending: boolean;
  /** Set once the penalty pass itself has gone through the lane. */
  servedDriveThrough: boolean;
  stacking: boolean;
  lastPit: PitReport | null;
  refuelTo: number;
  pits: PitRecord[];
  releaseTime: number;
  gridX: number;
  gridZ: number;
  gridYaw: number;
  stamps: Map<number, number>;
  speed: number;
  steer: number;
  brake: number;
  wheelSpin: number;
  stuck: number;
  recoveries: number;
  repairWing: boolean;
  retired: boolean;
  inverted: number;
  pitNudges: number;
  extricated: boolean;
  peakAbsLat: number;
  noise: number;
  noiseTimer: number;
  defendSide: number;
  defendUntil: number;
  lastImpact: number;
  finished: boolean;
  finishTime: number;
  finishProgress: number;
  /** True once the car has been timed across the full race distance. */
  timedFinish: boolean;
  crossed: boolean;
  crossedEntry: boolean;
  pub: CarPublic;
}

const yawQ: Quat = { x: 0, y: 0, z: 0, w: 1 };
const scratch = { x: 0, y: 0, z: 0 };

export interface RaceHooks {
  track: Track;
  options: StartOptions;
}

/**
 * One race. Cars are Rapier bodies; the player only calls the pitwall.
 * `enableCrashPhysics()` is the M2 switch: same bodies, unlocked roll/pitch,
 * and DamageModel starts spending the impacts it already records.
 */
export class RaceSession {
  readonly track: Track;
  readonly series: SeriesConfig;
  readonly cls: CarClassConfig;
  readonly laps: number;
  readonly seed: number;
  readonly cars: CarPublic[];
  readonly order: number[] = [];
  readonly playerIds: number[] = [];
  phase: SessionPhase = "prestart";
  raceTime = 0;
  lights: LightState = { lit: 0, out: false, phase: "prestart" };
  result: RaceResult | null = null;
  crashPhysics = true;
  flag: "green" | "yellow" | "sc" = "green";
  incident: { x: number; y: number; z: number } | null = null;
  readonly sparks: { x: number; y: number; z: number; life: number }[] = [];
  readonly debrisView: { id: number; x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number; color: string }[] = [];
  sc: { x: number; y: number; z: number; yaw: number; visible: boolean } = { x: 0, y: 0, z: 0, yaw: 0, visible: false };
  /** Pit-box camera, filled while any car is up on the jacks. */
  pitCam: { x: number; y: number; z: number; lookX: number; lookY: number; lookZ: number } | null = null;
  readonly forecast: number[];
  rain = 0;
  wetness = 0;
  lineDry = 0;

  private readonly world: RAPIER.World;
  private readonly sim: SimCar[];
  private readonly lightTimes: number[];
  private readonly lightsOutAt: number;
  private chequeredAt = 0;
  private rng: () => number;
  private scClearSince = 0;
  private crashSite: { x: number; y: number; z: number } | null = null;
  private scS = 0;
  private scRunning = false;
  private incidentUntil = 0;
  private nextDebrisId = 1;
  private readonly debris: {
    id: number;
    body: RAPIER.RigidBody;
    color: string;
    born: number;
  }[] = [];

  constructor(track: Track, options: StartOptions) {
    const series = getSeries(options.seriesId);
    if (!series.available) throw new Error(`${series.name} is not in this build`);
    if (!series.teams.length) throw new Error(`${series.name} has no teams`);
    this.track = track;
    this.series = series;
    this.cls = series.classes[0];
    this.laps = options.laps;
    this.seed = options.seed ?? (Date.now() % 1_000_000_000);
    this.rng = mulberry32(this.seed);
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = 1 / 60;
    this.world.numSolverIterations = 6;
    this.buildStatic();
    this.sim = this.buildField(options);
    this.cars = this.sim.map((c) => c.pub);
    this.lightTimes = [];
    let t = 0.45;
    for (const gap of [0.62, 0.5, 0.5, 0.5, 0.5]) {
      t += gap;
      this.lightTimes.push(t);
    }
    this.lightsOutAt = this.lightTimes[4] + 0.4 + this.rng() * 0.7;
    for (const car of this.sim) {
      car.releaseTime = this.lightsOutAt + car.reaction;
      car.lapStart = this.lightsOutAt;
      car.sectorStart = this.lightsOutAt;
    }
    this.forecast = buildForecast(this.laps, this.seed);
    this.refreshHud();
  }

  /** Force a wet race for the forecast strip and the rain camera. */
  debugSoak(): void {
    this.rain = 0.9;
    this.wetness = 0.66;
    this.lineDry = 0.2;
    for (let i = 0; i < this.forecast.length; i++) this.forecast[i] = 0.9;
  }

  carWetness(lateral: number): number {
    return localWetness(this.wetness, this.lineDry, Math.abs(lateral) < 1.5);
  }

  /** Unlock roll and pitch and let recorded impacts start costing pace. */
  enableCrashPhysics(): void {
    this.crashPhysics = true;
    for (const car of this.sim) {
      car.damage.crashPhysics = true;
      if (car.phase === "racing" || car.phase === "pit-lane" || car.phase === "pit-exit") {
        setCrashPhysicsEnabled(car.chassis.body, true);
      }
    }
  }

  /** Player request. The stop fits a new front wing and runs longer. */
  repairFrontWing(id: number): void {
    const car = this.sim[id];
    if (!car?.player || car.retired || car.finished) return;
    if (car.phase === "pit-lane" || car.phase === "pit-stop" || car.phase === "pit-exit") return;
    car.repairWing = !car.repairWing;
    if (car.repairWing && !car.pitArmed) {
      car.pitArmed = true;
      car.pitCompound = car.compound;
    }
    car.pub.repairWing = car.repairWing;
    car.pub.pitArmed = car.pitArmed;
    car.pub.pitCompound = car.pitCompound;
  }

  /**
   * Debug. Kicks a car at the outside wall so a crash, the damage card,
   * and the safety car can be filmed without waiting on a real incident.
   */
  debugForceCrash(id?: number): void {
    const car = this.sim[id ?? this.playerIds[0] ?? 0];
    if (!car || car.retired || car.phase === "grid" || car.phase === "finished") return;
    const side = car.id % 2 === 0 ? 1 : -1;
    const pose = this.track.pointAt(car.s, side * (this.track.wallLat - 1.2));
    car.chassis.body.setTranslation({ x: pose.x, y: this.cls.rideHeight + 0.15, z: pose.z }, true);
    quatFromYaw(pose.yaw, yawQ);
    car.chassis.body.setRotation(yawQ, true);
    car.chassis.body.setLinvel({ x: pose.nx * side * 36, y: 0.6, z: pose.nz * side * 36 }, true);
    car.chassis.body.setAngvel({ x: side * 0.8, y: side * 1.4, z: 0.4 }, true);
  }

  armPit(id: number, compound: CompoundId): void {
    const car = this.sim[id];
    if (!car?.player || car.finished) return;
    if (car.phase === "pit-lane" || car.phase === "pit-stop" || car.phase === "pit-exit") return;
    if (car.pitArmed && car.pitCompound === compound) {
      car.pitArmed = false;
      car.pitCompound = null;
      return;
    }
    car.pitArmed = true;
    car.pitCompound = compound;
  }

  /** Box both of the player's cars. The one that arrives second waits outside the box. */
  armStack(id: number): void {
    const car = this.sim[id];
    if (!car?.player || car.retired || car.finished) return;
    const compound = car.pitCompound ?? "medium";
    for (const mate of this.sim) {
      if (!mate.player || mate.teamIndex !== car.teamIndex || mate.retired || mate.finished) continue;
      if (mate.phase === "pit-lane" || mate.phase === "pit-stop" || mate.phase === "pit-exit") continue;
      mate.pitArmed = true;
      mate.pitCompound = compound;
    }
  }

  /**
   * Place a car in its pit box, or stacked behind a teammate.
   * `commit` starts the stop on the marks. Used by the pit-stop test and the demo.
   */
  debugOpenPit(id: number, compound: CompoundId, opts?: { commit?: boolean; behind?: boolean; wing?: boolean }): void {
    const car = this.sim[id];
    if (!car || car.retired || car.finished) return;
    if (this.phase === "prestart" || !this.lights.out) {
      this.raceTime = Math.max(this.raceTime, this.lightsOutAt);
      this.lights.out = true;
      this.lights.lit = 0;
      this.phase = "green";
    }
    const box = this.boxFor(car);
    const back = opts?.behind ? 16 : 2.2;
    const pose = this.track.pointAt(box.sTrack - back, this.track.pit.lateral);
    const proj = this.track.project(pose.x, pose.z, 0);
    car.phase = "pit-lane";
    car.pitArmed = true;
    car.pitCompound = compound;
    car.repairWing = Boolean(opts?.wing);
    car.pitLaneEntered = this.raceTime;
    car.s = proj.s;
    car.hint = proj.index;
    car.lateral = proj.lateral;
    car.speed = opts?.commit ? 0 : 3;
    car.stuck = 0;
    car.inverted = 0;
    car.stacking = false;
    wakeDynamic(car.chassis.body, this.crashPhysics);
    car.chassis.body.setTranslation({ x: pose.x, y: this.cls.rideHeight, z: pose.z }, true);
    quatFromYaw(pose.yaw, yawQ);
    car.chassis.body.setRotation(yawQ, true);
    car.chassis.body.setLinvel({ x: pose.tx * car.speed, y: 0, z: pose.tz * car.speed }, true);
    car.chassis.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    if (opts?.commit) this.beginStop(car);
  }

  dispose(): void {
    this.world.free();
  }

  step(dt: number): void {
    if (this.phase === "complete") return;
    this.raceTime += dt;
    this.updateLights();
    const length = this.track.length;

    for (const car of this.sim) {
      car.crossed = false;
      car.crossedEntry = false;
      if (car.phase === "grid") {
        holdKinematic(car.chassis.body, car.gridX, this.cls.rideHeight, car.gridZ, car.gridYaw);
        if (this.lights.out && this.raceTime >= car.releaseTime) {
          wakeDynamic(car.chassis.body, this.crashPhysics);
          car.phase = "racing";
        }
        continue;
      }
      if (car.phase === "pit-stop") {
        const box = this.boxFor(car);
        holdKinematic(car.chassis.body, box.x, this.cls.rideHeight, box.z, box.yaw);
        car.speed = 0;
        this.advanceStop(car);
        continue;
      }
      if (car.phase === "finished") {
        this.coastFinished(car, dt);
        continue;
      }
      this.driveCar(car, dt);
    }

    this.world.step();
    this.collectImpacts();

    for (const car of this.sim) {
      if (car.phase === "grid" || car.phase === "pit-stop" || car.phase === "finished") continue;
      this.integrateCar(car, dt, length);
    }

    if (this.phase === "green" && this.sim.some((c) => c.progress >= this.laps * length)) {
      this.phase = "chequered";
      this.chequeredAt = this.raceTime;
    }
    for (const car of this.sim) {
      if (car.finished) continue;
      const done = car.progress >= this.laps * length;
      const tookFlag = this.phase === "chequered" && car.crossed && this.raceTime > this.chequeredAt;
      if (done || tookFlag) this.finishCar(car);
    }
    if (this.phase === "chequered" && this.raceTime - this.chequeredAt > 100) {
      for (const car of this.sim) if (!car.finished) this.finishCar(car);
    }
    this.updateSafety();
    this.tickRain(dt);
    if (this.phase === "chequered" && this.sim.every((c) => c.finished || c.retired)) {
      this.phase = "complete";
      this.result = this.buildResult();
    }
    this.refreshHud();
    this.lights.phase = this.phase;
  }

  private buildStatic(): void {
    const ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    ground.userData = { kind: "ground" };
    const b = this.track.bounds;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid((b.maxX - b.minX) / 2 + 500, 1, (b.maxZ - b.minZ) / 2 + 500)
        .setTranslation(cx, -1, cz)
        .setFriction(0.15)
        .setCollisionGroups(interactionGroups(GROUND, CAR)),
      ground,
    );
    const walls = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    walls.userData = { kind: "wall" };
    for (const w of this.track.walls) {
      quatFromYaw(w.yaw, yawQ);
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(w.hx, w.hy, w.hz)
          .setTranslation(w.x, w.y, w.z)
          .setRotation({ x: yawQ.x, y: yawQ.y, z: yawQ.z, w: yawQ.w })
          .setFriction(0.3)
          .setRestitution(0.02)
          .setCollisionGroups(interactionGroups(WALL, CAR)),
        walls,
      );
    }
  }

  private buildField(options: StartOptions): SimCar[] {
    const rand = this.rng;
    const entrants = this.series.teams.flatMap((team, teamIndex) =>
      team.drivers.map((driver, driverIndex) => ({
        team,
        teamIndex,
        driver,
        driverIndex,
        key: driver.pace * team.carPace + (rand() - 0.5) * 0.008,
      })),
    );
    entrants.sort((a, b) => b.key - a.key);
    const playerTeam = options.teamId;
    return entrants.map((e, id) => {
      const slot = this.track.grid[id];
      const player = e.team.id === playerTeam;
      if (player) this.playerIds.push(id);
      const startCompound: CompoundId = player
        ? options.compounds[e.driverIndex] ?? "medium"
        : pickStartCompound(rand);
      const plan = planStops(this.laps, startCompound, rand);
      const chassis = spawnChassis(this.world, this.cls, slot.x, slot.z, slot.yaw, id);
      const progress = slot.s - this.track.length;
      const pub = blankPublic(id, e.team, e.teamIndex, e.driverIndex, e.driver.name, player, startCompound);
      const pose = this.track.project(slot.x, slot.z, 0);
      return {
        id,
        team: e.team,
        teamIndex: e.teamIndex,
        driverIndex: e.driverIndex,
        player,
        chassis,
        damage: Object.assign(new DamageModel(), { crashPhysics: true }),
        skillPace: e.driver.pace * e.team.carPace,
        aggression: e.driver.aggression,
        consistency: e.driver.consistency,
        reaction: 0.17 + (1 - e.driver.pace) * 5.2 + rand() * 0.06,
        pitJitter: rand() * 0.42,
        plan,
        nextStop: 0,
        s: pose.s > this.track.length * 0.5 ? pose.s : slot.s,
        hint: pose.index,
        lateral: slot.lateral,
        progress,
        lapsCompleted: 0,
        lapStart: 0,
        lastLap: null,
        bestLap: null,
        sector: 2,
        sectorStart: 0,
        lastSectors: [null, null, null],
        compound: startCompound,
        wear: [0, 0, 0, 0],
        stintProgress: progress,
        fuelKg: Math.min(this.cls.fuelCapacityKg, this.laps * this.cls.fuelKgPerLap * 1.16 + 1.5),
        phase: "grid",
        pitArmed: false,
        pitCompound: null,
        pitStopUntil: 0,
        pitStarted: 0,
        pitLaneEntered: 0,
        stop: null,
        holdExtra: 0,
        releaseChecked: false,
        penaltyKind: "none",
        penaltyNote: "",
        penaltyUntil: 0,
        driveThrough: false,
        driveThroughPending: false,
        servedDriveThrough: false,
        stacking: false,
        lastPit: null,
        refuelTo: 0,
        pits: [],
        releaseTime: 0,
        gridX: slot.x,
        gridZ: slot.z,
        gridYaw: slot.yaw,
        stamps: new Map(),
        speed: 0,
        steer: 0,
        brake: 0,
        wheelSpin: 0,
        stuck: 0,
        recoveries: 0,
        repairWing: false,
        retired: false,
        inverted: 0,
        pitNudges: 0,
        extricated: false,
        peakAbsLat: 0,
        noise: 0,
        noiseTimer: 0.2,
        defendSide: 0,
        defendUntil: 0,
        lastImpact: -1,
        finished: false,
        finishTime: 0,
        finishProgress: progress,
        timedFinish: false,
        crossed: false,
        crossedEntry: false,
        pub,
      } satisfies SimCar;
    });
  }

  private driveCar(car: SimCar, dt: number): void {
    const body = car.chassis.body;
    const tr = body.translation(scratch);
    const x = tr.x;
    const y = tr.y;
    const z = tr.z;
    const rot = body.rotation(yawQ);
    const fwdX = 2 * (rot.x * rot.z + rot.w * rot.y);
    const fwdZ = 1 - 2 * (rot.x * rot.x + rot.y * rot.y);
    const yaw = Math.atan2(fwdX, fwdZ);
    const lv = body.linvel(scratch);
    const speed = lv.x * Math.sin(yaw) + lv.z * Math.cos(yaw);

    if (!car.player && car.phase === "racing" && !car.pitArmed && car.nextStop < car.plan.length) {
      const want = car.plan[car.nextStop].lap;
      const armedLap = car.lapsCompleted === Math.max(0, want - 2);
      if (armedLap && car.progress > this.track.length * 0.45 && car.s > this.track.pit.exitS + 20) {
        car.pitArmed = true;
        car.pitCompound = car.plan[car.nextStop].compound;
      }
    }
    this.considerCheapStop(car);
    this.considerRain(car);

    let pitCap = this.pitSpeedCap(car);
    if (this.flag === "sc" && car.phase === "racing") pitCap = Math.min(pitCap ?? 34, 34);
    if (car.phase === "racing" && Math.abs(car.lateral) > this.track.halfWidth + 1.2) pitCap = Math.min(pitCap ?? 20, 20);
    const stopDist = this.stopDistance(car);
    const followPit = car.phase === "pit-lane" || car.phase === "pit-exit";
    const off = Math.max(0, Math.abs(car.lateral) - this.track.halfWidth);
    const surface = followPit ? 1 : off <= 0 ? 1 : Math.max(0.36, 1 - off / 8);
    const wearG = tyreFactor(car.wear);
    const compound = compoundById(this.series, car.compound);
    const wetHere = this.carWetness(car.lateral);
    const grip = paceAt(compound.grip, compound.wetGrip, wetHere) * wearG * car.damage.modifiers().grip;
    const mass = this.cls.massKg + car.fuelKg;

    car.noiseTimer -= dt;
    if (car.noiseTimer <= 0) {
      car.noiseTimer = 0.45 + this.rng() * 0.35;
      const wetJitter = 1 + Math.max(0, this.carWetness(car.lateral) - 0.35);
      car.noise = (this.rng() - 0.5) * (1 - car.consistency) * 0.045 * wetJitter;
    }

    const neighbors: Traffic[] = [];
    for (const other of this.sim) {
      if (other.id === car.id || other.phase === "finished" || other.phase === "grid") continue;
      neighbors.push({ progress: other.progress, lateral: other.lateral, speed: other.speed });
    }

    const cmd = driveDecision({
      dt,
      x,
      z,
      yaw,
      speed,
      s: car.s,
      lateral: car.lateral,
      progress: car.progress,
      track: this.track,
      hint: car.hint,
      car: this.cls,
      mass,
      mu: this.cls.tyreMu * grip * surface,
      pace: car.skillPace,
      aggression: car.aggression,
      noise: car.noise,
      halfWidth: this.track.halfWidth,
      followPit,
      pitCap,
      stopDist,
      neighbors,
      allowOvertake: this.phase === "green" && this.flag === "green" && this.raceTime > this.lightsOutAt + 1.6,
      defendSide: car.defendSide,
      defendUntil: car.defendUntil,
      raceTime: this.raceTime,
      carId: car.id,
    });
    car.steer = cmd.steer;
    car.brake = cmd.brake;
    car.defendSide = cmd.defendSide;
    car.defendUntil = cmd.defendUntil;

    const driven = driveChassis(car.chassis, this.cls, car.damage, {
      throttle: car.fuelKg <= 0 ? 0 : cmd.throttle,
      brake: cmd.brake,
      steer: cmd.steer,
      grip,
      surface,
      massKg: mass,
      crashPhysics: this.crashPhysics,
    }, dt);
    car.speed = driven.forwardSpeed;
    car.wheelSpin += (driven.forwardSpeed / 0.33) * dt;
    // `y` is read so a sunk car is noticed after the step, not before.
    void y;
  }

  private integrateCar(car: SimCar, dt: number, length: number): void {
    const tr = car.chassis.body.translation(scratch);
    const x = tr.x;
    const y = tr.y;
    const z = tr.z;
    const proj = this.track.project(x, z, car.hint);
    const prevS = car.s;
    const ds = forwardDelta(prevS, proj.s, length);
    const sane = ds > -8 && ds < 28 && proj.distance < 45;
    if (!sane) {
      car.stuck += dt;
      if (car.stuck > 3) this.retire(car, "lost");
      return;
    }
    car.s = proj.s;
    car.hint = proj.index;
    car.crossedEntry = passedMark(prevS, car.s, this.track.pit.entryS, length);
    car.lateral = proj.lateral;
    const prevProgress = car.progress;
    car.progress += Math.max(0, ds);
    const finishLine = this.laps * length;
    if (!car.timedFinish && prevProgress < finishLine && car.progress >= finishLine) {
      const span = Math.max(0.001, car.progress - prevProgress);
      const frac = (finishLine - prevProgress) / span;
      car.finishTime = this.raceTime - dt * (1 - frac);
      car.timedFinish = true;
    }
    car.peakAbsLat = Math.max(car.peakAbsLat, Math.abs(proj.lateral));

    const prevLaps = car.lapsCompleted;
    car.lapsCompleted = Math.max(0, Math.floor(car.progress / length));
    if (car.lapsCompleted > prevLaps) {
      car.crossed = true;
      const lapTime = this.raceTime - car.lapStart;
      if (lapTime > 8 && lapTime < 180) {
        car.lastLap = lapTime;
        if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
      }
      car.lapStart = this.raceTime;
    }

    const sector = this.sectorOf(car.s);
    if (sector !== car.sector && car.progress > 80) {
      const split = this.raceTime - car.sectorStart;
      if (split > 2 && split < 80) car.lastSectors[car.sector] = split;
      car.sector = sector;
      car.sectorStart = this.raceTime;
    }

    if (ds > 0 && ds < 12) {
      this.burn(car, ds);
    }
    const key = Math.floor(car.progress / 12);
    if (!car.stamps.has(key)) car.stamps.set(key, this.raceTime);

    const along = ds / Math.max(dt, 0.001);
    const rot = car.chassis.body.rotation(yawQ);
    const upY = 1 - 2 * (rot.x * rot.x + rot.z * rot.z);
    if (upY < 0.25) car.inverted += dt;
    else car.inverted = 0;
    const queued = car.phase === "pit-lane" && this.sim.some((other) => other !== car && other.teamIndex === car.teamIndex && other.phase === "pit-stop");
    if (along < 2.4 && car.phase !== "pit-stop" && !queued) car.stuck += dt;
    else car.stuck = 0;
    const buried = car.phase === "racing" && Math.abs(car.lateral) > this.track.wallLat - 0.5;
    if ((car.inverted > 2.4 && car.damage.hitAge < 3) || y < -1 || y > 6) this.retire(car, "inverted");
    else if (car.phase === "racing" && car.stuck > 4 && buried && (car.damage.terminal || car.extricated)) this.retire(car, "wall");
    else if (car.phase === "racing" && car.stuck > 4 && buried) this.extricate(car);
    else if (car.phase === "racing" && car.stuck > 12) this.retire(car, "stranded");
    else if (car.stuck > 4 && (car.phase === "pit-lane" || car.phase === "pit-exit")) this.nudgePit(car);

    this.updatePitPhase(car, length);
  }

  private burn(car: SimCar, ds: number): void {
    const compound = compoundById(this.series, car.compound);
    const stress = 1 + Math.abs(car.steer) * 1.15 + car.brake * 0.45;
    const bias = Math.max(-1, Math.min(1, car.steer));
    const base = compound.wearPerMeter * ds * stress;
    car.wear[0] = Math.min(1, car.wear[0] + base * (1 + bias * 0.42));
    car.wear[2] = Math.min(1, car.wear[2] + base * (1 + bias * 0.3));
    car.wear[1] = Math.min(1, car.wear[1] + base * (1 - bias * 0.42));
    car.wear[3] = Math.min(1, car.wear[3] + base * (1 - bias * 0.3));
    car.fuelKg = Math.max(0, car.fuelKg - (this.cls.fuelKgPerLap * ds) / this.track.length);
  }

  private pitSpeedCap(car: SimCar): number | null {
    if (car.phase === "pit-lane" || car.phase === "pit-exit") return this.series.pitLaneSpeed;
    if (!car.pitArmed || car.phase !== "racing") return null;
    const toEntry = (this.track.pit.entryS - car.s + this.track.length) % this.track.length;
    if (toEntry < 160) return this.series.pitLaneSpeed;
    return null;
  }

  private stopDistance(car: SimCar): number | null {
    if (car.phase !== "pit-lane") return null;
    const box = this.boxFor(car);
    let dist = box.sTrack - car.s;
    const mate = this.sim.find((other) => other !== car && other.teamIndex === car.teamIndex && other.phase === "pit-stop");
    if (mate) {
      const queue = this.boxFor(mate).sTrack - 14 - car.s;
      if (queue > 0) dist = Math.min(dist, queue);
    }
    return dist;
  }

  private updatePitPhase(car: SimCar, _length: number): void {
    const pit = this.track.pit;
    if (car.phase === "racing" && car.pitArmed && car.pitCompound && car.crossedEntry) {
      if (car.speed <= this.series.pitLaneSpeed + 9) {
        car.phase = "pit-lane";
        car.pitLaneEntered = this.raceTime;
      }
    }
    if (car.phase === "pit-lane" && car.driveThrough) {
      car.stacking = false;
      const box = this.boxFor(car);
      const timedOut = this.raceTime - car.pitLaneEntered > 22;
      if (car.s > box.sTrack + 8 || timedOut) {
        car.servedDriveThrough = true;
        car.phase = "pit-exit";
      }
    } else if (car.phase === "pit-lane") {
      const box = this.boxFor(car);
      const along = box.sTrack - car.s;
      const occupied = this.sim.some((other) => other !== car && other.teamIndex === car.teamIndex && other.phase === "pit-stop");
      car.stacking = occupied;
      const onMarks = (along < 6 && Math.abs(car.speed) < 6) || along < -8;
      const timedOut = this.raceTime - car.pitLaneEntered > 22;
      if (!occupied && (onMarks || timedOut)) this.beginStop(car);
    } else {
      car.stacking = false;
    }
    if (car.phase === "pit-exit" && (car.s > pit.exitS + 6 || (car.s > pit.exitS - 8 && Math.abs(car.lateral) < this.track.halfWidth + 1))) {
      car.phase = "racing";
      if (car.driveThrough && !car.servedDriveThrough) {
        car.pitArmed = true;
        car.pitCompound = car.compound;
      } else {
        car.pitArmed = false;
        car.pitCompound = null;
        car.driveThrough = false;
        car.servedDriveThrough = false;
        if (car.penaltyKind === "drive-through") car.penaltyKind = "none";
      }
    }
  }

  private tickRain(dt: number): void {
    const leader = this.sim.reduce((best, car) => (car.lapsCompleted > best.lapsCompleted ? car : best), this.sim[0]);
    const index = Math.max(0, Math.min(this.forecast.length - 1, leader?.lapsCompleted ?? 0));
    const onLine = this.sim.filter((car) => car.phase === "racing" && Math.abs(car.lateral) < 1.5).length;
    tickWeather(this, dt, this.forecast[index] ?? 0, onLine);
  }

  /** Teams do not all dive at the same moment. A later garage waits for a wetter track. */
  private considerRain(car: SimCar): void {
    if (car.player || car.phase !== "racing" || car.pitArmed || car.retired || car.finished) return;
    const length = this.track.length;
    const toEntry = (this.track.pit.entryS - car.s + length) % length;
    const passedEntry = car.s > this.track.pit.entryS && car.s < length * 0.72;
    if (passedEntry || toEntry < 35 || toEntry > length * 0.5) return;
    const local = this.carWetness(car.lateral);
    const slick = slickCompound(car.compound);
    const interAt = 0.3 + car.teamIndex * 0.07;
    const wetAt = 0.62 + car.teamIndex * 0.04;
    let next: CompoundId | null = null;
    if (slick && local > wetAt) next = "wet";
    else if (slick && local > interAt) next = "intermediate";
    else if (car.compound === "intermediate" && local > wetAt) next = "wet";
    else if (!slick && local < 0.12 && this.rain < 0.16 && car.lapsCompleted < this.laps - 1) next = "medium";
    if (!next || next === car.compound) return;
    car.pitArmed = true;
    car.pitCompound = next;
  }

  /** Safety car stops are shorter, and a teammate already in pulls the other car. */
  private considerCheapStop(car: SimCar): void {
    if (car.player || car.phase !== "racing" || car.pitArmed || car.retired || car.finished) return;
    if (car.nextStop >= car.plan.length) return;
    const length = this.track.length;
    const toEntry = (this.track.pit.entryS - car.s + length) % length;
    const passedEntry = car.s > this.track.pit.entryS && car.s < length * 0.72;
    const canReach = !passedEntry && toEntry > 20 && toEntry < length * 0.45;
    if (!canReach) return;
    const mate = this.sim.find((other) => other !== car && other.teamIndex === car.teamIndex);
    const mateIn = Boolean(
      mate && (mate.pitArmed || mate.phase === "pit-lane" || mate.phase === "pit-stop" || mate.phase === "pit-exit"),
    );
    if (car.lapsCompleted < 1) return;
    const want = car.plan[car.nextStop].lap;
    const wear = (car.wear[0] + car.wear[1] + car.wear[2] + car.wear[3]) / 4;
    const underSc = this.flag === "sc";
    const inWindow = car.lapsCompleted >= want - 2 && car.lapsCompleted <= want;
    if (!inWindow && !(underSc && wear > 0.45)) return;
    const crowded = this.sim.some((other) => {
      if (other === car || other.teamIndex === car.teamIndex || !other.pitArmed || other.phase !== "racing") return false;
      const gap = (car.s - other.s + length) % length;
      return gap > 0 && gap < 28;
    });
    if (crowded && !mateIn) return;
    if (underSc || mateIn) {
      car.pitArmed = true;
      car.pitCompound = car.plan[car.nextStop].compound;
    }
  }

  private beginStop(car: SimCar): void {
    const box = this.boxFor(car);
    const compound = car.pitCompound ?? car.compound;
    let refuelSec = 0;
    if (this.series.refuelAllowed && this.cls.refuelKgPerSec > 0) {
      const target = Math.min(this.cls.fuelCapacityKg, this.laps * this.cls.fuelKgPerLap * 1.12);
      const add = Math.max(0, target - car.fuelKg);
      refuelSec = add / this.cls.refuelKgPerSec;
      car.refuelTo = target;
    } else {
      car.refuelTo = car.fuelKg;
    }
    const plan = planPitStop({
      baseSec: this.cls.pitStopBaseSec,
      crew: car.team.crew,
      jitter: car.pitJitter,
      wing: car.repairWing,
      underSafetyCar: this.flag === "sc",
      refuelSec,
      rand: mulberry32((this.seed + car.id * 97 + car.pits.length * 13 + (car.repairWing ? 29 : 0)) >>> 0),
    });
    car.stop = plan;
    car.holdExtra = 0;
    car.releaseChecked = false;
    car.penaltyKind = "none";
    car.penaltyNote = "";
    car.stacking = false;
    car.phase = "pit-stop";
    car.pitStarted = this.raceTime;
    car.pitStopUntil = this.raceTime + plan.stationary;
    car.pitCompound = compound;
    holdKinematic(car.chassis.body, box.x, this.cls.rideHeight, box.z, box.yaw);
    car.speed = 0;
    car.stuck = 0;
  }

  private advanceStop(car: SimCar): void {
    const plan = car.stop;
    if (!plan) {
      this.completeStop(car);
      return;
    }
    const elapsed = this.raceTime - car.pitStarted;
    if (!car.releaseChecked && elapsed >= plan.stationary) {
      car.releaseChecked = true;
      const box = this.boxFor(car);
      const unsafe = releaseIsUnsafe({
        boxS: box.sTrack,
        selfId: car.id,
        cars: this.sim.map((other) => ({ id: other.id, s: other.s, speed: other.speed, phase: other.phase })),
      });
      if (unsafe) {
        const penaltyRoll = mulberry32((this.seed + 400 + car.id * 17 + car.pits.length) >>> 0)();
        if (penaltyRoll < 0.68) {
          car.holdExtra = 2.2;
          car.penaltyKind = "hold";
          car.penaltyNote = "+2.2s";
          car.pitStopUntil = car.pitStarted + plan.stationary + car.holdExtra;
        } else {
          car.penaltyKind = "drive-through";
          car.penaltyNote = "DT";
          car.driveThroughPending = true;
          this.completeStop(car);
          return;
        }
      }
    }
    if (elapsed >= plan.stationary + car.holdExtra) this.completeStop(car);
  }

  private completeStop(car: SimCar): void {
    const next = car.pitCompound ?? car.compound;
    const from = car.compound;
    const plan = car.stop;
    car.compound = next;
    car.wear = [0, 0, 0, 0];
    car.stintProgress = car.progress;
    car.fuelKg = car.refuelTo;
    const wing = car.repairWing;
    if (car.repairWing) {
      car.damage.repairFrontWing();
      car.repairWing = false;
    }
    const duration = Math.max(0, this.raceTime - car.pitStarted);
    const wheels: [number, number, number, number] = plan
      ? [wheelService(plan.wheels[0]), wheelService(plan.wheels[1]), wheelService(plan.wheels[2]), wheelService(plan.wheels[3])]
      : [0, 0, 0, 0];
    const faults: PitRecord["faults"] = plan
      ? [plan.wheels[0].fault, plan.wheels[1].fault, plan.wheels[2].fault, plan.wheels[3].fault]
      : ["none", "none", "none", "none"];
    const record: PitRecord = {
      lap: Math.max(1, car.pub.lap),
      from,
      to: next,
      duration,
      wheels,
      faults,
      wing,
      underSc: plan?.underSc ?? false,
      penaltyNote: car.penaltyNote,
    };
    car.pits.push(record);
    car.lastPit = {
      stationary: duration,
      wheels,
      faults,
      wing,
      underSc: record.underSc,
      penaltyNote: car.penaltyNote,
    };
    if (car.penaltyNote) car.penaltyUntil = this.raceTime + 16;
    car.nextStop += 1;
    car.stop = null;
    car.phase = "pit-exit";
    car.pitArmed = false;
    car.stacking = false;
    const pose = this.track.pointAt(car.s, this.track.pit.lateral);
    wakeDynamic(car.chassis.body, this.crashPhysics);
    const launch = 14;
    car.chassis.body.setLinvel({ x: pose.tx * launch, y: 0, z: pose.tz * launch }, true);
    car.chassis.body.setTranslation({ x: pose.x, y: this.cls.rideHeight, z: pose.z }, true);
    quatFromYaw(pose.yaw, yawQ);
    car.chassis.body.setRotation(yawQ, true);
    if (car.driveThroughPending) {
      car.driveThroughPending = false;
      car.driveThrough = true;
      car.servedDriveThrough = false;
      car.pitArmed = true;
      car.pitCompound = car.compound;
    }
  }

  private finishCar(car: SimCar): void {
    if (car.finished) return;
    car.finished = true;
    if (!car.timedFinish) car.finishTime = this.raceTime;
    car.finishProgress = car.progress;
    car.phase = "finished";
    car.speed = 0;
    car.pitArmed = false;
    const pose = this.track.pointAt(car.s, 0);
    holdKinematic(car.chassis.body, pose.x, this.cls.rideHeight, pose.z, pose.yaw);
  }

  private coastFinished(car: SimCar, dt: number): void {
    car.s = wrapRange(car.s + 26 * dt, this.track.length);
    const pose = this.track.pointAt(car.s, 4.4);
    holdKinematic(car.chassis.body, pose.x, this.cls.rideHeight, pose.z, pose.yaw);
  }

  /** Beached on a barrier, car still in one piece: point it at the track and let it crawl out. Once only. */
  private extricate(car: SimCar): void {
    car.extricated = true;
    car.stuck = 0;
    car.inverted = 0;
    const sign = Math.sign(car.lateral) || 1;
    const pose = this.track.pointAt(car.s, sign * (this.track.halfWidth - 0.4));
    car.chassis.body.setTranslation({ x: pose.x, y: this.cls.rideHeight, z: pose.z }, true);
    quatFromYaw(pose.yaw, yawQ);
    car.chassis.body.setRotation(yawQ, true);
    car.chassis.body.setLinvel({ x: pose.tx * 10, y: 0, z: pose.tz * 10 }, true);
    car.chassis.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    car.damage.hitAge = 99;
  }

  /** A pit-lane car that won't roll gets a short push along the lane, not a reset onto the racing line. */
  private nudgePit(car: SimCar): void {
    car.pitNudges += 1;
    car.stuck = 0;
    if (car.pitNudges > 2) {
      this.retire(car, "pit");
      return;
    }
    const pose = this.track.pointAt(car.s + 8, this.track.pit.lateral);
    car.chassis.body.setTranslation({ x: pose.x, y: this.cls.rideHeight, z: pose.z }, true);
    quatFromYaw(pose.yaw, yawQ);
    car.chassis.body.setRotation(yawQ, true);
    car.chassis.body.setLinvel({ x: pose.tx * 8, y: 0, z: pose.tz * 8 }, true);
    car.chassis.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  private retire(car: SimCar, _why: string): void {
    if (car.retired || car.finished) return;
    car.retired = true;
    car.phase = "retired";
    car.speed = 0;
    car.pitArmed = false;
    car.finishTime = this.raceTime;
    car.finishProgress = car.progress;
    const off = Math.sign(car.lateral) || 1;
    const pose = this.track.pointAt(car.s, off * (this.track.wallLat + 4));
    holdKinematic(car.chassis.body, pose.x, this.cls.rideHeight, pose.z, pose.yaw);
    this.noteIncident(pose.x, this.cls.rideHeight, pose.z);
  }

  private collectImpacts(): void {
    for (const car of this.sim) {
      car.damage.age(1 / 60);
      if (car.phase === "grid" || car.phase === "finished" || car.retired) continue;
      const tr = car.chassis.body.translation(scratch);
      const cx = tr.x;
      const cy = tr.y;
      const cz = tr.z;
      const rot = car.chassis.body.rotation(yawQ);
      this.world.contactPairsWith(car.chassis.collider, (other) => {
        const parent = other.parent();
        const data = parent?.userData as { kind?: string; id?: number } | undefined;
        if (!data || data.kind === "ground" || data.kind === "debris") return;
        this.world.contactPair(car.chassis.collider, other, (manifold) => {
          const count = manifold.numContacts();
          let impulse = 0;
          for (let i = 0; i < count; i++) impulse += manifold.contactImpulse(i);
          if (impulse < 700 || this.raceTime - car.lastImpact < 0.4) return;
          const inPit =
            car.phase === "pit-lane" ||
            car.phase === "pit-exit" ||
            car.phase === "pit-stop" ||
            (car.pitArmed && car.s > this.track.pit.entryS - 30 && car.s < this.track.pit.exitS + 40);
          if (inPit && Math.abs(car.speed) < 34) return;
          const point = manifold.solverContactPoint(0, scratch) ?? manifold.solverContactPoint(0);
          const px = (point?.x ?? cx) - cx;
          const py = (point?.y ?? cy) - cy;
          const pz = (point?.z ?? cz) - cz;
          const local = rotateQuat({ x: -rot.x, y: -rot.y, z: -rot.z, w: rot.w }, { x: px, y: py, z: pz }, { x: 0, y: 0, z: 0 });
          car.lastImpact = this.raceTime;
          const kind = data.kind === "car" ? "car" : "wall";
          const hit = car.damage.registerImpact(
            { time: this.raceTime, other: kind, impulse, normalX: local.x, normalY: local.y, normalZ: local.z },
            local.x,
            local.y,
            local.z,
          );
          if (impulse > 7500) {
            this.sparks.push({ x: cx + px, y: Math.max(0.3, cy + py), z: cz + pz, life: 1.6 });
            if (this.sparks.length > 32) this.sparks.shift();
          }
          if (hit?.detach) this.spawnDebris(car, hit.detach.part, cx + px, cy + py, cz + pz);
          if (hit?.damaged) this.noteIncident(cx, cy, cz);
        });
      });
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      this.sparks[i].life -= 1 / 60;
      if (this.sparks[i].life <= 0) this.sparks.splice(i, 1);
    }
  }

  private spawnDebris(car: SimCar, part: "front-wing" | "rear-wing" | "endplate", x: number, y: number, z: number): void {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(x, Math.max(0.4, y), z).setLinvel((Math.random() - 0.5) * 8, 3, (Math.random() - 0.5) * 8).setCanSleep(true),
    );
    body.userData = { kind: "debris" };
    const size = part === "endplate" ? 0.18 : 0.45;
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(size, 0.06, part === "rear-wing" ? 0.35 : 0.7)
        .setMass(4)
        .setFriction(0.6)
        .setRestitution(0.05)
        .setCollisionGroups(interactionGroups(DEBRIS, GROUND | WALL)),
      body,
    );
    this.debris.push({ id: this.nextDebrisId++, body, color: car.team.color, born: this.raceTime });
    this.noteIncident(x, y, z);
  }

  private noteIncident(x: number, y: number, z: number): void {
    this.crashSite = { x, y, z };
    this.incident = { x, y, z };
    this.incidentUntil = Math.max(this.incidentUntil, this.raceTime + 8);
    if (this.flag === "green" && this.phase === "green") this.flag = "yellow";
  }

  private updateSafety(): void {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const piece = this.debris[i];
      if (this.raceTime - piece.born > 22) {
        this.world.removeRigidBody(piece.body);
        this.debris.splice(i, 1);
      }
    }
    this.debrisView.length = 0;
    let debrisOnLine = false;
    for (const piece of this.debris) {
      const tr = piece.body.translation(scratch);
      const rot = piece.body.rotation(yawQ);
      this.debrisView.push({
        id: piece.id,
        x: tr.x,
        y: tr.y,
        z: tr.z,
        qx: rot.x,
        qy: rot.y,
        qz: rot.z,
        qw: rot.w,
        color: piece.color,
      });
      const proj = this.track.project(tr.x, tr.z, 0);
      if (proj.distance < 3.2) debrisOnLine = true;
    }
    const stopped = this.sim.some(
      (car) =>
        !car.retired &&
        !car.finished &&
        (car.phase === "racing" || car.phase === "retired") &&
        car.stuck > 1.3 &&
        Math.abs(car.lateral) < this.track.wallLat + 2,
    );
    const blocked = stopped || debrisOnLine;
    if (blocked && this.flag === "green" && this.phase === "green") this.flag = "yellow";
    if (this.flag === "yellow" && this.raceTime > this.incidentUntil - 6) this.flag = "sc";
    if (!blocked) this.scClearSince += 1 / 60;
    else this.scClearSince = 0;
    if (this.flag !== "green" && this.scClearSince > 6 && this.raceTime > this.incidentUntil - 2) {
      this.flag = "green";
      this.incident = null;
    }
    if (this.raceTime > this.incidentUntil) this.incident = this.flag === "green" ? null : this.incident;
    const leader = this.sim.filter((car) => !car.retired && car.phase === "racing").sort((a, b) => b.progress - a.progress)[0];
    this.sc.visible = this.flag === "sc" && Boolean(leader);
    if (this.sc.visible) {
      if (!this.scRunning) {
        const site = this.crashSite;
        const proj = site ? this.track.project(site.x, site.z, 0) : null;
        this.scS = proj ? proj.s : (leader?.s ?? 0);
        this.scRunning = true;
      }
      this.scS += 26 / 60;
      const pose = this.track.pointAt(this.scS, 0);
      this.sc.x = pose.x;
      this.sc.y = 0.02;
      this.sc.z = pose.z;
      this.sc.yaw = pose.yaw;
      this.incident = { x: pose.x, y: 1.2, z: pose.z };
      this.incidentUntil = this.raceTime + 3;
    } else {
      this.scRunning = false;
    }
  }

  private updateLights(): void {
    if (this.raceTime >= this.lightsOutAt) {
      if (!this.lights.out) {
        this.lights.out = true;
        if (this.phase === "prestart") this.phase = "green";
      }
      this.lights.lit = 0;
      return;
    }
    let lit = 0;
    for (const t of this.lightTimes) if (this.raceTime >= t) lit += 1;
    this.lights.lit = lit;
  }

  private refreshHud(): void {
    const length = this.track.length;
    const ranked = this.sim.slice().sort(compareRaceOrder);
    this.order.length = 0;
    ranked.forEach((car, index) => {
      this.order.push(car.id);
      const ahead = index === 0 ? null : ranked[index - 1];
      const leader = ranked[0];
      const gap = index === 0 ? null : raceGap(leader, car, this.raceTime);
      const interval = ahead ? raceGap(ahead, car, this.raceTime) : null;
      const lapsDown = index === 0 ? 0 : Math.max(0, Math.floor((leader.progress - car.progress) / length));
      const intervalLaps = ahead ? Math.max(0, Math.floor((ahead.progress - car.progress) / length)) : 0;
      const toEntry = (this.track.pit.entryS - car.s + length) % length;
      const passedEntry = car.s > this.track.pit.entryS && car.s < length * 0.72;
      const pub = car.pub;
      pub.position = index + 1;
      pub.lap = Math.min(this.laps, Math.max(0, Math.floor(car.progress / length)) + 1);
      pub.lapsCompleted = car.lapsCompleted;
      pub.gap = gap;
      pub.lapsDown = lapsDown;
      pub.interval = interval;
      pub.intervalLapsDown = intervalLaps;
      pub.lastLap = car.lastLap;
      pub.bestLap = car.bestLap;
      pub.sector = (car.sector + 1) as 1 | 2 | 3;
      pub.lastSectors = car.lastSectors;
      pub.compound = car.compound;
      pub.tyreAge = Math.max(0, (car.progress - car.stintProgress) / length);
      pub.tyreWear[0] = car.wear[0];
      pub.tyreWear[1] = car.wear[1];
      pub.tyreWear[2] = car.wear[2];
      pub.tyreWear[3] = car.wear[3];
      pub.fuelKg = car.fuelKg;
      pub.fuelPerLap = this.cls.fuelKgPerLap;
      pub.damage.frontWing = car.damage.parts.frontWing;
      pub.damage.rearWing = car.damage.parts.rearWing;
      pub.damage.floor = car.damage.parts.floor;
      pub.damage.suspension = car.damage.parts.suspension;
      pub.punctures[0] = car.damage.punctures[0];
      pub.punctures[1] = car.damage.punctures[1];
      pub.punctures[2] = car.damage.punctures[2];
      pub.punctures[3] = car.damage.punctures[3];
      pub.impacts = car.damage.impacts.length;
      pub.retired = car.retired;
      pub.repairWing = car.repairWing;
      pub.phase = car.phase;
      pub.pitArmed = car.pitArmed;
      pub.pitCompound = car.pitCompound;
      pub.pitThisLap = car.pitArmed && !passedEntry && toEntry < length * 0.5;
      pub.pitCountdown = car.phase === "pit-stop" ? Math.max(0, car.pitStopUntil - this.raceTime) : 0;
      pub.pitStack = car.stacking;
      pub.pitLive = car.phase === "pit-stop" && car.stop ? liveStop(car, this.raceTime) : null;
      pub.lastPit = car.lastPit;
      pub.pitHint = this.hintFor(car, passedEntry, toEntry, length, interval);
      pub.radio = this.radioFor(car);
      pub.towerStatus = towerTag(car, this.raceTime);
      pub.speedKph = Math.max(0, car.speed) * 3.6;
      pub.steer = car.steer;
      pub.braking = car.brake > 0.2;
      pub.wheelSpin = car.wheelSpin;
      pub.finished = car.finished;
      const tr = car.chassis.body.translation(scratch);
      pub.pose.x = tr.x;
      pub.pose.y = tr.y;
      pub.pose.z = tr.z;
      const rot = car.chassis.body.rotation(yawQ);
      pub.pose.qx = rot.x;
      pub.pose.qy = rot.y;
      pub.pose.qz = rot.z;
      pub.pose.qw = rot.w;
    });
    this.pitCam = this.pickPitCam();
  }

  private pickPitCam(): RaceSession["pitCam"] {
    const stopped = this.sim.find((car) => car.player && car.phase === "pit-stop")
      ?? this.sim.find((car) => car.phase === "pit-stop");
    if (!stopped) return null;
    const box = this.boxFor(stopped);
    const pitSide = Math.sign(this.track.pit.lateral) || 1;
    // Stand in the pit lane, on the track side of the car, so the garage wall
    // is behind the stop instead of in the lens.
    const cam = this.track.pointAt(box.sTrack - 8, this.track.pit.lateral - pitSide * (this.track.pit.halfWidth - 0.4));
    return {
      x: cam.x,
      y: 2.5,
      z: cam.z,
      lookX: box.x,
      lookY: 0.75,
      lookZ: box.z,
    };
  }

  private radioFor(car: SimCar): string {
    if (car.retired) return "That's the car.";
    if (car.phase === "pit-stop") return "Stopped. Working the wheels.";
    const local = this.carWetness(car.lateral);
    const wear = (car.wear[0] + car.wear[1] + car.wear[2] + car.wear[3]) / 4;
    if (car.pitArmed && (car.pitCompound === "intermediate" || car.pitCompound === "wet")) return "Box this lap. No grip on these.";
    if (wear > 0.55) return "Tyres are gone.";
    if (this.rain > 0.55) return "Heavy rain. I can't see the apex.";
    if (this.rain > 0.18 && this.rain < 0.5) return "It's starting to rain.";
    if (local > 0.4 && slickCompound(car.compound)) return "No grip. The track is wet.";
    if (!slickCompound(car.compound) && local < 0.16) return "It's drying. The line is there.";
    if (car.pitArmed) return "Box confirmed.";
    return "Copy. Tyres are fine.";
  }

  private hintFor(car: SimCar, passedEntry: boolean, toEntry: number, length: number, interval: number | null): string {
    if (car.retired) return "Retired";
    if (car.phase === "pit-stop") return car.penaltyKind === "hold" ? "Unsafe release · held in the box" : "In the box";
    if (car.driveThrough) return "Drive-through to serve";
    if (car.stacking) return "Stack · waiting on the teammate";
    if (!car.player) return "";
    const entryAhead = !passedEntry && toEntry < length * 0.55;
    if (this.flag === "sc" && entryAhead) return "SC window · cheap stop";
    const mate = this.sim.find((other) => other !== car && other.player && other.teamIndex === car.teamIndex);
    const mateIn = Boolean(mate && (mate.pitArmed || mate.phase === "pit-lane" || mate.phase === "pit-stop"));
    if (mateIn && !car.pitArmed && entryAhead) return "Teammate is in · stack available";
    const wear = (car.wear[0] + car.wear[1] + car.wear[2] + car.wear[3]) / 4;
    if (interval !== null && interval < 2.4 && interval > 0.35 && wear > 0.22 && entryAhead) return "Undercut window";
    if (wear > 0.42 && entryAhead) return "Window · tyres going off";
    if (car.pitArmed) return car.pub.pitThisLap ? "Boxed this lap" : "Boxed · next time past the entry";
    return "Tyres are fine · hold";
  }

  private buildResult(): RaceResult {
    const rows = this.sim.slice().sort(compareRaceOrder);
    const winner = rows[0];
    let fastest = winner;
    for (const car of rows) {
      if (car.bestLap !== null && (fastest.bestLap === null || car.bestLap < fastest.bestLap)) fastest = car;
    }
    const table: ResultRow[] = rows.map((car, index) => {
      const lapDiff = Math.max(0, winner.lapsCompleted - car.lapsCompleted);
      let gapLabel = "WINNER";
      if (car.retired) gapLabel = "DNF";
      else if (index > 0) {
        gapLabel = lapDiff >= 1 ? `+${lapDiff} LAP` : `+${Math.max(0, car.finishTime - winner.finishTime).toFixed(3)}`;
      }
      return {
        position: index + 1,
        number: car.pub.number,
        driver: car.pub.driver,
        teamName: car.team.name,
        color: car.team.color,
        player: car.player,
        laps: car.lapsCompleted,
        gapLabel,
        totalTime: index === 0 ? car.finishTime : null,
        bestLap: car.bestLap,
        pits: car.pits.length,
        pitSummary: car.pits.map((p) => {
          const note = p.penaltyNote ? ` ${p.penaltyNote}` : "";
          const sc = p.underSc ? " SC" : "";
          return `${p.from[0].toUpperCase()}→${p.to[0].toUpperCase()} L${p.lap} ${p.duration.toFixed(2)}s${sc}${note}`;
        }).join("  ") || "no stop",
        compound: car.compound,
      };
    });
    const playerTeam = this.series.teams.find((t) => t.id === this.sim.find((c) => c.player)?.team.id);
    return {
      rows: table,
      fastestDriver: fastest.pub.driver,
      fastestLap: fastest.bestLap,
      laps: this.laps,
      raceTime: this.raceTime,
      seriesName: this.series.name,
      teamName: playerTeam?.name ?? "",
    };
  }

  private boxFor(car: SimCar) {
    return this.track.pit.boxes[car.teamIndex] ?? this.track.pit.boxes[0];
  }

  private sectorOf(s: number): 0 | 1 | 2 {
    if (s < this.track.sectorEnd[0]) return 0;
    if (s < this.track.sectorEnd[1]) return 1;
    return 2;
  }
}

function passedMark(prev: number, next: number, mark: number, length: number): boolean {
  const d = forwardDelta(prev, next, length);
  if (d <= 0.05) return false;
  const toMark = (mark - prev + length) % length;
  return toMark <= d + 0.2;
}

function compareRaceOrder(a: SimCar, b: SimCar): number {
  if (a.retired !== b.retired) return a.retired ? 1 : -1;
  if (a.timedFinish !== b.timedFinish) return a.timedFinish ? -1 : 1;
  if (a.timedFinish && b.timedFinish) return a.finishTime - b.finishTime || a.id - b.id;
  if (a.lapsCompleted !== b.lapsCompleted) return b.lapsCompleted - a.lapsCompleted;
  return b.progress - a.progress || a.id - b.id;
}

function raceGap(ahead: SimCar, behind: SimCar, now: number): number {
  if (ahead.timedFinish && behind.timedFinish) return Math.max(0, behind.finishTime - ahead.finishTime);
  return timeGap(ahead, behind, now);
}

function timeGap(ahead: SimCar, behind: SimCar, now: number): number {
  const key = Math.floor(behind.progress / 12);
  const stamped = ahead.stamps.get(key);
  if (stamped === undefined) {
    return Math.max(0, (ahead.progress - behind.progress) / Math.max(28, ahead.speed));
  }
  return Math.max(0, now - stamped);
}

function tyreFactor(wear: number[]): number {
  const avg = (wear[0] + wear[1] + wear[2] + wear[3]) / 4;
  const worst = Math.max(wear[0], wear[1], wear[2], wear[3]);
  const w = avg * 0.62 + worst * 0.38;
  let grip = 1 - w * 0.1;
  if (w > 0.6) {
    const t = (w - 0.6) / 0.4;
    grip -= t * t * 0.24;
  }
  return Math.max(0.7, grip);
}

function pickStartCompound(rand: () => number): CompoundId {
  const r = rand();
  if (r < 0.64) return "soft";
  if (r < 0.9) return "medium";
  return "hard";
}

function planStops(laps: number, start: CompoundId, rand: () => number): { lap: number; compound: CompoundId }[] {
  const lap = Math.max(2, Math.min(laps - 1, Math.round(laps * (0.4 + rand() * 0.2))));
  let compound: CompoundId = "medium";
  if (start === "soft") compound = rand() < 0.72 ? "medium" : "hard";
  else if (start === "medium") compound = "hard";
  else compound = rand() < 0.5 ? "medium" : "soft";
  if (laps >= 18) {
    return [
      { lap: Math.max(3, Math.round(laps * 0.34)), compound: "medium" },
      { lap: Math.max(6, Math.round(laps * 0.7)), compound: "soft" },
    ];
  }
  return [{ lap, compound }];
}

function liveStop(car: SimCar, now: number): PitLive {
  const plan = car.stop!;
  const elapsed = Math.max(0, now - car.pitStarted);
  const held = car.penaltyKind === "hold" && car.holdExtra > 0;
  return {
    elapsed,
    stationary: plan.stationary + car.holdExtra,
    jacksUp: plan.jacksUp,
    jacksDown: plan.jacksDown,
    releaseLight: plan.releaseLight + car.holdExtra,
    wing: plan.wing,
    wingDone: plan.wingDone,
    wheels: plan.wheels,
    underSc: plan.underSc,
    penalty: car.penaltyKind,
    penaltyNote: car.penaltyNote,
    label: stopLabel(plan, elapsed, held),
  };
}

function towerTag(car: SimCar, now: number): string {
  if (car.phase === "pit-stop") return "";
  if (car.stacking) return "STACK";
  if (car.driveThrough) return "DT";
  if (car.penaltyNote && now < car.penaltyUntil) return car.penaltyNote;
  return "";
}

function blankPublic(
  id: number,
  team: TeamConfig,
  teamIndex: number,
  driverIndex: number,
  driver: string,
  player: boolean,
  compound: CompoundId,
): CarPublic {
  return {
    id,
    teamId: team.id,
    teamName: team.name,
    teamCode: team.code,
    color: team.color,
    accent: team.accent,
    driver,
    number: String(teamIndex * 2 + driverIndex + 1),
    teamIndex,
    player,
    position: id + 1,
    lap: 1,
    lapsCompleted: 0,
    gap: null,
    lapsDown: 0,
    interval: null,
    intervalLapsDown: 0,
    lastLap: null,
    bestLap: null,
    sector: 3,
    lastSectors: [null, null, null],
    compound,
    tyreAge: 0,
    tyreWear: [0, 0, 0, 0],
    fuelKg: 0,
    fuelPerLap: 0,
    damage: { frontWing: 1, rearWing: 1, floor: 1, suspension: 1 },
    punctures: [false, false, false, false],
    impacts: 0,
    retired: false,
    repairWing: false,
    phase: "grid",
    pitArmed: false,
    pitCompound: null,
    pitThisLap: false,
    pitCountdown: 0,
    pitStack: false,
    pitLive: null,
    lastPit: null,
    pitHint: "",
    radio: "",
    towerStatus: "",
    speedKph: 0,
    steer: 0,
    braking: false,
    wheelSpin: 0,
    pose: { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 },
    finished: false,
  };
}
