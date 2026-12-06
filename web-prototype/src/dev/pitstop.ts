import RAPIER from "@dimforge/rapier3d-compat";
import { buildCircuit } from "../game/track/circuit.ts";
import { planPitStop, releaseIsUnsafe, wheelService } from "../game/sim/pitstop.ts";
import { RaceSession } from "../game/sim/race.ts";

const calm = () => 0.5;
const green = planPitStop({
  baseSec: 2.55,
  crew: 1,
  jitter: 0.1,
  wing: false,
  underSafetyCar: false,
  refuelSec: 0,
  rand: calm,
});
const sharp = planPitStop({ ...greenInput(), crew: 0.94, rand: calm });
const slowCrew = planPitStop({ ...greenInput(), crew: 1.08, rand: calm });
const underSc = planPitStop({ ...greenInput(), underSafetyCar: true, rand: calm });
const winged = planPitStop({ ...greenInput(), wing: true, rand: calm });

function greenInput() {
  return { baseSec: 2.55, crew: 1, jitter: 0.1, wing: false, underSafetyCar: false, refuelSec: 0 };
}

if (!(sharp.stationary < green.stationary && green.stationary < slowCrew.stationary)) {
  throw new Error(`crew skill did not scale the stop (${sharp.stationary.toFixed(2)} / ${green.stationary.toFixed(2)} / ${slowCrew.stationary.toFixed(2)})`);
}
if (!(underSc.stationary < green.stationary - 0.15)) {
  throw new Error(`safety car stop should be cheaper (${underSc.stationary.toFixed(2)} vs ${green.stationary.toFixed(2)})`);
}
if (!(winged.stationary > green.stationary + 4.8)) {
  throw new Error(`front wing should add about 5.2s (${winged.stationary.toFixed(2)} vs ${green.stationary.toFixed(2)})`);
}

for (const plan of [green, winged]) {
  const wheelsDone = Math.max(...plan.wheels.map((wheel) => wheel.done));
  if (!(plan.jacksUp < plan.wheels[0].gunOn && plan.wheels[0].gunOn < plan.wheels[0].off)) {
    throw new Error("jacks should be up before the gun takes the wheel off");
  }
  if (!(plan.wheels.every((wheel) => wheel.off < wheel.on && wheel.on <= wheel.done))) {
    throw new Error("wheel off, wheel on, then the gun");
  }
  if (!(wheelsDone <= plan.jacksDown && plan.jacksDown < plan.releaseLight && plan.releaseLight < plan.stationary)) {
    throw new Error("jacks down, then the light, then the release");
  }
}
if (winged.jacksDown + 0.01 < winged.wingDone) throw new Error("jacks should wait for the wing");

let calls = 0;
const faulted = planPitStop({
  ...greenInput(),
  rand: () => {
    calls += 1;
    // First four draws are the wheel spans. The fifth is the first corner's fault roll.
    if (calls <= 4) return 0.5;
    return calls === 5 ? 0 : 0.9;
  },
});
const clean = wheelService(faulted.wheels[1]);
const bad = wheelService(faulted.wheels[0]);
if (faulted.wheels[0].fault !== "slow-gun") throw new Error(`expected a slow gun, got ${faulted.wheels[0].fault}`);
if (!(bad > clean + 0.4)) throw new Error(`slow gun should cost time (${bad.toFixed(2)} vs ${clean.toFixed(2)})`);
if (!(faulted.stationary > green.stationary + 0.4)) throw new Error("a slow corner should hold the release");

const lane = [
  { id: 2, s: 112, speed: 18, phase: "pit-lane" },
  { id: 3, s: 80, speed: 20, phase: "pit-lane" },
];
if (!releaseIsUnsafe({ boxS: 100, selfId: 1, cars: lane })) throw new Error("a fast car just ahead is an unsafe release");
if (releaseIsUnsafe({ boxS: 100, selfId: 1, cars: [lane[1]] })) throw new Error("a car behind the box is not in the way");
if (releaseIsUnsafe({ boxS: 100, selfId: 1, cars: [{ id: 4, s: 110, speed: 1, phase: "pit-stop" }] })) {
  throw new Error("a car up on jacks is not in the fast lane");
}
if (releaseIsUnsafe({ boxS: 100, selfId: 1, cars: [{ id: 5, s: 140, speed: 22, phase: "pit-exit" }] })) {
  throw new Error("a car already well ahead should be clear");
}

await RAPIER.init();
const track = buildCircuit();
const race = new RaceSession(track, {
  seriesId: "open-wheel",
  teamId: "vale",
  laps: 6,
  compounds: ["soft", "medium"],
  seed: 11,
});
const [lead, second] = race.playerIds;
if (second === undefined) throw new Error("expected two player cars");
race.debugOpenPit(lead, "medium", { commit: true });
race.debugOpenPit(second, "hard", { behind: true });

let leadIn = -1;
let leadOut = -1;
let secondIn = -1;
let sawStack = false;
let steps = 0;
while (steps < 60 * 25) {
  race.step(1 / 60);
  steps += 1;
  const a = race.cars[lead];
  const b = race.cars[second];
  if (a.phase === "pit-stop" && leadIn < 0) leadIn = race.raceTime;
  if (leadIn >= 0 && a.phase !== "pit-stop" && leadOut < 0) leadOut = race.raceTime;
  if (b.phase === "pit-stop" && secondIn < 0) secondIn = race.raceTime;
  if (a.phase === "pit-stop" && b.pitStack) sawStack = true;
  if (leadOut >= 0 && secondIn >= 0 && b.lastPit) break;
}

const a = race.cars[lead];
const b = race.cars[second];
if (leadIn < 0 || leadOut < 0) throw new Error("lead car never completed a stop");
if (!sawStack) throw new Error(`second car did not wait (phase ${b.phase}, stack ${b.pitStack})`);
if (secondIn < 0 || !b.lastPit) throw new Error(`stacked car never stopped (phase ${b.phase}, steps ${steps})`);
if (secondIn + 0.02 < leadOut) throw new Error(`double-stack overlapped (${secondIn.toFixed(2)} < ${leadOut.toFixed(2)})`);
if (!a.lastPit || a.lastPit.wheels.some((time) => time < 0.4)) throw new Error(`lead wheel times look empty ${a.lastPit?.wheels.join(",")}`);
if (!(b.lastPit.stationary > 1.4)) throw new Error(`stacked stop was too short (${b.lastPit.stationary})`);
race.dispose();

console.log("pitstop ok", {
  green: green.stationary.toFixed(2),
  sharp: sharp.stationary.toFixed(2),
  sc: underSc.stationary.toFixed(2),
  wing: winged.stationary.toFixed(2),
  stackWait: (secondIn - leadIn).toFixed(2),
  lead: a.lastPit?.stationary.toFixed(2),
  second: b.lastPit.stationary.toFixed(2),
});
