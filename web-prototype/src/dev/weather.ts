import RAPIER from "@dimforge/rapier3d-compat";
import { getSeries } from "../game/config/series.ts";
import { buildCircuit } from "../game/track/circuit.ts";
import { RaceSession } from "../game/sim/race.ts";
import { buildForecast, localWetness, paceAt, tickWeather, type WeatherState } from "../game/sim/weather.ts";

const series = getSeries("open-wheel");
const byId = (id: "soft" | "intermediate" | "wet") => {
  const found = series.compounds.find((compound) => compound.id === id);
  if (!found) throw new Error(`missing ${id}`);
  return found;
};
const soft = byId("soft");
const inter = byId("intermediate");
const wet = byId("wet");

const drySoft = paceAt(soft.grip, soft.wetGrip, 0);
const dryInter = paceAt(inter.grip, inter.wetGrip, 0);
if (!(drySoft > dryInter)) throw new Error("a soft should be quicker than an intermediate on a dry track");

const dampSoft = paceAt(soft.grip, soft.wetGrip, 0.5);
const dampInter = paceAt(inter.grip, inter.wetGrip, 0.5);
if (!(dampInter > dampSoft)) throw new Error(`inters should cross over slicks in the damp (${dampInter.toFixed(3)} vs ${dampSoft.toFixed(3)})`);

const soakedInter = paceAt(inter.grip, inter.wetGrip, 0.85);
const soakedWet = paceAt(wet.grip, wet.wetGrip, 0.85);
if (!(soakedWet > soakedInter)) throw new Error("full wets should be the tyre in standing water");

const forecast = buildForecast(6, 3);
if (forecast.length !== 6) throw new Error("forecast should have one chance per lap");
if (!forecast.some((chance) => chance > 0.5)) throw new Error("a 6-lap forecast should include a shower");
const sprint = buildForecast(4, 7);
if (sprint.some((chance) => chance > 0)) throw new Error("a 4-lap forecast should stay dry");

const state: WeatherState = { rain: 0, wetness: 0, lineDry: 0 };
for (let i = 0; i < 60 * 8; i++) tickWeather(state, 1 / 60, 0.9, 4);
if (!(state.rain > 0.45 && state.wetness > 0.12)) throw new Error(`rain did not arrive (${state.rain.toFixed(2)}, ${state.wetness.toFixed(2)})`);
const before = state.lineDry;
for (let i = 0; i < 120; i++) tickWeather(state, 1 / 60, 0.05, 6);
if (!(state.lineDry > before)) throw new Error("the racing line should dry once the rain eases");
const onLine = localWetness(state.wetness, state.lineDry, true);
const offLine = localWetness(state.wetness, state.lineDry, false);
if (!(onLine < offLine)) throw new Error("the racing line should be drier than the rest of the track");

await RAPIER.init();
const track = buildCircuit();
const race = new RaceSession(track, {
  seriesId: "open-wheel",
  teamId: "vale",
  laps: 6,
  compounds: ["soft", "medium"],
  seed: 4,
});
race.debugSoak();
for (let i = 0; i < 60 * 28; i++) race.step(1 / 60);
if (!(race.wetness > 0.4 && race.rain > 0.5)) throw new Error("a soaked race should stay wet");
const called = race.cars.some((car) => !car.player && (car.pitCompound === "intermediate" || car.pitCompound === "wet" || car.compound === "intermediate" || car.compound === "wet"));
if (!called) throw new Error("no AI car called a wet-weather tyre");
race.dispose();
console.log("weather ok", {
  crossover: dampInter.toFixed(3),
  wet: soakedWet.toFixed(3),
  line: onLine.toFixed(2),
  off: offLine.toFixed(2),
});
