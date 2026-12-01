/** Dry compounds ship in M1. Wet and intermediate are reserved for weather. */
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
  | "auto";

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
}
