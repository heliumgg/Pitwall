/** Slicks, plus intermediate and wet for rain. */
export type CompoundId = "soft" | "medium" | "hard" | "intermediate" | "wet";

export type SeriesId = "open-wheel" | "endurance" | "gt";

export type CarArchetype = "open-wheel" | "prototype" | "gt";

export type CarPhase =
  | "grid"
  | "racing"
  | "pit-lane"
  | "pit-stop"
  | "pit-exit"
  | "finished"
  | "retired";

export type SessionPhase = "prestart" | "green" | "chequered" | "complete";

export type CameraMode =
  | "chase"
  | "tv-start"
  | "tv-hairpin"
  | "tv-sweeper"
  | "overhead"
  | "incident"
  | "pit-box"
  | "auto";

export type WheelFault = "none" | "slow-gun" | "cross-thread";

/** One corner of a pit stop, times in seconds from the car hitting the marks. */
export interface WheelStop {
  fault: WheelFault;
  gunOn: number;
  off: number;
  on: number;
  done: number;
}

/** Live stop the renderer and the pitwall both read. Null when the car is not in the box. */
export interface PitLive {
  elapsed: number;
  stationary: number;
  jacksUp: number;
  jacksDown: number;
  releaseLight: number;
  wing: boolean;
  wingDone: number;
  wheels: [WheelStop, WheelStop, WheelStop, WheelStop];
  underSc: boolean;
  penalty: "none" | "hold" | "drive-through";
  penaltyNote: string;
  label: string;
}

export interface PitReport {
  stationary: number;
  wheels: [number, number, number, number];
  faults: [WheelFault, WheelFault, WheelFault, WheelFault];
  wing: boolean;
  underSc: boolean;
  penaltyNote: string;
}

export interface PerformanceModifiers {
  grip: number;
  drag: number;
  downforce: number;
  engine: number;
  /** Added to the steer command. A broken left side pulls negative. */
  steerPull: number;
}

/**
 * Parts stay at 1 until crash physics is switched on.
 * 1 = intact, 0 = destroyed. M2 writes these from impact records.
 */
export interface DamageParts {
  frontWing: number;
  rearWing: number;
  floor: number;
  suspension: number;
}

export interface ImpactRecord {
  time: number;
  other: "car" | "wall";
  impulse: number;
  normalX: number;
  normalY: number;
  normalZ: number;
}

export interface CarPose {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

/** Plain snapshot the UI and the renderer both read. Mutated in place each step. */
export interface CarPublic {
  id: number;
  teamId: string;
  teamName: string;
  teamCode: string;
  color: string;
  accent: string;
  driver: string;
  number: string;
  teamIndex: number;
  player: boolean;
  position: number;
  lap: number;
  lapsCompleted: number;
  gap: number | null;
  lapsDown: number;
  interval: number | null;
  intervalLapsDown: number;
  lastLap: number | null;
  bestLap: number | null;
  sector: 1 | 2 | 3;
  lastSectors: [number | null, number | null, number | null];
  compound: CompoundId;
  tyreAge: number;
  tyreWear: [number, number, number, number];
  fuelKg: number;
  fuelPerLap: number;
  damage: DamageParts;
  /** FL, FR, RL, RR. */
  punctures: [boolean, boolean, boolean, boolean];
  impacts: number;
  retired: boolean;
  repairWing: boolean;
  phase: CarPhase;
  pitArmed: boolean;
  pitCompound: CompoundId | null;
  pitThisLap: boolean;
  pitCountdown: number;
  /** True while this car is waiting behind a teammate who is already in the box. */
  pitStack: boolean;
  pitLive: PitLive | null;
  lastPit: PitReport | null;
  pitHint: string;
  /** One line from the driver, the way a team radio call reads. */
  radio: string;
  /** Short tower tag: a running stop, STACK, DT, or a time penalty. Empty when nothing is owed. */
  towerStatus: string;
  speedKph: number;
  steer: number;
  braking: boolean;
  wheelSpin: number;
  pose: CarPose;
  finished: boolean;
}

export interface LightState {
  lit: number;
  out: boolean;
  phase: SessionPhase;
}

export interface ResultRow {
  position: number;
  number: string;
  driver: string;
  teamName: string;
  color: string;
  player: boolean;
  laps: number;
  gapLabel: string;
  totalTime: number | null;
  bestLap: number | null;
  pits: number;
  pitSummary: string;
  compound: CompoundId;
}

export interface RaceResult {
  rows: ResultRow[];
  fastestDriver: string;
  fastestLap: number | null;
  laps: number;
  raceTime: number;
  seriesName: string;
  teamName: string;
}

export interface StartOptions {
  seriesId: SeriesId;
  teamId: string;
  laps: number;
  compounds: [CompoundId, CompoundId];
  seed?: number;
  quality?: "low" | "medium" | "high";
}
