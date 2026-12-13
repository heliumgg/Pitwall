# Pitwall

You are the team principal. Ten cars race Pitwall GP, and the only thing you drive is the strategy: when to box, and onto which tyre.

The game is a native **Godot 4.7** project in `game/`. It uses **Jolt** for 3D physics and exports to a Windows executable. The previous browser prototype is kept, unchanged in behaviour, under `web-prototype/` as the reference for later milestones.

Formula, GT, and Endurance are unlocked. Endurance puts hypercars and GT3s on the same circuit, with driver stints and a day-to-dusk-to-night clock.

## Play

Install [Godot 4.7.2](https://godotengine.org/download/archive/4.7.2-stable/) (the standard build, not .NET). Jolt ships with that editor.

```bash
godot --path game
```

Or open `game/project.godot` from the editor. The window is 1600×900.

On the start screen pick a team, a distance (6, 10 or 15 laps) and the starting tyre for each of your two cars. During the race:

| Key | Action |
| --- | --- |
| 1 / 2 / 4 | Simulation speed |
| Space | Pause |
| C | Cycle the monitor: TV, chase, onboard, helicopter, pit |
| B | Box or cancel the car you are watching, if it is yours |
| F | Force a crash on the car you are watching (debug) |
| R | Toggle rain on the live race (debug) |
| N | Cycle the clock: day, dusk, night, dynamic |

The timing tower is on the right. Click a row to put that car on the monitor. Your two cars have tyre wear, temperature, fuel, a pace mode (Push / Std / Save) and a Box command. Pick the next compound, then Box. Cancel withdraws the call before the car commits to the pit lane. A wing toggle adds a front-wing change to the next stop.

Formula, GT, and Endurance are all unlocked. Endurance runs hypercars and GT3s together, with driver stints and a day-to-night cycle. Pick the time of day on the start screen, or launch with `--dusk`, `--night`, or `--series=gt`. `N` cycles the clock during a race.

On the start screen, set the weather to dry, changeable, or wet. A changeable race of six laps or more gets a shower. The radar strip is the per-lap forecast. The racing line dries first. Slicks fade in the wet, intermediates like a damp track, and wets like standing water. Teams gamble on different laps and use a safety-car window for a cheap stop.

Launch with `--crash` to throw the watched car into the wall a few seconds after the start, or `--rain` to start in the wet.

A stop follows the crew timeline: marks, jacks, four wheel guns, an optional front wing, and the release light. The pit monitor and the car card show the phase, the stationary time, and a time for each wheel. Crew skill, a slow gun, a cross-thread, an unsafe release, and a double-stack wait all change the stop. Under a safety car the stop is shorter.

## Test

From the repo root, with Godot 4.7.2 on `PATH`:

```bash
godot --headless --path game -s res://tests/race_smoke.gd
```

The script runs a Formula race, then a GT race, then a multi-class Endurance race, and exits 0 only if:

- the physics engine is Jolt
- the circuit is about 2.4 km
- every car completes the race (at least 8 must; the run expects all 10)
- cars pass each other
- lateral positions are spread across the track, not stacked on one line
- the armed car finishes a pit stop, changes compound, rejoins, and records a time for each wheel gun
- a forced crash damages a wing, throws debris, and brings out a yellow or a virtual safety car
- a car reaches an open-wheel straight-line speed
- rain wets the track, a car takes an intermediate or a wet, and a car returns to a slick as it dries
- tyre wear accumulates
- GT cars use the GT3 body and finish
- Endurance has both hypercars and GT3s, a driver swap completes, and the clock moves into dusk or night

## Export a Windows build

Install the 4.7.2 export templates into Godot's template folder (`4.7.2.stable`). Then:

```bash
mkdir -p game/build/windows
godot --headless --path game --export-release "Windows Desktop" game/build/windows/Pitwall.exe
```

`game/export_presets.cfg` embeds the `.pck` in the executable. Zip `Pitwall.exe` to ship it.

GitHub Actions (`.github/workflows/windows.yml`) downloads Godot and the templates, runs the headless test, exports the exe, and uploads `Pitwall-windows.zip`. A tag (`v*`) or a manual run also publishes that zip on a GitHub Release.

## Layout

| Path | What it is |
| --- | --- |
| `game/` | Godot project. Autoloads hold the series catalog and the race setup. The circuit, cars, and UI are built in code. |
| `game/scripts/config/` | `SeriesConfig` and the related resources. Formula, GT, and Endurance are all available. |
| `game/scripts/sim/` | Race session, raycast cars, and the racing-line AI. |
| `web-prototype/` | The Vite + Three.js + Rapier prototype. `cd web-prototype && npm install && npm run dev` |

## What this build does not do yet

A big hit can spin or roll a car; normal driving stays upright. Driver swaps are an endurance pit choice. Formula and GT stay in daylight unless you pick dusk or night.
