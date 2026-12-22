// Lantern Bay Grand Prix — an original top-down kart racer on a lantern-lit
// coastal circuit at dusk. You plus seven rival karts, three laps, item
// lanterns to grab (boost, shield, ink slick, star), drift-boosts, a live
// minimap and a podium at the end. Keyboard + mouse, no network, no assets:
// every pixel is drawn with canvas paths and every sound is synthesized.

import { WORLD, TRACK_HALF, TOTAL_LAPS, buildTrack, pointAt, nearestOnTrack, makeRng, clamp, lerp, angleDiff } from './track.js';
import { paintWorld } from './world.js';
import { ensureAudio, setEngine, sfx, toggleMute, isMuted } from './audio.js';

const VIEW_W = 1280, VIEW_H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// Fit the 1280x720 stage into the window while keeping its aspect.
function fitStage() {
  const scale = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
  canvas.style.width = `${Math.floor(VIEW_W * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW_H * scale)}px`;
}
window.addEventListener('resize', fitStage);
fitStage();

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 7) | 0;
const shot = params.get('shot');           // deterministic stills for screenshots
const rng = makeRng(seed * 131 + 17);

const track = buildTrack();
const worldCanvas = paintWorld(track, seed);

// ---------------------------------------------------------------- racers ---
const ROSTER = [
  { name: 'YOU',   body: '#e63b2e', trim: '#ffd23c', helmet: '#f8f4e8', player: true },
  { name: 'MIRA',  body: '#2e7fd9', trim: '#bfe3ff', helmet: '#123a6b' },
  { name: 'SOL',   body: '#f2a81d', trim: '#7a3b12', helmet: '#fff3d6' },
  { name: 'WREN',  body: '#37b06b', trim: '#eaffea', helmet: '#0f5132' },
  { name: 'PIKO',  body: '#9b59d0', trim: '#ffe0f4', helmet: '#3d1a5e' },
  { name: 'HANA',  body: '#ef6aa5', trim: '#ffffff', helmet: '#7c1d44' },
  { name: 'OTTO',  body: '#8a93a5', trim: '#2c3242', helmet: '#e8ecf4' },
  { name: 'ZEPH',  body: '#17b8b0', trim: '#083f3c', helmet: '#e6fffc' },
];

const ITEMS = {
  boost:  { label: 'BOOST',  icon: '▲', color: '#ff8a2a' },
  shield: { label: 'SHIELD', icon: '◎', color: '#4fc3ff' },
  ink:    { label: 'INK',    icon: '●', color: '#5a4a8a' },
  star:   { label: 'STAR',   icon: '★', color: '#ffd23c' },
};

// Item lanterns sit in rows of three across the track at fixed distances.
const crateRows = [0.13, 0.33, 0.54, 0.75, 0.90].map((f) => f * track.total);
let crates = [];
function resetCrates() {
  crates = [];
  for (const s of crateRows) {
    for (const lat of [-40, 0, 40]) {
      const p = pointAt(track, s, lat);
      crates.push({ x: p.x, y: p.y, s, lat, taken: 0, bob: rng() * Math.PI * 2 });
    }
  }
}

let racers = [];
let slicks = [];        // dropped ink puddles
let particles = [];
let state = 'title';    // title | countdown | race | finished
let countT = 0, raceT = 0, message = '', messageT = 0, paused = false;
let finishOrder = [];
const camera = { x: WORLD.w / 2, y: WORLD.h / 2, zoom: 1 };

function makeRacer(def, gridIndex) {
  const row = (gridIndex / 2) | 0, col = gridIndex % 2;
  const s = -96 - row * 96;
  const p = pointAt(track, s, col === 0 ? -38 : 38);
  return {
    ...def,
    x: p.x, y: p.y, angle: p.angle, speed: 0, steerVis: 0,
    hint: p.index, s, lat: col === 0 ? -38 : 38,
    lap: 0, progress: s, place: gridIndex + 1, finished: false, finishTime: 0,
    item: null, boostT: 0, shieldT: 0, starT: 0, spinT: 0,
    drift: 0, driftDir: 0, offroad: false,
    skill: def.player ? 1 : 0.9 + rng() * 0.14,
    laneSeed: rng() * Math.PI * 2,
    bestLap: 0, lapStart: 0,
  };
}

function resetRace() {
  // Player starts 4th on the grid: rivals ahead to chase, rivals behind too.
  const order = [1, 2, 3, 0, 4, 5, 6, 7];
  racers = order.map((rosterIdx, gridIdx) => makeRacer(ROSTER[rosterIdx], gridIdx));
  resetCrates();
  slicks = []; particles = []; finishOrder = [];
  raceT = 0; message = ''; messageT = 0; paused = false;
  updatePlaces();
  const me = player();
  camera.x = me.x; camera.y = me.y; camera.zoom = 1;
}
const player = () => racers.find((r) => r.player);

function say(text, seconds = 2.2) { message = text; messageT = seconds; }

// ------------------------------------------------------------- input -------
const keys = {};
let mouse = { x: 0, y: 0, down: false };
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  ensureAudio();
  if (e.code === 'KeyM') say(toggleMute() ? 'SOUND OFF' : 'SOUND ON', 1.2);
  if (e.code === 'KeyP' && state === 'race') paused = !paused;
  if ((e.code === 'Enter' || e.code === 'Space') && state === 'title') startCountdown();
  else if (e.code === 'Space' && state === 'race') useItem(player());
  if (e.code === 'KeyR' && (state === 'finished' || state === 'race')) { resetRace(); startCountdown(); }
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
canvas.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) * (VIEW_W / r.width);
  mouse.y = (e.clientY - r.top) * (VIEW_H / r.height);
});
canvas.addEventListener('mousedown', () => {
  mouse.down = true;
  ensureAudio();
  if (state === 'title' && overButton(mouse.x, mouse.y)) { sfx.click(); startCountdown(); }
  else if (state === 'finished' && overButton(mouse.x, mouse.y - 62)) { resetRace(); startCountdown(); }
  else if (state === 'race') useItem(player());
});
window.addEventListener('mouseup', () => { mouse.down = false; });

const BUTTON = { x: VIEW_W / 2 - 150, y: 512, w: 300, h: 64 };
const overButton = (x, y) => x >= BUTTON.x && x <= BUTTON.x + BUTTON.w && y >= BUTTON.y && y <= BUTTON.y + BUTTON.h;

function startCountdown() {
  if (state === 'title') resetRace();
  state = 'countdown';
  countT = 3.999;
  say('', 0);
}

// ------------------------------------------------------------- items -------
function rollItem(place) {
  // Trailing karts draw stronger items; the leader mostly gets a shield.
  const roll = rng();
  if (place <= 2) return roll < 0.55 ? 'shield' : roll < 0.85 ? 'ink' : 'boost';
  if (place <= 5) return roll < 0.45 ? 'boost' : roll < 0.7 ? 'shield' : roll < 0.9 ? 'ink' : 'star';
  return roll < 0.4 ? 'star' : roll < 0.8 ? 'boost' : 'shield';
}

function useItem(r) {
  if (!r || !r.item || r.spinT > 0 || state !== 'race') return;
  const item = r.item;
  r.item = null;
  if (item === 'boost') { r.boostT = Math.max(r.boostT, 1.5); if (r.player) sfx.boost(); }
  if (item === 'shield') { r.shieldT = 7; }
  if (item === 'star') { r.starT = 5; r.boostT = Math.max(r.boostT, 5); if (r.player) sfx.boost(); }
  if (item === 'ink') {
    slicks.push({
      x: r.x - Math.cos(r.angle) * 44, y: r.y - Math.sin(r.angle) * 44,
      life: 14, owner: r.name, r: 30 + rng() * 8,
    });
  }
  if (r.player) say(`${ITEMS[item].label}!`, 1.1);
}

// ------------------------------------------------------------- physics -----
const MAX_SPEED = 560;          // world px per second on asphalt
function stepRacer(r, dt, input) {
  const near = nearestOnTrack(track, r.x, r.y, r.hint);
  r.hint = near.index;
  r.lat = near.lat;
  r.offroad = Math.abs(near.lat) > TRACK_HALF + 6;

  // Lap / progress bookkeeping from unwrapped centreline distance.
  const prevS = r.s;
  r.s = near.s;
  if (prevS > track.total * 0.75 && r.s < track.total * 0.25 && state === 'race') {
    if (!r.finished) {
      const lapTime = raceT - r.lapStart;
      if (r.lap >= 1 && lapTime > 20) r.bestLap = r.bestLap ? Math.min(r.bestLap, lapTime) : lapTime;
      r.lapStart = raceT;
      r.lap += 1;
      if (r.player) {
        if (r.lap === TOTAL_LAPS) { say('FINAL LAP!', 2.4); sfx.lap(); }
        else if (r.lap >= 2 && r.lap <= TOTAL_LAPS) { say(`LAP ${r.lap} / ${TOTAL_LAPS}`, 1.8); sfx.lap(); }
      }
      if (r.lap > TOTAL_LAPS) {
        r.finished = true;
        r.finishTime = raceT;
        finishOrder.push(r);
        if (r.player) {
          state = 'finished';
          say(r.place === 1 ? 'YOU WIN!' : `FINISHED ${ordinal(r.place)}`, 4);
          sfx.fanfare();
        }
      }
    }
  }
  if (prevS < track.total * 0.25 && r.s > track.total * 0.75 && r.lap > 1) r.lap -= 1; // wrong-way guard
  r.progress = (Math.min(r.lap, TOTAL_LAPS + 1) - 1) * track.total + r.s;

  if (r.spinT > 0) {
    r.spinT -= dt;
    r.angle += dt * 11;
    r.speed = lerp(r.speed, 0, dt * 3.2);
  } else {
    const boosting = r.boostT > 0;
    let top = MAX_SPEED * (r.player ? 1 : r.skill);
    if (boosting) top *= 1.42;
    if (r.offroad && !boosting) top *= 0.42;
    if (input.throttle > 0) r.speed += (boosting ? 620 : 400) * dt * input.throttle;
    else if (input.throttle < 0) r.speed += (r.speed > 30 ? -640 : -260) * dt;
    // drag toward the (possibly lowered) top speed
    const drag = r.offroad ? 1.6 : 0.55;
    r.speed -= r.speed * drag * dt * (input.throttle > 0 ? 0.35 : 1);
    if (r.speed > top) r.speed = Math.max(top, r.speed - 520 * dt);
    r.speed = clamp(r.speed, -170, MAX_SPEED * 1.5);

    const speedFrac = clamp(Math.abs(r.speed) / MAX_SPEED, 0, 1);
    const steerAuthority = 2.55 * clamp(speedFrac * 1.6, 0, 1) * (r.speed < 0 ? -1 : 1);
    // Drift: hold Shift while steering at speed to slide and charge a boost.
    const wantDrift = input.drift && Math.abs(input.steer) > 0.1 && r.speed > 300 && !r.offroad;
    if (wantDrift) {
      if (r.driftDir === 0) r.driftDir = Math.sign(input.steer);
      r.drift = Math.min(1, r.drift + dt / 1.15);
      r.angle += r.driftDir * steerAuthority * 1.28 * dt;
      r.speed -= 60 * dt;
      spawnSmoke(r);
    } else {
      if (r.drift > 0.55 && r.driftDir !== 0) {
        r.boostT = Math.max(r.boostT, 0.55 + r.drift * 0.85);
        if (r.player) { say('DRIFT BOOST!', 1.0); sfx.boost(); }
      }
      r.drift = 0; r.driftDir = 0;
      r.angle += input.steer * steerAuthority * dt;
    }
    r.steerVis = lerp(r.steerVis, input.steer, dt * 10);
  }

  r.x += Math.cos(r.angle) * r.speed * dt;
  r.y += Math.sin(r.angle) * r.speed * dt;
  if (Math.abs(r.lat) > TRACK_HALF + 130) {
    const anchor = track.samples[r.hint];
    const pull = (Math.abs(r.lat) - (TRACK_HALF + 130)) * dt * 2.4;
    const dx = anchor.x - r.x, dy = anchor.y - r.y;
    const d = Math.hypot(dx, dy) || 1;
    r.x += (dx / d) * pull;
    r.y += (dy / d) * pull;
    r.speed = Math.min(r.speed, 190);
  }
  r.x = clamp(r.x, 40, WORLD.w - 40);
  r.y = clamp(r.y, 40, WORLD.h - 40);

  r.boostT = Math.max(0, r.boostT - dt);
  r.shieldT = Math.max(0, r.shieldT - dt);
  r.starT = Math.max(0, r.starT - dt);
  if (r.boostT > 0) spawnFlames(r);
  if (r.starT > 0 && rng() < 0.7) spawnSparkle(r);
}

function aiInput(r, dt) {
  // Aim at a point up the road, in a lane that wanders gently; brake for
  // sharp bends by reading how much the centreline turns ahead.
  const lookAhead = 130 + Math.abs(r.speed) * 0.42;
  const lane = Math.sin(raceT * 0.35 + r.laneSeed) * 34;
  const target = pointAt(track, r.s + lookAhead, clamp(lane, -52, 52));
  const want = Math.atan2(target.y - r.y, target.x - r.x);
  const diff = angleDiff(want, r.angle);
  const ahead = pointAt(track, r.s + lookAhead + 190, 0);
  const bend = Math.abs(angleDiff(ahead.angle, target.angle));
  // Rubber-banding keeps the pack honest but beatable.
  const gap = player().progress - r.progress;
  const catchUp = clamp(gap / 2600, -0.05, 0.09);
  let throttle = 1;
  if (bend > 0.85 && r.speed > MAX_SPEED * (0.62 + catchUp)) throttle = -0.4;
  else if (bend > 0.5 && r.speed > MAX_SPEED * (0.8 + catchUp)) throttle = 0.15;
  if (Math.abs(r.lat) > TRACK_HALF) throttle = 1;      // get back on the road
  // Item use: boost on straights, shield when threatened, ink when leading.
  if (r.item && r.spinT <= 0 && rng() < dt * 0.55) {
    if (r.item === 'boost' && bend < 0.35) useItem(r);
    else if (r.item === 'star') useItem(r);
    else if (r.item === 'shield' && r.place <= 3) useItem(r);
    else if (r.item === 'ink' && r.place <= 2) useItem(r);
  }
  return { steer: clamp(diff * 2.1, -1, 1), throttle, drift: bend > 0.95 && r.speed > 380 };
}

function playerInput() {
  const left = keys.ArrowLeft || keys.KeyA;
  const right = keys.ArrowRight || keys.KeyD;
  const up = keys.ArrowUp || keys.KeyW;
  const down = keys.ArrowDown || keys.KeyS;
  // Mouse steering: hold the button and point where you want to go.
  let steer = (right ? 1 : 0) - (left ? 1 : 0);
  let throttle = (up ? 1 : 0) - (down ? 1 : 0);
  if (mouse.down && state === 'race') {
    const me = player();
    const sx = VIEW_W / 2 + (me.x - camera.x) * camera.zoom;
    const sy = VIEW_H / 2 + (me.y - camera.y) * camera.zoom;
    const want = Math.atan2(mouse.y - sy, mouse.x - sx);
    steer = clamp(angleDiff(want, me.angle) * 2.2, -1, 1);
    throttle = 1;
  }
  return { steer, throttle, drift: !!(keys.ShiftLeft || keys.ShiftRight) };
}

function collideKarts() {
  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      const a = racers[i], b = racers[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > 52 * 52 || d2 === 0) continue;
      const d = Math.sqrt(d2), push = (52 - d) / 2;
      const ux = dx / d, uy = dy / d;
      a.x -= ux * push; a.y -= uy * push;
      b.x += ux * push; b.y += uy * push;
      // A star kart barges through; everyone else trades a little speed.
      const aStar = a.starT > 0, bStar = b.starT > 0;
      if (aStar && !bStar && b.shieldT <= 0) { b.spinT = Math.max(b.spinT, 1.1); if (b.player) sfx.spin(); }
      else if (bStar && !aStar && a.shieldT <= 0) { a.spinT = Math.max(a.spinT, 1.1); if (a.player) sfx.spin(); }
      else {
        const avg = (a.speed + b.speed) / 2;
        a.speed = lerp(a.speed, avg, 0.35);
        b.speed = lerp(b.speed, avg, 0.35);
        if ((a.player || b.player) && Math.abs(a.speed - b.speed) > 90) sfx.bump();
      }
    }
  }
}

function checkPickupsAndSlicks(dt) {
  for (const crate of crates) {
    if (crate.taken > 0) { crate.taken -= dt; continue; }
    for (const r of racers) {
      if (r.item || r.finished) continue;
      const dx = r.x - crate.x, dy = r.y - crate.y;
      if (dx * dx + dy * dy < 46 * 46) {
        r.item = rollItem(r.place);
        crate.taken = 6;
        burst(crate.x, crate.y, '#ffd98a', 14);
        if (r.player) { sfx.pickup(); say(`${ITEMS[r.item].label} READY — SPACE`, 1.6); }
        break;
      }
    }
  }
  for (const slick of slicks) {
    slick.life -= dt;
    for (const r of racers) {
      if (r.name === slick.owner || r.spinT > 0 || r.finished) continue;
      const dx = r.x - slick.x, dy = r.y - slick.y;
      if (dx * dx + dy * dy < slick.r * slick.r) {
        if (r.shieldT > 0 || r.starT > 0) { slick.life = 0; burst(slick.x, slick.y, '#bfe3ff', 10); }
        else {
          r.spinT = 1.5;
          slick.life = 0;
          burst(r.x, r.y, '#5a4a8a', 16);
          if (r.player) { say('INKED!', 1.6); sfx.spin(); }
        }
      }
    }
  }
  slicks = slicks.filter((s) => s.life > 0);
}

function updatePlaces() {
  const sorted = [...racers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  sorted.forEach((r, i) => { r.place = i + 1; });
  return sorted;
}

const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 10 <= 3 && ![11, 12, 13].includes(n % 100) ? n % 10 : 0]}`;
const fmtTime = (t) => {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
};

// ------------------------------------------------------------- particles ---
function spawnSmoke(r) {
  particles.push({
    x: r.x - Math.cos(r.angle) * 22, y: r.y - Math.sin(r.angle) * 22,
    vx: (rng() - 0.5) * 40, vy: (rng() - 0.5) * 40,
    life: 0.55, max: 0.55, size: 9 + rng() * 10, color: 'rgba(240,240,245,', grow: 26,
  });
}
function spawnFlames(r) {
  const back = r.angle + Math.PI;
  particles.push({
    x: r.x + Math.cos(back) * 30, y: r.y + Math.sin(back) * 30,
    vx: Math.cos(back) * 190 + (rng() - 0.5) * 60,
    vy: Math.sin(back) * 190 + (rng() - 0.5) * 60,
    life: 0.3, max: 0.3, size: 13 + rng() * 9,
    color: rng() < 0.5 ? 'rgba(255,150,40,' : 'rgba(255,210,80,', grow: -18,
  });
}
function spawnSparkle(r) {
  particles.push({
    x: r.x + (rng() - 0.5) * 56, y: r.y + (rng() - 0.5) * 56,
    vx: 0, vy: -46, life: 0.5, max: 0.5, size: 4 + rng() * 4,
    color: 'rgba(255,220,90,', grow: 0,
  });
}
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, sp = 60 + rng() * 190;
    particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: 0.55, max: 0.55, size: 4 + rng() * 5, color: hexToRgbaPrefix(color), grow: 0,
    });
  }
}
function hexToRgbaPrefix(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},`;
}
function stepParticles(dt) {
  for (const p of particles) {
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 1 - dt * 2.2; p.vy *= 1 - dt * 2.2;
    p.size = Math.max(1, p.size + p.grow * dt);
  }
  particles = particles.filter((p) => p.life > 0);
}

// ------------------------------------------------------------- drawing -----
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawKart(r, t) {
  ctx.save();
  ctx.translate(r.x, r.y);
  // shadow
  ctx.fillStyle = 'rgba(12,16,34,0.38)';
  ctx.beginPath(); ctx.ellipse(4, 7, 34, 21, r.angle, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(r.angle);
  const squash = r.boostT > 0 ? 1 + Math.sin(t * 40) * 0.02 : 1;
  ctx.scale(squash, 1);

  // wheels (front pair turns with the steering)
  ctx.fillStyle = '#191b24';
  for (const [wx, wy, front] of [[19, -19, 1], [19, 19, 1], [-19, -20, 0], [-19, 20, 0]]) {
    ctx.save(); ctx.translate(wx, wy);
    if (front) ctx.rotate(r.steerVis * 0.45);
    roundRect(-9, -6, 18, 12, 4); ctx.fill();
    ctx.fillStyle = '#c8cedd';
    ctx.beginPath(); ctx.arc(0, 0, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#191b24';
    ctx.restore();
  }
  // rear wing
  ctx.fillStyle = r.trim;
  roundRect(-34, -24, 11, 48, 4); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(-34, -24, 4, 48);
  // body shell: tapered nose, wide hips
  const bodyGrad = ctx.createLinearGradient(-30, 0, 34, 0);
  bodyGrad.addColorStop(0, shade(r.body, -34));
  bodyGrad.addColorStop(0.55, r.body);
  bodyGrad.addColorStop(1, shade(r.body, 30));
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(36, 0);
  ctx.quadraticCurveTo(34, -13, 18, -16);
  ctx.quadraticCurveTo(-2, -21, -22, -20);
  ctx.quadraticCurveTo(-32, -18, -32, 0);
  ctx.quadraticCurveTo(-32, 18, -22, 20);
  ctx.quadraticCurveTo(-2, 21, 18, 16);
  ctx.quadraticCurveTo(34, 13, 36, 0);
  ctx.fill();
  ctx.strokeStyle = 'rgba(10,10,24,0.45)'; ctx.lineWidth = 2; ctx.stroke();
  // nose stripe + side pods
  ctx.fillStyle = r.trim;
  ctx.beginPath();
  ctx.moveTo(35, 0); ctx.quadraticCurveTo(26, -6, 12, -6);
  ctx.lineTo(12, 6); ctx.quadraticCurveTo(26, 6, 35, 0); ctx.fill();
  roundRect(-16, -23, 30, 8, 4); ctx.fill();
  roundRect(-16, 15, 30, 8, 4); ctx.fill();
  // cockpit + driver
  ctx.fillStyle = '#22263a';
  ctx.beginPath(); ctx.ellipse(-6, 0, 15, 11.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = shade(r.body, -18);                       // race suit shoulders
  ctx.beginPath(); ctx.ellipse(-11, 0, 9, 10, 0, 0, Math.PI * 2); ctx.fill();
  const helm = ctx.createRadialGradient(-2, -4, 2, -2, 0, 12);
  helm.addColorStop(0, shade(r.helmet, 36));
  helm.addColorStop(1, r.helmet);
  ctx.fillStyle = helm;
  ctx.beginPath(); ctx.arc(-2, 0, 10.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = r.body;                                   // helmet stripe
  ctx.fillRect(-12, -2.6, 20, 5.2);
  ctx.fillStyle = '#141824';                                // visor
  ctx.beginPath(); ctx.ellipse(5.5, 0, 4.6, 7.4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(160,220,255,0.75)';
  ctx.beginPath(); ctx.ellipse(7, -2.6, 2, 3.4, 0, 0, Math.PI * 2); ctx.fill();
  // exhausts
  ctx.fillStyle = '#9aa2b5';
  ctx.fillRect(-36, -9, 6, 5); ctx.fillRect(-36, 4, 6, 5);
  ctx.restore();

  // shield bubble / star aura (unrotated, around the kart)
  if (r.shieldT > 0) {
    ctx.strokeStyle = `rgba(110,205,255,${0.55 + Math.sin(t * 6) * 0.2})`;
    ctx.lineWidth = 3.5;
    ctx.fillStyle = 'rgba(110,205,255,0.13)';
    ctx.beginPath(); ctx.arc(r.x, r.y, 46, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  if (r.starT > 0) {
    const glow = ctx.createRadialGradient(r.x, r.y, 6, r.x, r.y, 62);
    glow.addColorStop(0, 'rgba(255,220,90,0.5)');
    glow.addColorStop(1, 'rgba(255,220,90,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(r.x, r.y, 62, 0, Math.PI * 2); ctx.fill();
  }
  if (r.player && state !== 'title') {
    // bouncing marker so you never lose yourself in the pack
    const bob = Math.sin(t * 5) * 4;
    ctx.fillStyle = '#ffd23c';
    ctx.strokeStyle = 'rgba(90,50,0,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(r.x, r.y - 42 + bob);
    ctx.lineTo(r.x - 14, r.y - 66 + bob);
    ctx.lineTo(r.x + 14, r.y - 66 + bob);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (!r.player) {
    ctx.font = '700 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(10,12,28,0.55)';
    const w = ctx.measureText(r.name).width + 12;
    roundRect(r.x - w / 2, r.y - 58, w, 18, 9); ctx.fill();
    ctx.fillStyle = '#f4f0e2';
    ctx.fillText(r.name, r.x, r.y - 44.5);
  }
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => clamp(v + amt, 0, 255);
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}

function drawCrate(crate, t) {
  if (crate.taken > 0) return;
  const bob = Math.sin(t * 3.2 + crate.bob) * 4;
  const glow = ctx.createRadialGradient(crate.x, crate.y, 2, crate.x, crate.y, 52);
  glow.addColorStop(0, 'rgba(255,205,110,0.55)');
  glow.addColorStop(1, 'rgba(255,205,110,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(crate.x, crate.y, 52, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(crate.x, crate.y + bob);
  ctx.rotate(Math.sin(t * 2 + crate.bob) * 0.14);
  // paper lantern item box
  const g = ctx.createLinearGradient(0, -22, 0, 22);
  g.addColorStop(0, '#ffe9b0'); g.addColorStop(0.5, '#ffbe55'); g.addColorStop(1, '#f08a2e');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(0, 0, 19, 23, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(150,70,20,0.75)'; ctx.lineWidth = 1.8;
  for (const f of [-0.62, -0.3, 0, 0.3, 0.62]) {
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(2, 19 * Math.sqrt(1 - f * f)), 23, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#8a3b1d';
  ctx.fillRect(-8, -27, 16, 5); ctx.fillRect(-8, 22, 16, 5);
  ctx.fillStyle = '#7c2d12';
  ctx.font = '900 24px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('?', 0, 1);
  ctx.restore();
  ctx.textBaseline = 'alphabetic';
}

function drawSlick(slick, t) {
  ctx.save();
  ctx.translate(slick.x, slick.y);
  ctx.fillStyle = 'rgba(38,28,74,0.88)';
  ctx.beginPath();
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const rr = slick.r * (0.78 + 0.3 * Math.sin(a * 3 + slick.x));
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr * 0.72;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = `rgba(150,130,255,${0.25 + Math.sin(t * 4) * 0.1})`;
  ctx.beginPath(); ctx.ellipse(-slick.r * 0.3, -slick.r * 0.25, slick.r * 0.34, slick.r * 0.16, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawWorld(t) {
  const me = state === 'title' ? racers[0] : player();
  const targetZoom = state === 'title' ? 0.62 : 1.02 - clamp(Math.abs(me.speed) / MAX_SPEED, 0, 1) * 0.14;
  camera.zoom = lerp(camera.zoom, targetZoom, 0.05);
  const lookX = me.x + Math.cos(me.angle) * clamp(me.speed, 0, 520) * 0.22;
  const lookY = me.y + Math.sin(me.angle) * clamp(me.speed, 0, 520) * 0.22;
  camera.x = lerp(camera.x, lookX, 0.09);
  camera.y = lerp(camera.y, lookY, 0.09);
  const halfW = VIEW_W / 2 / camera.zoom, halfH = VIEW_H / 2 / camera.zoom;
  camera.x = clamp(camera.x, halfW - 160, WORLD.w - halfW + 160);
  camera.y = clamp(camera.y, halfH - 160, WORLD.h - halfH + 160);

  ctx.save();
  ctx.translate(VIEW_W / 2, VIEW_H / 2);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);
  ctx.drawImage(worldCanvas, 0, 0);
  for (const slick of slicks) drawSlick(slick, t);
  for (const crate of crates) drawCrate(crate, t);
  for (const p of particles) {
    ctx.fillStyle = `${p.color}${clamp(p.life / p.max, 0, 1) * 0.75})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  const byY = [...racers].sort((a, b) => a.y - b.y);
  for (const r of byY) drawKart(r, t);
  ctx.restore();

  // dusk colour grade + speed streaks while boosting
  const grade = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  grade.addColorStop(0, 'rgba(64,44,120,0.13)');
  grade.addColorStop(0.5, 'rgba(255,150,80,0.04)');
  grade.addColorStop(1, 'rgba(20,16,60,0.16)');
  ctx.fillStyle = grade;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  if (player().boostT > 0 && state === 'race') {
    ctx.strokeStyle = 'rgba(255,240,210,0.35)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 14; i++) {
      const y = ((i * 173 + t * 1400) % VIEW_H);
      const side = i % 2 === 0 ? 0 : VIEW_W;
      const len = 60 + (i * 37) % 90;
      ctx.beginPath();
      ctx.moveTo(side, y);
      ctx.lineTo(side + (side === 0 ? len : -len), y + 8);
      ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------- HUD ------
function panel(x, y, w, h, alpha = 0.62) {
  ctx.fillStyle = `rgba(13,16,38,${alpha})`;
  roundRect(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,140,0.35)';
  ctx.lineWidth = 1.6; ctx.stroke();
}
function hudText(text, x, y, size, color = '#f8f4e8', align = 'left', weight = 800) {
  ctx.font = `${weight} ${size}px "Trebuchet MS", "Segoe UI", sans-serif`;
  ctx.textAlign = align;
  ctx.fillStyle = 'rgba(8,10,26,0.65)';
  ctx.fillText(text, x + 2, y + 2);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawMinimap() {
  const mw = 252, mh = 180, mx = VIEW_W - mw - 22, my = VIEW_H - mh - 22;
  panel(mx, my, mw, mh, 0.58);
  const sx = (mw - 28) / WORLD.w, sy = (mh - 28) / WORLD.h;
  const px = (x) => mx + 14 + x * sx, py = (y) => my + 14 + y * sy;
  ctx.beginPath();
  track.samples.forEach((a, i) => { if (i === 0) ctx.moveTo(px(a.x), py(a.y)); else ctx.lineTo(px(a.x), py(a.y)); });
  ctx.closePath();
  ctx.strokeStyle = 'rgba(248,244,232,0.9)';
  ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.strokeStyle = '#4a4f63'; ctx.lineWidth = 4.4; ctx.stroke();
  const start = pointAt(track, 0, 0);
  ctx.fillStyle = '#ffd23c';
  ctx.fillRect(px(start.x) - 3, py(start.y) - 3, 6, 6);
  for (const r of racers) {
    ctx.fillStyle = r.body;
    ctx.strokeStyle = r.player ? '#ffffff' : 'rgba(10,12,28,0.8)';
    ctx.lineWidth = r.player ? 2.6 : 1.4;
    ctx.beginPath(); ctx.arc(px(r.x), py(r.y), r.player ? 7 : 5.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  hudText('LANTERN BAY', mx + mw / 2, my + 20, 12.5, 'rgba(255,225,170,0.9)', 'center', 700);
}

function drawHUD(t) {
  const me = player();
  const sorted = updatePlaces();

  // lap + time, top left
  panel(20, 18, 252, 92);
  hudText(`LAP ${clamp(me.lap, 1, TOTAL_LAPS)} / ${TOTAL_LAPS}`, 38, 60, 37, me.lap >= TOTAL_LAPS ? '#ffd23c' : '#f8f4e8');
  hudText(`TIME ${fmtTime(raceT)}${me.bestLap ? `   BEST ${fmtTime(me.bestLap)}` : ''}`, 38, 92, 17, '#cfe0ff', 'left', 700);

  // position, top right
  panel(VIEW_W - 212, 18, 192, 92);
  hudText(ordinal(me.place), VIEW_W - 116, 72, 52, me.place === 1 ? '#ffd23c' : '#f8f4e8', 'center', 900);
  hudText(`of ${racers.length} karts`, VIEW_W - 116, 96, 16, '#cfe0ff', 'center', 700);

  // standings column
  panel(20, 124, 176, 30 + sorted.length * 27, 0.5);
  sorted.forEach((r, i) => {
    const y = 152 + i * 27;
    ctx.fillStyle = r.body;
    roundRect(34, y - 13, 15, 15, 4); ctx.fill();
    hudText(`${i + 1}  ${r.name}`, 58, y, 16.5, r.player ? '#ffd23c' : '#e8ecf8', 'left', r.player ? 900 : 700);
    if (r.finished) hudText('🏁', 168, y, 14, '#fff', 'center', 700);
  });

  // item slot, bottom left
  panel(20, VIEW_H - 128, 106, 106, 0.66);
  if (me.item) {
    const item = ITEMS[me.item];
    const pulse = 1 + Math.sin(t * 6) * 0.05;
    ctx.save();
    ctx.translate(73, VIEW_H - 82); ctx.scale(pulse, pulse);
    ctx.fillStyle = item.color;
    ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3; ctx.stroke();
    hudText(item.icon, 0, 12, 34, '#ffffff', 'center', 900);
    ctx.restore();
    hudText(item.label, 73, VIEW_H - 32, 15, '#ffd98a', 'center', 800);
  } else {
    hudText('?', 73, VIEW_H - 66, 40, 'rgba(200,210,235,0.4)', 'center', 900);
    hudText('NO ITEM', 73, VIEW_H - 32, 13.5, 'rgba(200,210,235,0.55)', 'center', 700);
  }

  // speedometer
  const kmh = Math.round(Math.abs(me.speed) * 0.24);
  panel(140, VIEW_H - 128, 168, 106, 0.5);
  hudText(`${kmh}`, 224, VIEW_H - 62, 52, me.boostT > 0 ? '#ffb03a' : '#f8f4e8', 'center', 900);
  hudText('km/h', 224, VIEW_H - 34, 15, '#cfe0ff', 'center', 700);
  // drift charge bar
  if (me.drift > 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    roundRect(156, VIEW_H - 148, 136, 10, 5); ctx.fill();
    ctx.fillStyle = me.drift > 0.55 ? '#ffb03a' : '#4fc3ff';
    roundRect(156, VIEW_H - 148, 136 * me.drift, 10, 5); ctx.fill();
  }

  drawMinimap();

  if (messageT > 0 && message) {
    const a = clamp(messageT, 0, 1);
    ctx.globalAlpha = a;
    hudText(message, VIEW_W / 2, 128, 44, '#ffd98a', 'center', 900);
    ctx.globalAlpha = 1;
  }
  if (paused) {
    ctx.fillStyle = 'rgba(10,12,30,0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    hudText('PAUSED — P to resume', VIEW_W / 2, VIEW_H / 2, 42, '#f8f4e8', 'center', 900);
  }
}

function drawTitle(t) {
  ctx.fillStyle = 'rgba(16,14,44,0.34)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  hudText('LANTERN BAY', VIEW_W / 2, 168, 92, '#ffe9b0', 'center', 900);
  hudText('G R A N D   P R I X', VIEW_W / 2, 222, 40, '#ffb7d5', 'center', 900);
  hudText('8 karts · 3 laps · item lanterns · drift-boosts', VIEW_W / 2, 268, 24, '#e8ecf8', 'center', 700);
  // start button
  const hover = overButton(mouse.x, mouse.y);
  const g = ctx.createLinearGradient(0, BUTTON.y, 0, BUTTON.y + BUTTON.h);
  g.addColorStop(0, hover ? '#ffb03a' : '#f08a2e');
  g.addColorStop(1, hover ? '#f07818' : '#d95f16');
  ctx.fillStyle = g;
  roundRect(BUTTON.x, BUTTON.y, BUTTON.w, BUTTON.h, 32); ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,210,0.9)'; ctx.lineWidth = 2.5; ctx.stroke();
  hudText('▶  START RACE', VIEW_W / 2, BUTTON.y + 42, 29, '#ffffff', 'center', 900);
  panel(VIEW_W / 2 - 430, 596, 860, 86, 0.55);
  hudText('Drive: ↑↓←→ or WASD  ·  Drift: SHIFT  ·  Use item: SPACE / click  ·  Mouse: hold + point to steer', VIEW_W / 2, 632, 19.5, '#f8f4e8', 'center', 700);
  hudText('Grab glowing lanterns for BOOST ▲  SHIELD ◎  INK ●  STAR ★ — cross the chequers first!', VIEW_W / 2, 662, 19.5, '#ffd98a', 'center', 700);
  // a few decorative lanterns drifting up
  for (let i = 0; i < 9; i++) {
    const x = 90 + i * 140 + Math.sin(t * 0.7 + i * 2.1) * 16;
    const y = 470 - ((t * 22 + i * 67) % 330);
    ctx.fillStyle = 'rgba(255,205,110,0.85)';
    ctx.beginPath(); ctx.ellipse(x, y, 10, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,205,110,0.10)';
    ctx.beginPath(); ctx.arc(x, y, 19, 0, Math.PI * 2); ctx.fill();
  }
}

function drawCountdown() {
  const n = Math.ceil(countT);
  const frac = countT - Math.floor(countT);
  ctx.save();
  ctx.translate(VIEW_W / 2, 238);
  const scale = 1.5 - frac * 0.5;
  ctx.scale(scale, scale);
  hudText(countT > 0.999 ? String(n - 1 === 0 ? 1 : n - 1) : 'GO!', 0, 36, 96, countT > 0.999 ? '#f8f4e8' : '#7ee787', 'center', 900);
  ctx.restore();
  // start lights
  for (let i = 0; i < 3; i++) {
    const lit = countT <= 3 - i;
    ctx.fillStyle = lit ? (countT <= 0.999 ? '#3ddc68' : '#e63b2e') : 'rgba(30,34,54,0.85)';
    ctx.strokeStyle = 'rgba(255,240,210,0.7)'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(VIEW_W / 2 - 70 + i * 70, 150, 24, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
}

function drawResults(t) {
  const me = player();
  const sorted = updatePlaces();
  ctx.fillStyle = 'rgba(12,13,36,0.52)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(VIEW_W / 2 - 330, 66, 660, 438, 0.88);
  hudText(me.place === 1 ? '🏆 YOU WIN LANTERN BAY GP!' : `FINISHED ${ordinal(me.place).toUpperCase()}`, VIEW_W / 2, 128, 40, me.place === 1 ? '#ffd23c' : '#f8f4e8', 'center', 900);
  hudText(`Your time ${fmtTime(me.finishTime || raceT)}${me.bestLap ? ` · best lap ${fmtTime(me.bestLap)}` : ''}`, VIEW_W / 2, 162, 20, '#cfe0ff', 'center', 700);
  sorted.forEach((r, i) => {
    const y = 204 + i * 36;
    if (r.player) { ctx.fillStyle = 'rgba(255,210,60,0.16)'; roundRect(VIEW_W / 2 - 300, y - 26, 600, 34, 9); ctx.fill(); }
    ctx.fillStyle = r.body;
    roundRect(VIEW_W / 2 - 282, y - 20, 22, 22, 6); ctx.fill();
    const medal = ['🥇', '🥈', '🥉'][i] || '';
    hudText(`${i + 1}.  ${r.name} ${medal}`, VIEW_W / 2 - 244, y, 23, r.player ? '#ffd23c' : '#e8ecf8', 'left', r.player ? 900 : 700);
    hudText(r.finished ? fmtTime(r.finishTime) : `lap ${clamp(r.lap, 1, TOTAL_LAPS)}`, VIEW_W / 2 + 282, y, 20, '#cfe0ff', 'right', 700);
  });
  const hover = overButton(mouse.x, mouse.y);
  ctx.fillStyle = hover ? '#ffb03a' : '#f08a2e';
  roundRect(BUTTON.x, BUTTON.y + 62, BUTTON.w, BUTTON.h, 32); ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,210,0.9)'; ctx.lineWidth = 2.5; ctx.stroke();
  hudText('↻  RACE AGAIN (R)', VIEW_W / 2, BUTTON.y + 104, 26, '#ffffff', 'center', 900);
  // confetti
  for (let i = 0; i < 70; i++) {
    const x = (i * 181 + Math.sin(t * 2 + i) * 30) % VIEW_W;
    const y = (i * 97 + t * (60 + (i % 5) * 22)) % VIEW_H;
    ctx.fillStyle = ROSTER[i % ROSTER.length].body;
    ctx.save(); ctx.translate(x, y); ctx.rotate(t * 3 + i);
    ctx.fillRect(-5, -2.5, 10, 5);
    ctx.restore();
  }
}

// ------------------------------------------------------------- main loop ---
let lastTs = performance.now();
let lastCount = 4;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - lastTs) / 1000);
  lastTs = now;
  const t = now / 1000;
  if (shotFrozen) { render(t); return; }
  if (paused) { render(t); return; }

  if (state === 'countdown') {
    const before = Math.ceil(countT);
    countT -= dt;
    const after = Math.ceil(countT);
    if (after !== before && after >= 1) sfx.countBeep();
    if (countT <= 0.999 && lastCount > 0.999) sfx.goBeep();
    lastCount = countT;
    // revving on the grid: karts shiver, drivers ready
    for (const r of racers) r.steerVis = Math.sin(t * 9 + r.laneSeed) * 0.12;
    if (countT <= 0) { state = 'race'; raceT = 0; for (const r of racers) r.lapStart = 0; say('GO!', 0.9); }
  } else if (state === 'race' || state === 'finished') {
    if (state === 'race') raceT += dt;
    for (const r of racers) {
      if (r.finished) { // victory lap cruise
        stepRacer(r, dt, { steer: aiInput(r, dt).steer, throttle: 0.35, drift: false });
      } else if (r.player) {
        stepRacer(r, dt, state === 'race' ? playerInput() : { steer: 0, throttle: 0, drift: false });
      } else {
        stepRacer(r, dt, aiInput(r, dt));
      }
    }
    collideKarts();
    checkPickupsAndSlicks(dt);
    updatePlaces();
  } else if (state === 'title') {
    // attract mode: rivals cruise the circuit behind the title
    for (const r of racers) if (!r.player) stepRacer(r, dt, aiInput(r, dt));
    collideKarts();
  }
  stepParticles(dt);
  messageT = Math.max(0, messageT - dt);
  setEngine(clamp(Math.abs(player().speed) / MAX_SPEED, 0, 1), state === 'race' || state === 'countdown');
  render(t);
}

function render(t) {
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  drawWorld(t);
  if (state === 'title') drawTitle(t);
  else {
    drawHUD(t);
    if (state === 'countdown') drawCountdown();
    if (state === 'finished') drawResults(t);
  }
}

// ------------------------------------------------- screenshot staging ------
// ?shot=grid|race|item|finish stages a deterministic still of the real game
// (same physics and renderer, frozen at a chosen moment) so the entry's
// screenshots show the grid, item play, and the finish honestly.
let shotFrozen = false;
function placeRacer(r, s, lat, lap, speed) {
  const p = pointAt(track, s, lat);
  r.x = p.x; r.y = p.y; r.angle = p.angle; r.hint = p.index;
  r.s = ((s % track.total) + track.total) % track.total;
  r.lat = lat; r.lap = lap; r.speed = speed;
  r.progress = (lap - 1) * track.total + r.s;
  r.finished = false;
}
function simulate(seconds, playerThrottle = 1) {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    raceT += 1 / 60;
    for (const r of racers) {
      if (r.player) {
        const target = pointAt(track, r.s + 210, 0);
        const diff = angleDiff(Math.atan2(target.y - r.y, target.x - r.x), r.angle);
        stepRacer(r, 1 / 60, { steer: clamp(diff * 2.1, -1, 1), throttle: playerThrottle, drift: false });
      } else {
        stepRacer(r, 1 / 60, aiInput(r, 1 / 60));
      }
    }
    collideKarts();
    checkPickupsAndSlicks(1 / 60);
    stepParticles(1 / 60);
  }
  updatePlaces();
}

function stageShot(name) {
  resetRace();
  const me = player();
  if (name === 'grid') {
    state = 'countdown';
    countT = 2.4;                       // two red lights lit, "2" on screen
    camera.x = me.x + 60; camera.y = me.y - 40; camera.zoom = 0.94;
    say('', 0);
  } else if (name === 'race') {
    state = 'race';
    // Mid-pack on lap 2, just before an item row, boost flames lit.
    const base = track.total * 0.302;
    racers.forEach((r, i) => placeRacer(r, base - i * 135 + (r.player ? 260 : 0), [-42, 36, -14, 30, -48, 10, -32, 44][i], 2, 470));
    me.item = 'boost';
    me.boostT = 1.2;
    raceT = 74.36;
    simulate(0.55);
    me.boostT = 1.1;
    for (let k = 0; k < 26; k++) { spawnFlames(me); stepParticles(1 / 60); }
    say('LAP 2 / 3', 2);
    camera.x = me.x; camera.y = me.y; camera.zoom = 0.98;
  } else if (name === 'item') {
    state = 'race';
    // Player with a star aura sweeping past a fresh item row, ink slick out.
    const base = track.total * 0.712;
    racers.forEach((r, i) => placeRacer(r, base - i * 125 + (r.player ? 300 : 0), [38, -36, 10, -46, 44, -8, 30, -40][i], 2, 500));
    me.starT = 4; me.boostT = 2; me.item = 'ink';
    const rival = racers.find((r) => !r.player);
    rival.shieldT = 5;
    slicks.push({ x: me.x - Math.cos(me.angle) * 120, y: me.y - Math.sin(me.angle) * 120, life: 12, owner: 'YOU', r: 36 });
    raceT = 96.12;
    simulate(0.4);
    me.starT = 4; me.boostT = 1.6;
    for (let k = 0; k < 22; k++) { spawnFlames(me); spawnSparkle(me); stepParticles(1 / 60); }
    say('STAR POWER!', 2);
    camera.x = me.x; camera.y = me.y; camera.zoom = 0.98;
  } else if (name === 'finish') {
    state = 'race';
    // Final lap, player first across the chequers, pack right behind.
    racers.forEach((r, i) => placeRacer(r, r.player ? -120 : -330 - i * 115, [-34, 36, -8, 0, -44, 12, -28, 40][i], TOTAL_LAPS, 520));
    me.boostT = 1.4;
    raceT = 141.8;
    simulate(0.5);
    // Freeze the winning moment just past the line with results up.
    me.lap = TOTAL_LAPS + 1;
    me.finished = true;
    me.finishTime = raceT;
    me.bestLap = 45.62;
    finishOrder = [me];
    state = 'finished';
    updatePlaces();
    say('', 0);
    camera.x = me.x; camera.y = me.y; camera.zoom = 0.98;
  }
  shotFrozen = true;
  render(12.34);
  document.title = `shot-ready:${name}`;
}

resetRace();
if (shot) stageShot(shot);
requestAnimationFrame(frame);
