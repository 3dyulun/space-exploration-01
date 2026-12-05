[![make.fun](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/3dyulun/space-exploration-01/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/3dyulun/space-exploration-01/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)

# Lumen Drift — Survey of the Ember Verge

Pilot the survey ship **SS Lumen** across a star map and chart the Ember Verge before the
mission clock runs out. Made for the
[best space exploration game bounty](https://make.fun/bounty/best-space-exploration-game-20261204-1200).

## How it plays

- **Thrust** with WASD or the arrow keys. **Click** anywhere to set a course the ship
  flies to on its own.
- **Q** (or clicking a planet in range) **scans** a nearby world first: scanning reveals
  its type and survey value, so you can decide whether the trip is worth the fuel.
- Hold **E** next to a scanned world to **survey** it. Surveying charts the world, banks
  its value, and writes the discovery into the log.
- **Fuel is life.** Thrust burns it. Fuel pods refuel you, and surveying the gas giant
  Brume scoops extra fuel.
- **Discoveries change the map.** Surveying the ruin world Relic unveils the Hollow
  world; surveying Brume's gravity lens reveals the dark world Sable. Chart all ten
  worlds to complete the survey — and watch the clock: T-02:30 at launch, plus a time
  bonus for finishing early.
- Asteroids drift through the Verge and cost hull on impact. Three hits ends the run.

## Screens

Title, play (fuel, hull, clock, survey value, charted count, discovery log and a star-chart
minimap), pause, and a mission report with your rank — Cadet, Surveyor, Cartographer, or
Master of the Verge.

## Run it

Static files, no build step, no network requests. Serve `game/` with any static server
(`node serve.ts` in the kit serves it on http://localhost:8080) and open `index.html`
in desktop Chrome. Sound is synthesised with WebAudio; press **M** to mute.

## Files

- `main.ts` — hands the entry in: copies `game/` and `screenshots/` and writes
  `dossier.json` with the vendored make.fun library.
- `game/index.html` — the page; `game/src/` is the game, one job per file:
  `main.js` (loop and screens), `world.js` (rules and state), `ship.js` (flight),
  `particles.js` (exhaust, scan rings, survey sparks), `render.js` (starfield, planets,
  HUD), `input.js` (keyboard and pointer), `audio.js` (synth sound), `shots.js`
  (screenshot scenes), `config.js` (tuning), `random.js` (seeded RNG).
- `screenshots/` — four real renders of the game (cover first).
- `vendor/makefun-game.ts` — the kit's library, unchanged.
