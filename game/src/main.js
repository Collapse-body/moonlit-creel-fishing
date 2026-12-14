// Moonlit Creel — a complete fishing day in one canvas.
// Cast with power + angle into four depth zones, wait for the bite, hook inside
// the window, then reel against a tension bar: keep tension in the safe band
// to gain line, let it hit 100 and the line snaps. Fill the creel, log every
// species, sell the catch at the dock shop and upgrade rod / bait / skiff
// before the day's casts run out and the sun goes down.
// Core loop tuning: charge ping-pongs 0..1, bite wait scales with bait speed
// and cast power, 1.2s hook window, tension +35/s reeling / -25/s slack,
// progress +14/s inside the 30..70 safe band and -8/s outside it.
import { SPECIES, ZONES, UPGRADES, RARITY, RARITY_COLOR } from './data.js';
import { sfx } from './audio.js';

const W = 1280, H = 800, SURFACE = 372;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let seed = (parseInt(params.get('seed') || '7', 10) || 7) >>> 0;
function rng() { // mulberry32
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- state ----------
const G = {
  screen: 'title', // title | play | shop | dayend
  phase: 'idle',   // idle | charging | flying | waiting | biting | reeling | caught | lost
  day: 1, coins: 25, goal: 220, castsLeft: 12, castsTotal: 12,
  creel: [], log: {}, totalCaught: 0, dayCaught: 0, dayEarned: 0, bestKg: 0,
  upgrades: { rod: 0, bait: 0, boat: 0 },
  angle: -0.72, power: 0, powerDir: 1, holding: false,
  bobber: null, fish: null, waitT: 0, biteT: 0, tension: 45, progress: 0,
  struggleDir: 1, struggleT: 0, msg: '', msgT: 0, lastCatch: null,
  time: 0, particles: [], ripples: [], soldToday: 0, shopReturn: 'play',
};
const ROD_TIP = { x: 318, y: 218 };
const ambient = Array.from({ length: 16 }, (_, i) => ({
  x: 420 + rng() * 820, y: 440 + rng() * 290, s: 0.5 + rng() * 0.9,
  dir: rng() < 0.5 ? -1 : 1, sp: 12 + rng() * 26, spIdx: Math.floor(rng() * 6), ph: rng() * 6.28,
}));
const weeds = Array.from({ length: 26 }, () => ({ x: 400 + rng() * 860, h: 50 + rng() * 130, ph: rng() * 6.28 }));
const bubbles = Array.from({ length: 30 }, () => ({ x: 400 + rng() * 860, y: 400 + rng() * 380, r: 1.5 + rng() * 3.5, sp: 8 + rng() * 18 }));

function say(m) { statusEl.textContent = m; }
function toast(m, t = 2.6) { G.msg = m; G.msgT = t; say(m); }
function creelValue() { return G.creel.reduce((s, f) => s + f.value, 0); }
function safeBand() { const w = G.upgrades.rod * 6; return [30 - w, 70 + w]; }

function pickSpecies(zone) {
  const bait = G.upgrades.bait;
  const pool = SPECIES.filter(s => s.zone <= zone);
  const weights = pool.map(s => {
    let w = [100, 42, 15, 4][s.rarity];
    if (s.zone === zone) w *= 2.2; else if (s.zone === zone - 1) w *= 0.8; else w *= 0.35;
    w *= 1 + bait * 0.45 * s.rarity;
    return w;
  });
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) return pool[i]; }
  return pool[0];
}
function makeFish(zone) {
  const sp = pickSpecies(zone);
  const kg = +(sp.kg[0] + rng() * (sp.kg[1] - sp.kg[0])).toFixed(1);
  const sizeFrac = (kg - sp.kg[0]) / Math.max(0.1, sp.kg[1] - sp.kg[0]);
  const value = Math.round(sp.price * (0.7 + sizeFrac * 0.9));
  return { sp, kg, value, zone, x: 0, y: 0, dir: -1, ph: rng() * 6.28 };
}

// ---------- flow ----------
function startDay() {
  G.castsTotal = 12 + G.upgrades.boat * 2;
  G.castsLeft = G.castsTotal;
  G.dayCaught = 0; G.dayEarned = 0; G.soldToday = 0;
  G.phase = 'idle'; G.bobber = null; G.fish = null; G.screen = 'play';
  toast(`Day ${G.day} — earn ${G.goal} coins before your casts run out.`);
}
function cast() {
  const power = G.power;
  const dist = 130 + power * 800;
  const tx = clamp(ROD_TIP.x + Math.cos(G.angle) * dist * 1.05, 430, 1230);
  G.bobber = { x: ROD_TIP.x, y: ROD_TIP.y, sx: ROD_TIP.x, sy: ROD_TIP.y, tx, ty: SURFACE + 4, t: 0, dur: 0.55 + power * 0.5, power };
  G.phase = 'flying'; G.castsLeft--; sfx.cast();
}
function landBobber() {
  const b = G.bobber;
  const zone = Math.max(0, ZONES.findIndex(z => b.tx >= z.x[0] && b.tx < z.x[1]));
  b.zone = zone === -1 ? 3 : zone;
  G.fish = makeFish(b.zone);
  G.fish.x = clamp(b.tx + 190, 460, 1240); G.fish.y = 520 + rng() * 150;
  const baitSpeed = 1 + G.upgrades.bait * 0.35;
  G.waitT = (3 + rng() * 4) / baitSpeed * (1.2 - b.power * 0.4);
  G.phase = 'waiting'; sfx.splash();
  ripple(b.tx, SURFACE + 4, 26); splash(b.tx, SURFACE, 14);
  toast(`Cast into the ${ZONES[b.zone].name}. Watch the bobber…`);
}
function startBite() {
  G.phase = 'biting'; G.biteT = 1.2; sfx.bite();
  ripple(G.bobber.tx, SURFACE + 4, 40);
  toast('BITE! Press SPACE / click to hook!');
}
function hook() {
  G.phase = 'reeling'; G.tension = 45; G.progress = 8;
  G.struggleT = 0; G.struggleDir = 1; sfx.hook();
  splash(G.bobber.tx, SURFACE, 20);
  toast(`Hooked! Hold to reel — keep tension in the green band.`);
}
function loseCatch(why) {
  G.phase = 'lost'; G.lostT = 1.6; sfx.snap();
  toast(why);
}
function landCatch() {
  const f = G.fish;
  G.creel.push(f); G.totalCaught++; G.dayCaught++;
  G.log[f.sp.id] = (G.log[f.sp.id] || 0) + 1;
  G.bestKg = Math.max(G.bestKg, f.kg);
  G.lastCatch = f; G.phase = 'caught'; G.caughtT = 0; sfx.caught();
  splash(360, SURFACE, 26);
  toast(`Caught a ${f.sp.name} — ${f.kg} kg, worth ${f.value} coins! (${G.dayCaught} today)`);
}
function afterCast() {
  G.bobber = null; G.fish = null; G.power = 0;
  if (G.castsLeft <= 0) { endDay(); }
  else { G.phase = 'idle'; }
}
function endDay() {
  G.screen = 'dayend'; G.phase = 'idle'; sfx.dayEnd();
  say(`Day ${G.day} over. Caught ${G.dayCaught}, creel worth ${creelValue()} coins.`);
}
function sellAll() {
  if (!G.creel.length) { toast('Creel is empty — nothing to sell.'); return; }
  const bonus = 1 + G.upgrades.boat * 0.15;
  const sum = Math.round(creelValue() * bonus);
  G.coins += sum; G.dayEarned += sum; G.soldToday += sum;
  toast(`Sold ${G.creel.length} fish for ${sum} coins${bonus > 1 ? ' (skiff bonus included)' : ''}.`);
  G.creel = []; sfx.coin();
}
function buy(id) {
  const up = UPGRADES.find(u => u.id === id);
  const lvl = G.upgrades[id];
  if (lvl >= 3) { toast(`${up.name} is fully upgraded.`); return; }
  const cost = up.costs[lvl];
  if (G.coins < cost) { toast(`Need ${cost} coins for ${up.name} Lv${lvl + 1}.`); return; }
  G.coins -= cost; G.upgrades[id]++; sfx.buy();
  toast(`${up.name} upgraded to Lv${G.upgrades[id]}!`);
}

// ---------- input ----------
function press() {
  if (G.screen === 'title') { G.screen = 'play'; startDay(); return; }
  if (G.screen !== 'play' || SHOT) return; // staged screenshots hold their pose
  if (G.phase === 'idle') { G.phase = 'charging'; G.power = 0; G.powerDir = 1; G.holding = true; }
  else if (G.phase === 'waiting') { loseCatch('Too soon! You yanked the bait away.'); }
  else if (G.phase === 'biting') { hook(); G.holding = true; }
  else if (G.phase === 'reeling') { G.holding = true; }
  else if (G.phase === 'caught' && G.caughtT > 0.5) { afterCast(); }
}
function release() {
  if (G.screen === 'play' && G.phase === 'charging') { G.holding = false; cast(); }
  G.holding = false;
}
addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'enter') { e.preventDefault(); press(); }
  if (k === 's' && G.screen === 'play' && (G.phase === 'idle')) { G.shopReturn = 'play'; G.screen = 'shop'; sfx.click(); }
  if (k === 'escape' && G.screen === 'shop') closeShop();
  if (G.screen === 'shop' && ['1', '2', '3'].includes(k)) buy(UPGRADES[+k - 1].id);
  if (k === 'v' && G.screen === 'shop') sellAll();
  if (G.screen === 'dayend' && k === 'enter') nextDay();
  keys[k] = true;
});
addEventListener('keyup', e => {
  const k = e.key.toLowerCase(); keys[k] = false;
  if (k === ' ' || k === 'enter') release();
});
const keys = {};
let mouse = { x: 0, y: 0 };
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
}
canvas.addEventListener('pointerdown', e => {
  const p = toGame(e); mouse = p;
  if (handleClick(p.x, p.y)) return;
  press();
});
addEventListener('pointerup', () => release());
canvas.addEventListener('pointermove', e => { mouse = toGame(e); });

const buttons = [];
function button(x, y, w, h, label, fn, opts = {}) {
  buttons.push({ x, y, w, h, fn });
  ctx.fillStyle = opts.fill || 'rgba(16,52,80,.92)';
  roundRect(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = opts.stroke || '#f2c14e'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = opts.color || '#fff7e0';
  ctx.font = `bold ${opts.size || 20}px Georgia, serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 1);
}
function handleClick(x, y) {
  for (const b of buttons) if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) { b.fn(); return true; }
  return false;
}
function closeShop() {
  if (G.shopReturn === 'dayend') { G.screen = 'dayend'; }
  else { G.screen = 'play'; if (G.castsLeft <= 0 && G.phase === 'idle') endDay(); }
}
function nextDay() {
  sellAllSilent();
  G.day++; G.goal = Math.round(G.goal * 1.45);
  startDay();
}
function sellAllSilent() {
  if (!G.creel.length) return;
  const sum = Math.round(creelValue() * (1 + G.upgrades.boat * 0.15));
  G.coins += sum; G.dayEarned += sum; G.creel = [];
}

// ---------- fx ----------
function ripple(x, y, r) { G.ripples.push({ x, y, r: 4, max: r, a: 0.8 }); }
function splash(x, y, n) {
  for (let i = 0; i < n; i++) G.particles.push({
    x, y, vx: (rng() - 0.5) * 220, vy: -60 - rng() * 190, life: 0.5 + rng() * 0.4, r: 1.5 + rng() * 3,
  });
}

// ---------- update ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(dt); draw();
  requestAnimationFrame(frame);
}
function update(dt) {
  G.time += dt;
  if (G.msgT > 0) G.msgT -= dt;
  for (const a of ambient) {
    a.x += a.dir * a.sp * dt;
    if (a.x < 410) a.dir = 1; if (a.x > 1250) a.dir = -1;
  }
  for (const b of bubbles) { b.y -= b.sp * dt; if (b.y < SURFACE + 14) { b.y = 770; b.x = 400 + rng() * 860; } }
  G.particles = G.particles.filter(p => (p.life -= dt) > 0);
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt; }
  G.ripples = G.ripples.filter(r => (r.a -= dt * 0.9) > 0);
  for (const r of G.ripples) r.r += (r.max - r.r) * dt * 3;
  if (G.screen !== 'play' || SHOT) return; // staged screenshots hold their pose

  if (G.phase === 'idle' || G.phase === 'charging') {
    if (keys['arrowleft'] || keys['a']) G.angle = clamp(G.angle - dt * 0.7, -1.15, -0.25);
    if (keys['arrowright'] || keys['d']) G.angle = clamp(G.angle + dt * 0.7, -1.15, -0.25);
  }
  if (G.phase === 'charging') {
    G.power += G.powerDir * dt * 0.85;
    if (G.power >= 1) { G.power = 1; G.powerDir = -1; }
    if (G.power <= 0) { G.power = 0; G.powerDir = 1; }
  } else if (G.phase === 'flying') {
    const b = G.bobber; b.t += dt / b.dur;
    const t = Math.min(1, b.t);
    b.x = lerp(b.sx, b.tx, t);
    b.y = lerp(b.sy, b.ty, t) - Math.sin(t * Math.PI) * (120 + b.power * 130);
    if (b.t >= 1) landBobber();
  } else if (G.phase === 'waiting') {
    const f = G.fish, b = G.bobber;
    f.x = lerp(f.x, b.tx + 34, dt * 0.55);
    f.y = lerp(f.y, SURFACE + 66, dt * 0.8);
    f.dir = f.x > b.tx ? -1 : 1;
    if (rng() < dt * 0.7) ripple(b.tx + (rng() - 0.5) * 30, SURFACE + 5, 18);
    G.waitT -= dt;
    if (G.waitT <= 0) startBite();
  } else if (G.phase === 'biting') {
    G.biteT -= dt;
    G.fish.x = G.bobber.tx + 18; G.fish.y = SURFACE + 44;
    if (G.biteT <= 0) loseCatch('It spat the hook and slipped away…');
  } else if (G.phase === 'reeling') {
    const f = G.fish;
    G.struggleT -= dt;
    if (G.struggleT <= 0) { G.struggleT = 0.7 + rng() * 0.7; G.struggleDir = rng() < 0.55 ? 1 : -1; }
    const rodResist = 1 - G.upgrades.rod * 0.13;
    if (G.holding) G.tension += 35 * rodResist * dt;
    else G.tension -= 25 * dt;
    G.tension += G.struggleDir * f.sp.fight * 13 * dt;
    G.tension = clamp(G.tension, 0, 100);
    const [lo, hi] = safeBand();
    if (G.tension >= lo && G.tension <= hi) G.progress += 14 * dt;
    else G.progress -= 8 * dt;
    G.progress = clamp(G.progress, 0, 100);
    const bx = G.bobber.tx;
    f.x = lerp(bx + 30, 392, G.progress / 100) + Math.sin(G.time * 9) * 7;
    f.y = lerp(SURFACE + 58, SURFACE + 6, G.progress / 100) + Math.sin(G.time * 13) * 5;
    f.dir = -1;
    if (rng() < dt * 6) splash(f.x, SURFACE + 2, 2);
    if (G.tension >= 100) loseCatch('SNAP! The line broke under the strain.');
    else if (G.tension <= 0 || G.progress <= 0) loseCatch('Slack line — the fish shook free.');
    else if (G.progress >= 100) landCatch();
  } else if (G.phase === 'caught') {
    G.caughtT += dt;
    if (G.caughtT > 3.2) afterCast();
  } else if (G.phase === 'lost') {
    G.lostT -= dt;
    if (G.fish) { G.fish.x += 130 * dt; G.fish.y += 40 * dt; G.fish.dir = 1; }
    if (G.lostT <= 0) afterCast();
  }
}

// ---------- drawing helpers ----------
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function panel(x, y, w, h, alpha = 0.93) {
  ctx.fillStyle = `rgba(9,34,56,${alpha})`;
  roundRect(x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = 'rgba(242,193,78,.85)'; ctx.lineWidth = 2; ctx.stroke();
}
function text(str, x, y, size = 20, color = '#fff7e0', align = 'left', bold = false, font = 'Georgia, serif') {
  ctx.fillStyle = color; ctx.font = `${bold ? 'bold ' : ''}${size}px ${font}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
function drawFish(x, y, s, sp, dir, ph, alpha = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(dir * s, s); ctx.globalAlpha = alpha;
  const wag = Math.sin(G.time * 7 + ph) * 0.16;
  // tail
  ctx.fillStyle = sp.fin;
  ctx.beginPath(); ctx.moveTo(-34, 0);
  ctx.lineTo(-56, -18 + wag * 30); ctx.lineTo(-50, 0); ctx.lineTo(-56, 18 + wag * 30);
  ctx.closePath(); ctx.fill();
  // body
  const long = sp.pattern === 'eel' ? 1.45 : 1;
  ctx.fillStyle = sp.body;
  ctx.beginPath(); ctx.ellipse(0, 0, 40 * long, sp.pattern === 'eel' ? 11 : 19, 0, 0, 6.29); ctx.fill();
  // belly
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.beginPath(); ctx.ellipse(4, 8, 30 * long, 9, 0, 0, 6.29); ctx.fill();
  // patterns
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0, 0, 40 * long, sp.pattern === 'eel' ? 11 : 19, 0, 0, 6.29); ctx.clip();
  ctx.fillStyle = sp.stripe;
  if (sp.pattern === 'bands') for (const bx of [-22, -6, 10]) ctx.fillRect(bx, -20, 8, 40);
  if (sp.pattern === 'line') ctx.fillRect(-40, -3, 80, 6);
  if (sp.pattern === 'spots') for (const [sx, sy] of [[-20,-6],[-4,4],[12,-8],[22,5],[-12,9]]) { ctx.beginPath(); ctx.arc(sx, sy, 4, 0, 6.29); ctx.fill(); }
  if (sp.pattern === 'patches') for (const [sx, sy, r] of [[-18,-4,11],[8,6,13],[24,-7,8]]) { ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.29); ctx.fill(); }
  if (sp.pattern === 'plates') for (const bx of [-26,-12,2,16]) { ctx.beginPath(); ctx.arc(bx, -12, 7, 0, 6.29); ctx.fill(); }
  ctx.restore();
  // dorsal + pectoral fins
  ctx.fillStyle = sp.fin;
  ctx.beginPath(); ctx.moveTo(-14, -15); ctx.quadraticCurveTo(2, -30, 16, -14); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(8, 8); ctx.quadraticCurveTo(20, 22, 4, 22); ctx.closePath(); ctx.fill();
  // gill + eye + mouth
  ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(20, 0, 13, -1.1, 1.1); ctx.stroke();
  ctx.fillStyle = '#10222e'; ctx.beginPath(); ctx.arc(28, -5, 3.6, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(29.2, -6.2, 1.3, 0, 6.29); ctx.fill();
  if (sp.pattern === 'glow') {
    ctx.strokeStyle = sp.stripe; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(26, -14); ctx.quadraticCurveTo(44, -34, 52, -22); ctx.stroke();
    const g = ctx.createRadialGradient(52, -20, 1, 52, -20, 26);
    g.addColorStop(0, 'rgba(247,231,51,.95)'); g.addColorStop(1, 'rgba(247,231,51,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(52, -20, 26, 0, 6.29); ctx.fill();
  }
  ctx.restore();
}
function drawScene() {
  const dayFrac = G.screen === 'title' ? 0.25 : 1 - G.castsLeft / Math.max(1, G.castsTotal);
  // sky
  const sky = ctx.createLinearGradient(0, 0, 0, SURFACE);
  sky.addColorStop(0, dayFrac > 0.75 ? '#2b3a67' : '#7ec8e3');
  sky.addColorStop(0.55, dayFrac > 0.75 ? '#7a4a7e' : '#bfe6f2');
  sky.addColorStop(1, dayFrac > 0.6 ? '#f2a65a' : '#fdf3d8');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, SURFACE);
  // sun travelling across the day
  const sunX = lerp(180, 1120, dayFrac), sunY = 250 - Math.sin(dayFrac * Math.PI) * 165;
  const sg = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 110);
  sg.addColorStop(0, 'rgba(255,236,170,.95)'); sg.addColorStop(0.35, 'rgba(255,205,110,.55)'); sg.addColorStop(1, 'rgba(255,205,110,0)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sunX, sunY, 110, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(sunX, sunY, 34, 0, 6.29); ctx.fill();
  // clouds
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  for (const [cx, cy, s] of [[210, 84, 1], [560, 58, 0.75], [900, 100, 1.15], [1150, 52, 0.7]]) {
    const x = ((cx + G.time * 6 * s) % 1420) - 70;
    for (const [ox, oy, r] of [[0, 0, 34], [36, 6, 26], [-38, 8, 24], [8, -14, 26]]) {
      ctx.beginPath(); ctx.ellipse(x + ox * s, cy + oy * s, r * s, r * 0.55 * s, 0, 0, 6.29); ctx.fill();
    }
  }
  // mountains + lighthouse
  ctx.fillStyle = 'rgba(74,105,140,.75)';
  ctx.beginPath(); ctx.moveTo(0, SURFACE);
  for (const [x, y] of [[0,300],[150,190],[300,290],[470,165],[640,285],[820,205],[990,300],[1280,240],[1280,SURFACE]]) ctx.lineTo(x, y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(46,74,105,.9)';
  ctx.beginPath(); ctx.moveTo(0, SURFACE);
  for (const [x, y] of [[0,340],[220,255],[430,335],[700,260],[950,340],[1280,300],[1280,SURFACE]]) ctx.lineTo(x, y);
  ctx.closePath(); ctx.fill();
  // lighthouse rock (right)
  ctx.fillStyle = '#3d4a57';
  ctx.beginPath(); ctx.moveTo(1140, SURFACE); ctx.lineTo(1185, 300); ctx.lineTo(1245, 300); ctx.lineTo(1280, SURFACE); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f4f1e6'; ctx.fillRect(1202, 196, 30, 108);
  ctx.fillStyle = '#c0392b'; ctx.fillRect(1202, 222, 30, 20); ctx.fillRect(1202, 262, 30, 20);
  ctx.fillStyle = '#263238'; ctx.fillRect(1198, 182, 38, 16);
  ctx.fillStyle = '#ffd54f'; ctx.fillRect(1208, 186, 18, 10);
  ctx.beginPath(); ctx.moveTo(1196, 182); ctx.lineTo(1217, 162); ctx.lineTo(1238, 182); ctx.closePath();
  ctx.fillStyle = '#263238'; ctx.fill();
  // underwater
  const sea = ctx.createLinearGradient(0, SURFACE, 0, H);
  sea.addColorStop(0, '#2e86ab'); sea.addColorStop(0.4, '#1b5e7d'); sea.addColorStop(1, '#0a2e4a');
  ctx.fillStyle = sea; ctx.fillRect(0, SURFACE, W, H - SURFACE);
  // zone tints + labels
  ZONES.forEach((z, i) => {
    ctx.fillStyle = z.color; ctx.fillRect(z.x[0], SURFACE, z.x[1] - z.x[0], H - SURFACE);
    if (G.screen !== 'title') text(z.name, (z.x[0] + z.x[1]) / 2, H - 22, 15, 'rgba(255,247,224,.75)', 'center', true);
    ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.setLineDash([4, 7]);
    ctx.beginPath(); ctx.moveTo(z.x[0], SURFACE + 8); ctx.lineTo(z.x[0], H - 40); ctx.stroke(); ctx.setLineDash([]);
  });
  // light rays
  ctx.fillStyle = 'rgba(255,240,190,.07)';
  for (let i = 0; i < 5; i++) {
    const x = 480 + i * 180 + Math.sin(G.time * 0.4 + i) * 16;
    ctx.beginPath(); ctx.moveTo(x, SURFACE); ctx.lineTo(x + 70, SURFACE); ctx.lineTo(x + 150, H); ctx.lineTo(x + 30, H); ctx.closePath(); ctx.fill();
  }
  // seabed, rocks, coral, weeds
  ctx.fillStyle = '#123c55';
  ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 80) ctx.lineTo(x, 752 + Math.sin(x * 0.012) * 16);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(64,180,140,.8)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  for (const wd of weeds) {
    ctx.beginPath(); ctx.moveTo(wd.x, 772);
    ctx.quadraticCurveTo(wd.x + Math.sin(G.time + wd.ph) * 14, 772 - wd.h * 0.6, wd.x + Math.sin(G.time * 1.3 + wd.ph) * 22, 772 - wd.h);
    ctx.stroke();
  }
  for (const [x, c] of [[520, '#ff8fa3'], [760, '#ffb26b'], [1010, '#c39bd3'], [1180, '#ff8fa3']]) {
    ctx.strokeStyle = c; ctx.lineWidth = 6;
    for (const a of [-0.6, -0.2, 0.25, 0.65]) {
      ctx.beginPath(); ctx.moveTo(x, 776);
      ctx.quadraticCurveTo(x + Math.sin(a) * 26, 748, x + Math.sin(a) * 44, 724 - Math.cos(a) * 14); ctx.stroke();
    }
  }
  ctx.fillStyle = 'rgba(255,255,255,.5)';
  for (const b of bubbles) { ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.29); ctx.fill(); }
  // ambient fish
  for (const a of ambient) drawFish(a.x, a.y + Math.sin(G.time * 1.6 + a.ph) * 7, a.s * 0.62, SPECIES[a.spIdx], a.dir, a.ph, 0.75);
  // surface waves
  ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 3;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 16) {
    const y = SURFACE + Math.sin(x * 0.03 + G.time * 2.4) * 3.2;
    x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(190,235,250,.28)'; ctx.fillRect(0, SURFACE, W, 10);
  // ripples + particles
  for (const r of G.ripples) {
    ctx.strokeStyle = `rgba(255,255,255,${Math.max(0, r.a)})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.26, 0, 0, 6.29); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(230,248,255,.95)';
  for (const p of G.particles) { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.29); ctx.fill(); }
}
function drawBoatAndFisher() {
  const bob = Math.sin(G.time * 1.7) * 4;
  const bx = 150, by = SURFACE + bob;
  // reflection
  ctx.fillStyle = 'rgba(20,50,75,.35)';
  ctx.beginPath(); ctx.ellipse(bx + 95, by + 34, 130, 15, 0, 0, 6.29); ctx.fill();
  // hull
  ctx.fillStyle = '#7a4a2b';
  ctx.beginPath(); ctx.moveTo(bx - 18, by - 26); ctx.lineTo(bx + 228, by - 26);
  ctx.lineTo(bx + 192, by + 26); ctx.lineTo(bx + 26, by + 26); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#96603a'; ctx.fillRect(bx - 24, by - 38, 258, 15);
  ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = 2;
  for (const yy of [-12, 2, 15]) { ctx.beginPath(); ctx.moveTo(bx + 4, by + yy); ctx.lineTo(bx + 208, by + yy); ctx.stroke(); }
  text('MOONLIT', bx + 104, by + 3, 16, '#f7e3b0', 'center', true);
  // lantern post
  ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(bx + 18, by - 36); ctx.lineTo(bx + 18, by - 104); ctx.stroke();
  const lg = ctx.createRadialGradient(bx + 18, by - 112, 2, bx + 18, by - 112, 52);
  lg.addColorStop(0, 'rgba(255,214,110,.95)'); lg.addColorStop(1, 'rgba(255,214,110,0)');
  ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(bx + 18, by - 112, 52, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#ffd66e'; roundRect(bx + 8, by - 124, 20, 24, 4); ctx.fill();
  ctx.strokeStyle = '#4a3220'; ctx.lineWidth = 2; ctx.stroke();
  // creel basket with fish tails
  ctx.fillStyle = '#b07d45';
  ctx.beginPath(); ctx.moveTo(bx + 168, by - 38); ctx.lineTo(bx + 222, by - 38); ctx.lineTo(bx + 212, by - 72); ctx.lineTo(bx + 178, by - 72); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(90,55,20,.7)'; ctx.lineWidth = 2;
  for (const yy of [-48, -60]) { ctx.beginPath(); ctx.moveTo(bx + 172, by + yy); ctx.lineTo(bx + 218, by + yy); ctx.stroke(); }
  if (G.creel.length) {
    const f = G.creel[G.creel.length - 1];
    drawFish(bx + 196, by - 78, 0.42, f.sp, 1, 1);
  }
  text(`🧺 ${G.creel.length}`, bx + 196, by - 96, 17, '#fff7e0', 'center', true);
  // fisher
  const fx = bx + 108, fy = by - 38;
  ctx.strokeStyle = '#2e4057'; ctx.lineWidth = 11; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(fx, fy - 52); ctx.lineTo(fx - 4, fy - 6); ctx.stroke(); // legs-ish torso base
  ctx.fillStyle = '#c75146'; roundRect(fx - 17, fy - 104, 36, 58, 12); ctx.fill(); // coat
  ctx.fillStyle = '#f2c49b'; ctx.beginPath(); ctx.arc(fx + 2, fy - 122, 17, 0, 6.29); ctx.fill(); // head
  ctx.fillStyle = '#e8b64c'; // hat
  ctx.beginPath(); ctx.ellipse(fx + 2, fy - 134, 30, 8, 0, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.ellipse(fx + 2, fy - 142, 17, 12, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#263238'; ctx.beginPath(); ctx.arc(fx + 11, fy - 122, 2.6, 0, 6.29); ctx.fill();
  // arms to rod handle
  const handX = fx + 34, handY = fy - 76;
  ctx.strokeStyle = '#c75146'; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.moveTo(fx + 10, fy - 92); ctx.quadraticCurveTo(fx + 30, fy - 84, handX, handY); ctx.stroke();
  // rod (bends with tension / charging)
  const bend = G.phase === 'reeling' ? G.tension * 0.45 : G.phase === 'charging' ? G.power * 26 : 6;
  const tipX = ROD_TIP.x, tipY = ROD_TIP.y + bob + bend * 0.35;
  ctx.strokeStyle = '#5d3a1a'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(handX - 16, handY + 10);
  ctx.quadraticCurveTo((handX + tipX) / 2, (handY + tipY) / 2 - 26 + bend, tipX, tipY); ctx.stroke();
  ctx.fillStyle = '#37474f'; ctx.beginPath(); ctx.arc(handX + 2, handY + 8, 8, 0, 6.29); ctx.fill();
  return { tipX, tipY };
}
function drawLine(tip) {
  const b = G.bobber;
  if (!b) {
    // idle dangling lure
    const lx = tip.tipX + 26 + Math.sin(G.time * 1.8) * 5, ly = tip.tipY + 74;
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(tip.tipX, tip.tipY); ctx.quadraticCurveTo(tip.tipX + 16, tip.tipY + 42, lx, ly); ctx.stroke();
    ctx.fillStyle = '#e4572e'; ctx.beginPath(); ctx.arc(lx, ly, 6, 0, 6.29); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(lx, ly - 3, 6, Math.PI, 0); ctx.fill();
    return;
  }
  let ex, ey;
  if (G.phase === 'flying') { ex = b.x; ey = b.y; }
  else if ((G.phase === 'reeling' || G.phase === 'biting') && G.fish) { ex = G.fish.x + 34 * -G.fish.dir * -1 - 30; ex = G.fish.x - 34; ey = G.fish.y - 4; }
  else { ex = b.tx; ey = SURFACE + 4 + Math.sin(G.time * 3) * 3; }
  ctx.strokeStyle = G.phase === 'reeling' && G.tension > 82 ? '#ff6b6b' : 'rgba(255,255,255,.92)';
  ctx.lineWidth = G.phase === 'reeling' ? 2.4 : 1.7;
  ctx.beginPath(); ctx.moveTo(tip.tipX, tip.tipY);
  const sag = G.phase === 'reeling' ? 6 : 46;
  ctx.quadraticCurveTo((tip.tipX + ex) / 2, Math.min(tip.tipY, ey) + sag, ex, ey); ctx.stroke();
  if (G.phase !== 'reeling') {
    // bobber
    ctx.fillStyle = '#e4572e'; ctx.beginPath(); ctx.arc(ex, ey, 9, 0, Math.PI); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(ex, ey, 9, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = '#37474f'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(ex, ey - 9); ctx.lineTo(ex, ey - 22); ctx.stroke();
    ctx.fillStyle = '#ffd54f'; ctx.beginPath(); ctx.arc(ex, ey - 24, 4, 0, 6.29); ctx.fill();
  }
  if (G.phase === 'biting') {
    const s = 1 + Math.sin(G.time * 18) * 0.12;
    ctx.save(); ctx.translate(ex, ey - 62); ctx.scale(s, s);
    ctx.fillStyle = '#ffd54f'; ctx.beginPath(); ctx.arc(0, 0, 25, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 3; ctx.stroke();
    text('!', 0, 1, 34, '#c0392b', 'center', true);
    ctx.restore();
  }
}
function drawHUD() {
  panel(18, 14, 852, 58, 0.88);
  text(`☀ Day ${G.day}`, 38, 43, 24, '#fff7e0', 'left', true);
  text(`🎣 Casts ${G.castsLeft}/${G.castsTotal}`, 168, 43, 21, G.castsLeft <= 3 ? '#ffb26b' : '#fff7e0', 'left', true);
  text(`🐟 Caught ${G.dayCaught}`, 352, 43, 21, '#fff7e0', 'left', true);
  text(`🧺 Creel ${G.creel.length} · ${creelValue()}c`, 510, 43, 21, '#bfe6f2', 'left', true);
  text(`🪙 ${G.coins}`, 726, 43, 23, '#ffd66e', 'left', true);
  // goal bar
  panel(884, 14, 378, 58, 0.88);
  const earned = G.dayEarned + creelValue();
  text(`Goal ${earned}/${G.goal}c`, 904, 32, 18, '#fff7e0', 'left', true);
  ctx.fillStyle = 'rgba(255,255,255,.18)'; roundRect(904, 46, 338, 14, 7); ctx.fill();
  ctx.fillStyle = earned >= G.goal ? '#7be495' : '#f2c14e';
  roundRect(904, 46, 338 * clamp(earned / G.goal, 0, 1), 14, 7); ctx.fill();
  if (G.screen === 'play' && G.phase === 'idle')
    button(1092, 86, 170, 48, '🏪 Dock Shop (S)', () => { G.shopReturn = 'play'; G.screen = 'shop'; }, { size: 18 });
}
function drawPrompt() {
  let main = '', sub = '';
  if (G.phase === 'idle') { main = 'Hold SPACE / mouse to charge your cast'; sub = '← → or A/D aim the rod · farther casts reach rarer fish · S opens the shop'; }
  else if (G.phase === 'charging') { main = 'Release to cast!'; sub = 'Power sweeps back and forth — time it for the zone you want'; }
  else if (G.phase === 'flying') { main = 'Away it goes…'; }
  else if (G.phase === 'waiting') { main = 'Waiting for a bite… don’t yank yet'; sub = 'A fish is circling your bait under the surface'; }
  else if (G.phase === 'biting') { main = 'BITE! SPACE / click to hook — now!'; }
  else if (G.phase === 'reeling') { main = G.holding ? 'Reeling… ease off before the line snaps!' : 'Hold to reel — keep tension in the green'; }
  else if (G.phase === 'caught') { main = 'In the creel!'; sub = 'Click / SPACE to cast again'; }
  else if (G.phase === 'lost') { main = 'It got away…'; }
  if (main) {
    panel(340, 86, 600, sub ? 66 : 46, 0.82);
    text(main, 640, sub ? 108 : 109, 23, '#fff7e0', 'center', true);
    if (sub) text(sub, 640, 134, 16, '#bfe6f2', 'center');
  }
  if (G.msgT > 0 && G.msg) {
    ctx.font = 'bold 19px Georgia, serif';
    const w = Math.min(900, ctx.measureText(G.msg).width + 44);
    panel(640 - w / 2, H - 66, w, 42, 0.88);
    text(G.msg, 640, H - 45, 19, '#ffe9a8', 'center', true);
  }
}
function drawPower() {
  const x = 452, y = 168, w = 376;
  panel(x - 18, y - 34, w + 36, 76, 0.88);
  text('CAST POWER', 640, y - 14, 16, '#bfe6f2', 'center', true);
  const grad = ctx.createLinearGradient(x, 0, x + w, 0);
  grad.addColorStop(0, '#7be495'); grad.addColorStop(0.55, '#f2c14e'); grad.addColorStop(1, '#e4572e');
  ctx.fillStyle = 'rgba(255,255,255,.15)'; roundRect(x, y, w, 22, 11); ctx.fill();
  ctx.fillStyle = grad; roundRect(x, y, w * G.power, 22, 11); ctx.fill();
  // zone ticks
  ctx.fillStyle = '#fff';
  for (const t of [0.24, 0.52, 0.8]) ctx.fillRect(x + w * t, y - 4, 3, 30);
  text('Shallows    Reed Bed    Deep Pool    Gloam', 640, y + 36, 14, 'rgba(255,247,224,.8)', 'center');
  // aim arc preview
  ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.setLineDash([3, 8]); ctx.lineWidth = 2;
  ctx.beginPath();
  const dist = 130 + G.power * 800, tx = clamp(ROD_TIP.x + Math.cos(G.angle) * dist * 1.05, 430, 1230);
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const px = lerp(ROD_TIP.x, tx, t), py = lerp(ROD_TIP.y, SURFACE + 4, t) - Math.sin(t * Math.PI) * (120 + G.power * 130);
    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.stroke(); ctx.setLineDash([]);
  ctx.strokeStyle = '#ffd66e'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(tx, SURFACE + 6, 26, 8, 0, 0, 6.29); ctx.stroke();
}
function drawTension() {
  const x = 872, y = 196, w = 360;
  panel(x - 18, y - 62, w + 36, 158, 0.9);
  text('LINE TENSION', x + w / 2, y - 38, 16, '#bfe6f2', 'center', true);
  const [lo, hi] = safeBand();
  ctx.fillStyle = '#5b7a99'; roundRect(x, y - 18, w * lo / 100, 26, 8); ctx.fill();
  ctx.fillStyle = '#3fae6a'; ctx.fillRect(x + w * lo / 100, y - 18, w * (hi - lo) / 100, 26);
  ctx.fillStyle = '#c0392b'; roundRect(x + w * hi / 100, y - 18, w * (100 - hi) / 100, 26, 8); ctx.fill();
  text('slack', x + w * lo / 200, y - 5, 14, '#fff', 'center', true);
  text('SAFE', x + w / 2, y - 5, 15, '#fff', 'center', true);
  text('SNAP!', x + w * (hi + 100) / 200, y - 5, 14, '#fff', 'center', true);
  const nx = x + w * G.tension / 100;
  ctx.fillStyle = '#fff'; ctx.beginPath();
  ctx.moveTo(nx, y - 30); ctx.lineTo(nx - 9, y - 46); ctx.lineTo(nx + 9, y - 46); ctx.closePath(); ctx.fill();
  ctx.fillRect(nx - 2, y - 22, 4, 34);
  text('REELING IN', x + w / 2, y + 34, 16, '#bfe6f2', 'center', true);
  ctx.fillStyle = 'rgba(255,255,255,.15)'; roundRect(x, y + 48, w, 20, 10); ctx.fill();
  ctx.fillStyle = '#f2c14e'; roundRect(x, y + 48, w * G.progress / 100, 20, 10); ctx.fill();
  const f = G.fish;
  if (f) text(`${f.sp.name} · ${f.kg} kg · ${RARITY[f.sp.rarity]}`, x + w / 2, y + 84, 17, RARITY_COLOR[f.sp.rarity], 'center', true);
}
function drawCaughtCard() {
  const f = G.lastCatch; if (!f) return;
  panel(430, 150, 420, 196, 0.94);
  text('🎉 CAUGHT!', 640, 182, 30, '#ffd66e', 'center', true);
  drawFish(640, 238, 1.15, f.sp, 1, 0);
  text(`${f.sp.name}`, 640, 288, 26, RARITY_COLOR[f.sp.rarity], 'center', true);
  text(`${f.kg} kg · worth ${f.value} coins · ${RARITY[f.sp.rarity]} · catch #${G.dayCaught} today`, 640, 320, 17, '#fff7e0', 'center');
}
function drawTitle() {
  panel(300, 96, 680, 470, 0.9);
  text('🎣 MOONLIT CREEL', 640, 162, 54, '#ffd66e', 'center', true);
  text('one boat · one rod · one long golden day', 640, 206, 21, '#bfe6f2', 'center', false);
  drawFish(520, 262, 0.9, SPECIES[3], 1, 0);
  drawFish(640, 262, 0.9, SPECIES[4], -1, 2);
  drawFish(760, 262, 0.9, SPECIES[7], 1, 4);
  const lines = [
    'Hold SPACE / mouse to charge, release to cast — farther = rarer fish.',
    'Wait for the bobber… when it dips, hook fast, then reel against',
    'the tension bar: green gains line, red snaps it, slack loses the fish.',
    'Fill your creel, log all 10 species, sell at the dock shop and',
    'upgrade rod, bait and skiff. Beat the coin goal before casts run out!',
  ];
  lines.forEach((l, i) => text(l, 640, 322 + i * 30, 19, '#fff7e0', 'center'));
  button(490, 484, 300, 58, '▶  Start Fishing', () => { G.screen = 'play'; startDay(); }, { size: 25, fill: '#1d6f4a' });
}
function drawShop() {
  panel(120, 70, 1040, 660, 0.985);
  text('🏪 The Dock Shop', 640, 116, 38, '#ffd66e', 'center', true);
  text(`Day ${G.day} · 🪙 ${G.coins} coins · caught today ${G.dayCaught} · sold today ${G.soldToday}c`, 640, 156, 20, '#bfe6f2', 'center');
  // left: creel + log
  text('🧺 Your creel', 170, 196, 23, '#fff7e0', 'left', true);
  if (!G.creel.length) text('Empty — the fish are still out there.', 170, 230, 18, 'rgba(255,247,224,.7)');
  G.creel.slice(0, 7).forEach((f, i) => {
    const y = 232 + i * 34;
    drawFish(206, y, 0.42, f.sp, 1, i);
    text(`${f.sp.name}`, 252, y, 18, RARITY_COLOR[f.sp.rarity], 'left', true);
    text(`${f.kg} kg`, 430, y, 17, '#fff7e0', 'right');
    text(`${f.value}c`, 492, y, 17, '#ffd66e', 'right', true);
  });
  if (G.creel.length > 7) text(`…and ${G.creel.length - 7} more`, 252, 232 + 7 * 34, 16, 'rgba(255,247,224,.7)');
  const bonus = 1 + G.upgrades.boat * 0.15;
  button(170, 486, 330, 52, `Sell all for ${Math.round(creelValue() * bonus)}c  (V)`, sellAll, { size: 20, fill: '#1d6f4a' });
  text(`📖 Species log  ${Object.keys(G.log).length}/10 found`, 170, 572, 21, '#fff7e0', 'left', true);
  SPECIES.forEach((sp, i) => {
    const x = 170 + (i % 5) * 68, y = 616 + Math.floor(i / 5) * 52;
    const found = G.log[sp.id];
    drawFish(x + 26, y, 0.4, sp, 1, i, found ? 1 : 0.22);
    text(found ? `×${found}` : '?', x + 26, y + 22, 14, found ? '#ffd66e' : 'rgba(255,255,255,.45)', 'center', true);
  });
  // right: upgrades
  text('⚙ Upgrades', 560, 196, 23, '#fff7e0', 'left', true);
  UPGRADES.forEach((up, i) => {
    const y = 256 + i * 112, lvl = G.upgrades[up.id];
    panel(560, y - 34, 540, 104, 0.55);
    text(`${up.icon} ${up.name}`, 584, y - 8, 22, '#fff7e0', 'left', true);
    text('●'.repeat(lvl) + '○'.repeat(3 - lvl), 584, y + 24, 19, '#ffd66e', 'left', true);
    text(up.desc, 700, y + 24, 16, '#bfe6f2', 'left');
    if (lvl >= 3) text('MAX', 1036, y - 8, 20, '#7be495', 'center', true);
    else button(952, y - 30, 128, 48, `Buy ${up.costs[lvl]}c`, () => buy(up.id),
      { size: 19, fill: G.coins >= up.costs[lvl] ? '#1d6f4a' : 'rgba(70,70,80,.9)' });
    text(`key ${i + 1}`, 1016, y + 32, 13, 'rgba(255,255,255,.5)', 'center');
  });
  text(`What the day was worth so far: ${G.dayEarned + creelValue()}c of ${G.goal}c goal`, 830, 600, 19, '#ffe9a8', 'center', true);
  button(490, 640, 300, 56, G.shopReturn === 'dayend' ? 'Back to settlement' : '🎣 Back to fishing (Esc)', closeShop, { size: 20 });
}
function drawDayEnd() {
  const earned = G.dayEarned + creelValue();
  const won = earned >= G.goal;
  panel(320, 110, 640, 560, 0.96);
  text(won ? '🌅 A golden day!' : '🌙 The light fades…', 640, 168, 40, won ? '#ffd66e' : '#bfe6f2', 'center', true);
  text(won ? `You beat the ${G.goal}c goal — the dock cheers your name.` : `Short of the ${G.goal}c goal this time. The fish keep their mysteries.`, 640, 212, 19, '#fff7e0', 'center');
  const rows = [
    ['Fish caught today', `${G.dayCaught}`],
    ['In the creel now', `${G.creel.length} fish · ${creelValue()}c`],
    ['Sold today', `${G.soldToday}c`],
    ['Day’s worth (sold + creel)', `${earned}c`],
    ['Coins in purse', `${G.coins}c`],
    ['Species logged', `${Object.keys(G.log).length}/10`],
    ['Heaviest fish ever', `${G.bestKg} kg`],
  ];
  rows.forEach(([k, v], i) => {
    const y = 262 + i * 38;
    text(k, 420, y, 20, '#bfe6f2', 'left');
    text(v, 860, y, 20, '#fff7e0', 'right', true);
  });
  button(360, 552, 270, 56, '🏪 Sell & upgrade', () => { G.shopReturn = 'dayend'; G.screen = 'shop'; }, { size: 20 });
  button(656, 552, 270, 56, `▶ Day ${G.day + 1} (Enter)`, nextDay, { size: 20, fill: '#1d6f4a' });
  text('Unsold fish are sold automatically at dawn.', 640, 634, 15, 'rgba(255,247,224,.65)', 'center');
}
function draw() {
  buttons.length = 0;
  ctx.clearRect(0, 0, W, H);
  drawScene();
  const tip = drawBoatAndFisher();
  // target / hooked fish above ambient
  if (G.fish && G.screen !== 'title' && G.phase !== 'caught') {
    const f = G.fish;
    const s = 0.75 + Math.min(0.8, f.kg / 12);
    drawFish(f.x, f.y, s, f.sp, f.dir, f.ph);
    if (G.phase === 'waiting') text('…', f.x, f.y - 44, 26, 'rgba(255,255,255,.8)', 'center', true);
  }
  if (G.screen !== 'title') drawLine(tip);
  if (G.screen === 'title') drawTitle();
  else {
    drawHUD();
    if (G.screen === 'play') {
      drawPrompt();
      if (G.phase === 'charging' || G.phase === 'idle') drawPower();
      if (G.phase === 'reeling') drawTension();
      if (G.phase === 'caught') drawCaughtCard();
    } else if (G.screen === 'shop') drawShop();
    else if (G.screen === 'dayend') drawDayEnd();
  }
}
function resize() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
}
addEventListener('resize', resize); resize();

// ---------- screenshot staging: real game states, seeded ----------
function stage(shot) {
  G.coins = 186; G.day = 2; G.goal = 320;
  G.upgrades = { rod: 1, bait: 1, boat: 1 };
  const mk = (idx, kg) => { const sp = SPECIES[idx]; return { sp, kg, value: Math.round(sp.price * 1.25), zone: sp.zone, x: 0, y: 0, dir: -1, ph: idx }; };
  G.creel = [mk(3, 2.1), mk(5, 3.4), mk(1, 0.8), mk(6, 2.2)];
  G.log = { minnow: 3, perch: 2, dace: 1, trout: 2, bass: 1, eel: 1 };
  G.totalCaught = 11; G.bestKg = 3.4;
  if (shot === 'title') { G.screen = 'title'; G.creel = []; }
  else if (shot === 'cast') {
    G.screen = 'play'; G.castsLeft = 9; G.castsTotal = 14; G.dayCaught = 3;
    G.phase = 'waiting';
    G.bobber = { x: 880, y: SURFACE + 4, tx: 880, ty: SURFACE + 4, power: 0.72, zone: 2 };
    G.fish = mk(5, 3.4); G.fish.x = 962; G.fish.y = SURFACE + 74; G.fish.dir = -1;
    G.msg = 'Cast into the Deep Pool. Watch the bobber…'; G.msgT = 99;
    ripple(880, SURFACE + 5, 30); ripple(852, SURFACE + 5, 18);
  } else if (shot === 'catch') {
    G.screen = 'play'; G.castsLeft = 7; G.castsTotal = 14; G.dayCaught = 5;
    G.creel.push(mk(4, 2.6));
    G.phase = 'reeling'; G.tension = 58; G.progress = 64; G.holding = true;
    G.bobber = { x: 700, y: SURFACE + 4, tx: 700, ty: SURFACE + 4, power: 0.6, zone: 2 };
    G.fish = mk(7, 7.2); G.fish.x = 636; G.fish.y = SURFACE + 30; G.fish.dir = -1;
    splash(636, SURFACE, 16); ripple(636, SURFACE + 5, 44);
    G.msg = 'Moon Sturgeon on the line — keep tension in the green!'; G.msgT = 99;
  } else if (shot === 'shop') {
    G.screen = 'shop'; G.castsLeft = 4; G.castsTotal = 14; G.dayCaught = 6;
    G.creel = [mk(3, 2.1), mk(5, 3.4), mk(4, 2.6), mk(6, 2.2), mk(1, 0.8)];
    G.soldToday = 96; G.dayEarned = 96;
    G.msg = ''; G.msgT = 0;
  }
}
if (SHOT) stage(SHOT);
draw();
requestAnimationFrame(frame);
