import type { WheelFault, WheelStop } from "../types.ts";

export interface PitStopPlan {
  underSc: boolean;
  wing: boolean;
  jacksUp: number;
  jacksDown: number;
  releaseLight: number;
  stationary: number;
  wingDone: number;
  wheels: [WheelStop, WheelStop, WheelStop, WheelStop];
}

export interface PitStopInput {
  baseSec: number;
  /** Lower is a sharper crew. 1 is the reference. */
  crew: number;
  /** 0..1, already drawn for this car. */
  jitter: number;
  wing: boolean;
  underSafetyCar: boolean;
  refuelSec: number;
  rand: () => number;
}

/**
 * Critical path of one stop. Four guns run together. A wing change or a
 * refuel holds the jacks until that work finishes. A slow gun or a
 * cross-threaded nut only delays the corner that failed.
 */
export function planPitStop(input: PitStopInput): PitStopPlan {
  const crew = clamp(input.crew, 0.75, 1.3);
  // A clean stop matches the old single timer. Faults, a wing, and refuelling add on top.
  let nominal = input.baseSec * crew + Math.max(0, input.jitter);
  if (input.underSafetyCar) nominal *= 0.86;
  nominal = Math.max(1.7, nominal);
  const jacksUp = Math.min(0.42, nominal * 0.16);
  const releaseTail = 0.28;
  const wheelEnd = nominal - releaseTail;
  const pSlow = (input.underSafetyCar ? 0.03 : 0.06) * crew;
  const pCross = (input.underSafetyCar ? 0.01 : 0.025) * crew;
  const spans = [0, 1, 2, 3].map(() => 0.86 + input.rand() * 0.14);
  let slowest = 0;
  for (let i = 1; i < spans.length; i++) if (spans[i] > spans[slowest]) slowest = i;
  spans[slowest] = 1;

  const wheels = [0, 1, 2, 3].map((index) => {
    const roll = input.rand();
    let fault: WheelFault = "none";
    let extra = 0;
    if (roll < pSlow) {
      fault = "slow-gun";
      extra = 0.7;
    } else if (roll < pSlow + pCross) {
      fault = "cross-thread";
      extra = 1.15;
    }
    const gunOn = jacksUp + 0.03 + index * 0.012;
    const service = Math.max(0.5, (wheelEnd - gunOn) * spans[index]) + extra;
    const off = gunOn + service * 0.34;
    const on = off + service * 0.28;
    const done = gunOn + service;
    return { fault, gunOn, off, on, done };
  }) as PitStopPlan["wheels"];

  const wheelsDone = Math.max(...wheels.map((wheel) => wheel.done));
  // The wing overlaps the guns, then keeps the car up for the same 5.2s the
  // old single timer added on top of a tyre stop.
  const wingDone = input.wing ? wheelsDone + 5.2 : 0;
  const refuelDone = input.refuelSec > 0 ? jacksUp + input.refuelSec : 0;
  const workDone = Math.max(wheelsDone, wingDone, refuelDone);
  const jacksDown = workDone + 0.1;
  const releaseLight = jacksDown + 0.12;
  const stationary = releaseLight + 0.06;
  return {
    underSc: input.underSafetyCar,
    wing: input.wing,
    jacksUp,
    jacksDown,
    releaseLight,
    stationary,
    wingDone,
    wheels,
  };
}

export function wheelService(wheel: WheelStop): number {
  return Math.max(0, wheel.done - wheel.gunOn);
}

export interface FastLaneCar {
  id: number;
  s: number;
  speed: number;
  phase: string;
}

/**
 * True when a car in the pit lane is alongside or just ahead of the box
 * and still moving. A teammate waiting behind, or a car already up on jacks,
 * does not count.
 */
export function releaseIsUnsafe(input: { boxS: number; selfId: number; cars: FastLaneCar[] }): boolean {
  for (const other of input.cars) {
    if (other.id === input.selfId) continue;
    if (other.phase !== "pit-lane" && other.phase !== "pit-exit") continue;
    if (other.speed < 8) continue;
    const ahead = other.s - input.boxS;
    if (ahead < -3 || ahead > 20) continue;
    return true;
  }
  return false;
}

export function stopLabel(plan: PitStopPlan, elapsed: number, held: boolean): string {
  if (held && elapsed >= plan.stationary) return "UNSAFE";
  if (elapsed < plan.jacksUp - 0.12) return "ON MARKS";
  if (elapsed < plan.jacksUp) return "JACKS";
  const wheelsDone = Math.max(...plan.wheels.map((wheel) => wheel.done));
  if (plan.wing && elapsed < plan.wingDone && elapsed >= wheelsDone) return "WING";
  if (elapsed < Math.max(wheelsDone, plan.wing ? plan.wingDone : 0)) return "GUNS";
  if (elapsed < plan.jacksDown) return "DOWN";
  if (elapsed + 0.02 < plan.releaseLight) return "LIGHT";
  return "GO";
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}
