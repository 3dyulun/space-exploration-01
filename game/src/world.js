// The game's rules and state, with no drawing and no browser in it: the ship, the chart of
// planets (two of them hidden until a survey unveils them), fuel pods, drifting asteroids, the
// mission clock, the scan-then-survey loop, the discovery log and the score. step() advances
// one fixed step and returns what happened as bit flags, so the caller can react (sound,
// particles) without the world knowing about screens.

import { ANOMALIES, ANOMALY_RADIUS, ASTEROID_COUNT, COMET, MAP, MISSION_TIME, PLANETS, POD_FUEL, POD_RADIUS, PODS, RANKS, SCAN_RANGE, SHIP, STORM_DRAIN, STORMS, SURVEY_RANGE, SURVEY_TIME } from './config.js';
import { collidePlanets, createShip, steerShip } from './ship.js';

export const EVENT_SCAN = 1;
export const EVENT_SURVEY = 2;
export const EVENT_COLLECT = 4;
export const EVENT_HIT = 8;
export const EVENT_OVER = 16;
export const EVENT_REVEAL = 32;
export const EVENT_FUEL = 64;

export const OVER_TIME = 'time';
export const OVER_FUEL = 'fuel';
export const OVER_HULL = 'hull';
export const OVER_DONE = 'done';

function planetState(def) {
  return {
    name: def.name, type: def.type, x: def.x, y: def.y, radius: def.radius, value: def.value,
    base: def.base, deep: def.deep, accent: def.accent, ring: def.ring,
    fuelBonus: def.fuelBonus || 0, reveals: def.reveals || null,
    hidden: !!def.hidden, present: !def.hidden, scanned: false, charted: false,
  };
}

function anomalyState(def) {
  return {
    name: def.name, type: 'Anomaly', x: def.x, y: def.y, radius: ANOMALY_RADIUS, value: def.value,
    base: def.base, deep: def.deep, accent: def.accent, ring: false,
    fuelBonus: def.fuelBonus || 0, reveals: null, anomaly: true,
    hidden: false, present: true, scanned: false, charted: false,
  };
}

/** The comet is a survey target like the others, but it moves and it leaves. */
function cometState() {
  return {
    name: COMET.name, type: COMET.type, x: COMET.x, y: COMET.y, vx: COMET.vx, vy: COMET.vy,
    radius: COMET.radius, value: COMET.value,
    base: COMET.base, deep: COMET.deep, accent: COMET.accent, ring: false,
    fuelBonus: COMET.fuelBonus, reveals: null, comet: true,
    hidden: false, present: true, scanned: false, charted: false,
  };
}

export function createWorld(random) {
  const ship = createShip();
  const planets = PLANETS.map(planetState);
  const anomalies = ANOMALIES.map(anomalyState);
  const pods = PODS.map((p) => ({ x: p.x, y: p.y, taken: false }));
  const asteroids = [];
  for (let i = 0; i < ASTEROID_COUNT; i += 1) {
    asteroids.push({
      x: 400 + random() * (MAP.width - 800),
      y: 300 + random() * (MAP.height - 600),
      vx: (random() - 0.5) * 36, vy: (random() - 0.5) * 36,
      radius: 14 + random() * 22, spin: (random() - 0.5) * 1.2, rot: random() * Math.PI * 2,
    });
  }
  const state = {
    ship, planets, anomalies, pods, asteroids, comet: cometState(),
    storms: STORMS.map((s) => ({ ...s })), stormInside: false,
    score: 0, timeLeft: MISSION_TIME, elapsed: 0,
    log: [], survey: null, scanPopup: null, banner: null,
    over: false, overReason: null, timeBonus: 0,
    beacon: null,
  };

  function addLog(text, kind) {
    state.log.push({ text, kind: kind || 'info', at: state.elapsed });
    if (state.log.length > 8) state.log.shift();
  }

  function chartedCount() {
    let n = 0;
    for (const p of planets) if (p.present && p.charted) n += 1;
    return n;
  }

  function presentCount() {
    let n = 0;
    for (const p of planets) if (p.present) n += 1;
    return n;
  }

  function rankName() {
    for (const r of RANKS) if (state.score >= r.min) return r.name;
    return 'Cadet';
  }

  function reset() {
    const fresh = createShip();
    ship.x = fresh.x; ship.y = fresh.y; ship.vx = 0; ship.vy = 0;
    ship.angle = 0; ship.fuel = fresh.fuel; ship.hull = fresh.hull; ship.invuln = 0;
    for (const p of planets) {
      p.present = !p.hidden;
      p.scanned = false;
      p.charted = false;
    }
    for (const a of anomalies) {
      a.present = true;
      a.scanned = false;
      a.charted = false;
    }
    state.comet = cometState();
    for (const p of pods) p.taken = false;
    state.score = 0;
    state.timeLeft = MISSION_TIME;
    state.elapsed = 0;
    state.log.length = 0;
    state.survey = null;
    state.scanPopup = null;
    state.banner = null;
    state.over = false;
    state.overReason = null;
    state.timeBonus = 0;
    state.beacon = null;
    state.stormInside = false;
    addLog('Mission start: chart the Ember Verge.', 'info');
    addLog('Scan a world first, then survey it. Fuel is life.', 'info');
    addLog('A comet is crossing the Verge — survey it before it leaves.', 'info');
  }

  /**
   * Nearest revealed survey target matching `predicate`. Planets and anomalies come
   * first: the comet is a second-class target, taken only when no world or anomaly
   * qualifies — so a passing comet can never steal a scan or a survey the pilot (or
   * the autopilot) meant for a planet, and the mission stays winnable as before.
   */
  function nearestPlanet(predicate, maxEdge) {
    let best = null;
    let bestD = Infinity;
    for (const p of planets.concat(anomalies)) {
      if (!p.present || !predicate(p)) continue;
      const d = Math.hypot(ship.x - p.x, ship.y - p.y) - p.radius;
      if (d < bestD) { bestD = d; best = p; }
    }
    if (best !== null && (maxEdge === undefined || bestD <= maxEdge)) return best;
    const c = state.comet;
    if (c.present && predicate(c)) {
      const d = Math.hypot(ship.x - c.x, ship.y - c.y) - c.radius;
      if (maxEdge === undefined || d <= maxEdge) return c;
    }
    return null;
  }

  function finish(reason) {
    if (state.over) return;
    state.over = true;
    state.overReason = reason;
    if (reason === OVER_DONE) {
      state.timeBonus = Math.ceil(state.timeLeft) * 2;
      state.score += state.timeBonus;
    }
  }

  /**
   * One fixed step. `control` is {tx, ty, scanPressed, surveyHeld, beacon} — beacon is a
   * {x, y} the ship flies to, or null. Returns event flags.
   */
  function step(dt, control, particles) {
    if (state.over) return 0;
    let events = 0;
    state.elapsed += dt;
    state.timeLeft -= dt;
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      finish(OVER_TIME);
      return events | EVENT_OVER;
    }

    steerShip(ship, control, dt);
    if (control.beacon) state.beacon = control.beacon;
    collidePlanets(ship, planets);

    // The comet drifts across the chart and leaves: a bonus worth chasing now, gone later.
    const comet = state.comet;
    if (comet.present) {
      comet.x += comet.vx * dt;
      comet.y += comet.vy * dt;
      if (comet.x > MAP.width + 120 || comet.y > MAP.height + 120) {
        comet.present = false;
        if (!comet.charted) addLog('The Ember Comet has left the Verge.', 'info');
      }
    }

    // Solar storms: fuel burns faster inside one. The pilot slides around them; a human
    // can cut through, but the shortcut costs fuel.
    let inStorm = false;
    for (const s of state.storms) {
      if (Math.hypot(ship.x - s.x, ship.y - s.y) < s.r) {
        inStorm = true;
        ship.fuel = Math.max(0, ship.fuel - STORM_DRAIN * dt);
        break;
      }
    }
    if (inStorm && !state.stormInside) addLog('Solar storm! Fuel burning faster inside.', 'bad');
    state.stormInside = inStorm;

    if (ship.thrusting && particles) {
      const bx = ship.x - Math.cos(ship.angle) * (SHIP.radius + 4);
      const by = ship.y - Math.sin(ship.angle) * (SHIP.radius + 4);
      particles.thrust(bx, by, ship.angle, 190);
      particles.glow(bx, by, 11, '#ff7a1a', 0.22);
    }

    // Asteroids drift, wrap, and hurt on impact.
    for (const a of asteroids) {
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.rot += a.spin * dt;
      if (a.x < -60) a.x = MAP.width + 60;
      if (a.x > MAP.width + 60) a.x = -60;
      if (a.y < -60) a.y = MAP.height + 60;
      if (a.y > MAP.height + 60) a.y = -60;
      if (ship.invuln === 0) {
        const d = Math.hypot(ship.x - a.x, ship.y - a.y);
        if (d < a.radius + SHIP.radius) {
          ship.hull -= 1;
          ship.invuln = 1.5;
          const nx = (ship.x - a.x) / (d || 1);
          const ny = (ship.y - a.y) / (d || 1);
          ship.vx += nx * 260;
          ship.vy += ny * 260;
          if (particles) particles.burst(ship.x, ship.y, '#ff5d47', 14, 200);
          addLog('Hull hit! Asteroid strike.', 'bad');
          events |= EVENT_HIT;
          if (ship.hull <= 0) {
            finish(OVER_HULL);
            return events | EVENT_OVER;
          }
        }
      }
    }

    // Fuel pods.
    for (const pod of pods) {
      if (pod.taken) continue;
      if (Math.hypot(ship.x - pod.x, ship.y - pod.y) < POD_RADIUS + SHIP.radius + 8) {
        pod.taken = true;
        ship.fuel = Math.min(SHIP.fuelMax, ship.fuel + POD_FUEL);
        addLog(`Fuel pod collected. +${POD_FUEL} fuel.`, 'good');
        if (particles) particles.burst(pod.x, pod.y, '#37e0c8', 12, 140);
        events |= EVENT_COLLECT;
      }
    }

    // Scan: nearest unscanned world in range.
    if (control.scanPressed) {
      const target = nearestPlanet((p) => !p.scanned, SCAN_RANGE);
      if (target) {
        target.scanned = true;
        state.scanPopup = { planet: target, until: state.elapsed + 4 };
        if (target.anomaly) addLog(`Scanned ${target.name} — anomaly, salvage value ${target.value}.`, 'good');
        else addLog(`Scanned ${target.name} — ${target.type}, survey value ${target.value}.`, 'good');
        if (particles) {
          particles.scanRing(ship.x, ship.y);
          particles.glow(target.x, target.y, target.radius * 1.6, target.accent, 0.9);
        }
        events |= EVENT_SCAN;
      }
    }
    if (state.scanPopup && state.elapsed > state.scanPopup.until) state.scanPopup = null;

    // Survey: hold near a scanned world to chart it.
    const inRange = nearestPlanet((p) => p.scanned && !p.charted, SURVEY_RANGE);
    if (control.surveyHeld && inRange) {
      if (!state.survey || state.survey.planet !== inRange) state.survey = { planet: inRange, progress: 0 };
      state.survey.progress += dt / SURVEY_TIME;
      if (particles && Math.random() < 0.35) {
        particles.burst(inRange.x, inRange.y, inRange.accent, 2, 90);
      }
      if (state.survey.progress >= 1) {
        const p = inRange;
        p.charted = true;
        state.score += p.value;
        state.survey = null;
        if (state.scanPopup && state.scanPopup.planet === p) state.scanPopup = null;
        if (p.anomaly) {
          addLog(`Salvaged ${p.name} — +${p.value} survey value.`, 'good');
          state.banner = { text: `★ SALVAGED ${p.name.toUpperCase()} — +${p.value}`, until: state.elapsed + 2.5 };
        } else {
          addLog(`Surveyed ${p.name} — +${p.value} survey value.`, 'good');
          state.banner = { text: `★ DISCOVERED ${p.name.toUpperCase()} — +${p.value}`, until: state.elapsed + 2.5 };
        }
        if (particles) {
          particles.burst(p.x, p.y, p.accent, 22, 220);
          particles.glow(p.x, p.y, p.radius * 2, p.accent, 0.8);
          particles.surveyRing(p.x, p.y, p.accent);
        }
        events |= EVENT_SURVEY;
        if (p.fuelBonus > 0) {
          ship.fuel = Math.min(SHIP.fuelMax, ship.fuel + p.fuelBonus);
          addLog(`Scooped ${p.fuelBonus} fuel from ${p.name}.`, 'good');
          events |= EVENT_FUEL;
        }
        if (p.reveals) {
          const hidden = planets.find((q) => q.name === p.reveals);
          if (hidden && !hidden.present) {
            hidden.present = true;
            addLog(`New world revealed: ${hidden.name} — a ${hidden.type}!`, 'good');
            state.banner = { text: `✦ NEW WORLD REVEALED: ${hidden.name.toUpperCase()}`, until: state.elapsed + 2.5 };
            if (particles) particles.glow(hidden.x, hidden.y, hidden.radius * 3, '#d6b8ff', 1.2);
            events |= EVENT_REVEAL;
          }
        }
        if (chartedCount() === presentCount()) finish(OVER_DONE);
      }
    } else {
      state.survey = null;
    }

    // Out of fuel strands the ship.
    if (ship.fuel <= 0) {
      ship.fuel = 0;
      finish(OVER_FUEL);
      return events | EVENT_OVER;
    }
    return events;
  }

  reset();
  return { state, reset, step, addLog, chartedCount, presentCount, rankName };
}
