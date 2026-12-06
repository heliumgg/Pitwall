import type { CarClassConfig } from "../config/series.ts";
import { clamp, wrapPi } from "../math.ts";
import { pitPoseAt, type Track } from "../track/circuit.ts";

export interface Traffic {
  progress: number;
  lateral: number;
  speed: number;
}

export interface DriverSense {
  dt: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  s: number;
  lateral: number;
  progress: number;
  track: Track;
  hint: number;
  car: CarClassConfig;
  mass: number;
  /** tyreMu × compound × wear × surface, already combined. */
  mu: number;
  pace: number;
  aggression: number;
  noise: number;
  halfWidth: number;
  followPit: boolean;
  pitCap: number | null;
  /** Positive when the box is still ahead along the pit straight. */
  stopDist: number | null;
  neighbors: Traffic[];
  allowOvertake: boolean;
  defendSide: number;
  defendUntil: number;
  raceTime: number;
  carId: number;
}

export interface DriverCommand {
  throttle: number;
  brake: number;
  steer: number;
  defendSide: number;
  defendUntil: number;
}

export function driveDecision(sense: DriverSense): DriverCommand {
  const { track, car } = sense;
  let target = planSpeed(sense) * (1 + sense.noise);
  if (sense.pitCap !== null) target = Math.min(target, sense.pitCap);
  if (sense.stopDist !== null) {
    const dist = Math.max(0, sense.stopDist);
    const creep = Math.sqrt(2 * 5.2 * dist);
    target = Math.min(target, Math.max(0.4, creep));
    if (sense.stopDist < 1.2) target = 0;
  }

  const traffic = considerTraffic(sense, target);
  target = traffic.target;
  let defendSide = sense.defendSide;
  let defendUntil = sense.defendUntil;
  if (traffic.defendSide !== 0 && sense.raceTime < traffic.defendUntil) {
    defendSide = traffic.defendSide;
    defendUntil = traffic.defendUntil;
  } else if (sense.raceTime >= defendUntil) {
    defendSide = 0;
  }

  const look = clamp(8 + Math.max(0, sense.speed) * 0.33, 10, 36);
  let aimX: number;
  let aimZ: number;
  if (sense.followPit) {
    const proj = track.pitProject(sense.x, sense.z, 0);
    const aim = pitPoseAt(track.pit, proj.sPit + Math.min(look, 16));
    aimX = aim.x;
    aimZ = aim.z;
  } else {
    const preview = track.pointAt(sense.s + look, 0);
    const room = sense.halfWidth - 1.2;
    const lat = clamp(preview.lineLat + traffic.bias, -room, room);
    const aim = track.pointAt(sense.s + look, lat);
    aimX = aim.x;
    aimZ = aim.z;
  }

  const desired = Math.atan2(aimX - sense.x, aimZ - sense.z);
  let err = wrapPi(desired - sense.yaw);
  if (Math.abs(err) > 1.2) target = Math.min(target, 12);
  const steer = clamp(err / 0.4, -1, 1);

  const errV = target - Math.max(-2, sense.speed);
  let throttle = 0;
  let brake = 0;
  const vRef = clamp(target, 8, 90);
  const drag = car.dragK * vRef * vRef;
  const avail = Math.min(car.maxEngineForce, car.maxPowerW / vRef);
  const feed = clamp(drag / Math.max(1, avail), 0, 0.8);
  if (errV > 0.45) throttle = clamp(feed + errV / 7, 0.12, 1);
  else if (errV < -0.8) brake = clamp(-errV / 9, 0.08, 1);
  else throttle = feed * 0.85;
  throttle *= traffic.throttleScale;
  if (traffic.throttleScale < 0.35) brake = Math.max(brake, 0.25);

  return { throttle, brake, steer, defendSide, defendUntil };
}

function planSpeed(sense: DriverSense): number {
  const scale = clamp(sense.pace, 0.9, 1.02);
  let cap = 94 * scale;
  const { mu, mass, car, track, s } = sense;
  for (let d = 0; d <= 160; d += 10) {
    const pose = track.pointAt(s + d, 0);
    const vCorner = cornerSpeed(pose.curvature, mu, mass, car.downK) * scale;
    const a = Math.max(10.5, mu * 9.2);
    const vNeed = Math.sqrt(vCorner * vCorner + 2 * a * d);
    if (vNeed < cap) cap = vNeed;
  }
  return cap;
}

function cornerSpeed(kappa: number, mu: number, mass: number, downK: number): number {
  const k = Math.abs(kappa);
  if (k < 0.0016) return 200;
  const aero = (mu * downK) / mass;
  const denom = k - aero;
  if (denom <= 0.0011) return 200;
  return Math.sqrt((mu * 9.81) / denom);
}

function considerTraffic(
  sense: DriverSense,
  target: number,
): { target: number; bias: number; throttleScale: number; defendSide: number; defendUntil: number } {
  let bias = 0;
  let throttleScale = 1;
  let defendSide = 0;
  let defendUntil = sense.defendUntil;
  if (sense.followPit) return { target, bias, throttleScale, defendSide, defendUntil };

  let ahead: Traffic | null = null;
  let aheadDist = 40;
  let behind: Traffic | null = null;
  let behindDist = 24;
  for (const other of sense.neighbors) {
    const delta = other.progress - sense.progress;
    if (delta > 0.8 && delta < aheadDist) {
      ahead = other;
      aheadDist = delta;
    } else if (delta < -0.8 && -delta < behindDist) {
      behind = other;
      behindDist = -delta;
    }
  }

  if (ahead && aheadDist < 8 && Math.abs(ahead.lateral - sense.lateral) < 1.9) {
    if (aheadDist < 4.2) throttleScale = 0.22;
    else target = Math.min(target, ahead.speed + 0.8);
  }

  const room = sense.halfWidth - 1.35;
  if (sense.allowOvertake && ahead && aheadDist < 12 + sense.aggression * 14 && target > ahead.speed + 1.4) {
    const k = Math.abs(sense.track.pointAt(sense.s + 20, 0).curvature);
    if (k < 0.028) {
      let side = ahead.lateral > 0.35 ? -1 : ahead.lateral < -0.35 ? 1 : sense.carId % 2 === 0 ? -1 : 1;
      const reach = Math.min(room, 2.4 + sense.aggression * 1.1);
      if (Math.abs(sense.lateral + side * reach) > room) side *= -1;
      bias = side * reach;
    }
  }

  if (sense.raceTime < sense.defendUntil && sense.defendSide !== 0) {
    bias += sense.defendSide * 1.55;
  } else if (behind && behindDist < 18 && Math.abs(sense.track.pointAt(sense.s, 0).curvature) < 0.012) {
    const cover = Math.sign(behind.lateral - sense.lateral) || Math.sign(behind.lateral) || (sense.carId % 2 === 0 ? 1 : -1);
    defendSide = cover;
    defendUntil = sense.raceTime + 1.5;
    bias += cover * 1.45 * sense.aggression;
  }

  // Alongside: steer away rather than into the other car.
  for (const other of sense.neighbors) {
    const delta = other.progress - sense.progress;
    if (Math.abs(delta) < 6.5 && Math.abs(other.lateral - sense.lateral) < 2.6) {
      const away = Math.sign(sense.lateral - other.lateral) || (sense.carId % 2 === 0 ? -1 : 1);
      bias += away * 1.3;
      if (delta > 1.5 && aheadDist < 8) throttleScale = Math.min(throttleScale, 0.7);
    }
  }

  bias = clamp(bias, -room, room);
  return { target, bias, throttleScale, defendSide, defendUntil };
}
