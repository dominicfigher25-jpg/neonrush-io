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
  { id: 'color-cyan', name: 'Cyan Pulse', type: 'color', value: '#00e5ff', glow: '#00e5ff', price: 1.99, rarity: 'rare', tagline: 'Le classique néon, ultra clean.' },
  { id: 'color-magma', name: 'Magma', type: 'color', value: '#ff4d2e', glow: '#ff7a00', price: 2.49, rarity: 'rare', tagline: 'Orange chaud, impossible à rater.' },
  { id: 'color-lime', name: 'Lime Flash', type: 'color', value: '#a6ff00', glow: '#d8ff4a', price: 2.99, rarity: 'rare', tagline: 'Vert électrique, style arcade.' },
  { id: 'color-violet', name: 'Violet Plasma', type: 'color', value: '#c04cff', glow: '#ff6dff', price: 3.99, rarity: 'epic', tagline: 'Violet intense avec halo premium.' },
  { id: 'color-rose', name: 'Rose Ultra', type: 'color', value: '#ff2bd6', glow: '#ff7ae6', price: 3.99, rarity: 'epic', tagline: 'Rose néon, look champion.' },
  { id: 'color-gold', name: 'Or Royal', type: 'color', value: '#ffd54a', glow: '#fff0a8', price: 4.99, rarity: 'legendary', tagline: 'Doré premium pour les meilleurs.' },
  { id: 'color-ice', name: 'Blanc Glacial', type: 'color', value: '#f6fbff', glow: '#b8f2ff', price: 5.99, rarity: 'legendary', tagline: 'Blanc pur avec aura glacée.' },
  { id: 'color-shadow', name: 'Shadow Core', type: 'color', value: '#7d8cff', glow: '#4a5cff', price: 6.99, rarity: 'mythic', tagline: 'Bleu sombre, rare et mystérieux.' }
];

const RARITY_META = {
  rare: { label: 'RARE', rank: 1 },
  epic: { label: 'ÉPIQUE', rank: 2 },
  legendary: { label: 'LÉGENDAIRE', rank: 3 },
  mythic: { label: 'MYTHIQUE', rank: 4 }
};

const LEGACY_IDS = {
  'color-plasma': 'color-violet',
  'color-toxique': 'color-lime',
  'color-sang': 'color-magma',
  'color-blanc': 'color-ice'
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
