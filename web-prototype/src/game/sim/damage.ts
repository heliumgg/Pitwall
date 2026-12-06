import type { DamageParts, ImpactRecord, PerformanceModifiers } from "../types.ts";
import { INTACT } from "../config/series.ts";

export interface DetachEvent {
  part: "front-wing" | "rear-wing" | "endplate";
  side: -1 | 1;
}

/**
 * Health is 1 intact, 0 destroyed. Contacts below a real hit only get logged.
 * A single wall or car impact bends a wing; a second one can take it off.
 * The race spawns a debris body from each detach event.
 */
export class DamageModel {
  readonly parts: DamageParts = { frontWing: 1, rearWing: 1, floor: 1, suspension: 1 };
  readonly punctures: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  readonly impacts: ImpactRecord[] = [];
  crashPhysics = true;
  frontDetached = false;
  rearDetached = false;
  endplateGone: [boolean, boolean] = [false, false];
  /** Seconds since the last damaging hit. The chassis stays loose during this. */
  hitAge = 99;
  terminal = false;

  registerImpact(impact: ImpactRecord, localX: number, localY: number, localZ: number): { detach: DetachEvent | null; damaged: boolean } | null {
    this.impacts.push(impact);
    if (this.impacts.length > 24) this.impacts.shift();
    if (!this.crashPhysics || impact.impulse < 7500) return null;
    const severity = Math.min(0.5, (impact.impulse - 7000) / 10000);
    const ax = Math.abs(localX);
    const ay = Math.abs(localY);
    const az = Math.abs(localZ);
    let event: DetachEvent | null = null;
    if (az >= ax && az >= ay) {
      if (localZ >= 0) {
        this.parts.frontWing = Math.max(0, this.parts.frontWing - severity);
        event = this.breakFront(localX >= 0 ? 1 : -1);
      } else {
        this.parts.rearWing = Math.max(0, this.parts.rearWing - severity * 0.85);
        if (this.parts.rearWing < 0.18 && !this.rearDetached) {
          this.rearDetached = true;
          event = { part: "rear-wing", side: localX >= 0 ? 1 : -1 };
        }
      }
    } else if (ay > ax && localY < 0) {
      this.parts.floor = Math.max(0, this.parts.floor - severity * 0.7);
    } else {
      this.parts.suspension = Math.max(0, this.parts.suspension - severity * 0.65);
      const right = localX >= 0;
      const front = localZ >= 0;
      const index = (front ? 0 : 2) + (right ? 1 : 0);
      if (severity > 0.22) this.punctures[index] = true;
      if (this.parts.frontWing > 0.2) {
        this.parts.frontWing = Math.max(0, this.parts.frontWing - severity * 0.25);
        event = this.breakFront(right ? 1 : -1);
      }
    }
    this.hitAge = 0;
    this.terminal = this.evaluateTerminal();
    return { detach: event, damaged: true };
  }

  private breakFront(side: -1 | 1): DetachEvent | null {
    const idx = side > 0 ? 1 : 0;
    if (this.parts.frontWing < 0.62 && !this.endplateGone[idx]) {
      this.endplateGone[idx] = true;
      if (this.parts.frontWing >= 0.18) return { part: "endplate", side };
    }
    if (this.parts.frontWing < 0.18 && !this.frontDetached) {
      this.frontDetached = true;
      return { part: "front-wing", side };
    }
    return null;
  }

  private evaluateTerminal(): boolean {
    const holes = this.punctures.filter(Boolean).length;
    return (
      this.parts.suspension < 0.08 ||
      (this.parts.frontWing < 0.05 && this.parts.rearWing < 0.05 && this.parts.floor < 0.35) ||
      holes >= 3
    );
  }

  modifiers(): PerformanceModifiers {
    if (!this.crashPhysics) return INTACT;
    const holes = this.punctures.filter(Boolean).length;
    const left = (this.punctures[0] || this.punctures[2] ? 1 : 0);
    const right = (this.punctures[1] || this.punctures[3] ? 1 : 0);
    const wing = Math.min(this.parts.frontWing, this.parts.rearWing);
    return {
      grip: Math.max(0.42, (0.62 + 0.38 * this.parts.suspension) * (1 - holes * 0.12)),
      drag: 1 + (1 - this.parts.frontWing) * 0.16 + (1 - this.parts.rearWing) * 0.22,
      downforce: Math.max(0.4, (0.35 + 0.65 * this.parts.frontWing) * (0.55 + 0.45 * this.parts.floor) * (0.7 + 0.3 * wing)),
      engine: 1,
      steerPull: (right - left) * 0.42,
    };
  }

  repairFrontWing(): void {
    this.parts.frontWing = 1;
    this.frontDetached = false;
    this.endplateGone = [false, false];
    this.terminal = this.evaluateTerminal();
  }

  /** @internal tests and the race loop age the loose window. */
  age(dt: number): void {
    this.hitAge += dt;
  }
}
