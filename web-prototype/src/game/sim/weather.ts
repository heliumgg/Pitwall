import type { CompoundId } from "../types.ts";
import { mulberry32 } from "../math.ts";

export interface WeatherState {
  /** 0 clear, 1 a downpour. Follows the forecast for the lap. */
  rain: number;
  /** Water on the asphalt. Lags the rain. */
  wetness: number;
  /** 0 the racing line is as wet as the rest. 1 it has dried. */
  lineDry: number;
}

/**
 * One chance per lap. Races shorter than 6 laps stay essentially dry so a
 * sprint smoke test is not a wet lottery. A normal 6-lap race gets a shower.
 */
export function buildForecast(laps: number, seed: number): number[] {
  const rand = mulberry32((seed + 17) >>> 0);
  if (laps < 6) return Array.from({ length: laps }, () => 0);
  const start = 2 + Math.floor(rand() * Math.max(1, laps - 4));
  const span = 1 + Math.floor(rand() * 2);
  return Array.from({ length: laps }, (_, index) => {
    const lap = index + 1;
    if (lap >= start && lap < start + span) return 0.62 + rand() * 0.34;
    return rand() * 0.1;
  });
}

export function paceAt(dry: number, wetGrip: number, wetness: number): number {
  const w = clamp(wetness, 0, 1);
  return dry * (1 - w) + wetGrip * w;
}

/** Wetness under a car. The racing line sheds water once the rain eases. */
export function localWetness(trackWet: number, lineDry: number, onLine: boolean): number {
  const wet = clamp(trackWet, 0, 1);
  if (!onLine) return wet;
  return wet * (1 - clamp(lineDry, 0, 1) * 0.7);
}

export function tickWeather(state: WeatherState, dt: number, targetRain: number, carsOnLine: number): void {
  state.rain += (clamp(targetRain, 0, 1) - state.rain) * Math.min(1, dt * 0.22);
  state.rain = clamp(state.rain, 0, 1);
  const soak = state.rain * 0.92;
  state.wetness += (soak - state.wetness) * Math.min(1, dt * 0.08);
  state.wetness = clamp(state.wetness, 0, 1);
  const dryPush = (1 - state.rain) * 0.28 + Math.min(1, carsOnLine / 4) * 0.22;
  const rewet = state.rain * 0.4;
  state.lineDry += (dryPush * (1 - state.lineDry) - rewet * state.lineDry) * Math.min(1, dt * 0.18);
  state.lineDry = clamp(state.lineDry, 0, 1);
}

export function slickCompound(id: CompoundId): boolean {
  return id === "soft" || id === "medium" || id === "hard";
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}
