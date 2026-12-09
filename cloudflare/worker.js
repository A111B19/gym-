// Návrh on Cloudflare Workers + D1 (free tier friendly).
// Booking system: clients book sessions (paid at the gym), the admin manages schedule, clients and workout plans.
import { ASSETS } from './assets.generated.js';

const enc = new TextEncoder();

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const fail = (status, error) => json({ error }, status);
const iso = (d) => new Date(d).toISOString();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));

// ---------- crypto ----------
async function pbkdf2(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256));
}
async function hashPassword(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${hex(salt)}$${hex(await pbkdf2(pw, salt))}`;
}
async function verifyPassword(pw, stored) {
  const [kind, saltHex, hashHex] = String(stored).split('$');
  if (kind !== 'pbkdf2') return false;
  const test = await pbkdf2(pw, unhex(saltHex));
  const want = unhex(hashHex);
  if (test.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < test.length; i++) diff |= test[i] ^ want[i];
  return diff === 0;
}
const sha256Hex = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));

// ---------- database setup (runs once per isolate; every statement is idempotent) ----------
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, phone TEXT,
    pass_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'client', created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, duration_min INTEGER NOT NULL DEFAULT 60,
    price_cents INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS slots (
    id INTEGER PRIMARY KEY AUTOINCREMENT, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    slot_id INTEGER NOT NULL REFERENCES slots(id) ON DELETE CASCADE, service_id INTEGER NOT NULL REFERENCES services(id),
    status TEXT NOT NULL DEFAULT 'pending', payment_status TEXT NOT NULL DEFAULT 'unpaid', amount_cents INTEGER NOT NULL,
    stripe_session_id TEXT, stripe_payment_intent TEXT, cancelled_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  // one active booking per slot, enforced by the database itself (D1 has no multi-statement transactions)
  `CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_slot ON bookings(slot_id) WHERE status IN ('pending','confirmed')`,
  `CREATE TABLE IF NOT EXISTS plans (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS attempts (ip TEXT NOT NULL, ts INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS attempts_ip ON attempts(ip)`,
  // chat: one conversation per client, between that client and the trainer
  `CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sender TEXT NOT NULL CHECK (sender IN ('client','trainer')), body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), read_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS messages_client ON messages(client_id, id)`,
  // payments the trainer received from a client (balance = booked trainings minus payments)
  `CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_cents INTEGER NOT NULL, note TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  `CREATE INDEX IF NOT EXISTS payments_client ON payments(client_id)`,
  // indexes so pages stay fast with thousands of clients (each query reads a few rows instead of whole tables)
  `CREATE INDEX IF NOT EXISTS bookings_user ON bookings(user_id, status)`,
  `CREATE INDEX IF NOT EXISTS bookings_slot ON bookings(slot_id, status)`,
  `CREATE INDEX IF NOT EXISTS slots_start ON slots(starts_at)`,
  `CREATE INDEX IF NOT EXISTS messages_unread ON messages(sender, client_id) WHERE read_at IS NULL`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS attempts_ts ON attempts(ts)`,
  `CREATE INDEX IF NOT EXISTS users_role_name ON users(role, name)`,
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`,
  // one-time e-mail codes (verify e-mail, reset password); only a hash of the code is stored
  `CREATE TABLE IF NOT EXISTS email_codes (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, purpose TEXT NOT NULL CHECK (purpose IN ('verify','reset')),
    code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, purpose))`,
];
let ready = null;
// Bump this whenever SCHEMA or the migrations below change; the full set-up then runs once and is skipped afterwards.
const SCHEMA_VERSION = '4';
function ensureInit(env) {
  if (!ready) {
    ready = (async () => {
      let current = null;
      try { current = (await env.DB.prepare("SELECT v FROM meta WHERE k = 'schema'").first())?.v; } catch { /* first start: no meta table yet */ }
      if (current !== SCHEMA_VERSION) await migrate(env);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()),
        env.DB.prepare('DELETE FROM email_codes WHERE expires_at < ?').bind(Date.now()),
      ]);
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}
async function migrate(env) {
      await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
      // when the client accepted the terms (added later, so add the column to older databases)
      try { await env.DB.prepare('ALTER TABLE users ADD COLUMN terms_accepted_at TEXT').run(); } catch { /* column already exists */ }
      // when the client passed the age check (the date of birth itself is never stored)
      try { await env.DB.prepare('ALTER TABLE users ADD COLUMN age_confirmed_at TEXT').run(); } catch { /* column already exists */ }
      // explicit consent to process health data (GDPR art. 9); NULL = not given or withdrawn
      try { await env.DB.prepare('ALTER TABLE users ADD COLUMN health_consent_at TEXT').run(); } catch { /* column already exists */ }
      // last time the user logged in or signed up (to find accounts unused for 3 years)
      try { await env.DB.prepare('ALTER TABLE users ADD COLUMN last_login_at TEXT').run(); } catch { /* column already exists */ }
      // 1 = the trainer logged in with an easy-to-guess password (the app keeps asking to change it)
      try { await env.DB.prepare('ALTER TABLE users ADD COLUMN weak_pw INTEGER NOT NULL DEFAULT 0').run(); } catch { /* column already exists */ }
      try {
        await env.DB.prepare('ALTER TABLE users ADD COLUMN email_verified_at TEXT').run();
        await env.DB.prepare('UPDATE users SET email_verified_at = created_at').run();
      } catch { /* column already exists */ }
      await env.DB.prepare(
        `INSERT INTO services (name, description, duration_min, price_cents)
         SELECT * FROM (
           SELECT 'Osobní trénink' AS name, 'Celý osobní trénink v posilovně.' AS description, 60 AS duration_min, 100000 AS price_cents
           UNION ALL SELECT 'Krátký trénink', 'Soustředěný 30minutový trénink: technika nebo jedna partie.', 30, 60000
           UNION ALL SELECT 'Vstupní měření a plán', 'Měření postavy, cíle a cvičební plán na míru.', 90, 150000
         ) WHERE NOT EXISTS (SELECT 1 FROM services)`).run();
      const has = await env.DB.prepare("SELECT 1 AS x FROM users WHERE role = 'trainer'").first();
      if (!has && env.TRAINER_EMAIL && env.TRAINER_PASSWORD) {
        await env.DB.prepare("INSERT OR IGNORE INTO users (name, email, pass_hash, role, email_verified_at) VALUES ('Návrh', ?, ?, 'trainer', datetime('now'))")
          .bind(env.TRAINER_EMAIL, await hashPassword(env.TRAINER_PASSWORD)).run();
      }
      await env.DB.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('schema', ?)").bind(SCHEMA_VERSION).run();
}

// ---------- helpers ----------
const cfg = (env) => ({
  currency: (env.CURRENCY || 'czk').toLowerCase(),
  cancelHours: Number(env.CANCEL_HOURS || 24),
});

function parseCookies(request) {
  const out = {};
  (request.headers.get('cookie') || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) { try { out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch { /* ignore */ } }
  });
  return out;
}
// ---------- age check ----------
// Sign-up is only for adults. The date of birth is checked and thrown away, never stored.
// A failed check sets a cookie with no personal data that blocks sign-up for 24 hours.
const minAge = (env) => Number(env.MIN_AGE || 18);
const AGE_BLOCK = 'age_block';
function ageFrom(dob) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dob || ''));
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  const [ty, tm, td] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date()).split('-').map(Number);
  const age = ty - y - (tm < mo || (tm === mo && td < d) ? 1 : 0);
  return age < 0 || age > 120 ? null : age;
}
const ageBlocked = (request) => parseCookies(request)[AGE_BLOCK] === '1';
const ageRefusal = (request) => json({ error: 'Je nám líto, registraci teď nemůžeme dokončit.', blocked: true }, 403, {
  'set-cookie': `${AGE_BLOCK}=1; HttpOnly; Path=/; SameSite=Lax; Max-Age=86400${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`,
});
// returns a response when the date of birth is missing, invalid or too young, otherwise null
function checkAge(env, request, dob) {
  if (ageBlocked(request)) return ageRefusal(request);
  const age = ageFrom(dob);
  if (age === null) return fail(400, 'Zadejte platné datum narození.');
  return age < minAge(env) ? ageRefusal(request) : null;
}

async function startSession(env, request, userId) {
  const token = randomToken();
  const maxAge = 30 * 24 * 3600;
  await env.DB.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").bind(userId).run();
  await env.DB.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256Hex(token), userId, Date.now() + maxAge * 1000).run();
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
async function currentUser(env, request) {
  const sid = parseCookies(request).sid;
  if (!sid) return null;
  return (await env.DB.prepare(`SELECT u.id, u.name, u.email, u.phone, u.role, u.health_consent_at, u.email_verified_at, u.weak_pw FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ?`).bind(await sha256Hex(sid), Date.now()).first()) || null;
}
const clearSid = (request) => `sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;
const clientIp = (request) => request.headers.get('cf-connecting-ip') || 'unknown';
// Blocks an address after 10 failed logins / sign-ups in 15 minutes. Successful logins are not counted.
async function isBlocked(env, request) {
  await env.DB.prepare('DELETE FROM attempts WHERE ts < ?').bind(Date.now() - 15 * 60000).run();
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ?').bind(clientIp(request)).first();
  return row.n >= 10;
}
const recordAttempt = (env, request) =>
  env.DB.prepare('INSERT INTO attempts (ip, ts) VALUES (?, ?)').bind(clientIp(request), Date.now()).run();
// The same table also counts failures per account (key like "login:a@b.cz"), so guessing from many IP addresses is limited too.
async function keyBlocked(env, key, max) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND ts > ?').bind(key, Date.now() - 15 * 60000).first();
  return row.n >= max;
}
const recordKey = (env, key) => env.DB.prepare('INSERT INTO attempts (ip, ts) VALUES (?, ?)').bind(key, Date.now()).run();
const ACCOUNT_MAX = 20; // wrong passwords per account per 15 minutes (from any IP)
const CODE_MAX = 10;    // wrong e-mail codes per account per 15 minutes
// Easy-to-guess passwords that attackers try first.
const COMMON_PW = new Set(['12345678', '123456789', '1234567890', '12345678910', '0123456789', '11111111', '00000000', '87654321', '123123123',
  'password', 'password1', 'password12', 'password123', 'passw0rd', 'heslo123', 'heslo1234', 'hesloheslo', 'qwertyuiop', 'qwertzuiop', 'qwerty123',
  'qwertz123', 'asdfghjkl', 'iloveyou', 'abc12345', 'abcd1234', 'a1234567', 'letmein1', 'welcome1', 'admin123', 'administrator',
  'trener123', 'trenink123', 'navrh123', 'fitness1', 'posilovna', 'sunshine1', 'football1', 'monkey123', 'dragon123', '1q2w3e4r', '1qaz2wsx']);
function weakPassword(pw, email = '') {
  const p = String(pw).toLowerCase();
  if (COMMON_PW.has(p)) return true;
  if (/^(.)\1+$/.test(p)) return true;                                  // the same character repeated
  if (/^\d+$/.test(p) && ('01234567890123456789'.includes(p) || '98765432109876543210'.includes(p))) return true; // 12345678…
  const local = String(email).toLowerCase().split('@')[0];
  return local.length >= 4 && p.includes(local);                          // contains the e-mail name
}
const WEAK_MSG = 'Toto heslo je příliš snadné na uhodnutí. Zvolte prosím jiné (např. tři náhodná slova).';
// a stored hash used when the e-mail does not exist, so a wrong e-mail takes as long as a wrong password
let dummyHash = null;

// checks the current password; a wrong one counts towards the rate limit
async function checkCurrent(env, request, body, u) {
  const pw = String(body.current || '');
  if (pw.length <= 200 && (await verifyPassword(pw, u.pass_hash))) return true;
  await recordAttempt(env, request);
  return false;
}
async function deleteClient(env, id) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM bookings WHERE user_id = ?').bind(id),
    env.DB.prepare('DELETE FROM plans WHERE user_id = ?').bind(id),
    env.DB.prepare('DELETE FROM messages WHERE client_id = ?').bind(id),
    env.DB.prepare('DELETE FROM email_codes WHERE user_id = ?').bind(id),
    env.DB.prepare('DELETE FROM payments WHERE client_id = ?').bind(id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    env.DB.prepare("DELETE FROM users WHERE id = ? AND role = 'client'").bind(id),
  ]);
}

const BOOKING_SELECT = `
  SELECT b.id, b.status, b.payment_status, b.amount_cents, b.cancelled_by, b.created_at,
         s.starts_at, s.ends_at, sv.name AS service_name, sv.duration_min,
         u.id AS client_id, u.name AS client_name, u.email AS client_email, u.phone AS client_phone
  FROM bookings b JOIN slots s ON s.id = b.slot_id JOIN services sv ON sv.id = b.service_id JOIN users u ON u.id = b.user_id`;

const ACTIVE = `('pending','confirmed')`;

// ---------- route handlers ----------
const routes = [];
// ---------- e-mail codes ----------
// E-mail is switched on when there is a sender address (EMAIL_FROM) and a way to send:
//   - Brevo: secret BREVO_API_KEY (EMAIL_FROM must be a sender verified in Brevo), or
//   - Cloudflare Email Service: the EMAIL binding (needs your own domain on Cloudflare).
// Without them, nothing needs verifying and password reset tells people to contact the trainer.
const emailOn = (env) => !!(env.EMAIL_FROM && (env.BREVO_API_KEY || env.EMAIL));
async function sendMail(env, { to, subject, html, text }) {
  if (env.BREVO_API_KEY) {
    // BREVO_API_URL only exists for local tests (a fake Brevo); normally the real API is used
    const res = await fetch(env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: 'Návrh', email: env.EMAIL_FROM }, to: [{ email: to }], subject, htmlContent: html }),
    });
    if (!res.ok) throw new Error(`Brevo ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return;
  }
  await env.EMAIL.send({ from: { email: env.EMAIL_FROM, name: 'Návrh' }, to, subject, text, html });
}
const CODE_TTL = 15 * 60 * 1000, CODE_TRIES = 5, CODE_COOLDOWN = 60 * 1000;
function sixDigits() {
  const a = new Uint32Array(1);
  do { crypto.getRandomValues(a); } while (a[0] >= 4294000000); // avoid modulo bias
  return String(a[0] % 1000000).padStart(6, '0');
}
const codeHash = (userId, purpose, code) => sha256Hex(`${userId}:${purpose}:${code}`);
const MAIL_TEXT = {
  verify: { subject: 'Potvrzení e-mailu', intro: 'Pro potvrzení e-mailové adresy zadejte v aplikaci tento kód:' },
  reset: { subject: 'Obnova hesla', intro: 'Pro nastavení nového hesla zadejte v aplikaci tento kód:' },
};
// creates a new code (replacing an older one) and e-mails it; returns false when asked again too soon
async function sendCode(env, user, purpose) {
  const prev = await env.DB.prepare('SELECT created_at FROM email_codes WHERE user_id = ? AND purpose = ?').bind(user.id, purpose).first();
  if (prev && Date.now() - prev.created_at < CODE_COOLDOWN) return false;
  const code = sixDigits(), now = Date.now();
  await env.DB.prepare('INSERT OR REPLACE INTO email_codes (user_id, purpose, code_hash, expires_at, tries, created_at) VALUES (?, ?, ?, ?, 0, ?)')
    .bind(user.id, purpose, await codeHash(user.id, purpose, code), now + CODE_TTL, now).run();
  const t = MAIL_TEXT[purpose];
  const text = `Dobrý den,\n\n${t.intro}\n\n${code}\n\nKód platí 15 minut. Pokud jste o něj nežádali, tento e-mail ignorujte.\n\nNávrh`;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.6;color:#111">
    <p>Dobrý den,</p><p>${t.intro}</p>
    <p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:18px 0">${code}</p>
    <p>Kód platí 15 minut. Pokud jste o něj nežádali, tento e-mail ignorujte.</p><p>Návrh</p></div>`;
  await sendMail(env, { to: user.email, subject: `${t.subject}: ${code}`, text, html });
  return true;
}
// checks a code; wrong codes count, and after 5 wrong tries the code stops working
async function useCode(env, userId, purpose, code) {
  if (await keyBlocked(env, `code:${userId}`, CODE_MAX)) return 'Příliš mnoho pokusů. Zkuste to za pár minut.';
  const row = await env.DB.prepare('SELECT * FROM email_codes WHERE user_id = ? AND purpose = ?').bind(userId, purpose).first();
  if (!row || row.expires_at < Date.now() || row.tries >= CODE_TRIES) return 'Kód vypršel. Požádejte o nový.';
  if (!/^\d{6}$/.test(String(code || '').trim()) || (await codeHash(userId, purpose, String(code).trim())) !== row.code_hash) {
    await env.DB.prepare('UPDATE email_codes SET tries = tries + 1 WHERE user_id = ? AND purpose = ?').bind(userId, purpose).run();
    await recordKey(env, `code:${userId}`);
    return row.tries + 1 >= CODE_TRIES ? 'Kód byl zadán špatně příliš mnohokrát. Požádejte o nový.' : 'Kód není správný.';
  }
  await env.DB.prepare('DELETE FROM email_codes WHERE user_id = ? AND purpose = ?').bind(userId, purpose).run();
  return null;
}

const route = (method, pattern, guard, handler) => routes.push({ method, re: new RegExp(`^${pattern}$`), guard, handler });
const AUTH = 'auth', TRAINER = 'trainer';

route('GET', '/api/config', null, async ({ env }) => { const c = cfg(env); return json({ currency: c.currency, cancelHours: c.cancelHours, emailEnabled: emailOn(env) }); });

route('POST', '/api/age-check', null, async ({ env, request, body }) => checkAge(env, request, body.dob) || json({ ok: true }));

route('POST', '/api/register', null, async ({ env, request, body }) => {
  const ageFail = checkAge(env, request, body.dob);
  if (ageFail) return ageFail;
  if (await isBlocked(env, request)) return fail(429, 'Příliš mnoho pokusů. Zkuste to za pár minut.');
  await recordAttempt(env, request);
  const { name, email, password, phone } = body;
  if (!name || !email || !password) return fail(400, 'Vyplňte jméno, e-mail a heslo.');
  if (body.accept !== 'on' && body.accept !== true) return fail(400, 'Pro registraci je potřeba souhlasit s obchodními podmínkami.');
  if (String(name).length > 100 || String(email).length > 200 || String(phone || '').length > 40 || String(password).length > 200)
    return fail(400, 'Některý údaj je příliš dlouhý.');
  if (String(password).length < 8) return fail(400, 'Heslo musí mít alespoň 8 znaků.');
  if (!/^\S+@\S+\.\S+$/.test(email)) return fail(400, 'Zadejte platný e-mail.');
  if (weakPassword(password, email)) return fail(400, WEAK_MSG);
  if (await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(String(email).trim()).first())
    return fail(409, 'Účet s tímto e-mailem už existuje.');
  const r = await env.DB.prepare("INSERT INTO users (name, email, phone, pass_hash, terms_accepted_at, age_confirmed_at) VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))")
    .bind(String(name).trim(), String(email).trim(), phone ? String(phone).trim() : null, await hashPassword(String(password))).run();
  const cookie = await startSession(env, request, r.meta.last_row_id);
  if (emailOn(env)) {
    await env.DB.prepare('UPDATE users SET email_verified_at = NULL WHERE id = ?').bind(r.meta.last_row_id).run();
    try { await sendCode(env, { id: r.meta.last_row_id, email: String(email).trim() }, 'verify'); }
    catch (e) {
      // sending failed (e.g. wrong key): don't block the new client from booking because of our e-mail problem
      console.error('verify mail failed', e);
      await env.DB.prepare("UPDATE users SET email_verified_at = datetime('now') WHERE id = ?").bind(r.meta.last_row_id).run();
    }
  } else {
    await env.DB.prepare("UPDATE users SET email_verified_at = datetime('now') WHERE id = ?").bind(r.meta.last_row_id).run();
  }
  return json({ ok: true }, 200, { 'set-cookie': cookie });
});

// confirm e-mail with the code that was sent to it
route('POST', '/api/email/verify', AUTH, async ({ env, request, user, body }) => {
  if (user.email_verified_at) return json({ ok: true });
  if (await isBlocked(env, request)) return fail(429, 'Příliš mnoho pokusů. Zkuste to za pár minut.');
  const err = await useCode(env, user.id, 'verify', body.code);
  if (err) { await recordAttempt(env, request); return fail(400, err); }
  await env.DB.prepare("UPDATE users SET email_verified_at = datetime('now') WHERE id = ?").bind(user.id).run();
  return json({ ok: true });
});
route('POST', '/api/email/resend', AUTH, async ({ env, user }) => {
  if (!emailOn(env) || user.email_verified_at) return json({ ok: true });
  try { if (!(await sendCode(env, user, 'verify'))) return fail(429, 'Nový kód můžete poslat nejdřív za minutu.'); }
  catch (e) { console.error('verify mail failed', e); return fail(502, 'E-mail se nepodařilo odeslat. Zkuste to prosím později.'); }
  return json({ ok: true });
});
// forgotten password, step 1: always the same answer, so nobody can find out which e-mails have an account
route('POST', '/api/password/forgot', null, async ({ env, request, body }) => {
  if (!emailOn(env)) return fail(503, 'Obnova hesla e-mailem zatím není zapnutá. Ozvěte se prosím trenérovi.');
  if (await isBlocked(env, request)) return fail(429, 'Příliš mnoho pokusů. Zkuste to za pár minut.');
  await recordAttempt(env, request);
  const email = String(body.email || '').trim();
  const u = email.length <= 200 && (await env.DB.prepare('SELECT id, email FROM users WHERE email = ?').bind(email).first());
  if (u) { try { await sendCode(env, u, 'reset'); } catch (e) { console.error('reset mail failed', e); } }
  return json({ ok: true });
});
// forgotten password, step 2: code + new password; signs out everywhere else and logs in here
route('POST', '/api/password/reset', null, async ({ env, request, body }) => {
  if (!emailOn(env)) return fail(503, 'Obnova hesla e-mailem zatím není zapnutá.');
  if (await isBlocked(env, request)) return fail(429, 'Příliš mnoho pokusů. Zkuste to za pár minut.');
  const pw = String(body.password || '');
  if (pw.length < 8) return fail(400, 'Heslo musí mít alespoň 8 znaků.');
  if (pw.length > 200) return fail(400, 'Heslo je příliš dlouhé.');
  if (weakPassword(pw, body.email)) return fail(400, WEAK_MSG);
  const u = await env.DB.prepare('SELECT id, role FROM users WHERE email = ?').bind(String(body.email || '').trim()).first();
  const err = u ? await useCode(env, u.id, 'reset', body.code) : 'Kód není správný.';
  if (err) { await recordAttempt(env, request); return fail(400, err); }
  // the code arrived by e-mail, so the address is confirmed as well
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET pass_hash = ?, weak_pw = 0, email_verified_at = COALESCE(email_verified_at, datetime('now')) WHERE id = ?").bind(await hashPassword(pw), u.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
  ]);
  const cookie = await startSession(env, request, u.id);
  return json({ ok: true, role: u.role }, 200, { 'set-cookie': cookie });
});

route('POST', '/api/login', null, async ({ env, request, body }) => {
  if (await isBlocked(env, request)) return fail(429, 'Příliš mnoho pokusů. Zkuste to za pár minut.');
  const email = String(body.email || '').trim().slice(0, 200), key = `login:${email.toLowerCase()}`;
  if (await keyBlocked(env, key, ACCOUNT_MAX)) return fail(429, 'Příliš mnoho pokusů. Zkuste to za pár minut.');
  const u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  const pw = String(body.password || '');
  if (!u && !dummyHash) dummyHash = await hashPassword('timing-equaliser');
  const ok = pw.length <= 200 && (await verifyPassword(pw, u ? u.pass_hash : dummyHash)) && !!u;
  if (!ok) {
    await recordAttempt(env, request); await recordKey(env, key);
    return fail(401, 'Špatný e-mail nebo heslo.');
  }
  if (u.role === 'trainer') await env.DB.prepare('UPDATE users SET weak_pw = ? WHERE id = ?').bind(weakPassword(pw, u.email) || pw.length < 10 ? 1 : 0, u.id).run();
  const cookie = await startSession(env, request, u.id);
  return json({ ok: true, role: u.role }, 200, { 'set-cookie': cookie });
});

route('POST', '/api/logout', null, async ({ env, request }) => {
  const sid = parseCookies(request).sid;
  if (sid) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(await sha256Hex(sid)).run();
  return json({ ok: true }, 200, { 'set-cookie': clearSid(request) });
});

route('GET', '/api/me', null, async ({ user }) => json({ user }));

route('POST', '/api/me/password', AUTH, async ({ env, request, user, body }) => {
  if (await isBlocked(env, request)) return fail(429, 'Příliš mnoho pokusů. Zkuste to za pár minut.');
  const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  if (!(await checkCurrent(env, request, body, u))) return fail(400, 'Současné heslo není správné.');
  const min = user.role === 'trainer' ? 10 : 8;
  if (String(body.next || '').length < min) return fail(400, `Nové heslo musí mít alespoň ${min} znaků.`);
  if (String(body.next).length > 200) return fail(400, 'Heslo je příliš dlouhé.');
  if (weakPassword(body.next, user.email)) return fail(400, WEAK_MSG);
  const keep = await sha256Hex(parseCookies(request).sid || '');
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pass_hash = ?, weak_pw = 0 WHERE id = ?').bind(await hashPassword(String(body.next)), user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').bind(user.id, keep),
  ]);
  return json({ ok: true });
});

route('POST', '/api/me/email', AUTH, async ({ env, request, user, body }) => {
  if (await isBlocked(env, request)) return fail(429, 'Příliš mnoho pokusů. Zkuste to za pár minut.');
  const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  if (!(await checkCurrent(env, request, body, u))) return fail(400, 'Současné heslo není správné.');
  const email = String(body.email || '').trim();
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 200) return fail(400, 'Zadejte platný e-mail.');
  if (await env.DB.prepare('SELECT id FROM users WHERE email = ? AND id != ?').bind(email, user.id).first())
    return fail(409, 'Tento e-mail už používá jiný účet.');
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET email = ? WHERE id = ?').bind(email, user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').bind(user.id, await sha256Hex(parseCookies(request).sid || '')),
  ]);
  if (emailOn(env) && user.role === 'client') {
    await env.DB.prepare('UPDATE users SET email_verified_at = NULL WHERE id = ?').bind(user.id).run();
    try { await sendCode(env, { id: user.id, email }, 'verify'); }
    catch (e) {
      console.error('verify mail failed', e);
      await env.DB.prepare("UPDATE users SET email_verified_at = datetime('now') WHERE id = ?").bind(user.id).run();
    }
  }
  return json({ ok: true });
});

// GDPR: access + portability (download everything we hold about you)
// client gives or withdraws consent to health data processing
route('POST', '/api/me/health-consent', AUTH, async ({ env, user, body }) => {
  if (user.role !== 'client') return fail(400, 'Jen pro klienty.');
  const give = body.consent === true;
  await env.DB.prepare(`UPDATE users SET health_consent_at = ${give ? "datetime('now')" : 'NULL'} WHERE id = ?`).bind(user.id).run();
  const u = await env.DB.prepare('SELECT health_consent_at FROM users WHERE id = ?').bind(user.id).first();
  return json({ ok: true, health_consent_at: u.health_consent_at });
});

route('GET', '/api/me/export', AUTH, async ({ env, user }) => {
  const account = await env.DB.prepare('SELECT id, name, email, phone, role, created_at, terms_accepted_at, age_confirmed_at, health_consent_at, email_verified_at FROM users WHERE id = ?').bind(user.id).first();
  const bookings = (await env.DB.prepare(`SELECT b.id, b.status, b.cancelled_by, b.amount_cents, b.created_at, s.starts_at, s.ends_at, sv.name AS service
    FROM bookings b JOIN slots s ON s.id = b.slot_id JOIN services sv ON sv.id = b.service_id WHERE b.user_id = ? ORDER BY s.starts_at`).bind(user.id).all()).results;
  const p = await env.DB.prepare('SELECT data, updated_at FROM plans WHERE user_id = ?').bind(user.id).first();
  const messages = (await env.DB.prepare('SELECT sender, body, created_at, read_at FROM messages WHERE client_id = ? ORDER BY id').bind(user.id).all()).results;
  const payments = (await env.DB.prepare('SELECT amount_cents, note, created_at FROM payments WHERE client_id = ? ORDER BY id').bind(user.id).all()).results;
  return json({ exported_at: new Date().toISOString(), account, bookings, workout_plan: p ? { ...JSON.parse(p.data), updated_at: p.updated_at } : null, messages, payments },
    200, { 'content-disposition': 'attachment; filename="navrh-moje-data.json"' });
});

// GDPR: erasure (the client deletes their own account)
route('POST', '/api/me/delete', AUTH, async ({ env, request, user, body }) => {
  if (user.role !== 'client') return fail(400, 'Účet správce nelze smazat.');
  if (await isBlocked(env, request)) return fail(429, 'Příliš mnoho pokusů. Zkuste to za pár minut.');
  const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  if (!(await checkCurrent(env, request, body, u))) return fail(400, 'Heslo není správné.');
  await deleteClient(env, user.id);
  return json({ ok: true }, 200, { 'set-cookie': clearSid(request) });
});

// the trainer deletes a client (e.g. when the client asks by e-mail)
route('DELETE', '/api/admin/clients/(\\d+)', TRAINER, async ({ env, params }) => {
  const u = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role='client'").bind(Number(params[0])).first();
  if (!u) return fail(404, 'Klient nenalezen');
  await deleteClient(env, u.id);
  return json({ ok: true });
});

route('GET', '/api/services', null, async ({ env }) =>
  json((await env.DB.prepare('SELECT * FROM services WHERE active = 1 ORDER BY price_cents').all()).results));

route('GET', '/api/slots/open', null, async ({ env }) => {
  const rows = await env.DB.prepare(`SELECT s.* FROM slots s WHERE s.starts_at > ? AND NOT EXISTS (
      SELECT 1 FROM bookings b WHERE b.slot_id = s.id AND b.status IN ${ACTIVE}) ORDER BY s.starts_at LIMIT 300`).bind(iso(new Date())).all();
  return json(rows.results);
});

route('POST', '/api/bookings', AUTH, async ({ env, user, body }) => {
  if (emailOn(env) && user.role === 'client' && !user.email_verified_at) return fail(403, 'Nejdřív prosím potvrďte svůj e-mail.');
  const slotId = Number(body.slot_id), serviceId = Number(body.service_id);
  const slot = await env.DB.prepare('SELECT * FROM slots WHERE id = ?').bind(slotId).first();
  const service = await env.DB.prepare('SELECT * FROM services WHERE id = ? AND active = 1').bind(serviceId).first();
  if (!slot || !service) return fail(400, 'Vyberte platný termín a typ tréninku.');
  if (new Date(slot.starts_at) <= new Date()) return fail(400, 'Tento termín už uplynul.');
  if (user.role === 'client') {
    const max = Number(env.MAX_UPCOMING || 10);
    const n = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM bookings b JOIN slots s ON s.id = b.slot_id
      WHERE b.user_id = ? AND b.status IN ${ACTIVE} AND s.starts_at > ?`).bind(user.id, iso(new Date())).first()).n;
    if (n >= max) return fail(400, `Najednou můžete mít rezervováno nejvýše ${max} tréninků. Další si rezervujte po absolvování některého z nich.`);
  }
  try {
    // payment happens at the gym, so a booking is confirmed straight away
    const r = await env.DB.prepare(`INSERT INTO bookings (user_id, slot_id, service_id, amount_cents, status, payment_status)
      VALUES (?, ?, ?, ?, 'confirmed', 'at_gym')`).bind(user.id, slotId, serviceId, service.price_cents).run();
    return json({ ok: true, id: r.meta.last_row_id });
  } catch (e) {
    if (/UNIQUE/i.test(String(e.message))) return fail(409, 'Tento termín už je bohužel obsazený.');
    throw e;
  }
});

route('GET', '/api/bookings/(\\d+)', AUTH, async ({ env, user, params }) => {
  const b = await env.DB.prepare(`${BOOKING_SELECT} WHERE b.id = ? AND (b.user_id = ? OR ? = 'trainer')`)
    .bind(Number(params[0]), user.id, user.role).first();
  return b ? json(b) : fail(404, 'Nenalezeno');
});

route('GET', '/api/my/bookings', AUTH, async ({ env, user }) => {
  return json((await env.DB.prepare(`${BOOKING_SELECT} WHERE b.user_id = ? AND b.status != 'expired' ORDER BY s.starts_at DESC`).bind(user.id).all()).results);
});

route('POST', '/api/bookings/(\\d+)/cancel', AUTH, async ({ env, user, params }) => {
  const isTrainer = user.role === 'trainer';
  const b = await env.DB.prepare('SELECT b.*, s.starts_at FROM bookings b JOIN slots s ON s.id = b.slot_id WHERE b.id = ?').bind(Number(params[0])).first();
  if (!b || (!isTrainer && b.user_id !== user.id)) return fail(404, 'Rezervace nenalezena.');
  if (!['pending', 'confirmed'].includes(b.status)) return fail(400, 'Rezervace je už zrušená.');
  const hoursLeft = (new Date(b.starts_at) - new Date()) / 3600000;
  const hours = cfg(env).cancelHours;
  if (!isTrainer && hoursLeft < hours)
    return fail(400, `Online zrušení je možné nejpozději ${hours} h před tréninkem. Napište prosím trenérovi.`);
  await env.DB.prepare(`UPDATE bookings SET status='cancelled', cancelled_by=?, updated_at=datetime('now') WHERE id = ?`)
    .bind(isTrainer ? 'trainer' : 'client', b.id).run();
  return json({ ok: true });
});

route('GET', '/api/my/plan', AUTH, async ({ env, user }) => {
  const p = await env.DB.prepare('SELECT data, updated_at FROM plans WHERE user_id = ?').bind(user.id).first();
  return json(p ? { ...JSON.parse(p.data), updated_at: p.updated_at } : null);
});

// ----- trainer -----
route('GET', '/api/admin/overview', TRAINER, async ({ env }) => {
  const t = iso(new Date());
  const one = async (sql, ...args) => (await env.DB.prepare(sql).bind(...args).first()).n;
  return json({
    // "slots s CROSS JOIN bookings" makes the database start from future slots (index) instead of all bookings
    upcoming: await one(`SELECT COUNT(*) n FROM slots s CROSS JOIN bookings b ON b.slot_id=s.id WHERE b.status='confirmed' AND s.starts_at > ?`, t),
    clients: await one(`SELECT COUNT(*) n FROM users WHERE role='client'`),
    openSlots: await one(`SELECT COUNT(*) n FROM slots s WHERE s.starts_at > ? AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id=s.id AND b.status IN ${ACTIVE})`, t),
    week: await one(`SELECT COUNT(*) n FROM slots s CROSS JOIN bookings b ON b.slot_id=s.id WHERE b.status='confirmed' AND s.starts_at > ? AND s.starts_at <= ?`, t, iso(Date.now() + 7 * 864e5)),
  });
});

route('GET', '/api/admin/bookings', TRAINER, async ({ env, url }) => {
  const scope = url.searchParams.get('scope') === 'past' ? 's.starts_at <= ? ORDER BY s.starts_at DESC' : 's.starts_at > ? ORDER BY s.starts_at';
  return json((await env.DB.prepare(`${BOOKING_SELECT} WHERE b.status != 'expired' AND ${scope} LIMIT 300`).bind(iso(new Date())).all()).results);
});

route('GET', '/api/admin/slots', TRAINER, async ({ env }) => {
  return json((await env.DB.prepare(`SELECT s.*, (SELECT u.name FROM bookings b JOIN users u ON u.id=b.user_id
      WHERE b.slot_id=s.id AND b.status IN ${ACTIVE} LIMIT 1) AS booked_by
    FROM slots s WHERE s.starts_at > ? ORDER BY s.starts_at LIMIT 500`).bind(iso(new Date())).all()).results);
});

route('POST', '/api/admin/slots', TRAINER, async ({ env, body }) => {
  const starts = Array.isArray(body.starts) ? body.starts : [];
  const dur = Math.max(15, Math.min(240, Number(body.duration_min) || 60));
  if (!starts.length || starts.length > 500) return fail(400, 'Nebyly zadány žádné termíny.');
  const now = new Date();
  const stmts = [];
  const seen = new Set();
  for (const s of starts) {
    const d = new Date(s);
    if (isNaN(d) || d <= now || seen.has(d.getTime())) continue;
    seen.add(d.getTime());
    stmts.push(env.DB.prepare(`INSERT INTO slots (starts_at, ends_at) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM slots WHERE starts_at = ?1)`)
      .bind(d.toISOString(), new Date(d.getTime() + dur * 60000).toISOString()));
  }
  let added = 0;
  if (stmts.length) for (const r of await env.DB.batch(stmts)) added += r.meta.changes || 0;
  return json({ added });
});

route('DELETE', '/api/admin/slots/(\\d+)', TRAINER, async ({ env, params }) => {
  const id = Number(params[0]);
  if (await env.DB.prepare(`SELECT 1 AS x FROM bookings WHERE slot_id=? AND status IN ${ACTIVE}`).bind(id).first())
    return fail(400, 'Tento termín je rezervovaný, nejdřív zrušte rezervaci.');
  await env.DB.prepare('DELETE FROM slots WHERE id = ?').bind(id).run();
  return json({ ok: true });
});

route('GET', '/api/admin/services', TRAINER, async ({ env }) =>
  json((await env.DB.prepare('SELECT * FROM services ORDER BY active DESC, price_cents').all()).results));

route('POST', '/api/admin/services', TRAINER, async ({ env, body }) => {
  const { id, name, description, duration_min, price_cents, active } = body;
  const price = Math.round(Number(price_cents)), dur = Math.round(Number(duration_min) || 60);
  if (!String(name || '').trim() || !(price >= 50)) return fail(400, 'Název a cena (alespoň 0,50) jsou povinné.');
  if (price > 100000000) return fail(400, 'Cena je příliš vysoká.');
  if (!(dur >= 5 && dur <= 600)) return fail(400, 'Délka musí být 5 až 600 minut.');
  const vals = [String(name).trim().slice(0, 100), String(description || '').slice(0, 500), dur, price, active === false ? 0 : 1];
  if (id) await env.DB.prepare('UPDATE services SET name=?, description=?, duration_min=?, price_cents=?, active=? WHERE id=?').bind(...vals, Number(id)).run();
  else await env.DB.prepare('INSERT INTO services (name, description, duration_min, price_cents, active) VALUES (?,?,?,?,?)').bind(...vals).run();
  return json({ ok: true });
});

// ---------- chat (text only, one thread per client) ----------
const MSG_MAX = 2000;
const thread = async (env, clientId) => (await env.DB.prepare(
  'SELECT * FROM (SELECT id, sender, body, created_at, read_at FROM messages WHERE client_id = ? ORDER BY id DESC LIMIT 300) ORDER BY id').bind(clientId).all()).results;
async function sendMessage(env, clientId, sender, body) {
  const text = String(body.body || '').trim();
  if (!text) return fail(400, 'Napište zprávu.');
  if (text.length > MSG_MAX) return fail(400, `Zpráva může mít nejvýše ${MSG_MAX} znaků.`);
  // simple flood protection: at most 60 messages per hour from one side of a conversation
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE client_id = ? AND sender = ? AND created_at > datetime('now', '-1 hour')").bind(clientId, sender).first();
  if (recent.n >= 60) return fail(429, 'Příliš mnoho zpráv. Zkuste to prosím později.');
  await env.DB.prepare('INSERT INTO messages (client_id, sender, body) VALUES (?, ?, ?)').bind(clientId, sender, text).run();
  return json({ ok: true, messages: await thread(env, clientId) });
}
const markRead = (env, clientId, from) => env.DB.prepare("UPDATE messages SET read_at = datetime('now') WHERE client_id = ? AND sender = ? AND read_at IS NULL").bind(clientId, from).run();

route('GET', '/api/chat/unread', AUTH, async ({ env, user }) => {
  const r = user.role === 'trainer'
    ? await env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE sender = 'client' AND read_at IS NULL").first()
    : await env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE client_id = ? AND sender = 'trainer' AND read_at IS NULL").bind(user.id).first();
  return json({ unread: r.n });
});
route('GET', '/api/chat', AUTH, async ({ env, user }) => {
  if (user.role !== 'client') return fail(400, 'Jen pro klienty.');
  await markRead(env, user.id, 'trainer');
  return json({ messages: await thread(env, user.id) });
});
route('POST', '/api/chat', AUTH, async ({ env, user, body }) => {
  if (user.role !== 'client') return fail(400, 'Jen pro klienty.');
  return sendMessage(env, user.id, 'client', body);
});
// Without a search: the 100 most recent conversations. With a search (?q=): matching clients, so a new chat can be started.
route('GET', '/api/admin/chats', TRAINER, async ({ env, url }) => {
  const { q, like } = search(url);
  const cols = `u.id, u.name, u.email, u.health_consent_at,
      (SELECT body FROM messages m WHERE m.client_id = u.id ORDER BY m.id DESC LIMIT 1) AS last_body,
      (SELECT sender FROM messages m WHERE m.client_id = u.id ORDER BY m.id DESC LIMIT 1) AS last_sender,
      (SELECT created_at FROM messages m WHERE m.client_id = u.id ORDER BY m.id DESC LIMIT 1) AS last_at,
      (SELECT COUNT(*) FROM messages m WHERE m.client_id = u.id AND m.sender = 'client' AND m.read_at IS NULL) AS unread`;
  const rows = q
    ? await env.DB.prepare(`SELECT ${cols} FROM users u WHERE u.role = 'client' AND (u.name LIKE ?1 ESCAPE '\\' OR u.email LIKE ?1 ESCAPE '\\')
        ORDER BY u.name LIMIT ${LIST_MAX}`).bind(like).all()
    : await env.DB.prepare(`WITH t AS (SELECT client_id, MAX(id) AS last_id FROM messages GROUP BY client_id ORDER BY last_id DESC LIMIT ${LIST_MAX})
        SELECT ${cols} FROM t JOIN users u ON u.id = t.client_id ORDER BY t.last_id DESC`).all();
  return json(rows.results);
});
route('GET', '/api/admin/chats/(\\d+)', TRAINER, async ({ env, params }) => {
  const c = await env.DB.prepare("SELECT id, name, email, health_consent_at FROM users WHERE id = ? AND role = 'client'").bind(Number(params[0])).first();
  if (!c) return fail(404, 'Klient nenalezen');
  await markRead(env, c.id, 'client');
  return json({ client: c, messages: await thread(env, c.id) });
});
route('POST', '/api/admin/chats/(\\d+)', TRAINER, async ({ env, params, body }) => {
  const c = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'client'").bind(Number(params[0])).first();
  if (!c) return fail(404, 'Klient nenalezen');
  return sendMessage(env, c.id, 'trainer', body);
});

// lists for the trainer are capped; ?q= searches name and e-mail on the server
const LIST_MAX = 100;
function search(url) {
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 100);
  return { q, like: `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%` };
}
route('GET', '/api/admin/clients', TRAINER, async ({ env, url }) => {
  const { q, like } = search(url);
  const where = `u.role='client'${q ? " AND (u.name LIKE ?2 ESCAPE '\\' OR u.email LIKE ?2 ESCAPE '\\')" : ''}`;
  const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM users u WHERE ${where.replaceAll('?2', '?1')}`).bind(...(q ? [like] : [])).first()).n;
  const rows = (await env.DB.prepare(`SELECT u.id, u.name, u.email, u.phone, u.created_at, u.health_consent_at,
      (SELECT COUNT(*) FROM bookings b WHERE b.user_id=u.id AND b.status='confirmed') AS sessions,
      (SELECT COUNT(*) FROM bookings b JOIN slots s ON s.id=b.slot_id WHERE b.user_id=u.id AND b.status='confirmed' AND s.ends_at <= ?1) AS done,
      (SELECT COUNT(*) FROM bookings b JOIN slots s ON s.id=b.slot_id WHERE b.user_id=u.id AND b.status='confirmed' AND s.ends_at > ?1) AS upcoming,
      COALESCE((SELECT SUM(b.amount_cents) FROM bookings b WHERE b.user_id=u.id AND b.status='confirmed'), 0) AS charged_cents,
      COALESCE((SELECT SUM(p.amount_cents) FROM payments p WHERE p.client_id=u.id), 0) AS paid_cents,
      (SELECT updated_at FROM plans p WHERE p.user_id=u.id) AS plan_updated,
      -- last activity: latest of sign-up, last login and last booked training (logins last at most 30 days)
      MAX(u.created_at, COALESCE(u.last_login_at, ''),
          COALESCE((SELECT MAX(replace(substr(s.starts_at, 1, 19), 'T', ' ')) FROM bookings b JOIN slots s ON s.id = b.slot_id WHERE b.user_id = u.id), ''),
          COALESCE((SELECT MAX(m.created_at) FROM messages m WHERE m.client_id = u.id AND m.sender = 'client'), '')) AS last_active
    FROM users u WHERE ${where} ORDER BY u.name LIMIT ${LIST_MAX}`).bind(...[new Date().toISOString(), ...(q ? [like] : [])]).all()).results;
  return json(rows, 200, { 'x-total-count': String(total) });
});

// clients with no login, training or message for 3 years (GDPR storage limitation), at most 100 at a time
route('GET', '/api/admin/clients/inactive', TRAINER, async ({ env }) => {
  const d = new Date(); d.setFullYear(d.getFullYear() - 3);
  const cut = d.toISOString().slice(0, 19).replace('T', ' '), cutIso = d.toISOString();
  return json((await env.DB.prepare(`SELECT u.id, u.name, u.email,
      MAX(u.created_at, COALESCE(u.last_login_at, ''),
          COALESCE((SELECT MAX(replace(substr(s.starts_at, 1, 19), 'T', ' ')) FROM bookings b JOIN slots s ON s.id = b.slot_id WHERE b.user_id = u.id), ''),
          COALESCE((SELECT MAX(m.created_at) FROM messages m WHERE m.client_id = u.id AND m.sender = 'client'), '')) AS last_active
    FROM users u WHERE u.role = 'client' AND u.created_at < ?1 AND COALESCE(u.last_login_at, '') < ?1
      AND NOT EXISTS (SELECT 1 FROM bookings b JOIN slots s ON s.id = b.slot_id WHERE b.user_id = u.id AND s.starts_at >= ?2)
      AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.client_id = u.id AND m.sender = 'client' AND m.created_at >= ?1)
    ORDER BY u.name LIMIT ${LIST_MAX}`).bind(cut, cutIso).all()).results);
});

// ---------- balance: what a client has had and owes (trainer only) ----------
async function balanceOf(env, clientId) {
  const now = new Date().toISOString();
  const sessions = (await env.DB.prepare(`SELECT b.id, b.status, b.amount_cents, s.starts_at, s.ends_at, sv.name AS service
    FROM bookings b JOIN slots s ON s.id = b.slot_id JOIN services sv ON sv.id = b.service_id
    WHERE b.user_id = ? AND b.status = 'confirmed' ORDER BY s.starts_at DESC`).bind(clientId).all()).results
    .map((x) => ({ ...x, done: x.ends_at <= now }));
  const payments = (await env.DB.prepare('SELECT id, amount_cents, note, created_at FROM payments WHERE client_id = ? ORDER BY id DESC').bind(clientId).all()).results;
  const charged = sessions.reduce((a, x) => a + x.amount_cents, 0), paid = payments.reduce((a, x) => a + x.amount_cents, 0);
  return { sessions, payments, done: sessions.filter((x) => x.done).length, upcoming: sessions.filter((x) => !x.done).length,
    charged_cents: charged, paid_cents: paid, balance_cents: charged - paid };
}
const clientRow = (env, id) => env.DB.prepare("SELECT id, name, email FROM users WHERE id = ? AND role = 'client'").bind(Number(id)).first();
route('GET', '/api/admin/clients/(\\d+)/balance', TRAINER, async ({ env, params }) => {
  const c = await clientRow(env, params[0]);
  return c ? json({ client: c, ...(await balanceOf(env, c.id)) }) : fail(404, 'Klient nenalezen');
});
route('POST', '/api/admin/clients/(\\d+)/payments', TRAINER, async ({ env, params, body }) => {
  const c = await clientRow(env, params[0]);
  if (!c) return fail(404, 'Klient nenalezen');
  const cents = Math.round(Number(body.amount) * 100);
  if (!Number.isFinite(cents) || cents <= 0 || cents > 100000000) return fail(400, 'Zadejte platnou částku.');
  await env.DB.prepare('INSERT INTO payments (client_id, amount_cents, note) VALUES (?, ?, ?)').bind(c.id, cents, String(body.note || '').trim().slice(0, 200) || null).run();
  return json({ ok: true, ...(await balanceOf(env, c.id)) });
});
route('DELETE', '/api/admin/payments/(\\d+)', TRAINER, async ({ env, params }) => {
  const p = await env.DB.prepare('SELECT client_id FROM payments WHERE id = ?').bind(Number(params[0])).first();
  if (!p) return fail(404, 'Platba nenalezena');
  await env.DB.prepare('DELETE FROM payments WHERE id = ?').bind(Number(params[0])).run();
  return json({ ok: true, ...(await balanceOf(env, p.client_id)) });
});

route('GET', '/api/admin/clients/(\\d+)/plan', TRAINER, async ({ env, params }) => {
  const u = await env.DB.prepare("SELECT id, name, email, health_consent_at FROM users WHERE id = ? AND role='client'").bind(Number(params[0])).first();
  if (!u) return fail(404, 'Klient nenalezen');
  const p = await env.DB.prepare('SELECT data, updated_at FROM plans WHERE user_id = ?').bind(u.id).first();
  return json({ client: u, plan: p ? JSON.parse(p.data) : null, updated_at: p ? p.updated_at : null });
});

route('PUT', '/api/admin/clients/(\\d+)/plan', TRAINER, async ({ env, params, body: p }) => {
  const u = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role='client'").bind(Number(params[0])).first();
  if (!u) return fail(404, 'Klient nenalezen');
  const clean = {
    title: String(p.title || 'Training plan').slice(0, 120),
    goal: String(p.goal || '').slice(0, 300),
    notes: String(p.notes || '').slice(0, 3000),
    days: (Array.isArray(p.days) ? p.days : []).filter((d) => d && typeof d === 'object').slice(0, 14).map((d) => ({
      name: String(d.name || '').slice(0, 80),
      exercises: (Array.isArray(d.exercises) ? d.exercises : []).filter((e) => e && typeof e === 'object').slice(0, 30).map((e) => ({
        name: String(e.name || '').slice(0, 100), sets: String(e.sets || '').slice(0, 20), reps: String(e.reps || '').slice(0, 20),
        weight: String(e.weight || '').slice(0, 30), rest: String(e.rest || '').slice(0, 20), notes: String(e.notes || '').slice(0, 300),
      })).filter((e) => e.name),
    })),
  };
  await env.DB.prepare(`INSERT INTO plans (user_id, data, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at`).bind(u.id, JSON.stringify(clean)).run();
  return json({ ok: true });
});

// ---------- static files (embedded at build time) ----------
const binaryCache = new Map();
function serveAsset(pathname) {
  const key = pathname === '/' ? '/index.html' : pathname;
  const a = ASSETS[key];
  if (!a) return null;
  const headers = {
    'content-type': a.type,
    'cache-control': key === '/index.html' || key === '/sw.js' ? 'no-cache' : 'public, max-age=300',
  };
  if (a.text !== undefined) return new Response(a.text, { headers });
  if (!binaryCache.has(key)) binaryCache.set(key, Uint8Array.from(atob(a.b64), (c) => c.charCodeAt(0)));
  return new Response(binaryCache.get(key), { headers });
}

// Only our own files may run or load: blocks injected scripts, framing (clickjacking) and data leaks to other sites.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; " +
  "connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
function secure(res) {
  const h = new Headers(res.headers);
  h.set('Content-Security-Policy', CSP);
  h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

// reads the request body but stops (returns null) as soon as it is bigger than max bytes
async function readBody(request, max) {
  if (!request.body) return '';
  const reader = request.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size); let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return new TextDecoder().decode(all);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/healthz') return secure(new Response('ok'));
      if (!url.pathname.startsWith('/api/')) {
        const asset = request.method === 'GET' || request.method === 'HEAD' ? serveAsset(url.pathname) : null;
        return secure(asset || new Response('Not found', { status: 404 }));
      }
      let raw = '';
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        // CSRF protection: a changing request must come from this site
        const origin = request.headers.get('origin');
        if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site') return secure(fail(403, 'Neplatný požadavek.'));
        // only JSON is accepted (HTML forms on other sites can't send it)
        const type = request.headers.get('content-type');
        if (type && !/^application\/json\b/i.test(type)) return secure(fail(415, 'Neplatný požadavek.'));
        // the real size is checked, not just the declared one
        raw = await readBody(request, 64 * 1024);
        if (raw === null) return secure(fail(413, 'Požadavek je příliš velký.'));
      }
      await ensureInit(env);
      for (const r of routes) {
        const m = url.pathname.match(r.re);
        if (!m || r.method !== request.method) continue;
        const user = await currentUser(env, request);
        if (r.guard === AUTH && !user) return secure(fail(401, 'Přihlaste se prosím.'));
        if (r.guard === TRAINER && !(user && user.role === 'trainer')) return secure(fail(user ? 403 : 401, user ? 'Pouze pro trenéra.' : 'Přihlaste se prosím.'));
        let body = {};
        if (raw.trim()) {
          try { body = JSON.parse(raw); } catch { return secure(fail(400, 'Neplatný požadavek.')); }
          if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
        }
        return secure(await r.handler({ env, request, url, user, body, params: m.slice(1) }));
      }
      return secure(fail(404, 'Nenalezeno'));
    } catch (e) {
      console.error(e);
      return secure(fail(500, 'Chyba serveru. Zkuste to prosím znovu.'));
    }
  },
};
