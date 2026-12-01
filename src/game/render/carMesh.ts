import * as THREE from "three";
import type { CarArchetype } from "../types.ts";

export interface Livery {
  color: string;
  accent: string;
  number: string;
  archetype: CarArchetype;
}

export interface CarVisual {
  group: THREE.Group;
  wheels: { pivot: THREE.Group; spin: THREE.Group; corner: number }[];
  brake: THREE.MeshStandardMaterial;
  rain: THREE.MeshStandardMaterial;
  sidewall: THREE.MeshStandardMaterial;
  ring: THREE.Mesh;
  frontWing: THREE.Group;
  rearWing: THREE.Group;
}

const geos = {
  tire: new THREE.CylinderGeometry(0.33, 0.33, 0.36, 18),
  rim: new THREE.CylinderGeometry(0.19, 0.19, 0.38, 12),
};

const shared = {
  rubber: new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.72, metalness: 0.05 }),
  carbon: new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.48, metalness: 0.35 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.55, metalness: 0.2 }),
  metal: new THREE.MeshStandardMaterial({ color: 0xc5ccd4, roughness: 0.28, metalness: 0.85 }),
  visor: new THREE.MeshStandardMaterial({
    color: 0xc8f6ff,
    roughness: 0.05,
    metalness: 0.9,
    emissive: 0x071820,
    emissiveIntensity: 0.4,
  }),
};

/**
 * Open-wheel silhouette built from primitives. Named groups (frontWing, rearWing,
 * floor, suspension) are the pieces M2 damage can hide or swap. Prototype and GT
 * archetypes plug in beside this function; M1 always takes the open-wheel path.
 */
export function createCarVisual(livery: Livery, rideHeight: number): CarVisual {
  if (livery.archetype !== "open-wheel") {
    // Endurance prototypes and GT silhouettes land in a later milestone.
    // The call shape is already archetype-based so they don't fork the race.
  }
  const group = new THREE.Group();
  group.name = "car";
  const paint = new THREE.MeshPhysicalMaterial({
    color: livery.color,
    metalness: 0.55,
    roughness: 0.28,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.15,
  });
  const accent = new THREE.MeshStandardMaterial({
    color: livery.accent,
    metalness: 0.4,
    roughness: 0.35,
  });
  const rim = new THREE.MeshStandardMaterial({
    color: livery.accent,
    metalness: 0.85,
    roughness: 0.22,
  });

  const add = (
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  add("floor", box(1.15, 0.05, 3.6), shared.carbon, 0, -0.18, 0.05);
  add("chassis", box(0.58, 0.32, 1.35), paint, 0, 0.02, 0.15);
  add("nose", box(0.28, 0.16, 1.25), paint, 0, -0.04, 1.62);
  add("nose-tip", box(0.16, 0.1, 0.45), paint, 0, -0.06, 2.28);
  add("engineCover", box(0.46, 0.28, 1.05), paint, 0, 0.18, -0.55);
  add("sidepod-l", box(0.42, 0.22, 1.35), paint, -0.55, -0.02, 0.02);
  add("sidepod-r", box(0.42, 0.22, 1.35), paint, 0.55, -0.02, 0.02);
  add("inlet-l", box(0.22, 0.12, 0.28), shared.dark, -0.62, 0.02, 0.62);
  add("inlet-r", box(0.22, 0.12, 0.28), shared.dark, 0.62, 0.02, 0.62);
  add("cockpit", box(0.4, 0.1, 0.62), shared.dark, 0, 0.2, 0.28);
  add("stripe", box(0.1, 0.035, 2.4), accent, 0, 0.2, -0.15);
  add("barge-l", box(0.04, 0.22, 0.55), shared.carbon, -0.42, -0.02, 1.15);
  add("barge-r", box(0.04, 0.22, 0.55), shared.carbon, 0.42, -0.02, 1.15);
  for (const side of [-1, 1]) {
    const board = numberPlane(livery);
    board.position.set(side * 0.78, 0.08, 0.15);
    board.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    group.add(board);
  }

  const front = new THREE.Group();
  front.name = "frontWing";
  front.add(part(box(1.92, 0.03, 0.46), shared.carbon, 0, -0.14, 2.2));
  front.add(part(box(1.7, 0.02, 0.22), accent, 0, -0.08, 2.05));
  front.add(part(box(1.45, 0.018, 0.16), shared.carbon, 0, -0.02, 1.92));
  const plateL = part(box(0.045, 0.32, 0.5), paint, -0.96, -0.02, 2.14);
  plateL.name = "endplate-l";
  const plateR = part(box(0.045, 0.32, 0.5), paint, 0.96, -0.02, 2.14);
  plateR.name = "endplate-r";
  front.add(plateL, plateR);
  group.add(front);

  const rear = new THREE.Group();
  rear.name = "rearWing";
  rear.add(part(box(1.2, 0.035, 0.42), shared.carbon, 0, 0.46, -2.08));
  rear.add(part(box(1.05, 0.025, 0.28), accent, 0, 0.54, -1.92));
  rear.add(part(box(0.04, 0.62, 0.42), paint, -0.58, 0.22, -2.02));
  rear.add(part(box(0.04, 0.62, 0.42), paint, 0.58, 0.22, -2.02));
  rear.add(part(box(0.7, 0.08, 0.35), shared.carbon, 0, -0.12, -1.85));
  group.add(rear);

  const rainMat = new THREE.MeshStandardMaterial({
    color: 0xff2030,
    emissive: 0xff2030,
    emissiveIntensity: 4.5,
    roughness: 0.35,
  });
  const rain = new THREE.Mesh(box(0.22, 0.08, 0.05), rainMat);
  rain.position.set(0, 0.28, -2.22);
  group.add(rain);

  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.028, 8, 18, Math.PI), shared.metal);
  halo.name = "halo";
  halo.position.set(0, 0.34, 0.28);
  halo.rotation.x = Math.PI / 2;
  halo.rotation.z = Math.PI;
  halo.castShadow = true;
  group.add(halo);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), accent);
  helmet.position.set(0, 0.24, 0.3);
  helmet.castShadow = true;
  group.add(helmet);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8, 0, Math.PI), shared.visor);
  visor.position.set(0, 0.26, 0.36);
  visor.rotation.y = Math.PI / 2;
  group.add(visor);

  const number = numberPlane(livery);
  number.position.set(0, 0.12, 1.95);
  number.rotation.x = -Math.PI / 2.4;
  group.add(number);

  for (const side of [-1, 1]) {
    for (const axle of [-1.7, 1.72]) {
      const arm = new THREE.Mesh(box(0.55, 0.04, 0.05), shared.metal);
      arm.name = "suspension";
      arm.position.set(side * 0.55, -0.05, axle);
      arm.castShadow = true;
      group.add(arm);
    }
  }

  const sidewall = new THREE.MeshStandardMaterial({ color: 0xff3b30, roughness: 0.42, metalness: 0.08 });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x2a0a08,
    emissive: 0xff3a1c,
    emissiveIntensity: 0.15,
    roughness: 0.35,
  });
  const wheels: CarVisual["wheels"] = [];
  const layout = [
    { x: -0.86, z: 1.72, steer: true },
    { x: 0.86, z: 1.72, steer: true },
    { x: -0.86, z: -1.7, steer: false },
    { x: 0.86, z: -1.7, steer: false },
  ];
  for (const spec of layout) {
    const pivot = new THREE.Group();
    pivot.position.set(spec.x, 0.33 - rideHeight, spec.z);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(geos.tire, shared.rubber);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.038, 6, 16), sidewall);
    band.rotation.y = Math.PI / 2;
    const lipGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.08, 14);
    lipGeo.rotateZ(Math.PI / 2);
    const rimMesh = new THREE.Mesh(lipGeo, rim);
    const discGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.05, 12);
    discGeo.rotateZ(Math.PI / 2);
    const disc = new THREE.Mesh(discGeo, brakeMat);
    for (let spoke = 0; spoke < 5; spoke++) {
      const blade = new THREE.Mesh(box(0.035, 0.24, 0.04), rim);
      blade.rotation.x = (spoke / 5) * Math.PI;
      blade.castShadow = false;
      spin.add(blade);
    }
    spin.add(tire, band, rimMesh, disc);
    pivot.add(spin);
    pivot.userData.steer = spec.steer;
    pivot.userData.baseX = spec.x;
    pivot.userData.baseY = pivot.position.y;
    group.add(pivot);
    wheels.push({ pivot, spin, corner: wheels.length });
  }

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.035, 6, 28),
    new THREE.MeshBasicMaterial({ color: livery.color, transparent: true, opacity: 0.0 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -rideHeight + 0.08;
  group.add(ring);

  return { group, wheels, brake: brakeMat, rain: rainMat, sidewall, ring, frontWing: front, rearWing: rear };
}

function box(w: number, h: number, d: number): THREE.BoxGeometry {
  return new THREE.BoxGeometry(w, h, d);
}

function part(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

function numberPlane(livery: Livery): THREE.Mesh {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = livery.accent;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = livery.color;
    g.font = "700 84px Barlow Condensed, Impact, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(livery.number, 64, 70);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.36),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }),
  );
  mesh.castShadow = true;
  return mesh;
}
