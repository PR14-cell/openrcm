const express = require('express');
const crypto = require('crypto');
const { db } = require('./db');
const { hashPassword, verifyPassword, signSessionToken, verifySessionToken } = require('./crypto');

const router = express.Router();
const COOKIE_NAME = 'opencrm_session';

// Simple brute-force rate limiter for login attempts
const loginAttempts = new Map();
const MAX_ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

function checkRateLimit(key) {
  const now = Date.now();
  if (loginAttempts.size > 500) {
    for (const [k, v] of loginAttempts) {
      if (now - v.firstAt > WINDOW_MS) loginAttempts.delete(k);
    }
  }
  const entry = loginAttempts.get(key);
  if (!entry || now - entry.firstAt > WINDOW_MS) {
    loginAttempts.set(key, { count: 1, firstAt: now });
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_ATTEMPTS;
}

function clearRateLimit(key) {
  loginAttempts.delete(key);
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  cookieHeader.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  });
  return out;
}

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[COOKIE_NAME] || null;
}

function sanitizeUser(row) {
  if (!row) return null;
  let prefs = {};
  try {
    prefs = JSON.parse(row.preferences || '{}');
  } catch {
    prefs = {};
  }
  return {
    id: row.id,
    name: row.name,
    username: row.username || '',
    email: row.email || '',
    role: row.role === 'admin' ? 'admin' : 'user',
    daily_call_target: row.daily_call_target || 50,
    daily_email_target: row.daily_email_target || 50,
    active: Boolean(row.active),
    preferences: prefs,
    last_login_at: row.last_login_at || '',
    created_at: row.created_at,
  };
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  const payload = verifySessionToken(token);
  if (!payload || !payload.uid) {
    return res.status(401).json({ success: false, error: 'Authentication required' });
  }
  const userRow = db.prepare('SELECT * FROM team_members WHERE id = ?').get(payload.uid);
  if (!userRow || !userRow.active) {
    return res.status(401).json({ success: false, error: 'Account inactive or not found' });
  }
  req.user = sanitizeUser(userRow);
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ success: false, error: 'Admin privileges required' });
  }
  next();
}

function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.HTTPS === 'true',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

function isSystemInitialized() {
  const adminWithPass = db
    .prepare("SELECT id FROM team_members WHERE role = 'admin' AND password_hash != '' AND active = 1 LIMIT 1")
    .get();
  return Boolean(adminWithPass);
}

// Check if initial admin setup is needed
router.get('/status', (req, res) => {
  res.json({
    success: true,
    initialized: isSystemInitialized(),
  });
});

// First-time Admin setup (disabled once an Admin with a password exists)
router.post('/setup-admin', (req, res) => {
  try {
    if (isSystemInitialized()) {
      return res.status(403).json({ success: false, error: 'Admin is already configured. Please sign in.' });
    }
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const username = String(req.body.username || '').trim().toLowerCase() || email;
    const password = String(req.body.password || '');

    if (!name || !email || password.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'Name, valid email, and password (min 6 characters) are required.',
      });
    }

    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);

    // Upgrade existing seeded Team Admin row if present without password, else create new
    const legacyAdmin = db.prepare("SELECT * FROM team_members WHERE password_hash = '' LIMIT 1").get();
    let userId;
    if (legacyAdmin) {
      userId = legacyAdmin.id;
      db.prepare(`
        UPDATE team_members
        SET name = ?, username = ?, email = ?, password_hash = ?, role = 'admin', active = 1, last_login_at = ?
        WHERE id = ?
      `).run(name, username, email, passwordHash, now, userId);
    } else {
      userId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO team_members (id, name, username, email, password_hash, role, daily_call_target, daily_email_target, active, last_login_at, created_at)
        VALUES (?, ?, ?, ?, ?, 'admin', 50, 50, 1, ?, ?)
      `).run(userId, name, username, email, passwordHash, now, now);
    }

    const user = sanitizeUser(db.prepare('SELECT * FROM team_members WHERE id = ?').get(userId));
    const token = signSessionToken({ uid: user.id, role: user.role });
    setSessionCookie(res, token);
    res.status(201).json({ success: true, user, token });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Login with username or email + password
router.post('/login', (req, res) => {
  try {
    const identifier = String(req.body.identifier || req.body.email || req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const rateKey = `${req.ip}:${identifier}`;

    if (!checkRateLimit(rateKey)) {
      return res.status(429).json({
        success: false,
        error: 'Too many failed login attempts. Please wait 15 minutes and try again.',
      });
    }

    if (!identifier || !password) {
      return res.status(400).json({ success: false, error: 'Username/email and password are required' });
    }

    const userRow = db
      .prepare('SELECT * FROM team_members WHERE LOWER(email) = ? OR LOWER(username) = ? OR LOWER(name) = ? LIMIT 1')
      .get(identifier, identifier, identifier);

    if (!userRow || !userRow.password_hash || !verifyPassword(password, userRow.password_hash)) {
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    }

    if (!userRow.active) {
      return res.status(403).json({ success: false, error: 'Your account has been deactivated by an administrator.' });
    }

    clearRateLimit(rateKey);
    const now = new Date().toISOString();
    db.prepare('UPDATE team_members SET last_login_at = ? WHERE id = ?').run(now, userRow.id);

    const user = sanitizeUser(db.prepare('SELECT * FROM team_members WHERE id = ?').get(userRow.id));
    const token = signSessionToken({ uid: user.id, role: user.role });
    setSessionCookie(res, token);
    res.json({ success: true, user, token });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.json({ success: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ success: true, user: req.user });
});

router.put('/me/preferences', requireAuth, (req, res) => {
  try {
    const nextPrefs = req.body.preferences || {};
    const merged = { ...(req.user.preferences || {}), ...nextPrefs };
    db.prepare('UPDATE team_members SET preferences = ? WHERE id = ?')
      .run(JSON.stringify(merged), req.user.id);
    const updated = sanitizeUser(db.prepare('SELECT * FROM team_members WHERE id = ?').get(req.user.id));
    res.json({ success: true, user: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/change-password', requireAuth, (req, res) => {
  try {
    const currentPassword = String(req.body.currentPassword || '');
    const newPassword = String(req.body.newPassword || '');

    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, error: 'New password must be at least 6 characters.' });
    }

    const row = db.prepare('SELECT * FROM team_members WHERE id = ?').get(req.user.id);
    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      return res.status(400).json({ success: false, error: 'Current password is incorrect.' });
    }

    db.prepare('UPDATE team_members SET password_hash = ? WHERE id = ?')
      .run(hashPassword(newPassword), req.user.id);
    res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = {
  authRouter: router,
  requireAuth,
  requireAdmin,
  sanitizeUser,
};
