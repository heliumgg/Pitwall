import RAPIER from "@dimforge/rapier3d-compat";
import type { CarClassConfig } from "../config/series.ts";
import { clamp, quatFromYaw, rotateQuat, type Quat, type Vec3 } from "../math.ts";
import type { DamageModel } from "./damage.ts";

export interface VehicleInput {
  throttle: number;
  brake: number;
  steer: number;
  /** Compound grip × wear factor × damage grip. Surface is separate. */
  grip: number;
  /** 1 on asphalt, lower on grass. */
  surface: number;
  massKg: number;
  crashPhysics: boolean;
}

export interface Chassis {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
}

const lin: Vec3 = { x: 0, y: 0, z: 0 };
const ang: Vec3 = { x: 0, y: 0, z: 0 };
const pos: Vec3 = { x: 0, y: 0, z: 0 };
const q: Quat = { x: 0, y: 0, z: 0, w: 1 };
const fwd: Vec3 = { x: 0, y: 0, z: 1 };
const right: Vec3 = { x: 1, y: 0, z: 0 };
const up: Vec3 = { x: 0, y: 1, z: 0 };
const impulse: Vec3 = { x: 0, y: 0, z: 0 };
const yawQ: Quat = { x: 0, y: 0, z: 0, w: 1 };

/**
 * Spawns a kinematic chassis. The session switches it to dynamic at lights out.
 * Roll and pitch stay locked until crash physics is enabled — the rigid body,
 * collider, and contact log are already the ones M2 will unlock.
 */
export function spawnChassis(
  world: RAPIER.World,
  cls: CarClassConfig,
  x: number,
  z: number,
  yaw: number,
  carId: number,
): Chassis {
  quatFromYaw(yaw, yawQ);
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(x, cls.rideHeight, z)
      .setRotation(yawQ)
      .setCanSleep(false)
      .setCcdEnabled(true)
      .setLinearDamping(0.015)
      .setAngularDamping(0.55)
      .setAdditionalSolverIterations(2),
  );
  body.userData = { kind: "car", id: carId };
  const { hx, hy, hz, radius } = cls.collider;
  const collider = world.createCollider(
    RAPIER.ColliderDesc.roundCuboid(hx, hy, hz, radius)
      .setFriction(0.08)
      .setRestitution(0.02)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setMass(cls.massKg)
      .setCollisionGroups(interactionGroups(CAR, GROUND | WALL | CAR))
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS),
    body,
  );
  return { body, collider };
}

export const GROUND = 0x0001;
export const WALL = 0x0002;
export const CAR = 0x0004;

export function interactionGroups(membership: number, filter: number): number {
  return (membership << 16) | filter;
}

/** M2 calls this. Roll and pitch start taking collision torque. */
export function setCrashPhysicsEnabled(body: RAPIER.RigidBody, enabled: boolean): void {
  body.setEnabledRotations(enabled, true, enabled, true);
}

export function wakeDynamic(body: RAPIER.RigidBody, crashPhysics: boolean): void {
  body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
  setCrashPhysicsEnabled(body, crashPhysics);
  lin.x = 0;
  lin.y = 0;
  lin.z = 0;
  body.setLinvel(lin, true);
  ang.x = 0;
  ang.y = 0;
  ang.z = 0;
  body.setAngvel(ang, true);
}

export function holdKinematic(body: RAPIER.RigidBody, x: number, y: number, z: number, yaw: number): void {
  pos.x = x;
  pos.y = y;
  pos.z = z;
  quatFromYaw(yaw, yawQ);
  if (body.bodyType() !== RAPIER.RigidBodyType.KinematicPositionBased) {
    body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
  }
  body.setNextKinematicTranslation(pos);
  body.setNextKinematicRotation(yawQ);
}

export interface DriveState {
  forwardSpeed: number;
  yaw: number;
  x: number;
  y: number;
  z: number;
}

/**
 * Throttle, brake, and steer as forces on a dynamic chassis.
 * Lateral grip is a friction circle on the rigid body, so a slide is a real
 * velocity the contact solver can also disturb. Downforce adds tyre load.
 */
export function driveChassis(
  chassis: Chassis,
  cls: CarClassConfig,
  damage: DamageModel,
  input: VehicleInput,
  dt: number,
): DriveState {
  const { body, collider } = chassis;
  const tr = body.translation(pos);
  const x = tr.x;
  const y = tr.y;
  const z = tr.z;
  const rot = body.rotation(q);
  q.x = rot.x;
  q.y = rot.y;
  q.z = rot.z;
  q.w = rot.w;
  const lv = body.linvel(lin);
  lin.x = lv.x;
  lin.y = lv.y;
  lin.z = lv.z;
  const av = body.angvel(ang);
  ang.x = av.x;
  ang.y = av.y;
  ang.z = av.z;

  if (Math.abs(collider.mass() - input.massKg) > 1) collider.setMass(input.massKg);
  const mass = Math.max(200, input.massKg);
  const mods = damage.modifiers();

  rotateQuat(q, { x: 0, y: 0, z: 1 }, fwd);
  rotateQuat(q, { x: 1, y: 0, z: 0 }, right);
  rotateQuat(q, { x: 0, y: 1, z: 0 }, up);
  const fwdSpeed = lin.x * fwd.x + lin.y * fwd.y + lin.z * fwd.z;
  const latSpeed = lin.x * right.x + lin.y * right.y + lin.z * right.z;
  const yaw = Math.atan2(fwd.x, fwd.z);
  const grounded = y < cls.rideHeight + 0.7 && up.y > 0.55;
  const loose = damage.hitAge < 1.5;

  const horiz = Math.hypot(lin.x, lin.z);
  if (horiz > 102) {
    const scale = 102 / horiz;
    lin.x *= scale;
    lin.z *= scale;
    body.setLinvel(lin, true);
  }
  if (!input.crashPhysics && y < cls.rideHeight + 0.5 && Math.abs(lin.y) > 1.1) {
    lin.y *= 0.25;
    body.setLinvel(lin, true);
  }

  const mu = cls.tyreMu * clamp(input.grip, 0.45, 1.2) * clamp(input.surface, 0.3, 1) * mods.grip;
  const down = cls.downK * mods.downforce * fwdSpeed * fwdSpeed;
  const load = mass * 9.81 + Math.max(0, down);
  const maxF = Math.max(1000, mu * load);

  const throttle = clamp(input.throttle, 0, 1);
  const brake = clamp(input.brake, 0, 1);
  const avail = Math.min(cls.maxEngineForce, cls.maxPowerW / Math.max(7, Math.abs(fwdSpeed))) * mods.engine;
  const drive = throttle * avail;
  const brakeF = brake * cls.maxBrakeForce * Math.sign(fwdSpeed || 1);
  const drag = cls.dragK * mods.drag * fwdSpeed * Math.abs(fwdSpeed) * (input.surface < 0.95 ? 1.55 : 1);
  const roll = cls.rolling * mass * 9.81 * Math.sign(fwdSpeed || 0);
  let longitudinal = drive - brakeF - drag - roll;

  let lateral = 0;
  if (grounded && up.y > 0.72) {
    const kill = mass * (-latSpeed / Math.max(dt, 0.001)) * 0.82;
    lateral = clamp(kill, -maxF, maxF);
    const used = Math.min(1, Math.abs(lateral) / maxF);
    const longCap = maxF * Math.sqrt(Math.max(0, 1 - used * used));
    longitudinal = clamp(longitudinal, -longCap, longCap);
  } else {
    longitudinal *= 0.15;
  }

  impulse.x = (fwd.x * longitudinal + right.x * lateral) * dt;
  impulse.y = 0;
  impulse.z = (fwd.z * longitudinal + right.z * lateral) * dt;
  body.applyImpulse(impulse, true);

  const steerAngle = clamp(input.steer + mods.steerPull, -1.4, 1.4) * cls.maxSteerRad / (1 + Math.abs(fwdSpeed) * 0.015);
  let targetRate = 0;
  if (Math.abs(fwdSpeed) > 0.5 && up.y > 0.35) targetRate = (Math.tan(steerAngle) * fwdSpeed) / cls.wheelbase;
  targetRate = clamp(targetRate, -2.05, 2.05);

  const planted = !input.crashPhysics || (!loose && up.y > 0.5);
  if (planted) {
    // A healthy car is held flat. Roll and pitch stay enabled, so a hard
    // contact can still throw it inside the solver step. That hit marks the
    // car loose, and the next frame stops wiping the rotation.
    ang.x = 0;
    ang.z = 0;
    ang.y += (targetRate - ang.y) * Math.min(1, dt * 9);
    body.setAngvel(ang, true);
    if (!loose && up.y < 0.98) {
      quatFromYaw(yaw, yawQ);
      body.setRotation(yawQ, true);
    }
  } else if (up.y > 0.15) {
    const yawTorque = clamp((targetRate - ang.y) * 500, -2800, 2800);
    const stiff = 180;
    const damp = 60;
    impulse.x = (-up.z * stiff - ang.x * damp) * dt;
    impulse.y = yawTorque * dt;
    impulse.z = (up.x * stiff - ang.z * damp) * dt;
    body.applyTorqueImpulse(impulse, true);
  }

  return { forwardSpeed: fwdSpeed, yaw, x, y, z };
}
