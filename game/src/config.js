// Every tuning number, colour and planet in one place. The view is a fixed 1280x720 logical
// area; the renderer scales it to the window. The map is bigger than the view and the camera
// follows the ship, so no rule below depends on the screen size.

export const VIEW = { width: 1280, height: 720 };
export const MAP = { width: 3400, height: 2400 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Seconds on the mission clock. When it hits zero the run ends. v2: tightened from 150. */
export const MISSION_TIME = 120;

export const SHIP = {
  radius: 14,
  accel: 480,
  maxSpeed: 340,
  damp: 0.55,
  fuelMax: 100,
  /** Fuel burned per second of full thrust. v2: raised from 2.4; the autopilot now wins
      every seed by ~35 s with fuel ~20 left, and strands at 4.0, so 3.3 is the tightest
      winnable drain. */
  fuelDrain: 3.3,
  hullMax: 3,
};

export const SCAN_RANGE = 430;
export const SURVEY_RANGE = 95;
export const SURVEY_TIME = 1.5;
export const POD_FUEL = 30;
export const POD_RADIUS = 16;
export const ASTEROID_COUNT = 10;

/**
 * Solar storms: hazard discs on the chart. Inside one, fuel burns STORM_DRAIN per
 * second on top of thrust — a shortcut through a storm is fast but thirsty, so a route
 * becomes a decision instead of a straight line. They never cover a planet, pod or
 * anomaly, and the autopilot slides around them rather than through them.
 */
export const STORM_DRAIN = 3;
export const STORMS = [
  { name: 'Ember Storm', x: 1400, y: 1000, r: 170 },
  { name: 'Vela Storm', x: 2400, y: 700, r: 150 },
];

export const RANKS = [
  { min: 1400, name: 'Master of the Verge' },
  { min: 900, name: 'Cartographer' },
  { min: 500, name: 'Surveyor' },
  { min: 0, name: 'Cadet' },
];

/**
 * The Ember Comet: one bright comet sweeping diagonally across the Verge. It is a
 * moving bonus target, not a world: scan it, then survey it before it leaves the chart.
 * Chasing it costs fuel and time, ignoring it costs 100 survey value — a route decision
 * the autopilot never takes (it is not a planet or an anomaly), so the mission stays
 * winnable exactly as before. It drifts from the top-left and leaves at the bottom-right.
 */
export const COMET = {
  name: 'Ember Comet', type: 'Comet', value: 100, fuelBonus: 10,
  x: 500, y: 250, vx: 60, vy: 30, radius: 26,
  base: '#e0f2fe', deep: '#0c4a6e', accent: '#a5f3fc',
};

/**
 * The chart. `revealedBy` names the planet whose survey unveils a hidden world; a hidden
 * planet does not exist on the map until then. `fuelBonus` is extra fuel a survey grants.
 */
export const PLANETS = [
  { name: 'Thale', type: 'Ocean world', x: 800, y: 700, radius: 46, value: 120, base: '#1f7fd0', deep: '#0a3a6b', accent: '#7fd4ff', ring: false },
  { name: 'Keth', type: 'Desert world', x: 1250, y: 1550, radius: 40, value: 90, base: '#d08a2e', deep: '#7a4a12', accent: '#ffd28a', ring: false },
  { name: 'Brume', type: 'Gas giant', x: 1700, y: 800, radius: 78, value: 150, base: '#c98a5a', deep: '#7a4a2e', accent: '#ffe0b3', ring: true, fuelBonus: 40, reveals: 'Sable' },
  { name: 'Ivo', type: 'Ice world', x: 2100, y: 1700, radius: 44, value: 110, base: '#bfe6f2', deep: '#5d93a8', accent: '#ffffff', ring: false },
  { name: 'Pyra', type: 'Volcanic world', x: 2600, y: 900, radius: 52, value: 200, base: '#e04a2a', deep: '#6b1508', accent: '#ffb347', ring: false },
  { name: 'Viren', type: 'Jungle world', x: 2950, y: 1600, radius: 48, value: 160, base: '#3fae62', deep: '#14532b', accent: '#a7f3c0', ring: false },
  { name: 'Cinder', type: 'Barren rock', x: 700, y: 1950, radius: 36, value: 60, base: '#9aa0a8', deep: '#4a4f57', accent: '#d7dce2', ring: false },
  { name: 'Relic', type: 'Ruin world', x: 2350, y: 400, radius: 42, value: 350, base: '#8b5cf6', deep: '#3b1d7a', accent: '#d6b8ff', ring: false, reveals: 'Hollow' },
  { name: 'Hollow', type: 'Hollow world', x: 3150, y: 350, radius: 46, value: 400, base: '#3a3f6b', deep: '#141630', accent: '#9aa8ff', ring: true, hidden: true },
  { name: 'Sable', type: 'Dark world', x: 500, y: 350, radius: 40, value: 250, base: '#2e2a3a', deep: '#100e18', accent: '#c9b8ff', ring: false, hidden: true },
];

export const PODS = [
  { x: 1050, y: 1050 },
  { x: 1900, y: 1250 },
  { x: 2400, y: 1300 },
  { x: 2900, y: 1150 },
  { x: 1500, y: 2100 },
];

/**
 * Anomaly sites: derelict wrecks and caches off the main planet route. They are surveyed
 * with the same scan-then-survey verbs as planets, but they are a detour, not a destination:
 * each one pays salvage value plus a little fuel, and none counts toward charting all ten
 * worlds. The autopilot only detours for one while the tanks are healthy.
 */
export const ANOMALY_RADIUS = 20;
export const ANOMALIES = [
  { name: 'Halcyon Wreck', x: 1200, y: 500, value: 80, fuelBonus: 15, base: '#7c3aed', deep: '#2e1065', accent: '#c084fc' },
  { name: 'Signal Cache', x: 2700, y: 1300, value: 80, fuelBonus: 15, base: '#0ea5e9', deep: '#0c4a6e', accent: '#7dd3fc' },
  { name: 'Derelict Ark', x: 950, y: 1750, value: 80, fuelBonus: 15, base: '#f59e0b', deep: '#78350f', accent: '#fcd34d' },
];

export const PALETTE = {
  space: '#04060f',
  panel: 'rgba(6, 12, 26, 0.86)',
  panelEdge: 'rgba(127, 212, 255, 0.35)',
  text: '#eef4ff',
  muted: '#93a4c4',
  amber: '#ffc857',
  cyan: '#37e0c8',
  danger: '#ff5d47',
  good: '#7dff9e',
  ship: '#eaf6ff',
  shipAccent: '#ffb347',
  beacon: '#ffd21f',
  anomaly: '#c084fc',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'lumen-drift.best';

/** How many falling things can exist at once; the pool is allocated once, at boot. */
export const POOL_SIZE = 160;
