// Návrh on Cloudflare Workers + D1 (free tier friendly).
// Same API as the Node/Express version (server.js), so the frontend in /public works unchanged.
import { ASSETS } from './assets.generated.js';

const enc = new TextEncoder();
const HOLD_MINUTES = 35; // unpaid bookings hold the slot this long (Stripe checkout expires at 31 min)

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
];
let ready = null;
function ensureInit(env) {
  if (!ready) {
    ready = (async () => {
      await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
      await env.DB.prepare(
        `INSERT INTO services (name, description, duration_min, price_cents)
         SELECT * FROM (
           SELECT '1-on-1 Training' AS name, 'Full personal training session in the gym.' AS description, 60 AS duration_min, 6000 AS price_cents
           UNION ALL SELECT 'Quick Session', 'Focused 30 minute session — technique or a single body part.', 30, 3500
           UNION ALL SELECT 'Assessment & Plan', 'Body assessment, goals and a custom plan built for you.', 90, 9000
         ) WHERE NOT EXISTS (SELECT 1 FROM services)`).run();
      const has = await env.DB.prepare("SELECT 1 AS x FROM users WHERE role = 'trainer'").first();
      if (!has && env.TRAINER_EMAIL && env.TRAINER_PASSWORD) {
        await env.DB.prepare("INSERT OR IGNORE INTO users (name, email, pass_hash, role) VALUES ('Návrh', ?, ?, 'trainer')")
          .bind(env.TRAINER_EMAIL, await hashPassword(env.TRAINER_PASSWORD)).run();
      }
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// ---------- Stripe (plain REST, no SDK) ----------
function flatten(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    else if (v !== undefined && v !== null) out.push([key, String(v)]);
  }
  return out;
}
async function stripe(env, method, path, params) {
  const form = params ? new URLSearchParams(flatten(params)) : null;
  const r = await fetch('https://api.stripe.com/v1' + path, {
    method,
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
    body: form || undefined,
  });
  const data = await r.json();
  if (!r.ok) throw new Error((data.error && data.error.message) || 'Stripe error');
  return data;
}
async function verifyStripeSignature(raw, header, secret) {
  const parts = Object.fromEntries(String(header || '').split(',').map((p) => p.split('=')));
  if (!parts.t || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${parts.t}.${raw}`)));
  if (sig.length !== parts.v1.length) return false;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ parts.v1.charCodeAt(i);
  return diff === 0;
}

// ---------- helpers ----------
const cfg = (env) => ({
  currency: (env.CURRENCY || 'usd').toLowerCase(),
  cancelHours: Number(env.CANCEL_HOURS || 24),
  live: !!env.STRIPE_SECRET_KEY,
  demoOk: env.DEMO_PAYMENTS === 'true',
});

async function expireStaleHolds(env) {
  const cutoff = new Date(Date.now() - HOLD_MINUTES * 60000).toISOString().replace('T', ' ').slice(0, 19);
  await env.DB.prepare(`UPDATE bookings SET status='expired', updated_at=datetime('now')
    WHERE status='pending' AND payment_status='unpaid' AND created_at < ?`).bind(cutoff).run();
}
async function markPaid(env, bookingId, sessionId, paymentIntent) {
  await env.DB.prepare(`UPDATE bookings SET status='confirmed', payment_status='paid',
      stripe_session_id=COALESCE(?, stripe_session_id), stripe_payment_intent=COALESCE(?, stripe_payment_intent), updated_at=datetime('now')
    WHERE id = ? AND payment_status != 'paid'`).bind(sessionId || null, paymentIntent || null, bookingId).run();
}
async function refundIfPaid(env, b) {
  if (b.payment_status !== 'paid') return 'unpaid';
  if (cfg(env).live && b.stripe_payment_intent) await stripe(env, 'POST', '/refunds', { payment_intent: b.stripe_payment_intent });
  return 'refunded';
}
function parseCookies(request) {
  const out = {};
  (request.headers.get('cookie') || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) { try { out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch { /* ignore */ } }
  });
  return out;
}
async function startSession(env, request, userId) {
  const token = randomToken();
  const maxAge = 30 * 24 * 3600;
  await env.DB.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256Hex(token), userId, Date.now() + maxAge * 1000).run();
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
async function currentUser(env, request) {
  const sid = parseCookies(request).sid;
  if (!sid) return null;
  return (await env.DB.prepare(`SELECT u.id, u.name, u.email, u.phone, u.role FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ?`).bind(await sha256Hex(sid), Date.now()).first()) || null;
}
const clientIp = (request) => request.headers.get('cf-connecting-ip') || 'unknown';
// Blocks an address after 10 failed logins / sign-ups in 15 minutes. Successful logins are not counted.
async function isBlocked(env, request) {
  await env.DB.prepare('DELETE FROM attempts WHERE ts < ?').bind(Date.now() - 15 * 60000).run();
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ?').bind(clientIp(request)).first();
  return row.n >= 10;
}
const recordAttempt = (env, request) =>
  env.DB.prepare('INSERT INTO attempts (ip, ts) VALUES (?, ?)').bind(clientIp(request), Date.now()).run();

const BOOKING_SELECT = `
  SELECT b.id, b.status, b.payment_status, b.amount_cents, b.cancelled_by, b.created_at,
         s.starts_at, s.ends_at, sv.name AS service_name, sv.duration_min,
         u.id AS client_id, u.name AS client_name, u.email AS client_email, u.phone AS client_phone
  FROM bookings b JOIN slots s ON s.id = b.slot_id JOIN services sv ON sv.id = b.service_id JOIN users u ON u.id = b.user_id`;

const ACTIVE = `('pending','confirmed')`;

// ---------- route handlers ----------
const routes = [];
const route = (method, pattern, guard, handler) => routes.push({ method, re: new RegExp(`^${pattern}$`), guard, handler });
const AUTH = 'auth', TRAINER = 'trainer';

route('GET', '/api/config', null, async ({ env }) => { const c = cfg(env); return json({ stripe: c.live, currency: c.currency, cancelHours: c.cancelHours }); });

route('POST', '/api/register', null, async ({ env, request, body }) => {
  if (await isBlocked(env, request)) return fail(429, 'Too many attempts. Try again in a few minutes.');
  await recordAttempt(env, request);
  const { name, email, password, phone } = body;
  if (!name || !email || !password) return fail(400, 'Name, email and password are required.');
  if (String(password).length < 8) return fail(400, 'Password must be at least 8 characters.');
  if (!/^\S+@\S+\.\S+$/.test(email)) return fail(400, 'Enter a valid email.');
  if (await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(String(email).trim()).first())
    return fail(409, 'An account with that email already exists.');
  const r = await env.DB.prepare('INSERT INTO users (name, email, phone, pass_hash) VALUES (?, ?, ?, ?)')
    .bind(String(name).trim(), String(email).trim(), phone || null, await hashPassword(String(password))).run();
  const cookie = await startSession(env, request, r.meta.last_row_id);
  return json({ ok: true }, 200, { 'set-cookie': cookie });
});

route('POST', '/api/login', null, async ({ env, request, body }) => {
  if (await isBlocked(env, request)) return fail(429, 'Too many attempts. Try again in a few minutes.');
  const u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(String(body.email || '').trim()).first();
  if (!u || !(await verifyPassword(String(body.password || ''), u.pass_hash))) {
    await recordAttempt(env, request);
    return fail(401, 'Wrong email or password.');
  }
  const cookie = await startSession(env, request, u.id);
  return json({ ok: true, role: u.role }, 200, { 'set-cookie': cookie });
});

route('POST', '/api/logout', null, async ({ env, request }) => {
  const sid = parseCookies(request).sid;
  if (sid) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(await sha256Hex(sid)).run();
  return json({ ok: true }, 200, { 'set-cookie': 'sid=; Path=/; Max-Age=0' });
});

route('GET', '/api/me', null, async ({ user }) => json({ user }));

route('POST', '/api/me/password', AUTH, async ({ env, request, user, body }) => {
  const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  if (!(await verifyPassword(String(body.current || ''), u.pass_hash))) return fail(400, 'Your current password is not correct.');
  const min = user.role === 'trainer' ? 10 : 8;
  if (String(body.next || '').length < min) return fail(400, `New password must be at least ${min} characters.`);
  const keep = await sha256Hex(parseCookies(request).sid || '');
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').bind(await hashPassword(String(body.next)), user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').bind(user.id, keep),
  ]);
  return json({ ok: true });
});

route('GET', '/api/services', null, async ({ env }) =>
  json((await env.DB.prepare('SELECT * FROM services WHERE active = 1 ORDER BY price_cents').all()).results));

route('GET', '/api/slots/open', null, async ({ env }) => {
  await expireStaleHolds(env);
  const rows = await env.DB.prepare(`SELECT s.* FROM slots s WHERE s.starts_at > ? AND NOT EXISTS (
      SELECT 1 FROM bookings b WHERE b.slot_id = s.id AND b.status IN ${ACTIVE}) ORDER BY s.starts_at LIMIT 300`).bind(iso(new Date())).all();
  return json(rows.results);
});

route('POST', '/api/bookings', AUTH, async ({ env, request, user, body }) => {
  const c = cfg(env);
  if (!c.live && !c.demoOk) return fail(503, 'Online payments are not set up yet. Please try again later.');
  await expireStaleHolds(env);
  const slotId = Number(body.slot_id), serviceId = Number(body.service_id);
  const slot = await env.DB.prepare('SELECT * FROM slots WHERE id = ?').bind(slotId).first();
  const service = await env.DB.prepare('SELECT * FROM services WHERE id = ? AND active = 1').bind(serviceId).first();
  if (!slot || !service) return fail(400, 'Pick a valid time and session type.');
  if (new Date(slot.starts_at) <= new Date()) return fail(400, 'That time has already passed.');

  let bookingId;
  try {
    const r = await env.DB.prepare('INSERT INTO bookings (user_id, slot_id, service_id, amount_cents) VALUES (?, ?, ?, ?)')
      .bind(user.id, slotId, serviceId, service.price_cents).run();
    bookingId = r.meta.last_row_id;
  } catch (e) {
    if (/UNIQUE/i.test(String(e.message))) return fail(409, 'Sorry, that slot was just taken.');
    throw e;
  }
  if (!c.live) return json({ url: `/#/pay/${bookingId}` }); // demo checkout

  try {
    const origin = new URL(request.url).origin;
    const session = await stripe(env, 'POST', '/checkout/sessions', {
      mode: 'payment',
      customer_email: user.email,
      line_items: [{ quantity: 1, price_data: { currency: c.currency, unit_amount: service.price_cents,
        product_data: { name: service.name, description: new Date(slot.starts_at).toUTCString() } } }],
      metadata: { booking_id: bookingId },
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      success_url: `${origin}/api/stripe/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/#/book?cancelled=1`,
    });
    await env.DB.prepare('UPDATE bookings SET stripe_session_id = ? WHERE id = ?').bind(session.id, bookingId).run();
    return json({ url: session.url });
  } catch (e) {
    await env.DB.prepare("UPDATE bookings SET status='expired' WHERE id = ?").bind(bookingId).run();
    throw e;
  }
});

route('GET', '/api/stripe/success', null, async ({ env, url }) => {
  if (!cfg(env).live) return Response.redirect(url.origin + '/', 302);
  const s = await stripe(env, 'GET', `/checkout/sessions/${encodeURIComponent(url.searchParams.get('session_id') || '')}`);
  if (s.payment_status === 'paid') await markPaid(env, Number(s.metadata.booking_id), s.id, s.payment_intent);
  return Response.redirect(url.origin + '/#/bookings?paid=1', 302);
});

route('POST', '/api/stripe/webhook', null, async ({ env, request }) => {
  if (!cfg(env).live) return new Response(null, { status: 400 });
  const raw = await request.text();
  if (env.STRIPE_WEBHOOK_SECRET && !(await verifyStripeSignature(raw, request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET)))
    return new Response('Bad signature', { status: 400 });
  const event = JSON.parse(raw);
  if (event.type === 'checkout.session.completed' && event.data.object.payment_status === 'paid') {
    const s = event.data.object;
    await markPaid(env, Number(s.metadata.booking_id), s.id, s.payment_intent);
  }
  return json({ received: true });
}, true);

route('POST', '/api/bookings/(\\d+)/demo-pay', AUTH, async ({ env, user, params }) => {
  const c = cfg(env);
  if (c.live) return fail(400, 'Demo payments are disabled when Stripe is configured.');
  if (!c.demoOk) return fail(503, 'Online payments are not set up yet.');
  const b = await env.DB.prepare('SELECT * FROM bookings WHERE id = ? AND user_id = ?').bind(Number(params[0]), user.id).first();
  if (!b || b.status !== 'pending') return fail(400, 'This booking can no longer be paid.');
  await markPaid(env, b.id, 'demo', null);
  return json({ ok: true });
});

route('GET', '/api/bookings/(\\d+)', AUTH, async ({ env, user, params }) => {
  const b = await env.DB.prepare(`${BOOKING_SELECT} WHERE b.id = ? AND (b.user_id = ? OR ? = 'trainer')`)
    .bind(Number(params[0]), user.id, user.role).first();
  return b ? json(b) : fail(404, 'Not found');
});

route('GET', '/api/my/bookings', AUTH, async ({ env, user }) => {
  await expireStaleHolds(env);
  return json((await env.DB.prepare(`${BOOKING_SELECT} WHERE b.user_id = ? AND b.status != 'expired' ORDER BY s.starts_at DESC`).bind(user.id).all()).results);
});

route('POST', '/api/bookings/(\\d+)/cancel', AUTH, async ({ env, user, params }) => {
  const isTrainer = user.role === 'trainer';
  const b = await env.DB.prepare('SELECT b.*, s.starts_at FROM bookings b JOIN slots s ON s.id = b.slot_id WHERE b.id = ?').bind(Number(params[0])).first();
  if (!b || (!isTrainer && b.user_id !== user.id)) return fail(404, 'Booking not found.');
  if (!['pending', 'confirmed'].includes(b.status)) return fail(400, 'Booking is already cancelled.');
  const hoursLeft = (new Date(b.starts_at) - new Date()) / 3600000;
  const hours = cfg(env).cancelHours;
  if (!isTrainer && b.payment_status === 'paid' && hoursLeft < hours)
    return fail(400, `Online cancellation closes ${hours}h before the session. Please message your coach.`);
  const pay = await refundIfPaid(env, b);
  await env.DB.prepare(`UPDATE bookings SET status='cancelled', payment_status=?, cancelled_by=?, updated_at=datetime('now') WHERE id = ?`)
    .bind(pay, isTrainer ? 'trainer' : 'client', b.id).run();
  return json({ ok: true, refunded: pay === 'refunded' });
});

route('GET', '/api/my/plan', AUTH, async ({ env, user }) => {
  const p = await env.DB.prepare('SELECT data, updated_at FROM plans WHERE user_id = ?').bind(user.id).first();
  return json(p ? { ...JSON.parse(p.data), updated_at: p.updated_at } : null);
});

// ----- trainer -----
route('GET', '/api/admin/overview', TRAINER, async ({ env }) => {
  await expireStaleHolds(env);
  const t = iso(new Date());
  const one = async (sql, ...args) => (await env.DB.prepare(sql).bind(...args).first()).n;
  return json({
    upcoming: await one(`SELECT COUNT(*) n FROM bookings b JOIN slots s ON s.id=b.slot_id WHERE b.status='confirmed' AND s.starts_at > ?`, t),
    clients: await one(`SELECT COUNT(*) n FROM users WHERE role='client'`),
    openSlots: await one(`SELECT COUNT(*) n FROM slots s WHERE s.starts_at > ? AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id=s.id AND b.status IN ${ACTIVE})`, t),
    revenue30: await one(`SELECT COALESCE(SUM(amount_cents),0) n FROM bookings WHERE payment_status='paid' AND created_at > datetime('now','-30 days')`),
  });
});

route('GET', '/api/admin/bookings', TRAINER, async ({ env, url }) => {
  await expireStaleHolds(env);
  const scope = url.searchParams.get('scope') === 'past' ? 's.starts_at <= ? ORDER BY s.starts_at DESC' : 's.starts_at > ? ORDER BY s.starts_at';
  return json((await env.DB.prepare(`${BOOKING_SELECT} WHERE b.status != 'expired' AND ${scope} LIMIT 300`).bind(iso(new Date())).all()).results);
});

route('GET', '/api/admin/slots', TRAINER, async ({ env }) => {
  await expireStaleHolds(env);
  return json((await env.DB.prepare(`SELECT s.*, (SELECT u.name FROM bookings b JOIN users u ON u.id=b.user_id
      WHERE b.slot_id=s.id AND b.status IN ${ACTIVE} LIMIT 1) AS booked_by
    FROM slots s WHERE s.starts_at > ? ORDER BY s.starts_at LIMIT 500`).bind(iso(new Date())).all()).results);
});

route('POST', '/api/admin/slots', TRAINER, async ({ env, body }) => {
  const starts = Array.isArray(body.starts) ? body.starts : [];
  const dur = Math.max(15, Math.min(240, Number(body.duration_min) || 60));
  if (!starts.length || starts.length > 500) return fail(400, 'No times given.');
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
    return fail(400, 'This slot is booked — cancel the booking first.');
  await env.DB.prepare('DELETE FROM slots WHERE id = ?').bind(id).run();
  return json({ ok: true });
});

route('GET', '/api/admin/services', TRAINER, async ({ env }) =>
  json((await env.DB.prepare('SELECT * FROM services ORDER BY active DESC, price_cents').all()).results));

route('POST', '/api/admin/services', TRAINER, async ({ env, body }) => {
  const { id, name, description, duration_min, price_cents, active } = body;
  if (!name || !(Number(price_cents) >= 50)) return fail(400, 'Name and a price of at least 0.50 are required.');
  const vals = [String(name), description || '', Number(duration_min) || 60, Math.round(Number(price_cents)), active === false ? 0 : 1];
  if (id) await env.DB.prepare('UPDATE services SET name=?, description=?, duration_min=?, price_cents=?, active=? WHERE id=?').bind(...vals, Number(id)).run();
  else await env.DB.prepare('INSERT INTO services (name, description, duration_min, price_cents, active) VALUES (?,?,?,?,?)').bind(...vals).run();
  return json({ ok: true });
});

route('GET', '/api/admin/clients', TRAINER, async ({ env }) =>
  json((await env.DB.prepare(`SELECT u.id, u.name, u.email, u.phone, u.created_at,
      (SELECT COUNT(*) FROM bookings b WHERE b.user_id=u.id AND b.status='confirmed') AS sessions,
      (SELECT updated_at FROM plans p WHERE p.user_id=u.id) AS plan_updated
    FROM users u WHERE u.role='client' ORDER BY u.name`).all()).results));

route('GET', '/api/admin/clients/(\\d+)/plan', TRAINER, async ({ env, params }) => {
  const u = await env.DB.prepare("SELECT id, name, email FROM users WHERE id = ? AND role='client'").bind(Number(params[0])).first();
  if (!u) return fail(404, 'Client not found');
  const p = await env.DB.prepare('SELECT data, updated_at FROM plans WHERE user_id = ?').bind(u.id).first();
  return json({ client: u, plan: p ? JSON.parse(p.data) : null, updated_at: p ? p.updated_at : null });
});

route('PUT', '/api/admin/clients/(\\d+)/plan', TRAINER, async ({ env, params, body: p }) => {
  const u = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role='client'").bind(Number(params[0])).first();
  if (!u) return fail(404, 'Client not found');
  const clean = {
    title: String(p.title || 'Training plan').slice(0, 120),
    goal: String(p.goal || '').slice(0, 300),
    notes: String(p.notes || '').slice(0, 3000),
    days: (Array.isArray(p.days) ? p.days : []).slice(0, 14).map((d) => ({
      name: String(d.name || '').slice(0, 80),
      exercises: (Array.isArray(d.exercises) ? d.exercises : []).slice(0, 30).map((e) => ({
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

function secure(res) {
  const h = new Headers(res.headers);
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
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
      await ensureInit(env);
      for (const r of routes) {
        const m = url.pathname.match(r.re);
        if (!m || r.method !== request.method) continue;
        const user = await currentUser(env, request);
        if (r.guard === AUTH && !user) return secure(fail(401, 'Please log in.'));
        if (r.guard === TRAINER && !(user && user.role === 'trainer')) return secure(fail(user ? 403 : 401, user ? 'Trainer only.' : 'Please log in.'));
        const hasBody = request.method === 'POST' || request.method === 'PUT';
        const body = hasBody && !url.pathname.endsWith('/webhook') ? await request.json().catch(() => ({})) : {};
        return secure(await r.handler({ env, request, url, user, body, params: m.slice(1) }));
      }
      return secure(fail(404, 'Not found'));
    } catch (e) {
      console.error(e);
      return secure(fail(500, 'Server error. Please try again.'));
    }
  },
};
