// Static scenery, pre-rendered once onto an offscreen canvas the size of the
// island: dusk sea, sandy shore, grass, the asphalt ribbon with kerbs and
// start/finish chequers, lanterns, pines, harbour houses, a pier and boats.
// The race loop then just blits the camera window out of this painting.

import { WORLD, TRACK_HALF, pointAt, makeRng } from './track.js';

function ribbon(ctx, track, half, style) {
  const sm = track.samples;
  ctx.beginPath();
  for (let i = 0; i <= sm.length; i++) {
    const a = sm[i % sm.length];
    const x = a.x + a.nx * half, y = a.y + a.ny * half;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  for (let i = sm.length; i >= 0; i--) {
    const a = sm[i % sm.length];
    ctx.lineTo(a.x - a.nx * half, a.y - a.ny * half);
  }
  ctx.closePath();
  ctx.fillStyle = style;
  ctx.fill();
}

function edgeLine(ctx, track, lat, style, width, dash) {
  const sm = track.samples;
  ctx.beginPath();
  ctx.setLineDash(dash || []);
  ctx.lineWidth = width;
  ctx.strokeStyle = style;
  for (let i = 0; i <= sm.length; i++) {
    const a = sm[i % sm.length];
    const x = a.x + a.nx * lat, y = a.y + a.ny * lat;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

// Red/white kerb blocks hugging both edges of the asphalt.
function kerbs(ctx, track) {
  const sm = track.samples;
  const step = 6;
  for (let i = 0; i < sm.length; i += step) {
    const a = sm[i], b = sm[(i + step) % sm.length];
    ctx.fillStyle = ((i / step) % 2 === 0) ? '#e8452c' : '#f6efe2';
    for (const side of [1, -1]) {
      ctx.beginPath();
      ctx.moveTo(a.x + a.nx * TRACK_HALF * side, a.y + a.ny * TRACK_HALF * side);
      ctx.lineTo(b.x + b.nx * TRACK_HALF * side, b.y + b.ny * TRACK_HALF * side);
      ctx.lineTo(b.x + b.nx * (TRACK_HALF + 13) * side, b.y + b.ny * (TRACK_HALF + 13) * side);
      ctx.lineTo(a.x + a.nx * (TRACK_HALF + 13) * side, a.y + a.ny * (TRACK_HALF + 13) * side);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function startLine(ctx, track) {
  const p = pointAt(track, 0, 0);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.angle);
  const cols = 8, rows = 3, cw = (TRACK_HALF * 2) / cols, ch = 13;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#15161f' : '#f8f4e8';
      ctx.fillRect(-ch * rows / 2 + r * ch, -TRACK_HALF + c * cw, ch, cw);
    }
  }
  ctx.restore();
  // Gantry posts + banner either side of the line.
  for (const side of [1, -1]) {
    const q = pointAt(track, 0, side * (TRACK_HALF + 26));
    ctx.fillStyle = '#3a2c4f';
    ctx.beginPath(); ctx.arc(q.x, q.y, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd98a';
    ctx.beginPath(); ctx.arc(q.x, q.y, 7, 0, Math.PI * 2); ctx.fill();
  }
}

// Distance from a point to the centreline (coarse: every 4th sample).
function distToTrack(track, x, y) {
  const sm = track.samples;
  let best = Infinity;
  for (let i = 0; i < sm.length; i += 4) {
    const dx = x - sm[i].x, dy = y - sm[i].y;
    const d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

function pine(ctx, x, y, r, rng) {
  ctx.fillStyle = 'rgba(20,30,40,0.35)';
  ctx.beginPath(); ctx.ellipse(x + r * 0.4, y + r * 0.45, r, r * 0.7, 0, 0, Math.PI * 2); ctx.fill();
  const greens = ['#1a5240', '#21654c', '#2a7858', '#359065'];
  for (let layer = 3; layer >= 0; layer--) {
    ctx.fillStyle = greens[layer];
    const ringR = r * (0.34 + layer * 0.2);
    const blobR = r * (0.42 - layer * 0.05);
    const blobs = 7 - layer;
    for (let i = 0; i < blobs; i++) {
      const a = (i / blobs) * Math.PI * 2 + layer * 0.7;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * ringR * 0.72, y - layer * r * 0.14 + Math.sin(a) * ringR * 0.72, blobR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x, y - layer * r * 0.14, blobR * 1.05, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,214,140,0.55)';
  ctx.beginPath(); ctx.arc(x - r * 0.34, y - r * 0.62, r * 0.15, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5a3d22';
  ctx.beginPath(); ctx.arc(x, y + r * 0.18, r * 0.13, 0, Math.PI * 2); ctx.fill();
}

function house(ctx, x, y, w, h, rot, wall, roof) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot);
  ctx.fillStyle = 'rgba(20,26,44,0.4)';
  ctx.fillRect(-w / 2 + 7, -h / 2 + 9, w, h);
  ctx.fillStyle = wall;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.fillStyle = roof;
  ctx.fillRect(-w / 2 - 5, -h / 2 - 5, w + 10, h + 10);
  ctx.fillStyle = 'rgba(255,255,255,0.20)';
  ctx.fillRect(-w / 2 - 5, -h / 2 - 5, w + 10, h / 2 + 5);
  ctx.strokeStyle = 'rgba(40,20,30,0.55)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-w / 2 - 5, 0); ctx.lineTo(w / 2 + 5, 0); ctx.stroke();
  ctx.strokeStyle = 'rgba(40,20,30,0.25)'; ctx.lineWidth = 1.6;
  for (let tx = -w / 2 + 8; tx < w / 2; tx += 13) {
    ctx.beginPath(); ctx.moveTo(tx, -h / 2 - 5); ctx.lineTo(tx, h / 2 + 5); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,196,96,0.95)';
  ctx.fillRect(-w * 0.3, h * 0.14, 9, 11);
  ctx.fillRect(w * 0.16, h * 0.14, 9, 11);
  ctx.restore();
}

function lantern(ctx, x, y, r) {
  const glow = ctx.createRadialGradient(x, y, 1, x, y, r * 4.2);
  glow.addColorStop(0, 'rgba(255,196,96,0.55)');
  glow.addColorStop(1, 'rgba(255,196,96,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x, y, r * 4.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffdf9e';
  ctx.beginPath(); ctx.ellipse(x, y, r * 0.78, r, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(178,84,32,0.8)';
  ctx.lineWidth = 1.4;
  for (const f of [-0.45, 0, 0.45]) {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(1.5, r * 0.78 * Math.sqrt(1 - f * f)), r, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#8a3b1d';
  ctx.fillRect(x - r * 0.4, y - r - 3, r * 0.8, 4);
  ctx.fillRect(x - r * 0.4, y + r - 1, r * 0.8, 4);
}

export function paintWorld(track, seed) {
  const rng = makeRng(seed * 7919 + 13);
  const c = document.createElement('canvas');
  c.width = WORLD.w; c.height = WORLD.h;
  const ctx = c.getContext('2d');

  // --- sea at dusk ---
  const sea = ctx.createLinearGradient(0, 0, WORLD.w, WORLD.h);
  sea.addColorStop(0, '#274b8f');
  sea.addColorStop(0.45, '#1d3a78');
  sea.addColorStop(1, '#152a5e');
  ctx.fillStyle = sea;
  ctx.fillRect(0, 0, WORLD.w, WORLD.h);
  // sunset glitter path
  const glitter = ctx.createLinearGradient(0, 0, WORLD.w * 0.7, WORLD.h);
  glitter.addColorStop(0, 'rgba(255,170,90,0.20)');
  glitter.addColorStop(0.5, 'rgba(255,170,90,0.05)');
  glitter.addColorStop(1, 'rgba(255,170,90,0)');
  ctx.fillStyle = glitter;
  ctx.fillRect(0, 0, WORLD.w, WORLD.h);
  ctx.strokeStyle = 'rgba(190,220,255,0.28)';
  ctx.lineWidth = 2.4;
  for (let i = 0; i < 340; i++) {
    const x = rng() * WORLD.w, y = rng() * WORLD.h, w = 14 + rng() * 42;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + w / 2, y - 4 - rng() * 4, x + w, y);
    ctx.stroke();
  }

  // --- island: sand rim, then grass ---
  const island = (inset) => {
    ctx.beginPath();
    const cx = WORLD.w / 2, cy = WORLD.h / 2;
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const wob = 1 + 0.045 * Math.sin(a * 3 + 1.2) + 0.03 * Math.sin(a * 7);
      const x = cx + Math.cos(a) * (WORLD.w / 2 - inset) * wob;
      const y = cy + Math.sin(a) * (WORLD.h / 2 - inset) * wob;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };
  island(46); ctx.fillStyle = '#e8cf9a'; ctx.fill();
  island(86);
  const grass = ctx.createRadialGradient(WORLD.w / 2, WORLD.h / 2, 200, WORLD.w / 2, WORLD.h / 2, 1500);
  grass.addColorStop(0, '#4d9a63');
  grass.addColorStop(0.6, '#3c8557');
  grass.addColorStop(1, '#2c6b4c');
  ctx.fillStyle = grass; ctx.fill();
  // grass texture flecks
  for (let i = 0; i < 2600; i++) {
    const x = rng() * WORLD.w, y = rng() * WORLD.h;
    if (distToTrack(track, x, y) < TRACK_HALF + 26) continue;
    ctx.fillStyle = rng() < 0.5 ? 'rgba(255,255,220,0.10)' : 'rgba(10,50,30,0.16)';
    ctx.fillRect(x, y, 3 + rng() * 7, 2.2);
  }
  // flower drifts
  const petal = ['#ffb7d5', '#ffe08a', '#c9b8ff', '#ffffff'];
  for (let i = 0; i < 130; i++) {
    const x = rng() * WORLD.w, y = rng() * WORLD.h;
    if (distToTrack(track, x, y) < TRACK_HALF + 34) continue;
    ctx.fillStyle = petal[(rng() * petal.length) | 0];
    ctx.beginPath(); ctx.arc(x, y, 2.6 + rng() * 2.4, 0, Math.PI * 2); ctx.fill();
  }

  // --- harbour pier + boats (bottom-left, beside the start straight) ---
  ctx.save();
  ctx.translate(210, 1660); ctx.rotate(-0.5);
  ctx.fillStyle = '#7a5636';
  ctx.fillRect(-16, -190, 32, 380);
  ctx.strokeStyle = 'rgba(60,38,20,0.7)'; ctx.lineWidth = 2;
  for (let y = -186; y < 190; y += 22) { ctx.beginPath(); ctx.moveTo(-16, y); ctx.lineTo(16, y); ctx.stroke(); }
  ctx.restore();
  for (const [bx, by, rot, hull] of [[120, 1450, 0.7, '#c94f38'], [150, 1880, -0.4, '#2e7fa8'], [2620, 300, 2.4, '#e0a83c'], [2540, 1760, 1.1, '#7a4fa3']]) {
    ctx.save(); ctx.translate(bx, by); ctx.rotate(rot);
    ctx.fillStyle = 'rgba(10,20,50,0.35)';
    ctx.beginPath(); ctx.ellipse(5, 7, 46, 17, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = hull;
    ctx.beginPath();
    ctx.moveTo(-46, 0); ctx.quadraticCurveTo(-20, -17, 26, -13);
    ctx.quadraticCurveTo(48, -4, 48, 0); ctx.quadraticCurveTo(48, 4, 26, 13);
    ctx.quadraticCurveTo(-20, 17, -46, 0); ctx.fill();
    ctx.fillStyle = '#f4ead2'; ctx.fillRect(-26, -8, 40, 16);
    ctx.strokeStyle = '#5a4632'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(2, -34); ctx.stroke();
    ctx.fillStyle = 'rgba(255,250,235,0.92)';
    ctx.beginPath(); ctx.moveTo(4, -33); ctx.lineTo(4, -2); ctx.lineTo(30, -2); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // --- the circuit ---
  ribbon(ctx, track, TRACK_HALF + 30, 'rgba(24,34,52,0.35)');   // soft shadow bed
  kerbs(ctx, track);
  const asphalt = ctx.createLinearGradient(0, 0, WORLD.w, WORLD.h);
  asphalt.addColorStop(0, '#4a4f63');
  asphalt.addColorStop(0.5, '#41465a');
  asphalt.addColorStop(1, '#383d52');
  ribbon(ctx, track, TRACK_HALF, asphalt);
  // worn racing line sheen
  ribbon(ctx, track, TRACK_HALF * 0.62, 'rgba(255,225,180,0.05)');
  // asphalt speckle
  for (let i = 0; i < 1500; i++) {
    const s = rng() * track.total;
    const p = pointAt(track, s, (rng() * 2 - 1) * (TRACK_HALF - 8));
    ctx.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,10,0.14)';
    ctx.fillRect(p.x, p.y, 3, 2);
  }
  edgeLine(ctx, track, TRACK_HALF - 5, 'rgba(248,244,232,0.85)', 4);
  edgeLine(ctx, track, -(TRACK_HALF - 5), 'rgba(248,244,232,0.85)', 4);
  edgeLine(ctx, track, 0, 'rgba(255,214,120,0.55)', 4, [26, 30]);
  startLine(ctx, track);

  // grid slots painted behind the line
  for (let i = 0; i < 8; i++) {
    const row = (i / 2) | 0, col = i % 2;
    const p = pointAt(track, -96 - row * 96, col === 0 ? -38 : 38);
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle);
    ctx.strokeStyle = 'rgba(248,244,232,0.75)'; ctx.lineWidth = 3;
    ctx.strokeRect(-26, -19, 52, 38);
    ctx.restore();
  }

  // --- lanterns lining the circuit ---
  for (let s = 60; s < track.total; s += 210) {
    for (const side of [1, -1]) {
      const p = pointAt(track, s + (side > 0 ? 0 : 105), side * (TRACK_HALF + 44));
      ctx.strokeStyle = '#4a3520'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(p.x, p.y + 16); ctx.lineTo(p.x, p.y - 6); ctx.stroke();
      lantern(ctx, p.x, p.y - 14, 11);
    }
  }

  // --- pines, rocks, harbour houses (kept clear of the asphalt) ---
  let placed = 0, guard = 0;
  while (placed < 150 && guard++ < 4000) {
    const x = 120 + rng() * (WORLD.w - 240), y = 120 + rng() * (WORLD.h - 240);
    if (distToTrack(track, x, y) < TRACK_HALF + 66) continue;
    pine(ctx, x, y, 20 + rng() * 26, rng);
    placed++;
  }
  for (let i = 0; i < 46; i++) {
    const x = 90 + rng() * (WORLD.w - 180), y = 90 + rng() * (WORLD.h - 180);
    if (distToTrack(track, x, y) < TRACK_HALF + 40) continue;
    const r = 9 + rng() * 20;
    ctx.fillStyle = '#8b93a5';
    ctx.beginPath();
    ctx.moveTo(x - r, y + r * 0.5); ctx.lineTo(x - r * 0.4, y - r * 0.7);
    ctx.lineTo(x + r * 0.5, y - r * 0.9); ctx.lineTo(x + r, y + r * 0.4);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.moveTo(x - r * 0.4, y - r * 0.7); ctx.lineTo(x + r * 0.5, y - r * 0.9);
    ctx.lineTo(x + r * 0.2, y - r * 0.1); ctx.closePath(); ctx.fill();
  }
  const walls = ['#f2e3c8', '#f6d9c0', '#e8eef2', '#f2d7d7'];
  const roofs = ['#b84a32', '#8a4a6b', '#38618c', '#c96a2c'];
  const houseSpots = [
    [760, 1180], [820, 1300], [1500, 1010], [1620, 1120], [1400, 1180],
    [1830, 980], [1080, 1330], [1180, 980], [700, 980], [1960, 1180],
  ];
  houseSpots.forEach(([x, y], i) => {
    if (distToTrack(track, x, y) < TRACK_HALF + 70) return;
    house(ctx, x, y, 74 + rng() * 30, 58 + rng() * 22, (rng() - 0.5) * 0.9,
      walls[i % walls.length], roofs[i % roofs.length]);
  });

  // dusk vignette baked into the island edges
  const vig = ctx.createRadialGradient(WORLD.w / 2, WORLD.h / 2, 700, WORLD.w / 2, WORLD.h / 2, 1750);
  vig.addColorStop(0, 'rgba(30,20,70,0)');
  vig.addColorStop(1, 'rgba(30,20,70,0.28)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, WORLD.w, WORLD.h);

  return c;
}
