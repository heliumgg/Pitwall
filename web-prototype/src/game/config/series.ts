import type { CarArchetype, CompoundId, PerformanceModifiers, SeriesId } from "../types.ts";

export interface CompoundConfig {
  id: CompoundId;
  label: string;
  letter: string;
  /** CSS color for the sidewall and the timing tower. */
  color: string;
  ink: string;
  /** Multiplier on the class tyre mu on a dry track. Soft sits a little above 1. */
  grip: number;
  /** Same multiplier in standing water. Slicks fall off. Wets come up. */
  wetGrip: number;
  /** Wear added per metre at stress = 1. Cliff begins near 0.62. */
  wearPerMeter: number;
}

export interface CarClassConfig {
  id: string;
  name: string;
  archetype: CarArchetype;
  massKg: number;
  wheelbase: number;
  trackWidth: number;
  length: number;
  width: number;
  height: number;
  /** Physics origin height above the ground plane. */
  rideHeight: number;
  collider: { hx: number; hy: number; hz: number; radius: number };
  maxEngineForce: number;
  maxPowerW: number;
  maxBrakeForce: number;
  /** Longitudinal drag force = dragK * v * |v|. */
  dragK: number;
  /** Downforce = downK * v^2, used as tyre load. Not a magic pace bonus. */
  downK: number;
  rolling: number;
  tyreMu: number;
  maxSteerRad: number;
  fuelCapacityKg: number;
  fuelKgPerLap: number;
  /** 0 when the series does not refuel. Endurance uses a real rate. */
  refuelKgPerSec: number;
  pitStopBaseSec: number;
}

export interface DriverConfig {
  id: string;
  name: string;
  /** 1 is the reference. Target corner speed is scaled by this. */
  pace: number;
  aggression: number;
  consistency: number;
}

export interface TeamConfig {
  id: string;
  name: string;
  code: string;
  color: string;
  accent: string;
  /** Engine and baseline grip. Kept tight so strategy can beat a faster car. */
  carPace: number;
  /** Multiplier on the pit stop. Lower is a sharper crew. */
  crew: number;
  drivers: [DriverConfig, DriverConfig];
}

export interface SeriesConfig {
  id: SeriesId;
  name: string;
  shortName: string;
  available: boolean;
  blurb: string;
  classes: CarClassConfig[];
  compounds: CompoundConfig[];
  teams: TeamConfig[];
  pitLaneSpeed: number;
  raceLengths: number[];
  defaultLaps: number;
  refuelAllowed: boolean;
  /** Planned for endurance: a driver can only do a stint, then must swap. */
  driverStints: boolean;
  multiClass: boolean;
  nightRacing: boolean;
  weather: boolean;
}

const slick = (
  id: CompoundId,
  label: string,
  letter: string,
  color: string,
  ink: string,
  grip: number,
  wearPerMeter: number,
  wetGrip: number,
): CompoundConfig => ({ id, label, letter, color, ink, grip, wetGrip, wearPerMeter });

const openWheelClass: CarClassConfig = {
  id: "ow-01",
  name: "OW-01",
  archetype: "open-wheel",
  massKg: 798,
  wheelbase: 3.45,
  trackWidth: 1.72,
  length: 5.6,
  width: 2.0,
  height: 1.05,
  rideHeight: 0.34,
  collider: { hx: 0.68, hy: 0.16, hz: 1.9, radius: 0.12 },
  maxEngineForce: 11500,
  maxPowerW: 680000,
  maxBrakeForce: 22000,
  dragK: 1.05,
  downK: 2.35,
  rolling: 0.012,
  tyreMu: 1.72,
  maxSteerRad: 0.46,
  fuelCapacityKg: 110,
  fuelKgPerLap: 4.4,
  refuelKgPerSec: 0,
  pitStopBaseSec: 2.55,
};

const hypercar: CarClassConfig = {
  id: "hypercar",
  name: "Hypercar",
  archetype: "prototype",
  massKg: 1030,
  wheelbase: 3.2,
  trackWidth: 1.66,
  length: 5.1,
  width: 2.0,
  height: 1.15,
  rideHeight: 0.32,
  collider: { hx: 0.78, hy: 0.22, hz: 2.15, radius: 0.1 },
  maxEngineForce: 9800,
  maxPowerW: 520000,
  maxBrakeForce: 18000,
  dragK: 0.72,
  downK: 2.8,
  rolling: 0.013,
  tyreMu: 1.55,
  maxSteerRad: 0.4,
  fuelCapacityKg: 90,
  fuelKgPerLap: 5.6,
  refuelKgPerSec: 3.2,
  pitStopBaseSec: 2.7,
};

const gt3: CarClassConfig = {
  id: "gt3",
  name: "GT3",
  archetype: "gt",
  massKg: 1280,
  wheelbase: 2.7,
  trackWidth: 1.7,
  length: 4.7,
  width: 2.05,
  height: 1.25,
  rideHeight: 0.3,
  collider: { hx: 0.86, hy: 0.28, hz: 2.05, radius: 0.08 },
  maxEngineForce: 8600,
  maxPowerW: 410000,
  maxBrakeForce: 16000,
  dragK: 0.62,
  downK: 1.15,
  rolling: 0.015,
  tyreMu: 1.48,
  maxSteerRad: 0.48,
  fuelCapacityKg: 110,
  fuelKgPerLap: 6.2,
  refuelKgPerSec: 2.6,
  pitStopBaseSec: 2.9,
};

/**
 * Teams are fiction. Pace gaps are deliberately small: a clean stop and a
 * tyre call should be able to jump a slightly quicker car.
 */
const openWheelTeams: TeamConfig[] = [
  {
    id: "vale",
    name: "Vale Motorsport",
    code: "VAL",
    color: "#d0121a",
    accent: "#f4f1ea",
    carPace: 1,
    crew: 0.94,
    drivers: [
      { id: "moreau", name: "A. MOREAU", pace: 1, aggression: 0.62, consistency: 0.94 },
      { id: "varga", name: "L. VARGA", pace: 0.984, aggression: 0.78, consistency: 0.86 },
    ],
  },
  {
    id: "northstar",
    name: "Northstar GP",
    code: "NOR",
    color: "#2f6fed",
    accent: "#d7e6ff",
    carPace: 0.998,
    crew: 0.98,
    drivers: [
      { id: "okonkwo", name: "S. OKONKWO", pace: 0.996, aggression: 0.7, consistency: 0.9 },
      { id: "hale", name: "M. HALE", pace: 0.98, aggression: 0.55, consistency: 0.92 },
    ],
  },
  {
    id: "aureole",
    name: "Aureole Racing",
    code: "AUR",
    color: "#f0a202",
    accent: "#1a1206",
    carPace: 0.996,
    crew: 1,
    drivers: [
      { id: "ishikawa", name: "R. ISHIKAWA", pace: 0.993, aggression: 0.66, consistency: 0.91 },
      { id: "novak", name: "P. NOVAK", pace: 0.978, aggression: 0.84, consistency: 0.8 },
    ],
  },
  {
    id: "kiteworks",
    name: "Kiteworks",
    code: "KIT",
    color: "#7a3cff",
    accent: "#d6ff4a",
    carPace: 0.994,
    crew: 1.04,
    drivers: [
      { id: "berg", name: "C. BERG", pace: 0.99, aggression: 0.58, consistency: 0.93 },
      { id: "duarte", name: "N. DUARTE", pace: 0.976, aggression: 0.88, consistency: 0.78 },
    ],
  },
  {
    id: "sable",
    name: "Sable Arrow",
    code: "SAB",
    color: "#2a3038",
    accent: "#ff6a2a",
    carPace: 0.993,
    crew: 1.08,
    drivers: [
      { id: "costa", name: "E. COSTA", pace: 0.988, aggression: 0.74, consistency: 0.85 },
      { id: "adler", name: "J. ADLER", pace: 0.974, aggression: 0.5, consistency: 0.9 },
    ],
  },
];

const dryCompounds = {
  openWheel: [
    slick("soft", "Soft", "S", "#ff3b30", "#fff8f6", 1.035, 0.000052, 0.62),
    slick("medium", "Medium", "M", "#ffd23a", "#1a1404", 0.988, 0.000027, 0.66),
    slick("hard", "Hard", "H", "#f3f4f6", "#16181d", 0.948, 0.000016, 0.7),
    slick("intermediate", "Inter", "I", "#3dbe5a", "#06210f", 0.9, 0.000022, 0.98),
    slick("wet", "Wet", "W", "#3aa0ff", "#041018", 0.74, 0.000034, 1.05),
  ],
  endurance: [
    slick("soft", "Soft", "S", "#ff3b30", "#fff8f6", 1.02, 0.00004, 0.64),
    slick("medium", "Medium", "M", "#ffd23a", "#1a1404", 0.99, 0.00002, 0.68),
    slick("hard", "Hard", "H", "#f3f4f6", "#16181d", 0.96, 0.000012, 0.72),
  ],
  gt: [
    slick("soft", "Soft", "S", "#ff3b30", "#fff8f6", 1.02, 0.000048, 0.64),
    slick("medium", "Medium", "M", "#ffd23a", "#1a1404", 0.985, 0.000026, 0.68),
    slick("hard", "Hard", "H", "#f3f4f6", "#16181d", 0.95, 0.000015, 0.72),
  ],
};

export const SERIES: SeriesConfig[] = [
  {
    id: "open-wheel",
    name: "Open Wheel",
    shortName: "OW",
    available: true,
    blurb: "Sprint race, no refuelling. Softs fall off if you leave them out. Rain brings the green and blue tyres in.",
    classes: [openWheelClass],
    compounds: dryCompounds.openWheel,
    teams: openWheelTeams,
    pitLaneSpeed: 22.2,
    raceLengths: [6, 10, 15],
    defaultLaps: 10,
    refuelAllowed: false,
    driverStints: false,
    multiClass: false,
    nightRacing: false,
    weather: true,
  },
  {
    id: "endurance",
    name: "Endurance",
    shortName: "END",
    available: false,
    blurb: "Multi-class, driver stints, refuelling, and night running. Not in this build.",
    classes: [hypercar, { ...gt3, id: "end-gt3", name: "GT3" }],
    compounds: dryCompounds.endurance,
    teams: [],
    pitLaneSpeed: 22.2,
    raceLengths: [20, 40],
    defaultLaps: 20,
    refuelAllowed: true,
    driverStints: true,
    multiClass: true,
    nightRacing: true,
    weather: true,
  },
  {
    id: "gt",
    name: "GT",
    shortName: "GT",
    available: false,
    blurb: "Closed-cockpit sprint racing. Heavier cars, shorter stops. Not in this build.",
    classes: [gt3],
    compounds: dryCompounds.gt,
    teams: [],
    pitLaneSpeed: 22.2,
    raceLengths: [8, 12],
    defaultLaps: 12,
    refuelAllowed: false,
    driverStints: false,
    multiClass: false,
    nightRacing: false,
    weather: false,
  },
];

export function getSeries(id: SeriesId): SeriesConfig {
  const series = SERIES.find((s) => s.id === id);
  if (!series) throw new Error(`Unknown series ${id}`);
  return series;
}

export function compoundById(series: SeriesConfig, id: CompoundId): CompoundConfig {
  const found = series.compounds.find((c) => c.id === id);
  if (!found) throw new Error(`Series ${series.id} has no compound ${id}`);
  return found;
}

/** Identity modifiers. Crash physics replaces this in DamageModel. */
export const INTACT: PerformanceModifiers = {
  grip: 1,
  drag: 1,
  downforce: 1,
  engine: 1,
  steerPull: 0,
};
