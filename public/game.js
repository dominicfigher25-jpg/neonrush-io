(() => {
  'use strict';

  // ---------- DOM ----------
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const menu = document.getElementById('menu');
  const playBtn = document.getElementById('playBtn');
  const pseudoInput = document.getElementById('pseudo');
  const hud = document.getElementById('hud');
  const hudScore = document.getElementById('hudScore');
  const hudBest = document.getElementById('hudBest');
  const hudEnergy = document.getElementById('hudEnergy');
  const hudHpBar = document.getElementById('hudHpBar');
  const hudDashBar = document.getElementById('hudDashBar');
  const leaderboardList = document.getElementById('leaderboardList');
  const miniStats = document.getElementById('miniStats');
  const deathOverlay = document.getElementById('deathOverlay');
  const respawnTimerEl = document.getElementById('respawnTimer');
  const deathScoreEl = document.getElementById('deathScore');
  const mobileControls = document.getElementById('mobileControls');
  const joystickZone = document.getElementById('joystickZone');
  const joystickBase = document.getElementById('joystickBase');
  const joystickKnob = document.getElementById('joystickKnob');
  const dashBtn = document.getElementById('dashBtn');
  const colorPicks = document.getElementById('colorPicks');
  const accountPanel = document.getElementById('accountPanel');
  const loginTab = document.getElementById('loginTab');
  const registerTab = document.getElementById('registerTab');
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');
  const loginEmail = document.getElementById('loginEmail');
  const loginPassword = document.getElementById('loginPassword');
  const registerPseudo = document.getElementById('registerPseudo');
  const registerEmail = document.getElementById('registerEmail');
  const registerPassword = document.getElementById('registerPassword');
  const authMessage = document.getElementById('authMessage');
  const loggedInBar = document.getElementById('loggedInBar');
  const accountPseudo = document.getElementById('accountPseudo');
  const logoutBtn = document.getElementById('logoutBtn');
  const guestGroup = document.getElementById('guestGroup');
  const shopBtn = document.getElementById('shopBtn');
  const shopOverlay = document.getElementById('shopOverlay');
  const closeShopBtn = document.getElementById('closeShopBtn');
  const shopItems = document.getElementById('shopItems');
  const shopMessage = document.getElementById('shopMessage');
  const shopNote = document.getElementById('shopNote');

  // ---------- State ----------
  const socket = io();
  let myId = null;
  let world = { width: 3200, height: 2200 };
  let players = [];
  let orbs = [];
  let leaderboard = [];
  let me = null;
  let joined = false;
  let selectedColor = '#00e5ff';
  let account = null;
  let shopCatalog = [];
  let shopOpen = false;
  let stripeEnabled = false;
  let bestScore = Number(localStorage.getItem('neonrush_best') || 0) || 0;
  let boostFlash = 0;
  let pingMs = 0;

  const SKIN_FX = {
    'skin-cyan-pulse': { shape: 'ring', trail: 'pulse' },
    'skin-magma-core': { shape: 'core', trail: 'fire' },
    'skin-toxic-blade': { shape: 'spikes', trail: 'pulse' },
    'skin-violet-halo': { shape: 'halo', trail: 'orbit' },
    'skin-ice-crown': { shape: 'crown', trail: 'ice' },
    'skin-gold-king': { shape: 'royal', trail: 'spark' },
    'skin-shadow-reaper': { shape: 'reaper', trail: 'smoke' },
    'skin-rainbow-god': { shape: 'rainbow', trail: 'rainbow' }
  };

  function skinFx(id) {
    return SKIN_FX[id] || { shape: 'ring', trail: 'pulse' };
  }

  function skinColor(base, id, time) {
    if (id === 'skin-rainbow-god') {
      const hue = (time * 0.12) % 360;
      return `hsl(${hue}, 100%, 60%)`;
    }
    return base || '#00e5ff';
  }

  function drawSkinPreview(canvasEl, item) {
    const c = canvasEl.getContext('2d');
    const w = canvasEl.width;
    const h = canvasEl.height;
    const cx = w / 2;
    const cy = h / 2 + 4;
    const r = 20;
    const fx = item.fx || skinFx(item.id);
    const color = item.id === 'skin-rainbow-god' ? '#ff5eea' : (item.value || '#00e5ff');
    const glow = item.glow || color;
    c.clearRect(0, 0, w, h);

    const bg = c.createRadialGradient(cx, cy, 4, cx, cy, 46);
    bg.addColorStop(0, 'rgba(255,255,255,0.08)');
    bg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);

    c.save();
    c.shadowColor = glow;
    c.shadowBlur = 18;
    c.strokeStyle = color;
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(cx, cy, r + 4, 0, Math.PI * 2);
    c.stroke();
    c.restore();

    if (fx.shape === 'halo' || fx.shape === 'rainbow') {
      c.save();
      c.strokeStyle = color;
      c.globalAlpha = 0.7;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, r + 12, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
    if (fx.shape === 'spikes') {
      c.save();
      c.strokeStyle = color;
      c.lineWidth = 2;
      for (let i = 0; i < 10; i++) {
        const a = (Math.PI * 2 * i) / 10;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * (r + 3), cy + Math.sin(a) * (r + 3));
        c.lineTo(cx + Math.cos(a) * (r + 11), cy + Math.sin(a) * (r + 11));
        c.stroke();
      }
      c.restore();
    }
    if (fx.shape === 'crown') {
      c.save();
      c.fillStyle = color;
      c.shadowColor = glow;
      c.shadowBlur = 10;
      c.beginPath();
      c.moveTo(cx - 14, cy - r - 2);
      c.lineTo(cx - 7, cy - r - 16);
      c.lineTo(cx, cy - r - 5);
      c.lineTo(cx + 7, cy - r - 18);
      c.lineTo(cx + 14, cy - r - 2);
      c.closePath();
      c.fill();
      c.restore();
    }
    if (fx.shape === 'royal') {
      c.save();
      c.strokeStyle = '#fff3a8';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, r + 14, -Math.PI * 0.85, -Math.PI * 0.15);
      c.stroke();
      c.restore();
    }

    const body = c.createRadialGradient(cx - 7, cy - 7, 4, cx, cy, r);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.25, color);
    body.addColorStop(1, '#0b1020');
    c.fillStyle = body;
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = fx.shape === 'reaper' ? 'rgba(140,150,255,0.3)' : 'rgba(255,255,255,0.35)';
    c.beginPath();
    c.arc(cx - 6, cy - 6, r * 0.35, 0, Math.PI * 2);
    c.fill();

    if (fx.shape === 'core') {
      c.strokeStyle = '#ffd2a1';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
      c.stroke();
    }
    if (fx.shape === 'rainbow') {
      const g = c.createLinearGradient(cx - r, cy, cx + r, cy);
      ['#ff4d6d','#ffd54a','#7dff6b','#4dd9ff','#c77dff'].forEach((col, i) => g.addColorStop(i / 4, col));
      c.strokeStyle = g;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(cx, cy, r + 8, 0, Math.PI * 2);
      c.stroke();
    }
  }

  // camera
  const camera = { x: 0, y: 0, zoom: 1 };

  // input
  const keys = { up: false, down: false, left: false, right: false, dash: false };
  let dashQueued = false;
  const pointer = { active: false, id: null, startX: 0, startY: 0, dx: 0, dy: 0 };

  // stars/parallax
  const stars = [];
  function initStars() {
    stars.length = 0;
    const count = 180;
    for (let i = 0; i < count; i++) {
      stars.push({
        x: Math.random() * world.width,
        y: Math.random() * world.height,
        r: Math.random() * 2 + 0.2,
        a: Math.random() * 0.6 + 0.2,
        p: Math.random() * 0.5 + 0.2
      });
    }
  }
  initStars();

  // ---------- Helpers ----------
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function isMobile() {
    return window.matchMedia('(pointer: coarse)').matches || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  }
  function updateMobileVisibility() {
    const show = joined && isMobile();
    mobileControls.classList.toggle('hidden', !show);
  }
  window.addEventListener('resize', updateMobileVisibility);

  // ---------- Menu ----------
  colorPicks.addEventListener('click', (e) => {
    const btn = e.target.closest('.color-pick');
    if (!btn) return;
    colorPicks.querySelectorAll('.color-pick').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    selectedColor = btn.dataset.color || selectedColor;
  });

  function getSavedName() {
    return localStorage.getItem('neonrush_name') || '';
  }
  function saveName(name) {
    try { localStorage.setItem('neonrush_name', name); } catch (_) {}
  }
  pseudoInput.value = getSavedName();

  async function apiRequest(path, options = {}) {
    try {
      const response = await fetch(path, {
        ...options,
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'Erreur réseau.');
      return data;
    } catch (err) {
      throw new Error(err.message || 'Impossible de contacter le serveur.');
    }
  }

  function showAuthMessage(text, success = false) {
    authMessage.textContent = text;
    authMessage.classList.toggle('success', success);
  }

  function showShopMessage(text, success = false) {
    shopMessage.textContent = text;
    shopMessage.classList.toggle('success', success);
  }

  function applyEquippedColor() {
    const equipped = shopCatalog.find(item => item.equipped && item.type === 'color');
    if (equipped) {
      selectedColor = equipped.value;
      colorPicks.querySelectorAll('.color-pick').forEach(btn => btn.classList.remove('selected'));
      return;
    }
    const currentPick = [...colorPicks.querySelectorAll('.color-pick')].find(btn => btn.dataset.color === selectedColor);
    if (!currentPick) {
      selectedColor = '#00e5ff';
      colorPicks.querySelectorAll('.color-pick').forEach(btn => {
        btn.classList.toggle('selected', btn.dataset.color === selectedColor);
      });
    }
  }

  function renderShop() {
    shopItems.innerHTML = '';
    for (const item of shopCatalog) {
      const card = document.createElement('div');
      card.className = `shop-item ${item.rarity || 'rare'}${item.equipped ? ' equipped' : ''}`;

      const top = document.createElement('div');
      top.className = 'shop-item-top';

      const preview = document.createElement('canvas');
      preview.className = 'shop-preview';
      preview.width = 96;
      preview.height = 96;
      drawSkinPreview(preview, item);

      const info = document.createElement('div');
      info.className = 'shop-item-info';
      const name = document.createElement('div');
      name.className = 'shop-name';
      name.textContent = item.name;
      const meta = document.createElement('div');
      meta.className = `shop-meta shop-rarity ${item.rarity || 'rare'}`;
      meta.textContent = item.rarityLabel || item.rarity || 'RARE';
      const tagline = document.createElement('div');
      tagline.className = 'shop-tagline';
      tagline.textContent = item.tagline || 'Skin néon premium.';
      info.append(name, meta, tagline);
      top.append(preview, info);

      const foot = document.createElement('div');
      foot.className = 'shop-foot';

      const price = document.createElement('div');
      price.className = 'shop-price';
      price.textContent = `${Number(item.price).toFixed(2).replace('.', ',')} €`;

      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'shop-action' + (item.equipped ? ' equipped' : (item.owned ? ' owned' : ''));
      action.textContent = item.equipped ? 'ÉQUIPÉ' : (item.owned ? 'ÉQUIPER' : (stripeEnabled ? 'ACHETER' : 'DÉBLOQUER'));
      action.addEventListener('click', () => shopAction(item));

      foot.append(price, action);
      card.append(top, foot);
      shopItems.appendChild(card);
    }
  }

  async function loadShop() {
    try {
      const data = await apiRequest('/api/shop/items');
      shopCatalog = data.items || [];
      stripeEnabled = Boolean(data.stripeEnabled);
      shopNote.textContent = stripeEnabled
        ? 'Skins premium • Paiement sécurisé Stripe • Débloqué sur ton compte'
        : 'Mode démo local : les skins peuvent être débloqués sans paiement.';
      applyEquippedColor();
      if (shopOpen) renderShop();
    } catch (err) {
      showShopMessage(err.message);
    }
  }

  async function shopAction(item) {
    showShopMessage('Patientez...');
    try {
      if (!item.owned) {
        if (stripeEnabled) {
          const data = await apiRequest('/api/shop/checkout', {
            method: 'POST',
            body: JSON.stringify({ itemId: item.id })
          });
          window.location.href = data.url;
          return;
        }
        await apiRequest('/api/shop/demo-buy', {
          method: 'POST',
          body: JSON.stringify({ itemId: item.id })
        });
      } else if (item.equipped) {
        await apiRequest('/api/shop/equip', {
          method: 'POST',
          body: JSON.stringify({ itemId: null })
        });
      } else {
        await apiRequest('/api/shop/equip', {
          method: 'POST',
          body: JSON.stringify({ itemId: item.id })
        });
      }
      await loadShop();
      showShopMessage('Objet mis à jour.', true);
    } catch (err) {
      showShopMessage(err.message);
    }
  }

  function updateAccountUI() {
    if (account) {
      accountPanel.classList.add('hidden');
      loggedInBar.classList.remove('hidden');
      accountPseudo.textContent = account.pseudo;
      guestGroup.classList.add('hidden');
      pseudoInput.value = account.pseudo;
      shopBtn.classList.remove('hidden');
      loadShop();
    } else {
      accountPanel.classList.remove('hidden');
      loggedInBar.classList.add('hidden');
      guestGroup.classList.remove('hidden');
      shopBtn.classList.add('hidden');
      shopOpen = false;
      shopOverlay.classList.add('hidden');
      shopCatalog = [];
    }
  }

  async function refreshAccount() {
    try {
      const data = await apiRequest('/api/auth/me');
      account = data.user;
      updateAccountUI();
    } catch (_) {
      account = null;
      updateAccountUI();
    }
  }

  function showAuthTab(tab) {
    const register = tab === 'register';
    loginTab.classList.toggle('active', !register);
    registerTab.classList.toggle('active', register);
    loginForm.classList.toggle('hidden', register);
    registerForm.classList.toggle('hidden', !register);
    showAuthMessage('');
  }

  loginTab.addEventListener('click', () => showAuthTab('login'));
  registerTab.addEventListener('click', () => showAuthTab('register'));

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAuthMessage('Connexion...');
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail.value, password: loginPassword.value })
      });
      account = data.user;
      loginPassword.value = '';
      showAuthMessage('Connexion réussie.', true);
      updateAccountUI();
    } catch (err) {
      showAuthMessage(err.message);
    }
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAuthMessage('Création du compte...');
    try {
      const data = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          pseudo: registerPseudo.value,
          email: registerEmail.value,
          password: registerPassword.value
        })
      });
      account = data.user;
      registerForm.reset();
      showAuthMessage('Compte créé.', true);
      updateAccountUI();
    } catch (err) {
      showAuthMessage(err.message);
    }
  });

  logoutBtn.addEventListener('click', async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch (_) {}
    account = null;
    showAuthMessage('Déconnecté.', true);
    updateAccountUI();
  });

  shopBtn.addEventListener('click', () => {
    shopOpen = true;
    shopOverlay.classList.remove('hidden');
    showShopMessage('');
    loadShop();
  });

  function closeShop() {
    shopOpen = false;
    shopOverlay.classList.add('hidden');
  }

  closeShopBtn.addEventListener('click', closeShop);
  shopOverlay.addEventListener('click', (e) => {
    if (e.target === shopOverlay) closeShop();
  });

  const checkoutParams = new URLSearchParams(window.location.search);
  const checkoutStatus = checkoutParams.get('checkout');
  if (checkoutStatus === 'success' || checkoutStatus === 'cancel') {
    shopOpen = true;
    shopOverlay.classList.remove('hidden');
    if (checkoutStatus === 'success') {
      showShopMessage('Paiement reçu. Vérification en cours...', true);
      setTimeout(loadShop, 1500);
    } else {
      showShopMessage('Paiement annulé.');
    }
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  refreshAccount();

  function startGame() {
    const name = account ? account.pseudo : ((pseudoInput.value || '').trim().slice(0, 16) || `Pilot-${Math.floor(Math.random() * 999)}`);
    if (!account) saveName(name);
    socket.emit('join', { name, color: selectedColor });
    joined = true;
    menu.classList.add('hidden');
    hud.classList.remove('hidden');
    updateMobileVisibility();
    // prevent page scrolling on mobile
    document.body.style.touchAction = 'none';
  }

  playBtn.addEventListener('click', startGame);
  pseudoInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') startGame();
  });

  // ---------- Input: keyboard ----------
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
    if (e.code === 'KeyW' || e.code === 'ArrowUp') keys.up = true;
    if (e.code === 'KeyS' || e.code === 'ArrowDown') keys.down = true;
    if (e.code === 'KeyA' || e.code === 'ArrowLeft') keys.left = true;
    if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.right = true;
    if (e.code === 'Space') { keys.dash = true; dashQueued = true; }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyW' || e.code === 'ArrowUp') keys.up = false;
    if (e.code === 'KeyS' || e.code === 'ArrowDown') keys.down = false;
    if (e.code === 'KeyA' || e.code === 'ArrowLeft') keys.left = false;
    if (e.code === 'KeyD' || e.code === 'ArrowRight') keys.right = false;
    if (e.code === 'Space') keys.dash = false;
  });

  // ---------- Input: joystick ----------
  function resetJoystick() {
    pointer.active = false;
    pointer.id = null;
    pointer.dx = 0; pointer.dy = 0;
    joystickKnob.style.transform = 'translate(-50%, -50%)';
  }
  function updateJoystick(clientX, clientY) {
    const rect = joystickBase.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.32;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const d = Math.hypot(dx, dy) || 1;
    const clamped = Math.min(maxR, d);
    dx = (dx / d) * clamped;
    dy = (dy / d) * clamped;
    joystickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    // normalized -1..1
    pointer.dx = dx / maxR;
    pointer.dy = dy / maxR;
  }

  joystickZone.addEventListener('pointerdown', (e) => {
    pointer.active = true;
    pointer.id = e.pointerId;
    joystickZone.setPointerCapture(e.pointerId);
    updateJoystick(e.clientX, e.clientY);
  });
  joystickZone.addEventListener('pointermove', (e) => {
    if (!pointer.active || e.pointerId !== pointer.id) return;
    updateJoystick(e.clientX, e.clientY);
  });
  joystickZone.addEventListener('pointerup', (e) => {
    if (e.pointerId !== pointer.id) return;
    resetJoystick();
  });
  joystickZone.addEventListener('pointercancel', resetJoystick);

  function bindDashButton() {
    const fire = (e) => { e.preventDefault(); dashQueued = true; dashBtn.classList.add('active'); };
    const release = (e) => { e.preventDefault(); dashBtn.classList.remove('active'); };
    dashBtn.addEventListener('pointerdown', fire);
    dashBtn.addEventListener('pointerup', release);
    dashBtn.addEventListener('pointerleave', release);
    dashBtn.addEventListener('pointercancel', release);
  }
  bindDashButton();

  // ---------- Networking ----------
  socket.on('init', (data) => {
    myId = data.id;
    if (data.world) world = data.world;
    if (data.account) {
      account = data.account;
      updateAccountUI();
    }
    initStars();
  });

  socket.on('state', (state) => {
    if (!state) return;
    world = state.world || world;
    players = state.players || [];
    orbs = state.orbs || [];
    leaderboard = state.leaderboard || [];
    me = state.you || null;
    if (state.stats) {
      miniStats.dataset.base = `${state.stats.players} joueur(s) en ligne • ${state.stats.bots} bots`;
      miniStats.textContent = miniStats.dataset.base;
    }
    renderHUD();
  });

  setInterval(() => {
    if (!joined) return;
    socket.emit('pingCheck', Date.now());
  }, 2000);
  socket.on('pongCheck', (t) => {
    pingMs = Math.max(0, Date.now() - Number(t || 0));
  });

  function sendInput() {
    if (!joined) return;
    // combine keyboard + joystick
    let up = keys.up;
    let down = keys.down;
    let left = keys.left;
    let right = keys.right;
    if (pointer.active) {
      const dead = 0.18;
      if (pointer.dy < -dead) up = true;
      if (pointer.dy > dead) down = true;
      if (pointer.dx < -dead) left = true;
      if (pointer.dx > dead) right = true;
    }
    socket.emit('input', { up, down, left, right, dash: dashQueued });
    dashQueued = false;
  }
  setInterval(sendInput, 1000 / 30);

  // ---------- HUD ----------
  function renderHUD() {
    if (!me) return;
    if (me.score > bestScore) {
      bestScore = me.score;
      try { localStorage.setItem('neonrush_best', String(bestScore)); } catch (_) {}
    }
    hudScore.textContent = String(me.score);
    hudBest.textContent = String(bestScore);
    hudEnergy.textContent = String(me.energy);
    hudHpBar.style.width = `${clamp(me.hp, 0, 100)}%`;
    const dashReady = me.dashCooldown <= 0 ? 1 : 1 - (me.dashCooldown / 2.2);
    hudDashBar.style.width = `${clamp(dashReady, 0, 1) * 100}%`;
    const baseStats = miniStats.dataset.base || miniStats.textContent || '';
    miniStats.textContent = pingMs ? `${baseStats} • ${pingMs}ms` : baseStats;

    leaderboardList.innerHTML = '';
    leaderboard.forEach(entry => {
      const li = document.createElement('li');
      if (entry.id === myId) li.classList.add('me');
      const rank = document.createElement('span');
      rank.className = 'lb-rank';
      rank.textContent = entry.rank;
      const dot = document.createElement('span');
      dot.className = 'lb-dot';
      dot.style.background = entry.color;
      dot.style.color = entry.color;
      const name = document.createElement('span');
      name.className = 'lb-name';
      name.textContent = entry.name + (entry.isBot ? ' [BOT]' : '');
      const score = document.createElement('span');
      score.className = 'lb-score';
      score.textContent = String(entry.score);
      li.append(rank, dot, name, score);
      leaderboardList.appendChild(li);
    });

    if (me.alive) {
      deathOverlay.classList.add('hidden');
    } else {
      deathOverlay.classList.remove('hidden');
      respawnTimerEl.textContent = Math.max(0, me.respawnTimer).toFixed(1);
      deathScoreEl.textContent = String(me.score);
    }
  }

  // ---------- Rendering ----------
  function worldToScreen(x, y) {
    return { x: (x - camera.x) * camera.zoom, y: (y - camera.y) * camera.zoom };
  }

  function updateCamera() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // choose zoom to show enough arena
    const targetZoom = clamp(Math.min(w / 1400, h / 900), 0.55, 1.0);
    camera.zoom = lerp(camera.zoom, targetZoom, 0.05);

    let targetX, targetY;
    if (me && me.alive) {
      targetX = me.x - (w / 2) / camera.zoom;
      targetY = me.y - (h / 2) / camera.zoom;
    } else {
      // overview center
      targetX = world.width / 2 - (w / 2) / camera.zoom;
      targetY = world.height / 2 - (h / 2) / camera.zoom;
    }
    camera.x = lerp(camera.x, targetX, 0.08);
    camera.y = lerp(camera.y, targetY, 0.08);
    // clamp
    const maxX = world.width - w / camera.zoom;
    const maxY = world.height - h / camera.zoom;
    if (maxX > 0) camera.x = clamp(camera.x, 0, maxX); else camera.x = maxX / 2;
    if (maxY > 0) camera.y = clamp(camera.y, 0, maxY); else camera.y = maxY / 2;
  }

  function clear() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);
    // background gradient
    const g = ctx.createRadialGradient(w * 0.5, h * 0.35, 50, w * 0.5, h * 0.6, Math.max(w, h));
    g.addColorStop(0, '#141a3a');
    g.addColorStop(0.5, '#090c1a');
    g.addColorStop(1, '#03040a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  function drawStars() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const s of stars) {
      const sx = (s.x - camera.x * s.p) * camera.zoom;
      const sy = (s.y - camera.y * s.p) * camera.zoom;
      // wrap-ish skip if far out
      if (sx < -20 || sy < -20 || sx > w + 20 || sy > h + 20) continue;
      ctx.globalAlpha = s.a;
      ctx.fillStyle = '#bfefff';
      ctx.beginPath();
      ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawGrid() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const gridSize = 100;
    const startX = Math.floor(camera.x / gridSize) * gridSize;
    const startY = Math.floor(camera.y / gridSize) * gridSize;
    const endX = camera.x + w / camera.zoom + gridSize;
    const endY = camera.y + h / camera.zoom + gridSize;

    ctx.lineWidth = 1;
    // minor grid
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.06)';
    ctx.beginPath();
    for (let x = startX; x <= endX; x += gridSize) {
      const sx = (x - camera.x) * camera.zoom;
      ctx.moveTo(sx, 0); ctx.lineTo(sx, h);
    }
    for (let y = startY; y <= endY; y += gridSize) {
      const sy = (y - camera.y) * camera.zoom;
      ctx.moveTo(0, sy); ctx.lineTo(w, sy);
    }
    ctx.stroke();

    // major grid
    const major = gridSize * 5;
    const mStartX = Math.floor(camera.x / major) * major;
    const mStartY = Math.floor(camera.y / major) * major;
    ctx.strokeStyle = 'rgba(255, 43, 214, 0.07)';
    ctx.beginPath();
    for (let x = mStartX; x <= endX; x += major) {
      const sx = (x - camera.x) * camera.zoom;
      ctx.moveTo(sx, 0); ctx.lineTo(sx, h);
    }
    for (let y = mStartY; y <= endY; y += major) {
      const sy = (y - camera.y) * camera.zoom;
      ctx.moveTo(0, sy); ctx.lineTo(w, sy);
    }
    ctx.stroke();
  }

  function drawWorldBounds() {
    const tl = worldToScreen(0, 0);
    const br = worldToScreen(world.width, world.height);
    const w = br.x - tl.x;
    const h = br.y - tl.y;

    // outer glow
    ctx.save();
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 30;
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.8)';
    ctx.lineWidth = 3;
    ctx.strokeRect(tl.x, tl.y, w, h);
    ctx.restore();

    // inner border
    ctx.strokeStyle = 'rgba(255, 43, 214, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(tl.x + 6, tl.y + 6, w - 12, h - 12);

    // corner accents
    const corners = [
      [tl.x, tl.y, 1, 1],
      [br.x, tl.y, -1, 1],
      [tl.x, br.y, 1, -1],
      [br.x, br.y, -1, -1]
    ];
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 15;
    for (const [cx, cy, sx, sy] of corners) {
      const len = 40;
      ctx.beginPath();
      ctx.moveTo(cx, cy + sy * len);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + sx * len, cy);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }

  function drawOrbs(time) {
    for (const o of orbs) {
      const p = worldToScreen(o.x, o.y);
      if (p.x < -30 || p.y < -30 || p.x > window.innerWidth + 30 || p.y > window.innerHeight + 30) continue;
      const pulse = 1 + Math.sin(time * 0.004 + o.x * 0.05) * 0.18;
      const r = o.radius * pulse;
      const color = `hsla(${o.hue}, 100%, 60%,`;
      // glow
      ctx.save();
      ctx.shadowColor = `hsla(${o.hue}, 100%, 60%, 0.9)`;
      ctx.shadowBlur = 18;
      ctx.fillStyle = color + '0.9)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      // core
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPlayer(p, time) {
    if (!p.alive) return;
    const pos = worldToScreen(p.x, p.y);
    const r = p.radius * camera.zoom;
    if (pos.x < -r - 70 || pos.y < -r - 70 || pos.x > window.innerWidth + r + 70 || pos.y > window.innerHeight + r + 70) return;

    const isMe = p.id === myId;
    const fx = skinFx(p.skinId);
    const color = skinColor(p.color || '#00e5ff', p.skinId, time);
    const glow = p.skinId === 'skin-gold-king' ? '#fff0a8' : color;

    if (p.dashing) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = color;
      ctx.shadowColor = glow;
      ctx.shadowBlur = 35;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r * 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (fx.shape === 'halo' || fx.shape === 'rainbow') {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 2;
      ctx.shadowColor = glow;
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r + 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.shadowColor = glow;
    ctx.shadowBlur = isMe ? 32 : 22;
    ctx.strokeStyle = color;
    ctx.lineWidth = isMe ? 3 : 2.2;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r + 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    if (fx.shape === 'spikes') {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.shadowColor = glow;
      ctx.shadowBlur = 10;
      for (let i = 0; i < 10; i++) {
        const a = (Math.PI * 2 * i) / 10 + time * 0.0015;
        ctx.beginPath();
        ctx.moveTo(pos.x + Math.cos(a) * (r + 2), pos.y + Math.sin(a) * (r + 2));
        ctx.lineTo(pos.x + Math.cos(a) * (r + 10), pos.y + Math.sin(a) * (r + 10));
        ctx.stroke();
      }
      ctx.restore();
    }

    if (fx.shape === 'crown') {
      ctx.save();
      ctx.fillStyle = color;
      ctx.shadowColor = glow;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(pos.x - r * 0.7, pos.y - r - 2);
      ctx.lineTo(pos.x - r * 0.35, pos.y - r - 16);
      ctx.lineTo(pos.x, pos.y - r - 4);
      ctx.lineTo(pos.x + r * 0.35, pos.y - r - 18);
      ctx.lineTo(pos.x + r * 0.7, pos.y - r - 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    if (fx.shape === 'royal') {
      ctx.save();
      ctx.strokeStyle = '#fff3a8';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r + 13, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.stroke();
      ctx.restore();
    }

    const bodyGrad = ctx.createRadialGradient(pos.x - r * 0.3, pos.y - r * 0.3, r * 0.2, pos.x, pos.y, r);
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(0.25, color);
    bodyGrad.addColorStop(1, 'rgba(10,10,20,0.92)');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = fx.shape === 'reaper' ? 'rgba(140,150,255,0.28)' : 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.arc(pos.x - r * 0.25, pos.y - r * 0.25, r * 0.35, 0, Math.PI * 2);
    ctx.fill();

    if (fx.shape === 'core') {
      ctx.save();
      ctx.strokeStyle = '#ffd2a1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r * 0.55, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const energyRatio = clamp((p.energy || 0) / 120, 0, 1);
    if (energyRatio > 0.01) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 2.2;
      ctx.shadowColor = glow;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * energyRatio);
      ctx.stroke();
      ctx.restore();
    }

    const barW = Math.max(36, r * 2);
    const barH = 5;
    const bx = pos.x - barW / 2;
    const by = pos.y - r - 18;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    roundRect(ctx, bx, by, barW, barH, 3); ctx.fill();
    const hpRatio = clamp((p.hp || 0) / 100, 0, 1);
    const hpColor = hpRatio > 0.5 ? '#39ff14' : (hpRatio > 0.25 ? '#ffe600' : '#ff3b6a');
    ctx.fillStyle = hpColor;
    ctx.shadowColor = hpColor;
    ctx.shadowBlur = 8;
    roundRect(ctx, bx, by, barW * hpRatio, barH, 3); ctx.fill();
    ctx.shadowBlur = 0;

    ctx.font = `${isMe ? '700' : '600'} ${Math.max(11, 13 * camera.zoom + 4)}px Rajdhani, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillText(p.name, pos.x + 1, by - 3);
    ctx.fillStyle = isMe ? '#ffffff' : '#dcecff';
    ctx.fillText(p.name, pos.x, by - 4);

    if (p.isBot) {
      ctx.font = `600 ${Math.max(9, 10 * camera.zoom + 2)}px Orbitron, sans-serif`;
      ctx.fillStyle = 'rgba(255,230,0,0.8)';
      ctx.textBaseline = 'top';
      ctx.fillText('BOT', pos.x, pos.y + r + 10);
    }

    if (isMe) {
      const t = time * 0.004;
      const yOff = Math.sin(t) * 4;
      ctx.fillStyle = color;
      ctx.shadowColor = glow;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y - r - 30 + yOff);
      ctx.lineTo(pos.x - 6, pos.y - r - 40 + yOff);
      ctx.lineTo(pos.x + 6, pos.y - r - 40 + yOff);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function drawMinimap() {
    const w = 170;
    const h = (world.height / world.width) * w;
    const pad = 16;
    const x = window.innerWidth - w - pad;
    const y = window.innerHeight - h - pad - (isMobile() && joined ? 10 : 0);
    // hide on very small screens when menu visible
    if (window.innerWidth < 520) return;

    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = 'rgba(8, 12, 26, 0.7)';
    ctx.strokeStyle = 'rgba(0,229,255,0.35)';
    ctx.lineWidth = 1;
    roundRect(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    const scaleX = w / world.width;
    const scaleY = h / world.height;

    // orbs (sampled)
    ctx.fillStyle = 'rgba(0,229,255,0.25)';
    for (let i = 0; i < orbs.length; i += 4) {
      const o = orbs[i];
      ctx.fillRect(x + o.x * scaleX, y + o.y * scaleY, 1.5, 1.5);
    }

    // players
    for (const p of players) {
      if (!p.alive) continue;
      const px = x + p.x * scaleX;
      const py = y + p.y * scaleY;
      ctx.fillStyle = p.id === myId ? '#ffffff' : p.color;
      ctx.beginPath();
      ctx.arc(px, py, p.id === myId ? 3 : 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // camera viewport
    const vw = (window.innerWidth / camera.zoom) * scaleX;
    const vh = (window.innerHeight / camera.zoom) * scaleY;
    const vx = x + camera.x * scaleX;
    const vy = y + camera.y * scaleY;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(vx, vy, vw, vh);

    ctx.restore();
  }

  function drawVignette() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const g = ctx.createRadialGradient(w/2, h/2, Math.min(w,h)*0.25, w/2, h/2, Math.max(w,h)*0.7);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0,0,w,h);
  }

  function frame(time) {
    requestAnimationFrame(frame);
    updateCamera();
    clear();
    drawStars();
    drawGrid();
    drawWorldBounds();
    drawOrbs(time);

    // sort players by radius for nicer overlap
    const sorted = [...players].sort((a, b) => a.radius - b.radius);
    for (const p of sorted) drawPlayer(p, time);

    drawMinimap();
    drawVignette();
  }
  requestAnimationFrame(frame);

  // ---------- Misc ----------
  // prevent context menu on long press
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  // keep mobile controls in sync
  setInterval(updateMobileVisibility, 1000);

  // reconnect hint
  socket.on('disconnect', () => {
    miniStats.textContent = 'Déconnecté - reconnexion...';
  });
  socket.on('connect', () => {
    if (joined) {
      const name = account ? account.pseudo : ((pseudoInput.value || '').trim().slice(0, 16) || 'Pilot');
      socket.emit('join', { name, color: selectedColor });
    }
  });

})();
