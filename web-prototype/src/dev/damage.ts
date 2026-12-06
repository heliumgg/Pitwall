import RAPIER from "@dimforge/rapier3d-compat";
import { buildCircuit } from "../game/track/circuit.ts";
import { DamageModel } from "../game/sim/damage.ts";
import { RaceSession } from "../game/sim/race.ts";

const model = new DamageModel();
const front = model.registerImpact(
  { time: 1, other: "wall", impulse: 14000, normalX: 0, normalY: 0, normalZ: 1 },
  0,
  0.2,
  2.2,
);
if (!front?.damaged || !(model.parts.frontWing < 0.7)) throw new Error(`front wing ignored a nose hit (${model.parts.frontWing})`);
if (front.detach?.part !== "endplate" && front.detach?.part !== "front-wing") {
  throw new Error(`expected front debris, got ${front.detach?.part}`);
}
const before = model.modifiers();
model.registerImpact(
  { time: 2, other: "car", impulse: 12000, normalX: 1, normalY: 0, normalZ: 0 },
  1.4,
  0.1,
  0.2,
);
if (!model.punctures.some(Boolean)) throw new Error("side impact should puncture a tyre");
if (!(model.parts.suspension < 0.9)) throw new Error("side impact should hurt suspension");
const after = model.modifiers();
if (!(after.grip < before.grip)) throw new Error("damage should cut grip");
if (!(after.drag > 1)) throw new Error("damage should add drag");
if (!(after.downforce < 1)) throw new Error("a hurt front wing should cut downforce");
if (after.steerPull === 0) throw new Error("a one-sided puncture should pull the steering");
model.repairFrontWing();
if (model.parts.frontWing !== 1 || model.frontDetached) throw new Error("front wing repair failed");

await RAPIER.init();
const track = buildCircuit();
const race = new RaceSession(track, {
  seriesId: "open-wheel",
  teamId: "vale",
  laps: 4,
  compounds: ["soft", "medium"],
  seed: 3,
});
const player = race.playerIds[0];
let steps = 0;
while (race.phase !== "green" && steps < 800) {
  race.step(1 / 60);
  steps++;
}
for (let i = 0; i < 90; i++) race.step(1 / 60);
const wingBefore = race.cars[player].damage.frontWing;
race.debugForceCrash(player);
for (let i = 0; i < 240; i++) race.step(1 / 60);
const hurt = race.cars[player];
if (!(hurt.damage.frontWing < wingBefore - 0.05) && !hurt.retired) {
  throw new Error(`forced crash did not damage the car (wing ${hurt.damage.frontWing}, impacts ${hurt.impacts}, flag ${race.flag})`);
}
if (race.flag === "green" && !hurt.retired) throw new Error("a wall impact should bring out yellow or the safety car");
const teammate = race.playerIds.find((id) => id !== player) ?? player;
race.repairFrontWing(teammate);
if (!race.cars[teammate].repairWing) throw new Error("wing repair did not arm");
if (!race.cars[teammate].pitArmed) throw new Error("wing repair should send the car to the pit");
race.dispose();
console.log("damage ok", {
  wing: hurt.damage.frontWing.toFixed(2),
  suspension: hurt.damage.suspension.toFixed(2),
  flag: race.flag,
  retired: hurt.retired,
  impacts: hurt.impacts,
});
