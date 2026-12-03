const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 960;
const H = 600;

const dpr = Math.min(2, window.devicePixelRatio || 1);
canvas.width = W * dpr;
canvas.height = H * dpr;
ctx.scale(dpr, dpr);

const PATH_POINTS = [
  { x: -40, y: 100 }, { x: 180, y: 100 }, { x: 180, y: 320 },
  { x: 480, y: 320 }, { x: 480, y: 140 }, { x: 740, y: 140 },
  { x: 740, y: 480 }, { x: 1000, y: 480 }
];

const segs = [];
let totalLen = 0;
for (let i = 0; i < PATH_POINTS.length - 1; i++) {
  const a = PATH_POINTS[i];
  const b = PATH_POINTS[i + 1];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  segs.push({ a, b, len, start: totalLen });
  totalLen += len;
}

function pointAt(d) {
  d = Math.max(0, Math.min(d, totalLen));
  for (const s of segs) {
    if (d <= s.start + s.len) {
      const t = (d - s.start) / s.len;
      return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t };
    }
  }
  return segs[segs.length - 1].b;
}

function distToSegment(px, py, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : ((px - a.x) * dx + (py - a.y) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
}

function distToPath(x, y) {
  let min = Infinity;
  for (const s of segs) min = Math.min(min, distToSegment(x, y, s.a, s.b));
  return min;
}

const TOWER_TYPES = {
  laser: { cost: 50, range: 115, damage: 9, rate: 2.5, color: '#00f0ff', slow: 0, splash: 0 },
  glace: { cost: 75, range: 100, damage: 4, rate: 1.1, color: '#b26bff', slow: 2.5, splash: 0 },
  canon: { cost: 100, range: 130, damage: 26, rate: 0.7, color: '#ff9f1c', slow: 0, splash: 60 }
};

const WIN_WAVE = 15;

let gold, lives, wave;
let towers, enemies, projectiles, particles, floaters, flashes;
let selectedType = 'laser';
let spawning = null;
let waveActive = false;
let gameOver = false;
let victoryShown = false;
let mouse = { x: -100, y: -100 };
let shake = 0;

const goldEl = document.getElementById('gold');
const livesEl = document.getElementById('lives');
const waveEl = document.getElementById('wave');
const startBtn = document.getElementById('startWave');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlaySub = document.getElementById('overlay-sub');
const continueBtn = document.getElementById('continueBtn');
const restartBtn = document.getElementById('restartBtn');
const banner = document.getElementById('banner');

function reset() {
  gold = 150;
  lives = 20;
  wave = 0;
  towers = [];
  enemies = [];
  projectiles = [];
  particles = [];
  floaters = [];
  flashes = [];
  spawning = null;
  waveActive = false;
  gameOver = false;
  victoryShown = false;
  shake = 0;
  overlay.classList.add('hidden');
  continueBtn.classList.add('hidden');
  updateHud();
}

function updateHud() {
  goldEl.textContent = gold;
  livesEl.textContent = lives;
  waveEl.textContent = wave;
  startBtn.disabled = waveActive || gameOver;
}

function showBanner(text) {
  banner.textContent = text;
  banner.classList.remove('hidden');
  banner.style.animation = 'none';
  void banner.offsetWidth;
  banner.style.animation = '';
  clearTimeout(showBanner._t);
  showBanner._t = setTimeout(() => banner.classList.add('hidden'), 1600);
}

function startWave() {
  if (waveActive || gameOver) return;
  wave++;
  waveActive = true;
  const count = 5 + wave * 3;
  spawning = { queue: count, timer: 0, interval: Math.max(0.35, 1.1 - wave * 0.05) };
  showBanner('VAGUE ' + wave);
  updateHud();
}

function spawnEnemy() {
  const hp = Math.round(30 * Math.pow(1.22, wave - 1) + wave * 6);
  enemies.push({
    d: 0,
    hp,
    maxHp: hp,
    speed: 55 + wave * 3 + Math.random() * 15,
    reward: 8 + Math.floor(wave * 1.5),
    r: Math.min(20, 12 + wave * 0.5),
    slowUntil: 0,
    hue: Math.max(200, 330 - wave * 7)
  });
}

function burst(x, y, color, n, power) {
  for (let i = 0; i < n; i++) {
    const ang = Math.random() * Math.PI * 2;
    const sp = (0.3 + Math.random() * 0.7) * power;
    particles.push({
      x, y,
      vx: Math.cos(ang) * sp,
      vy: Math.sin(ang) * sp,
      life: 0,
      maxLife: 0.4 + Math.random() * 0.4,
      color,
      size: 2 + Math.random() * 3
    });
  }
}

function addFloater(x, y, text, color) {
  floaters.push({ x, y, text, color, life: 0 });
}

function killEnemy(e, index) {
  enemies.splice(index, 1);
  gold += e.reward;
  burst(e.x, e.y, `hsl(${e.hue}, 100%, 65%)`, 18, 160);
  addFloater(e.x, e.y - 16, '+' + e.reward, '#ffe600');
  updateHud();
}

function damageEnemy(e, dmg, type, now) {
  e.hp -= dmg;
  const t = TOWER_TYPES[type];
  if (t.slow > 0) e.slowUntil = now + t.slow;
  return e.hp <= 0;
}

function placeTower(x, y) {
  const t = TOWER_TYPES[selectedType];
  if (gold < t.cost) {
    addFloater(x, y - 20, 'Pas assez d\'or !', '#ff5d8f');
    return;
  }
  if (x < 24 || x > W - 24 || y < 24 || y > H - 24) return;
  if (distToPath(x, y) < 48) return;
  for (const tw of towers) {
    if (Math.hypot(tw.x - x, tw.y - y) < 40) return;
  }
  gold -= t.cost;
  towers.push({ x, y, type: selectedType, cd: 0, angle: 0 });
  burst(x, y, t.color, 14, 100);
  flashes.push({ x, y, r: 6, maxR: 40, life: 0, maxLife: 0.3, color: t.color });
  updateHud();
}

function update(dt, now) {
  if (spawning) {
    spawning.timer += dt;
    while (spawning.timer >= spawning.interval && spawning.queue > 0) {
      spawning.timer -= spawning.interval;
      spawning.queue--;
      spawnEnemy();
    }
    if (spawning.queue === 0) spawning = null;
  }

  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    const slowed = now < e.slowUntil;
    e.d += e.speed * (slowed ? 0.45 : 1) * dt;
    const p = pointAt(e.d);
    e.x = p.x;
    e.y = p.y;
    e.slowed = slowed;
    if (e.d >= totalLen) {
      enemies.splice(i, 1);
      lives--;
      shake = 10;
      burst(W - 30, 480, '#ff5d8f', 22, 200);
      updateHud();
      if (lives <= 0) {
        lives = 0;
        updateHud();
        endGame(false);
      }
    }
  }

  for (const tw of towers) {
    const t = TOWER_TYPES[tw.type];
    tw.cd -= dt;
    let target = null;
    let bestD = -1;
    for (const e of enemies) {
      if (Math.hypot(e.x - tw.x, e.y - tw.y) <= t.range && e.d > bestD) {
        bestD = e.d;
        target = e;
      }
    }
    if (target) {
      tw.angle = Math.atan2(target.y - tw.y, target.x - tw.x);
      if (tw.cd <= 0) {
        tw.cd = 1 / t.rate;
        projectiles.push({
          x: tw.x + Math.cos(tw.angle) * 20,
          y: tw.y + Math.sin(tw.angle) * 20,
          px: tw.x, py: tw.y,
          target,
          speed: 460,
          damage: t.damage,
          type: tw.type,
          color: t.color,
          splash: t.splash
        });
        flashes.push({ x: tw.x + Math.cos(tw.angle) * 22, y: tw.y + Math.sin(tw.angle) * 22, r: 4, maxR: 16, life: 0, maxLife: 0.12, color: t.color });
      }
    }
  }

  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    const tgt = p.target;
    const tx = tgt && enemies.includes(tgt) ? tgt.x : p.lastX;
    const ty = tgt && enemies.includes(tgt) ? tgt.y : p.lastY;
    if (tgt) { p.lastX = tgt.x; p.lastY = tgt.y; }
    const dx = tx - p.x;
    const dy = ty - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 9) {
      projectiles.splice(i, 1);
      if (tgt && enemies.includes(tgt)) {
        if (p.splash > 0) {
          burst(tgt.x, tgt.y, p.color, 22, 190);
          flashes.push({ x: tgt.x, y: tgt.y, r: 10, maxR: p.splash, life: 0, maxLife: 0.25, color: p.color });
          for (let j = enemies.length - 1; j >= 0; j--) {
            const e = enemies[j];
            if (Math.hypot(e.x - tgt.x, e.y - tgt.y) <= p.splash) {
              if (damageEnemy(e, p.damage, p.type, now)) killEnemy(e, j);
            }
          }
        } else {
          burst(tgt.x, tgt.y, p.color, 7, 100);
          if (damageEnemy(tgt, p.damage, p.type, now)) {
            const idx = enemies.indexOf(tgt);
            if (idx !== -1) killEnemy(tgt, idx);
          }
        }
      }
      continue;
    }
    p.px = p.x;
    p.py = p.y;
    p.x += (dx / dist) * p.speed * dt;
    p.y += (dy / dist) * p.speed * dt;
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.life += dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vx *= 0.96;
    pt.vy *= 0.96;
    if (pt.life >= pt.maxLife) particles.splice(i, 1);
  }

  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i];
    f.life += dt;
    f.r = f.maxR * (f.life / f.maxLife);
    if (f.life >= f.maxLife) flashes.splice(i, 1);
  }

  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life += dt;
    f.y -= 30 * dt;
    if (f.life > 1) floaters.splice(i, 1);
  }

  shake = Math.max(0, shake - dt * 30);

  if (waveActive && !spawning && enemies.length === 0) {
    waveActive = false;
    const bonus = 20 + wave * 2;
    gold += bonus;
    addFloater(W / 2, 60, 'Vague ' + wave + ' nettoyée ! +' + bonus + ' or', '#00f0ff');
    updateHud();
    if (wave >= WIN_WAVE && !victoryShown) {
      victoryShown = true;
      endGame(true);
    }
  }
}

function endGame(win) {
  gameOver = true;
  overlay.classList.remove('hidden');
  overlayTitle.textContent = win ? 'VICTOIRE' : 'DÉFAITE';
  overlayTitle.className = win ? 'win' : 'lose';
  overlaySub.textContent = win
    ? 'Vous avez défendu la ligne jusqu\'à la vague ' + wave + ' !'
    : 'La ligne est tombée à la vague ' + wave + '.';
  continueBtn.classList.toggle('hidden', !win);
  updateHud();
}

function buildPath2D() {
  const p = new Path2D();
  p.moveTo(PATH_POINTS[0].x, PATH_POINTS[0].y);
  for (let i = 1; i < PATH_POINTS.length; i++) p.lineTo(PATH_POINTS[i].x, PATH_POINTS[i].y);
  return p;
}
const path2d = buildPath2D();

function drawBackground(now) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#120a30');
  g.addColorStop(0.45, '#0d0824');
  g.addColorStop(1, '#070412');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const sunPulse = 1 + Math.sin(now * 2) * 0.03;
  const sunR = 120 * sunPulse;
  const sun = ctx.createRadialGradient(W / 2, 100, 10, W / 2, 100, sunR);
  sun.addColorStop(0, 'rgba(255, 120, 220, 0.5)');
  sun.addColorStop(0.5, 'rgba(255, 43, 214, 0.25)');
  sun.addColorStop(1, 'rgba(255, 43, 214, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, W, 260);

  ctx.save();
  ctx.beginPath();
  ctx.arc(W / 2, 100, 62 * sunPulse, 0, Math.PI * 2);
  ctx.clip();
  const sg = ctx.createLinearGradient(0, 40, 0, 165);
  sg.addColorStop(0, '#ffe600');
  sg.addColorStop(1, '#ff2bd6');
  ctx.fillStyle = sg;
  ctx.fillRect(W / 2 - 80, 40, 160, 130);
  ctx.fillStyle = '#0d0824';
  const stripeH = 3;
  const gap = 9;
  for (let i = 0; i < 6; i++) {
    const y = 92 + i * (stripeH + gap) + (now * 12) % (stripeH + gap);
    ctx.fillRect(W / 2 - 80, y, 160, stripeH);
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(140, 90, 255, 0.13)';
  ctx.lineWidth = 1;
  const gridSpacing = 40;
  const offset = (now * 30) % gridSpacing;
  for (let x = 0; x <= W; x += gridSpacing) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = -gridSpacing + offset; y <= H; y += gridSpacing) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  const vg = ctx.createRadialGradient(W / 2, H / 2, H / 3, W / 2, H / 2, H);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

function drawPath(now) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#0d0722';
  ctx.lineWidth = 54;
  ctx.stroke(path2d);
  ctx.strokeStyle = '#1e1145';
  ctx.lineWidth = 46;
  ctx.stroke(path2d);
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.5)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([16, 20]);
  ctx.lineDashOffset = -now * 60;
  ctx.stroke(path2d);
  ctx.setLineDash([]);
}

function drawTower(tw, now) {
  const t = TOWER_TYPES[tw.type];
  ctx.save();
  ctx.translate(tw.x, tw.y);
  ctx.shadowColor = t.color;
  ctx.shadowBlur = 20;
  ctx.fillStyle = 'rgba(10, 6, 22, 0.92)';
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i - Math.PI / 2;
    const px = Math.cos(a) * 19;
    const py = Math.sin(a) * 19;
    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = t.color;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.rotate(tw.angle);
  ctx.fillStyle = t.color;
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(7, -8);
  ctx.lineTo(7, 8);
  ctx.closePath();
  ctx.fill();
  ctx.rotate(-tw.angle);

  const pulse = 5.5 + Math.sin(now * 4 + tw.x) * 1.6;
  ctx.shadowBlur = 14;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(0, 0, pulse, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawEnemy(e, now) {
  const col = `hsl(${e.hue}, 100%, ${e.slowed ? 78 : 62}%)`;
  ctx.save();
  ctx.shadowColor = col;
  ctx.shadowBlur = 18;
  const g = ctx.createRadialGradient(e.x - 3, e.y - 3, 2, e.x, e.y, e.r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.4, col);
  g.addColorStop(1, `hsl(${e.hue}, 90%, 30%)`);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2); ctx.fill();

  const ring = e.r + 4 + Math.sin(now * 6 + e.d) * 2;
  ctx.strokeStyle = col;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(e.x, e.y, ring, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();

  const bw = e.r * 2;
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillRect(e.x - bw / 2, e.y - e.r - 10, bw, 4.5);
  ctx.fillStyle = e.hp / e.maxHp > 0.4 ? '#00f0ff' : '#ff5d8f';
  ctx.fillRect(e.x - bw / 2, e.y - e.r - 10, bw * Math.max(0, e.hp / e.maxHp), 4.5);
}

function draw(now) {
  ctx.save();
  if (shake > 0) {
    ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  }

  drawBackground(now);
  drawPath(now);

  const t = TOWER_TYPES[selectedType];
  if (!gameOver && mouse.x >= 0 && distToPath(mouse.x, mouse.y) >= 48) {
    ctx.fillStyle = 'rgba(0, 240, 255, 0.07)';
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(mouse.x, mouse.y, t.range, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = t.color;
    ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.arc(mouse.x, mouse.y, 19, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  for (const f of flashes) {
    ctx.globalAlpha = 1 - f.life / f.maxLife;
    ctx.strokeStyle = f.color;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  for (const tw of towers) drawTower(tw, now);

  for (const p of projectiles) {
    ctx.save();
    ctx.strokeStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 12;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  for (const e of enemies) drawEnemy(e, now);

  for (const pt of particles) {
    ctx.globalAlpha = 1 - pt.life / pt.maxLife;
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.font = 'bold 15px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  for (const f of floaters) {
    ctx.globalAlpha = 1 - f.life;
    ctx.fillStyle = f.color;
    ctx.shadowColor = f.color;
    ctx.shadowBlur = 8;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;

  ctx.restore();
}

function canvasPos(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * (W / rect.width),
    y: (e.clientY - rect.top) * (H / rect.height)
  };
}

canvas.addEventListener('pointerdown', (e) => {
  if (gameOver) return;
  e.preventDefault();
  const p = canvasPos(e);
  placeTower(p.x, p.y);
});

canvas.addEventListener('pointermove', (e) => {
  const p = canvasPos(e);
  mouse.x = p.x;
  mouse.y = p.y;
});

canvas.addEventListener('pointerleave', () => { mouse.x = -100; mouse.y = -100; });

document.querySelectorAll('.tower-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tower-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    selectedType = btn.dataset.type;
  });
});

startBtn.addEventListener('click', startWave);
restartBtn.addEventListener('click', reset);
continueBtn.addEventListener('click', () => {
  gameOver = false;
  overlay.classList.add('hidden');
  updateHud();
});

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!gameOver) update(dt, now / 1000);
  draw(now / 1000);
  requestAnimationFrame(loop);
}

reset();
requestAnimationFrame(loop);
