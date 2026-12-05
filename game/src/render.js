// All drawing: the parallax starfield and nebula, the procedurally painted planets, the ship
// and its particles, and every screen (title, play, paused, over) plus the HUD — fuel, hull,
// clock, score, discovery log and minimap. The renderer never touches the rules; it reads the
// world state and paints what is there. The view is a fixed 1280x720 logical area scaled to
// the window, so the game looks the same at any size.

import { MAP, PALETTE, POD_RADIUS, SHIP, VIEW } from './config.js';
import { KIND_GLOW, KIND_RING, KIND_SPARK } from './particles.js';

export const SCREEN_TITLE = 0;
export const SCREEN_PLAY = 1;
export const SCREEN_PAUSED = 2;
export const SCREEN_OVER = 3;

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;

  // The nebula, painted once into an offscreen canvas: violet, teal and ember clouds.
  const nebula = document.createElement('canvas');
  nebula.width = 1600;
  nebula.height = 1200;
  {
    const n = nebula.getContext('2d');
    n.fillStyle = '#04060f';
    n.fillRect(0, 0, 1600, 1200);
    const clouds = [
      [300, 280, 520, 'rgba(124, 58, 237, 0.30)'],
      [1150, 220, 460, 'rgba(13, 148, 136, 0.26)'],
      [900, 900, 560, 'rgba(234, 88, 12, 0.20)'],
      [1500, 850, 420, 'rgba(59, 130, 246, 0.22)'],
      [650, 1050, 380, 'rgba(219, 39, 119, 0.18)'],
      [200, 700, 300, 'rgba(56, 189, 248, 0.14)'],
    ];
    for (const [x, y, r, c] of clouds) {
      const g = n.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, c);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      n.fillStyle = g;
      n.fillRect(x - r, y - r, r * 2, r * 2);
    }
    let s = 1234567;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 260; i += 1) {
      n.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.5})`;
      n.beginPath();
      n.arc(rnd() * 1600, rnd() * 1200, 0.4 + rnd() * 1.3, 0, Math.PI * 2);
      n.fill();
    }
  }

  // Three parallax star layers, fixed in map space.
  const starLayers = [];
  {
    let s = 987654;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let layer = 0; layer < 3; layer += 1) {
      const stars = [];
      const count = 110 - layer * 25;
      for (let i = 0; i < count; i += 1) {
        stars.push({ x: rnd() * MAP.width, y: rnd() * MAP.height, r: 0.6 + rnd() * (1.6 - layer * 0.4), tw: rnd() * Math.PI * 2 });
      }
      starLayers.push({ factor: 0.25 + layer * 0.35, stars });
    }
  }

  // Per-planet decoration, computed once from the planet's name: crater and band placement.
  function decorate(p) {
    const h = hashStr(p.name);
    const spots = [];
    const n = p.type === 'Gas giant' ? 0 : 5 + Math.floor(h * 6);
    for (let i = 0; i < n; i += 1) {
      const a = h * 97 + i * 2.399;
      const d = (h * 53 + i * 0.37) % 0.62;
      spots.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: 0.06 + ((h * 31 + i * 0.13) % 0.12) });
    }
    const bands = [];
    if (p.type === 'Gas giant') {
      for (let i = 0; i < 6; i += 1) bands.push({ y: -0.8 + i * 0.32, h: 0.1 + ((h * 17 + i * 0.29) % 0.12), c: i % 2 ? p.deep : p.accent });
    }
    return { spots, bands };
  }

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    scale = Math.min(w / VIEW.width, h / VIEW.height);
    offsetX = (w - VIEW.width * scale) / 2;
    offsetY = (h - VIEW.height * scale) / 2;
  }
  resize();
  window.addEventListener('resize', resize);

  function camera(state, now, screen) {
    if ((screen === undefined ? state.screen : screen) === SCREEN_TITLE) {
      return {
        x: (Math.sin(now * 0.02) * 0.5 + 0.5) * (MAP.width - VIEW.width),
        y: (Math.cos(now * 0.013) * 0.5 + 0.5) * (MAP.height - VIEW.height),
      };
    }
    const ship = state.ship;
    const lookX = ship.x + ship.vx * 0.18;
    const lookY = ship.y + ship.vy * 0.18;
    return {
      x: Math.min(MAP.width - VIEW.width, Math.max(0, lookX - VIEW.width / 2)),
      y: Math.min(MAP.height - VIEW.height, Math.max(0, lookY - VIEW.height / 2)),
    };
  }

  function drawBackground(cam, now) {
    ctx.fillStyle = PALETTE.space;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    // Nebula drifts a touch against the camera.
    const nx = -((cam.x * 0.06) % 320);
    const ny = -((cam.y * 0.06) % 240);
    ctx.drawImage(nebula, nx - 160, ny - 120, 1600, 1200);
    for (const layer of starLayers) {
      for (let i = 0; i < layer.stars.length; i += 1) {
        const s = layer.stars[i];
        let x = (s.x - cam.x * layer.factor) % VIEW.width;
        let y = (s.y - cam.y * layer.factor) % VIEW.height;
        if (x < 0) x += VIEW.width;
        if (y < 0) y += VIEW.height;
        const tw = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(now * 1.6 + s.tw));
        ctx.globalAlpha = tw * (1 - layer.factor * 0.45);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(x, y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawPlanet(p, now) {
    if (!p.present) return;
    const g = ctx.createRadialGradient(p.x - p.radius * 0.35, p.y - p.radius * 0.35, p.radius * 0.1, p.x, p.y, p.radius);
    g.addColorStop(0, p.base);
    g.addColorStop(1, p.deep);
    // Atmosphere glow.
    const glow = ctx.createRadialGradient(p.x, p.y, p.radius * 0.7, p.x, p.y, p.radius * 1.45);
    glow.addColorStop(0, p.accent + '44');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius * 1.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fill();
    // Terminator: the night side.
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(2,4,12,0.42)';
    ctx.beginPath();
    ctx.arc(p.x + p.radius * 0.55, p.y + p.radius * 0.3, p.radius * 0.95, 0, Math.PI * 2);
    ctx.fill();
    const deco = decorate(p);
    if (p.type === 'Gas giant') {
      for (const b of deco.bands) {
        ctx.fillStyle = b.c + '55';
        ctx.fillRect(p.x - p.radius, p.y + b.y * p.radius, p.radius * 2, b.h * p.radius);
      }
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (const s of deco.spots) {
        ctx.beginPath();
        ctx.arc(p.x + s.x * p.radius, p.y + s.y * p.radius, s.r * p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (p.type === 'Volcanic world') {
      ctx.fillStyle = '#ffb347';
      ctx.globalAlpha = 0.5 + 0.4 * Math.sin(now * 3 + p.x);
      for (const s of deco.spots.slice(0, 3)) {
        ctx.beginPath();
        ctx.arc(p.x + s.x * p.radius, p.y + s.y * p.radius, s.r * p.radius * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    if (p.ring) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(-0.35);
      ctx.strokeStyle = p.accent + 'aa';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.radius * 1.65, p.radius * 0.42, 0, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
      ctx.strokeStyle = p.accent + '55';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.radius * 1.8, p.radius * 0.48, 0, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.restore();
    }
    // Label: name, and status (scanned value / charted tick / unknown).
    ctx.textAlign = 'center';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillStyle = p.charted ? PALETTE.good : '#ffffff';
    ctx.fillText(p.name.toUpperCase(), p.x, p.y - p.radius - 26);
    ctx.font = '700 12px system-ui, sans-serif';
    if (p.charted) {
      ctx.fillStyle = PALETTE.good;
      ctx.fillText('✓ CHARTED', p.x, p.y - p.radius - 10);
    } else if (p.scanned) {
      ctx.fillStyle = PALETTE.amber;
      ctx.fillText(`VALUE ${p.value}`, p.x, p.y - p.radius - 10);
    } else {
      ctx.fillStyle = PALETTE.muted;
      ctx.fillText('? UNSCANNED', p.x, p.y - p.radius - 10);
    }
  }

  function drawShip(ship, now) {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);
    if (ship.invuln > 0 && Math.floor(now * 10) % 2 === 0) ctx.globalAlpha = 0.35;
    // Engine glow.
    if (ship.thrusting) {
      const fl = 16 + Math.sin(now * 40) * 5;
      const fg = ctx.createRadialGradient(-SHIP.radius, 0, 0, -SHIP.radius, 0, fl + 10);
      fg.addColorStop(0, 'rgba(255, 178, 71, 0.9)');
      fg.addColorStop(1, 'rgba(255, 122, 26, 0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(-SHIP.radius + 2, -6);
      ctx.lineTo(-SHIP.radius - fl, 0);
      ctx.lineTo(-SHIP.radius + 2, 6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = PALETTE.ship;
    ctx.strokeStyle = '#8fb8d8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(SHIP.radius + 6, 0);
    ctx.lineTo(-SHIP.radius, -10);
    ctx.lineTo(-SHIP.radius + 5, 0);
    ctx.lineTo(-SHIP.radius, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PALETTE.shipAccent;
    ctx.beginPath();
    ctx.arc(2, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawParticles(particles, cam) {
    for (const p of particles.pool) {
      if (!p.active) continue;
      const a = p.life / p.maxLife;
      if (p.kind === KIND_SPARK) {
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * a + 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === KIND_RING) {
        const prog = 1 - a;
        ctx.globalAlpha = a * 0.9;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 12 + prog * 260, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === KIND_GLOW) {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
        g.addColorStop(0, p.color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = a * 0.7;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function panel(x, y, w, h) {
    ctx.fillStyle = PALETTE.panel;
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawHud(state, now) {
    const ship = state.ship;
    // Top-left: fuel, hull, clock.
    panel(16, 14, 300, 92);
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText('FUEL', 30, 36);
    const fw = 190;
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(ctx, 76, 24, fw, 14, 7);
    ctx.fill();
    const frac = ship.fuel / 100;
    ctx.fillStyle = frac > 0.5 ? PALETTE.cyan : frac > 0.2 ? PALETTE.amber : PALETTE.danger;
    if (frac > 0.01) {
      roundRect(ctx, 76, 24, Math.max(10, fw * frac), 14, 7);
      ctx.fill();
    }
    ctx.fillStyle = PALETTE.text;
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(`${Math.ceil(ship.fuel)}`, 272, 37);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText('HULL', 30, 62);
    for (let i = 0; i < 3; i += 1) {
      ctx.fillStyle = i < ship.hull ? PALETTE.good : 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.moveTo(82 + i * 22, 54);
      ctx.lineTo(90 + i * 22, 66);
      ctx.lineTo(74 + i * 22, 66);
      ctx.closePath();
      ctx.fill();
    }
    const t = Math.max(0, Math.ceil(state.timeLeft));
    const mm = String(Math.floor(t / 60)).padStart(2, '0');
    const ss = String(t % 60).padStart(2, '0');
    ctx.fillStyle = t <= 30 ? PALETTE.danger : PALETTE.text;
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText(`T-${mm}:${ss}`, 30, 96);

    // Top-right: score and charted count.
    panel(VIEW.width - 316, 14, 300, 92);
    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText('SURVEY VALUE', VIEW.width - 30, 36);
    ctx.fillStyle = PALETTE.amber;
    ctx.font = '900 30px system-ui, sans-serif';
    ctx.fillText(String(state.score), VIEW.width - 30, 68);
    ctx.fillStyle = PALETTE.text;
    ctx.font = '700 15px system-ui, sans-serif';
    const total = state.planets.filter((p) => p.present).length;
    const done = state.planets.filter((p) => p.present && p.charted).length;
    ctx.fillText(`CHARTED ${done}/${total}`, VIEW.width - 30, 96);

    // Right: discovery log.
    const logX = VIEW.width - 316;
    const logY = 118;
    const logW = 300;
    const shown = state.log.slice(-5);
    const logH = 34 + shown.length * 24;
    panel(logX, logY, logW, logH);
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText('DISCOVERY LOG', logX + 14, logY + 22);
    ctx.font = '500 13px system-ui, sans-serif';
    shown.forEach((entry, i) => {
      const y = logY + 44 + i * 24;
      ctx.fillStyle = entry.kind === 'good' ? PALETTE.good : entry.kind === 'bad' ? PALETTE.danger : PALETTE.cyan;
      ctx.fillRect(logX + 14, y - 9, 3, 12);
      ctx.fillStyle = PALETTE.text;
      const text = entry.text.length > 40 ? entry.text.slice(0, 40) + '…' : entry.text;
      ctx.fillText(text, logX + 24, y);
    });

    // Bottom-left: controls hint.
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(238, 244, 255, 0.75)';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('WASD / ARROWS thrust   •   CLICK set course   •   Q scan   •   E survey   •   P pause   •   M mute', 16, VIEW.height - 16);

    drawMinimap(state);
  }

  function drawMinimap(state) {
    const w = 176;
    const h = 124;
    const x = VIEW.width - w - 16;
    const y = VIEW.height - h - 40;
    // Solid backing first: a world label drifting underneath must never show through.
    ctx.fillStyle = 'rgba(4, 6, 15, 0.94)';
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
    panel(x, y, w, h);
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.fillText('STAR CHART', x + 10, y + 16);
    const sx = (w - 20) / MAP.width;
    const sy = (h - 30) / MAP.height;
    const ox = x + 10;
    const oy = y + 22;
    for (const p of state.planets) {
      if (!p.present) continue;
      ctx.fillStyle = p.charted ? PALETTE.good : p.scanned ? PALETTE.amber : p.accent;
      ctx.beginPath();
      ctx.arc(ox + p.x * sx, oy + p.y * sy, p.charted ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const pod of state.pods) {
      if (pod.taken) continue;
      ctx.fillStyle = PALETTE.cyan;
      ctx.fillRect(ox + pod.x * sx - 1.5, oy + pod.y * sy - 1.5, 3, 3);
    }
    const ship = state.ship;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ox + ship.x * sx, oy + ship.y * sy, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox + 0, oy + 0, MAP.width * sx, MAP.height * sy);
  }

  function drawScanPopup(state) {
    const popup = state.scanPopup;
    if (!popup) return;
    const p = popup.planet;
    const cam = camera(state, 0, SCREEN_PLAY);
    const sx = p.x - cam.x;
    const sy = p.y - cam.y;
    const w = 250;
    const h = 84;
    let x = Math.min(VIEW.width - w - 16, Math.max(16, sx - w / 2));
    let y = Math.min(VIEW.height - h - 120, Math.max(120, sy - p.radius - h - 14));
    panel(x, y, w, h);
    ctx.textAlign = 'left';
    ctx.fillStyle = p.accent;
    ctx.font = '900 16px system-ui, sans-serif';
    ctx.fillText(p.name.toUpperCase(), x + 14, y + 24);
    ctx.fillStyle = PALETTE.text;
    ctx.font = '500 13px system-ui, sans-serif';
    ctx.fillText(`${p.type}  •  survey value ${p.value}`, x + 14, y + 46);
    ctx.fillStyle = PALETTE.amber;
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(p.fuelBonus > 0 ? `Hold E to survey — scoops +${p.fuelBonus} fuel` : 'Hold E to survey this world', x + 14, y + 68);
  }

  function drawSurvey(state, now) {
    const s = state.survey;
    if (!s) return;
    const p = s.planet;
    const cam = camera(state, 0, SCREEN_PLAY);
    const sx = p.x - cam.x;
    const sy = p.y - cam.y;
    ctx.save();
    ctx.strokeStyle = PALETTE.cyan;
    ctx.globalAlpha = 0.6 + 0.3 * Math.sin(now * 6);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, p.radius + 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.progress);
    ctx.stroke();
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.cyan;
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('SURVEYING…', sx, sy + p.radius + 30);
  }

  function drawBeacon(state) {
    const b = state.beacon;
    if (!b) return;
    const cam = camera(state, 0, SCREEN_PLAY);
    const sx = b.x - cam.x;
    const sy = b.y - cam.y;
    if (sx < -20 || sx > VIEW.width + 20 || sy < -20 || sy > VIEW.height + 20) return;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = PALETTE.beacon;
    ctx.lineWidth = 2;
    ctx.strokeRect(-7, -7, 14, 14);
    ctx.restore();
  }

  function drawTitle(state, best, now) {
    const cam = camera(state, now, SCREEN_TITLE);
    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    for (const p of state.planets) drawPlanet(p, now);
    ctx.restore();
    ctx.fillStyle = 'rgba(3, 5, 14, 0.45)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.amber;
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText('S S   L U M E N   •   D E E P   F I E L D   S U R V E Y', VIEW.width / 2, 168);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 96px system-ui, sans-serif';
    ctx.fillText('LUMEN DRIFT', VIEW.width / 2, 268);
    ctx.fillStyle = PALETTE.cyan;
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillText('Chart the Ember Verge before the clock runs out.', VIEW.width / 2, 312);
    ctx.fillStyle = PALETTE.text;
    ctx.font = '500 17px system-ui, sans-serif';
    ctx.fillText('Thrust with WASD or arrows. Click to set a course.', VIEW.width / 2, 372);
    ctx.fillText('Q scans a nearby world. Hold E to survey it. Fuel pods and gas giants refuel you.', VIEW.width / 2, 400);
    ctx.fillText('Surveying a ruin world reveals hidden worlds. Chart them all to finish.', VIEW.width / 2, 428);
    if (best > 0) {
      ctx.fillStyle = PALETTE.amber;
      ctx.font = '700 17px system-ui, sans-serif';
      ctx.fillText(`BEST SURVEY  ${best}`, VIEW.width / 2, 470);
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 22px system-ui, sans-serif';
    const blink = 0.65 + 0.35 * Math.sin(now * 4);
    ctx.globalAlpha = blink;
    ctx.fillText('PRESS SPACE OR CLICK TO LAUNCH', VIEW.width / 2, 540);
    ctx.globalAlpha = 1;
  }

  function drawOver(state, best, now, rank) {
    ctx.fillStyle = 'rgba(3, 5, 14, 0.62)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const titles = {
      done: 'SURVEY COMPLETE',
      time: 'OUT OF TIME',
      fuel: 'STRANDED — OUT OF FUEL',
      hull: 'HULL LOST',
    };
    const subs = {
      done: 'Every world on the chart is surveyed. The Verge is yours.',
      time: 'The mission clock hit zero with worlds still uncharted.',
      fuel: 'The tanks ran dry far from home.',
      hull: 'Asteroids took the ship apart.',
    };
    ctx.textAlign = 'center';
    ctx.fillStyle = state.overReason === 'done' ? PALETTE.good : PALETTE.danger;
    ctx.font = '900 54px system-ui, sans-serif';
    ctx.fillText(titles[state.overReason] || 'MISSION OVER', VIEW.width / 2, 170);
    ctx.fillStyle = PALETTE.text;
    ctx.font = '500 18px system-ui, sans-serif';
    ctx.fillText(subs[state.overReason] || '', VIEW.width / 2, 206);
    panel(VIEW.width / 2 - 250, 240, 500, 210);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('FINAL SURVEY VALUE', VIEW.width / 2, 272);
    ctx.fillStyle = PALETTE.amber;
    ctx.font = '900 56px system-ui, sans-serif';
    ctx.fillText(String(state.score), VIEW.width / 2, 330);
    ctx.fillStyle = PALETTE.text;
    ctx.font = '700 17px system-ui, sans-serif';
    const done = state.planets.filter((p) => p.present && p.charted).length;
    const total = state.planets.filter((p) => p.present).length;
    ctx.fillText(`Charted ${done} of ${total} worlds` + (state.timeBonus > 0 ? `  •  time bonus +${state.timeBonus}` : ''), VIEW.width / 2, 368);
    ctx.fillStyle = PALETTE.cyan;
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText(`Rank: ${rank}`, VIEW.width / 2, 398);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText(`Best survey: ${Math.max(best, state.score)}`, VIEW.width / 2, 428);
    const blink = 0.65 + 0.35 * Math.sin(now * 4);
    ctx.globalAlpha = blink;
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 20px system-ui, sans-serif';
    ctx.fillText('PRESS SPACE TO FLY AGAIN', VIEW.width / 2, 510);
    ctx.globalAlpha = 1;
  }

  function draw(state, screen, best, now, particles, rank) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offsetX, dpr * offsetY);
    const cam = camera(state, now, screen);
    drawBackground(cam, now);
    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    for (const a of state.asteroids) {
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(a.rot);
      ctx.fillStyle = '#6b7280';
      ctx.strokeStyle = '#3f4450';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const ang = (i / 8) * Math.PI * 2;
        const rr = a.radius * (0.8 + 0.25 * Math.sin(i * 2.7 + a.radius));
        const px = Math.cos(ang) * rr;
        const py = Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    for (const pod of state.pods) {
      if (pod.taken) continue;
      const pulse = 0.6 + 0.4 * Math.sin(now * 3 + pod.x);
      ctx.globalAlpha = pulse;
      ctx.fillStyle = PALETTE.cyan;
      ctx.beginPath();
      ctx.arc(pod.x, pod.y, POD_RADIUS * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = PALETTE.cyan;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pod.x, pod.y, POD_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = PALETTE.cyan;
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('FUEL', pod.x, pod.y - POD_RADIUS - 6);
    }
    for (const p of state.planets) drawPlanet(p, now);
    if (particles) drawParticles(particles, cam);
    if (screen !== SCREEN_TITLE) drawShip(state.ship, now);
    ctx.restore();
    if (screen === SCREEN_TITLE) {
      drawTitle(state, best, now);
      return;
    }
    if (screen === SCREEN_PLAY) {
      drawBeacon(state);
      drawSurvey(state, now);
      drawScanPopup(state);
    }
    drawHud(state, now);
    if (screen === SCREEN_PAUSED) {
      ctx.fillStyle = 'rgba(3, 5, 14, 0.55)';
      ctx.fillRect(0, 0, VIEW.width, VIEW.height);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 54px system-ui, sans-serif';
      ctx.fillText('PAUSED', VIEW.width / 2, VIEW.height / 2 - 8);
      ctx.fillStyle = PALETTE.muted;
      ctx.font = '500 18px system-ui, sans-serif';
      ctx.fillText('Press P or Space to resume', VIEW.width / 2, VIEW.height / 2 + 30);
    }
    if (screen === SCREEN_OVER) drawOver(state, best, now, rank);
  }

  /** Convert a normalised click point (0..1 across the view) to map coordinates. */
  function screenToWorld(state, nx, ny) {
    const cam = camera(state, 0, SCREEN_PLAY);
    return { x: cam.x + nx * VIEW.width, y: cam.y + ny * VIEW.height };
  }

  return { draw, resize, screenToWorld };
}
