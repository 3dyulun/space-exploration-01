// One pool of short-lived particles (thruster flame, scan rings, survey sparks, pickups and
// explosions). No allocation after boot: dead slots are reused. A particle is a point with a
// velocity, a life, a size, a colour and a kind; the renderer draws each kind its own way.

export const KIND_SPARK = 0;
export const KIND_RING = 1;
export const KIND_GLOW = 2;

export function createParticles(capacity) {
  const pool = [];
  for (let i = 0; i < capacity; i += 1) {
    pool.push({ active: false, kind: KIND_SPARK, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 2, color: '#ffffff', drag: 0 });
  }

  function spawn(kind, x, y, vx, vy, life, size, color, drag) {
    for (let i = 0; i < pool.length; i += 1) {
      const p = pool[i];
      if (p.active) continue;
      p.active = true;
      p.kind = kind;
      p.x = x; p.y = y; p.vx = vx; p.vy = vy;
      p.life = life; p.maxLife = life;
      p.size = size; p.color = color; p.drag = drag || 0;
      return;
    }
  }

  /** Thruster exhaust: hot sparks behind the ship, in the direction opposite its thrust. */
  function thrust(x, y, angle, speed) {
    for (let n = 0; n < 5; n += 1) {
      const spread = (Math.random() - 0.5) * 0.7;
      const a = angle + Math.PI + spread;
      const v = speed * (0.5 + Math.random() * 0.7);
      spawn(KIND_SPARK, x, y, Math.cos(a) * v, Math.sin(a) * v, 0.3 + Math.random() * 0.3, 2 + Math.random() * 2.5, n === 0 ? '#ffd28a' : '#ff7a1a', 2);
    }
  }

  /** Two expanding scan rings, centred on the ship: a wide cyan sweep and a tighter white one. */
  function scanRing(x, y) {
    spawn(KIND_RING, x, y, 0, 0, 0.9, 260, '#37e0c8', 0);
    spawn(KIND_RING, x, y, 0, 0, 0.6, 150, '#ffffff', 0);
    spawn(KIND_GLOW, x, y, 0, 0, 0.5, 60, '#37e0c8', 0);
  }

  /** A burst of sparks at a survey, pickup or impact. */
  function burst(x, y, color, count, power) {
    for (let n = 0; n < count; n += 1) {
      const a = Math.random() * Math.PI * 2;
      const v = power * (0.3 + Math.random() * 0.7);
      spawn(KIND_SPARK, x, y, Math.cos(a) * v, Math.sin(a) * v, 0.4 + Math.random() * 0.5, 2 + Math.random() * 3, color, 1.5);
    }
  }

  /** A soft glow that fades in place (survey beam flare, planet reveal). */
  function glow(x, y, size, color, life) {
    spawn(KIND_GLOW, x, y, 0, 0, life, size, color, 0);
  }

  /** The shockwave ring a survey lands with: wide, slow, still on screen a second later. */
  function surveyRing(x, y, color) {
    spawn(KIND_RING, x, y, 0, 0, 1.6, 320, color, 0);
  }

  function step(dt) {
    for (let i = 0; i < pool.length; i += 1) {
      const p = pool[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.drag > 0) {
        const f = Math.max(0, 1 - p.drag * dt);
        p.vx *= f; p.vy *= f;
      }
    }
  }

  return { pool, spawn, thrust, scanRing, burst, glow, surveyRing, step };
}
