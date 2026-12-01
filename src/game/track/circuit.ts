import { clamp, smoothstep, wrapPi } from "../math.ts";

export interface Knot {
  x: number;
  z: number;
  /** Target fillet radius in metres. Clamped so it fits the adjacent edges. */
  r: number;
}

export interface TrackSample {
  x: number;
  z: number;
  s: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  curvature: number;
  lineLat: number;
}

export interface PitSample {
  x: number;
  z: number;
  sTrack: number;
  sPit: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  /** Lateral offset from the main centerline, + is to the right of travel. */
  lateral: number;
}

export interface PitBox {
  teamIndex: number;
  sTrack: number;
  sPit: number;
  x: number;
  z: number;
  yaw: number;
}

export interface PitPath {
  samples: PitSample[];
  length: number;
  entryS: number;
  exitS: number;
  lateral: number;
  halfWidth: number;
  boxes: PitBox[];
  /** s ranges where the outer wall is open so the blend can cross. */
  gaps: { a: number; b: number }[];
}

export interface WallBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  yaw: number;
}

export interface GridSlot {
  index: number;
  s: number;
  lateral: number;
  x: number;
  z: number;
  yaw: number;
}

export interface TvCamera {
  id: "tv-start" | "tv-hairpin" | "tv-sweeper";
  name: string;
  x: number;
  y: number;
  z: number;
  lookX: number;
  lookY: number;
  lookZ: number;
}

export interface Track {
  name: string;
  samples: TrackSample[];
  length: number;
  halfWidth: number;
  kerb: number;
  runoff: number;
  wallLat: number;
  pit: PitPath;
  walls: WallBox[];
  grid: GridSlot[];
  cameras: TvCamera[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  sectorEnd: [number, number];
  project(x: number, z: number, hint: number): Projection;
  pointAt(s: number, lateral: number): Pose;
  curvatureAhead(s: number, distance: number): number;
  pitProject(x: number, z: number, hint: number): { sPit: number; sTrack: number; lateral: number; index: number };
}

export interface Projection {
  s: number;
  lateral: number;
  index: number;
  distance: number;
}

export interface Pose {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  yaw: number;
  curvature: number;
  lineLat: number;
  s: number;
}

interface Fillet {
  p0x: number;
  p0z: number;
  p1x: number;
  p1z: number;
  cx: number;
  cz: number;
  r: number;
  a0: number;
  sweep: number;
  skip: boolean;
}

const PITWALL_GP: Knot[] = [
  { x: 0, z: 0, r: 42 },
  { x: 560, z: 6, r: 72 },
  { x: 780, z: 170, r: 58 },
  { x: 840, z: 400, r: 96 },
  { x: 660, z: 590, r: 52 },
  { x: 390, z: 630, r: 84 },
  { x: 150, z: 500, r: 44 },
  { x: 40, z: 310, r: 34 },
  { x: 90, z: 140, r: 40 },
  { x: -30, z: 36, r: 46 },
];

export function buildCircuit(): Track {
  const raw = filletLoop(PITWALL_GP, 3);
  if (raw.length < 20) throw new Error("Circuit fillet produced an empty centerline");
  let samples = dress(raw);
  const straight = longestStraight(samples);
  if (straight.length < 340) {
    throw new Error(`Pit straight is only ${straight.length.toFixed(0)}m`);
  }
  const behind = Math.min(155, straight.length * 0.36);
  const finishS = straight.s0 + behind;
  samples = rebase(samples, finishS);
  finalizeLength(samples);
  const trackLength = loopLength(samples);
  applyCurvatureAndLine(samples, trackLength, 6.4);

  const straightAfter = straight.length - behind;
  // Entry sits far enough past the line that a car can brake from racing speed.
  const entryS = Math.min(130, Math.max(90, straightAfter * 0.34));
  const exitS = Math.max(entryS + 150, straightAfter - 32);
  const halfWidth = 6.5;
  const kerb = 1.45;
  const runoff = 6.2;
  const wallLat = halfWidth + kerb + runoff;
  const pitLateral = wallLat + 7.4;
  const pit = buildPit(samples, trackLength, entryS, exitS, pitLateral, 3.15, wallLat);
  const walls = buildWalls(samples, trackLength, wallLat, pit);
  const grid = buildGrid(samples, trackLength, halfWidth);
  const cameras = buildCameras(samples, trackLength, wallLat, pitLateral);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of samples) {
    minX = Math.min(minX, s.x);
    maxX = Math.max(maxX, s.x);
    minZ = Math.min(minZ, s.z);
    maxZ = Math.max(maxZ, s.z);
  }

  const track: Track = {
    name: "Pitwall GP",
    samples,
    length: trackLength,
    halfWidth,
    kerb,
    runoff,
    wallLat,
    pit,
    walls,
    grid,
    cameras,
    bounds: { minX, maxX, minZ, maxZ },
    sectorEnd: [trackLength / 3, (2 * trackLength) / 3],
    project: (x, z, hint) => project(samples, trackLength, x, z, hint),
    pointAt: (s, lateral) => pointAt(samples, trackLength, s, lateral),
    curvatureAhead: (s, distance) => curvatureAhead(samples, trackLength, s, distance),
    pitProject: (x, z, hint) => pitProject(pit, x, z, hint),
  };
  assertSane(track);
  return track;
}

function filletLoop(knots: Knot[], step: number): { x: number; z: number }[] {
  const n = knots.length;
  const fillets: Fillet[] = [];
  for (let i = 0; i < n; i++) {
    const prev = knots[(i - 1 + n) % n];
    const curr = knots[i];
    const next = knots[(i + 1) % n];
    let inX = curr.x - prev.x;
    let inZ = curr.z - prev.z;
    const inL = Math.hypot(inX, inZ) || 1;
    inX /= inL;
    inZ /= inL;
    let outX = next.x - curr.x;
    let outZ = next.z - curr.z;
    const outL = Math.hypot(outX, outZ) || 1;
    outX /= outL;
    outZ /= outL;
    const cross = inX * outZ - inZ * outX;
    const dot = clamp(inX * outX + inZ * outZ, -1, 1);
    const phi = Math.atan2(cross, dot);
    const absPhi = Math.abs(phi);
    if (absPhi < 0.05) {
      fillets.push({
        p0x: curr.x,
        p0z: curr.z,
        p1x: curr.x,
        p1z: curr.z,
        cx: curr.x,
        cz: curr.z,
        r: 0,
        a0: 0,
        sweep: 0,
        skip: true,
      });
      continue;
    }
    let d = curr.r * Math.tan(absPhi / 2);
    const maxD = Math.min(inL, outL) * 0.46;
    if (d > maxD) d = maxD;
    const r = d / Math.tan(absPhi / 2);
    const p0x = curr.x - inX * d;
    const p0z = curr.z - inZ * d;
    const p1x = curr.x + outX * d;
    const p1z = curr.z + outZ * d;
    const side = Math.sign(cross) || 1;
    const lx = -inZ;
    const lz = inX;
    const cx = p0x + lx * side * r;
    const cz = p0z + lz * side * r;
    const a0 = Math.atan2(p0z - cz, p0x - cx);
    const a1 = Math.atan2(p1z - cz, p1x - cx);
    let sweep = a1 - a0;
    if (side > 0) {
      while (sweep <= 0) sweep += Math.PI * 2;
    } else {
      while (sweep >= 0) sweep -= Math.PI * 2;
    }
    fillets.push({ p0x, p0z, p1x, p1z, cx, cz, r, a0, sweep, skip: false });
  }

  const points: { x: number; z: number }[] = [];
  const push = (x: number, z: number) => {
    const last = points[points.length - 1];
    if (last && (last.x - x) ** 2 + (last.z - z) ** 2 < 0.04) return;
    points.push({ x, z });
  };
  for (let i = 0; i < n; i++) {
    const f = fillets[i];
    const next = fillets[(i + 1) % n];
    if (f.skip) push(f.p0x, f.p0z);
    else {
      const arcLen = Math.abs(f.sweep) * f.r;
      const steps = Math.max(2, Math.ceil(arcLen / step));
      for (let s = 0; s <= steps; s++) {
        const a = f.a0 + f.sweep * (s / steps);
        push(f.cx + Math.cos(a) * f.r, f.cz + Math.sin(a) * f.r);
      }
    }
    const dist = Math.hypot(next.p0x - f.p1x, next.p0z - f.p1z);
    const steps = Math.max(1, Math.ceil(dist / step));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      push(f.p1x + (next.p0x - f.p1x) * t, f.p1z + (next.p0z - f.p1z) * t);
    }
  }
  return points;
}

function dress(raw: { x: number; z: number }[]): TrackSample[] {
  const samples: TrackSample[] = raw.map((p) => ({
    x: p.x,
    z: p.z,
    s: 0,
    tx: 0,
    tz: 1,
    nx: 1,
    nz: 0,
    curvature: 0,
    lineLat: 0,
  }));
  stampFrame(samples);
  return samples;
}

function stampFrame(samples: TrackSample[]): void {
  const n = samples.length;
  let s = 0;
  samples[0].s = 0;
  for (let i = 1; i < n; i++) {
    s += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].z - samples[i - 1].z);
    samples[i].s = s;
  }
  const length = s + Math.hypot(samples[0].x - samples[n - 1].x, samples[0].z - samples[n - 1].z);
  for (let i = 0; i < n; i++) {
    const a = samples[(i - 1 + n) % n];
    const b = samples[(i + 1) % n];
    let tx = b.x - a.x;
    let tz = b.z - a.z;
    const mag = Math.hypot(tx, tz) || 1;
    tx /= mag;
    tz /= mag;
    samples[i].tx = tx;
    samples[i].tz = tz;
    samples[i].nx = tz;
    samples[i].nz = -tx;
  }
  // stash length by writing curvature later; callers recompute length from geometry
  samples[0].curvature = length;
}

function loopLength(samples: TrackSample[]): number {
  const n = samples.length;
  const last = samples[n - 1];
  return last.s + Math.hypot(samples[0].x - last.x, samples[0].z - last.z);
}

function finalizeLength(samples: TrackSample[]): void {
  stampFrame(samples);
}

function longestStraight(samples: TrackSample[]): { s0: number; s1: number; length: number } {
  const length = loopLength(samples);
  const n = samples.length;
  const straight: boolean[] = samples.map((s) => Math.abs(estimateCurvature(samples, s, length)) < 0.004);
  let best = { s0: 0, s1: 0, length: 0 };
  let i = 0;
  while (i < n) {
    if (!straight[i]) {
      i++;
      continue;
    }
    const s0 = samples[i].s;
    let j = i;
    while (j < n && straight[j]) j++;
    const s1 = j < n ? samples[j].s : length;
    if (s1 - s0 > best.length) best = { s0, s1, length: s1 - s0 };
    i = j;
  }
  return best;
}

function estimateCurvature(samples: TrackSample[], sample: TrackSample, length: number): number {
  const i = samples.indexOf(sample);
  return curvatureAtIndex(samples, i, length);
}

function curvatureAtIndex(samples: TrackSample[], i: number, length: number): number {
  const n = samples.length;
  const a = samples[(i - 1 + n) % n];
  const b = samples[(i + 1) % n];
  const h0 = Math.atan2(a.tx, a.tz);
  const h1 = Math.atan2(b.tx, b.tz);
  const dh = wrapPi(h1 - h0);
  const ds = Math.max(1, ((b.s - a.s + length) % length) || length / n);
  return dh / ds;
}

function rebase(samples: TrackSample[], finishS: number): TrackSample[] {
  const length = loopLength(samples);
  const target = ((finishS % length) + length) % length;
  let idx = 0;
  for (let i = 0; i < samples.length; i++) {
    if (samples[i].s <= target) idx = i;
  }
  const a = samples[idx];
  const b = samples[(idx + 1) % samples.length];
  const span = idx === samples.length - 1 ? length - a.s : b.s - a.s;
  const t = span > 0.001 ? clamp((target - a.s) / span, 0, 1) : 0;
  const start = {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
  };
  const rotated: { x: number; z: number }[] = [start];
  for (let k = 1; k < samples.length; k++) {
    const s = samples[(idx + k) % samples.length];
    if ((idx + k) % samples.length === idx) break;
    rotated.push({ x: s.x, z: s.z });
  }
  // Drop points that sit behind the new origin on the first segment.
  const filtered = rotated.filter((p, i) => {
    if (i === 0) return true;
    return (p.x - start.x) ** 2 + (p.z - start.z) ** 2 > 0.25;
  });
  return dress(filtered);
}

function applyCurvatureAndLine(samples: TrackSample[], length: number, halfWidth: number): void {
  const n = samples.length;
  const raw = new Array<number>(n);
  for (let i = 0; i < n; i++) raw[i] = curvatureAtIndex(samples, i, length);
  const curved = raw.slice();
  const tmp = new Array<number>(n);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      tmp[i] = (curved[(i - 2 + n) % n] + curved[(i - 1 + n) % n] * 2 + curved[i] * 3 + curved[(i + 1) % n] * 2 + curved[(i + 2) % n]) / 9;
    }
    for (let i = 0; i < n; i++) curved[i] = tmp[i];
  }
  const maxOff = halfWidth - 1.55;
  const line = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const look = indexNear(samples, length, samples[i].s + 18);
    const k = curved[look];
    const mag = Math.min(maxOff, Math.abs(k) * 380);
    // Positive curvature is a right turn; the inside is to the right.
    line[i] = Math.sign(k) * mag;
  }
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < n; i++) {
      tmp[i] = (line[(i - 1 + n) % n] + line[i] * 2 + line[(i + 1) % n]) / 4;
    }
    for (let i = 0; i < n; i++) line[i] = tmp[i];
  }
  for (let i = 0; i < n; i++) {
    samples[i].curvature = curved[i];
    samples[i].lineLat = line[i];
  }
}

function indexNear(samples: TrackSample[], length: number, s: number): number {
  s = ((s % length) + length) % length;
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].s <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function pointAt(samples: TrackSample[], length: number, s: number, lateral: number): Pose {
  s = ((s % length) + length) % length;
  const i = indexNear(samples, length, s);
  const a = samples[i];
  const b = samples[(i + 1) % samples.length];
  const span = i === samples.length - 1 ? length - a.s : Math.max(0.001, b.s - a.s);
  const t = clamp(s - a.s, 0, span) / span;
  const tx = a.tx + (b.tx - a.tx) * t;
  const tz = a.tz + (b.tz - a.tz) * t;
  const mag = Math.hypot(tx, tz) || 1;
  const nx = a.nx + (b.nx - a.nx) * t;
  const nz = a.nz + (b.nz - a.nz) * t;
  const nmag = Math.hypot(nx, nz) || 1;
  const x = a.x + (b.x - a.x) * t + (nx / nmag) * lateral;
  const z = a.z + (b.z - a.z) * t + (nz / nmag) * lateral;
  return {
    x,
    z,
    tx: tx / mag,
    tz: tz / mag,
    nx: nx / nmag,
    nz: nz / nmag,
    yaw: Math.atan2(tx / mag, tz / mag),
    curvature: a.curvature + (b.curvature - a.curvature) * t,
    lineLat: a.lineLat * (1 - t) + b.lineLat * t,
    s,
  };
}

export function pitPoseAt(pit: PitPath, sPit: number): { x: number; z: number; tx: number; tz: number } {
  const samples = pit.samples;
  if (!samples.length) return { x: 0, z: 0, tx: 0, tz: 1 };
  const s = clamp(sPit, 0, pit.length);
  let i = 0;
  while (i < samples.length - 2 && samples[i + 1].sPit < s) i++;
  const a = samples[i];
  const b = samples[Math.min(samples.length - 1, i + 1)];
  const span = b.sPit - a.sPit || 1;
  const t = clamp((s - a.sPit) / span, 0, 1);
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    tx: a.tx + (b.tx - a.tx) * t,
    tz: a.tz + (b.tz - a.tz) * t,
  };
}

function curvatureAhead(samples: TrackSample[], length: number, s: number, distance: number): number {
  let peak = 0;
  for (let d = 0; d <= distance; d += 8) {
    const p = pointAt(samples, length, s + d, 0);
    peak = Math.max(peak, Math.abs(p.curvature));
  }
  return peak;
}

function project(samples: TrackSample[], length: number, x: number, z: number, hint: number): Projection {
  const n = samples.length;
  const score = (i: number) => {
    const a = samples[i];
    const b = samples[(i + 1) % n];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const ab2 = abx * abx + abz * abz || 1;
    let t = ((x - a.x) * abx + (z - a.z) * abz) / ab2;
    t = clamp(t, 0, 1);
    const px = a.x + abx * t;
    const pz = a.z + abz * t;
    const dx = x - px;
    const dz = z - pz;
    const span = i === n - 1 ? length - a.s : b.s - a.s;
    return { i, t, dist2: dx * dx + dz * dz, s: a.s + span * t, px, pz, nx: a.nx, nz: a.nz };
  };
  let best = score(((hint % n) + n) % n);
  const consider = (i: number) => {
    const s = score((i + n) % n);
    if (s.dist2 < best.dist2) best = s;
  };
  for (let k = -16; k <= 16; k++) consider(hint + k);
  // A pit car sits ~20m off the racing line. Anything that far off the local
  // window gets a full pass so a folded circuit can't steal the projection.
  if (best.dist2 > 36) {
    for (let i = 0; i < n; i++) consider(i);
  }
  const lateral = (x - best.px) * best.nx + (z - best.pz) * best.nz;
  return { s: best.s, lateral, index: best.i, distance: Math.sqrt(best.dist2) };
}

function buildPit(
  samples: TrackSample[],
  length: number,
  entryS: number,
  exitS: number,
  lateral: number,
  halfWidth: number,
  wallLat: number,
): PitPath {
  const sStart = entryS;
  const sEnd = exitS + 30;
  const pitSamples: PitSample[] = [];
  let sPit = 0;
  let prevX = 0;
  let prevZ = 0;
  for (let s = sStart; s <= sEnd; s += 3) {
    const enter = smoothstep(entryS, entryS + 78, s);
    const exit = 1 - smoothstep(exitS - 24, exitS + 36, s);
    const lat = lateral * Math.min(enter, exit);
    const pose = pointAt(samples, length, s, lat);
    if (pitSamples.length) sPit += Math.hypot(pose.x - prevX, pose.z - prevZ);
    prevX = pose.x;
    prevZ = pose.z;
    pitSamples.push({
      x: pose.x,
      z: pose.z,
      sTrack: s,
      sPit,
      tx: pose.tx,
      tz: pose.tz,
      nx: pose.nx,
      nz: pose.nz,
      lateral: lat,
    });
  }
  const boxes: PitBox[] = [];
  const boxStart = entryS + 78;
  const boxEnd = exitS - 48;
  for (let team = 0; team < 5; team++) {
    const sTrack = boxStart + ((boxEnd - boxStart) * (team + 0.5)) / 5;
    const pose = pointAt(samples, length, sTrack, lateral);
    let sBox = pitSamples[0]?.sPit ?? 0;
    let best = Infinity;
    for (const p of pitSamples) {
      const d = Math.abs(p.sTrack - sTrack);
      if (d < best) {
        best = d;
        sBox = p.sPit;
      }
    }
    boxes.push({ teamIndex: team, sTrack, sPit: sBox, x: pose.x, z: pose.z, yaw: pose.yaw });
  }
  let entryCross = entryS;
  let exitCross = exitS;
  for (const p of pitSamples) {
    if (p.lateral >= wallLat) {
      entryCross = p.sTrack;
      break;
    }
  }
  for (let i = pitSamples.length - 1; i >= 0; i--) {
    if (pitSamples[i].lateral >= wallLat) {
      exitCross = pitSamples[i].sTrack;
      break;
    }
  }
  return {
    samples: pitSamples,
    length: sPit,
    entryS,
    exitS,
    lateral,
    halfWidth,
    boxes,
    gaps: [
      { a: entryCross - 22, b: entryCross + 22 },
      { a: exitCross - 22, b: exitCross + 22 },
    ],
  };
}

function pitProject(pit: PitPath, x: number, z: number, hint: number): { sPit: number; sTrack: number; lateral: number; index: number } {
  const samples = pit.samples;
  const n = samples.length;
  let bestI = 0;
  let bestD = Infinity;
  let bestT = 0;
  const scan = (from: number, to: number) => {
    for (let k = from; k <= to; k++) {
      const i = Math.max(0, Math.min(n - 2, k));
      const a = samples[i];
      const b = samples[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const ab2 = abx * abx + abz * abz || 1;
      let t = ((x - a.x) * abx + (z - a.z) * abz) / ab2;
      t = clamp(t, 0, 1);
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const d = (x - px) ** 2 + (z - pz) ** 2;
      if (d < bestD) {
        bestD = d;
        bestI = i;
        bestT = t;
      }
    }
  };
  const h = clamp(hint, 0, n - 2);
  scan(h - 8, h + 8);
  if (bestD > 12 * 12) scan(0, n - 2);
  const a = samples[bestI];
  const b = samples[Math.min(n - 1, bestI + 1)];
  const sPit = a.sPit + (b.sPit - a.sPit) * bestT;
  const sTrack = a.sTrack + (b.sTrack - a.sTrack) * bestT;
  const px = a.x + (b.x - a.x) * bestT;
  const pz = a.z + (b.z - a.z) * bestT;
  const lateral = (x - px) * a.nx + (z - pz) * a.nz;
  return { sPit, sTrack, lateral, index: bestI };
}

function buildWalls(samples: TrackSample[], length: number, wallLat: number, pit: PitPath): WallBox[] {
  const walls: WallBox[] = [];
  const hy = 0.85;
  const step = 10;
  for (let s = 0; s < length; s += step) {
    const pose = pointAt(samples, length, s + step * 0.5, 0);
    const yaw = pose.yaw;
    const place = (lat: number) => {
      walls.push({
        x: pose.x + pose.nx * lat,
        y: hy,
        z: pose.z + pose.nz * lat,
        hx: 0.42,
        hy,
        hz: step * 0.55,
        yaw,
      });
    };
    place(-wallLat);
    const blocked = pit.gaps.some((g) => s + step * 0.5 > g.a && s + step * 0.5 < g.b);
    if (!blocked) place(wallLat);
  }
  for (let i = 0; i < pit.samples.length - 1; i += 3) {
    const a = pit.samples[i];
    if (a.lateral < wallLat - 0.5) continue;
    const b = pit.samples[Math.min(pit.samples.length - 1, i + 3)];
    const mx = (a.x + b.x) * 0.5 + a.nx * (pit.halfWidth + 1.05);
    const mz = (a.z + b.z) * 0.5 + a.nz * (pit.halfWidth + 1.05);
    const span = Math.hypot(b.x - a.x, b.z - a.z) * 1.7;
    walls.push({
      x: mx,
      y: hy,
      z: mz,
      hx: 0.36,
      hy,
      hz: Math.max(2.2, span * 0.5),
      yaw: Math.atan2(a.tx, a.tz),
    });
  }
  return walls;
}

function buildGrid(samples: TrackSample[], length: number, halfWidth: number): GridSlot[] {
  // First real corner after the line decides which side is the inside.
  const k = pointAt(samples, length, 220, 0).curvature;
  const inside = (Math.sign(k) || 1) * Math.min(2.35, halfWidth - 3.4);
  const slots: GridSlot[] = [];
  for (let i = 0; i < 10; i++) {
    const s = length - 24 - i * 8.6;
    const lateral = i % 2 === 0 ? inside : -inside * 0.92;
    const pose = pointAt(samples, length, s, lateral);
    slots.push({ index: i, s, lateral, x: pose.x, z: pose.z, yaw: pose.yaw });
  }
  return slots;
}

function buildCameras(samples: TrackSample[], length: number, wallLat: number, pitLat: number): TvCamera[] {
  const pitSide = Math.sign(pitLat) || 1;
  const start = pointAt(samples, length, 20, pitSide * (wallLat + 5));
  const startLook = pointAt(samples, length, 160, 0);
  let hairpinS = 0;
  let hairpinK = 0;
  let sweeperS = length * 0.4;
  let sweeperScore = Infinity;
  for (let s = 200; s < length - 40; s += 8) {
    const k = Math.abs(pointAt(samples, length, s, 0).curvature);
    if (k > hairpinK) {
      hairpinK = k;
      hairpinS = s;
    }
    const score = Math.abs(k - 0.01);
    if (s > length * 0.35 && s < length * 0.7 && score < sweeperScore) {
      sweeperScore = score;
      sweeperS = s;
    }
  }
  const hair = pointAt(samples, length, hairpinS, 0);
  const hairSide = -Math.sign(hair.curvature || 1);
  const hairCam = pointAt(samples, length, hairpinS - 16, hairSide * (wallLat + 3));
  const sweep = pointAt(samples, length, sweeperS, 0);
  const sweepSide = -Math.sign(sweep.curvature || 1);
  const sweepCam = pointAt(samples, length, sweeperS - 24, sweepSide * (wallLat + 6));
  return [
    {
      id: "tv-start",
      name: "T-CAM START",
      x: start.x,
      y: 6.5,
      z: start.z,
      lookX: startLook.x,
      lookY: 0.8,
      lookZ: startLook.z,
    },
    {
      id: "tv-hairpin",
      name: "T-CAM HAIRPIN",
      x: hairCam.x,
      y: 4.2,
      z: hairCam.z,
      lookX: hair.x,
      lookY: 0.6,
      lookZ: hair.z,
    },
    {
      id: "tv-sweeper",
      name: "T-CAM SWEEP",
      x: sweepCam.x,
      y: 8,
      z: sweepCam.z,
      lookX: sweep.x,
      lookY: 0.7,
      lookZ: sweep.z,
    },
  ];
}

function assertSane(track: Track): void {
  if (track.length < 1600 || track.length > 3200) {
    throw new Error(`Unexpected circuit length ${track.length.toFixed(0)}m`);
  }
  const n = track.samples.length;
  for (let i = 0; i < n; i += 2) {
    for (let j = i + 8; j < n; j += 2) {
      const ds = Math.min(Math.abs(track.samples[j].s - track.samples[i].s), track.length - Math.abs(track.samples[j].s - track.samples[i].s));
      if (ds < 40) continue;
      const d = Math.hypot(track.samples[j].x - track.samples[i].x, track.samples[j].z - track.samples[i].z);
      if (d < 26) {
        throw new Error(`Circuit pinches to ${d.toFixed(1)}m between s=${track.samples[i].s.toFixed(0)} and s=${track.samples[j].s.toFixed(0)}`);
      }
    }
  }
  if (track.pit.boxes.length !== 5) throw new Error("Expected one pit box per team");
  if (track.pit.exitS - track.pit.entryS < 140) throw new Error("Pit lane is too short");
}
