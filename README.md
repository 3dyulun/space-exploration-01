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
  worlds to complete the survey — and watch the clock: T-02:00 at launch, plus a time
  bonus for finishing early.
- **Anomalies pay for a detour.** Three derelict sites — Halcyon Wreck, Signal Cache,
  Derelict Ark — hide salvage worth 80 survey value plus 15 fuel each. Scan and survey
  them like a world, but only while the tanks are healthy: a detour costs fuel and
  time, and none of them counts toward the ten worlds.
- **Solar storms force a choice.** Two storm cells drift nowhere but burn fuel fast
  inside them: cutting through one saves time and costs fuel, going around costs time
  and saves fuel. Their dashed amber rings show on the map and the star chart.
- **The Ember Comet is a moving bonus.** One bright comet sweeps diagonally across the
  Verge: scan it, then survey it for 100 survey value plus 10 fuel — but only before
  it leaves the chart. Chasing it costs fuel and time, ignoring it costs the bonus.
- Asteroids drift through the Verge and cost hull on impact. Three hits ends the run.

## Screens

Title, play (fuel, hull, clock, survey value, charted count, discovery log, DISCOVERED
banner, scan beam, storm warning, shooting stars and a star-chart minimap), pause, and a mission report
with your rank — Cadet, Surveyor, Cartographer, or Master of the Verge. A survey lands
with a shockwave ring; the comet shows on the star chart as a white head with a cyan tail.

## Run it

Static files, no build step, no network requests. Serve `game/` with any static server
(`node serve.ts` in the kit serves it on http://localhost:8080) and open `index.html`
in desktop Chrome. Sound is synthesised with WebAudio; press **M** to mute.

## Files

- `main.ts` — hands the entry in: copies `game/` and `screenshots/` and writes
  `dossier.json` with the vendored make.fun library.
- `game/index.html` — the page; `game/src/` is the game, one job per file:
  `main.js` (loop and screens), `world.js` (rules and state: scan, survey, anomalies,
  storms, the drifting comet, log, banner), `ship.js` (flight), `particles.js` (exhaust, scan rings, survey sparks and shockwave),
  `render.js` (starfield, shooting stars, planets, anomalies, storms, comet, ship, HUD, banners, scan beam),
  `input.js` (keyboard and pointer), `audio.js` (synth sound), `shots.js` (screenshot
  scenes and the autopilot, which slides around storms), `config.js` (tuning),
  `random.js` (seeded RNG).
- `screenshots/` — four real renders of the game (cover first).
- `vendor/makefun-game.ts` — the kit's library, unchanged.
