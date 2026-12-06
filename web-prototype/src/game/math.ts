export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function wrapPi(a: number): number {
  const t = Math.PI * 2;
  let x = ((a + Math.PI) % t + t) % t - Math.PI;
  if (x === -Math.PI) x = Math.PI;
  return x;
}

export function wrapRange(s: number, length: number): number {
  if (length <= 0) return 0;
  return ((s % length) + length) % length;
}

/** Signed shortest forward delta along a loop, in (-length/2, length/2]. */
export function forwardDelta(prev: number, next: number, length: number): number {
  let d = next - prev;
  if (d < -length * 0.5) d += length;
  if (d > length * 0.5) d -= length;
  return d;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Yaw 0 faces +Z. Positive yaw turns toward +X (a right turn, viewed from above). */
export function quatFromYaw(yaw: number, out: Quat): Quat {
  const h = yaw * 0.5;
  out.x = 0;
  out.y = Math.sin(h);
  out.z = 0;
  out.w = Math.cos(h);
  return out;
}

export function rotateQuat(q: Quat, v: Vec3, out: Vec3): Vec3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  out.x = v.x + q.w * tx + (q.y * tz - q.z * ty);
  out.y = v.y + q.w * ty + (q.z * tx - q.x * tz);
  out.z = v.z + q.w * tz + (q.x * ty - q.y * tx);
  return out;
}

export function formatClock(t: number): string {
  if (!Number.isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60);
  const s = Math.floor(t - m * 60);
  const ms = Math.floor((t - Math.floor(t)) * 10);
  return `${m}:${s.toString().padStart(2, "0")}.${ms}`;
}

export function formatLap(t: number | null): string {
  if (t === null || !Number.isFinite(t) || t <= 0) return "—";
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  const body = s.toFixed(3).padStart(6, "0");
  return m > 0 ? `${m}:${body}` : body;
}

export function formatGap(seconds: number | null, lapsDown: number): string {
  if (lapsDown >= 1) return `+${lapsDown} LAP`;
  if (seconds === null) return "LEADER";
  if (!Number.isFinite(seconds)) return "—";
  if (seconds < 0.05) return "+0.000";
  if (seconds < 10) return `+${seconds.toFixed(3)}`;
  return `+${seconds.toFixed(1)}`;
}
