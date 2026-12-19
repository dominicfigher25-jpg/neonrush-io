const { createClient } = require('@libsql/client');
const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const tursoUrl = process.env.TURSO_DATABASE_URL || '';
const tursoToken = process.env.TURSO_AUTH_TOKEN || '';
const useTurso = Boolean(tursoUrl && tursoToken);

let db = null;
let sql = null;

if (useTurso) {
  db = createClient({ url: tursoUrl, authToken: tursoToken });
  sql = {
    async exec(q) { await db.executeMultiple(q); },
    async get(q, args = []) { const r = await db.execute({ sql: q, args }); return r.rows[0] || undefined; },
    async all(q, args = []) { const r = await db.execute({ sql: q, args }); return r.rows; },
    async run(q, args = []) { await db.execute({ sql: q, args }); }
  };
} else {
  const dbPath = process.env.NEONRUSH_DB_PATH || path.join(__dirname, '..', 'data', 'neonrush.db');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const local = new DatabaseSync(dbPath);
  db = local;
  sql = {
    async exec(q) { local.exec(q); },
    async get(q, args = []) { return local.prepare(q).get(...args); },
    async all(q, args = []) { return local.prepare(q).all(...args); },
    async run(q, args = []) { local.prepare(q).run(...args); }
  };
}

let readyPromise = null;
async function ready() {
  if (!readyPromise) {
    readyPromise = (async () => {
      await sql.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          pseudo TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sessions (
          token TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS purchases (
          user_id TEXT NOT NULL,
          item_id TEXT NOT NULL,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (user_id, item_id),
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
      `);
      try {
        await sql.exec('ALTER TABLE users ADD COLUMN equipped_item_id TEXT');
      } catch (err) {
        const msg = String(err && err.message || err).toLowerCase();
        if (!msg.includes('duplicate column name') && !msg.includes('already exists')) throw err;
      }
    })();
  }
  return readyPromise;
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function publicUser(user) {
  if (!user) return null;
  return { id: user.id, pseudo: user.pseudo, createdAt: user.created_at, equippedItemId: user.equipped_item_id || null };
}

async function getUserByEmail(email) {
  await ready();
  return sql.get('SELECT * FROM users WHERE email = ?', [String(email).toLowerCase()]);
}

async function getUserById(id) {
  await ready();
  return sql.get('SELECT * FROM users WHERE id = ?', [String(id)]);
}

async function createUser({ pseudo, email, password }) {
  await ready();
  const id = crypto.randomUUID();
  const passwordHash = hashPassword(password);
  const createdAt = new Date().toISOString();
  await sql.run('INSERT INTO users (id, pseudo, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
    [id, pseudo, String(email).toLowerCase(), passwordHash, createdAt]);
  return getUserById(id);
}

async function createSession(userId) {
  await ready();
  const token = crypto.randomBytes(32).toString('hex');
  const createdAt = new Date().toISOString();
  await sql.run('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)', [token, userId, createdAt]);
  return token;
}

async function getUserBySession(token) {
  await ready();
  if (!token) return null;
  return sql.get(`
    SELECT u.* FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `, [String(token)]);
}

async function deleteSession(token) {
  await ready();
  if (!token) return;
  await sql.run('DELETE FROM sessions WHERE token = ?', [String(token)]);
}

async function getOwnedItemIds(userId) {
  await ready();
  const rows = await sql.all("SELECT item_id FROM purchases WHERE user_id = ? AND status IN ('demo', 'paid')", [String(userId)]);
  return new Set(rows.map(row => row.item_id));
}

async function hasOwnedItem(userId, itemId) {
  await ready();
  const row = await sql.get("SELECT 1 as ok FROM purchases WHERE user_id = ? AND item_id = ? AND status IN ('demo', 'paid')", [String(userId), String(itemId)]);
  return Boolean(row);
}

async function grantPurchase(userId, itemId, status = 'paid') {
  await ready();
  await sql.run('INSERT OR IGNORE INTO purchases (user_id, item_id, status, created_at) VALUES (?, ?, ?, ?)',
    [String(userId), String(itemId), status, new Date().toISOString()]);
}

async function getEquippedItemId(userId) {
  await ready();
  const user = await sql.get('SELECT equipped_item_id FROM users WHERE id = ?', [String(userId)]);
  return user ? (user.equipped_item_id || null) : null;
}

async function setEquippedItemId(userId, itemIdOrNull) {
  await ready();
  await sql.run('UPDATE users SET equipped_item_id = ? WHERE id = ?', [itemIdOrNull || null, String(userId)]);
}

module.exports = {
  ready,
  hashPassword,
  verifyPassword,
  publicUser,
  getUserByEmail,
  getUserById,
  createUser,
  createSession,
  getUserBySession,
  deleteSession,
  getOwnedItemIds,
  hasOwnedItem,
  grantPurchase,
  getEquippedItemId,
  setEquippedItemId
};
