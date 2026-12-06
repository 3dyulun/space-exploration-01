// The screenshot scenes behind ?shot=cover|scan|survey|end. Each one plays the real rules
// forward from a fresh world for a fixed time, steered by a simple autopilot (a PD controller
// that flies to the nearest unscanned world, scans it, then holds on the nearest scanned one
// and surveys it, detouring for fuel when the tanks run low), so each frame is what a real
// game looks like and the same seed always gives the same frame.
import { SCAN_RANGE, STEP, SURVEY_RANGE } from './config.js';
import { EVENT_OVER, OVER_DONE } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY } from './render.js';

const SAMPLE = STEP;

/** Nearest revealed planet matching `predicate`, by edge distance from the ship. */
function nearest(state, predicate) {
  const ship = state.ship;
  let best = null;
  let bestD = Infinity;
  for (const p of state.planets) {
    if (!p.present || !predicate(p)) continue;
    const d = Math.hypot(ship.x - p.x, ship.y - p.y) - p.radius;
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

/** Nearest revealed survey target — planet or anomaly — matching `predicate`. */
function nearestTarget(state, predicate) {
  const ship = state.ship;
  let best = null;
  let bestD = Infinity;
  for (const p of state.planets.concat(state.anomalies)) {
    if (!p.present || !predicate(p)) continue;
    const d = Math.hypot(ship.x - p.x, ship.y - p.y) - p.radius;
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

/** One autopilot step: fly to the goal, scan in range, survey in range, fetch fuel when low. */
export function autopilot(state) {
  const ship = state.ship;
  const control = { tx: 0, ty: 0, scanPressed: false, surveyHeld: false, beacon: null };

  let goal = null;
  let hover = false;
  if (ship.fuel < 45) {
    let bestPod = null;
    let bestD = Infinity;
    for (const pod of state.pods) {
      if (pod.taken) continue;
      const d = Math.hypot(ship.x - pod.x, ship.y - pod.y);
      if (d < bestD) { bestD = d; bestPod = pod; }
    }
    if (bestPod) goal = bestPod;
  }
  if (!goal) {
    // Anomalies are a detour, not a destination: only chase one while the tanks are
    // healthy and the clock is comfortable. Otherwise stick to the planets.
    const detour = ship.fuel > 55 && state.timeLeft > 50;
    const scanTarget = detour ? nearestTarget(state, (p) => !p.scanned) : nearest(state, (p) => !p.scanned);
    const surveyTarget = detour ? nearestTarget(state, (p) => p.scanned && !p.charted) : nearest(state, (p) => p.scanned && !p.charted);
    const surveyD = surveyTarget ? Math.hypot(ship.x - surveyTarget.x, ship.y - surveyTarget.y) - surveyTarget.radius : Infinity;
    const scanD = scanTarget ? Math.hypot(ship.x - scanTarget.x, ship.y - scanTarget.y) - scanTarget.radius : Infinity;
    if (surveyTarget && surveyD <= SURVEY_RANGE) {
      goal = surveyTarget;
      hover = true;
      control.surveyHeld = true;
    } else if (scanTarget && scanD < surveyD) {
      goal = scanTarget;
    } else if (surveyTarget) {
      goal = surveyTarget;
    } else {
      goal = nearest(state, () => true);
    }
    if (scanTarget && scanD <= SCAN_RANGE) control.scanPressed = true;
  }
  if (goal) {
    const dx = goal.x - ship.x;
    const dy = goal.y - ship.y;
    const dist = Math.hypot(dx, dy);
    const want = hover ? 0 : Math.min(300, Math.max(50, dist * 0.9));
    const dvx = (dist > 0.001 ? (dx / dist) * want : 0) - ship.vx;
    const dvy = (dist > 0.001 ? (dy / dist) * want : 0) - ship.vy;
    const mag = Math.hypot(dvx, dvy);
    if (mag > 1) {
      control.tx = dvx / mag;
      control.ty = dvy / mag;
    } else {
      control.tx = dvx;
      control.ty = dvy;
    }
  }
  // Asteroids do not avoid the ship, so the pilot must: a hard dodge straight away from
  // any rock about to hit (judged on its predicted position), and a softer push at range.
  // A human dodges; the pilot must too.
  let dodge = false;
  for (const a of state.asteroids) {
    const px = a.x + a.vx * 0.9;
    const py = a.y + a.vy * 0.9;
    const dx = ship.x - px;
    const dy = ship.y - py;
    const d = Math.hypot(dx, dy);
    if (d < a.radius + 74 && d > 0.001) {
      control.tx = dx / d;
      control.ty = dy / d;
      dodge = true;
    } else if (!dodge && d < a.radius + 174 && d > 0.001) {
      const w = ((a.radius + 174 - d) / (a.radius + 174)) * 2.2;
      control.tx += (dx / d) * w;
      control.ty += (dy / d) * w;
    }
  }
  if (!dodge) {
    const cmag = Math.hypot(control.tx, control.ty);
    if (cmag > 1) {
      control.tx /= cmag;
      control.ty /= cmag;
    }
  }
  // Solar storms burn fuel: slide around them instead of flying through. The push is
  // radial plus a tangential slide, signed so it keeps progress toward the goal — a
  // head-on radial push alone would stall the pilot against a storm edge.
  for (const s of state.storms) {
    const dx = ship.x - s.x;
    const dy = ship.y - s.y;
    const dist = Math.hypot(dx, dy);
    const edge = dist - s.r;
    if (dist > 0.001 && edge < 260) {
      const nx = dx / dist;
      const ny = dy / dist;
      if (edge < 0) {
        // Inside a storm: get out, straight away from its centre.
        control.tx = nx;
        control.ty = ny;
        dodge = true;
      } else {
        const w = ((260 - edge) / 260) * 2.4;
        control.tx += nx * w;
        control.ty += ny * w;
        let gx = 0;
        let gy = 0;
        if (goal) { gx = goal.x - ship.x; gy = goal.y - ship.y; }
        const tx2 = -ny;
        const ty2 = nx;
        const sign = (tx2 * gx + ty2 * gy) >= 0 ? 1 : -1;
        control.tx += tx2 * sign * w * 0.9;
        control.ty += ty2 * sign * w * 0.9;
      }
    }
  }
  return control;
}

/**
 * Set `world` to the named scene and return the screen to draw over it and the best score
 * to show. cover: play until the Brume scan lands, then settle. scan: play until the first
 * scan lands. survey: play until the first survey completes. end: play until the mission ends.
 */
export function stageShot(name, world, particles) {
  world.reset();
  const state = world.state;
  // One simulation step: advance the world and let particles live and die, so the frame
  // shows a real moment (a thruster trail fades) instead of 24 s of frozen exhaust.
  function sim(dt) {
    const events = world.step(dt, autopilot(state), particles);
    particles.step(dt);
    return events;
  }
  if (name === 'scan') {
    for (let i = 0; i < 240 / SAMPLE; i += 1) {
      const events = sim(SAMPLE);
      // Stop the moment a scan lands, while its popup card is still on screen.
      if (state.scanPopup || events & EVENT_OVER) break;
    }
    return { screen: SCREEN_PLAY, best: state.score };
  }
  if (name === 'survey') {
    for (let i = 0; i < 600 / SAMPLE; i += 1) {
      const before = state.score;
      const events = sim(SAMPLE);
      if (state.score > before || events & EVENT_OVER) break;
    }
    // One more second so the survey burst and log settle into the frame.
    for (let i = 0; i < 1 / SAMPLE; i += 1) sim(SAMPLE);
    return { screen: SCREEN_PLAY, best: state.score };
  }
  if (name === 'end') {
    for (let i = 0; i < 200 / SAMPLE; i += 1) {
      const events = sim(SAMPLE);
      if (events & EVENT_OVER) break;
    }
    return { screen: SCREEN_OVER, best: state.score };
  }
  // cover: play until Brume is surveyed, then let the frame settle for 0.35 s, so the
  // cover shows the ringed gas giant, the ship at its edge, and the NEW WORLD REVEALED
  // banner landing — the game's most dramatic moment. (Brume's survey reveals Sable,
  // so the banner up is the reveal one.)
  for (let i = 0; i < 200 / SAMPLE; i += 1) {
    const events = sim(SAMPLE);
    const brume = state.planets.find((p) => p.name === 'Brume');
    if ((brume && brume.charted) || events & EVENT_OVER) {
      for (let j = 0; j < 0.35 / SAMPLE; j += 1) sim(SAMPLE);
      break;
    }
  }
  return { screen: SCREEN_PLAY, best: state.score };
}

export const SHOT_NAMES = ['cover', 'scan', 'survey', 'end'];
export { OVER_DONE };
