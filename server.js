require('./routes/env');

const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { router: authRouter, getSessionToken } = require('./routes/auth');
const { router: shopRouter, getEquippedItemForUser, handleStripeWebhook } = require('./routes/shop');
const { getUserBySession, ready: dbReady } = require('./routes/db');

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const WORLD = { width: 3200, height: 2200 };
const TICK_RATE = 30;
const DT = 1 / TICK_RATE;
const MAX_ENERGY = 220;
const PLAYER_BASE_RADIUS = 18;
const PLAYER_MAX_RADIUS = 42;
const BASE_SPEED = 220;
const DASH_SPEED = 620;
const DASH_DURATION = 0.18;
const DASH_COOLDOWN = 2.2;
const BOT_COUNT = 8;
const COLORS = ['#39ff14', '#00e5ff', '#ff2bd6', '#ffe600', '#ff7a00', '#8a7dff'];

app.post('/api/shop/webhook', express.raw({ type: 'application/json' }), handleStripeWebhook);
app.use(express.json());
app.use('/api/auth', authRouter);
app.use('/api/shop', shopRouter);
app.use(express.static(path.join(__dirname, 'public')));

const players = new Map(); // socketId or botId -> player
const socketsById = new Map();
let energyOrbs = [];

function rand(min, max) { return Math.random() * (max - min) + min; }
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function makeOrb() {
  return {
    id: Math.random().toString(36).slice(2, 10),
    x: rand(40, WORLD.width - 40),
    y: rand(40, WORLD.height - 40),
    value: rand(4, 9),
    radius: rand(5, 8),
    hue: pick([170, 190, 280, 320, 60, 110])
  };
}

function seedOrbs() {
  energyOrbs = [];
  for (let i = 0; i < MAX_ENERGY; i++) energyOrbs.push(makeOrb());
}

function spawnPoint() {
  return { x: rand(120, WORLD.width - 120), y: rand(120, WORLD.height - 120) };
}

function makePlayer({ id, name, isBot = false }) {
  const p = spawnPoint();
  return {
    id,
    name: (name || 'Pilot').toString().slice(0, 16).trim() || 'Pilot',
    x: p.x,
    y: p.y,
    vx: 0,
    vy: 0,
    dirX: 1,
    dirY: 0,
    input: { up: false, down: false, left: false, right: false, dash: false },
    score: 0,
    energy: 0,
    hp: 100,
    radius: PLAYER_BASE_RADIUS,
    color: pick(COLORS),
    isBot,
    dashTime: 0,
    dashCooldown: 0,
    alive: true,
    respawnTimer: 0,
    botThink: 0,
    botTargetId: null
  };
}

function resetPlayer(player) {
  const p = spawnPoint();
  player.x = p.x; player.y = p.y;
  player.vx = 0; player.vy = 0;
  player.input = { up: false, down: false, left: false, right: false, dash: false };
  player.score = Math.max(0, Math.floor(player.score * 0.6));
  player.energy = Math.floor(player.energy * 0.4);
  player.hp = 100;
  player.radius = PLAYER_BASE_RADIUS;
  player.dashTime = 0;
  player.dashCooldown = 0;
  player.alive = true;
  player.respawnTimer = 0;
}

function ensureBots() {
  const existingBots = [...players.values()].filter(p => p.isBot);
  for (let i = existingBots.length; i < BOT_COUNT; i++) {
    const id = `bot-${i}-${Math.random().toString(36).slice(2, 7)}`;
    const bot = makePlayer({ id, name: `BOT-${String(i + 1).padStart(2, '0')}`, isBot: true });
    players.set(id, bot);
  }
}

function applyInput(player, dt) {
  if (!player.alive) return;
  let ix = 0, iy = 0;
  if (player.input.left) ix -= 1;
  if (player.input.right) ix += 1;
  if (player.input.up) iy -= 1;
  if (player.input.down) iy += 1;
  const len = Math.hypot(ix, iy) || 1;
  ix /= len; iy /= len;

  // keep last direction for dash
  if (ix !== 0 || iy !== 0) { player.dirX = ix; player.dirY = iy; }

  const speedBonus = Math.min(80, player.energy * 0.35);
  const base = Math.max(140, BASE_SPEED - player.energy * 0.25) + speedBonus * 0.2;
  let targetSpeed = base;

  if (player.input.dash && player.dashCooldown <= 0 && (ix !== 0 || iy !== 0 || player.dashTime > 0)) {
    player.dashTime = DASH_DURATION;
    player.dashCooldown = DASH_COOLDOWN;
    player.input.dash = false; // consume press
  }

  if (player.dashTime > 0) {
    player.dashTime -= dt;
    targetSpeed = DASH_SPEED;
    ix = player.dirX;
    iy = player.dirY;
  } else {
    player.dashCooldown = Math.max(0, player.dashCooldown - dt);
  }

  // smooth velocity
  const desiredVx = ix * targetSpeed;
  const desiredVy = iy * targetSpeed;
  const smoothing = player.dashTime > 0 ? 0.35 : 0.18;
  player.vx += (desiredVx - player.vx) * smoothing;
  player.vy += (desiredVy - player.vy) * smoothing;

  player.x += player.vx * dt;
  player.y += player.vy * dt;
  player.x = clamp(player.x, player.radius, WORLD.width - player.radius);
  player.y = clamp(player.y, player.radius, WORLD.height - player.radius);
}

function updateBots(dt) {
  for (const bot of players.values()) {
    if (!bot.isBot) continue;
    if (!bot.alive) continue;
    bot.botThink -= dt;
    if (bot.botThink <= 0) {
      bot.botThink = rand(0.15, 0.45);
      // pick target: nearest energy or weaker player
      let nearestOrb = null;
      let nearestOrbDist = Infinity;
      for (let i = 0; i < energyOrbs.length; i += 5) { // sample for perf
        const o = energyOrbs[i];
        const d = Math.hypot(o.x - bot.x, o.y - bot.y);
        if (d < nearestOrbDist) { nearestOrbDist = d; nearestOrb = o; }
      }
      let prey = null;
      let preyDist = Infinity;
      for (const other of players.values()) {
        if (other.id === bot.id || !other.alive) continue;
        const d = dist(bot, other);
        const weaker = other.score + other.energy < bot.score + bot.energy - 10;
        if (d < 450 && weaker && d < preyDist) { prey = other; preyDist = d; }
      }
      // avoid stronger close player
      let threat = null;
      let threatDist = Infinity;
      for (const other of players.values()) {
        if (other.id === bot.id || !other.alive) continue;
        const d = dist(bot, other);
        const stronger = other.score + other.energy > bot.score + bot.energy + 15;
        if (d < 220 && stronger && d < threatDist) { threat = other; threatDist = d; }
      }

      let tx, ty;
      if (threat) {
        tx = bot.x - (threat.x - bot.x);
        ty = bot.y - (threat.y - bot.y);
        if (threatDist < 140 && bot.dashCooldown <= 0) bot.input.dash = true;
      } else if (prey) {
        tx = prey.x; ty = prey.y;
        if (preyDist < 180 && bot.dashCooldown <= 0) bot.input.dash = true;
      } else if (nearestOrb) {
        tx = nearestOrb.x; ty = nearestOrb.y;
      } else {
        tx = WORLD.width / 2; ty = WORLD.height / 2;
      }
      const dx = tx - bot.x;
      const dy = ty - bot.y;
      bot.input.left = dx < -20;
      bot.input.right = dx > 20;
      bot.input.up = dy < -20;
      bot.input.down = dy > 20;
      // occasional random wiggle
      if (Math.random() < 0.05) {
        bot.input.left = Math.random() < 0.5;
        bot.input.right = !bot.input.left;
      }
    }
  }
}

function collectOrbs() {
  for (const p of players.values()) {
    if (!p.alive) continue;
    for (let i = energyOrbs.length - 1; i >= 0; i--) {
      const o = energyOrbs[i];
      if (Math.hypot(p.x - o.x, p.y - o.y) < p.radius + o.radius + 4) {
        p.energy += o.value;
        p.score += Math.round(o.value);
        p.radius = Math.min(PLAYER_MAX_RADIUS, PLAYER_BASE_RADIUS + p.energy * 0.08);
        energyOrbs.splice(i, 1);
        energyOrbs.push(makeOrb());
      }
    }
  }
}

function handleCombat(dt) {
  const list = [...players.values()].filter(p => p.alive);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      const d = dist(a, b);
      const minDist = a.radius + b.radius;
      if (d === 0 || d >= minDist) continue;

      // separate overlap
      const overlap = (minDist - d) / 2;
      const nx = (b.x - a.x) / d;
      const ny = (b.y - a.y) / d;
      a.x -= nx * overlap; a.y -= ny * overlap;
      b.x += nx * overlap; b.y += ny * overlap;

      const aDash = a.dashTime > 0;
      const bDash = b.dashTime > 0;
      const aPower = a.energy + (aDash ? 35 : 0) + a.score * 0.02;
      const bPower = b.energy + (bDash ? 35 : 0) + b.score * 0.02;

      if (aDash && !bDash) b.hp -= 28 * dt * 10;
      else if (bDash && !aDash) a.hp -= 28 * dt * 10;
      else if (aDash && bDash) { a.hp -= 8; b.hp -= 8; }
      else {
        // light bump damage based on power difference
        const diff = aPower - bPower;
        if (Math.abs(diff) > 12) {
          if (diff > 0) b.hp -= 6 * dt * 10; else a.hp -= 6 * dt * 10;
        }
      }

      // knockback
      const force = (aDash || bDash) ? 120 : 35;
      a.vx -= nx * force; a.vy -= ny * force;
      b.vx += nx * force; b.vy += ny * force;
    }
  }

  for (const p of players.values()) {
    if (!p.alive) continue;
    if (p.hp <= 0) {
      p.alive = false;
      p.respawnTimer = 2.0;
      // reward killer approximation: highest recent dash nearby gets score
      let killer = null;
      let best = Infinity;
      for (const other of players.values()) {
        if (other.id === p.id || !other.alive) continue;
        const d = dist(p, other);
        if (d < 180 && d < best) { best = d; killer = other; }
      }
      if (killer) {
        killer.score += 25 + Math.floor(p.energy * 0.3);
        killer.energy += Math.floor(p.energy * 0.25);
      }
      // drop some energy
      const drops = Math.min(10, 3 + Math.floor(p.energy / 15));
      for (let i = 0; i < drops; i++) {
        energyOrbs.push({
          id: Math.random().toString(36).slice(2, 10),
          x: clamp(p.x + rand(-40, 40), 20, WORLD.width - 20),
          y: clamp(p.y + rand(-40, 40), 20, WORLD.height - 20),
          value: rand(5, 10),
          radius: rand(5, 8),
          hue: pick([170, 190, 280, 320, 60, 110])
        });
      }
      if (energyOrbs.length > MAX_ENERGY + 80) energyOrbs.splice(0, energyOrbs.length - (MAX_ENERGY + 80));
    }
  }
}

function updateRespawns(dt) {
  for (const p of players.values()) {
    if (p.alive) continue;
    p.respawnTimer -= dt;
    if (p.respawnTimer <= 0) resetPlayer(p);
  }
}

function leaderboard() {
  return [...players.values()]
    .filter(p => p.alive)
    .sort((a, b) => (b.score + b.energy) - (a.score + a.energy))
    .slice(0, 10)
    .map((p, i) => ({ rank: i + 1, id: p.id, name: p.name, score: p.score, energy: Math.floor(p.energy), color: p.color, skinId: p.skinId || null, isBot: p.isBot }));
}

function snapshotFor(playerId) {
  const me = players.get(playerId);
  return {
    meId: playerId,
    world: WORLD,
    you: me ? {
      id: me.id, x: me.x, y: me.y, hp: me.hp, score: me.score, energy: Math.floor(me.energy),
      radius: me.radius, dashCooldown: me.dashCooldown, dashTime: me.dashTime, alive: me.alive,
      respawnTimer: Math.max(0, me.respawnTimer)
    } : null,
    players: [...players.values()].map(p => ({
      id: p.id, name: p.name, x: p.x, y: p.y, radius: p.radius, color: p.color,
      skinId: p.skinId || null,
      score: p.score, energy: Math.floor(p.energy), hp: p.hp, alive: p.alive, isBot: p.isBot,
      dashing: p.dashTime > 0
    })),
    orbs: energyOrbs,
    leaderboard: leaderboard(),
    stats: { players: [...players.values()].filter(p => !p.isBot).length, bots: [...players.values()].filter(p => p.isBot).length }
  };
}

io.on('connection', async (socket) => {
  socketsById.set(socket.id, socket);
  let account = null;
  try {
    const sessionToken = getSessionToken({ headers: socket.handshake.headers });
    account = await getUserBySession(sessionToken);
  } catch (err) {
    console.error('Socket auth error:', err);
  }
  const player = makePlayer({ id: socket.id, name: account ? account.pseudo : 'Pilot', isBot: false });
  player.accountId = account ? account.id : null;
  player.account = account || null;
  players.set(socket.id, player);

  socket.emit('init', {
    id: socket.id,
    world: WORLD,
    account: account ? { id: account.id, pseudo: account.pseudo, equippedItemId: account.equipped_item_id || null } : null
  });

  socket.on('join', async (data) => {
    const p = players.get(socket.id);
    if (!p) return;
    try {
      const requestedName = (data && typeof data.name === 'string' ? data.name : '').trim().slice(0, 16);
      const name = p.accountId && p.account ? p.account.pseudo : (requestedName || 'Pilot');
      p.name = name;
      const equipped = p.accountId ? await getEquippedItemForUser(p.accountId) : null;
      const requestedColor = (data && typeof data.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(data.color)) ? data.color : null;
      if (equipped) {
        p.color = equipped.value;
        p.skinId = equipped.id;
      } else {
        p.color = requestedColor || p.color;
        p.skinId = null;
      }
      socket.emit('joined', { ok: true, id: p.id, name: p.name, accountId: p.accountId, color: p.color, skinId: p.skinId });
    } catch (err) {
      console.error('Join error:', err);
      socket.emit('joined', { ok: false, error: 'Erreur serveur.' });
    }
  });

  socket.on('input', (data) => {
    const p = players.get(socket.id);
    if (!p || !p.alive || !data) return;
    p.input.up = !!data.up;
    p.input.down = !!data.down;
    p.input.left = !!data.left;
    p.input.right = !!data.right;
    if (data.dash) p.input.dash = true; // latched until consumed
  });

  socket.on('pingCheck', (t) => {
    socket.emit('pongCheck', t);
  });

  socket.on('pingCheck', (t) => socket.emit('pongCheck', t));

  socket.on('disconnect', () => {
    players.delete(socket.id);
    socketsById.delete(socket.id);
  });
});

seedOrbs();
ensureBots();

let last = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  ensureBots();
  updateBots(dt);
  for (const p of players.values()) applyInput(p, dt);
  collectOrbs();
  handleCombat(dt);
  updateRespawns(dt);

  // broadcast personalized snapshots (cheap enough for small .io)
  for (const [id, socket] of socketsById.entries()) {
    socket.emit('state', snapshotFor(id));
  }
}, 1000 / TICK_RATE);

dbReady().then(() => {
  server.listen(PORT, () => {
    console.log(`NeonRush.io running on http://localhost:${PORT}`);
  });
}).catch((err) => {
  console.error('DB init error:', err);
  process.exit(1);
});
