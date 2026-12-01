# Pitwall

You are the team principal. Ten cars race a procedural circuit, and the only thing you drive is the strategy: when to box, and onto which tyre.

Milestone 1 is a single open-wheel sprint. Endurance and GT are in the series data and locked on the start screen, so a later milestone can turn them on without a new structure.

## Run

```bash
npm install
npm run dev
```

Open the URL Vite prints (the dev server in this project uses port 8734).

```bash
npm run build   # static site in dist/
npm run preview # serve that build
npm test        # headless 4-lap race: everyone finishes, pits happen, gaps stay in order
```

`dist/` is a static site (`base: "./"`). Any static file host can serve it. No server, no account, no asset download at runtime.

To put that folder on a public link without a new account: open [Netlify Drop](https://app.netlify.com/drop) and drag `dist/` onto the page. It deploys anonymously. If you already have GitHub, GitHub Pages from `dist/` is the durable version. Don't use a host that asks you to create an account or enter a card.

A short race is the 6-lap button. 1× / 2× / 4× / Pause sit in the top bar. Space pauses, 1 / 2 / 4 set the sim speed, C cycles cameras, and S / M / H calls a stop for the car you are watching if it is yours. F, or the Force crash button, throws that car at the wall. Drag the feed to orbit the chase camera. `?crash=1` does the same after the start.

## Design

The race is a fixed-step Rapier world. Each car is a dynamic rigid body with a friction-circle tyre model. Roll and pitch are free. Between hits the car is held flat; a hard contact marks it loose so the impact can spin or tip it. Impulse and where it lands on the car spend health on the front wing, rear wing, floor, suspension, and punctures, and that changes grip, drag, downforce, and steering pull. A broken wing becomes a debris body. Debris or a stopped car brings out yellow, then the safety car. A car that stays in the wall or upside down retires. `New front wing` adds 5.2s to the stop and puts the wing back.

The circuit is a filleted loop (`src/game/track/circuit.ts`) with a pit lane, boxes, and a racing line baked from curvature. Drivers are pure pursuit plus a short overtake and defend. Tyre compounds change grip and wear per wheel; fuel mass is on the body and burns off, so the car is quicker late. A "box this lap" call diverts the car through the pit lane under a speed limit, holds it for a crew time, and puts it back in traffic.

Series, classes, compounds, and teams live in `src/game/config/series.ts`. Open Wheel is the only `available` series. Endurance already carries refuelling, stints, multiple classes, and night as flags. GT is a single heavier class. The car factory switches on `archetype`, and today every archetype still builds the open-wheel shape.

## What is rough

Most laps are clean. A car beached once, with the tub still intact, is pointed at the track and sent off slowly. The second time, or if it is inverted, it retires. Pit-lane bumps at pit speed are not crashes. The AI still lifts instead of sending a late lunge.

## Next

The stop is a crew timeline in the garage: marks, jacks, four guns, an optional front wing, then the light. A slow gun or a cross-threaded nut holds that corner. An unsafe release into the fast lane is a time penalty or a drive-through, and it shows on the tower. Stack both cars and the second one waits. A safety car is a cheap stop, and the other teams take it. The feed has a graphics setting (Low, Medium, High). A radar strip shows the chance of rain each lap. When it arrives the track goes dark, the racing line dries first, and the green and blue tyres are the ones that work. Endurance and GT stay data.
