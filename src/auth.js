// Authentication, roles, audit log, intrusion alerts, backup and restore.
import * as FS from 'expo-file-system/legacy';
import { getDb } from './db';
import * as S from './security';

export const MAX_ATTEMPTS = 5; // lock the account at this many wrong passwords
export const ALERT_AT = 3; // raise an intrusion alert at this many
export const LOCK_MS = 15 * 60 * 1000; // 15 minutes

// ---------- Feature 4: audit log (each row is hash-chained, so edits are detectable) ----------
let queue = Promise.resolve();

export function logAudit(username, action, details = '', severity = 'info') {
  const job = queue.then(async () => {
    const db = await getDb();
    const last = await db.getFirstAsync('SELECT entry_hash FROM audit_log ORDER BY id DESC LIMIT 1');
    const prev = last ? last.entry_hash : 'GENESIS';
    const ts = Date.now();
    const u = S.sanitizeText(username, 40) || '-';
    const d = S.sanitizeText(details, 200);
    const hash = S.sha256Hex([prev, ts, u, action, d, severity].join('|'));
    await db.runAsync(
      'INSERT INTO audit_log (ts, username, action, details, severity, prev_hash, entry_hash) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [ts, u, action, d, severity, prev, hash]
    );
  });
  queue = job.catch(() => {});
  return job;
}

// ---------- Feature 5: intrusion alert ----------
async function raiseAlert(username, type, message) {
  await logAudit(username, type, message, 'alert');
  return { type, message };
}

// ---------- Users ----------
export async function hasUsers() {
  const db = await getDb();
  const row = await db.getFirstAsync('SELECT COUNT(*) AS n FROM users');
  return row.n > 0;
}

// role 'admin' is only allowed for the very first account (setup) or when an admin creates it.
export async function createUser({ username, password, fullName, role = 'staff' }, actorId = null) {
  const db = await getDb();
  username = S.sanitizeText(username, 40);
  fullName = S.sanitizeText(fullName, 60);

  if (S.looksLikeInjection(username)) {
    const alert = await raiseAlert(username, 'INJECTION_ATTEMPT', 'Suspicious characters in username during sign-up');
    return { ok: false, error: 'Invalid input.', alert };
  }
  for (const check of [S.validateUsername(username), S.validateFullName(fullName), S.validatePassword(password, username)]) {
    if (!check.ok) return { ok: false, error: check.error };
  }

  const first = !(await hasUsers());
  if (role === 'admin' && !first) {
    try { await assertAdmin(actorId); } catch (e) { return { ok: false, error: 'Access denied.' }; }
  }
  if (first) role = 'admin';
  if (role !== 'admin' && role !== 'staff') role = 'staff';

  const exists = await db.getFirstAsync('SELECT id FROM users WHERE username = ?', [username]);
  if (exists) return { ok: false, error: 'That username is already taken.' };

  const hash = await S.hashPassword(password);
  const nameEnc = await S.encryptText(fullName); // personal data stored encrypted (AES)
  await db.runAsync(
    'INSERT INTO users (username, password_hash, role, full_name_enc, created_at) VALUES (?, ?, ?, ?, ?)',
    [username, hash, role, nameEnc, Date.now()]
  );
  await logAudit(username, 'USER_CREATED', `role=${role}`);
  return { ok: true, role };
}

let dummyHash = null;

// ---------- Features 1 + 2: login with salted hash, password rules and lockout ----------
export async function login(usernameRaw, password) {
  const db = await getDb();
  const username = S.sanitizeText(usernameRaw, 40);
  if (!username || !password) return { ok: false, error: 'Enter your username and password.' };

  if (S.looksLikeInjection(username)) {
    const alert = await raiseAlert(username, 'INJECTION_ATTEMPT', 'Suspicious characters in login username');
    return { ok: false, error: 'Invalid input.', alert };
  }

  const row = await db.getFirstAsync('SELECT * FROM users WHERE username = ?', [username]);
  if (!row) {
    if (!dummyHash) dummyHash = await S.hashPassword('dummy-password-for-timing');
    await S.verifyPassword(password, dummyHash); // same work as a real check, so timing doesn't reveal valid usernames
    await logAudit(username, 'LOGIN_FAILED', 'unknown username', 'warn');
    return { ok: false, error: 'Invalid username or password.' };
  }

  const now = Date.now();
  if (row.locked_until > now) {
    const mins = Math.ceil((row.locked_until - now) / 60000);
    await logAudit(row.username, 'LOGIN_BLOCKED', 'login attempt while locked', 'warn');
    return { ok: false, locked: true, error: `Account locked. Try again in ${mins} minute(s) or ask an admin.` };
  }
  if (row.locked_until && row.failed_attempts >= MAX_ATTEMPTS) {
    await db.runAsync('UPDATE users SET failed_attempts = 0, locked_until = 0 WHERE id = ?', [row.id]);
    row.failed_attempts = 0;
  }

  const okPw = await S.verifyPassword(password, row.password_hash);
  if (!okPw) {
    const attempts = row.failed_attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await db.runAsync('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?', [attempts, now + LOCK_MS, row.id]);
      const alert = await raiseAlert(row.username, 'ACCOUNT_LOCKED', `Locked for 15 minutes after ${attempts} failed logins`);
      return { ok: false, locked: true, error: 'Too many failed attempts. Account locked for 15 minutes.', alert };
    }
    await db.runAsync('UPDATE users SET failed_attempts = ? WHERE id = ?', [attempts, row.id]);
    let alert = null;
    if (attempts >= ALERT_AT) {
      alert = await raiseAlert(row.username, 'INTRUSION_SUSPECTED', `${attempts} failed logins in a row`);
    } else {
      await logAudit(row.username, 'LOGIN_FAILED', `attempt ${attempts} of ${MAX_ATTEMPTS}`, 'warn');
    }
    return { ok: false, error: `Invalid username or password. ${MAX_ATTEMPTS - attempts} attempt(s) left.`, alert };
  }

  await db.runAsync('UPDATE users SET failed_attempts = 0, locked_until = 0 WHERE id = ?', [row.id]);
  await logAudit(row.username, 'LOGIN_SUCCESS', `role=${row.role}`);
  let fullName = row.username;
  try { fullName = await S.decryptText(row.full_name_enc); } catch (e) { /* keep username */ }
  return { ok: true, user: { id: row.id, username: row.username, role: row.role, fullName } };
}

export function logout(user) {
  return logAudit(user.username, 'LOGOUT', '');
}

// ---------- Feature 3: roles (Admin and Staff) ----------
// Every admin function re-checks the role in the database, not just in the UI.
async function assertAdmin(actorId) {
  const db = await getDb();
  const a = actorId == null ? null : await db.getFirstAsync("SELECT id, username FROM users WHERE id = ? AND role = 'admin'", [actorId]);
  if (!a) {
    await logAudit('-', 'ACCESS_DENIED', 'admin-only function used without admin role', 'alert');
    throw new Error('Access denied: admin only.');
  }
  return a;
}

export async function tryOpenAdmin(user) {
  const db = await getDb();
  const row = await db.getFirstAsync('SELECT role FROM users WHERE id = ?', [user.id]);
  if (row && row.role === 'admin') {
    await logAudit(user.username, 'ADMIN_PANEL_OPENED', '');
    return { ok: true };
  }
  await logAudit(user.username, 'ACCESS_DENIED', 'staff tried to open the admin panel', 'alert');
  return { ok: false, error: 'Access denied. This area is for Admins only.' };
}

export async function listUsers(actorId) {
  await assertAdmin(actorId);
  const db = await getDb();
  const rows = await db.getAllAsync('SELECT id, username, role, password_hash, full_name_enc, failed_attempts, locked_until FROM users ORDER BY id');
  const out = [];
  for (const r of rows) {
    let fullName = '(cannot decrypt)';
    try { fullName = await S.decryptText(r.full_name_enc); } catch (e) { /* ignore */ }
    out.push({ id: r.id, username: r.username, role: r.role, fullName, nameEnc: r.full_name_enc, passwordHash: r.password_hash, locked: r.locked_until > Date.now() });
  }
  return out;
}

export async function unlockUser(actorId, userId) {
  const a = await assertAdmin(actorId);
  const db = await getDb();
  await db.runAsync('UPDATE users SET failed_attempts = 0, locked_until = 0 WHERE id = ?', [userId]);
  await logAudit(a.username, 'USER_UNLOCKED', `user id ${userId}`);
}

export async function setUserRole(actorId, userId, role) {
  const a = await assertAdmin(actorId);
  if (userId === actorId) throw new Error('You cannot change your own role.');
  if (role !== 'admin' && role !== 'staff') throw new Error('Invalid role.');
  const db = await getDb();
  await db.runAsync('UPDATE users SET role = ? WHERE id = ?', [role, userId]);
  await logAudit(a.username, 'ROLE_CHANGED', `user id ${userId} -> ${role}`, 'warn');
}

export async function deleteUser(actorId, userId) {
  const a = await assertAdmin(actorId);
  if (userId === actorId) throw new Error('You cannot delete your own account.');
  const db = await getDb();
  await db.runAsync('DELETE FROM users WHERE id = ?', [userId]);
  await logAudit(a.username, 'USER_DELETED', `user id ${userId}`, 'warn');
}

// ---------- Audit log and alerts (admin only) ----------
export async function listAudit(actorId, { alertsOnly = false, limit = 200 } = {}) {
  await assertAdmin(actorId);
  const db = await getDb();
  const where = alertsOnly ? "WHERE severity = 'alert'" : '';
  return db.getAllAsync(`SELECT id, ts, username, action, details, severity, acked FROM audit_log ${where} ORDER BY id DESC LIMIT ?`, [limit]);
}

export async function countNewAlerts() {
  const db = await getDb();
  const r = await db.getFirstAsync("SELECT COUNT(*) AS n FROM audit_log WHERE severity = 'alert' AND acked = 0");
  return r.n;
}

export async function ackAlerts(actorId) {
  const a = await assertAdmin(actorId);
  const db = await getDb();
  await db.runAsync("UPDATE audit_log SET acked = 1 WHERE severity = 'alert'");
  await logAudit(a.username, 'ALERTS_ACKNOWLEDGED', '');
}

export async function verifyAuditChain(actorId) {
  await assertAdmin(actorId);
  const db = await getDb();
  const rows = await db.getAllAsync('SELECT * FROM audit_log ORDER BY id');
  let prev = 'GENESIS';
  for (const r of rows) {
    const expected = S.sha256Hex([prev, r.ts, r.username, r.action, r.details, r.severity].join('|'));
    if (r.prev_hash !== prev || r.entry_hash !== expected) return { ok: false, badId: r.id, count: rows.length };
    prev = r.entry_hash;
  }
  return { ok: true, count: rows.length };
}

// ---------- Feature 7: encrypted backup and restore ----------
const BACKUP_DIR = (FS.documentDirectory || '') + 'backups/';
const BACKUP_NAME = /^learnable-\d{8}-\d{6}\.lbk$/;

export async function backupNow(actorId) {
  const a = await assertAdmin(actorId);
  const db = await getDb();
  const users = await db.getAllAsync('SELECT * FROM users ORDER BY id');
  const audit = await db.getAllAsync('SELECT * FROM audit_log ORDER BY id');
  const payload = await S.encryptText(JSON.stringify({ version: 1, created: Date.now(), users, audit }));
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  const name = `learnable-${stamp}.lbk`;
  await FS.makeDirectoryAsync(BACKUP_DIR, { intermediates: true });
  await FS.writeAsStringAsync(BACKUP_DIR + name, payload);
  await logAudit(a.username, 'BACKUP_CREATED', name);
  return name;
}

export async function listBackups(actorId) {
  await assertAdmin(actorId);
  try {
    const files = await FS.readDirectoryAsync(BACKUP_DIR);
    return files.filter((f) => BACKUP_NAME.test(f)).sort().reverse();
  } catch (e) {
    return [];
  }
}

export async function restoreBackup(actorId, name) {
  const a = await assertAdmin(actorId);
  if (!BACKUP_NAME.test(name)) throw new Error('Invalid backup file name.');
  const text = await FS.readAsStringAsync(BACKUP_DIR + name);
  const data = JSON.parse(await S.decryptText(text)); // throws if the file was changed
  if (data.version !== 1 || !Array.isArray(data.users) || !Array.isArray(data.audit)) throw new Error('Backup file is not valid.');
  if (!data.users.some((u) => u.role === 'admin')) throw new Error('Backup has no admin account.');

  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM users');
    await db.runAsync('DELETE FROM audit_log');
    for (const u of data.users) {
      await db.runAsync(
        'INSERT INTO users (id, username, password_hash, role, full_name_enc, failed_attempts, locked_until, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [u.id, u.username, u.password_hash, u.role, u.full_name_enc, u.failed_attempts, u.locked_until, u.created_at]
      );
    }
    for (const r of data.audit) {
      await db.runAsync(
        'INSERT INTO audit_log (id, ts, username, action, details, severity, acked, prev_hash, entry_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [r.id, r.ts, r.username, r.action, r.details, r.severity, r.acked, r.prev_hash, r.entry_hash]
      );
    }
  });
  await logAudit(a.username, 'RESTORE_COMPLETED', name, 'warn');
  const stillAdmin = data.users.some((u) => u.id === actorId && u.role === 'admin');
  return { ok: true, loggedOut: !stillAdmin };
}
