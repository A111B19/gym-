# Návrh: session booking, schedule and workout plans

A web app for a personal trainer, for computers, tablets and phones (it can also be installed as an app).

- **Clients** sign up, book a session in a free time slot (they pay at the gym), cancel online up to 24 hours before, and see their personal workout plan.
- **The admin (trainer)** sees a day-by-day schedule of who is coming when, adds available times, writes each client's workout plan, edits session types, and can change the login email and password.

Runs on **Cloudflare Workers + D1** (free plan). The screens are in `public/`, the server in `cloudflare/worker.js`.

## Live site
https://navrh.navrh-app.workers.dev

## Run it yourself
Node.js 22.13 or newer.

    npm install
    npm start          # http://localhost:8787  (test admin: admin@local.test / changeme12345)

Or on GitHub: **Code → Codespaces → Create codespace on main**. It starts the app and opens it in a browser tab.

## Deploy your own copy
    npx wrangler login
    npx wrangler d1 create navrh            # put the printed database_id into wrangler.jsonc
    npx wrangler secret put TRAINER_EMAIL     # the admin login, created on first start
    npx wrangler secret put TRAINER_PASSWORD  # 10+ characters
    npm run cf:deploy

Settings in `wrangler.jsonc` → `vars`: `CURRENCY` (`usd`, `eur`, `czk`…) and `CANCEL_HOURS` (default 24).

## E-mail codes (confirm e-mail, forgotten password)
Off by default. While off, nobody has to confirm their e-mail and "Zapomenuté heslo?" asks people to contact the trainer.

**With Brevo (no domain needed, free plan):** create a Brevo account, verify your sender address under Senders,
create an API key (SMTP & API → API keys), then in Cloudflare → Workers & Pages → navrh → Settings → Variables and Secrets add:
- secret `BREVO_API_KEY` = the Brevo key
- text variable `EMAIL_FROM` = the verified sender address

If sending ever fails, new clients are not blocked: their account is marked as confirmed and the error is logged.

**With Cloudflare Email Service** you need your own domain added to Cloudflare and the Workers Paid plan (it sends to
any address only on the paid plan; 3,000 e-mails a month are included). Then:

    npx wrangler email sending enable yourdomain.cz

and in `wrangler.jsonc` uncomment the `send_email` binding and set `EMAIL_FROM` (for example `noreply@yourdomain.cz`), then deploy.
Accounts that exist at that moment count as already confirmed.
