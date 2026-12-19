const express = require('express');
const {
  verifyPassword,
  publicUser,
  getUserByEmail,
  createUser,
  createSession,
  getUserBySession,
  deleteSession
} = require('./db');

const router = express.Router();
const COOKIE_NAME = 'neonrush_session';

function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(value);
  }
  return cookies;
}

function getSessionToken(req) {
  return parseCookies(req.headers.cookie)[COOKIE_NAME] || null;
}

function setSessionCookie(res, token) {
  const secure = process.env.NODE_ENV === 'production' ? 'Secure; ' : '';
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; ${secure}SameSite=Lax; Path=/; Max-Age=2592000`);
}

function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === 'production' ? 'Secure; ' : '';
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; ${secure}SameSite=Lax; Path=/; Max-Age=0`);
}

function validatePseudo(pseudo) {
  return typeof pseudo === 'string' && pseudo.trim().length >= 2 && pseudo.trim().length <= 16;
}

function validateEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && email.trim().length <= 254;
}

function validatePassword(password) {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128;
}

router.get('/me', async (req, res) => {
  try {
    const user = await getUserBySession(getSessionToken(req));
    res.json({ ok: true, user: publicUser(user) });
  } catch (err) {
    console.error('Me error:', err);
    res.status(500).json({ ok: false, error: 'Erreur serveur.' });
  }
});

router.post('/register', async (req, res) => {
  const pseudo = typeof req.body.pseudo === 'string' ? req.body.pseudo.trim().slice(0, 16) : '';
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!validatePseudo(pseudo)) return res.status(400).json({ ok: false, error: 'Pseudo invalide (2 à 16 caractères).' });
  if (!validateEmail(email)) return res.status(400).json({ ok: false, error: 'Email invalide.' });
  if (!validatePassword(password)) return res.status(400).json({ ok: false, error: 'Mot de passe invalide (8 caractères minimum).' });

  try {
    if (await getUserByEmail(email)) return res.status(409).json({ ok: false, error: 'Cet email est déjà utilisé.' });
    const user = await createUser({ pseudo, email, password });
    const token = await createSession(user.id);
    setSessionCookie(res, token);
    res.json({ ok: true, user: publicUser(user) });
  } catch (err) {
    if (err && String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ ok: false, error: 'Cet email est déjà utilisé.' });
    }
    console.error('Register error:', err);
    res.status(500).json({ ok: false, error: 'Erreur serveur.' });
  }
});

router.post('/login', async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!validateEmail(email) || !password) {
    return res.status(400).json({ ok: false, error: 'Email ou mot de passe invalide.' });
  }

  try {
    const user = await getUserByEmail(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ ok: false, error: 'Email ou mot de passe incorrect.' });
    }
    const token = await createSession(user.id);
    setSessionCookie(res, token);
    res.json({ ok: true, user: publicUser(user) });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ ok: false, error: 'Erreur serveur.' });
  }
});

router.post('/logout', async (req, res) => {
  try {
    await deleteSession(getSessionToken(req));
  } catch (err) {
    console.error('Logout error:', err);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

module.exports = { router, getSessionToken };
