const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');
const path = require('path');

const db = new DatabaseSync(process.env.DB_PATH || path.join(__dirname, 'data.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT,
  pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'client',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  duration_min INTEGER NOT NULL DEFAULT 60,
  price_cents INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot_id INTEGER NOT NULL REFERENCES slots(id) ON DELETE CASCADE,
  service_id INTEGER NOT NULL REFERENCES services(id),
  status TEXT NOT NULL DEFAULT 'pending',      -- pending | confirmed | cancelled | expired
  payment_status TEXT NOT NULL DEFAULT 'unpaid', -- unpaid | paid | refunded
  amount_cents INTEGER NOT NULL,
  stripe_session_id TEXT,
  stripe_payment_intent TEXT,
  cancelled_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS plans (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

// Seed trainer account + default services on first run
function seed() {
  const email = process.env.TRAINER_EMAIL || 'coach@coachalex.com';
  const pw = process.env.TRAINER_PASSWORD || 'changeme123';
  const exists = db.prepare("SELECT id FROM users WHERE role = 'trainer'").get();
  if (!exists) {
    db.prepare("INSERT INTO users (name, email, pass_hash, role) VALUES (?, ?, ?, 'trainer')")
      .run('Návrh', email, hashPassword(pw));
    console.log(`\n  Trainer account created: ${email} / ${pw}  (change via TRAINER_EMAIL / TRAINER_PASSWORD)\n`);
  }
  const svc = db.prepare('SELECT COUNT(*) AS n FROM services').get();
  if (svc.n === 0) {
    const ins = db.prepare('INSERT INTO services (name, description, duration_min, price_cents) VALUES (?, ?, ?, ?)');
    ins.run('1-on-1 Training', 'Full personal training session in the gym.', 60, 6000);
    ins.run('Quick Session', 'Focused 30 minute session — technique or a single body part.', 30, 3500);
    ins.run('Assessment & Plan', 'Body assessment, goals and a custom plan built for you.', 90, 9000);
  }
}
seed();

module.exports = { db, hashPassword, verifyPassword };
