# Pitwall

You are the team principal. Ten cars race Pitwall GP, and the only thing you drive is the strategy: when to box, and onto which tyre.

The game is a native **Godot 4.7** project in `game/`. It uses **Jolt** for 3D physics and exports to a Windows executable. The previous browser prototype is kept, unchanged in behaviour, under `web-prototype/` as the reference for later milestones.

Open Wheel (the F1-style sprint) is unlocked. Endurance and GT are in the series data and locked on the start screen.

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

The timing tower is on the right. Click a row to put that car on the monitor. Your two cars have tyre wear, temperature, fuel, a pace mode (Push / Std / Save) and a Box command. Pick the next compound, then Box. Cancel withdraws the call before the car commits to the pit lane.

A stop is basic in this build: the car drives the pit lane, stops at its box, the compound changes, and it rejoins. The crew timeline is the next milestone.

## Test

From the repo root, with Godot 4.7.2 on `PATH`:

```bash
godot --headless --path game -s res://tests/race_smoke.gd
```

The script runs a 3-lap race at high simulation speed and exits 0 only if:

- the physics engine is Jolt
- the circuit is about 2.4 km
- every car completes the race (at least 8 must; the run expects all 10)
- cars pass each other
- lateral positions are spread across the track, not stacked on one line
- the armed car finishes a pit stop, changes compound, and rejoins
- tyre wear accumulates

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
| `game/scripts/config/` | `SeriesConfig` and the related resources. Open Wheel is available. Endurance and GT are locked. |
| `game/scripts/sim/` | Race session, raycast cars, and the racing-line AI. |
| `web-prototype/` | The Vite + Three.js + Rapier prototype. `cd web-prototype && npm install && npm run dev` |

## What this build does not do yet

Roll and pitch are locked so a hit shoves and spins a car without flipping the field. Body deformation, detachable panels, the crew pit-stop timeline, weather, and the endurance/GT rules are later milestones. See the notes at the end of the latest change for the G2 and G3 plan.
