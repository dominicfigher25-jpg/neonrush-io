const express = require('express');
const Stripe = require('stripe');
const { db, getUserBySession } = require('./db');
const { getSessionToken } = require('./auth');

const router = express.Router();

const stripeKey = process.env.STRIPE_SECRET_KEY || '';
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || '';
const stripe = stripeKey ? new Stripe(stripeKey) : null;
const stripeEnabled = Boolean(stripe);

const ITEMS = [
  { id: 'skin-cyan-pulse', name: 'Cyan Pulse', type: 'skin', value: '#00e5ff', glow: '#7dffff', price: 1.99, rarity: 'rare', tagline: 'Anneau néon propre et rapide.', fx: { shape: 'ring', trail: 'pulse' } },
  { id: 'skin-magma-core', name: 'Magma Core', type: 'skin', value: '#ff4d2e', glow: '#ff9a3c', price: 2.99, rarity: 'rare', tagline: 'Cœur en fusion avec traînée chaude.', fx: { shape: 'core', trail: 'fire' } },
  { id: 'skin-toxic-blade', name: 'Toxic Blade', type: 'skin', value: '#a6ff00', glow: '#d8ff4a', price: 3.49, rarity: 'epic', tagline: 'Pointes toxiques et aura acide.', fx: { shape: 'spikes', trail: 'pulse' } },
  { id: 'skin-violet-halo', name: 'Violet Halo', type: 'skin', value: '#c04cff', glow: '#ff8cff', price: 4.49, rarity: 'epic', tagline: 'Double halo plasma premium.', fx: { shape: 'halo', trail: 'orbit' } },
  { id: 'skin-ice-crown', name: 'Ice Crown', type: 'skin', value: '#eefbff', glow: '#9be9ff', price: 5.99, rarity: 'legendary', tagline: 'Couronne glacée, look élite.', fx: { shape: 'crown', trail: 'ice' } },
  { id: 'skin-gold-king', name: 'Gold King', type: 'skin', value: '#ffd54a', glow: '#fff2a8', price: 6.99, rarity: 'legendary', tagline: 'Or royal avec éclat de champion.', fx: { shape: 'royal', trail: 'spark' } },
  { id: 'skin-shadow-reaper', name: 'Shadow Reaper', type: 'skin', value: '#7d8cff', glow: '#5b6dff', price: 7.99, rarity: 'mythic', tagline: 'Aura sombre, style légende.', fx: { shape: 'reaper', trail: 'smoke' } },
  { id: 'skin-rainbow-god', name: 'Rainbow God', type: 'skin', value: '#ffffff', glow: '#ff7ae6', price: 9.99, rarity: 'mythic', tagline: 'Skin ultime arc-en-ciel animé.', fx: { shape: 'rainbow', trail: 'rainbow' } }
];

const RARITY_META = {
  rare: { label: 'RARE', rank: 1 },
  epic: { label: 'ÉPIQUE', rank: 2 },
  legendary: { label: 'LÉGENDAIRE', rank: 3 },
  mythic: { label: 'MYTHIQUE', rank: 4 }
};

const LEGACY_IDS = {
  'color-ice': 'skin-cyan-pulse',
  'color-cyan': 'skin-cyan-pulse',
  'color-plasma': 'skin-violet-halo',
  'color-violet': 'skin-violet-halo',
  'color-toxique': 'skin-toxic-blade',
  'color-lime': 'skin-toxic-blade',
  'color-sang': 'skin-magma-core',
  'color-magma': 'skin-magma-core',
  'color-blanc': 'skin-ice-crown',
  'color-rose': 'skin-violet-halo',
  'color-gold': 'skin-gold-king',
  'color-shadow': 'skin-shadow-reaper'
};

function getItemById(id) {
  const resolved = LEGACY_IDS[id] || id;
  return ITEMS.find(item => item.id === resolved) || null;
}

function resolveItemId(id) {
  return LEGACY_IDS[id] || id;
}

function getOwnedItemIds(userId) {
  const rows = db.prepare("SELECT item_id FROM purchases WHERE user_id = ? AND status IN ('demo', 'paid')").all(String(userId));
  return new Set(rows.map(row => resolveItemId(row.item_id)));
}

function getEquippedItemForUser(userId) {
  if (!userId) return null;
  const user = db.prepare('SELECT equipped_item_id FROM users WHERE id = ?').get(String(userId));
  if (!user || !user.equipped_item_id) return null;
  const item = getItemById(user.equipped_item_id);
  if (!item) return null;
  if (!getOwnedItemIds(userId).has(item.id)) return null;
  return item;
}

function requireUser(req, res) {
  const user = getUserBySession(getSessionToken(req));
  if (!user) {
    res.status(401).json({ ok: false, error: 'Connecte-toi d’abord.' });
    return null;
  }
  return user;
}

function decorate(item, owned, equippedItemId) {
  return {
    id: item.id,
    name: item.name,
    type: item.type,
    value: item.value,
    glow: item.glow,
    price: item.price,
    currency: 'EUR',
    rarity: item.rarity,
    rarityLabel: (RARITY_META[item.rarity] || RARITY_META.rare).label,
    tagline: item.tagline,
    fx: item.fx || { shape: 'ring', trail: 'pulse' },
    owned,
    equipped: equippedItemId === item.id
  };
}

function grantPurchase(userId, itemId) {
  const item = getItemById(itemId);
  if (!item) return false;
  db.prepare('INSERT OR IGNORE INTO purchases (user_id, item_id, status, created_at) VALUES (?, ?, ?, ?)')
    .run(String(userId), itemId, 'paid', new Date().toISOString());
  return true;
}

router.get('/items', (req, res) => {
  const user = getUserBySession(getSessionToken(req));
  const owned = user ? getOwnedItemIds(user.id) : new Set();
  const equippedItemId = user && user.equipped_item_id ? user.equipped_item_id : null;
  const items = ITEMS
    .slice()
    .sort((a, b) => (RARITY_META[a.rarity].rank - RARITY_META[b.rarity].rank) || (a.price - b.price))
    .map(item => decorate(item, owned.has(item.id), equippedItemId));
  res.json({
    ok: true,
    mode: stripeEnabled ? 'stripe' : 'demo',
    stripeEnabled,
    currency: 'EUR',
    items
  });
});

router.post('/checkout', async (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (!stripeEnabled) {
    return res.status(503).json({ ok: false, error: 'Stripe n’est pas configuré sur ce serveur.' });
  }
  const item = getItemById(req.body && req.body.itemId);
  if (!item) return res.status(404).json({ ok: false, error: 'Objet introuvable.' });
  if (getOwnedItemIds(user.id).has(item.id)) {
    return res.status(409).json({ ok: false, error: 'Tu possèdes déjà cet objet.' });
  }

  try {
    const origin = (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      managed_payments: { enabled: false },
      line_items: [{
        price_data: {
          currency: 'eur',
          product_data: { name: `NeonRush.io - ${item.name}`, description: item.tagline },
          unit_amount: Math.round(item.price * 100)
        },
        quantity: 1
      }],
      client_reference_id: user.id,
      metadata: { userId: user.id, itemId: item.id },
      success_url: `${origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?checkout=cancel`
    });
    res.json({ ok: true, url: session.url });
  } catch (err) {
    console.error('Stripe checkout error:', err);
    res.status(500).json({ ok: false, error: 'Impossible de créer le paiement.' });
  }
});

async function handleStripeWebhook(req, res) {
  if (!stripeEnabled || !webhookSecret) {
    return res.status(503).send('Stripe webhook non configuré');
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], webhookSecret);
  } catch (err) {
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const session = event.data.object;
    if (session.payment_status === 'paid' || event.type === 'checkout.session.async_payment_succeeded') {
      const userId = session.metadata && session.metadata.userId ? session.metadata.userId : session.client_reference_id;
      const itemId = session.metadata && session.metadata.itemId;
      if (userId && itemId) grantPurchase(userId, itemId);
    }
  }

  res.json({ received: true });
}

router.post('/demo-buy', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (stripeEnabled) {
    return res.status(403).json({ ok: false, error: 'La boutique utilise de vrais paiements.' });
  }
  const item = getItemById(req.body && req.body.itemId);
  if (!item) return res.status(404).json({ ok: false, error: 'Objet introuvable.' });

  db.prepare('INSERT OR IGNORE INTO purchases (user_id, item_id, status, created_at) VALUES (?, ?, ?, ?)')
    .run(user.id, item.id, 'demo', new Date().toISOString());

  res.json({ ok: true, item: decorate(item, true, user.equipped_item_id), demo: true });
});

router.post('/equip', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const itemId = req.body && typeof req.body.itemId === 'string' ? req.body.itemId : null;

  if (!itemId) {
    db.prepare('UPDATE users SET equipped_item_id = NULL WHERE id = ?').run(user.id);
    return res.json({ ok: true, equipped: null });
  }

  const item = getItemById(itemId);
  if (!item) return res.status(404).json({ ok: false, error: 'Objet introuvable.' });
  if (!getOwnedItemIds(user.id).has(item.id)) {
    return res.status(403).json({ ok: false, error: 'Tu ne possèdes pas encore cet objet.' });
  }

  db.prepare('UPDATE users SET equipped_item_id = ? WHERE id = ?').run(item.id, user.id);
  res.json({ ok: true, equipped: item.id });
});

module.exports = {
  router,
  ITEMS,
  getItemById,
  getOwnedItemIds,
  getEquippedItemForUser,
  handleStripeWebhook
};
