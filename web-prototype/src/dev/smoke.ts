import RAPIER from "@dimforge/rapier3d-compat";
import { buildCircuit } from "../game/track/circuit.ts";
import { RaceSession } from "../game/sim/race.ts";

await RAPIER.init();
const track = buildCircuit();
const pose = track.pointAt(40, 0);
const back = track.project(pose.x + pose.nx * 4, pose.z + pose.nz * 4, 0);
const ds = Math.min(Math.abs(back.s - 40), track.length - Math.abs(back.s - 40));
if (ds > 6) throw new Error(`projection drifted by ${ds.toFixed(1)}m`);
if (Math.abs(back.lateral - 4) > 1.4) throw new Error(`lateral ${back.lateral.toFixed(2)}`);

console.log(
  `circuit ${track.name} ${track.length.toFixed(0)}m  samples ${track.samples.length}  walls ${track.walls.length}  pit ${track.pit.entryS.toFixed(0)}-${track.pit.exitS.toFixed(0)}`,
);

const race = new RaceSession(track, {
  seriesId: "open-wheel",
  teamId: "vale",
  laps: 4,
  compounds: ["soft", "medium"],
  seed: 7,
});

const player = race.playerIds[0];
let armed = false;
let steps = 0;
const maxSteps = 60 * 60 * 6;
while (race.phase !== "complete" && steps < maxSteps) {
  race.step(1 / 60);
  steps++;
  const lead = race.cars[race.order[0]];
  if (!armed && lead && lead.lap >= 2 && race.phase === "green") {
    race.armPit(player, "medium");
    armed = true;
  }
  if (steps % (60 * 20) === 0) {
    const car = race.cars[race.order[0]];
    const slow = race.cars[race.order[race.order.length - 1]];
    console.log(
      `t=${race.raceTime.toFixed(0)}s lap ${car?.lap} ${car?.driver} ${car?.speedKph.toFixed(0)}km/h  last ${slow?.driver} lap ${slow?.lap} phase ${race.phase}`,
    );
  }
}

const pits = race.cars.reduce((n, c) => n + (c.phase === "finished" || c.lapsCompleted > 0 ? 0 : 0), 0);
void pits;
const finished = race.cars.filter((c) => c.finished).length;
const retired = race.cars.filter((c) => c.retired).length;
const best = race.cars.reduce((m, c) => (c.bestLap !== null && c.bestLap < m ? c.bestLap : m), 999);
const worstRecoveries = Math.max(...race.cars.map((c) => (c as unknown as { recoveries?: number }).recoveries ?? 0));
console.log(
  `phase ${race.phase} steps ${steps} finished ${finished}/10 best ${best === 999 ? "n/a" : best.toFixed(2)} result ${race.result ? "yes" : "no"}`,
);
console.log(
  race.cars
    .map((c) => `${c.position} ${c.driver} laps ${c.lapsCompleted} last ${c.lastLap?.toFixed(2) ?? "-"} fuel ${c.fuelKg.toFixed(1)} wear ${(c.tyreWear.reduce((a, b) => a + b, 0) / 4).toFixed(2)} ${c.phase}`)
    .join("\n"),
);

if (track.pit.exitS <= track.pit.entryS) throw new Error("pit geometry");
if (race.phase !== "complete" || !race.result) {
  throw new Error(`race did not finish (${race.phase}, ${steps} steps)`);
}
if (finished + retired < 10) throw new Error(`only ${finished + retired} cars classified`);
if (retired > 1) throw new Error(`${retired} retirements in a 4-lap race is too many`);
if (best < 20 || best > 95) throw new Error(`implausible best lap ${best}`);
const pitters = race.result.rows.filter((r) => r.pits > 0).length;
if (pitters < 3) throw new Error(`only ${pitters} cars pitted`);
const playerRow = race.result.rows.find((r) => r.player && r.number === race.cars[player].number);
if (!playerRow || playerRow.pits < 1) throw new Error("player car did not pit");
const tower = race.order.map((id) => race.cars[id].driver);
const classified = race.result.rows.map((row) => row.driver);
if (tower.join() !== classified.join()) {
  throw new Error(`tower ${tower.join(", ")} != result ${classified.join(", ")}`);
}
let lastGap = -1;
for (const row of race.result.rows) {
  if (row.position === 1) continue;
  const match = /^\+([0-9.]+)$/.exec(row.gapLabel);
  if (!match) continue;
  const gap = Number(match[1]);
  if (gap + 0.001 < lastGap) throw new Error(`gap went backwards at P${row.position}: ${row.gapLabel}`);
  lastGap = gap;
}
console.log(
  race.result.rows
    .map((r) => `${r.position} ${r.driver} laps ${r.laps} gap ${r.gapLabel} pits ${r.pits}`)
    .join("\n"),
);
console.log("smoke ok", { pitters, best: best.toFixed(2), winner: race.result.rows[0]?.driver, worstRecoveries });
