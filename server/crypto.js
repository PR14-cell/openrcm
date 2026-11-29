const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.OPENCRM_DATA_DIR
  ? path.resolve(process.env.OPENCRM_DATA_DIR)
  : process.env.OPENCRM_DB_PATH
    ? path.dirname(path.resolve(process.env.OPENCRM_DB_PATH))
    : path.resolve(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const KEY_FILE = path.join(DATA_DIR, '.master.key');
const SECRET_FILE = path.join(DATA_DIR, '.session.secret');

function loadOrCreateHexSecret(envVarName, filePath, byteLength = 32) {
  const fromEnv = process.env[envVarName];
  if (fromEnv && fromEnv.trim().length >= 32) {
    return crypto.createHash('sha256').update(fromEnv.trim()).digest();
  }
  if (fs.existsSync(filePath)) {
    const hex = fs.readFileSync(filePath, 'utf8').trim();
    if (/^[0-9a-fA-F]{64}$/.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
  }
  const generated = crypto.randomBytes(byteLength);
  fs.writeFileSync(filePath, generated.toString('hex'), { mode: 0o600 });
  return generated;
}

const MASTER_KEY = loadOrCreateHexSecret('ENCRYPTION_KEY', KEY_FILE, 32);
const SESSION_SECRET = loadOrCreateHexSecret('SESSION_SECRET', SECRET_FILE, 32);
const ENC_PREFIX = 'enc:v1:';

function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(ENC_PREFIX);
}

function encryptText(plaintext) {
  if (plaintext === undefined || plaintext === null) return '';
  const str = String(plaintext);
  if (!str) return '';
  if (isEncrypted(str)) return str;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MASTER_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptText(value) {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (!str) return '';
  if (!isEncrypted(str)) return str;

  try {
    const payload = str.slice(ENC_PREFIX.length);
    const parts = payload.split(':');
    if (parts.length !== 3) return '';
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const data = Buffer.from(dataB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', MASTER_KEY, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch (err) {
    console.error('[crypto] Decryption failed:', err.message);
    return '';
  }
}

function blindIndex(value) {
  const norm = (value === undefined || value === null ? '' : String(value)).trim().toLowerCase();
  if (!norm) return '';
  return crypto.createHmac('sha256', MASTER_KEY).update(norm).digest('hex');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signSessionToken(payload, ttlSeconds = 60 * 60 * 24 * 7) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'CRM' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(`${header}.${body}`).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

module.exports = {
  encryptText,
  decryptText,
  isEncrypted,
  blindIndex,
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  ENC_PREFIX,
  KEY_SOURCE: process.env.ENCRYPTION_KEY ? 'ENV' : 'MASTER_KEY_FILE'
};
