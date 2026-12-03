# Návrh — booking, payments & workout plans

One web app for computers, tablets and phones (installable as an app from the browser).

## Try it in the browser (no install)
On GitHub: **Code → Codespaces → Create codespace on main**. After a minute the app starts and opens in a browser tab.
Trainer login for this test: `coach@coachalex.com` / `changeme123`. Fake payments, nothing is charged.

## Run on your computer
Requires Node.js 22.13 or newer (https://nodejs.org).

    npm install
    cp .env.example .env    # set trainer email/password and Stripe keys
    npm start               # open http://localhost:3000

## Publish it online (so anyone can open it)
The app needs a host that runs Node.js **and keeps a disk** (the database is one file).

### Option A — Render (easiest)
1. Put this folder in a GitHub repository.
2. On https://render.com → **New + → Blueprint** → choose the repo. `render.yaml` sets everything up.
3. Fill in the values it asks for: TRAINER_EMAIL, TRAINER_PASSWORD (10+ chars), STRIPE_SECRET_KEY.
4. After the first deploy you get an address like `https://navrh.onrender.com`. Add your own domain under **Settings → Custom domains**.

### Option B — Railway / Fly.io / any Docker host
Use the included `Dockerfile`. Mount a volume at `/data` and set the same environment variables.

### Stripe
- Get keys at https://dashboard.stripe.com/apikeys (use `sk_test_…` first, then `sk_live_…`).
- Optional webhook: endpoint `https://YOUR-ADDRESS/api/stripe/webhook`, event `checkout.session.completed`,
  then put its signing secret in STRIPE_WEBHOOK_SECRET. Payments are also verified on redirect, so it works without it.
- In production the app refuses to start without a Stripe key (so nobody can book with fake payments).
  For a test deployment you can set `DEMO_PAYMENTS=true`.

### Settings (environment variables)
| Name | What it does |
|---|---|
| TRAINER_EMAIL / TRAINER_PASSWORD | Trainer login, created on first start |
| STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET | Real payments |
| CURRENCY | `czk`, `eur`, `usd`… |
| CANCEL_HOURS | Free-cancellation window (default 24) |
| DB_PATH | Where the database file lives (must be on a persistent disk) |
| BASE_URL | Public address; detected automatically on Render/Railway |

## Free hosting on Cloudflare (Workers + D1)
The `cloudflare/` folder is the same app for Cloudflare Workers with a D1 database, which fits Cloudflare's free plan.
The frontend (`public/`) is shared with the Node version.

    npm install
    npm run cf:dev          # run locally on http://localhost:8787 (needs --var secrets, see below)
    npx wrangler d1 create navrh      # once; put the printed database_id into wrangler.jsonc
    npx wrangler secret put TRAINER_EMAIL
    npx wrangler secret put TRAINER_PASSWORD     # 10+ characters
    npx wrangler secret put STRIPE_SECRET_KEY    # real payments (use sk_test_ first)
    npm run cf:deploy

Without a Stripe key, set the variable `DEMO_PAYMENTS=true` for a test site with a fake checkout (never for real clients).
Local test run: `npx wrangler dev --var TRAINER_EMAIL:me@x.com TRAINER_PASSWORD:longpassword123 DEMO_PAYMENTS:true`.

## Install as an app
Phone: open the site → Share → **Add to Home Screen** (iPhone) or menu → **Install app** (Android).
Computer (Chrome/Edge): install icon in the address bar.

The backend is a JSON API under `/api/*`, ready to be reused by a future native phone app
(that app will need a token-based login added; the web app uses a cookie).
