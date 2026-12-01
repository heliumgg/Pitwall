import * as THREE from "three";
import type { CarPublic, WheelStop } from "../types.ts";
import type { Track } from "../track/circuit.ts";

type Role = "jack-front" | "jack-rear" | "gun-fl" | "gun-fr" | "gun-rl" | "gun-rr" | "lollipop" | "wing";

interface Member {
  role: Role;
  group: THREE.Group;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  gun: THREE.Object3D;
  board: THREE.Mesh;
  boardMat: THREE.MeshStandardMaterial;
  homeX: number;
  homeZ: number;
}

interface BoxCrew {
  teamIndex: number;
  members: Member[];
  jackFront: THREE.Mesh;
  jackRear: THREE.Mesh;
  color: string;
  garageSign: number;
  anchorX: number;
  anchorZ: number;
  anchorYaw: number;
}

const ROLES: Role[] = ["jack-front", "jack-rear", "gun-fl", "gun-fr", "gun-rl", "gun-rr", "lollipop", "wing"];

/**
 * Low-poly crew, one set per garage. They stand in the box and work the
 * stop timeline. Nothing here is a downloaded model.
 */
export class PitCrews {
  readonly group = new THREE.Group();
  private readonly boxes: BoxCrew[] = [];

  constructor(track: Track) {
      track.pit.boxes.forEach((box, teamIndex) => {
      const sample = track.pointAt(box.sTrack, 0);
      const garageSign = garageOnRight(box.yaw, sample.nx, sample.nz) ? 1 : -1;
      const members = ROLES.map((role) => makeMember("#9aa3b2", role));
      const jackMat = new THREE.MeshStandardMaterial({ color: 0xd7dde6, metalness: 0.55, roughness: 0.35 });
      const jackFront = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.28), jackMat);
      const jackRear = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.28), jackMat);
      jackFront.castShadow = true;
      jackRear.castShadow = true;
      const crew: BoxCrew = {
        teamIndex,
        members,
        jackFront,
        jackRear,
        color: "",
        garageSign,
        anchorX: box.x,
        anchorZ: box.z,
        anchorYaw: box.yaw,
      };
      this.boxes.push(crew);
      this.group.add(jackFront, jackRear);
      for (const member of members) {
        const home = station(member.role, garageSign, true);
        member.homeX = home.x;
        member.homeZ = home.z;
        this.group.add(member.group);
        place(member.group, crew.anchorX, crew.anchorZ, crew.anchorYaw, home.x, home.z, 0);
        member.group.rotation.y = box.yaw + Math.PI;
      }
      place(jackFront, box.x, box.z, box.yaw, 0, 1.7, 0.02);
      place(jackRear, box.x, box.z, box.yaw, 0, -1.75, 0.02);
      jackFront.visible = false;
      jackRear.visible = false;
    });
  }

  update(cars: CarPublic[]): void {
    for (const crew of this.boxes) {
      const car = cars.find((candidate) => candidate.teamIndex === crew.teamIndex && candidate.phase === "pit-stop" && candidate.pitLive);
      if (car && crew.color !== car.color) {
        crew.color = car.color;
        recolor(crew, car.color, car.accent);
      }
      const live = car?.pitLive;
      const working = Boolean(car && live);
      crew.jackFront.visible = working;
      crew.jackRear.visible = working;
      if (!car || !live) {
        for (const member of crew.members) {
          member.gun.visible = false;
          member.board.visible = member.role === "lollipop";
          idle(member);
          const local = station(member.role, crew.garageSign, false);
          place(member.group, crew.anchorX, crew.anchorZ, crew.anchorYaw, local.x + crew.garageSign * 0.45, local.z, 0);
          member.group.rotation.y = crew.anchorYaw + face(member.role);
        }
        continue;
      }
      const yaw = yawOf(car);
      const elapsed = live.elapsed;
      const run = smooth(elapsed / Math.max(0.18, live.jacksUp - 0.12));
      const jacked = elapsed >= live.jacksUp && elapsed < live.jacksDown;
      const jackLift = jacked ? 0.16 : 0.03;
      place(crew.jackFront, car.pose.x, car.pose.z, yaw, 0, 1.85, jackLift);
      place(crew.jackRear, car.pose.x, car.pose.z, yaw, 0, -1.85, jackLift);
      for (const member of crew.members) {
        const local = station(member.role, crew.garageSign, false);
        const x = member.homeX + (local.x - member.homeX) * run;
        const z = member.homeZ + (local.z - member.homeZ) * run;
        place(member.group, car.pose.x, car.pose.z, yaw, x, z, 0);
        member.group.rotation.y = yaw + face(member.role);
        poseMember(member, live.wheels, elapsed, live, run);
      }
    }
  }
}

function poseMember(member: Member, wheels: WheelStop[], elapsed: number, live: CarPublic["pitLive"], run: number): void {
  if (!live) return;
  const wheelIndex = member.role === "gun-fl" ? 0 : member.role === "gun-fr" ? 1 : member.role === "gun-rl" ? 2 : member.role === "gun-rr" ? 3 : -1;
  member.armL.rotation.x = 0.4;
  member.armR.rotation.x = 0.4;
  member.gun.visible = false;
  member.board.visible = false;
  if (run < 0.35) {
    member.armL.rotation.x = Math.sin(elapsed * 14) * 0.8;
    member.armR.rotation.x = Math.sin(elapsed * 14 + Math.PI) * 0.8;
    return;
  }
  if (member.role === "jack-front" || member.role === "jack-rear") {
    const crouch = elapsed < live.jacksDown ? 0.9 : 0.3;
    member.armL.rotation.x = crouch;
    member.armR.rotation.x = crouch;
    member.group.position.y = elapsed >= live.jacksUp && elapsed < live.jacksDown ? -0.12 : 0;
    return;
  }
  if (wheelIndex >= 0) {
    const wheel = wheels[wheelIndex];
    const busy = elapsed >= wheel.gunOn && elapsed < wheel.done;
    member.gun.visible = busy || (elapsed >= wheel.gunOn - 0.12 && elapsed < wheel.done + 0.05);
    member.armL.rotation.x = busy ? 1.15 : 0.45;
    member.armR.rotation.x = busy ? 1.15 : 0.45;
    if (busy) member.gun.rotation.z += wheel.fault === "slow-gun" ? 0.15 : 0.55;
    if (wheel.fault === "cross-thread" && elapsed > wheel.on && elapsed < wheel.done) {
      member.group.rotation.z = Math.sin(elapsed * 22) * 0.08;
    } else {
      member.group.rotation.z = 0;
    }
    return;
  }
  if (member.role === "lollipop") {
    member.board.visible = true;
    const go = elapsed >= live.releaseLight && live.penalty !== "hold";
    member.boardMat.color.set(go ? 0x37d67a : 0xe23b2f);
    member.boardMat.emissive.set(go ? 0x146b32 : 0x6a120c);
    member.armR.rotation.x = go ? 0.2 : 1.35;
    if (live.label === "UNSAFE") member.group.rotation.y += Math.sin(elapsed * 16) * 0.25;
    return;
  }
  if (member.role === "wing") {
    const working = live.wing && elapsed >= live.jacksUp && elapsed < live.wingDone;
    member.group.visible = live.wing || elapsed < 0.2;
    member.armL.rotation.x = working ? 1.05 : 0.3;
    member.armR.rotation.x = working ? 1.05 : 0.3;
  }
}

function station(role: Role, garageSign: number, home: boolean): { x: number; z: number } {
  if (home) {
    const x = garageSign * 3.1;
    const z = role === "jack-rear" || role === "gun-rl" || role === "gun-rr" ? -1.2 : 1.1;
    return { x, z };
  }
  switch (role) {
    case "jack-front":
      return { x: garageSign * 1.15, z: 2.35 };
    case "jack-rear":
      return { x: garageSign * 1.15, z: -2.35 };
    case "gun-fl":
      return { x: -1.45, z: 1.72 };
    case "gun-fr":
      return { x: 1.45, z: 1.72 };
    case "gun-rl":
      return { x: -1.45, z: -1.7 };
    case "gun-rr":
      return { x: 1.45, z: -1.7 };
    case "lollipop":
      return { x: -garageSign * 1.85, z: 2.7 };
    case "wing":
      return { x: garageSign * 1.35, z: 2.55 };
    default:
      return { x: garageSign * 2, z: 0 };
  }
}

function face(role: Role): number {
  if (role === "lollipop") return Math.PI;
  if (role.startsWith("gun")) return role.endsWith("l") ? Math.PI / 2 : -Math.PI / 2;
  return 0;
}

function idle(member: Member): void {
  member.armL.rotation.x = 0.15;
  member.armR.rotation.x = 0.15;
  member.group.rotation.z = 0;
  member.group.position.y = 0;
  member.group.visible = true;
  if (member.role === "lollipop") {
    member.board.visible = true;
    member.boardMat.color.set(0x8b919c);
    member.boardMat.emissive.set(0x000000);
  }
}

function makeMember(color: string, role: Role): Member {
  const group = new THREE.Group();
  const suitMat = () => new THREE.MeshStandardMaterial({ color, roughness: 0.62 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c2128, roughness: 0.7 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc9956b, roughness: 0.55 });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.18), suitMat());
  torso.position.y = 1.16;
  torso.castShadow = true;
  torso.name = "suit";
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.44, 0.19), dark);
  stripe.position.y = 1.16;
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.16), suitMat());
  hips.position.y = 0.86;
  hips.name = "suit";
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), skin);
  head.position.y = 1.5;
  head.castShadow = true;
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 10), suitMat());
  helmet.position.y = 1.54;
  helmet.scale.set(1, 0.82, 1.05);
  helmet.name = "helmet";
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.05, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x9fd7ea, roughness: 0.15, metalness: 0.6, emissive: 0x123040, emissiveIntensity: 0.3 }),
  );
  visor.position.set(0, 1.52, 0.1);
  const legGeo = new THREE.BoxGeometry(0.1, 0.52, 0.11);
  const legL = new THREE.Mesh(legGeo, dark);
  const legR = new THREE.Mesh(legGeo, dark);
  legL.position.set(-0.08, 0.46, 0);
  legR.position.set(0.08, 0.46, 0);
  const boot = new THREE.BoxGeometry(0.11, 0.08, 0.2);
  const bootL = new THREE.Mesh(boot, dark);
  const bootR = new THREE.Mesh(boot, dark);
  bootL.position.set(-0.08, 0.04, 0.03);
  bootR.position.set(0.08, 0.04, 0.03);
  const armGeo = new THREE.BoxGeometry(0.08, 0.42, 0.09);
  armGeo.translate(0, -0.21, 0);
  const armL = new THREE.Mesh(armGeo, suitMat());
  const armR = new THREE.Mesh(armGeo, suitMat());
  armL.position.set(-0.22, 1.32, 0);
  armR.position.set(0.22, 1.32, 0);
  armL.name = "arm";
  armR.name = "arm";
  const gun = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.07, 0.28, 8),
    new THREE.MeshStandardMaterial({ color: 0x2a3038, metalness: 0.7, roughness: 0.3 }),
  );
  gun.rotation.x = Math.PI / 2;
  gun.position.set(0, -0.34, 0.12);
  armR.add(gun);
  gun.visible = false;
  const boardMat = new THREE.MeshStandardMaterial({ color: 0x8b919c, emissive: 0x000000, roughness: 0.4 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.04), boardMat);
  board.position.set(0.02, -0.42, 0.12);
  armR.add(board);
  board.visible = role === "lollipop";
  group.add(torso, stripe, hips, head, helmet, visor, legL, legR, bootL, bootR, armL, armR);
  return { role, group, armL, armR, gun, board, boardMat, homeX: 0, homeZ: 0 };
}

function recolor(crew: BoxCrew, color: string, accent: string): void {
  for (const member of crew.members) {
    member.group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mesh.name === "suit" || mesh.name === "helmet" || mesh.name === "arm") mat.color.set(mesh.name === "helmet" ? accent : color);
    });
  }
}

function place(obj: THREE.Object3D, ox: number, oz: number, yaw: number, localX: number, localZ: number, y: number): void {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  obj.position.set(ox + fx * localZ + rx * localX, y, oz + fz * localZ + rz * localX);
}

function yawOf(car: CarPublic): number {
  const q = car.pose;
  return Math.atan2(2 * (q.qx * q.qz + q.qw * q.qy), 1 - 2 * (q.qx * q.qx + q.qy * q.qy));
}

function garageOnRight(yaw: number, nx: number, nz: number): boolean {
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  return rx * nx + rz * nz > 0;
}

function smooth(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}
