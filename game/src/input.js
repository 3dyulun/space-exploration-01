// Keyboard and pointer input. Held keys give a thrust direction; one-shot presses (scan,
// survey is held, confirm, pause) are queued as bit flags and taken once by the loop, so a
// press between two frames is never lost and never counted twice. A mouse click sets a
// navigation beacon the ship flies to; clicking a planet in scan range scans it instead.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_SCAN = 4;

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const SCAN = new Set(['KeyQ']);
const SURVEY = new Set(['KeyE']);

export function createInput(target, onBeacon) {
  let left = false;
  let right = false;
  let up = false;
  let down = false;
  let surveyHeld = false;
  let actions = 0;

  window.addEventListener('keydown', (event) => {
    if (LEFT.has(event.code)) left = true;
    else if (RIGHT.has(event.code)) right = true;
    else if (UP.has(event.code)) up = true;
    else if (DOWN.has(event.code)) down = true;
    else if (SURVEY.has(event.code)) surveyHeld = true;
    else if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (SCAN.has(event.code)) {
      if (!event.repeat) actions |= ACTION_SCAN;
    } else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (LEFT.has(event.code)) left = false;
    else if (RIGHT.has(event.code)) right = false;
    else if (UP.has(event.code)) up = false;
    else if (DOWN.has(event.code)) down = false;
    else if (SURVEY.has(event.code)) surveyHeld = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    left = false; right = false; up = false; down = false; surveyHeld = false;
  });
  target.addEventListener('pointerdown', (event) => {
    const rect = target.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    if (onBeacon) onBeacon(x, y, event);
    else actions |= ACTION_CONFIRM;
  });

  return {
    /** Thrust direction, each axis -1..1 (0 when neither or both). */
    thrust() {
      return { tx: (right ? 1 : 0) - (left ? 1 : 0), ty: (down ? 1 : 0) - (up ? 1 : 0) };
    },
    surveyHeld() {
      return surveyHeld;
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
