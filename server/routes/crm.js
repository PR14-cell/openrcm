const express = require('express');
const crypto = require('crypto');
const {
  db,
  getSetting,
  setSetting,
  decryptEmailLead,
  decryptCallingLead,
  decryptCallLog,
  DEFAULT_CALL_STATUSES,
  DEFAULT_LEAD_STATUSES
} = require('../db');
const { encryptText, blindIndex, hashPassword, KEY_SOURCE } = require('../crypto');
const { requireAuth, requireAdmin, sanitizeUser } = require('../auth');

const router = express.Router();

// Require valid authenticated session for all CRM API routes
router.use(requireAuth);

const nowIso = () => new Date().toISOString();
const todayDate = () => {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};
const cleanStr = (val) => (val === undefined || val === null ? '' : String(val).trim());

function normalizeDate(val) {
  const s = cleanStr(val);
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().split('T')[0];
  }
  return s;
}

function normCompany(v) {
  return cleanStr(v).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normPhone(v) {
  const digits = cleanStr(v).replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) {
    return digits.slice(1);
  }
  return digits;
}

function normAddress(v) {
  return cleanStr(v).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normWebsite(v) {
  return cleanStr(v)
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0]
    .split('?')[0]
    .trim();
}

function normEmail(v) {
  return cleanStr(v).toLowerCase();
}

/**
 * Build composite 2-field duplicate detection keys:
 * facility/company + number, address + number, website + number,
 * facility + website, facility + address, email + number, etc.
 */
function buildDuplicateKeys(lead, includeSingleEmail = false) {
  const keys = [];
  const co = normCompany(lead.company_name);
  const ph = normPhone(lead.phone);
  const addr = normAddress(lead.address);
  const web = normWebsite(lead.website);
  const em = normEmail(lead.email);
  const fullName = `${cleanStr(lead.first_name).toLowerCase()}${cleanStr(lead.last_name).toLowerCase()}`.replace(/[^a-z0-9]/g, '');

  if (co && ph) keys.push(`co+ph:${co}|${ph}`);
  if (addr && ph) keys.push(`addr+ph:${addr}|${ph}`);
  if (web && ph) keys.push(`web+ph:${web}|${ph}`);
  if (co && web) keys.push(`co+web:${co}|${web}`);
  if (co && addr) keys.push(`co+addr:${co}|${addr}`);
  if (addr && web) keys.push(`addr+web:${addr}|${web}`);
  if (em && ph) keys.push(`em+ph:${em}|${ph}`);
  if (em && co) keys.push(`em+co:${em}|${co}`);
  if (fullName && ph) keys.push(`name+ph:${fullName}|${ph}`);
  if (fullName && co) keys.push(`name+co:${fullName}|${co}`);
  if (includeSingleEmail && em) keys.push(`em:${em}`);

  return keys;
}

function resolveBucketAssignee(requestedUserId, requestedName, fallbackUser) {
  if (requestedUserId) {
    const member = db.prepare('SELECT id, name FROM team_members WHERE id = ?').get(requestedUserId);
    if (member) return { id: member.id, name: member.name };
  }
  if (requestedName) {
    const member = db.prepare('SELECT id, name FROM team_members WHERE LOWER(name) = ?').get(cleanStr(requestedName).toLowerCase());
    if (member) return { id: member.id, name: member.name };
    return { id: '', name: cleanStr(requestedName) };
  }
  if (fallbackUser) {
    return { id: fallbackUser.id, name: fallbackUser.name };
  }
  return { id: '', name: '' };
}

function userCanAccessLead(user, lead) {
  if (!user || !lead) return false;
  if (user.role === 'admin') return true;
  if (lead.assigned_user_id && lead.assigned_user_id === user.id) return true;
  if (lead.assigned_to && lead.assigned_to.toLowerCase() === user.name.toLowerCase()) return true;
  if (lead.worked_by && lead.worked_by.toLowerCase() === user.name.toLowerCase()) return true;
  return false;
}

// ==========================================
// TEAM MEMBERS (Users in the system)
// ==========================================
router.get('/team', (req, res) => {
  try {
    const activeOnly = req.query.active === 'true';
    const sql = activeOnly
      ? 'SELECT * FROM team_members WHERE active = 1 ORDER BY name ASC'
      : 'SELECT * FROM team_members ORDER BY active DESC, name ASC';
    const rows = db.prepare(sql).all();
    res.json({ success: true, data: rows.map(sanitizeUser) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/team', requireAdmin, (req, res) => {
  try {
    const name = cleanStr(req.body.name);
    const email = cleanStr(req.body.email).toLowerCase();
    const username = cleanStr(req.body.username).toLowerCase() || email;
    const password = String(req.body.password || '');
    const role = req.body.role === 'admin' ? 'admin' : 'user';

    if (!name) {
      return res.status(400).json({ success: false, error: 'Name is required' });
    }
    if (!email && !username) {
      return res.status(400).json({ success: false, error: 'Email or Username is required for login' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, error: 'Password (min 6 characters) is required' });
    }

    const dup = db
      .prepare("SELECT id FROM team_members WHERE (email != '' AND LOWER(email) = ?) OR (username != '' AND LOWER(username) = ?)")
      .get(email, username);
    if (dup) {
      return res.status(400).json({ success: false, error: 'A user with that email or username already exists' });
    }

    const id = crypto.randomUUID();
    const createdAt = nowIso();
    const dailyCallTarget = Number(req.body.daily_call_target) || 50;
    const dailyEmailTarget = Number(req.body.daily_email_target) || 50;
    const passwordHash = hashPassword(password);

    db.prepare(`
      INSERT INTO team_members (id, name, username, email, password_hash, role, daily_call_target, daily_email_target, active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(id, name, username, email, passwordHash, role, dailyCallTarget, dailyEmailTarget, createdAt);

    const created = db.prepare('SELECT * FROM team_members WHERE id = ?').get(id);
    res.status(201).json({ success: true, data: sanitizeUser(created) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/team/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM team_members WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }
    const name = cleanStr(req.body.name) || existing.name;
    const email = req.body.email !== undefined ? cleanStr(req.body.email).toLowerCase() : existing.email;
    const username = req.body.username !== undefined ? cleanStr(req.body.username).toLowerCase() : existing.username;
    const role = req.body.role === 'admin' ? 'admin' : req.body.role === 'user' ? 'user' : existing.role;
    const dailyCallTarget = req.body.daily_call_target !== undefined ? Number(req.body.daily_call_target) : existing.daily_call_target;
    const dailyEmailTarget = req.body.daily_email_target !== undefined ? Number(req.body.daily_email_target) : existing.daily_email_target;
    const active = req.body.active !== undefined ? (req.body.active ? 1 : 0) : existing.active;
    const passwordHash = req.body.password && String(req.body.password).length >= 6
      ? hashPassword(String(req.body.password))
      : existing.password_hash;

    // Prevent deactivating the last active admin
    if (existing.role === 'admin' && (!active || role !== 'admin')) {
      const otherAdmin = db
        .prepare("SELECT id FROM team_members WHERE role = 'admin' AND active = 1 AND id != ? LIMIT 1")
        .get(id);
      if (!otherAdmin) {
        return res.status(400).json({ success: false, error: 'Cannot remove or deactivate the only active Admin' });
      }
    }

    db.prepare(`
      UPDATE team_members
      SET name = ?, username = ?, email = ?, password_hash = ?, role = ?, daily_call_target = ?, daily_email_target = ?, active = ?
      WHERE id = ?
    `).run(name, username, email, passwordHash, role, dailyCallTarget, dailyEmailTarget, active, id);

    // Keep bucket display name in sync if user was renamed
    if (name !== existing.name) {
      db.prepare('UPDATE email_leads SET assigned_to = ? WHERE assigned_user_id = ?').run(name, id);
      db.prepare('UPDATE calling_leads SET assigned_to = ? WHERE assigned_user_id = ?').run(name, id);
    }

    const updated = db.prepare('SELECT * FROM team_members WHERE id = ?').get(id);
    res.json({ success: true, data: sanitizeUser(updated) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/team/:id', requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    if (id === req.user.id) {
      return res.status(400).json({ success: false, error: 'You cannot delete your own active admin account' });
    }
    db.prepare("UPDATE email_leads SET assigned_user_id = '', assigned_to = '' WHERE assigned_user_id = ?").run(id);
    db.prepare("UPDATE calling_leads SET assigned_user_id = '', assigned_to = '' WHERE assigned_user_id = ?").run(id);
    db.prepare('DELETE FROM team_members WHERE id = ?').run(id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// PRODUCTION BUCKET SUMMARY (Admin & User views)
// ==========================================
router.get('/buckets/summary', (req, res) => {
  try {
    const members = db.prepare('SELECT * FROM team_members WHERE active = 1 ORDER BY name ASC').all().map(sanitizeUser);
    const visibleMembers = req.user.role === 'admin' ? members : members.filter((m) => m.id === req.user.id);

    // Build lookup maps by user ID and lowercased name to match each lead to one bucket in 2 aggregate queries
    const idToSummary = new Map();
    const nameToSummary = new Map();
    const summaries = visibleMembers.map((m) => {
      const s = {
        user_id: m.id,
        name: m.name,
        role: m.role,
        email_count: 0,
        calling_count: 0,
        calling_unworked: 0,
        interested_count: 0,
      };
      idToSummary.set(m.id, s);
      nameToSummary.set(m.name.toLowerCase(), s);
      return s;
    });

    const matchBucket = (uid, name) =>
      (uid && idToSummary.get(uid)) || (name && nameToSummary.get(String(name).toLowerCase())) || null;

    let unassignedEmail = 0;
    const emailAgg = db
      .prepare('SELECT assigned_user_id, LOWER(assigned_to) as assigned_name, COUNT(*) as c FROM email_leads GROUP BY assigned_user_id, LOWER(assigned_to)')
      .all();
    for (const row of emailAgg) {
      const target = matchBucket(row.assigned_user_id, row.assigned_name);
      if (target) target.email_count += row.c;
      else if (!row.assigned_user_id && !row.assigned_name) unassignedEmail += row.c;
    }

    let unassignedCalling = 0;
    const callingAgg = db
      .prepare(`
        SELECT assigned_user_id,
               LOWER(assigned_to) as assigned_name,
               COUNT(*) as total_c,
               SUM(CASE WHEN call_status = 'Not Called' THEN 1 ELSE 0 END) as unworked_c,
               SUM(CASE WHEN call_status IN ('Interested', 'Meeting Booked') THEN 1 ELSE 0 END) as interested_c
        FROM calling_leads
        GROUP BY assigned_user_id, LOWER(assigned_to)
      `)
      .all();
    for (const row of callingAgg) {
      const target = matchBucket(row.assigned_user_id, row.assigned_name);
      if (target) {
        target.calling_count += row.total_c;
        target.calling_unworked += row.unworked_c || 0;
        target.interested_count += row.interested_c || 0;
      } else if (!row.assigned_user_id && !row.assigned_name) {
        unassignedCalling += row.total_c;
      }
    }

    res.json({
      success: true,
      data: {
        buckets: summaries,
        unassigned: {
          email_count: req.user.role === 'admin' ? unassignedEmail : 0,
          calling_count: req.user.role === 'admin' ? unassignedCalling : 0,
        },
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// EMAIL LEADS (Encrypted at rest, bucket-scoped)
// ==========================================
router.get('/email-leads', (req, res) => {
  try {
    const { search = '', status = '', assigned_to = '', bucket = '', limit, offset = 0 } = req.query;
    const conditions = [];
    const params = [];

    if (req.user.role !== 'admin') {
      conditions.push('(assigned_user_id = ? OR LOWER(assigned_to) = ?)');
      params.push(req.user.id, req.user.name.toLowerCase());
    } else if (bucket === 'unassigned') {
      conditions.push("(assigned_user_id = '' AND assigned_to = '')");
    } else if (bucket) {
      conditions.push('(assigned_user_id = ? OR LOWER(assigned_to) = ?)');
      params.push(bucket, cleanStr(bucket).toLowerCase());
    }

    if (status) {
      conditions.push('lead_status = ?');
      params.push(status);
    }
    if (assigned_to && req.user.role === 'admin') {
      conditions.push('LOWER(assigned_to) = ?');
      params.push(cleanStr(assigned_to).toLowerCase());
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const parsedLimit = limit !== undefined ? Math.max(1, Math.min(1000, parseInt(limit, 10) || 0)) : 0;
    const parsedOffset = Math.max(0, parseInt(offset, 10) || 0);

    // Fast path: SQL-level LIMIT/OFFSET when no encrypted-field search is active
    if (parsedLimit > 0 && !search) {
      const total = db.prepare(`SELECT COUNT(*) as c FROM email_leads ${where}`).get(...params).c;
      const rawRows = db
        .prepare(`SELECT * FROM email_leads ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
        .all(...params, parsedLimit, parsedOffset);
      return res.json({ success: true, data: rawRows.map(decryptEmailLead), total });
    }

    const rawRows = db.prepare(`SELECT * FROM email_leads ${where} ORDER BY created_at DESC`).all(...params);
    let decrypted = rawRows.map(decryptEmailLead);

    if (search) {
      const q = cleanStr(search).toLowerCase();
      decrypted = decrypted.filter((r) =>
        [r.dr, r.first_name, r.last_name, r.email, r.company_name, r.address, r.website, r.phone, r.assigned_to]
          .some((v) => String(v || '').toLowerCase().includes(q))
      );
    }

    const total = decrypted.length;
    if (parsedLimit > 0) {
      decrypted = decrypted.slice(parsedOffset, parsedOffset + parsedLimit);
    }

    res.json({ success: true, data: decrypted, total });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/email-leads', (req, res) => {
  try {
    const id = crypto.randomUUID();
    const ts = nowIso();
    const b = req.body;
    const email = cleanStr(b.email);
    const phone = cleanStr(b.phone);

    // Non-admins always add to their own bucket
    const bucket = req.user.role === 'admin'
      ? resolveBucketAssignee(b.assigned_user_id, b.assigned_to, null)
      : { id: req.user.id, name: req.user.name };

    db.prepare(`
      INSERT INTO email_leads (
        id, dr, first_name, last_name, email, email_hash, company_name, website, address, phone, phone_hash,
        lead_status, assigned_to, assigned_user_id, notes, sequence_name, last_contacted_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      cleanStr(b.dr),
      cleanStr(b.first_name),
      cleanStr(b.last_name),
      encryptText(email),
      blindIndex(email),
      cleanStr(b.company_name),
      encryptText(cleanStr(b.website)),
      encryptText(cleanStr(b.address)),
      encryptText(phone),
      blindIndex(phone.replace(/\D/g, '')),
      cleanStr(b.lead_status) || 'New',
      bucket.name,
      bucket.id,
      encryptText(cleanStr(b.notes)),
      cleanStr(b.sequence_name),
      cleanStr(b.last_contacted_at),
      ts,
      ts
    );

    const created = decryptEmailLead(db.prepare('SELECT * FROM email_leads WHERE id = ?').get(id));
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/email-leads/bulk', (req, res) => {
  try {
    const {
      leads = [],
      skipDuplicates = true,
      assignBucketUserId = '',
      distributionMode = 'single', // 'single' | 'round_robin' | 'unassigned'
    } = req.body;

    if (!Array.isArray(leads)) {
      return res.status(400).json({ success: false, error: 'leads must be an array' });
    }

    const activeReps = db.prepare('SELECT id, name FROM team_members WHERE active = 1 ORDER BY name ASC').all();
    let fixedBucket = { id: '', name: '' };

    if (req.user.role !== 'admin') {
      fixedBucket = { id: req.user.id, name: req.user.name };
    } else if (distributionMode === 'single' && assignBucketUserId) {
      fixedBucket = resolveBucketAssignee(assignBucketUserId, '', null);
    }

    // Decrypt existing email leads to build accurate 2-field duplicate keys
    const existingCompositeKeys = new Set();
    const existingEmails = db.prepare('SELECT first_name, last_name, email, company_name, website, address, phone FROM email_leads').all();
    for (const ex of existingEmails) {
      const dec = decryptEmailLead(ex);
      for (const k of buildDuplicateKeys(dec, true)) {
        existingCompositeKeys.add(k);
      }
    }

    const insertStmt = db.prepare(`
      INSERT INTO email_leads (
        id, dr, first_name, last_name, email, email_hash, company_name, website, address, phone, phone_hash,
        lead_status, assigned_to, assigned_user_id, notes, sequence_name, last_contacted_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    let inserted = 0;
    let skipped = 0;
    let rrIndex = 0;
    const ts = nowIso();

    db.exec('BEGIN');
    try {
      for (const row of leads) {
        const email = cleanStr(row.email);
        const eHash = blindIndex(email);
        const phone = cleanStr(row.phone);
        const pHash = blindIndex(phone.replace(/\D/g, ''));
        const fn = cleanStr(row.first_name);
        const ln = cleanStr(row.last_name);
        const co = cleanStr(row.company_name);
        const rowKeys = buildDuplicateKeys(row, true);

        const isDup = rowKeys.some((k) => existingCompositeKeys.has(k));

        if (skipDuplicates && isDup) {
          skipped++;
          continue;
        }

        for (const k of rowKeys) existingCompositeKeys.add(k);

        let bucket = fixedBucket;
        if (req.user.role === 'admin' && distributionMode === 'round_robin' && activeReps.length > 0) {
          const rep = activeReps[rrIndex % activeReps.length];
          bucket = { id: rep.id, name: rep.name };
          rrIndex++;
        } else if (!bucket.id && !bucket.name && row.assigned_to && req.user.role === 'admin') {
          bucket = resolveBucketAssignee('', row.assigned_to, null);
        }

        insertStmt.run(
          crypto.randomUUID(),
          cleanStr(row.dr),
          fn,
          ln,
          encryptText(email),
          eHash,
          co,
          encryptText(cleanStr(row.website)),
          encryptText(cleanStr(row.address)),
          encryptText(phone),
          pHash,
          cleanStr(row.lead_status) || 'New',
          bucket.name,
          bucket.id,
          encryptText(cleanStr(row.notes)),
          cleanStr(row.sequence_name),
          cleanStr(row.last_contacted_at),
          ts,
          ts
        );
        inserted++;
      }
      db.exec('COMMIT');
    } catch (innerErr) {
      db.exec('ROLLBACK');
      throw innerErr;
    }

    res.json({ success: true, inserted, skipped, total: leads.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/email-leads/bulk-assign', requireAdmin, (req, res) => {
  try {
    const { ids = [], assigned_user_id = '', assigned_to = '', lead_status } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, error: 'No IDs provided' });
    }
    const bucket = resolveBucketAssignee(assigned_user_id, assigned_to, null);
    const sets = ['updated_at = ?'];
    const params = [nowIso()];

    if (assigned_user_id !== undefined || assigned_to !== undefined) {
      sets.push('assigned_user_id = ?', 'assigned_to = ?');
      params.push(bucket.id, bucket.name);
    }
    if (lead_status !== undefined && lead_status !== '') {
      sets.push('lead_status = ?');
      params.push(cleanStr(lead_status));
    }

    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`UPDATE email_leads SET ${sets.join(', ')} WHERE id IN (${placeholders})`).run(...params, ...ids);
    res.json({ success: true, updated: ids.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/email-leads/:id', (req, res) => {
  try {
    const { id } = req.params;
    const rawExisting = db.prepare('SELECT * FROM email_leads WHERE id = ?').get(id);
    if (!rawExisting) {
      return res.status(404).json({ success: false, error: 'Email lead not found' });
    }
    if (!userCanAccessLead(req.user, rawExisting)) {
      return res.status(403).json({ success: false, error: 'Access denied to this lead bucket' });
    }

    const existing = decryptEmailLead(rawExisting);
    const b = req.body;
    const pick = (field) => (b[field] !== undefined ? cleanStr(b[field]) : existing[field]);

    const nextEmail = pick('email');
    const nextPhone = pick('phone');
    const bucket = req.user.role === 'admin' && (b.assigned_user_id !== undefined || b.assigned_to !== undefined)
      ? resolveBucketAssignee(b.assigned_user_id, b.assigned_to, null)
      : { id: rawExisting.assigned_user_id, name: rawExisting.assigned_to };

    db.prepare(`
      UPDATE email_leads
      SET dr = ?, first_name = ?, last_name = ?, email = ?, email_hash = ?, company_name = ?, website = ?, address = ?, phone = ?, phone_hash = ?,
          lead_status = ?, assigned_to = ?, assigned_user_id = ?, notes = ?, sequence_name = ?, last_contacted_at = ?, updated_at = ?
      WHERE id = ?
    `).run(
      pick('dr'),
      pick('first_name'),
      pick('last_name'),
      encryptText(nextEmail),
      blindIndex(nextEmail),
      pick('company_name'),
      encryptText(pick('website')),
      encryptText(pick('address')),
      encryptText(nextPhone),
      blindIndex(nextPhone.replace(/\D/g, '')),
      pick('lead_status') || 'New',
      bucket.name,
      bucket.id,
      encryptText(pick('notes')),
      pick('sequence_name'),
      pick('last_contacted_at'),
      nowIso(),
      id
    );

    const updated = decryptEmailLead(db.prepare('SELECT * FROM email_leads WHERE id = ?').get(id));
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/email-leads/:id', (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM email_leads WHERE id = ?').get(req.params.id);
    if (!existing) return res.json({ success: true });
    if (!userCanAccessLead(req.user, existing)) {
      return res.status(403).json({ success: false, error: 'Access denied' });
    }
    db.prepare('DELETE FROM email_leads WHERE id = ?').run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/email-leads/bulk-delete', (req, res) => {
  try {
    const { ids = [], all = false } = req.body;
    if (all) {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ success: false, error: 'Only Admin can delete all records' });
      }
      db.prepare('DELETE FROM email_leads').run();
      return res.json({ success: true });
    }
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, error: 'No IDs provided' });
    }
    if (req.user.role !== 'admin') {
      const placeholders = ids.map(() => '?').join(',');
      db.prepare(`DELETE FROM email_leads WHERE id IN (${placeholders}) AND (assigned_user_id = ? OR LOWER(assigned_to) = ?)`)
        .run(...ids, req.user.id, req.user.name.toLowerCase());
      return res.json({ success: true });
    }
    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`DELETE FROM email_leads WHERE id IN (${placeholders})`).run(...ids);
    res.json({ success: true, deleted: ids.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// COLD CALLING LEADS (Encrypted at rest, bucket-scoped)
// ==========================================
router.get('/calling-leads', (req, res) => {
  try {
    const {
      search = '',
      call_status = '',
      worked_by = '',
      work_date = '',
      follow_up_filter = '',
      bucket = '',
      limit,
      offset = 0,
      include_transcript = '0'
    } = req.query;

    const conditions = [];
    const params = [];
    const today = todayDate();

    if (req.user.role !== 'admin') {
      conditions.push('(assigned_user_id = ? OR LOWER(assigned_to) = ? OR LOWER(worked_by) = ?)');
      params.push(req.user.id, req.user.name.toLowerCase(), req.user.name.toLowerCase());
    } else if (bucket === 'unassigned') {
      conditions.push("(assigned_user_id = '' AND assigned_to = '')");
    } else if (bucket) {
      conditions.push('(assigned_user_id = ? OR LOWER(assigned_to) = ?)');
      params.push(bucket, cleanStr(bucket).toLowerCase());
    }

    if (call_status) {
      conditions.push('call_status = ?');
      params.push(call_status);
    }
    if (worked_by) {
      conditions.push('LOWER(worked_by) = ?');
      params.push(cleanStr(worked_by).toLowerCase());
    }
    if (work_date) {
      conditions.push('work_date = ?');
      params.push(work_date);
    }
    if (follow_up_filter === 'due_today') {
      conditions.push('follow_up_date = ?');
      params.push(today);
    } else if (follow_up_filter === 'overdue') {
      conditions.push("follow_up_date != '' AND follow_up_date < ? AND call_status NOT IN ('Not Interested', 'DNC', 'Wrong Number', 'Meeting Booked')");
      params.push(today);
    } else if (follow_up_filter === 'upcoming') {
      conditions.push('follow_up_date > ?');
      params.push(today);
    } else if (follow_up_filter === 'scheduled') {
      conditions.push("follow_up_date != ''");
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const parsedLimit = limit !== undefined ? Math.max(1, Math.min(1000, parseInt(limit, 10) || 0)) : 0;
    const parsedOffset = Math.max(0, parseInt(offset, 10) || 0);
    const selectCols = include_transcript === '1'
      ? '*'
      : `id, dr, first_name, last_name, email, email_hash, company_name, website, address, phone, phone_hash,
         notes, work_date, worked_by, assigned_to, assigned_user_id, follow_up_date, call_status, interest_level,
         vapi_call_id, recording_url, '' as transcript, created_at, updated_at`;

    if (parsedLimit > 0 && !search) {
      const total = db.prepare(`SELECT COUNT(*) as c FROM calling_leads ${where}`).get(...params).c;
      const rawRows = db
        .prepare(`SELECT ${selectCols} FROM calling_leads ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
        .all(...params, parsedLimit, parsedOffset);
      return res.json({ success: true, data: rawRows.map(decryptCallingLead), total });
    }

    const rawRows = db.prepare(`SELECT ${selectCols} FROM calling_leads ${where} ORDER BY created_at DESC`).all(...params);
    let decrypted = rawRows.map(decryptCallingLead);

    if (search) {
      const q = cleanStr(search).toLowerCase();
      decrypted = decrypted.filter((r) =>
        [r.dr, r.first_name, r.last_name, r.email, r.company_name, r.address, r.website, r.phone, r.notes, r.worked_by, r.assigned_to]
          .some((v) => String(v || '').toLowerCase().includes(q))
      );
    }

    const total = decrypted.length;
    if (parsedLimit > 0) {
      decrypted = decrypted.slice(parsedOffset, parsedOffset + parsedLimit);
    }

    res.json({ success: true, data: decrypted, total });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/calling-leads', (req, res) => {
  try {
    const id = crypto.randomUUID();
    const ts = nowIso();
    const b = req.body;
    const email = cleanStr(b.email);
    const phone = cleanStr(b.phone);
    const workDate = normalizeDate(b.work_date);
    const followUpDate = normalizeDate(b.follow_up_date);
    const workedBy = cleanStr(b.worked_by);
    const callStatus = cleanStr(b.call_status) || 'Not Called';
    const notes = cleanStr(b.notes);

    const bucket = req.user.role === 'admin'
      ? resolveBucketAssignee(b.assigned_user_id, b.assigned_to || workedBy, null)
      : { id: req.user.id, name: req.user.name };

    db.prepare(`
      INSERT INTO calling_leads (
        id, dr, first_name, last_name, email, email_hash, company_name, website, address, phone, phone_hash,
        notes, work_date, worked_by, assigned_to, assigned_user_id, follow_up_date, call_status, interest_level,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      cleanStr(b.dr),
      cleanStr(b.first_name),
      cleanStr(b.last_name),
      encryptText(email),
      blindIndex(email),
      cleanStr(b.company_name),
      encryptText(cleanStr(b.website)),
      encryptText(cleanStr(b.address)),
      encryptText(phone),
      blindIndex(phone.replace(/\D/g, '')),
      encryptText(notes),
      workDate,
      workedBy || bucket.name,
      bucket.name,
      bucket.id,
      followUpDate,
      callStatus,
      b.interest_level || null,
      ts,
      ts
    );

    if (workedBy || notes || (callStatus && callStatus !== 'Not Called')) {
      db.prepare(`
        INSERT INTO call_logs (id, calling_lead_id, worked_by, work_date, follow_up_date, call_status, notes, source, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', ?)
      `).run(crypto.randomUUID(), id, workedBy || bucket.name, workDate || todayDate(), followUpDate, callStatus, encryptText(notes), ts);
    }

    const created = decryptCallingLead(db.prepare('SELECT * FROM calling_leads WHERE id = ?').get(id));
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/calling-leads/bulk', (req, res) => {
  try {
    const {
      leads = [],
      skipDuplicates = true,
      assignBucketUserId = '',
      distributionMode = 'single',
    } = req.body;

    if (!Array.isArray(leads)) {
      return res.status(400).json({ success: false, error: 'leads must be an array' });
    }

    const activeReps = db.prepare('SELECT id, name FROM team_members WHERE active = 1 ORDER BY name ASC').all();
    let fixedBucket = { id: '', name: '' };

    if (req.user.role !== 'admin') {
      fixedBucket = { id: req.user.id, name: req.user.name };
    } else if (distributionMode === 'single' && assignBucketUserId) {
      fixedBucket = resolveBucketAssignee(assignBucketUserId, '', null);
    }

    // Build 2-field composite duplicate keys across all existing calling leads
    // (facility+number, address+number, website+number, facility+website, etc.)
    const existingCompositeKeys = new Set();
    const existingCallingRows = db
      .prepare('SELECT first_name, last_name, email, company_name, website, address, phone FROM calling_leads')
      .all();
    for (const ex of existingCallingRows) {
      const dec = decryptCallingLead(ex);
      for (const k of buildDuplicateKeys(dec, false)) {
        existingCompositeKeys.add(k);
      }
    }

    const insertLead = db.prepare(`
      INSERT INTO calling_leads (
        id, dr, first_name, last_name, email, email_hash, company_name, website, address, phone, phone_hash,
        notes, work_date, worked_by, assigned_to, assigned_user_id, follow_up_date, call_status, interest_level,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertLog = db.prepare(`
      INSERT INTO call_logs (id, calling_lead_id, worked_by, work_date, follow_up_date, call_status, notes, source, counted_as_production, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'import', 1, ?)
    `);

    let inserted = 0;
    let skipped = 0;
    let rrIndex = 0;
    const ts = nowIso();

    db.exec('BEGIN');
    try {
      for (const row of leads) {
        const phone = cleanStr(row.phone);
        const pHash = blindIndex(phone.replace(/\D/g, ''));
        const email = cleanStr(row.email);
        const eHash = blindIndex(email);
        const fn = cleanStr(row.first_name);
        const ln = cleanStr(row.last_name);
        const co = cleanStr(row.company_name);
        const rowKeys = buildDuplicateKeys(row, false);

        const isDup = rowKeys.some((k) => existingCompositeKeys.has(k));

        if (skipDuplicates && isDup) {
          skipped++;
          continue;
        }

        for (const k of rowKeys) existingCompositeKeys.add(k);

        let bucket = fixedBucket;
        if (req.user.role === 'admin' && distributionMode === 'round_robin' && activeReps.length > 0) {
          const rep = activeReps[rrIndex % activeReps.length];
          bucket = { id: rep.id, name: rep.name };
          rrIndex++;
        } else if (!bucket.id && !bucket.name && (row.assigned_to || row.worked_by) && req.user.role === 'admin') {
          bucket = resolveBucketAssignee('', row.assigned_to || row.worked_by, null);
        }

        const id = crypto.randomUUID();
        const workDate = normalizeDate(row.work_date);
        const followUpDate = normalizeDate(row.follow_up_date);
        const workedBy = cleanStr(row.worked_by) || bucket.name;
        const callStatus = cleanStr(row.call_status) || 'Not Called';
        const notes = cleanStr(row.notes);

        insertLead.run(
          id,
          cleanStr(row.dr),
          fn,
          ln,
          encryptText(email),
          eHash,
          co,
          encryptText(cleanStr(row.website)),
          encryptText(cleanStr(row.address)),
          encryptText(phone),
          pHash,
          encryptText(notes),
          workDate,
          workedBy,
          bucket.name,
          bucket.id,
          followUpDate,
          callStatus,
          row.interest_level || null,
          ts,
          ts
        );

        if (workedBy || workDate || (callStatus && callStatus !== 'Not Called')) {
          insertLog.run(
            crypto.randomUUID(),
            id,
            workedBy,
            workDate || todayDate(),
            followUpDate,
            callStatus,
            encryptText(notes),
            ts
          );
        }
        inserted++;
      }
      db.exec('COMMIT');
    } catch (innerErr) {
      db.exec('ROLLBACK');
      throw innerErr;
    }

    res.json({ success: true, inserted, skipped, total: leads.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/calling-leads/:id', (req, res) => {
  try {
    const { id } = req.params;
    const rawExisting = db.prepare('SELECT * FROM calling_leads WHERE id = ?').get(id);
    if (!rawExisting) {
      return res.status(404).json({ success: false, error: 'Calling lead not found' });
    }
    if (!userCanAccessLead(req.user, rawExisting)) {
      return res.status(403).json({ success: false, error: 'Access denied to this lead bucket' });
    }

    const existing = decryptCallingLead(rawExisting);
    const b = req.body;
    const pick = (field) => (b[field] !== undefined ? cleanStr(b[field]) : existing[field]);

    const nextEmail = pick('email');
    const nextPhone = pick('phone');
    const workDate = b.work_date !== undefined ? normalizeDate(b.work_date) : existing.work_date;
    const followUpDate = b.follow_up_date !== undefined ? normalizeDate(b.follow_up_date) : existing.follow_up_date;
    const callStatus = pick('call_status') || 'Not Called';
    const workedBy = pick('worked_by');
    const notes = pick('notes');
    const interestLevel = b.interest_level !== undefined ? b.interest_level : existing.interest_level;

    const bucket = req.user.role === 'admin' && (b.assigned_user_id !== undefined || b.assigned_to !== undefined)
      ? resolveBucketAssignee(b.assigned_user_id, b.assigned_to, null)
      : { id: rawExisting.assigned_user_id, name: rawExisting.assigned_to };

    db.prepare(`
      UPDATE calling_leads
      SET dr = ?, first_name = ?, last_name = ?, email = ?, email_hash = ?, company_name = ?, website = ?, address = ?, phone = ?, phone_hash = ?,
          notes = ?, work_date = ?, worked_by = ?, assigned_to = ?, assigned_user_id = ?, follow_up_date = ?, call_status = ?, interest_level = ?, updated_at = ?
      WHERE id = ?
    `).run(
      pick('dr'),
      pick('first_name'),
      pick('last_name'),
      encryptText(nextEmail),
      blindIndex(nextEmail),
      pick('company_name'),
      encryptText(pick('website')),
      encryptText(pick('address')),
      encryptText(nextPhone),
      blindIndex(nextPhone.replace(/\D/g, '')),
      encryptText(notes),
      workDate,
      workedBy,
      bucket.name,
      bucket.id,
      followUpDate,
      callStatus,
      interestLevel,
      nowIso(),
      id
    );

    if (b.logCall) {
      db.prepare(`
        INSERT INTO call_logs (id, calling_lead_id, worked_by, work_date, follow_up_date, call_status, notes, source, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', ?)
      `).run(crypto.randomUUID(), id, workedBy, workDate || todayDate(), followUpDate, callStatus, encryptText(notes), nowIso());
    }

    const updated = decryptCallingLead(db.prepare('SELECT * FROM calling_leads WHERE id = ?').get(id));
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/calling-leads/:id/log-call', (req, res) => {
  try {
    const { id } = req.params;
    const rawExisting = db.prepare('SELECT * FROM calling_leads WHERE id = ?').get(id);
    if (!rawExisting) {
      return res.status(404).json({ success: false, error: 'Calling lead not found' });
    }
    if (!userCanAccessLead(req.user, rawExisting)) {
      return res.status(403).json({ success: false, error: 'Access denied to this lead bucket' });
    }

    const existing = decryptCallingLead(rawExisting);
    const b = req.body;
    const workedBy = req.user.role === 'admin'
      ? (cleanStr(b.worked_by) || existing.worked_by || req.user.name)
      : req.user.name;
    const workDate = normalizeDate(b.work_date) || todayDate();
    const followUpDate = b.follow_up_date !== undefined ? normalizeDate(b.follow_up_date) : existing.follow_up_date;
    const callStatus = cleanStr(b.call_status) || existing.call_status || 'Contacted';
    const notes = b.notes !== undefined ? cleanStr(b.notes) : existing.notes;
    const interestLevel = b.interest_level !== undefined ? b.interest_level : existing.interest_level;
    const source = cleanStr(b.source) || 'manual';
    const transcript = cleanStr(b.transcript);
    const ts = nowIso();

    // Only consider production if this lead was NOT already worked on the same day (work_date)
    const sameDayLog = db
      .prepare('SELECT id FROM call_logs WHERE calling_lead_id = ? AND work_date = ? LIMIT 1')
      .get(id, workDate);
    const sameDayOnLead = rawExisting.work_date === workDate && rawExisting.call_status !== 'Not Called';
    const countedAsProduction = sameDayLog || sameDayOnLead ? 0 : 1;

    db.prepare(`
      UPDATE calling_leads
      SET worked_by = ?, work_date = ?, follow_up_date = ?, call_status = ?, notes = ?, interest_level = ?, updated_at = ?
      WHERE id = ?
    `).run(workedBy, workDate, followUpDate, callStatus, encryptText(notes), interestLevel, ts, id);

    const logId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO call_logs (id, calling_lead_id, worked_by, work_date, follow_up_date, call_status, notes, source, duration, recording_url, transcript, counted_as_production, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      logId,
      id,
      workedBy,
      workDate,
      followUpDate,
      callStatus,
      encryptText(notes),
      source,
      Number(b.duration) || 0,
      cleanStr(b.recording_url),
      encryptText(transcript),
      countedAsProduction,
      ts
    );

    const updated = decryptCallingLead(db.prepare('SELECT * FROM calling_leads WHERE id = ?').get(id));
    const logs = db.prepare('SELECT * FROM call_logs WHERE calling_lead_id = ? ORDER BY created_at DESC').all(id).map(decryptCallLog);
    res.json({ success: true, data: updated, logs, counted_as_production: Boolean(countedAsProduction) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/calling-leads/:id/logs', (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM calling_leads WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ success: false, error: 'Lead not found' });
    if (!userCanAccessLead(req.user, existing)) {
      return res.status(403).json({ success: false, error: 'Access denied' });
    }
    const logs = db.prepare('SELECT * FROM call_logs WHERE calling_lead_id = ? ORDER BY created_at DESC').all(req.params.id).map(decryptCallLog);
    res.json({ success: true, data: logs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/calling-leads/bulk-assign', (req, res) => {
  try {
    const { ids = [], assigned_user_id, worked_by, call_status, follow_up_date, work_date } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, error: 'No IDs provided' });
    }
    const sets = ['updated_at = ?'];
    const params = [nowIso()];

    if (req.user.role === 'admin' && (assigned_user_id !== undefined || worked_by !== undefined)) {
      const bucket = resolveBucketAssignee(assigned_user_id, worked_by, null);
      sets.push('assigned_user_id = ?', 'assigned_to = ?', 'worked_by = ?');
      params.push(bucket.id, bucket.name, bucket.name || cleanStr(worked_by));
    }
    if (call_status !== undefined && call_status !== '') {
      sets.push('call_status = ?');
      params.push(cleanStr(call_status));
    }
    if (follow_up_date !== undefined && follow_up_date !== '') {
      sets.push('follow_up_date = ?');
      params.push(normalizeDate(follow_up_date));
    }
    if (work_date !== undefined && work_date !== '') {
      sets.push('work_date = ?');
      params.push(normalizeDate(work_date));
    }

    const placeholders = ids.map(() => '?').join(',');
    if (req.user.role !== 'admin') {
      db.prepare(`UPDATE calling_leads SET ${sets.join(', ')} WHERE id IN (${placeholders}) AND (assigned_user_id = ? OR LOWER(assigned_to) = ?)`)
        .run(...params, ...ids, req.user.id, req.user.name.toLowerCase());
    } else {
      db.prepare(`UPDATE calling_leads SET ${sets.join(', ')} WHERE id IN (${placeholders})`).run(...params, ...ids);
    }

    res.json({ success: true, updated: ids.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/calling-leads/:id', (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM calling_leads WHERE id = ?').get(req.params.id);
    if (!existing) return res.json({ success: true });
    if (!userCanAccessLead(req.user, existing)) {
      return res.status(403).json({ success: false, error: 'Access denied' });
    }
    db.prepare('DELETE FROM calling_leads WHERE id = ?').run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/calling-leads/bulk-delete', (req, res) => {
  try {
    const { ids = [], all = false } = req.body;
    if (all) {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ success: false, error: 'Only Admin can delete all calling leads' });
      }
      db.prepare('DELETE FROM calling_leads').run();
      return res.json({ success: true });
    }
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, error: 'No IDs provided' });
    }
    const placeholders = ids.map(() => '?').join(',');
    if (req.user.role !== 'admin') {
      db.prepare(`DELETE FROM calling_leads WHERE id IN (${placeholders}) AND (assigned_user_id = ? OR LOWER(assigned_to) = ?)`)
        .run(...ids, req.user.id, req.user.name.toLowerCase());
      return res.json({ success: true });
    }
    db.prepare(`DELETE FROM calling_leads WHERE id IN (${placeholders})`).run(...ids);
    res.json({ success: true, deleted: ids.length });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// SEQUENCES (Local SQLite backed)
// ==========================================
router.get('/sequences', (req, res) => {
  try {
    const seqs = db.prepare('SELECT * FROM sequences ORDER BY created_at DESC').all();
    if (seqs.length === 0) {
      return res.json({ success: true, data: [] });
    }

    const allSteps = db.prepare('SELECT * FROM sequence_steps ORDER BY step_order ASC').all();
    const stepsBySeq = new Map();
    for (const s of allSteps) {
      if (!stepsBySeq.has(s.sequence_id)) stepsBySeq.set(s.sequence_id, []);
      stepsBySeq.get(s.sequence_id).push({
        ...s,
        configuration: JSON.parse(s.configuration || '{}')
      });
    }

    const allSeqLeads = db.prepare('SELECT * FROM sequence_leads').all();
    const emailIds = [...new Set(allSeqLeads.filter((sl) => sl.lead_source !== 'calling').map((sl) => sl.lead_id))];
    const callingIds = [...new Set(allSeqLeads.filter((sl) => sl.lead_source === 'calling').map((sl) => sl.lead_id))];

    const emailMap = new Map();
    if (emailIds.length > 0) {
      const ph = emailIds.map(() => '?').join(',');
      const rows = db.prepare(`SELECT id, first_name, last_name, email, company_name, dr as title FROM email_leads WHERE id IN (${ph})`).all(...emailIds);
      for (const r of rows) emailMap.set(r.id, decryptEmailLead(r));
    }

    const callingMap = new Map();
    if (callingIds.length > 0) {
      const ph = callingIds.map(() => '?').join(',');
      const rows = db.prepare(`SELECT id, first_name, last_name, email, company_name, dr as title FROM calling_leads WHERE id IN (${ph})`).all(...callingIds);
      for (const r of rows) callingMap.set(r.id, decryptEmailLead(r));
    }

    const leadsBySeq = new Map();
    for (const sl of allSeqLeads) {
      if (!leadsBySeq.has(sl.sequence_id)) leadsBySeq.set(sl.sequence_id, []);
      const lookup = sl.lead_source === 'calling' ? callingMap : emailMap;
      const lead = lookup.get(sl.lead_id);
      leadsBySeq.get(sl.sequence_id).push({
        id: sl.id,
        lead: lead || { id: sl.lead_id, first_name: 'Unknown', last_name: '', email: '', company_name: '', title: '' },
        current_step: sl.current_step,
        status: sl.status,
        paused_at: sl.paused_at
      });
    }

    const enriched = seqs.map((seq) => ({
      ...seq,
      enabled: Boolean(seq.enabled),
      steps: stepsBySeq.get(seq.id) || [],
      leads: leadsBySeq.get(seq.id) || []
    }));
    res.json({ success: true, data: enriched });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/sequences', (req, res) => {
  try {
    const { name, description = '', steps = [], leadIds = [], leadSource = 'email' } = req.body;
    if (!cleanStr(name)) {
      return res.status(400).json({ success: false, error: 'Sequence name is required' });
    }
    const seqId = crypto.randomUUID();
    const ts = nowIso();

    db.exec('BEGIN');
    try {
      db.prepare('INSERT INTO sequences (id, name, description, enabled, version, created_at) VALUES (?, ?, ?, 1, 1, ?)')
        .run(seqId, cleanStr(name), cleanStr(description), ts);

      const insertStep = db.prepare('INSERT INTO sequence_steps (id, sequence_id, step_type, step_order, configuration, created_at) VALUES (?, ?, ?, ?, ?, ?)');
      steps.forEach((step, idx) => {
        insertStep.run(crypto.randomUUID(), seqId, step.step_type, idx, JSON.stringify(step.configuration || {}), ts);
      });

      const insertLead = db.prepare('INSERT INTO sequence_leads (id, lead_id, lead_source, sequence_id, current_step, status, next_execution, created_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)');
      leadIds.forEach((lid) => {
        insertLead.run(crypto.randomUUID(), lid, leadSource, seqId, 'pending', ts, ts);
      });

      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    res.status(201).json({ success: true, id: seqId });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/sequences/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { name, description = '', steps = [], version = 1 } = req.body;
    const ts = nowIso();

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE sequences SET name = ?, description = ?, version = ? WHERE id = ?')
        .run(cleanStr(name), cleanStr(description), version, id);
      db.prepare('DELETE FROM sequence_steps WHERE sequence_id = ?').run(id);
      const insertStep = db.prepare('INSERT INTO sequence_steps (id, sequence_id, step_type, step_order, configuration, created_at) VALUES (?, ?, ?, ?, ?, ?)');
      steps.forEach((step, idx) => {
        insertStep.run(crypto.randomUUID(), id, step.step_type, idx, JSON.stringify(step.configuration || {}), ts);
      });
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.patch('/sequences/:id/toggle', (req, res) => {
  try {
    const { enabled } = req.body;
    db.prepare('UPDATE sequences SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/sequences/:id/leads', (req, res) => {
  try {
    const { leadIds = [], leadSource = 'email' } = req.body;
    const ts = nowIso();
    const insertLead = db.prepare('INSERT INTO sequence_leads (id, lead_id, lead_source, sequence_id, current_step, status, next_execution, created_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)');
    leadIds.forEach((lid) => {
      const existing = db.prepare('SELECT id FROM sequence_leads WHERE sequence_id = ? AND lead_id = ?').get(req.params.id, lid);
      if (!existing) {
        insertLead.run(crypto.randomUUID(), lid, leadSource, req.params.id, 'pending', ts, ts);
      }
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/sequences/:id/leads/:leadId', (req, res) => {
  try {
    db.prepare('DELETE FROM sequence_leads WHERE sequence_id = ? AND lead_id = ?').run(req.params.id, req.params.leadId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// TEAM PRODUCTION & ANALYTICS (Role-scoped)
// ==========================================
router.get('/analytics/production', (req, res) => {
  try {
    const { start_date = '', end_date = '', worked_by = '' } = req.query;
    const today = todayDate();
    const isAdmin = req.user.role === 'admin';
    const effectiveUserFilter = isAdmin ? cleanStr(worked_by) : req.user.name;

    const emailCount = isAdmin
      ? db.prepare('SELECT COUNT(*) as count FROM email_leads').get().count
      : db.prepare('SELECT COUNT(*) as count FROM email_leads WHERE assigned_user_id = ? OR LOWER(assigned_to) = ?')
          .get(req.user.id, req.user.name.toLowerCase()).count;

    const callingCount = isAdmin
      ? db.prepare('SELECT COUNT(*) as count FROM calling_leads').get().count
      : db.prepare('SELECT COUNT(*) as count FROM calling_leads WHERE assigned_user_id = ? OR LOWER(assigned_to) = ? OR LOWER(worked_by) = ?')
          .get(req.user.id, req.user.name.toLowerCase(), req.user.name.toLowerCase()).count;

    const emailStatusRows = isAdmin
      ? db.prepare('SELECT lead_status as status, COUNT(*) as count FROM email_leads GROUP BY lead_status').all()
      : db.prepare('SELECT lead_status as status, COUNT(*) as count FROM email_leads WHERE assigned_user_id = ? OR LOWER(assigned_to) = ? GROUP BY lead_status')
          .all(req.user.id, req.user.name.toLowerCase());

    const callStatusRows = isAdmin
      ? db.prepare('SELECT call_status as status, COUNT(*) as count FROM calling_leads GROUP BY call_status').all()
      : db.prepare('SELECT call_status as status, COUNT(*) as count FROM calling_leads WHERE assigned_user_id = ? OR LOWER(assigned_to) = ? OR LOWER(worked_by) = ? GROUP BY call_status')
          .all(req.user.id, req.user.name.toLowerCase(), req.user.name.toLowerCase());

    const dateConditions = [];
    const dateParams = [];
    if (start_date) {
      dateConditions.push('work_date >= ?');
      dateParams.push(start_date);
    }
    if (end_date) {
      dateConditions.push('work_date <= ?');
      dateParams.push(end_date);
    }
    if (effectiveUserFilter) {
      dateConditions.push('LOWER(worked_by) = ?');
      dateParams.push(effectiveUserFilter.toLowerCase());
    }
    const whereLogs = dateConditions.length ? `WHERE ${dateConditions.join(' AND ')}` : '';
    const logs = db.prepare(`SELECT * FROM call_logs ${whereLogs} ORDER BY work_date DESC, created_at DESC`).all(...dateParams).map(decryptCallLog);

    const callingConditions = ["work_date != ''"];
    const callingParams = [];
    if (start_date) {
      callingConditions.push('work_date >= ?');
      callingParams.push(start_date);
    }
    if (end_date) {
      callingConditions.push('work_date <= ?');
      callingParams.push(end_date);
    }
    if (effectiveUserFilter) {
      callingConditions.push('LOWER(worked_by) = ?');
      callingParams.push(effectiveUserFilter.toLowerCase());
    }
    const workedLeads = db.prepare(`SELECT * FROM calling_leads WHERE ${callingConditions.join(' AND ')}`).all(...callingParams);

    const teamMembers = isAdmin
      ? db.prepare('SELECT * FROM team_members ORDER BY name ASC').all()
      : db.prepare('SELECT * FROM team_members WHERE id = ?').all(req.user.id);

    const positiveStatuses = new Set(['Interested', 'Meeting Booked']);
    const followUpStatuses = new Set(['Callback Scheduled', 'Interested', 'Voicemail', 'Attempted / No Answer', 'Gatekeeper']);

    const repMap = {};
    for (const m of teamMembers) {
      repMap[m.name] = {
        id: m.id,
        name: m.name,
        role: m.role,
        active: Boolean(m.active),
        daily_call_target: m.daily_call_target || 50,
        total_worked: 0,
        worked_today: 0,
        calls_logged: 0,
        interested_or_booked: 0,
        callbacks_scheduled: 0,
        not_interested: 0,
        conversion_rate: 0
      };
    }

    const ensureRep = (repName) => {
      const name = repName || 'Unassigned';
      if (!repMap[name]) {
        if (!isAdmin) return null;
        repMap[name] = {
          id: name,
          name,
          role: 'user',
          active: true,
          daily_call_target: 50,
          total_worked: 0,
          worked_today: 0,
          calls_logged: 0,
          interested_or_booked: 0,
          callbacks_scheduled: 0,
          not_interested: 0,
          conversion_rate: 0
        };
      }
      return repMap[name];
    };

    const repUniqueDays = new Map();
    const getRepDaySet = (repName) => {
      if (!repUniqueDays.has(repName)) repUniqueDays.set(repName, new Set());
      return repUniqueDays.get(repName);
    };
    const globalUniqueLeadDays = new Set();
    const todayUniqueLeads = new Set();

    // Count unique (calling_lead_id, work_date) from call_logs so same-day repeats never inflate production
    for (const log of logs) {
      if (!log.work_date) continue;
      const rep = ensureRep(log.worked_by);
      const dayKey = `${log.calling_lead_id}|${log.work_date}`;
      globalUniqueLeadDays.add(dayKey);
      if (log.work_date === today) todayUniqueLeads.add(log.calling_lead_id);

      if (rep) {
        const set = getRepDaySet(rep.name);
        if (!set.has(dayKey)) {
          set.add(dayKey);
          rep.calls_logged++;
          if (log.work_date === today) rep.worked_today++;
        }
      }
    }

    for (const lead of workedLeads) {
      const rep = ensureRep(lead.worked_by);
      if (!rep) continue;
      rep.total_worked++;
      const dayKey = `${lead.id}|${lead.work_date}`;
      if (lead.work_date) {
        globalUniqueLeadDays.add(dayKey);
        if (lead.work_date === today) todayUniqueLeads.add(lead.id);
        const set = getRepDaySet(rep.name);
        if (!set.has(dayKey)) {
          set.add(dayKey);
          rep.calls_logged++;
          if (lead.work_date === today) rep.worked_today++;
        }
      }
      if (positiveStatuses.has(lead.call_status)) rep.interested_or_booked++;
      if (lead.call_status === 'Callback Scheduled' || (lead.follow_up_date && followUpStatuses.has(lead.call_status))) {
        rep.callbacks_scheduled++;
      }
      if (lead.call_status === 'Not Interested' || lead.call_status === 'DNC') {
        rep.not_interested++;
      }
    }

    const teamProduction = Object.values(repMap).map((r) => ({
      ...r,
      total_worked: Math.max(r.total_worked, r.calls_logged),
      conversion_rate: Math.max(r.total_worked, r.calls_logged) > 0
        ? Number(((r.interested_or_booked / Math.max(r.total_worked, r.calls_logged)) * 100).toFixed(1))
        : 0
    }));

    const trendMap = {};
    const trendSeenLeadDays = new Set();
    const recordTrendPoint = (leadId, workDate, status) => {
      if (!workDate) return;
      const key = `${leadId}|${workDate}`;
      if (trendSeenLeadDays.has(key)) return;
      trendSeenLeadDays.add(key);
      if (!trendMap[workDate]) {
        trendMap[workDate] = { date: workDate, worked: 0, positive: 0 };
      }
      trendMap[workDate].worked++;
      if (positiveStatuses.has(status)) {
        trendMap[workDate].positive++;
      }
    };
    for (const log of logs) {
      recordTrendPoint(log.calling_lead_id, log.work_date, log.call_status);
    }
    for (const lead of workedLeads) {
      recordTrendPoint(lead.id, lead.work_date, lead.call_status);
    }
    const dailyTrend = Object.values(trendMap).sort((a, b) => a.date.localeCompare(b.date)).slice(-14);

    const bucketScope = isAdmin
      ? ''
      : 'AND (assigned_user_id = ? OR LOWER(assigned_to) = ? OR LOWER(worked_by) = ?)';
    const bucketParams = isAdmin ? [] : [req.user.id, req.user.name.toLowerCase(), req.user.name.toLowerCase()];

    const dueToday = db.prepare(`
      SELECT * FROM calling_leads
      WHERE follow_up_date = ? ${bucketScope}
      ORDER BY updated_at DESC
    `).all(today, ...bucketParams).map(decryptCallingLead);

    const overdue = db.prepare(`
      SELECT * FROM calling_leads
      WHERE follow_up_date != '' AND follow_up_date < ?
        AND call_status NOT IN ('Not Interested', 'DNC', 'Wrong Number', 'Meeting Booked')
        ${bucketScope}
      ORDER BY follow_up_date ASC
    `).all(today, ...bucketParams).map(decryptCallingLead);

    const workedTodayCount = todayUniqueLeads.size;

    const interestedCount = isAdmin
      ? db.prepare("SELECT COUNT(*) as count FROM calling_leads WHERE call_status IN ('Interested', 'Meeting Booked')").get().count
      : db.prepare("SELECT COUNT(*) as count FROM calling_leads WHERE call_status IN ('Interested', 'Meeting Booked') AND (assigned_user_id = ? OR LOWER(assigned_to) = ? OR LOWER(worked_by) = ?)")
          .get(req.user.id, req.user.name.toLowerCase(), req.user.name.toLowerCase()).count;

    const emailLogs = db.prepare('SELECT * FROM email_logs ORDER BY created_at DESC LIMIT 200').all();

    res.json({
      success: true,
      data: {
        summary: {
          total_email_leads: emailCount,
          total_calling_leads: callingCount,
          worked_today: workedTodayCount,
          total_worked_in_range: globalUniqueLeadDays.size,
          total_logs_in_range: globalUniqueLeadDays.size,
          interested_or_booked: interestedCount,
          follow_ups_due_today: dueToday.length,
          follow_ups_overdue: overdue.length
        },
        email_statuses: emailStatusRows,
        call_statuses: callStatusRows,
        team_production: teamProduction,
        daily_trend: dailyTrend,
        follow_ups: {
          due_today: dueToday,
          overdue
        },
        recent_logs: logs.slice(0, 50),
        email_stats: {
          total_sent: emailLogs.length,
          total_opened: emailLogs.filter((e) => e.opened_at).length,
          total_clicked: emailLogs.filter((e) => e.clicked_at).length,
          total_bounced: emailLogs.filter((e) => e.bounced_at).length
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// SETTINGS, SECURITY STATUS & BACKUP
// ==========================================
router.get('/settings', (req, res) => {
  try {
    const general = getSetting('general', { companyName: 'Sales Team CRM', timezone: 'UTC' });
    const callStatuses = getSetting('call_statuses', DEFAULT_CALL_STATUSES);
    const leadStatuses = getSetting('lead_statuses', DEFAULT_LEAD_STATUSES);

    // Non-admins only receive safe non-secret statuses and company metadata
    if (req.user.role !== 'admin') {
      return res.json({
        success: true,
        data: {
          general,
          call_statuses: callStatuses,
          lead_statuses: leadStatuses,
          smtp: { host: '', port: '587', secure: false, user: '', password: '', fromName: '' },
          vapi: { apiKey: '', privateKey: '', assistantId: '', phoneNumberId: '', ngrokUrl: '' },
        },
      });
    }

    const smtp = getSetting('smtp', {});
    const vapi = getSetting('vapi', {});

    res.json({
      success: true,
      data: {
        general,
        call_statuses: callStatuses,
        lead_statuses: leadStatuses,
        smtp: {
          ...smtp,
          password: smtp.password ? '••••••••' : '',
          hasPassword: Boolean(smtp.password)
        },
        vapi: {
          ...vapi,
          privateKey: vapi.privateKey ? '••••••••' : '',
          hasPrivateKey: Boolean(vapi.privateKey)
        }
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/settings', requireAdmin, (req, res) => {
  try {
    const { general, call_statuses, lead_statuses, smtp, vapi } = req.body;
    if (general) setSetting('general', general);
    if (Array.isArray(call_statuses)) setSetting('call_statuses', call_statuses.map(cleanStr).filter(Boolean));
    if (Array.isArray(lead_statuses)) setSetting('lead_statuses', lead_statuses.map(cleanStr).filter(Boolean));

    if (smtp) {
      const prevSmtp = getSetting('smtp', {});
      const updatedSmtp = {
        ...prevSmtp,
        ...smtp,
        password: smtp.password && smtp.password !== '••••••••' ? smtp.password : prevSmtp.password
      };
      setSetting('smtp', updatedSmtp);
      if (updatedSmtp.host) process.env.VITE_EMAIL_HOST = updatedSmtp.host;
      if (updatedSmtp.port) process.env.VITE_EMAIL_PORT = String(updatedSmtp.port);
      process.env.VITE_EMAIL_SECURE = String(Boolean(updatedSmtp.secure));
      if (updatedSmtp.user) process.env.VITE_EMAIL_USER = updatedSmtp.user;
      if (updatedSmtp.password) process.env.VITE_EMAIL_PASSWORD = updatedSmtp.password;
    }

    if (vapi) {
      const prevVapi = getSetting('vapi', {});
      const updatedVapi = {
        ...prevVapi,
        ...vapi,
        privateKey: vapi.privateKey && vapi.privateKey !== '••••••••' ? vapi.privateKey : prevVapi.privateKey
      };
      setSetting('vapi', updatedVapi);
    }

    res.json({ success: true, message: 'Settings saved successfully' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/security/status', requireAdmin, (req, res) => {
  try {
    const encryptedEmails = db.prepare("SELECT COUNT(*) as c FROM email_leads WHERE email LIKE 'enc:v1:%' OR phone LIKE 'enc:v1:%'").get().c;
    const totalEmails = db.prepare('SELECT COUNT(*) as c FROM email_leads').get().c;
    const encryptedCalling = db.prepare("SELECT COUNT(*) as c FROM calling_leads WHERE email LIKE 'enc:v1:%' OR phone LIKE 'enc:v1:%' OR notes LIKE 'enc:v1:%'").get().c;
    const totalCalling = db.prepare('SELECT COUNT(*) as c FROM calling_leads').get().c;
    const userCount = db.prepare('SELECT COUNT(*) as c FROM team_members').get().c;
    const activeUsers = db.prepare('SELECT COUNT(*) as c FROM team_members WHERE active = 1').get().c;

    res.json({
      success: true,
      data: {
        algorithm: 'AES-256-GCM',
        password_hashing: 'scrypt (per-user 16-byte random salt)',
        session_auth: 'HMAC-SHA256 HttpOnly Cookie',
        key_source: KEY_SOURCE,
        encrypted_email_leads: encryptedEmails,
        total_email_leads: totalEmails,
        encrypted_calling_leads: encryptedCalling,
        total_calling_leads: totalCalling,
        total_users: userCount,
        active_users: activeUsers,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/backup', requireAdmin, (req, res) => {
  try {
    const snapshot = {
      exported_at: nowIso(),
      team_members: db.prepare('SELECT * FROM team_members').all().map(sanitizeUser),
      email_leads: db.prepare('SELECT * FROM email_leads').all().map(decryptEmailLead),
      calling_leads: db.prepare('SELECT * FROM calling_leads').all().map(decryptCallingLead),
      call_logs: db.prepare('SELECT * FROM call_logs').all().map(decryptCallLog),
      sequences: db.prepare('SELECT * FROM sequences').all(),
      sequence_steps: db.prepare('SELECT * FROM sequence_steps').all(),
      sequence_leads: db.prepare('SELECT * FROM sequence_leads').all()
    };
    res.json({ success: true, data: snapshot });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/restore', requireAdmin, (req, res) => {
  try {
    const { snapshot, mode = 'merge' } = req.body;
    if (!snapshot || typeof snapshot !== 'object') {
      return res.status(400).json({ success: false, error: 'Invalid backup file' });
    }

    const emailLeads = Array.isArray(snapshot.email_leads) ? snapshot.email_leads : [];
    const callingLeads = Array.isArray(snapshot.calling_leads) ? snapshot.calling_leads : [];
    const callLogs = Array.isArray(snapshot.call_logs) ? snapshot.call_logs : [];
    const sequences = Array.isArray(snapshot.sequences) ? snapshot.sequences : [];
    const sequenceSteps = Array.isArray(snapshot.sequence_steps) ? snapshot.sequence_steps : [];
    const sequenceLeads = Array.isArray(snapshot.sequence_leads) ? snapshot.sequence_leads : [];
    const teamMembers = Array.isArray(snapshot.team_members) ? snapshot.team_members : [];

    db.exec('BEGIN');
    try {
      if (mode === 'replace') {
        db.exec('DELETE FROM call_logs; DELETE FROM sequence_leads; DELETE FROM sequence_steps; DELETE FROM sequences; DELETE FROM calling_leads; DELETE FROM email_leads;');
      }

      // Restore team members (merge without overwriting current admin or stripping password hashes)
      const insertMember = db.prepare(`
        INSERT OR IGNORE INTO team_members (id, name, username, email, password_hash, role, daily_call_target, daily_email_target, preferences, active, created_at)
        VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)
      `);
      for (const m of teamMembers) {
        if (!m.id || !m.name) continue;
        insertMember.run(
          m.id,
          cleanStr(m.name),
          cleanStr(m.username),
          cleanStr(m.email).toLowerCase(),
          m.role === 'admin' ? 'admin' : 'user',
          Number(m.daily_call_target) || 50,
          Number(m.daily_email_target) || 50,
          JSON.stringify(m.preferences || {}),
          m.active === false ? 0 : 1,
          m.created_at || nowIso()
        );
      }

      const insertEmail = db.prepare(`
        INSERT OR IGNORE INTO email_leads (
          id, dr, first_name, last_name, email, email_hash, company_name, address, website, phone, phone_hash,
          lead_status, assigned_to, assigned_user_id, notes, sequence_name, last_contacted_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      let restoredEmails = 0;
      for (const l of emailLeads) {
        const id = l.id || crypto.randomUUID();
        const email = cleanStr(l.email);
        const phone = cleanStr(l.phone);
        const info = insertEmail.run(
          id,
          cleanStr(l.dr),
          cleanStr(l.first_name),
          cleanStr(l.last_name),
          encryptText(email),
          blindIndex(email),
          cleanStr(l.company_name),
          encryptText(cleanStr(l.address)),
          encryptText(cleanStr(l.website)),
          encryptText(phone),
          blindIndex(phone.replace(/\D/g, '')),
          cleanStr(l.lead_status) || 'New',
          cleanStr(l.assigned_to),
          cleanStr(l.assigned_user_id),
          encryptText(cleanStr(l.notes)),
          cleanStr(l.sequence_name),
          cleanStr(l.last_contacted_at),
          l.created_at || nowIso(),
          l.updated_at || nowIso()
        );
        restoredEmails += info.changes || 0;
      }

      const insertCalling = db.prepare(`
        INSERT OR IGNORE INTO calling_leads (
          id, dr, first_name, last_name, email, email_hash, company_name, address, website, phone, phone_hash,
          notes, work_date, worked_by, assigned_to, assigned_user_id, follow_up_date, call_status, interest_level,
          vapi_call_id, recording_url, transcript, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      let restoredCalling = 0;
      for (const l of callingLeads) {
        const id = l.id || crypto.randomUUID();
        const email = cleanStr(l.email);
        const phone = cleanStr(l.phone);
        const info = insertCalling.run(
          id,
          cleanStr(l.dr),
          cleanStr(l.first_name),
          cleanStr(l.last_name),
          encryptText(email),
          blindIndex(email),
          cleanStr(l.company_name),
          encryptText(cleanStr(l.address)),
          encryptText(cleanStr(l.website)),
          encryptText(phone),
          blindIndex(phone.replace(/\D/g, '')),
          encryptText(cleanStr(l.notes)),
          normalizeDate(l.work_date),
          cleanStr(l.worked_by),
          cleanStr(l.assigned_to),
          cleanStr(l.assigned_user_id),
          normalizeDate(l.follow_up_date),
          cleanStr(l.call_status) || 'Not Called',
          l.interest_level || null,
          cleanStr(l.vapi_call_id),
          cleanStr(l.recording_url),
          encryptText(cleanStr(l.transcript)),
          l.created_at || nowIso(),
          l.updated_at || nowIso()
        );
        restoredCalling += info.changes || 0;
      }

      const insertLog = db.prepare(`
        INSERT OR IGNORE INTO call_logs (id, calling_lead_id, worked_by, work_date, follow_up_date, call_status, notes, counted_as_production, source, duration, recording_url, transcript, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const log of callLogs) {
        if (!log.calling_lead_id) continue;
        insertLog.run(
          log.id || crypto.randomUUID(),
          log.calling_lead_id,
          cleanStr(log.worked_by),
          normalizeDate(log.work_date),
          normalizeDate(log.follow_up_date),
          cleanStr(log.call_status),
          encryptText(cleanStr(log.notes)),
          log.counted_as_production === 0 || log.counted_as_production === false ? 0 : 1,
          cleanStr(log.source) || 'manual',
          Number(log.duration) || 0,
          cleanStr(log.recording_url),
          encryptText(cleanStr(log.transcript)),
          log.created_at || nowIso()
        );
      }

      const insertSeq = db.prepare('INSERT OR IGNORE INTO sequences (id, name, description, enabled, version, created_at) VALUES (?, ?, ?, ?, ?, ?)');
      for (const s of sequences) {
        if (!s.id || !s.name) continue;
        insertSeq.run(s.id, cleanStr(s.name), cleanStr(s.description), s.enabled ? 1 : 0, Number(s.version) || 1, s.created_at || nowIso());
      }

      const insertStep = db.prepare('INSERT OR IGNORE INTO sequence_steps (id, sequence_id, step_type, step_order, configuration, created_at) VALUES (?, ?, ?, ?, ?, ?)');
      for (const st of sequenceSteps) {
        if (!st.id || !st.sequence_id) continue;
        const cfg = typeof st.configuration === 'string' ? st.configuration : JSON.stringify(st.configuration || {});
        insertStep.run(st.id, st.sequence_id, st.step_type, Number(st.step_order) || 0, cfg, st.created_at || nowIso());
      }

      const insertSeqLead = db.prepare('INSERT OR IGNORE INTO sequence_leads (id, lead_id, lead_source, sequence_id, current_step, status, next_execution, paused_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
      for (const sl of sequenceLeads) {
        if (!sl.id || !sl.lead_id || !sl.sequence_id) continue;
        insertSeqLead.run(sl.id, sl.lead_id, sl.lead_source || 'email', sl.sequence_id, Number(sl.current_step) || 0, sl.status || 'pending', sl.next_execution || null, sl.paused_at || null, sl.created_at || nowIso());
      }

      db.exec('COMMIT');
      res.json({
        success: true,
        restored: {
          email_leads: restoredEmails,
          calling_leads: restoredCalling,
        },
      });
    } catch (innerErr) {
      db.exec('ROLLBACK');
      throw innerErr;
    }
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
