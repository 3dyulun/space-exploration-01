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
      // Ember glow behind the Brume region, and a violet cloud over the right side.
      [1050, 640, 480, 'rgba(234, 88, 12, 0.26)'],
      [1420, 420, 380, 'rgba(124, 58, 237, 0.26)'],
      [520, 430, 320, 'rgba(56, 189, 248, 0.18)'],
    ];
    for (const [x, y, r, c] of clouds) {
      const g = n.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, c);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      n.fillStyle = g;
      n.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // Two distant galaxies: faint spiral arms of dots.
    for (const [gx, gy, gr, tint] of [[420, 880, 46, 'rgba(147, 197, 253, 0.5)'], [1330, 1010, 38, 'rgba(252, 211, 77, 0.45)']]) {
      for (let i = 0; i < 42; i += 1) {
        const a = i * 0.55;
        const d = (i / 42) * gr;
        n.fillStyle = tint;
        n.beginPath();
        n.arc(gx + Math.cos(a) * d, gy + Math.sin(a) * d * 0.55, 1.1, 0, Math.PI * 2);
        n.fill();
      }
      n.fillStyle = 'rgba(255,255,255,0.7)';
      n.beginPath();
      n.arc(gx, gy, 2.2, 0, Math.PI * 2);
      n.fill();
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
        const tint = rnd();
        stars.push({
          x: rnd() * MAP.width, y: rnd() * MAP.height, r: 0.6 + rnd() * (1.6 - layer * 0.4), tw: rnd() * Math.PI * 2,
          color: tint < 0.68 ? '#ffffff' : tint < 0.84 ? '#9db8ff' : '#ffd28a',
          hero: i < 4 && layer < 2,
        });
      }
      starLayers.push({ factor: 0.25 + layer * 0.35, stars });
    }
  }

  // The camera of the play screen being drawn, so world labels can dodge the HUD panels
  // drawn over them. Null on the title screen, where no HUD is drawn.
  let playCam = null;

  // Screen-space rects that paint over the world on the play screen (HUD panels, minimap,
  // controls hint, scan popup, banner, storm warning): a label must clear all of them.
  // Rebuilt every play frame in draw(), before the world is painted.
  let occluders = [];

  // The scan popup's screen rect, or null when no popup is up. drawScanPopup paints this
  // same rect, so labels dodge the card they would otherwise hide behind.
  function scanPopupRect(state) {
    const popup = state.scanPopup;
    if (!popup) return null;
    const p = popup.planet;
    const cam = camera(state, 0, SCREEN_PLAY);
    const sx = p.x - cam.x;
    const sy = p.y - cam.y;
    const w = 250;
    const h = 84;
    const x = Math.min(VIEW.width - w - 16, Math.max(16, sx - w / 2));
    const y = Math.min(VIEW.height - h - 120, Math.max(120, sy - p.radius - h - 14));
    return [x, y, w, h];
  }

  /**
   * Where a world label goes. `wx, wy` is the body centre in map space, `halfW` half the
   * label's width in pixels, `radius` the body radius. The label is two lines (name, then
   * status), so its rect is 34 px tall. Above the body first, below it second; if both
   * hit a panel, the label slides sideways toward the view centre until it clears, so no
   * label is ever clipped by a HUD panel. Returns {x, y} in map space for the name line.
   */
  function labelSpot(wx, wy, halfW, radius) {
    if (!playCam) return { x: wx, y: wy - radius - 26 };
    // A body whose disc does not touch the view gets no label at all: a clamped-in
    // label for an off-screen world only collides with the labels of worlds in view.
    const bx = wx - playCam.x;
    const by = wy - playCam.y;
    if (bx + radius < 0 || bx - radius > VIEW.width || by + radius < 0 || by - radius > VIEW.height) return null;
    // Clamp into the view first, so the position tested is the position drawn: a label
    // whose body sits at the view edge must not hang half off-screen. The rect is 34 px
    // tall around the name baseline (15 above, 19 below), so a spot only counts when its
    // whole rect is inside the view — a body at the top edge takes the spot below it.
    const sx = Math.min(VIEW.width - halfW - 8, Math.max(halfW + 8, wx - playCam.x));
    const topY = wy - playCam.y - radius - 26;
    const botY = wy - playCam.y + radius + 22;
    const rect = (cx, y) => [cx - halfW - 6, y - 15, halfW * 2 + 12, 34];
    const hits = (r) => {
      for (const o of occluders) {
        if (r[0] < o[0] + o[2] + 4 && r[0] + r[2] > o[0] - 4 && r[1] < o[1] + o[3] + 4 && r[1] + r[3] > o[1] - 4) return true;
      }
      return false;
    };
    const clear = (cx, y) => {
      const r = rect(cx, y);
      return r[1] >= 0 && r[1] + r[3] <= VIEW.height && !hits(r);
    };
    if (clear(sx, topY)) return { x: wx, y: topY + playCam.y };
    if (clear(sx, botY)) return { x: wx, y: botY + playCam.y };
    for (let shift = 40; shift <= 320; shift += 40) {
      for (const dir of [-1, 1]) {
        const cx = sx + dir * shift;
        if (cx - halfW < 8 || cx + halfW > VIEW.width - 8) continue;
        if (clear(cx, topY)) return { x: cx + playCam.x, y: topY + playCam.y };
        if (clear(cx, botY)) return { x: cx + playCam.x, y: botY + playCam.y };
      }
    }
    // No clean in-view spot: skip the label rather than smudging a HUD panel or
    // another label. The body itself is still drawn; its label returns when it is in view.
    return null;
  }
  function decorate(p) {
    const h = hashStr(p.name);
    const spots = [];
    const n = p.type === 'Gas giant' ? 0 : p.type === 'Barren rock' ? 11 : 5 + Math.floor(h * 6);
    for (let i = 0; i < n; i += 1) {
      const a = h * 97 + i * 2.399;
      const d = (h * 53 + i * 0.37) % 0.62;
      spots.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: 0.06 + ((h * 31 + i * 0.13) % 0.12) });
    }
    const bands = [];
    if (p.type === 'Gas giant') {
      for (let i = 0; i < 6; i += 1) bands.push({ y: -0.8 + i * 0.32, h: 0.1 + ((h * 17 + i * 0.29) % 0.12), c: i % 2 ? p.deep : p.accent });
    }
    // Feature strokes, in unit disc coordinates: arcs for ocean cloud, lines for cracks and
    // dunes, squares for ruin structures, blobs for jungle canopy.
    const features = [];
    if (p.type === 'Ocean world') {
      for (let i = 0; i < 3; i += 1) features.push({ kind: 'arc', y: -0.45 + i * 0.42, r: 0.5 + ((h * 13 + i * 0.21) % 0.2), a0: (h * 7 + i * 1.9) % 3, a1: 2.2 + ((h * 5 + i) % 1.6) });
    } else if (p.type === 'Desert world') {
      for (let i = 0; i < 3; i += 1) features.push({ kind: 'band', y: -0.5 + i * 0.45, h: 0.09 + ((h * 11 + i * 0.17) % 0.08) });
    } else if (p.type === 'Ice world') {
      features.push({ kind: 'cap', y: -0.72, rx: 0.55, ry: 0.3 });
      for (let i = 0; i < 2; i += 1) features.push({ kind: 'crack', x1: -0.5 + i * 0.5, y1: -0.1 + i * 0.2, x2: -0.1 + i * 0.4, y2: 0.55 });
    } else if (p.type === 'Volcanic world') {
      for (let i = 0; i < 3; i += 1) features.push({ kind: 'crack', x1: -0.55 + i * 0.35, y1: -0.5 + ((h * 9 + i) % 0.3), x2: -0.2 + i * 0.3, y2: 0.45 + ((h * 3 + i) % 0.2) });
    } else if (p.type === 'Jungle world') {
      for (let i = 0; i < 5; i += 1) features.push({ kind: 'blob', x: -0.55 + ((h * 19 + i * 0.43) % 1.1), y: -0.5 + ((h * 7 + i * 0.31) % 1.0), r: 0.14 + ((h * 5 + i * 0.07) % 0.1) });
    } else if (p.type === 'Ruin world') {
      for (let i = 0; i < 4; i += 1) features.push({ kind: 'square', x: -0.45 + i * 0.3, y: -0.28 + ((i % 2) * 0.5), s: 0.09 });
    } else if (p.type === 'Hollow world') {
      features.push({ kind: 'ring', r: 0.68 });
    } else if (p.type === 'Dark world') {
      features.push({ kind: 'rim', a0: Math.PI * 0.7, a1: Math.PI * 1.35 });
    }
    return { spots, bands, features };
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
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(x, y, s.r, 0, Math.PI * 2);
        ctx.fill();
        if (s.hero) {
          // A bright star's cross glint, so a few stars read as stars, not dust.
          ctx.strokeStyle = s.color;
          ctx.lineWidth = 1;
          const g = 5 + s.r * 2;
          ctx.beginPath();
          ctx.moveTo(x - g, y);
          ctx.lineTo(x + g, y);
          ctx.moveTo(x, y - g);
          ctx.lineTo(x, y + g);
          ctx.stroke();
        }
      }
    }
    // Shooting stars: three streaks sweeping the frame on a slow loop, so even a still
    // frame has motion in it.
    for (let i = 0; i < 3; i += 1) {
      const cycle = (now * 0.045 + i * 0.37) % 1;
      if (cycle < 0.1 || cycle > 0.6) continue;
      const t = (cycle - 0.1) / 0.5;
      const hx = 200 + i * 420 + t * 520;
      const hy = 90 + i * 130 + t * 300;
      ctx.globalAlpha = Math.sin(t * Math.PI) * 0.8;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx - 46, hy - 26);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawPlanet(p, now, showLabel) {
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
      // The storm spot: one big oval that makes the giant unmistakable.
      ctx.fillStyle = p.accent + 'b3';
      ctx.beginPath();
      ctx.ellipse(p.x + p.radius * 0.28, p.y + p.radius * 0.22, p.radius * 0.26, p.radius * 0.15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = p.deep + '88';
      ctx.beginPath();
      ctx.ellipse(p.x + p.radius * 0.28, p.y + p.radius * 0.22, p.radius * 0.16, p.radius * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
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
    // One feature per world type, so each planet reads as a place.
    for (const f of deco.features) {
      const R = p.radius;
      if (f.kind === 'arc') {
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        ctx.lineWidth = R * 0.09;
        ctx.beginPath();
        ctx.arc(p.x, p.y + f.y * R, f.r * R, f.a0, f.a1);
        ctx.stroke();
      } else if (f.kind === 'band') {
        ctx.fillStyle = p.accent + '44';
        ctx.fillRect(p.x - R, p.y + f.y * R, R * 2, f.h * R);
      } else if (f.kind === 'cap') {
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y + f.y * R, f.rx * R, f.ry * R, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.kind === 'crack') {
        const glow = p.type === 'Volcanic world';
        ctx.strokeStyle = glow ? '#ffb347' : 'rgba(255,255,255,0.55)';
        ctx.globalAlpha = glow ? 0.6 + 0.35 * Math.sin(now * 3 + p.x + f.x1) : 1;
        ctx.lineWidth = R * 0.045;
        ctx.beginPath();
        ctx.moveTo(p.x + f.x1 * R, p.y + f.y1 * R);
        ctx.lineTo(p.x + ((f.x1 + f.x2) / 2) * R, p.y + ((f.y1 + f.y2) / 2) * R + R * 0.08);
        ctx.lineTo(p.x + f.x2 * R, p.y + f.y2 * R);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (f.kind === 'blob') {
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.ellipse(p.x + f.x * R, p.y + f.y * R, f.r * R, f.r * R * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.kind === 'square') {
        ctx.fillStyle = p.accent;
        ctx.globalAlpha = 0.9;
        ctx.fillRect(p.x + f.x * R - (f.s * R) / 2, p.y + f.y * R - (f.s * R) / 2, f.s * R, f.s * R);
        ctx.globalAlpha = 1;
      } else if (f.kind === 'ring') {
        ctx.strokeStyle = p.accent + 'cc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, f.r * R, 0, Math.PI * 2);
        ctx.stroke();
      } else if (f.kind === 'rim') {
        ctx.strokeStyle = p.accent;
        ctx.lineWidth = R * 0.1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, R * 0.92, f.a0, f.a1);
        ctx.stroke();
      }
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
    // Label: name, and status (scanned value / charted tick / unknown). Placed so it
    // clears every HUD panel — never clipped by one. Hidden on the mission report,
    // where the panel covers the world and a label behind it reads as a smudge.
    if (showLabel === false) return;
    const status = p.charted ? '✓ CHARTED' : p.scanned ? `VALUE ${p.value}` : '? UNSCANNED';
    ctx.textAlign = 'center';
    ctx.font = '700 15px system-ui, sans-serif';
    const nameW = ctx.measureText(p.name.toUpperCase()).width;
    ctx.font = '700 12px system-ui, sans-serif';
    const statusW = ctx.measureText(status).width;
    const spot = labelSpot(p.x, p.y, Math.max(nameW, statusW) / 2 + 2, p.radius);
    if (!spot) return;
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillStyle = p.charted ? PALETTE.good : '#ffffff';
    ctx.fillText(p.name.toUpperCase(), spot.x, spot.y);
    ctx.font = '700 12px system-ui, sans-serif';
    if (p.charted) {
      ctx.fillStyle = PALETTE.good;
      ctx.fillText('✓ CHARTED', spot.x, spot.y + 16);
    } else if (p.scanned) {
      ctx.fillStyle = PALETTE.amber;
      ctx.fillText(`VALUE ${p.value}`, spot.x, spot.y + 16);
    } else {
      ctx.fillStyle = PALETTE.muted;
      ctx.fillText('? UNSCANNED', spot.x, spot.y + 16);
    }
  }

  function drawShip(ship, now) {
    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);
    if (ship.invuln > 0 && Math.floor(now * 10) % 2 === 0) ctx.globalAlpha = 0.35;
    // A dark halo behind the ship, so the white dart reads against bright nebula or a
    // planet's lit face even when the frame is shrunk to a contact sheet.
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 52);
    halo.addColorStop(0, 'rgba(2, 4, 12, 0.55)');
    halo.addColorStop(1, 'rgba(2, 4, 12, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, 52, 0, Math.PI * 2);
    ctx.fill();
    // Engine glow: a bigger flame than v4, so the thrust reads at contact-sheet size.
    if (ship.thrusting) {
      const fl = 26 + Math.sin(now * 40) * 8;
      const fg = ctx.createRadialGradient(-SHIP.radius, 0, 0, -SHIP.radius, 0, fl + 12);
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
    // A sleeker dart: long nose, swept wings, twin tail fins, white outline so it reads
    // even when the frame is shrunk to a contact sheet.
    ctx.fillStyle = PALETTE.ship;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(SHIP.radius + 8, 0);
    ctx.lineTo(-SHIP.radius + 2, -13);
    ctx.lineTo(-SHIP.radius - 2, -6);
    ctx.lineTo(-SHIP.radius + 6, 0);
    ctx.lineTo(-SHIP.radius - 2, 6);
    ctx.lineTo(-SHIP.radius + 2, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Wing accents and wingtip lights.
    ctx.strokeStyle = PALETTE.shipAccent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(SHIP.radius - 2, -4);
    ctx.lineTo(-SHIP.radius + 2, -12);
    ctx.moveTo(SHIP.radius - 2, 4);
    ctx.lineTo(-SHIP.radius + 2, 12);
    ctx.stroke();
    ctx.fillStyle = PALETTE.shipAccent;
    ctx.beginPath();
    ctx.arc(-SHIP.radius + 2, -13, 2, 0, Math.PI * 2);
    ctx.arc(-SHIP.radius + 2, 13, 2, 0, Math.PI * 2);
    ctx.fill();
    // Canopy.
    ctx.fillStyle = '#37e0c8';
    ctx.beginPath();
    ctx.ellipse(4, 0, 5, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.stroke();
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
        ctx.arc(p.x, p.y, 12 + prog * p.size, 0, Math.PI * 2);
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
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillText(`T-${mm}:${ss}`, 30, 96);

    // Storm warning: flashing amber under the fuel panel while the ship is inside one.
    if (state.stormInside) {
      ctx.globalAlpha = 0.65 + 0.35 * Math.sin(now * 6);
      ctx.fillStyle = PALETTE.amber;
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('⚠ SOLAR STORM — FUEL BURNING', 30, 124);
      ctx.globalAlpha = 1;
    }

    // Top-right: score and charted count.
    panel(VIEW.width - 316, 14, 300, 92);
    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText('SURVEY VALUE', VIEW.width - 30, 36);
    ctx.fillStyle = PALETTE.amber;
    ctx.font = '900 32px system-ui, sans-serif';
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
    ctx.font = '500 14px system-ui, sans-serif';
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
    for (const s of state.storms) {
      ctx.strokeStyle = 'rgba(255, 178, 71, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ox + s.x * sx, oy + s.y * sy, Math.max(3, s.r * sx), 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const p of state.planets) {
      if (!p.present) continue;
      ctx.fillStyle = p.charted ? PALETTE.good : p.scanned ? PALETTE.amber : p.accent;
      ctx.beginPath();
      ctx.arc(ox + p.x * sx, oy + p.y * sy, p.charted ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const a of state.anomalies) {
      if (!a.present) continue;
      ctx.fillStyle = a.charted ? PALETTE.good : PALETTE.anomaly;
      const ax = ox + a.x * sx;
      const ay = oy + a.y * sy;
      ctx.beginPath();
      ctx.moveTo(ax, ay - 4);
      ctx.lineTo(ax + 4, ay);
      ctx.lineTo(ax, ay + 4);
      ctx.lineTo(ax - 4, ay);
      ctx.closePath();
      ctx.fill();
    }
    // The comet: a white head with a short cyan tail on the star chart.
    const comet = state.comet;
    if (comet && comet.present && !comet.charted) {
      const cx = ox + comet.x * sx;
      const cy = oy + comet.y * sy;
      ctx.strokeStyle = '#a5f3fc';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ox + (comet.x - comet.vx * 0.4) * sx, oy + (comet.y - comet.vy * 0.4) * sy);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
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
    const r = scanPopupRect(state);
    if (!r) return;
    const [x, y, w, h] = r;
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
    ctx.fillText(p.anomaly ? `Hold E to salvage — +${p.value} value, +${p.fuelBonus} fuel` : p.fuelBonus > 0 ? `Hold E to survey — scoops +${p.fuelBonus} fuel` : 'Hold E to survey this world', x + 14, y + 68);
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

  /** The scan answer, drawn as a beam: a dashed line from the ship to the world being
      scanned, so the scan reads in a still frame, not just in motion. */
  function drawScanBeam(state, now) {
    const popup = state.scanPopup;
    if (!popup) return;
    const p = popup.planet;
    const cam = camera(state, 0, SCREEN_PLAY);
    const sx = state.ship.x - cam.x;
    const sy = state.ship.y - cam.y;
    const px = p.x - cam.x;
    const py = p.y - cam.y;
    ctx.save();
    ctx.strokeStyle = 'rgba(55, 224, 200, 0.25)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(55, 224, 200, 0.95)';
    ctx.lineWidth = 2;
    ctx.setLineDash([9, 7]);
    ctx.lineDashOffset = -now * 40;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.restore();
  }

  /** A solar storm: a glowing hazard disc with a marching dashed ring and a label. */
  function drawStorm(s, now, showLabel) {
    const glow = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 1.15);
    glow.addColorStop(0, 'rgba(255, 122, 26, 0.20)');
    glow.addColorStop(0.7, 'rgba(255, 122, 26, 0.10)');
    glow.addColorStop(1, 'rgba(255, 122, 26, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 178, 71, 0.85)';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 9]);
    ctx.lineDashOffset = -now * 24;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    if (showLabel === false) return;
    ctx.textAlign = 'center';
    ctx.font = '700 13px system-ui, sans-serif';
    const w = ctx.measureText('⚠ SOLAR STORM').width;
    const spot = labelSpot(s.x, s.y, w / 2 + 2, s.r);
    if (!spot) return;
    ctx.fillStyle = '#ffb347';
    ctx.fillText('⚠ SOLAR STORM', spot.x, spot.y);
  }

  /** An anomaly site: a pulsing diamond beacon with a label, worth a detour. */
  function drawAnomaly(a, now, showLabel) {
    if (!a.present) return;
    const pulse = 0.55 + 0.45 * Math.sin(now * 3 + a.x);
    const glow = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, a.radius * 2.2);
    glow.addColorStop(0, a.accent + '55');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(a.x, a.y, a.radius * 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(Math.PI / 4);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = a.base;
    ctx.strokeStyle = a.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.rect(-a.radius * 0.62, -a.radius * 0.62, a.radius * 1.24, a.radius * 1.24);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.fillStyle = a.accent;
    ctx.font = '900 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('◆', a.x, a.y + 5);
    if (showLabel === false) return;
    const aStatus = a.charted ? '✓ SALVAGED' : a.scanned ? `SALVAGE ${a.value}` : '? ANOMALY';
    ctx.textAlign = 'center';
    ctx.font = '700 15px system-ui, sans-serif';
    const aNameW = ctx.measureText(a.name.toUpperCase()).width;
    ctx.font = '700 12px system-ui, sans-serif';
    const aStatusW = ctx.measureText(aStatus).width;
    const aSpot = labelSpot(a.x, a.y, Math.max(aNameW, aStatusW) / 2 + 2, a.radius);
    if (!aSpot) return;
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillStyle = a.charted ? PALETTE.good : '#ffffff';
    ctx.fillText(a.name.toUpperCase(), aSpot.x, aSpot.y);
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = a.charted ? PALETTE.good : a.scanned ? PALETTE.amber : PALETTE.anomaly;
    ctx.fillText(aStatus, aSpot.x, aSpot.y + 16);
  }

  /** The Ember Comet: a bright head with a fading tail behind it, and a label. */
  function drawComet(c, now, showLabel) {
    if (!c.present) return;
    const speed = Math.hypot(c.vx, c.vy) || 1;
    const ux = c.vx / speed;
    const uy = c.vy / speed;
    for (let i = 0; i < 10; i += 1) {
      const t = i / 10;
      ctx.globalAlpha = (1 - t) * 0.5;
      ctx.fillStyle = c.accent;
      ctx.beginPath();
      ctx.arc(c.x - ux * (18 + t * 150), c.y - uy * (18 + t * 150), (1 - t) * 7 + 1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    const glow = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.radius * 2.4);
    glow.addColorStop(0, 'rgba(165, 243, 252, 0.55)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.radius * 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(c.x, c.y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = c.accent;
    ctx.beginPath();
    ctx.arc(c.x, c.y, 4, 0, Math.PI * 2);
    ctx.fill();
    if (showLabel === false) return;
    const cStatus = c.charted ? '✓ CHARTED' : c.scanned ? `BONUS ${c.value}` : '? COMET';
    ctx.textAlign = 'center';
    ctx.font = '700 15px system-ui, sans-serif';
    const cNameW = ctx.measureText(c.name.toUpperCase()).width;
    ctx.font = '700 12px system-ui, sans-serif';
    const cStatusW = ctx.measureText(cStatus).width;
    const cSpot = labelSpot(c.x, c.y, Math.max(cNameW, cStatusW) / 2 + 2, c.radius);
    if (!cSpot) return;
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillStyle = c.charted ? PALETTE.good : '#ffffff';
    ctx.fillText(c.name.toUpperCase(), cSpot.x, cSpot.y);
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = c.charted ? PALETTE.good : c.scanned ? PALETTE.amber : PALETTE.cyan;
    ctx.fillText(cStatus, cSpot.x, cSpot.y + 16);
  }

  /** The big centre banner when a survey lands or a world is revealed. */
  function drawBanner(state, now) {
    const b = state.banner;
    if (!b) return;
    const remain = b.until - state.elapsed;
    if (remain <= 0) return;
    const age = 2.5 - remain;
    const pop = age < 0.25 ? 0.7 + (age / 0.25) * 0.3 : 1;
    const fade = remain < 0.5 ? remain / 0.5 : 1;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(VIEW.width / 2, 132);
    ctx.scale(pop, pop);
    ctx.font = '900 30px system-ui, sans-serif';
    const w = ctx.measureText(b.text).width + 56;
    ctx.fillStyle = 'rgba(6, 12, 26, 0.88)';
    roundRect(ctx, -w / 2, -26, w, 52, 12);
    ctx.fill();
    ctx.strokeStyle = PALETTE.amber;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.amber;
    ctx.fillText(b.text, 0, 10);
    ctx.restore();
  }

  function drawTitle(state, best, now) {
    const cam = camera(state, now, SCREEN_TITLE);
    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    for (const p of state.planets) drawPlanet(p, now);
    for (const a of state.anomalies) drawAnomaly(a, now);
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
    ctx.fillText('Surveying a ruin world reveals hidden worlds. Anomalies hide salvage — chart them all to finish.', VIEW.width / 2, 428);
    ctx.fillText('A comet sweeps the Verge — survey it before it leaves the chart.', VIEW.width / 2, 456);
    if (best > 0) {
      ctx.fillStyle = PALETTE.amber;
      ctx.font = '700 17px system-ui, sans-serif';
      ctx.fillText(`BEST SURVEY  ${best}`, VIEW.width / 2, 492);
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
    playCam = screen === SCREEN_PLAY ? cam : null;
    // Every screen-space rect that paints over the world this frame, so labels can be
    // placed clear of all of them. Rebuilt before the world is painted.
    if (screen === SCREEN_PLAY) {
      occluders = [
        [16, 14, 300, 92], // fuel, hull, clock
        [VIEW.width - 316, 14, 300, 92], // score
        [VIEW.width - 316, 118, 300, 34 + Math.min(state.log.length, 5) * 24], // discovery log
        [VIEW.width - 176 - 16, VIEW.height - 124 - 40, 176, 124], // star-chart minimap
        [16, VIEW.height - 32, 780, 24], // controls hint
      ];
      if (state.stormInside) occluders.push([16, 106, 380, 22]); // storm warning
      // The ship itself: it is painted after the labels, so a label under it would be
      // hidden — the survey ship hovering at a planet's edge must not sit on its name.
      occluders.push([state.ship.x - cam.x - 42, state.ship.y - cam.y - 42, 84, 84]);
      const popupRect = scanPopupRect(state);
      if (popupRect) occluders.push(popupRect);
      const banner = state.banner;
      if (banner && banner.until - state.elapsed > 0) {
        ctx.font = '900 30px system-ui, sans-serif';
        const bw = ctx.measureText(banner.text).width + 56;
        occluders.push([VIEW.width / 2 - bw / 2, 106, bw, 52]);
      }
    } else {
      occluders = [];
    }
    drawBackground(cam, now);
    // World labels are hidden on the mission report: the dim and the panel cover the
    // world, and a label peeking from behind the panel reads as a smudge.
    const showLabels = screen !== SCREEN_OVER;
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
      const fuelW = ctx.measureText('FUEL').width;
      const fuelSpot = labelSpot(pod.x, pod.y, fuelW / 2 + 2, POD_RADIUS);
      ctx.textAlign = 'center';
      if (showLabels && fuelSpot) ctx.fillText('FUEL', fuelSpot.x, fuelSpot.y);
    }
    for (const s of state.storms) drawStorm(s, now, showLabels);
    for (const p of state.planets) drawPlanet(p, now, showLabels);
    for (const a of state.anomalies) drawAnomaly(a, now, showLabels);
    drawComet(state.comet, now, showLabels);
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
      drawScanBeam(state, now);
      drawScanPopup(state);
      drawBanner(state, now);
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
