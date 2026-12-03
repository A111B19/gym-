require('./env');
const express = require('express');
const crypto = require('crypto');
const path = require('path');

const PROD = process.env.NODE_ENV === 'production';
// Safety checks before going live
if (PROD && (!process.env.TRAINER_PASSWORD || process.env.TRAINER_PASSWORD.length < 10)) {
  console.error('\n  Set TRAINER_PASSWORD (at least 10 characters) before running in production.\n');
  process.exit(1);
}
if (PROD && !process.env.STRIPE_SECRET_KEY && process.env.DEMO_PAYMENTS !== 'true') {
  console.error('\n  No STRIPE_SECRET_KEY set. Add your Stripe key, or set DEMO_PAYMENTS=true to run with fake payments (testing only).\n');
  process.exit(1);
}

const { db, hashPassword, verifyPassword } = require('./db');

const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || process.env.RENDER_EXTERNAL_URL ||
  (process.env.RAILWAY_PUBLIC_DOMAIN && `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`) || `http://localhost:${PORT}`).replace(/\/$/, '');
const CURRENCY = (process.env.CURRENCY || 'usd').toLowerCase();
const CANCEL_HOURS = Number(process.env.CANCEL_HOURS || 24); // clients can cancel (with refund) up to this many hours before
const HOLD_MINUTES = 35; // unpaid bookings hold the slot for this long (Stripe checkout expires at 31 min)

const stripe = process.env.STRIPE_SECRET_KEY ? require('stripe')(process.env.STRIPE_SECRET_KEY) : null;
if (!stripe) console.log('  Stripe key not set — running in DEMO payment mode (no real charges).');

const app = express();
app.set('trust proxy', 1); // hosting platforms sit behind a proxy (needed for correct IPs / https)
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (BASE_URL.startsWith('https')) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  next();
});
app.get('/healthz', (req, res) => res.send('ok'));

// Simple in-memory limit for login/register attempts: 10 per 15 minutes per IP
const attempts = new Map();
function rateLimit(req, res, next) {
  const now = Date.now(), key = req.ip;
  const a = (attempts.get(key) || []).filter((t) => now - t < 15 * 60000);
  if (a.length >= 10) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  a.push(now); attempts.set(key, a);
  if (attempts.size > 5000) attempts.clear();
  next();
}

// ---------- Stripe webhook (needs raw body, so it is registered before express.json) ----------
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  if (!stripe) return res.sendStatus(400);
  let event;
  try {
    event = process.env.STRIPE_WEBHOOK_SECRET
      ? stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET)
      : JSON.parse(req.body.toString());
  } catch (e) {
    return res.status(400).send(`Webhook error: ${e.message}`);
  }
  if (event.type === 'checkout.session.completed') {
    const s = event.data.object;
    if (s.payment_status === 'paid') markPaid(Number(s.metadata.booking_id), s.id, s.payment_intent);
  }
  res.json({ received: true });
});

app.use(express.json());

// ---------- helpers ----------
const now = () => new Date();
const iso = (d) => new Date(d).toISOString();

function expireStaleHolds() {
  const cutoff = new Date(Date.now() - HOLD_MINUTES * 60000).toISOString().replace('T', ' ').slice(0, 19);
  db.prepare(`UPDATE bookings SET status='expired', updated_at=datetime('now')
              WHERE status='pending' AND payment_status='unpaid' AND created_at < ?`).run(cutoff);
}

function markPaid(bookingId, sessionId, paymentIntent) {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  if (!b || b.payment_status === 'paid') return b;
  db.prepare(`UPDATE bookings SET status='confirmed', payment_status='paid', stripe_session_id=COALESCE(?, stripe_session_id),
              stripe_payment_intent=COALESCE(?, stripe_payment_intent), updated_at=datetime('now') WHERE id = ?`)
    .run(sessionId || null, paymentIntent || null, bookingId);
  return db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
}

async function refundIfPaid(b) {
  if (b.payment_status !== 'paid') return 'unpaid';
  if (stripe && b.stripe_payment_intent) {
    await stripe.refunds.create({ payment_intent: b.stripe_payment_intent });
  }
  return 'refunded';
}

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const maxAge = 30 * 24 * 3600;
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, Date.now() + maxAge * 1000);
  const secure = BASE_URL.startsWith('https') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}

app.use((req, res, next) => {
  const sid = parseCookies(req).sid;
  if (sid) {
    const row = db.prepare(`SELECT u.id, u.name, u.email, u.phone, u.role FROM sessions s JOIN users u ON u.id = s.user_id
                            WHERE s.token = ? AND s.expires_at > ?`).get(sid, Date.now());
    if (row) req.user = row;
  }
  next();
});

const auth = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Please log in.' }));
const trainer = (req, res, next) =>
  req.user && req.user.role === 'trainer' ? next() : res.status(403).json({ error: 'Trainer only.' });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const bookingSelect = `
  SELECT b.id, b.status, b.payment_status, b.amount_cents, b.cancelled_by, b.created_at,
         s.starts_at, s.ends_at, sv.name AS service_name, sv.duration_min,
         u.id AS client_id, u.name AS client_name, u.email AS client_email, u.phone AS client_phone
  FROM bookings b JOIN slots s ON s.id = b.slot_id JOIN services sv ON sv.id = b.service_id JOIN users u ON u.id = b.user_id`;

// ---------- auth ----------
app.get('/api/config', (req, res) =>
  res.json({ stripe: !!stripe, currency: CURRENCY, cancelHours: CANCEL_HOURS }));

app.post('/api/register', rateLimit, (req, res) => {
  const { name, email, password, phone } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required.' });
  if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email.' });
  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email))
    return res.status(409).json({ error: 'An account with that email already exists.' });
  const r = db.prepare('INSERT INTO users (name, email, phone, pass_hash) VALUES (?, ?, ?, ?)')
    .run(String(name).trim(), String(email).trim(), phone || null, hashPassword(String(password)));
  startSession(res, Number(r.lastInsertRowid));
  res.json({ ok: true });
});

app.post('/api/login', rateLimit, (req, res) => {
  const { email, password } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim());
  if (!u || !verifyPassword(String(password || ''), u.pass_hash))
    return res.status(401).json({ error: 'Wrong email or password.' });
  startSession(res, u.id);
  res.json({ ok: true, role: u.role });
});

app.post('/api/logout', (req, res) => {
  const sid = parseCookies(req).sid;
  if (sid) db.prepare('DELETE FROM sessions WHERE token = ?').run(sid);
  res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => res.json({ user: req.user || null }));

app.post('/api/me/password', auth, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const { current, next } = req.body || {};
  if (!verifyPassword(String(current || ''), u.pass_hash)) return res.status(400).json({ error: 'Your current password is not correct.' });
  const min = req.user.role === 'trainer' ? 10 : 8;
  if (String(next || '').length < min) return res.status(400).json({ error: `New password must be at least ${min} characters.` });
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(String(next)), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(u.id, parseCookies(req).sid || '');
  res.json({ ok: true });
});

// ---------- public: services & open slots ----------
app.get('/api/services', (req, res) =>
  res.json(db.prepare('SELECT * FROM services WHERE active = 1 ORDER BY price_cents').all()));

app.get('/api/slots/open', (req, res) => {
  expireStaleHolds();
  const rows = db.prepare(`
    SELECT s.* FROM slots s
    WHERE s.starts_at > ? AND NOT EXISTS (
      SELECT 1 FROM bookings b WHERE b.slot_id = s.id AND b.status IN ('pending','confirmed'))
    ORDER BY s.starts_at LIMIT 300`).all(iso(now()));
  res.json(rows);
});

// ---------- client: bookings ----------
app.post('/api/bookings', auth, wrap(async (req, res) => {
  expireStaleHolds();
  const slotId = Number(req.body.slot_id), serviceId = Number(req.body.service_id);
  const slot = db.prepare('SELECT * FROM slots WHERE id = ?').get(slotId);
  const service = db.prepare('SELECT * FROM services WHERE id = ? AND active = 1').get(serviceId);
  if (!slot || !service) return res.status(400).json({ error: 'Pick a valid time and session type.' });
  if (new Date(slot.starts_at) <= now()) return res.status(400).json({ error: 'That time has already passed.' });

  let bookingId;
  db.exec('BEGIN IMMEDIATE');
  try {
    const taken = db.prepare(`SELECT 1 FROM bookings WHERE slot_id = ? AND status IN ('pending','confirmed')`).get(slotId);
    if (taken) { db.exec('ROLLBACK'); return res.status(409).json({ error: 'Sorry, that slot was just taken.' }); }
    bookingId = Number(db.prepare('INSERT INTO bookings (user_id, slot_id, service_id, amount_cents) VALUES (?, ?, ?, ?)')
      .run(req.user.id, slotId, serviceId, service.price_cents).lastInsertRowid);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }

  if (!stripe) return res.json({ url: `/#/pay/${bookingId}` }); // demo checkout

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: req.user.email,
      line_items: [{
        quantity: 1,
        price_data: {
          currency: CURRENCY,
          unit_amount: service.price_cents,
          product_data: { name: service.name, description: new Date(slot.starts_at).toUTCString() },
        },
      }],
      metadata: { booking_id: String(bookingId) },
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60, // Stripe minimum is 30 min
      success_url: `${BASE_URL}/api/stripe/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${BASE_URL}/#/book?cancelled=1`,
    });
    db.prepare('UPDATE bookings SET stripe_session_id = ? WHERE id = ?').run(session.id, bookingId);
    res.json({ url: session.url });
  } catch (e) {
    db.prepare("UPDATE bookings SET status='expired' WHERE id = ?").run(bookingId);
    throw e;
  }
}));

// Stripe redirects here after payment; we verify with Stripe directly (works even without webhooks)
app.get('/api/stripe/success', wrap(async (req, res) => {
  if (!stripe) return res.redirect('/');
  const s = await stripe.checkout.sessions.retrieve(String(req.query.session_id));
  if (s.payment_status === 'paid') markPaid(Number(s.metadata.booking_id), s.id, s.payment_intent);
  res.redirect('/#/bookings?paid=1');
}));

// Demo-mode payment (only when Stripe isn't configured)
app.post('/api/bookings/:id/demo-pay', auth, (req, res) => {
  if (stripe) return res.status(400).json({ error: 'Demo payments are disabled when Stripe is configured.' });
  const b = db.prepare('SELECT * FROM bookings WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!b || b.status !== 'pending') return res.status(400).json({ error: 'This booking can no longer be paid.' });
  markPaid(b.id, 'demo', null);
  res.json({ ok: true });
});

app.get('/api/bookings/:id', auth, (req, res) => {
  const b = db.prepare(`${bookingSelect} WHERE b.id = ? AND (b.user_id = ? OR ? = 'trainer')`)
    .get(Number(req.params.id), req.user.id, req.user.role);
  if (!b) return res.status(404).json({ error: 'Not found' });
  res.json(b);
});

app.get('/api/my/bookings', auth, (req, res) => {
  expireStaleHolds();
  res.json(db.prepare(`${bookingSelect} WHERE b.user_id = ? AND b.status != 'expired' ORDER BY s.starts_at DESC`).all(req.user.id));
});

app.post('/api/bookings/:id/cancel', auth, wrap(async (req, res) => {
  const isTrainer = req.user.role === 'trainer';
  const b = db.prepare(`SELECT b.*, s.starts_at FROM bookings b JOIN slots s ON s.id = b.slot_id WHERE b.id = ?`).get(Number(req.params.id));
  if (!b || (!isTrainer && b.user_id !== req.user.id)) return res.status(404).json({ error: 'Booking not found.' });
  if (!['pending', 'confirmed'].includes(b.status)) return res.status(400).json({ error: 'Booking is already cancelled.' });
  const hoursLeft = (new Date(b.starts_at) - now()) / 3600000;
  if (!isTrainer && b.payment_status === 'paid' && hoursLeft < CANCEL_HOURS)
    return res.status(400).json({ error: `Online cancellation closes ${CANCEL_HOURS}h before the session. Please message your coach.` });

  const pay = await refundIfPaid(b);
  db.prepare(`UPDATE bookings SET status='cancelled', payment_status=?, cancelled_by=?, updated_at=datetime('now') WHERE id = ?`)
    .run(pay, isTrainer ? 'trainer' : 'client', b.id);
  res.json({ ok: true, refunded: pay === 'refunded' });
}));

app.get('/api/my/plan', auth, (req, res) => {
  const p = db.prepare('SELECT data, updated_at FROM plans WHERE user_id = ?').get(req.user.id);
  res.json(p ? { ...JSON.parse(p.data), updated_at: p.updated_at } : null);
});

// ---------- trainer ----------
app.get('/api/admin/overview', trainer, (req, res) => {
  expireStaleHolds();
  const t = iso(now());
  res.json({
    upcoming: db.prepare(`SELECT COUNT(*) n FROM bookings b JOIN slots s ON s.id=b.slot_id WHERE b.status='confirmed' AND s.starts_at > ?`).get(t).n,
    clients: db.prepare(`SELECT COUNT(*) n FROM users WHERE role='client'`).get().n,
    openSlots: db.prepare(`SELECT COUNT(*) n FROM slots s WHERE s.starts_at > ? AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id=s.id AND b.status IN ('pending','confirmed'))`).get(t).n,
    revenue30: db.prepare(`SELECT COALESCE(SUM(amount_cents),0) n FROM bookings WHERE payment_status='paid' AND created_at > datetime('now','-30 days')`).get().n,
  });
});

app.get('/api/admin/bookings', trainer, (req, res) => {
  expireStaleHolds();
  const scope = req.query.scope === 'past' ? `s.starts_at <= ? ORDER BY s.starts_at DESC` : `s.starts_at > ? ORDER BY s.starts_at`;
  res.json(db.prepare(`${bookingSelect} WHERE b.status != 'expired' AND ${scope} LIMIT 300`).all(iso(now())));
});

app.get('/api/admin/slots', trainer, (req, res) => {
  expireStaleHolds();
  res.json(db.prepare(`
    SELECT s.*, (SELECT u.name FROM bookings b JOIN users u ON u.id=b.user_id
                 WHERE b.slot_id=s.id AND b.status IN ('pending','confirmed') LIMIT 1) AS booked_by
    FROM slots s WHERE s.starts_at > ? ORDER BY s.starts_at LIMIT 500`).all(iso(now())));
});

// body: { starts: [ISO, ...], duration_min }
app.post('/api/admin/slots', trainer, (req, res) => {
  const starts = Array.isArray(req.body.starts) ? req.body.starts : [];
  const dur = Math.max(15, Math.min(240, Number(req.body.duration_min) || 60));
  if (!starts.length || starts.length > 500) return res.status(400).json({ error: 'No times given.' });
  const ins = db.prepare('INSERT INTO slots (starts_at, ends_at) VALUES (?, ?)');
  const dup = db.prepare('SELECT 1 FROM slots WHERE starts_at = ?');
  let added = 0;
  for (const s of starts) {
    const d = new Date(s);
    if (isNaN(d) || d <= now()) continue;
    if (dup.get(d.toISOString())) continue;
    ins.run(d.toISOString(), new Date(d.getTime() + dur * 60000).toISOString());
    added++;
  }
  res.json({ added });
});

app.delete('/api/admin/slots/:id', trainer, (req, res) => {
  const busy = db.prepare(`SELECT 1 FROM bookings WHERE slot_id=? AND status IN ('pending','confirmed')`).get(Number(req.params.id));
  if (busy) return res.status(400).json({ error: 'This slot is booked — cancel the booking first.' });
  db.prepare('DELETE FROM slots WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.get('/api/admin/services', trainer, (req, res) => res.json(db.prepare('SELECT * FROM services ORDER BY active DESC, price_cents').all()));
app.post('/api/admin/services', trainer, (req, res) => {
  const { id, name, description, duration_min, price_cents, active } = req.body;
  if (!name || !(Number(price_cents) >= 50)) return res.status(400).json({ error: 'Name and a price of at least 0.50 are required.' });
  const vals = [String(name), description || '', Number(duration_min) || 60, Math.round(Number(price_cents)), active === false ? 0 : 1];
  if (id) db.prepare('UPDATE services SET name=?, description=?, duration_min=?, price_cents=?, active=? WHERE id=?').run(...vals, Number(id));
  else db.prepare('INSERT INTO services (name, description, duration_min, price_cents, active) VALUES (?,?,?,?,?)').run(...vals);
  res.json({ ok: true });
});

app.get('/api/admin/clients', trainer, (req, res) => {
  res.json(db.prepare(`
    SELECT u.id, u.name, u.email, u.phone, u.created_at,
      (SELECT COUNT(*) FROM bookings b WHERE b.user_id=u.id AND b.status='confirmed') AS sessions,
      (SELECT updated_at FROM plans p WHERE p.user_id=u.id) AS plan_updated
    FROM users u WHERE u.role='client' ORDER BY u.name`).all());
});

app.get('/api/admin/clients/:id/plan', trainer, (req, res) => {
  const u = db.prepare("SELECT id, name, email FROM users WHERE id = ? AND role='client'").get(Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'Client not found' });
  const p = db.prepare('SELECT data, updated_at FROM plans WHERE user_id = ?').get(u.id);
  res.json({ client: u, plan: p ? JSON.parse(p.data) : null, updated_at: p && p.updated_at });
});

app.put('/api/admin/clients/:id/plan', trainer, (req, res) => {
  const u = db.prepare("SELECT id FROM users WHERE id = ? AND role='client'").get(Number(req.params.id));
  if (!u) return res.status(404).json({ error: 'Client not found' });
  const p = req.body || {};
  const clean = {
    title: String(p.title || 'Training plan').slice(0, 120),
    goal: String(p.goal || '').slice(0, 300),
    notes: String(p.notes || '').slice(0, 3000),
    days: (Array.isArray(p.days) ? p.days : []).slice(0, 14).map((d) => ({
      name: String(d.name || '').slice(0, 80),
      exercises: (Array.isArray(d.exercises) ? d.exercises : []).slice(0, 30).map((e) => ({
        name: String(e.name || '').slice(0, 100),
        sets: String(e.sets || '').slice(0, 20),
        reps: String(e.reps || '').slice(0, 20),
        weight: String(e.weight || '').slice(0, 30),
        rest: String(e.rest || '').slice(0, 20),
        notes: String(e.notes || '').slice(0, 300),
      })).filter((e) => e.name),
    })),
  };
  db.prepare(`INSERT INTO plans (user_id, data, updated_at) VALUES (?, ?, datetime('now'))
              ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at`)
    .run(u.id, JSON.stringify(clean));
  res.json({ ok: true });
});

// ---------- static + errors ----------
app.use(express.static(path.join(__dirname, 'public')));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Server error' });
});

app.listen(PORT, () => console.log(`  Návrh running at ${BASE_URL}`));
