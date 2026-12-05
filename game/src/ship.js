// The survey ship: its state and its motion. Thrust is Newtonian-lite — acceleration with
// drag and a speed cap — so flying feels like drifting, not like sliding on rails. A click
// sets a navigation beacon and the ship steers itself there; manual thrust always wins over
// the beacon. Planets are solid: the ship slides around them, never through them.

import { MAP, SHIP } from './config.js';

export function createShip() {
  return {
    x: 300, y: 1200, vx: 0, vy: 0,
    angle: 0, fuel: SHIP.fuelMax, hull: SHIP.hullMax,
    invuln: 0, thrusting: false,
  };
}

/**
 * Steer one step. `control` carries the thrust direction (tx, ty, each -1..1) or a beacon
 * ({x, y}) to fly to. Returns the thrust actually applied, 0 when the ship is out of fuel.
 */
export function steerShip(ship, control, dt) {
  let tx = control.tx || 0;
  let ty = control.ty || 0;
  if ((tx === 0 && ty === 0) && control.beacon) {
    const dx = control.beacon.x - ship.x;
    const dy = control.beacon.y - ship.y;
    const d = Math.hypot(dx, dy);
    if (d > 24) {
      tx = dx / d;
      ty = dy / d;
    } else {
      control.beacon = null;
    }
  }
  const mag = Math.min(1, Math.hypot(tx, ty));
  ship.thrusting = false;
  if (mag > 0.05 && ship.fuel > 0) {
    const nx = tx / (Math.hypot(tx, ty) || 1);
    const ny = ty / (Math.hypot(tx, ty) || 1);
    ship.vx += nx * SHIP.accel * mag * dt;
    ship.vy += ny * SHIP.accel * mag * dt;
    ship.fuel = Math.max(0, ship.fuel - SHIP.fuelDrain * mag * dt);
    ship.angle = Math.atan2(ny, nx);
    ship.thrusting = true;
  }
  const damp = Math.max(0, 1 - SHIP.damp * dt);
  ship.vx *= damp;
  ship.vy *= damp;
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed > SHIP.maxSpeed) {
    ship.vx = (ship.vx / speed) * SHIP.maxSpeed;
    ship.vy = (ship.vy / speed) * SHIP.maxSpeed;
  }
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;
  ship.x = Math.min(MAP.width - SHIP.radius, Math.max(SHIP.radius, ship.x));
  ship.y = Math.min(MAP.height - SHIP.radius, Math.max(SHIP.radius, ship.y));
  if (ship.invuln > 0) ship.invuln = Math.max(0, ship.invuln - dt);
  return mag;
}

/** Push the ship out of any planet it overlaps and kill the inward velocity. */
export function collidePlanets(ship, planets) {
  for (let i = 0; i < planets.length; i += 1) {
    const p = planets[i];
    if (!p.present) continue;
    const dx = ship.x - p.x;
    const dy = ship.y - p.y;
    const d = Math.hypot(dx, dy);
    const min = p.radius + SHIP.radius;
    if (d < min && d > 0.001) {
      const nx = dx / d;
      const ny = dy / d;
      ship.x = p.x + nx * min;
      ship.y = p.y + ny * min;
      const inward = ship.vx * nx + ship.vy * ny;
      if (inward < 0) {
        ship.vx -= inward * nx * 1.4;
        ship.vy -= inward * ny * 1.4;
      }
    }
  }
}
