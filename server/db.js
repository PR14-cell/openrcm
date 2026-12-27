const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { encryptText, decryptText, isEncrypted, blindIndex } = require('./crypto');

const DATA_DIR = process.env.OPENCRM_DATA_DIR
  ? path.resolve(process.env.OPENCRM_DATA_DIR)
  : path.resolve(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = process.env.OPENCRM_DB_PATH
  ? path.resolve(process.env.OPENCRM_DB_PATH)
  : path.join(DATA_DIR, 'opencrm.db');
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}
const db = new DatabaseSync(DB_PATH);

// Enable WAL mode and foreign keys
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

const DEFAULT_CALL_STATUSES = [
  'Not Called',
  'Attempted / No Answer',
  'Voicemail',
  'Gatekeeper',
  'Callback Scheduled',
  'Interested',
  'Meeting Booked',
  'Not Interested',
  'Wrong Number',
  'DNC'
];

const DEFAULT_LEAD_STATUSES = [
  'New',
  'Contacted',
  'Replied',
  'Interested',
  'Meeting Booked',
  'Not Interested',
  'Bounced',
  'Unsubscribed'
];

function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some(c => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS team_members (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT DEFAULT '',
      email TEXT DEFAULT '',
      password_hash TEXT DEFAULT '',
      role TEXT DEFAULT 'user',
      daily_call_target INTEGER DEFAULT 50,
      daily_email_target INTEGER DEFAULT 50,
      preferences TEXT DEFAULT '{}',
      active INTEGER DEFAULT 1,
      last_login_at TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_leads (
      id TEXT PRIMARY KEY,
      dr TEXT DEFAULT '',
      first_name TEXT DEFAULT '',
      last_name TEXT DEFAULT '',
      email TEXT DEFAULT '',
      email_hash TEXT DEFAULT '',
      company_name TEXT DEFAULT '',
      website TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      phone_hash TEXT DEFAULT '',
      lead_status TEXT DEFAULT 'New',
      assigned_to TEXT DEFAULT '',
      assigned_user_id TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      sequence_name TEXT DEFAULT '',
      last_contacted_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calling_leads (
      id TEXT PRIMARY KEY,
      dr TEXT DEFAULT '',
      first_name TEXT DEFAULT '',
      last_name TEXT DEFAULT '',
      email TEXT DEFAULT '',
      email_hash TEXT DEFAULT '',
      company_name TEXT DEFAULT '',
      website TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      phone_hash TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      work_date TEXT DEFAULT '',
      worked_by TEXT DEFAULT '',
      assigned_to TEXT DEFAULT '',
      assigned_user_id TEXT DEFAULT '',
      follow_up_date TEXT DEFAULT '',
      call_status TEXT DEFAULT 'Not Called',
      interest_level TEXT DEFAULT NULL,
      vapi_call_id TEXT DEFAULT '',
      recording_url TEXT DEFAULT '',
      transcript TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS call_logs (
      id TEXT PRIMARY KEY,
      calling_lead_id TEXT NOT NULL,
      worked_by TEXT DEFAULT '',
      work_date TEXT DEFAULT '',
      follow_up_date TEXT DEFAULT '',
      call_status TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      source TEXT DEFAULT 'manual',
      duration INTEGER DEFAULT 0,
      recording_url TEXT DEFAULT '',
      transcript TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (calling_lead_id) REFERENCES calling_leads(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sequences (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      enabled INTEGER DEFAULT 1,
      version INTEGER DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sequence_steps (
      id TEXT PRIMARY KEY,
      sequence_id TEXT NOT NULL,
      step_type TEXT NOT NULL,
      step_order INTEGER NOT NULL,
      configuration TEXT DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (sequence_id) REFERENCES sequences(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sequence_leads (
      id TEXT PRIMARY KEY,
      lead_id TEXT NOT NULL,
      lead_source TEXT DEFAULT 'email',
      sequence_id TEXT NOT NULL,
      current_step INTEGER DEFAULT 0,
      status TEXT DEFAULT 'pending',
      next_execution TEXT DEFAULT NULL,
      paused_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (sequence_id) REFERENCES sequences(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS email_logs (
      id TEXT PRIMARY KEY,
      lead_id TEXT DEFAULT '',
      sequence_id TEXT DEFAULT '',
      step_id TEXT DEFAULT '',
      to_email TEXT NOT NULL,
      subject TEXT DEFAULT '',
      status TEXT DEFAULT 'sent',
      opened_at TEXT DEFAULT NULL,
      clicked_at TEXT DEFAULT NULL,
      bounced_at TEXT DEFAULT NULL,
      bounce_reason TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Safe migrations for databases created before security & bucket updates
  ensureColumn('team_members', 'username', "TEXT DEFAULT ''");
  ensureColumn('team_members', 'password_hash', "TEXT DEFAULT ''");
  ensureColumn('team_members', 'preferences', "TEXT DEFAULT '{}'");
  ensureColumn('team_members', 'last_login_at', "TEXT DEFAULT ''");

  ensureColumn('email_leads', 'email_hash', "TEXT DEFAULT ''");
  ensureColumn('email_leads', 'phone_hash', "TEXT DEFAULT ''");
  ensureColumn('email_leads', 'address', "TEXT DEFAULT ''");
  ensureColumn('email_leads', 'assigned_user_id', "TEXT DEFAULT ''");

  ensureColumn('calling_leads', 'email_hash', "TEXT DEFAULT ''");
  ensureColumn('calling_leads', 'phone_hash', "TEXT DEFAULT ''");
  ensureColumn('calling_leads', 'address', "TEXT DEFAULT ''");
  ensureColumn('calling_leads', 'assigned_to', "TEXT DEFAULT ''");
  ensureColumn('calling_leads', 'assigned_user_id', "TEXT DEFAULT ''");

  ensureColumn('call_logs', 'counted_as_production', 'INTEGER DEFAULT 1');

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_email_leads_email_hash ON email_leads(email_hash);
    CREATE INDEX IF NOT EXISTS idx_email_leads_bucket ON email_leads(assigned_user_id);
    CREATE INDEX IF NOT EXISTS idx_email_leads_status ON email_leads(lead_status);
    CREATE INDEX IF NOT EXISTS idx_email_leads_created ON email_leads(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_calling_leads_phone_hash ON calling_leads(phone_hash);
    CREATE INDEX IF NOT EXISTS idx_calling_leads_bucket ON calling_leads(assigned_user_id);
    CREATE INDEX IF NOT EXISTS idx_calling_leads_status ON calling_leads(call_status);
    CREATE INDEX IF NOT EXISTS idx_calling_leads_worked_by ON calling_leads(worked_by);
    CREATE INDEX IF NOT EXISTS idx_calling_leads_work_date ON calling_leads(work_date);
    CREATE INDEX IF NOT EXISTS idx_calling_leads_follow_up ON calling_leads(follow_up_date);
    CREATE INDEX IF NOT EXISTS idx_calling_leads_created ON calling_leads(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_call_logs_lead ON call_logs(calling_lead_id);
    CREATE INDEX IF NOT EXISTS idx_call_logs_lead_date ON call_logs(calling_lead_id, work_date);
    CREATE INDEX IF NOT EXISTS idx_call_logs_work_date ON call_logs(work_date);
    CREATE INDEX IF NOT EXISTS idx_sequence_steps_seq ON sequence_steps(sequence_id, step_order);
    CREATE INDEX IF NOT EXISTS idx_sequence_leads_seq ON sequence_leads(sequence_id);
  `);

  // Normalize legacy 'Admin' role casing if present
  db.prepare("UPDATE team_members SET role = 'admin' WHERE LOWER(role) = 'admin'").run();
  db.prepare("UPDATE team_members SET role = 'user' WHERE role NOT IN ('admin', 'user')").run();

  // Seed default settings if missing
  const seedSetting = (key, value) => {
    const existing = db.prepare('SELECT key FROM app_settings WHERE key = ?').get(key);
    if (!existing) {
      db.prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)')
        .run(key, JSON.stringify(value), new Date().toISOString());
    }
  };

  seedSetting('general', {
    companyName: 'Sales Team CRM',
    timezone: 'UTC'
  });
  seedSetting('call_statuses', DEFAULT_CALL_STATUSES);
  seedSetting('lead_statuses', DEFAULT_LEAD_STATUSES);
  seedSetting('smtp', {
    host: process.env.VITE_EMAIL_HOST || '',
    port: process.env.VITE_EMAIL_PORT || '587',
    secure: process.env.VITE_EMAIL_SECURE === 'true',
    user: process.env.VITE_EMAIL_USER || '',
    password: encryptText(process.env.VITE_EMAIL_PASSWORD || ''),
    fromName: 'Sales Team'
  });
  seedSetting('vapi', {
    apiKey: process.env.VITE_VAPI_API_KEY || '',
    privateKey: encryptText(process.env.VITE_VAPI_PRIVATE_KEY || ''),
    assistantId: process.env.VITE_VAPI_ASSISTANT_ID || '',
    phoneNumberId: process.env.VITE_VAPI_PHONE_NUMBER_ID || '',
    ngrokUrl: process.env.NGROK_URL || ''
  });

  const migratedFlag = db.prepare("SELECT value FROM app_settings WHERE key = 'encryption_migrated_v1'").get();
  if (!migratedFlag) {
    migratePlaintextToEncrypted();
    seedSetting('encryption_migrated_v1', true);
  }
}

function migratePlaintextToEncrypted() {
  // Encrypt any plaintext email_leads
  const emailRows = db.prepare('SELECT id, email, phone, website, notes, email_hash, phone_hash FROM email_leads').all();
  const updEmail = db.prepare('UPDATE email_leads SET email = ?, phone = ?, website = ?, notes = ?, email_hash = ?, phone_hash = ? WHERE id = ?');
  for (const r of emailRows) {
    const needsEnc =
      (r.email && !isEncrypted(r.email)) ||
      (r.phone && !isEncrypted(r.phone)) ||
      (r.website && !isEncrypted(r.website)) ||
      (r.notes && !isEncrypted(r.notes));
    if (needsEnc) {
      const plainEmail = decryptText(r.email);
      const plainPhone = decryptText(r.phone);
      updEmail.run(
        encryptText(plainEmail),
        encryptText(plainPhone),
        encryptText(decryptText(r.website)),
        encryptText(decryptText(r.notes)),
        blindIndex(plainEmail),
        blindIndex(plainPhone.replace(/\D/g, '')),
        r.id
      );
    }
  }

  // Encrypt any plaintext calling_leads
  const callingRows = db.prepare('SELECT id, email, phone, website, notes, transcript, email_hash, phone_hash FROM calling_leads').all();
  const updCalling = db.prepare('UPDATE calling_leads SET email = ?, phone = ?, website = ?, notes = ?, transcript = ?, email_hash = ?, phone_hash = ? WHERE id = ?');
  for (const r of callingRows) {
    const needsEnc =
      (r.email && !isEncrypted(r.email)) ||
      (r.phone && !isEncrypted(r.phone)) ||
      (r.website && !isEncrypted(r.website)) ||
      (r.notes && !isEncrypted(r.notes)) ||
      (r.transcript && !isEncrypted(r.transcript));
    if (needsEnc) {
      const plainEmail = decryptText(r.email);
      const plainPhone = decryptText(r.phone);
      updCalling.run(
        encryptText(plainEmail),
        encryptText(plainPhone),
        encryptText(decryptText(r.website)),
        encryptText(decryptText(r.notes)),
        encryptText(decryptText(r.transcript)),
        blindIndex(plainEmail),
        blindIndex(plainPhone.replace(/\D/g, '')),
        r.id
      );
    }
  }

  // Encrypt any plaintext call_logs
  const logRows = db.prepare('SELECT id, notes, transcript FROM call_logs').all();
  const updLog = db.prepare('UPDATE call_logs SET notes = ?, transcript = ? WHERE id = ?');
  for (const r of logRows) {
    if ((r.notes && !isEncrypted(r.notes)) || (r.transcript && !isEncrypted(r.transcript))) {
      updLog.run(
        encryptText(decryptText(r.notes)),
        encryptText(decryptText(r.transcript)),
        r.id
      );
    }
  }
}

function decryptEmailLead(row) {
  if (!row) return row;
  return {
    ...row,
    email: decryptText(row.email),
    phone: decryptText(row.phone),
    website: decryptText(row.website),
    address: decryptText(row.address),
    notes: decryptText(row.notes),
  };
}

function decryptCallingLead(row) {
  if (!row) return row;
  return {
    ...row,
    email: decryptText(row.email),
    phone: decryptText(row.phone),
    website: decryptText(row.website),
    address: decryptText(row.address),
    notes: decryptText(row.notes),
    transcript: decryptText(row.transcript),
  };
}

function decryptCallLog(row) {
  if (!row) return row;
  return {
    ...row,
    notes: decryptText(row.notes),
    transcript: decryptText(row.transcript),
  };
}

function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try {
    const parsed = JSON.parse(row.value);
    if (key === 'smtp' && parsed && parsed.password) {
      parsed.password = decryptText(parsed.password);
    }
    if (key === 'vapi' && parsed && parsed.privateKey) {
      parsed.privateKey = decryptText(parsed.privateKey);
    }
    return parsed;
  } catch {
    return fallback;
  }
}

function setSetting(key, value) {
  const toSave = { ...value };
  if (key === 'smtp' && !Array.isArray(value) && toSave.password) {
    toSave.password = encryptText(toSave.password);
  }
  if (key === 'vapi' && !Array.isArray(value) && toSave.privateKey) {
    toSave.privateKey = encryptText(toSave.privateKey);
  }
  const serialized = Array.isArray(value) ? JSON.stringify(value) : JSON.stringify(toSave);
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, serialized, new Date().toISOString());
}

initDb();

module.exports = {
  db,
  DB_PATH,
  getSetting,
  setSetting,
  decryptEmailLead,
  decryptCallingLead,
  decryptCallLog,
  DEFAULT_CALL_STATUSES,
  DEFAULT_LEAD_STATUSES
};
