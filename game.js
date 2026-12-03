const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;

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
let towers, enemies, projectiles, particles, floaters;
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

function reset() {
  gold = 150;
  lives = 20;
  wave = 0;
  towers = [];
  enemies = [];
  projectiles = [];
  particles = [];
  floaters = [];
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

function startWave() {
  if (waveActive || gameOver) return;
  wave++;
  waveActive = true;
  const count = 5 + wave * 3;
  spawning = { queue: count, timer: 0, interval: Math.max(0.35, 1.1 - wave * 0.05) };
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
  if (e.hp <= 0) return true;
  return false;
}

function placeTower(x, y) {
  const t = TOWER_TYPES[selectedType];
  if (gold < t.cost) return;
  if (x < 24 || x > W - 24 || y < 24 || y > H - 24) return;
  if (distToPath(x, y) < 48) return;
  for (const tw of towers) {
    if (Math.hypot(tw.x - x, tw.y - y) < 40) return;
  }
  gold -= t.cost;
  towers.push({ x, y, type: selectedType, cd: 0, angle: 0 });
  burst(x, y, t.color, 12, 90);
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
          x: tw.x, y: tw.y,
          target,
          speed: 420,
          damage: t.damage,
          type: tw.type,
          color: t.color,
          splash: t.splash
        });
      }
    }
  }

  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    const tgt = p.target;
    const tx = tgt ? tgt.x : p.lastX;
    const ty = tgt ? tgt.y : p.lastY;
    if (tgt) { p.lastX = tgt.x; p.lastY = tgt.y; }
    const dx = tx - p.x;
    const dy = ty - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 8) {
      projectiles.splice(i, 1);
      if (tgt && enemies.includes(tgt)) {
        if (p.splash > 0) {
          burst(tgt.x, tgt.y, p.color, 20, 180);
          for (let j = enemies.length - 1; j >= 0; j--) {
            const e = enemies[j];
            if (Math.hypot(e.x - tgt.x, e.y - tgt.y) <= p.splash) {
              if (damageEnemy(e, p.damage, p.type, now)) killEnemy(e, j);
            }
          }
        } else {
          burst(tgt.x, tgt.y, p.color, 6, 90);
          if (damageEnemy(tgt, p.damage, p.type, now)) {
            const idx = enemies.indexOf(tgt);
            if (idx !== -1) killEnemy(tgt, idx);
          }
        }
      }
      continue;
    }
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

  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life += dt;
    f.y -= 30 * dt;
    if (f.life > 1) floaters.splice(i, 1);
  }

  shake = Math.max(0, shake - dt * 30);

  if (waveActive && !spawning && enemies.length === 0) {
    waveActive = false;
    gold += 20 + wave * 2;
    addFloater(W / 2, 60, 'Vague ' + wave + ' nettoyée ! +' + (20 + wave * 2) + ' or', '#00f0ff');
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

function drawPath() {
  const p = new Path2D();
  p.moveTo(PATH_POINTS[0].x, PATH_POINTS[0].y);
  for (let i = 1; i < PATH_POINTS.length; i++) p.lineTo(PATH_POINTS[i].x, PATH_POINTS[i].y);

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#0d0722';
  ctx.lineWidth = 52;
  ctx.stroke(p);
  ctx.strokeStyle = '#1c1040';
  ctx.lineWidth = 44;
  ctx.stroke(p);
  ctx.strokeStyle = 'rgba(0, 240, 255, 0.35)';
  ctx.lineWidth = 2;
  ctx.setLineDash([14, 18]);
  ctx.stroke(p);
  ctx.setLineDash([]);
}

function drawBackground(now) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0d0824');
  g.addColorStop(1, '#070412');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(120, 80, 255, 0.10)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 40) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y <= H; y += 40) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  const sun = ctx.createRadialGradient(W / 2, 90, 10, W / 2, 90, 130);
  sun.addColorStop(0, 'rgba(255, 43, 214, 0.35)');
  sun.addColorStop(1, 'rgba(255, 43, 214, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, W, 220);
}

function drawTower(tw, now) {
  const t = TOWER_TYPES[tw.type];
  ctx.save();
  ctx.shadowColor = t.color;
  ctx.shadowBlur = 18;
  ctx.fillStyle = 'rgba(10, 6, 22, 0.9)';
  ctx.beginPath(); ctx.arc(tw.x, tw.y, 18, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = t.color;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.rotate(tw.angle);
  ctx.fillStyle = t.color;
  ctx.beginPath();
  ctx.moveTo(20, 0);
  ctx.lineTo(6, -7);
  ctx.lineTo(6, 7);
  ctx.closePath();
  ctx.fill();
  ctx.rotate(-tw.angle);

  const pulse = 5 + Math.sin(now * 4 + tw.x) * 1.5;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(tw.x, tw.y, pulse, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawEnemy(e) {
  const col = `hsl(${e.hue}, 100%, ${e.slowed ? 75 : 60}%)`;
  ctx.save();
  ctx.shadowColor = col;
  ctx.shadowBlur = 16;
  const g = ctx.createRadialGradient(e.x - 3, e.y - 3, 2, e.x, e.y, e.r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.4, col);
  g.addColorStop(1, `hsl(${e.hue}, 90%, 30%)`);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  const bw = e.r * 2;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(e.x - bw / 2, e.y - e.r - 9, bw, 4);
  ctx.fillStyle = e.hp / e.maxHp > 0.4 ? '#00f0ff' : '#ff5d8f';
  ctx.fillRect(e.x - bw / 2, e.y - e.r - 9, bw * Math.max(0, e.hp / e.maxHp), 4);
}

function draw(now) {
  ctx.save();
  if (shake > 0) {
    ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  }

  drawBackground(now);
  drawPath();

  const t = TOWER_TYPES[selectedType];
  if (!gameOver && mouse.x >= 0 && distToPath(mouse.x, mouse.y) >= 48) {
    ctx.fillStyle = 'rgba(0, 240, 255, 0.08)';
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(mouse.x, mouse.y, t.range, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = t.color;
    ctx.globalAlpha = 0.6;
    ctx.beginPath(); ctx.arc(mouse.x, mouse.y, 18, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  for (const tw of towers) drawTower(tw, now);

  for (const p of projectiles) {
    ctx.save();
    ctx.strokeStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 10;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  for (const e of enemies) drawEnemy(e);

  for (const pt of particles) {
    ctx.globalAlpha = 1 - pt.life / pt.maxLife;
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.font = 'bold 14px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  for (const f of floaters) {
    ctx.globalAlpha = 1 - f.life;
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;

  ctx.restore();
}

canvas.addEventListener('click', (e) => {
  if (gameOver) return;
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) * (W / rect.width);
  const y = (e.clientY - rect.top) * (H / rect.height);
  placeTower(x, y);
});

canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - rect.left) * (W / rect.width);
  mouse.y = (e.clientY - rect.top) * (H / rect.height);
});

canvas.addEventListener('mouseleave', () => { mouse.x = -100; mouse.y = -100; });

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
