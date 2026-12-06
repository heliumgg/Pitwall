import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Track, TrackSample } from "../track/circuit.ts";
import { QUALITY, type GraphicsQuality } from "./quality.ts";
import { asphaltMaps, crowdTexture, fenceTexture, grassTexture, gravelTexture } from "./surfaces.ts";

export interface TrackVisual {
  group: THREE.Group;
  startLights: THREE.Mesh[];
  setDetail(quality: GraphicsQuality): void;
  setWet(wetness: number, lineDry: number): void;
}

const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);

export function buildTrackVisual(track: Track, quality: GraphicsQuality = "medium"): TrackVisual {
  const group = new THREE.Group();
  group.name = "circuit";
  const asphaltTex = asphaltMaps();
  const asphalt = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: asphaltTex.map,
    roughnessMap: asphaltTex.roughnessMap,
    roughness: 1,
    metalness: 0.04,
    envMapIntensity: 0.35,
    side: THREE.DoubleSide,
  });
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.45, side: THREE.DoubleSide });
  const pitMat = new THREE.MeshStandardMaterial({
    color: 0x3a404a,
    map: asphaltTex.map,
    roughness: 0.9,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });

  const road = ribbonGeometry(track.samples, track.length, track.halfWidth, 0.025);
  const roadMesh = new THREE.Mesh(road, asphalt);
  roadMesh.receiveShadow = true;
  roadMesh.name = "asphalt";
  group.add(roadMesh);

  const grooveMat = new THREE.MeshStandardMaterial({ color: 0x2a2e34, roughness: 1, side: THREE.DoubleSide });
  const groove = offsetRibbon(track.samples, track.length, (s) => s.lineLat, 0.55, 0.04);
  const grooveMesh = new THREE.Mesh(groove, grooveMat);
  grooveMesh.receiveShadow = true;
  group.add(grooveMesh);

  for (const side of [-1, 1]) {
    const edge = offsetRibbon(
      track.samples,
      track.length,
      () => side * (track.halfWidth - 0.28),
      0.1,
      0.055,
    );
    const mesh = new THREE.Mesh(edge, lineMat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const pitRibbon = pitGeometry(track, 0.04);
  if (pitRibbon) {
    const pitMesh = new THREE.Mesh(pitRibbon, pitMat);
    pitMesh.receiveShadow = true;
    group.add(pitMesh);
  }

  group.add(kerbMesh(track));
  group.add(gravelMesh(track));
  group.add(wallMesh(track));
  group.add(grass(track));
  group.add(startLine(track));
  group.add(gridMarks(track));
  const lights = gantry(track, group);
  scenery(track, group);
  const detail = dressCircuit(track, group);
  detail.setDetail(quality);
  return {
    group,
    startLights: lights,
    setDetail: (next) => detail.setDetail(next),
    setWet(wetness: number, lineDry: number) {
      const wet = Math.max(0, Math.min(1, wetness));
      const line = Math.max(0, Math.min(1, lineDry));
      asphalt.color.setScalar(1 - wet * 0.45);
      asphalt.roughness = 1 - wet * 0.78;
      asphalt.envMapIntensity = 0.35 + wet * 1.05;
      grooveMat.color.setScalar(0.16 + line * 0.22);
      grooveMat.roughness = 1 - wet * line * 0.55;
    },
  };
}

function ribbonGeometry(samples: TrackSample[], length: number, half: number, y: number): THREE.BufferGeometry {
  return offsetRibbon(samples, length, () => 0, half, y, true);
}

function offsetRibbon(
  samples: TrackSample[],
  length: number,
  center: (s: TrackSample) => number,
  half: number,
  y: number,
  span = false,
): THREE.BufferGeometry {
  const n = samples.length;
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const lat = center(s);
    const left = lat - half;
    const right = lat + half;
    pos.push(s.x + s.nx * left, y, s.z + s.nz * left);
    pos.push(s.x + s.nx * right, y, s.z + s.nz * right);
    nrm.push(0, 1, 0, 0, 1, 0);
    const u = (s.s / length) * (span ? 40 : 8);
    uv.push(u, 0, u, 1);
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }
  const a = (n - 1) * 2;
  idx.push(a, a + 1, 1, a, 1, 0);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

function pitGeometry(track: Track, y: number): THREE.BufferGeometry | null {
  const samples = track.pit.samples.filter((p) => p.lateral > track.halfWidth * 0.4);
  if (samples.length < 4) return null;
  const half = track.pit.halfWidth;
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  samples.forEach((s, i) => {
    pos.push(s.x - s.nx * half, y, s.z - s.nz * half);
    pos.push(s.x + s.nx * half, y, s.z + s.nz * half);
    nrm.push(0, 1, 0, 0, 1, 0);
    uv.push(i * 0.2, 0, i * 0.2, 1);
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

function kerbMesh(track: Track): THREE.Group {
  const reds: THREE.BufferGeometry[] = [];
  const whites: THREE.BufferGeometry[] = [];
  const step = 4;
  for (let i = 0; i < track.samples.length; i += step) {
    const s = track.samples[i];
    const red = Math.floor(s.s / 4) % 2 === 0;
    for (const side of [-1, 1]) {
      const lat = side * (track.halfWidth + track.kerb * 0.5);
      const box = plainBox(track.kerb * 0.96, 0.08, 3.7, s.x + s.nx * lat, 0.07, s.z + s.nz * lat, Math.atan2(s.tx, s.tz));
      (red ? reds : whites).push(box);
    }
  }
  const group = new THREE.Group();
  const redGeo = mergeGeometries(reds, false);
  const whiteGeo = mergeGeometries(whites, false);
  reds.forEach((g) => g.dispose());
  whites.forEach((g) => g.dispose());
  const redMat = new THREE.MeshStandardMaterial({
    color: 0xd23a2f,
    emissive: 0xff4a38,
    emissiveIntensity: 2.4,
    roughness: 0.42,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xf4f6f8,
    emissive: 0xfff4e8,
    emissiveIntensity: 0.22,
    roughness: 0.4,
  });
  for (const [geo, mat] of [[redGeo, redMat], [whiteGeo, whiteMat]] as const) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function gravelMesh(track: Track): THREE.Mesh {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let vert = 0;
  const samples = track.samples;
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    if (Math.abs(a.curvature) < 0.02) continue;
    const side = -Math.sign(a.curvature) || -1;
    const inner = side * (track.halfWidth + track.kerb + 0.4);
    const outer = side * (track.wallLat - 0.8);
    const quad = [
      [a.x + a.nx * inner, a.z + a.nz * inner],
      [a.x + a.nx * outer, a.z + a.nz * outer],
      [b.x + b.nx * outer, b.z + b.nz * outer],
      [b.x + b.nx * inner, b.z + b.nz * inner],
    ];
    const u0 = a.s * 0.04;
    quad.forEach(([x, z], corner) => {
      pos.push(x, 0.02, z);
      nrm.push(0, 1, 0);
      uv.push(u0, corner % 2);
    });
    idx.push(vert, vert + 1, vert + 2, vert, vert + 2, vert + 3);
    vert += 4;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ map: gravelTexture(), color: 0xffffff, roughness: 1, side: THREE.DoubleSide }),
  );
  mesh.receiveShadow = true;
  return mesh;
}

function wallMesh(track: Track): THREE.Mesh {
  const parts = track.walls.map((w) =>
    plainBox(w.hx * 2, w.hy * 2, w.hz * 2, w.x, w.y, w.z, w.yaw),
  );
  const geo = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0xb4bcc6, roughness: 0.38, metalness: 0.72 }),
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function grass(track: Track): THREE.Mesh {
  const b = track.bounds;
  const w = b.maxX - b.minX + 520;
  const d = b.maxZ - b.minZ + 520;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({ map: grassTexture(), color: 0xffffff, roughness: 1, metalness: 0 }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2);
  mesh.receiveShadow = true;
  return mesh;
}

function startLine(track: Track): THREE.Group {
  const g = new THREE.Group();
  const pose = track.pointAt(0.5, 0);
  const cells = 10;
  const cell = (track.halfWidth * 2) / cells;
  for (let i = 0; i < cells; i++) {
    for (let k = 0; k < 2; k++) {
      const lat = -track.halfWidth + cell * (i + 0.5);
      const along = (k - 0.5) * cell * 0.85;
      const x = pose.x + pose.nx * lat + pose.tx * along;
      const z = pose.z + pose.nz * lat + pose.tz * along;
      const dark = (i + k) % 2 === 0;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(cell * 0.92, 0.02, cell * 0.8),
        new THREE.MeshStandardMaterial({ color: dark ? 0x1a1c20 : 0xf7f7f5, roughness: 0.5 }),
      );
      mesh.position.set(x, 0.07, z);
      mesh.quaternion.setFromAxisAngle(UP, pose.yaw);
      mesh.receiveShadow = true;
      g.add(mesh);
    }
  }
  return g;
}

function gridMarks(track: Track): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.45 });
  for (const slot of track.grid) {
    const pose = track.pointAt(slot.s, slot.lateral);
    const mark = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.015, 2.4), mat);
    mark.position.set(pose.x, 0.065, pose.z);
    mark.quaternion.setFromAxisAngle(UP, pose.yaw);
    mark.receiveShadow = true;
    g.add(mark);
  }
  return g;
}

function gantry(track: Track, group: THREE.Group): THREE.Mesh[] {
  const pose = track.pointAt(2, 0);
  const yaw = pose.yaw;
  const steel = new THREE.MeshStandardMaterial({ color: 0x8d949e, roughness: 0.45, metalness: 0.55 });
  const height = 7.2;
  const span = track.halfWidth + 1.6;
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, height, 0.35), steel);
    post.position.set(pose.x + pose.nx * side * span, height / 2, pose.z + pose.nz * side * span);
    post.castShadow = true;
    group.add(post);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.4, 0.28, 0.45), steel);
  beam.position.set(pose.x, height - 0.3, pose.z);
  beam.quaternion.setFromAxisAngle(UP, yaw);
  beam.castShadow = true;
  group.add(beam);
  const lights: THREE.Mesh[] = [];
  const lampGeo = new THREE.SphereGeometry(0.22, 16, 12);
  for (let i = 0; i < 5; i++) {
    const lat = (i - 2) * 0.7;
    const lamp = new THREE.Mesh(
      lampGeo,
      new THREE.MeshStandardMaterial({
        color: 0x2a0c0c,
        emissive: 0xff2a1a,
        emissiveIntensity: 0,
        roughness: 0.35,
      }),
    );
    lamp.position.set(pose.x + pose.nx * lat, height - 0.7, pose.z + pose.nz * lat);
    lamp.name = `start-light-${i}`;
    group.add(lamp);
    lights.push(lamp);
  }
  const sign = signPlane("PITWALL", "#e6ff4d", "#14160c", 4.2, 0.7);
  sign.position.set(pose.x + pose.tx * 0.6, height + 0.15, pose.z + pose.tz * 0.6);
  sign.quaternion.setFromAxisAngle(UP, yaw);
  group.add(sign);
  return lights;
}

function scenery(track: Track, group: THREE.Group): void {
  const concrete = new THREE.MeshStandardMaterial({ color: 0x6e7580, roughness: 0.78, metalness: 0.08 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x9ec4d8,
    roughness: 0.12,
    metalness: 0.7,
    emissive: 0x123040,
    emissiveIntensity: 0.25,
  });
  const seat = new THREE.MeshStandardMaterial({ color: 0x8c2f3b, roughness: 0.7 });
  const pitSide = Math.sign(track.pit.lateral) || 1;

  for (let s = 30; s < 200; s += 28) {
    const pose = track.pointAt(s, -pitSide * (track.wallLat + 11));
    const stand = new THREE.Mesh(new THREE.BoxGeometry(24, 3.2, 7), seat);
    stand.position.set(pose.x, 1.6, pose.z);
    stand.quaternion.setFromAxisAngle(UP, pose.yaw);
    stand.castShadow = true;
    stand.receiveShadow = true;
    group.add(stand);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(24, 0.25, 8), concrete);
    roof.position.set(pose.x, 4.4, pose.z);
    roof.quaternion.setFromAxisAngle(UP, pose.yaw);
    roof.castShadow = true;
    group.add(roof);
  }

  const boxes = track.pit.boxes;
  if (boxes.length) {
    const first = boxes[0];
    const last = boxes[boxes.length - 1];
    const midS = (first.sTrack + last.sTrack) / 2;
    const pose = track.pointAt(midS, pitSide * (track.pit.lateral + track.pit.halfWidth + 6));
    const length = Math.max(36, Math.abs(last.sTrack - first.sTrack) + 16);
    const building = new THREE.Mesh(new THREE.BoxGeometry(length, 4.6, 8), concrete);
    building.position.set(pose.x, 2.3, pose.z);
    building.quaternion.setFromAxisAngle(UP, pose.yaw);
    building.castShadow = true;
    building.receiveShadow = true;
    group.add(building);
    const glazing = new THREE.Mesh(new THREE.BoxGeometry(length * 0.72, 1.1, 0.2), glass);
    glazing.position.set(pose.x - pose.nx * pitSide * 3.9, 3.4, pose.z - pose.nz * pitSide * 3.9);
    glazing.quaternion.setFromAxisAngle(UP, pose.yaw);
    group.add(glazing);
    const markWhite = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.55 });
    boxes.forEach((box, i) => {
      const doorPose = track.pointAt(box.sTrack, pitSide * (track.pit.lateral + track.pit.halfWidth + 2.2));
      const hue = ["#d0121a", "#2f6fed", "#f0a202", "#7a3cff", "#ff6a2a"][i % 5];
      const marks = new THREE.Group();
      const paint = new THREE.MeshStandardMaterial({ color: hue, roughness: 0.5, metalness: 0.05 });
      const rail = new THREE.BoxGeometry(0.08, 0.015, 5.2);
      const left = new THREE.Mesh(rail, markWhite);
      const right = new THREE.Mesh(rail, markWhite);
      left.position.x = -0.9;
      right.position.x = 0.9;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.018, 0.1), paint);
      bar.position.set(0, 0.004, 1.72);
      marks.add(left, right, bar);
      marks.position.set(box.x, 0.025, box.z);
      marks.rotation.y = box.yaw;
      group.add(marks);
      const door = new THREE.Mesh(
        new THREE.BoxGeometry(6.2, 2.6, 0.25),
        new THREE.MeshStandardMaterial({ color: hue, roughness: 0.45, metalness: 0.2 }),
      );
      door.position.set(doorPose.x, 1.35, doorPose.z);
      door.quaternion.setFromAxisAngle(UP, doorPose.yaw);
      group.add(door);
    });
    const towerPose = track.pointAt(boxes[0].sTrack - 16, pitSide * (track.pit.lateral + track.pit.halfWidth + 6));
    const tower = new THREE.Mesh(new THREE.BoxGeometry(7, 9, 6), concrete);
    tower.position.set(towerPose.x, 4.5, towerPose.z);
    tower.castShadow = true;
    group.add(tower);
    const window = new THREE.Mesh(new THREE.BoxGeometry(5.4, 1.4, 0.18), glass);
    window.position.set(towerPose.x - towerPose.nx * pitSide * 3, 6.4, towerPose.z - towerPose.nz * pitSide * 3);
    window.quaternion.setFromAxisAngle(UP, towerPose.yaw);
    group.add(window);
  }

  for (const cam of track.cameras) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, cam.y, 8), concrete);
    pole.position.set(cam.x, cam.y / 2, cam.z);
    pole.castShadow = true;
    group.add(pole);
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.28, 0.7),
      new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.4, metalness: 0.5 }),
    );
    head.position.set(cam.x, cam.y, cam.z);
    head.lookAt(cam.lookX, cam.lookY, cam.lookZ);
    group.add(head);
  }
}

function signPlane(text: string, ink: string, plate: string, w: number, h: number): THREE.Mesh {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 96;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = plate;
    g.fillRect(0, 0, 512, 96);
    g.fillStyle = ink;
    g.font = "700 64px Barlow Condensed, Impact, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 256, 50);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }),
  );
  return mesh;
}

function plainBox(w: number, h: number, d: number, x: number, y: number, z: number, yaw: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  _q.setFromAxisAngle(UP, yaw);
  _p.set(x, y, z);
  _m.compose(_p, _q, _s);
  geo.applyMatrix4(_m);
  return geo;
}

function dressCircuit(track: Track, group: THREE.Group): { setDetail(quality: GraphicsQuality): void } {
  const maxTrees = QUALITY.high.trees;
  const dummy = new THREE.Object3D();
  const bark = new THREE.MeshStandardMaterial({ color: 0x5a4636, roughness: 0.9 });
  const leaf = new THREE.MeshStandardMaterial({ color: 0x2f6a34, roughness: 0.85 });
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.28, 2.4, 5), bark, maxTrees);
  const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(1.35, 3.1, 6), leaf, maxTrees);
  trunks.castShadow = false;
  crowns.castShadow = false;
  let treeCount = 0;
  for (let i = 0; i < track.samples.length && treeCount < maxTrees; i += 6) {
    const s = track.samples[i];
    if (s.s > track.pit.entryS - 30 && s.s < track.pit.exitS + 50) continue;
    const side = treeCount % 2 === 0 ? 1 : -1;
    const lat = side * (track.wallLat + 9 + ((i * 17) % 12));
    const x = s.x + s.nx * lat;
    const z = s.z + s.nz * lat;
    const scale = 0.75 + ((i * 13) % 10) / 18;
    dummy.position.set(x, 1.2 * scale, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(treeCount, dummy.matrix);
    dummy.position.y = 3.15 * scale;
    dummy.updateMatrix();
    crowns.setMatrixAt(treeCount, dummy.matrix);
    treeCount += 1;
  }
  trunks.count = treeCount;
  crowns.count = treeCount;
  group.add(trunks, crowns);

  const tyreGeo = new THREE.TorusGeometry(0.34, 0.13, 5, 8);
  tyreGeo.rotateX(Math.PI / 2);
  const stack = new THREE.Group();
  for (let n = 0; n < 3; n++) {
    const ring = new THREE.Mesh(tyreGeo);
    ring.position.y = 0.16 + n * 0.28;
    stack.add(ring);
  }
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.86 });
  const tyreMesh = new THREE.InstancedMesh(mergeStack(stack), tyreMat, 80);
  let tyres = 0;
  for (let i = 0; i < track.samples.length && tyres < 80; i += 10) {
    const s = track.samples[i];
    if (Math.abs(s.curvature) < 0.02) continue;
    const side = -Math.sign(s.curvature) || 1;
    dummy.position.set(s.x + s.nx * side * (track.wallLat + 0.2), 0, s.z + s.nz * side * (track.wallLat + 0.2));
    dummy.rotation.set(0, Math.atan2(s.tx, s.tz), 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    tyreMesh.setMatrixAt(tyres, dummy.matrix);
    tyres += 1;
  }
  tyreMesh.count = tyres;
  tyreMesh.castShadow = true;
  group.add(tyreMesh);

  const fenceMat = new THREE.MeshStandardMaterial({
    map: fenceTexture(),
    transparent: true,
    alphaTest: 0.4,
    roughness: 0.6,
    metalness: 0.15,
    side: THREE.DoubleSide,
  });
  const fence = new THREE.InstancedMesh(new THREE.PlaneGeometry(8, 2.1), fenceMat, 220);
  let fences = 0;
  for (let i = 0; i < track.samples.length && fences < 220; i += 14) {
    const s = track.samples[i];
    for (const side of [-1, 1]) {
      if (fences >= 220) break;
      dummy.position.set(s.x + s.nx * side * (track.wallLat + 1.6), 1.15, s.z + s.nz * side * (track.wallLat + 1.6));
      dummy.rotation.set(0, Math.atan2(s.tx, s.tz) + Math.PI / 2, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      fence.setMatrixAt(fences, dummy.matrix);
      fences += 1;
    }
  }
  fence.count = fences;
  group.add(fence);

  const dashMat = new THREE.MeshStandardMaterial({ color: 0xf7f7f2, roughness: 0.5 });
  const dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.02, 2.4), dashMat, 160);
  let dashCount = 0;
  for (let i = 0; i < track.samples.length && dashCount < 160; i += 8) {
    const s = track.samples[i];
    if (Math.abs(s.curvature) > 0.015) continue;
    if (Math.floor(s.s / 8) % 2 === 0) continue;
    dummy.position.set(s.x, 0.055, s.z);
    dummy.rotation.set(0, Math.atan2(s.tx, s.tz), 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    dashes.setMatrixAt(dashCount, dummy.matrix);
    dashCount += 1;
  }
  dashes.count = dashCount;
  group.add(dashes);

  const crowdMat = new THREE.MeshStandardMaterial({ map: crowdTexture(), roughness: 0.8 });
  const crowds: THREE.Mesh[] = [];
  const pitSide = Math.sign(track.pit.lateral) || 1;
  for (let n = 0; n < 6; n++) {
    const s = track.length * ((n + 0.5) / 6);
    const side = n % 2 === 0 ? -pitSide : pitSide;
    const pose = track.pointAt(s, side * (track.wallLat + 14));
    const stand = new THREE.Mesh(
      new THREE.BoxGeometry(28, 3.4, 8),
      new THREE.MeshStandardMaterial({ color: 0x8d3a42, roughness: 0.75 }),
    );
    stand.position.set(pose.x, 1.7, pose.z);
    stand.quaternion.setFromAxisAngle(UP, pose.yaw);
    stand.castShadow = true;
    stand.receiveShadow = true;
    group.add(stand);
    const people = new THREE.Mesh(new THREE.PlaneGeometry(26, 2.2), crowdMat);
    people.position.set(pose.x - pose.nx * side * 3.6, 2.2, pose.z - pose.nz * side * 3.6);
    people.quaternion.setFromAxisAngle(UP, pose.yaw);
    group.add(people);
    crowds.push(people);
  }

  return {
    setDetail(quality: GraphicsQuality) {
      const settings = QUALITY[quality];
      const shown = Math.min(settings.trees, treeCount);
      trunks.count = shown;
      crowns.count = shown;
      for (const card of crowds) card.visible = settings.crowd;
    },
  };
}

function mergeStack(group: THREE.Group): THREE.BufferGeometry {
  group.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrix);
    parts.push(geo);
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged;
}
