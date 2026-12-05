// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The
// game moves between four screens: title, play, paused and game over. Clicking a planet in
// scan range scans it; clicking anywhere else sets a navigation beacon the ship flies to.
//
// ?seed=N fixes the chart. ?shot=cover|scan|survey|end (with &seed=N) stages that scene
// instead of running the loop, paints it twice and sets window.__shotReady for a screenshot.
import { BEST_KEY, SCAN_RANGE, STEP } from './config.js';
import { createRandom } from './random.js';
import { createParticles } from './particles.js';
import { createWorld, EVENT_COLLECT, EVENT_FUEL, EVENT_HIT, EVENT_OVER, EVENT_REVEAL, EVENT_SCAN, EVENT_SURVEY } from './world.js';
import { ACTION_CONFIRM, ACTION_PAUSE, ACTION_SCAN, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const particles = createParticles(400);
const renderer = createRenderer(canvas);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world, particles);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best, performance.now() / 1000, particles, world.rankName());
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let scanQueued = false;
  let beacon = null;

  const input = createInput(canvas, (nx, ny) => {
    audio.unlock();
    if (screen === SCREEN_TITLE || screen === SCREEN_OVER) {
      startGame();
      return;
    }
    if (screen !== SCREEN_PLAY) return;
    const point = renderer.screenToWorld(world.state, nx, ny);
    // Clicking a planet in scan range scans it; anywhere else sets a course.
    let clicked = null;
    let clickedD = Infinity;
    for (const p of world.state.planets) {
      if (!p.present || p.scanned) continue;
      const d = Math.hypot(point.x - p.x, point.y - p.y) - p.radius;
      if (d < clickedD) { clickedD = d; clicked = p; }
    }
    const ship = world.state.ship;
    const shipD = clicked ? Math.hypot(ship.x - clicked.x, ship.y - clicked.y) - clicked.radius : Infinity;
    if (clicked && shipD <= SCAN_RANGE && clickedD < 40) {
      scanQueued = true;
    } else {
      beacon = point;
    }
  });

  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyM') audio.setMuted(!audio.isMuted());
  });

  // Screen readers (and anyone watching the page's text) hear the screen changes and each hit.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    audio.unlock();
    world.reset();
    beacon = null;
    scanQueued = false;
    accumulator = 0;
    screen = SCREEN_PLAY;
    announce('Playing. Survey the Ember Verge before the clock runs out.');
  }

  function endGame() {
    screen = SCREEN_OVER;
    if (world.state.score > best) {
      best = world.state.score;
      saveBest(best);
    }
    audio.over();
    announce(`Mission over. Survey value ${world.state.score}. Best ${best}.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) startGame();
    else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
    }
    if (actions & ACTION_SCAN && screen === SCREEN_PLAY) scanQueued = true;
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      // The title screen is a slow camera pan over the untouched chart, not a live run:
      // the clock must not expire and asteroids must not hit the ship before launch.
      return;
    }
    const thrust = input.thrust();
    const control = {
      tx: thrust.tx,
      ty: thrust.ty,
      scanPressed: scanQueued,
      surveyHeld: input.surveyHeld(),
      beacon,
    };
    scanQueued = false;
    const events = world.step(STEP, control, particles);
    if (events & EVENT_SCAN) audio.scan();
    if (events & EVENT_SURVEY) audio.survey();
    if (events & EVENT_COLLECT) audio.collect();
    if (events & EVENT_HIT) audio.hit();
    if (events & EVENT_REVEAL) audio.reveal();
    if (events & EVENT_FUEL) audio.collect();
    if (events & EVENT_OVER) endGame();
    audio.setThrust(world.state.ship.thrusting && screen === SCREEN_PLAY);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    particles.step(STEP);
    renderer.draw(world.state, screen, best, now / 1000, particles, world.rankName());
  }

  // Leaving the tab pauses a running game rather than letting the clock run unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Lumen Drift. Press Space or click to launch.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
