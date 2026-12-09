// ---------- tiny helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let ME = null;
let CONFIG = { currency: 'czk', cancelHours: 24 };

async function api(url, opts = {}) {
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || 'Něco se nepovedlo'); e.blocked = !!data.blocked; throw e; }
  return data;
}
// GET a trainer list; returns [rows, total] (the server sends at most 100 rows)
async function apiList(url) {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Něco se nepovedlo');
  return [data, Number(res.headers.get('x-total-count') || data.length)];
}
const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(t._h); t._h = setTimeout(() => (t.hidden = true), 3500);
}
const money = (c) => new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: CONFIG.currency.toUpperCase(), minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(c / 100);
const fmtDay = (d) => new Date(d).toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtTime = (d) => new Date(d).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
const fmtFull = (d) => `${fmtDay(d)} · ${fmtTime(d)}`;
const plural = (n, one, few, many) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);
const fmtDate = (d) => new Date(d).toLocaleDateString('cs-CZ');
const statusBadge = (b) => {
  if (b.status === 'cancelled') return `<span class="badge bad">Zrušeno${b.cancelled_by === 'trainer' ? ' trenérem' : ''}</span>`;
  if (new Date(b.ends_at) < new Date()) return `<span class="badge">Proběhlo</span>`;
  return `<span class="badge ok">Rezervováno</span>`;
};
function onSubmit(form, fn) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form); const err = $('.error', form);
    if (err) err.textContent = '';
    btn && (btn.disabled = true);
    try { await fn(Object.fromEntries(new FormData(form))); }
    catch (ex) { err ? (err.textContent = ex.message) : toast(ex.message, true); }
    finally { btn && (btn.disabled = false); }
  });
}

// ---------- icons ----------
const ICON_PATHS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 14h2M14 14h2M8 17h2"/>',
  ticket: '<path d="M3 7a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4z"/><path d="M14 6v12" stroke-dasharray="2 2"/>',
  dumbbell: '<path d="M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .6 3.5 2.3 3.5 5.2"/>',
  tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  cart: '<path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L20 8H6.2"/><circle cx="9" cy="20" r="1.3"/><circle cx="17" cy="20" r="1.3"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
};
const icon = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[n] || ''}</svg>`;
const sectionTitle = (ic, text) => `<div class="sec-title">${icon(ic)}<span>${text}</span></div>`;
const emptyState = (ic, text, action = '') => `
  <div class="empty-state"><div class="empty-ico">${icon(ic)}</div>
    <p>${icon('info', 'sm')} ${text}</p>${action}</div>`;

// Opening hours shown on the client home screen — edit to match the gym (0 = Sunday)
const HOURS = { 0: ['08:00', '20:00'], 1: ['06:00', '22:00'], 2: ['06:00', '22:00'], 3: ['06:00', '22:00'],
  4: ['06:00', '22:00'], 5: ['06:00', '22:00'], 6: ['08:00', '20:00'] };

// ---------- bottom tab bar (mobile) ----------
function tabsFor() {
  if (!ME) return [['#/', 'home', 'Domů'], ['#/programs', 'star', 'Programy'], ['#/register', 'calendar', 'Rezervovat'], ['#/login', 'login', 'Přihlášení']];
  if (ME.role === 'trainer') return [['#/admin', 'grid', 'Přehled'], ['#/admin/schedule', 'calendar', 'Rozvrh'],
    ['#/admin/clients', 'users', 'Klienti'], ['#/admin/chat', 'chat', 'Zprávy'], ['#/admin/services', 'tag', 'Služby']];
  return [['#/home', 'home', 'Domů'], ['#/book', 'calendar', 'Rezervovat'], ['#/bookings', 'ticket', 'Termíny'], ['#/plan', 'dumbbell', 'Plán'], ['#/chat', 'chat', 'Zprávy']];
}
function renderTabbar() {
  const bar = $('#tabbar');
  const tabs = tabsFor();
  const key = tabs.map((t) => t[0]).join('|') + (ME ? ME.id : '');
  document.body.classList.toggle('authed', !!ME);
  if (bar.dataset.key !== key) {
    bar.dataset.key = key;
    bar.style.setProperty('--n', tabs.length);
    // On phones/tablets this is the floating bottom bar; on computers the same element becomes the side menu
    bar.innerHTML = `<a href="#/" class="side-brand">NÁVRH</a><span class="bubble"></span>` + tabs.map(([h, ic, t]) =>
      `<a href="${h}" class="tab-item">${icon(ic)}<span>${t}</span>${ic === 'chat' ? '<b class="tab-badge" hidden></b>' : ''}</a>`).join('') +
      (ME ? `<div class="side-foot"><span class="row-ico">${esc(ME.name.trim()[0] || '?').toUpperCase()}</span>
        <span class="row-txt"><b>${esc(ME.name)}</b><small>${ME.role === 'trainer' ? 'Správce' : 'Klient'}</small></span>
        <a href="#logout" class="side-out" title="Odhlásit se" aria-label="Odhlásit se">${icon('logout')}</a></div>` : '');
  }
  const path = (location.hash || '#/').split('?')[0];
  // longest matching prefix wins (so #/admin/clients/5 highlights "Clients")
  let idx = -1, best = 0;
  tabs.forEach(([h], i) => {
    if ((path === h || (h !== '#/' && path.startsWith(h + '/'))) && h.length > best) { idx = i; best = h.length; }
  });
  $$('.tab-item', bar).forEach((a, i) => a.classList.toggle('active', i === idx));
  const bubble = $('.bubble', bar);
  bubble.hidden = idx < 0;
  if (idx >= 0 && bar.style.getPropertyValue('--i') !== String(idx)) {
    bar.style.setProperty('--i', idx);
    bubble.classList.remove('pop'); void bubble.offsetWidth; bubble.classList.add('pop');
  }
  $('#top-out').hidden = !ME;
  $('#top-out').innerHTML = icon('logout');
  paintBadges();
}

// ---------- nav ----------
function renderNav() {
  renderTabbar();
  const links = !ME
    ? [['#/', 'Domů'], ['#/programs', 'Programy'], ['#/results', 'Výsledky'], ['#/contact', 'Kontakt'], ['#/login', 'Přihlášení']]
    : ME.role === 'trainer'
      ? [['#/admin', 'Přehled'], ['#/admin/schedule', 'Rozvrh'], ['#/admin/clients', 'Klienti a plány'], ['#/admin/chat', 'Zprávy'], ['#/admin/services', 'Služby'], ['#logout', 'Odhlásit se']]
      : [['#/home', 'Domů'], ['#/book', 'Rezervovat'], ['#/bookings', 'Moje rezervace'], ['#/plan', 'Můj plán'], ['#/chat', 'Zprávy'], ['#logout', 'Odhlásit se']];
  const cur = location.hash || '#/';
  $('#nav-links').innerHTML = links
    .map(([h, t]) => `<a href="${h}" class="${cur.split('?')[0] === h ? 'active' : ''}">${t}</a>`).join('');
  $('#nav-links').classList.remove('open');
}
$('#menu-btn').onclick = () => $('#nav-links').classList.toggle('open');
document.addEventListener('click', async (e) => {
  const a = e.target.closest('a[href="#logout"]');
  if (!a) return;
  e.preventDefault();
  await api('/api/logout', { method: 'POST' });
  ME = null; location.hash = '#/';
});

// ---------- router ----------
const routes = [
  [/^\/$/, viewHome], [/^\/programs$/, () => viewHome('programs')], [/^\/results$/, () => viewHome('results')],
  [/^\/contact$/, () => viewHome('contact')],
  [/^\/login$/, viewLogin], [/^\/register$/, viewRegister], [/^\/forgot$/, viewForgot], [/^\/verify$/, viewVerify, 'client'],
  [/^\/privacy$/, viewPrivacy], [/^\/terms$/, viewTerms], [/^\/cookies$/, viewCookies], [/^\/provozovatel$/, viewContact],
  [/^\/home$/, viewClientHome, 'client'], [/^\/book$/, viewBook, 'client'],
  [/^\/bookings$/, viewMyBookings, 'client'], [/^\/plan$/, viewMyPlan, 'client'], [/^\/chat$/, viewChat, 'client'],
  [/^\/admin\/chat$/, viewChatList, 'trainer'], [/^\/admin\/chat\/(\d+)$/, viewChatAdmin, 'trainer'],
  [/^\/admin$/, viewAdmin, 'trainer'], [/^\/admin\/schedule$/, viewSchedule, 'trainer'],
  [/^\/admin\/clients$/, viewClients, 'trainer'], [/^\/admin\/clients\/(\d+)$/, viewPlanEditor, 'trainer'], [/^\/admin\/clients\/(\d+)\/balance$/, viewBalance, 'trainer'],
  [/^\/admin\/services$/, viewServices, 'trainer'],
];
async function router() {
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(qs || '');
  renderNav();
  for (const [re, fn, role] of routes) {
    const m = path.match(re);
    if (!m) continue;
    if (role && !ME) { sessionStorage.setItem('after', location.hash); location.hash = '#/login'; return; }
    if (role === 'trainer' && ME.role !== 'trainer') { location.hash = '#/home'; return; }
    if (role === 'client' && ME.role === 'trainer') { location.hash = '#/admin'; return; }
    window.scrollTo(0, 0);
    app.onclick = null; app.oninput = null; window.onbeforeunload = null; clearTimeout(CHAT_TIMER); window.onresize = null;
    try { await fn(...m.slice(1), params); }
    catch (e) { app.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    return;
  }
  app.innerHTML = `<div class="empty"><h2>Stránka nenalezena</h2><a class="btn" href="#/">Domů</a></div>`;
}
window.addEventListener('hashchange', router);

// ---------- public pages ----------
async function viewHome(scrollTo) {
  const services = await api('/api/services');
  if (ME && typeof scrollTo !== 'string') { location.hash = ME.role === 'trainer' ? '#/admin' : '#/home'; return; }
  const bookHref = ME ? (ME.role === 'trainer' ? '#/admin' : '#/book') : '#/register';
  app.innerHTML = `
    <section class="hero">
      <h1>Vybuduj si tělo, které chceš.</h1>
      <p>Osobní tréninky a plány na míru.</p>
      <a class="btn lg" href="${bookHref}">Rezervovat trénink</a>
      <div class="stats">
        <div class="stat">120+ klientů</div><div class="stat">8 let</div><div class="stat">Chat 24/7</div>
      </div>
    </section>
    <section class="section" id="programs">
      <h2>Programy</h2>
      <div class="grid c3">${services.map((s) => `
        <div class="card"><h3>${esc(s.name)}</h3><p class="muted">${esc(s.description)}</p>
          <div class="row" style="align-items:center"><span class="price">${money(s.price_cents)}</span>
          <span class="muted" style="text-align:right">${s.duration_min} min</span></div></div>`).join('')}
      </div>
    </section>
    <section class="section" id="results">
      <h2>Výsledky</h2>
      <div class="grid c3">
        <div class="card quote">„Za 5 měsíců jsem zhubl 14 kg a jsem silnější než kdy dřív. Plán na míru to hodně zjednodušil.“<b>— Marko, klient od roku 2024</b></div>
        <div class="card quote">„První shyb v 38 letech. Můj trenér přesně ví, kdy přitlačit a kdy ubrat.“<b>— Ivana</b></div>
        <div class="card quote">„Rezervace online je jednoduchá a moje tréninky mám vždycky po ruce v aplikaci.“<b>— Luka</b></div>
      </div>
    </section>
    <section class="section" id="contact">
      <h2>Kontakt</h2>
      <div class="card"><p>Máte před rezervací otázky? Napište mi kdykoli, odpovídám do pár hodin.</p>
        <p class="muted">E-mail: coach@coachalex.com</p>
        <a class="btn" href="${bookHref}">Rezervovat trénink</a></div>
    </section>`;
  if (typeof scrollTo === 'string') $('#' + scrollTo)?.scrollIntoView({ behavior: 'smooth' });
}

function afterLogin() {
  const next = sessionStorage.getItem('after'); sessionStorage.removeItem('after');
  location.hash = next || (ME.role === 'trainer' ? '#/admin' : '#/home');
  refreshUnread();
}
function viewLogin() {
  if (ME) return afterLogin();
  app.innerHTML = `
    <div class="center-box card">
      <h2>Vítejte zpět</h2><p class="muted">Přihlaste se, rezervujte tréninky a prohlédněte si svůj plán.</p>
      <form id="f">
        <div class="field"><label>E-mail</label><input name="email" type="email" required autocomplete="email"></div>
        <div class="field"><label>Heslo</label><input name="password" type="password" required autocomplete="current-password"></div>
        <p class="error"></p>
        <button class="btn" style="width:100%" type="submit">Přihlásit se</button>
      </form>
      <p class="muted" style="text-align:center;margin-bottom:0"><a href="#/forgot" class="accent">Zapomenuté heslo?</a></p>
      <p class="muted" style="text-align:center">Jste tu poprvé? <a href="#/register" class="accent">Vytvořit účet</a></p>
    </div>`;
  onSubmit($('#f'), async (d) => { await api('/api/login', { method: 'POST', body: d }); await loadMe(); afterLogin(); });
}
let AGE_BLOCKED = false;
function viewRegister() {
  if (ME) return afterLogin();
  try { AGE_BLOCKED = AGE_BLOCKED || sessionStorage.getItem('navrh-age') === 'blocked'; } catch { /* storage blocked */ }
  if (AGE_BLOCKED) {
    app.innerHTML = `<div class="center-box card"><h2>Registrace není možná</h2>
      <p class="muted">Je nám líto, registraci teď nemůžeme dokončit. Pokud máte dotaz, ozvěte se přímo trenérovi.</p>
      <a class="btn ghost" style="width:100%" href="#/">Zpět na úvod</a></div>`;
    return;
  }
  // step 1: only the date of birth, before any other personal data
  app.innerHTML = `
    <div class="center-box card">
      <h2>Vytvořte si účet</h2><p class="muted">Nejdřív prosím zadejte své datum narození.</p>
      <form id="age">
        <div class="field"><label>Datum narození</label><input name="dob" type="date" required min="1900-01-01" max="${new Date().toISOString().slice(0, 10)}" autocomplete="bday"></div>
        <p class="error"></p>
        <button class="btn" style="width:100%" type="submit">Pokračovat</button>
      </form>
      <p class="muted" style="text-align:center">Už máte účet? <a href="#/login" class="accent">Přihlásit se</a></p>
    </div>`;
  onSubmit($('#age'), async ({ dob }) => {
    try { await api('/api/age-check', { method: 'POST', body: { dob } }); }
    catch (ex) {
      if (!ex.blocked) throw ex;
      AGE_BLOCKED = true; try { sessionStorage.setItem('navrh-age', 'blocked'); } catch { /* ignore */ }
      return viewRegister();
    }
    registerDetails(dob);
  });
}
// step 2: the rest of the sign-up form, shown only after the age check passed
function registerDetails(dob) {
  app.innerHTML = `
    <div class="center-box card">
      <h2>Vytvořte si účet</h2><p class="muted">Zabere to 30 sekund. Potom si vyberete termín.</p>
      <form id="f">
        <div class="field"><label>Celé jméno</label><input name="name" required maxlength="100" autocomplete="name"></div>
        <div class="field"><label>E-mail</label><input name="email" type="email" required autocomplete="email"></div>
        <div class="field"><label>Telefon (nepovinné)</label><input name="phone" type="tel" maxlength="40" autocomplete="tel"></div>
        <div class="field"><label>Heslo (min. 8 znaků)</label><input name="password" type="password" minlength="8" maxlength="200" required autocomplete="new-password"></div>
        <label class="check"><input type="checkbox" name="accept" required>
          <span>Souhlasím s <a href="#/terms" target="_blank" rel="noopener">obchodními podmínkami</a> a beru na vědomí <a href="#/privacy" target="_blank" rel="noopener">zásady ochrany osobních údajů</a>.</span></label>
        <p class="error"></p>
        <button class="btn" style="width:100%" type="submit">Vytvořit účet</button>
      </form>
      <p class="muted" style="text-align:center">Už máte účet? <a href="#/login" class="accent">Přihlásit se</a></p>
    </div>`;
  onSubmit($('#f'), async (d) => {
    try { await api('/api/register', { method: 'POST', body: { ...d, dob } }); }
    catch (ex) { if (ex.blocked) { AGE_BLOCKED = true; try { sessionStorage.setItem('navrh-age', 'blocked'); } catch { /* ignore */ } return viewRegister(); } throw ex; }
    await loadMe();
    if (needsVerify()) location.hash = '#/verify'; else afterLogin();
  });
}

function passwordCard() {
  return `${sectionTitle('shield', 'Účet')}
    <div class="grid c2">
      <form class="card" id="em"><h3 style="margin-bottom:12px">Přihlašovací e-mail</h3>
        <div class="field"><label>E-mail</label><input name="email" type="email" required autocomplete="email" value="${esc(ME.email)}"></div>
        <div class="field"><label>Současné heslo</label><input name="current" type="password" required autocomplete="current-password"></div>
        <p class="error"></p><button class="btn sm" type="submit">Změnit e-mail</button></form>
      <form class="card" id="pw"><h3 style="margin-bottom:12px">Změna hesla</h3>
        <div class="field"><label>Současné heslo</label><input name="current" type="password" required autocomplete="current-password"></div>
        <div class="field"><label>Nové heslo</label><input name="next" type="password" minlength="8" required autocomplete="new-password"></div>
        <p class="error"></p><button class="btn sm" type="submit">Změnit heslo</button></form>
    </div>
    ${ME.role === 'client' ? `<div class="card section" id="health"><h3 style="margin-bottom:8px">Údaje o zdraví</h3>
      <p class="muted">Pokud chcete trenérovi sdělit informace o svém zdraví (např. zranění, omezení nebo těhotenství), aby s nimi mohl počítat v cvičebním plánu,
      potřebuje k tomu váš výslovný souhlas. Souhlas je dobrovolný, bez něj vám plán sestaví také, jen do něj nebude zapisovat údaje o zdraví.
      Souhlas můžete kdykoli odvolat; trenér pak údaje o zdraví z plánu odstraní.</p>
      <div id="health-state"></div></div>` : ''}
    ${ME.role === 'client' ? `<form class="card section" id="del"><h3 style="margin-bottom:8px">Vaše data</h3>
      <p class="muted">Podle GDPR si můžete stáhnout všechny své údaje nebo smazat účet. Smazání je nevratné a odstraní i vaše rezervace, cvičební plán a zprávy. <a href="#/privacy" class="accent">Ochrana osobních údajů</a></p>
      <button type="button" class="btn ghost sm" id="export">Stáhnout moje data</button>
      <div class="field" style="margin-top:16px;max-width:360px"><label>Heslo pro potvrzení smazání</label><input name="current" type="password" required autocomplete="current-password"></div>
      <p class="error"></p><button class="btn danger sm" type="submit">Smazat účet</button></form>` : ''}`;
}
function bindPasswordCard() {
  const pw = $('#pw'), em = $('#em');
  if (pw) onSubmit(pw, async (d) => {
    await api('/api/me/password', { method: 'POST', body: d }); pw.reset(); toast('Heslo bylo změněno.');
    if (ME?.weak_pw) { ME.weak_pw = 0; $('.weak-banner')?.remove(); }
  });
  if (em) onSubmit(em, async (d) => {
    await api('/api/me/email', { method: 'POST', body: d }); await loadMe(); $('[name=current]', em).value = '';
    if (needsVerify()) { toast('E-mail byl změněn. Potvrďte ho kódem, který jsme vám poslali.'); location.hash = '#/verify'; } else toast('E-mail byl změněn.');
  });
  const hs = $('#health-state');
  const drawHealth = () => {
    if (!hs) return;
    hs.innerHTML = ME.health_consent_at
      ? `<p>Souhlas: <span class="badge ok">udělen ${fmtDate(ME.health_consent_at.replace(' ', 'T') + 'Z')}</span></p>
         <button type="button" class="btn ghost sm" id="health-off">Odvolat souhlas</button>`
      : `<label class="check"><input type="checkbox" id="health-check">
           <span>Souhlasím, aby trenér zpracovával údaje o mém zdraví, které mu sám sdělím, za účelem sestavení bezpečného tréninku a cvičebního plánu (čl. 9 odst. 2 písm. a GDPR).</span></label>
         <button type="button" class="btn sm" id="health-on" disabled>Udělit souhlas</button>`;
    const chk = $('#health-check'), on = $('#health-on'), off = $('#health-off');
    if (chk) chk.onchange = () => { on.disabled = !chk.checked; };
    const set = async (consent) => {
      try {
        const r = await api('/api/me/health-consent', { method: 'POST', body: { consent } });
        ME.health_consent_at = r.health_consent_at; drawHealth();
        toast(consent ? 'Souhlas byl udělen.' : 'Souhlas byl odvolán.');
      } catch (ex) { toast(ex.message, true); }
    };
    if (on) on.onclick = () => set(true);
    if (off) off.onclick = () => { if (confirm('Odvolat souhlas se zpracováním údajů o zdraví?')) set(false); };
  };
  drawHealth();
  const ex = $('#export'), del = $('#del');
  if (ex) ex.onclick = async () => {
    const res = await fetch('/api/me/export');
    if (!res.ok) { toast('Stažení se nepovedlo.', true); return; }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a'); a.href = url; a.download = 'navrh-moje-data.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  if (del) onSubmit(del, async (d) => {
    if (!confirm('Opravdu smazat účet? Tento krok nejde vrátit.')) return;
    await api('/api/me/delete', { method: 'POST', body: d });
    ME = null; location.hash = '#/'; toast('Účet byl smazán.');
  });
}

// ---------- e-mail confirmation and forgotten password ----------
const needsVerify = () => !!(CONFIG?.emailEnabled && ME && ME.role === 'client' && !ME.email_verified_at);
const codeField = '<div class="field"><label>Kód z e-mailu</label><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required placeholder="6 číslic" class="code-input"></div>';
function viewVerify() {
  if (!needsVerify()) { location.hash = '#/home'; return; }
  app.innerHTML = `
    <div class="center-box card">
      <h2>Potvrďte svůj e-mail</h2>
      <p class="muted">Na <b>${esc(ME.email)}</b> jsme poslali 6místný kód. Platí 15 minut. Pokud nepřišel, podívejte se i do spamu.</p>
      <form id="f">${codeField}<p class="error"></p>
        <button class="btn" style="width:100%" type="submit">Potvrdit</button></form>
      <p class="muted" style="text-align:center;margin-bottom:0">
        <button type="button" class="link-btn" id="resend">Poslat nový kód</button> · <a href="#/home" class="accent">Změnit e-mail v části Účet</a></p>
    </div>`;
  onSubmit($('#f'), async (d) => {
    await api('/api/email/verify', { method: 'POST', body: d });
    await loadMe(); toast('E-mail je potvrzený. Děkujeme!'); afterLogin();
  });
  $('#resend').onclick = async () => {
    try { await api('/api/email/resend', { method: 'POST' }); toast('Poslali jsme nový kód.'); } catch (ex) { toast(ex.message, true); }
  };
}
function viewForgot() {
  if (ME) return afterLogin();
  if (!CONFIG.emailEnabled) {
    app.innerHTML = `<div class="center-box card"><h2>Zapomenuté heslo</h2>
      <p class="muted">Obnova hesla e-mailem zatím není zapnutá. Ozvěte se prosím trenérovi, heslo vám pomůže obnovit.</p>
      <a class="btn ghost" style="width:100%" href="#/login">Zpět na přihlášení</a></div>`;
    return;
  }
  // step 1: e-mail address
  app.innerHTML = `
    <div class="center-box card">
      <h2>Zapomenuté heslo</h2><p class="muted">Zadejte e-mail svého účtu. Pošleme vám kód, se kterým si nastavíte nové heslo.</p>
      <form id="f">
        <div class="field"><label>E-mail</label><input name="email" type="email" required maxlength="200" autocomplete="email"></div>
        <p class="error"></p>
        <button class="btn" style="width:100%" type="submit">Poslat kód</button>
      </form>
      <p class="muted" style="text-align:center;margin-bottom:0"><a href="#/login" class="accent">Zpět na přihlášení</a></p>
    </div>`;
  onSubmit($('#f'), async ({ email }) => { await api('/api/password/forgot', { method: 'POST', body: { email } }); resetStep(email); });
}
// step 2: code + new password
function resetStep(email) {
  app.innerHTML = `
    <div class="center-box card">
      <h2>Nové heslo</h2>
      <p class="muted">Pokud k e-mailu <b>${esc(email)}</b> existuje účet, poslali jsme na něj 6místný kód. Platí 15 minut. Podívejte se i do spamu.</p>
      <form id="f">${codeField}
        <div class="field"><label>Nové heslo (min. 8 znaků)</label><input name="password" type="password" minlength="8" maxlength="200" required autocomplete="new-password"></div>
        <p class="error"></p>
        <button class="btn" style="width:100%" type="submit">Nastavit heslo a přihlásit se</button>
      </form>
      <p class="muted" style="text-align:center;margin-bottom:0">
        <button type="button" class="link-btn" id="again">Poslat kód znovu</button> · <a href="#/login" class="accent">Zpět na přihlášení</a></p>
    </div>`;
  onSubmit($('#f'), async (d) => {
    await api('/api/password/reset', { method: 'POST', body: { ...d, email } });
    await loadMe(); toast('Heslo bylo změněno. Ostatní zařízení jsme odhlásili.'); afterLogin();
  });
  $('#again').onclick = async () => {
    try { await api('/api/password/forgot', { method: 'POST', body: { email } }); toast('Pokud účet existuje, poslali jsme nový kód.'); } catch (ex) { toast(ex.message, true); }
  };
}

// ---------- chat (text only, one conversation per client with the trainer) ----------
let CHAT_TIMER = null, UNREAD = 0;
async function refreshUnread() {
  if (!ME) { UNREAD = 0; } else { try { UNREAD = (await api('/api/chat/unread')).unread; } catch { return; } }
  paintBadges();
}
function paintBadges() { $$('.tab-badge').forEach((b) => { b.hidden = !UNREAD; b.textContent = UNREAD > 9 ? '9+' : UNREAD; }); }
const msgTime = (m) => { const d = new Date(m.created_at.replace(' ', 'T') + 'Z');
  return (d.toDateString() === new Date().toDateString() ? '' : d.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' }) + ' ') + fmtTime(d); };
// shared conversation screen; `me` is the sender value of the person looking at it
function chatScreen({ head, notice, me, load, send }) {
  app.innerHTML = `<div class="chat-wrap">${head}${notice || ''}
    <div class="card chat-box"><div class="chat-list" id="msgs"></div>
      <form class="chat-form" id="cf"><textarea name="body" rows="1" maxlength="2000" placeholder="Napište zprávu…" required></textarea>
        <button class="btn" type="submit">Odeslat</button></form></div></div>`;
  // the conversation box fills the screen down to the bottom tab bar (phones) or the window edge (computers)
  const fit = () => {
    const box = $('.chat-box'), bar = $('#tabbar'); if (!box) return;
    const barTop = bar && getComputedStyle(bar).position === 'fixed' && bar.getBoundingClientRect().top > innerHeight / 2 ? bar.getBoundingClientRect().top : innerHeight;
    const top = box.getBoundingClientRect().top + scrollY;
    box.style.height = Math.max(200, Math.min(760, barTop - top - 16)) + "px";
  };
  window.scrollTo(0, 0); fit(); window.onresize = fit;
  let lastKey = '';
  const draw = (msgs) => {
    const key = msgs.length + ':' + (msgs.at(-1)?.id || 0) + ':' + msgs.filter((m) => m.read_at).length;
    if (key === lastKey) return false; lastKey = key;
    const box = $('#msgs'); const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    box.innerHTML = msgs.length ? msgs.map((m) => `<div class="msg ${m.sender === me ? 'mine' : 'theirs'}"><p>${esc(m.body)}</p>
        <small>${msgTime(m)}${m.sender === me && m.read_at ? ' · přečteno' : ''}</small></div>`).join('')
      : '<p class="muted chat-empty">Zatím žádné zprávy. Napište první.</p>';
    if (atBottom || !box.dataset.ready) box.scrollTop = box.scrollHeight;
    box.dataset.ready = '1';
    return true;
  };
  // check every 5 s while messages are coming in, slowing down to every 20 s when nothing changes
  let delay = 5000;
  const tick = async () => {
    if (!document.hidden) { try { delay = draw(await load()) ? 5000 : Math.min(delay * 1.5, 20000); } catch { /* offline: try again later */ } }
    CHAT_TIMER = setTimeout(tick, delay);
  };
  (async () => { try { draw(await load()); refreshUnread(); } catch { /* ignore */ } CHAT_TIMER = setTimeout(tick, delay); })();
  const ta = $('#cf textarea');
  ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; };
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#cf').requestSubmit(); } };
  onSubmit($('#cf'), async (d) => {
    const r = await send(d.body); $('#cf').reset(); ta.style.height = 'auto'; delay = 5000;
    $('#msgs').dataset.ready = ''; draw(r.messages); ta.focus();
  });
}
function viewChat() {
  chatScreen({
    me: 'client',
    head: `<div class="page-head"><div><h1>Zprávy</h1><p class="muted">Napište trenérovi dotaz, omluvu nebo cokoli k tréninku.</p></div></div>`,
    notice: ME.health_consent_at ? '' : '<p class="chat-note">Informace o svém zdraví sem pište, jen pokud jste udělili souhlas v části <a href="#/home">Účet → Údaje o zdraví</a>.</p>',
    load: async () => (await api('/api/chat')).messages,
    send: (body) => api('/api/chat', { method: 'POST', body: { body } }),
  });
}
async function viewChatAdmin(id) {
  const first = await api(`/api/admin/chats/${id}`);
  const c = first.client;
  chatScreen({
    me: 'trainer',
    head: `<div class="page-head"><div><a href="#/admin/chat" class="muted">← Zprávy</a><h1>${esc(c.name)}</h1><p class="muted">${esc(c.email)} · <a class="accent" href="#/admin/clients/${c.id}">Plán cvičení</a></p></div></div>`,
    notice: c.health_consent_at ? '' : '<p class="chat-note">Klient nedal souhlas se zpracováním údajů o zdraví. Pokud vám o zdraví napíše, požádejte ho nejdřív o souhlas v aplikaci a údaje nezapisujte do plánu.</p>',
    load: async () => (await api(`/api/admin/chats/${id}`)).messages,
    send: (body) => api(`/api/admin/chats/${id}`, { method: 'POST', body: { body } }),
  });
}
async function viewChatList() {
  let list = await api('/api/admin/chats');
  app.innerHTML = `
    <div class="page-head"><div><h1>Zprávy</h1><p class="muted">Poslední konverzace, nepřečtené nahoře. Novou konverzaci začnete vyhledáním klienta.</p></div>
      <input id="q" placeholder="Hledat jméno nebo e-mail…" style="max-width:280px"></div>
    <div class="card" id="cl"></div>`;
  const draw = () => {
    const rows = [...list].sort((a, b) => (b.unread > 0) - (a.unread > 0));
    $('#cl').innerHTML = rows.length ? rows.map((c) => `
      <a class="list-item chat-row" href="#/admin/chat/${c.id}"><div><h3>${esc(c.name)}${c.unread ? ` <span class="badge warn">${c.unread} nové</span>` : ''}</h3>
        <span class="muted">${c.last_body ? (c.last_sender === 'trainer' ? 'Vy: ' : '') + esc(c.last_body.slice(0, 90)) : 'Zatím žádné zprávy'}</span></div>
        <span class="muted" style="flex:0 0 auto">${c.last_at ? msgTime({ created_at: c.last_at }) : ''}</span></a>`).join('')
      : `<div class="empty">${$('#q').value.trim() ? 'Nikoho takového jsme nenašli.' : 'Zatím žádné zprávy. Klienta najdete vyhledáním.'}</div>`;
  };
  $('#q').oninput = debounce(async (e) => {
    try { list = await api('/api/admin/chats?q=' + encodeURIComponent(e.target.value.trim())); draw(); } catch (ex) { toast(ex.message, true); }
  });
  draw();
  refreshUnread();
}

// ---------- legal pages (GDPR, terms, cookies) ----------
// Highlighted [doplňte: …] parts must be filled in by the operator before going live.
const LEGAL_DATE = '7. 12. 2026';
const FILL = (t) => `<span class="fill">[doplňte: ${t}]</span>`;
// TODO: fill in the operator's real details here, once. Every legal page, the contact page and the
// booking confirmation read them from this one place. Empty values show a yellow [doplňte: …] placeholder.
const OP = {
  name: '',      // jméno a příjmení podnikatele, nebo název firmy
  ico: '',       // IČO
  dic: '',       // DIČ, jen pokud je provozovatel plátce DPH
  address: '',   // sídlo / místo podnikání
  register: '',  // zápis v rejstříku, např. živnostenský rejstřík nebo spisová značka v obchodním rejstříku
  tradeOffice: '', // živnostenský úřad, který vydal oprávnění
  gym: '',       // adresa posilovny, kde tréninky probíhají
  email: '',     // kontaktní e-mail
  phone: '',     // kontaktní telefon
};
const opv = (key, label) => (OP[key] ? esc(OP[key]) : FILL(label));
const OPERATOR = () => `${opv('name', 'jméno a příjmení nebo název firmy')}, IČO ${opv('ico', 'IČO')}, sídlo ${opv('address', 'adresa')}, e-mail ${opv('email', 'kontaktní e-mail')}, telefon ${opv('phone', 'telefon')}`;
const legalPage = (title, body) => `<article class="legal"><h1>${title}</h1><p class="muted">Účinné od ${LEGAL_DATE}</p>${body}</article>`;

// TODO: have a lawyer review the privacy policy, terms and cookie texts before going live.
function viewPrivacy() {
  app.innerHTML = legalPage('Zásady ochrany osobních údajů', `
    <p>Vaše údaje chráníme a používáme jen k tomu, abyste si mohli rezervovat tréninky a vidět svůj cvičební plán. Níže najdete, co přesně zpracováváme a jaká máte práva podle nařízení EU 2016/679 (GDPR) a zákona č. 110/2019 Sb.</p>
    <h2>1. Kdo je správce</h2>
    <p>${OPERATOR()}.</p>
    <h2>2. Jaké údaje zpracováváme</h2>
    <ul>
      <li><b>Údaje o účtu:</b> jméno, e-mail, telefon (nepovinný) a heslo. Heslo ukládáme jen jako zabezpečený otisk (PBKDF2 se solí), samotné heslo nikdo nevidí.</li>
      <li><b>Rezervace:</b> zvolené termíny a služby, jejich historie a zrušení.</li>
      <li><b>Cvičební plán:</b> cviky, cíle a poznámky, které vám napíše trenér.</li>
      <li><b>Evidence tréninků a plateb:</b> počet vašich tréninků, jejich cena a platby, které jste trenérovi zaplatili, aby bylo možné vyúčtování. Vidíte je vy v datech ke stažení a trenér.</li>
      <li><b>Zprávy:</b> text zpráv mezi vámi a trenérem, čas odeslání a přečtení. Vidíte je jen vy a trenér.</li>
      <li><b>E-mailové kódy:</b> na váš e-mail posíláme jen jednorázové kódy pro potvrzení adresy a obnovu hesla (žádnou reklamu). Kód ukládáme jen jako zabezpečený otisk a po 15 minutách nebo po použití ho mažeme. Zaznamenáme také, kdy jste e-mail potvrdili.</li>
      <li><b>Ověření věku:</b> datum narození při registraci jen zkontrolujeme a neukládáme. Uložíme pouze datum, kdy ověření proběhlo.</li>
      <li><b>Záznamy o souhlasech:</b> kdy jste přijali obchodní podmínky a kdy jste udělili, případně odvolali souhlas se zpracováním údajů o zdraví.</li>
      <li><b>Technické údaje:</b> IP adresa při registraci a při neúspěšném přihlášení (ochrana proti hádání hesel a zneužití, mažeme ji po 15 minutách) a přihlašovací cookie.
        Při každém načtení stránky navíc IP adresu a technické údaje o požadavku (např. typ prohlížeče) zpracovává náš poskytovatel hostingu Cloudflare, aby stránku mohl doručit a chránit ji před útoky.</li>
    </ul>
    <p><b>Co je povinné:</b> jméno, e-mail, heslo a datum narození jsou nutné k vytvoření účtu a uzavření smlouvy, bez nich se zaregistrovat ani rezervovat nelze. Telefon a údaje o zdraví jsou dobrovolné.</p>
    <h2>3. Proč a na jakém právním základě</h2>
    <ul>
      <li>Vedení účtu, rezervace, cvičební plán a zprávy s trenérem: plnění smlouvy (čl. 6 odst. 1 písm. b GDPR).</li>
      <li>Zabezpečení a ochrana před zneužitím: oprávněný zájem (čl. 6 odst. 1 písm. f GDPR).</li>
      <li>Ověření, že je klientovi alespoň 18 let: oprávněný zájem uzavírat smlouvy jen se zletilými (čl. 6 odst. 1 písm. f GDPR).</li>
      <li>Zákonné povinnosti, např. účetnictví u plateb na místě: čl. 6 odst. 1 písm. c GDPR.</li>
    </ul>
    <p><b>Údaje o zdraví:</b> pokud trenérovi sdělíte informace o svém zdraví (např. zranění), zapíše je do plánu jen s vaším výslovným souhlasem (čl. 9 odst. 2 písm. a GDPR) a jen v rozsahu nutném pro bezpečný trénink. Souhlas udělíte i odvoláte v aplikaci v části Účet; po odvolání trenér údaje o zdraví z plánu odstraní.</p>
    <p>Údaje nepoužíváme k reklamě, neprodáváme je a nesledujeme vás.</p>
    <p><b>Automatizované rozhodování:</b> jediné automatické rozhodnutí je kontrola věku při registraci. Pokud ze zadaného data narození vyjde věk pod 18 let, registraci nelze dokončit. Pokud si myslíte, že jde o chybu, napište nám a posoudíme to osobně. Jinak automatizované rozhodování ani profilování nepoužíváme.</p>
    <h2>4. Jak dlouho údaje uchováváme</h2>
    <p>Po dobu existence vašeho účtu. Když účet smažete, okamžitě odstraníme účet, rezervace, cvičební plán i zprávy. Záznamy o neúspěšném přihlášení mažeme po 15 minutách. Účet, který 3 roky nepoužijete (nepřihlásíte se a nemáte žádný trénink), trenér smaže i s rezervacemi a cvičebním plánem.</p>
    <h2>5. Kdo s údaji pracuje</h2>
    <p>Údaje vidí jen trenér (provozovatel). Aplikace běží na serverech společnosti Cloudflare, Inc., která pro nás jako zpracovatel zajišťuje hosting a databázi. E-maily s kódy odesílá jako zpracovatel služba Brevo (Sendinblue SAS, Francie); dostane jen vaši e-mailovou adresu a text e-mailu. Cloudflare může údaje zpracovávat i mimo EU; předání je chráněno rámcem EU–USA pro ochranu údajů (Data Privacy Framework) a standardními smluvními doložkami. Jiným osobám údaje nepředáváme, ledaže to vyžaduje zákon.</p>
    <h2>6. Vaše práva</h2>
    <ul>
      <li><b>Přístup a přenositelnost:</b> v aplikaci v části Účet použijte „Stáhnout moje data“.</li>
      <li><b>Oprava:</b> e-mail a heslo změníte v aplikaci, ostatní opravíme na požádání.</li>
      <li><b>Výmaz:</b> v aplikaci použijte „Smazat účet“, nebo nám napište.</li>
      <li><b>Omezení zpracování, námitka</b> proti zpracování na základě oprávněného zájmu a <b>odvolání souhlasu</b>.</li>
      <li><b>Stížnost</b> u Úřadu pro ochranu osobních údajů, Pplk. Sochora 27, 170 00 Praha 7, www.uoou.cz.</li>
    </ul>
    <p>Žádosti vyřídíme bez zbytečného odkladu, nejpozději do 1 měsíce. Pište na ${opv('email', 'kontaktní e-mail')}.</p>
    <h2>7. Zabezpečení</h2>
    <p>Spojení je šifrované (HTTPS), hesla ukládáme jen jako otisk, opakované pokusy o přihlášení blokujeme, prohlížeči posíláme bezpečnostní hlavičky a ke klientským údajům má přístup jen trenér.</p>
    <h2>8. Cookies</h2>
    <p>Používáme jen nezbytné cookies: pro přihlášení a pro ochranu registrace. Podrobnosti najdete na stránce <a href="#/cookies">Cookies</a>.</p>
    <h2>9. Změny</h2>
    <p>Tyto zásady můžeme aktualizovat. O podstatných změnách vás informujeme v aplikaci nebo e-mailem.</p>`);
}

function viewTerms() { app.innerHTML = legalPage('Obchodní podmínky', termsBody()); }
const termsBody = () => `
    <h2>1. Úvodní ustanovení</h2>
    <p>Tyto podmínky upravují používání rezervační aplikace Návrh a poskytování tréninkových služeb provozovatelem: ${OPERATOR()}. Vztahy, které tyto podmínky neupravují, se řídí zákonem č. 89/2012 Sb., občanský zákoník.</p>
    <h2>2. Uživatelský účet</h2>
    <p>Účet si mohou založit jen osoby, kterým je alespoň 18 let. Při registraci proto ověřujeme datum narození; samotné datum neukládáme, zaznamenáme jen, že ověření proběhlo. Uvádějte pravdivé údaje a chraňte své heslo; za činnost na svém účtu odpovídáte. Při porušení podmínek může provozovatel účet zrušit.</p>
    <h2>3. Rezervace a cena</h2>
    <p>Rezervace (smlouva o poskytnutí tréninku) vzniká stisknutím tlačítka „Rezervovat s povinností platby“ v aplikaci. Potvrzení rezervace si můžete stáhnout v části Moje rezervace. Cena se řídí aktuálním ceníkem v aplikaci a platí se na místě v posilovně (${FILL('způsob platby, např. hotově nebo kartou')}). Ceny jsou uvedeny ${FILL('včetně DPH / provozovatel není plátcem DPH')}.</p>
    <h2>4. Zrušení a změny</h2>
    <p>Rezervaci můžete zrušit v aplikaci nejpozději 24 hodin před začátkem tréninku, později jen po dohodě s trenérem. ${FILL('pravidla při nedostavení se, např. zda se účtuje cena')}. Provozovatel může termín zrušit z vážných důvodů (např. nemoc, uzavření posilovny); zrušení uvidíte v aplikaci a nic za něj neplatíte.</p>
    <h2>5. Odstoupení od smlouvy</h2>
    <p>Jde o službu pro volný čas poskytovanou v určitém termínu, proto podle § 1837 písm. j) občanského zákoníku nelze od smlouvy uzavřené na dálku odstoupit ve 14denní lhůtě. Termín ale můžete zrušit podle bodu 4.</p>
    <h2>6. Zdraví a bezpečnost</h2>
    <p>Cvičení je na vlastní odpovědnost. Před tréninkem informujte trenéra o zdravotních potížích, zraněních nebo těhotenství; pokud si nejste jisti, poraďte se s lékařem. Cvičební plán není lékařská rada. Dodržujte pokyny trenéra a provozní řád posilovny.</p>
    <h2>7. Odpovědnost</h2>
    <p>Provozovatel neodpovídá za škody vzniklé nedodržením pokynů trenéra nebo zamlčením zdravotních údajů, ani za krátkodobou nedostupnost aplikace. Tím nejsou dotčena práva spotřebitele podle zákona.</p>
    <h2>8. Stížnosti a spory</h2>
    <p>Stížnosti posílejte na ${opv('email', 'kontaktní e-mail')}; vyřídíme je do 30 dnů. Spotřebitel se může obrátit na Českou obchodní inspekci (www.coi.cz), která zajišťuje mimosoudní řešení spotřebitelských sporů.</p>
    <h2>9. Osobní údaje</h2>
    <p>Jak chráníme vaše údaje, popisují <a href="#/privacy">Zásady ochrany osobních údajů</a>.</p>
    <h2>10. Závěrečná ustanovení</h2>
    <p>Tyto podmínky se řídí českým právem. Provozovatel je může změnit; o změně vás informuje v aplikaci a pokračováním v používání s ní souhlasíte.</p>`;

function viewContact() {
  const row = (label, value) => `<tr><th>${label}</th><td>${value}</td></tr>`;
  app.innerHTML = legalPage('Provozovatel a kontakt', `
    <p>Informace o provozovateli aplikace Návrh a poskytovateli tréninkových služeb.</p>
    <table><tbody>
      ${row('Provozovatel', opv('name', 'jméno a příjmení nebo název firmy'))}
      ${row('IČO', opv('ico', 'IČO'))}
      ${row('DIČ', opv('dic', 'DIČ, nebo uveďte, že provozovatel není plátcem DPH'))}
      ${row('Sídlo', opv('address', 'adresa sídla / místa podnikání'))}
      ${row('Zápis v rejstříku', opv('register', 'zápis v živnostenském nebo obchodním rejstříku'))}
      ${row('Místo tréninků', opv('gym', 'adresa posilovny'))}
      ${row('E-mail', opv('email', 'kontaktní e-mail'))}
      ${row('Telefon', opv('phone', 'telefon'))}
    </tbody></table>
    <h2>Dozor</h2>
    <ul>
      <li>Ochrana spotřebitele: Česká obchodní inspekce, www.coi.cz</li>
      <li>Živnostenské oprávnění: ${opv('tradeOffice', 'příslušný živnostenský úřad')}</li>
      <li>Ochrana osobních údajů: Úřad pro ochranu osobních údajů, www.uoou.cz</li>
    </ul>
    <p>Další informace najdete v <a href="#/terms">obchodních podmínkách</a> a <a href="#/privacy">zásadách ochrany osobních údajů</a>.</p>`);
}

function viewCookies() {
  app.innerHTML = legalPage('Cookies a ukládání v prohlížeči', `
    <p>Používáme jen to, co je nezbytné pro fungování aplikace. Nepoužíváme žádné analytické, reklamní ani sledovací cookies a nenačítáme nic od třetích stran. Nezbytné cookies zákon nevyžaduje schvalovat (§ 89 odst. 3 zákona č. 127/2005 Sb., o elektronických komunikacích), přesto vás o nich informujeme a vaše potvrzení si pamatujeme. Souhlas můžete kdykoli odvolat dole na této stránce.</p>
    <table>
      <thead><tr><th>Název</th><th>K čemu slouží</th><th>Jak dlouho</th><th>Druh</th></tr></thead>
      <tbody>
        <tr><td>age_block</td><td>Nastaví se jen tehdy, když registraci nelze dokončit, a zabrání jejímu opakování. Neobsahuje žádné osobní údaje.</td><td>24 hodin</td><td>Nezbytná cookie (HttpOnly, Secure)</td></tr>
        <tr><td>navrh-age</td><td>Stejný účel jako age_block, jen v rámci otevřené karty prohlížeče.</td><td>Do zavření karty</td><td>Úložiště relace prohlížeče</td></tr>
        <tr><td>sid</td><td>Udržuje vás přihlášené. Bez ní přihlášení nefunguje.</td><td>30 dní nebo do odhlášení</td><td>Nezbytná cookie (HttpOnly, Secure)</td></tr>
        <tr><td>navrh-cookies-ok</td><td>Pamatuje si, že jste zavřeli upozornění na cookies.</td><td>Dokud ji nesmažete</td><td>Místní úložiště prohlížeče</td></tr>
        <tr><td>Mezipaměť aplikace</td><td>Ukládá soubory aplikace, aby se rychleji načítala. Neobsahuje osobní údaje.</td><td>Do aktualizace aplikace</td><td>Mezipaměť prohlížeče</td></tr>
      </tbody>
    </table>
    <p>Cookies můžete kdykoli smazat v nastavení prohlížeče; tím se odhlásíte.</p>
    <h2>Váš souhlas</h2>
    <p id="cookie-status">${cookieStatus()}</p>`);
  const st = $('#cookie-status');
  st.onclick = (e) => {
    if (e.target.id === 'cookie-revoke') { try { localStorage.removeItem('navrh-cookies-ok'); } catch { /* ignore */ } st.innerHTML = cookieStatus(); cookieNotice(); }
    if (e.target.id === 'cookie-open') cookieNotice(true);
  };
}

// short notice: only strictly necessary cookies, so no consent is needed, just information
function cookieConsent() { try { return localStorage.getItem('navrh-cookies-ok'); } catch { return null; } }
function cookieNotice(force) {
  if ($('.cookie-bar')) return;
  if (!force && cookieConsent()) return;
  document.body.insertAdjacentHTML('beforeend', `<div class="cookie-bar" role="dialog" aria-label="Souhlas s cookies">
    <p><b>Souhlas s cookies</b><br>Používáme jen nezbytnou cookie pro přihlášení a uložení vaší volby. Žádné sledování ani reklama. Pokračováním v používání aplikace s tím souhlasíte. <a href="#/cookies">Podrobnosti</a></p>
    <button type="button" class="btn sm" id="cookie-ok">Souhlasím</button></div>`);
  $('#cookie-ok').onclick = () => {
    try { localStorage.setItem('navrh-cookies-ok', new Date().toISOString().slice(0, 10)); } catch { /* ignore */ }
    $('.cookie-bar').remove();
    if (/^#\/cookies/.test(location.hash)) viewCookies();
  };
}
function cookieStatus() {
  const c = cookieConsent();
  return c ? `Váš souhlas: <b>udělen</b>${/^\d{4}-/.test(c) ? ' dne ' + new Date(c).toLocaleDateString('cs-CZ') : ''}. <button type="button" class="btn ghost sm" id="cookie-revoke">Odvolat souhlas</button>`
    : `Váš souhlas: <b>zatím neudělen</b>. <button type="button" class="btn sm" id="cookie-open">Zobrazit nabídku</button>`;
}

// ---------- client ----------
function groupByDay(slots) {
  const g = new Map();
  for (const s of slots) {
    const k = new Date(s.starts_at).toDateString();
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(s);
  }
  return g;
}

// ---------- calendar (month view: tap a day, then pick a time) ----------
const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

function calendarWidget(host, slots, { selected, onPick, mark }) {
  const byDay = new Map();
  for (const s of slots) { const k = dayKey(s.starts_at); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(s); }
  const keys = [...byDay.keys()].sort();
  let sel = selected && byDay.has(selected) ? selected : keys[0] || null;
  const now = new Date();
  const minView = new Date(now.getFullYear(), now.getMonth(), 1);
  const maxView = new Date(now.getFullYear(), now.getMonth() + 6, 1);
  const anchor = sel ? new Date(sel + 'T12:00') : now;
  let view = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const todayKey = dayKey(now);
  const labels = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];

  function draw() {
    const y = view.getFullYear(), m = view.getMonth();
    const lead = (new Date(y, m, 1).getDay() + 6) % 7; // weeks start on Monday
    const days = new Date(y, m + 1, 0).getDate();
    let cells = '<span class="cal-day empty"></span>'.repeat(lead);
    for (let d = 1; d <= days; d++) {
      const k = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const list = byDay.get(k) || [];
      const cls = ['cal-day', list.length ? 'has' : 'off', k === todayKey ? 'today' : '', k === sel ? 'sel' : '', list.length && mark && mark(list) ? 'busy' : ''].filter(Boolean).join(' ');
      cells += `<button type="button" class="${cls}" data-day="${k}" ${list.length ? '' : 'disabled'}><b>${d}</b>${list.length ? `<small>${list.length}</small>` : ''}</button>`;
    }
    host.innerHTML = `
      <div class="cal-top">
        <button type="button" class="cal-nav" data-nav="-1" aria-label="Předchozí měsíc" ${view <= minView ? 'disabled' : ''}>${icon('chevron', 'flip')}</button>
        <h3>${view.toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' })}</h3>
        <button type="button" class="cal-nav" data-nav="1" aria-label="Další měsíc" ${view >= maxView ? 'disabled' : ''}>${icon('chevron')}</button>
      </div>
      <div class="cal-week">${labels.map((l) => `<span>${l}</span>`).join('')}</div>
      <div class="cal-grid">${cells}</div>
      <p class="cal-legend"><i></i> Dny s volnými termíny. Malé číslo říká, kolik jich je.</p>`;
  }
  host.onclick = (e) => {
    const n = e.target.closest('[data-nav]');
    if (n) { view = new Date(view.getFullYear(), view.getMonth() + Number(n.dataset.nav), 1); draw(); return; }
    const d = e.target.closest('[data-day]');
    if (d && !d.disabled) { sel = d.dataset.day; draw(); onPick(sel, byDay.get(sel)); }
  };
  draw();
  onPick(sel, sel ? byDay.get(sel) : []);
}

async function viewBook() {
  if (needsVerify()) {
    app.innerHTML = `<div class="center-box card"><h2>Potvrďte svůj e-mail</h2>
      <p class="muted">Než si rezervujete první trénink, potvrďte prosím e-mail ${esc(ME.email)} kódem, který jsme vám poslali.</p>
      <a class="btn" style="width:100%" href="#/verify">Zadat kód</a></div>`;
    return;
  }
  const [services, slots] = await Promise.all([api('/api/services'), api('/api/slots/open')]);
  let svc = services[0]?.id, slot = null;
  app.innerHTML = `
    <div class="page-head"><div><h1>Rezervace tréninku</h1><p class="muted">Vyberte typ tréninku, den a čas. Platí se v posilovně.</p></div></div>
    <h3>1. Typ tréninku</h3>
    <div class="grid c3" id="svcs">${services.map((s) => `
      <div class="card service-pick" data-id="${s.id}"><h3>${esc(s.name)}</h3>
        <p class="muted">${esc(s.description)}</p><span class="price">${money(s.price_cents)}</span> <span class="muted">· ${s.duration_min} min</span></div>`).join('')}
    </div>
    <h3 class="section">2. Vyberte den a potom čas</h3>
    ${slots.length ? '<div class="book-grid"><div class="card cal" id="cal"></div><div class="card times" id="times"></div></div>'
      : `<div class="card">${emptyState('calendar', 'Teď nejsou žádné volné termíny, zkuste to brzy znovu.')}</div>`}
    <div class="card section precontract" id="pc" hidden>
      <h3>3. Než rezervaci potvrdíte</h3>
      <ul>
        <li id="pc-price"></li>
        <li>Zrušení: v aplikaci zdarma nejpozději ${CONFIG.cancelHours} h před začátkem, později jen po dohodě s trenérem.</li>
        <li>Jde o službu pro volný čas v pevném termínu, proto od rezervace nelze odstoupit ve 14denní lhůtě (§ 1837 písm. j) občanského zákoníku). Termín ale můžete zrušit podle pravidel výše.</li>
        <li>Rezervací uzavíráte smlouvu s provozovatelem podle <a href="#/terms" target="_blank" rel="noopener">obchodních podmínek</a>. Potvrzení si pak stáhnete v části Moje rezervace.</li>
      </ul>
    </div>
    <div class="card sticky-bar" id="bar" hidden>
      <div id="summary"></div>
      <button class="btn" id="pay">Rezervovat s povinností platby</button>
    </div>`;
  let dayList = [];
  const drawTimes = (day, list) => {
    dayList = list || [];
    if (!slots.length) return;
    $('#times').innerHTML = dayList.length
      ? `<h3>${fmtDay(dayList[0].starts_at)}</h3><p class="muted">Volných termínů: ${dayList.length}. Klepněte na čas.</p>
         <div class="time-grid">${dayList.map((s) => `<button type="button" class="slot${s.id === slot ? ' selected' : ''}" data-id="${s.id}">${fmtTime(s.starts_at)}</button>`).join('')}</div>`
      : '<p class="muted">Klepněte na den s volnými termíny.</p>';
  };
  const update = () => {
    $$('.service-pick').forEach((el) => el.classList.toggle('selected', Number(el.dataset.id) === svc));
    $$('.slot').forEach((el) => el.classList.toggle('selected', Number(el.dataset.id) === slot));
    const s = services.find((x) => x.id === svc), t = slots.find((x) => x.id === slot);
    $('#bar').hidden = $('#pc').hidden = !(s && t);
    if (s && t) $('#pc-price').innerHTML = `Cena: <b>${money(s.price_cents)}</b> (${FILL('včetně DPH / provozovatel není plátcem DPH')}), platí se na místě v posilovně, ne online.`;
    if (s && t) $('#summary').innerHTML = `<b>${esc(s.name)}</b> · ${fmtFull(t.starts_at)}<br><span class="accent" style="font-weight:700">${money(s.price_cents)}, platba v posilovně</span>`;
  };
  if (slots.length) calendarWidget($('#cal'), slots, { onPick: (day, list) => { drawTimes(day, list); update(); } });
  app.onclick = (e) => {
    const c = e.target.closest('.service-pick'); if (c) { svc = Number(c.dataset.id); update(); }
    const b = e.target.closest('.slot'); if (b) { slot = Number(b.dataset.id); update(); }
  };
  $('#pay').onclick = async () => {
    $('#pay').disabled = true;
    try {
      await api('/api/bookings', { method: 'POST', body: { slot_id: slot, service_id: svc } });
      location.hash = '#/bookings?booked=1';
    } catch (e) { toast(e.message, true); $('#pay').disabled = false; if (/obsazen/.test(e.message)) viewBook(); }
  };
  update();
}

function greeting() {
  const h = new Date().getHours();
  return h < 10 ? 'Dobré ráno' : h < 18 ? 'Dobrý den' : 'Dobrý večer';
}
function openNow() {
  const d = new Date(), [o, c] = HOURS[d.getDay()] || [];
  if (!o) return { open: false, o, c };
  const mins = d.getHours() * 60 + d.getMinutes(), toM = (t) => t.split(':').reduce((h, m) => h * 60 + Number(m), 0);
  return { open: mins >= toM(o) && mins < toM(c), o, c };
}
const navRow = (ic, title, sub, href) => `
  <a class="nav-row" href="${href}"><span class="row-ico">${icon(ic)}</span>
    <span class="row-txt"><b>${title}</b><small>${sub}</small></span>${icon('chevron', 'chev')}</a>`;

async function viewClientHome() {
  const [bookings, plan, services] = await Promise.all([api('/api/my/bookings'), api('/api/my/plan'), api('/api/services')]);
  const next = bookings.filter((b) => b.status === 'confirmed' && new Date(b.starts_at) > new Date())
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))[0];
  const st = openNow();
  const dayNames = ['Neděle', 'Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota'];
  const today = new Date().getDay();
  const first = esc(ME.name.split(' ')[0]);
  app.innerHTML = `
    <div class="mobile-stack">
    ${needsVerify() ? `<a class="verify-banner" href="#/verify"><b>Potvrďte svůj e-mail</b><span>Bez potvrzení nejde rezervovat. Kód jsme poslali na ${esc(ME.email)}.</span></a>` : ''}
    ${sectionTitle('zap', 'Rychlé akce')}
    <a class="action-card" href="#/book">${icon('cart')}<span><b>Rezervovat trénink</b><small>Vyberte si čas, který vám vyhovuje</small></span></a>

    <div class="home-grid"><section>
    ${sectionTitle('info', 'Přehled')}
    <div class="card panel">
      <h2 class="hello">${greeting()}, ${first} 💪</h2>
      ${next ? `<div class="next-card"><small>Další trénink</small><b>${fmtDay(next.starts_at)}</b>
          <span class="big-time">${fmtTime(next.starts_at)}</span><span class="muted">${esc(next.service_name)}</span>
          <a class="btn sm ghost" href="#/bookings">Spravovat</a></div>`
        : `<div class="next-card none"><small>Další trénink</small><span class="muted">Zatím nemáte nic rezervováno.</span>
          <a class="btn sm" href="#/book">Rezervovat</a></div>`}
      <div class="hours-row"><span class="row-ico accent-bg">${icon('shield')}</span>
        <span class="row-txt"><b>${st.o ? `${st.o} – ${st.c}` : 'Dnes zavřeno'}</b><small>${dayNames[today]}</small></span>
        <span class="pill ${st.open ? 'on' : 'off'}">${st.open ? 'OTEVŘENO' : 'ZAVŘENO'}</span></div>
      <details class="nav-row"><summary><span class="row-ico">${icon('clock')}</span>
        <span class="row-txt"><b>Otevírací doba</b><small>Celý týden</small></span>${icon('chevron', 'chev')}</summary>
        <div class="hours-list">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<div class="${d === today ? 'today' : ''}">
          <span>${dayNames[d]}</span><span>${HOURS[d] ? HOURS[d].join(' – ') : 'Zavřeno'}</span></div>`).join('')}</div></details>
      <details class="nav-row"><summary><span class="row-ico">${icon('tag')}</span>
        <span class="row-txt"><b>Ceník</b><small>Tréninky a ceny</small></span>${icon('chevron', 'chev')}</summary>
        <div class="hours-list">${services.map((s) => `<div><span>${esc(s.name)} · ${s.duration_min} min</span><span class="accent">${money(s.price_cents)}</span></div>`).join('')}</div></details>
    </div>
    </section><section>
    ${sectionTitle('dumbbell', 'Trénink')}
    <div class="card panel">
      ${navRow('dumbbell', plan ? esc(plan.title) : 'Můj plán', plan ? `${plan.days.length} ${plural(plan.days.length, 'tréninkový den', 'tréninkové dny', 'tréninkových dnů')}${plan.goal ? ' · ' + esc(plan.goal) : ''}` : 'Trenér ho brzy zveřejní', '#/plan')}
      ${navRow('ticket', 'Moje rezervace', `Potvrzeno: ${bookings.filter((b) => b.status === 'confirmed').length}`, '#/bookings')}
      ${navRow('chat', 'Napsat trenérovi', UNREAD ? `Nové zprávy: ${UNREAD}` : 'Dotazy? Napište zprávu', '#/chat')}
    </div>
    </section></div>
    ${passwordCard()}
    </div>`;
  bindPasswordCard();
}

// A self-contained HTML file the client keeps: booking details + the full terms (confirmation on a durable medium).
function downloadConfirmation(b) {
  if (!b) return;
  const html = `<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>Potvrzení rezervace č. ${b.id}</title>
<style>body{font:15px/1.6 system-ui,sans-serif;max-width:760px;margin:32px auto;padding:0 16px;color:#111}h1{font-size:24px}h2{font-size:17px;margin-top:24px}
table{border-collapse:collapse}td{padding:4px 16px 4px 0;vertical-align:top}.fill{background:#ffe7b3}</style></head><body>
<h1>Potvrzení rezervace č. ${b.id}</h1>
<p>Provozovatel: ${OPERATOR()}</p>
<table>
<tr><td>Klient</td><td>${esc(ME?.name || '')}, ${esc(ME?.email || '')}</td></tr>
<tr><td>Služba</td><td>${esc(b.service_name)} (${b.duration_min} min)</td></tr>
<tr><td>Termín</td><td>${fmtFull(b.starts_at)}</td></tr>
<tr><td>Cena</td><td>${money(b.amount_cents)} (${FILL('včetně DPH / provozovatel není plátcem DPH')}), platba na místě v posilovně</td></tr>
<tr><td>Stav</td><td>${b.status === 'cancelled' ? 'Zrušeno' : 'Rezervováno'}</td></tr>
<tr><td>Rezervováno dne</td><td>${b.created_at ? fmtFull(b.created_at.replace(' ', 'T') + 'Z') : ''}</td></tr>
</table>
<p>Zrušení: v aplikaci zdarma nejpozději ${CONFIG.cancelHours} h před začátkem tréninku, později jen po dohodě s trenérem.
Od smlouvy nelze odstoupit ve 14denní lhůtě (§ 1837 písm. j) občanského zákoníku), termín však lze zrušit podle těchto pravidel.</p>
<hr><h1>Obchodní podmínky</h1><p>Účinné od ${LEGAL_DATE}</p>${termsBody()}
</body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const a = document.createElement('a'); a.href = url; a.download = `potvrzeni-rezervace-${b.id}.html`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function viewMyBookings(params) {
  const list = await api('/api/my/bookings');
  if (params?.get('booked')) toast('Máte rezervováno! Uvidíme se 💪');
  const nowD = new Date();
  const upcoming = list.filter((b) => new Date(b.starts_at) > nowD && b.status !== 'cancelled').reverse();
  const past = list.filter((b) => !upcoming.includes(b));
  let tab = params?.get('tab') === 'history' ? 'history' : 'upcoming';
  const item = (b) => {
    const hrs = (new Date(b.starts_at) - nowD) / 3600000;
    const canCancel = ['pending', 'confirmed'].includes(b.status) && hrs > 0;
    const lateNote = b.status === 'confirmed' && hrs < CONFIG.cancelHours;
    return `<div class="list-item"><div><h3>${esc(b.service_name)}</h3>
      <span class="muted">${fmtFull(b.starts_at)} · ${money(b.amount_cents)}</span></div>
      <div class="row" style="flex:0 0 auto;align-items:center">${statusBadge(b)}
      <button class="btn ghost sm" data-conf="${b.id}">Potvrzení</button>
      ${canCancel ? (lateNote ? `<span class="muted" style="font-size:13px">Méně než ${CONFIG.cancelHours} h předem, zrušení vyřiďte s trenérem</span>`
        : `<button class="btn danger sm" data-cancel="${b.id}">Zrušit</button>`) : ''}</div></div>`;
  };
  app.innerHTML = `
    <div class="mobile-stack">
    ${sectionTitle('zap', 'Rychlé akce')}
    <a class="action-card" href="#/book">${icon('cart')}<span><b>Rezervovat trénink</b><small>Online zrušení nejpozději ${CONFIG.cancelHours} h předem</small></span></a>
    ${params?.get('booked') && list.length ? `<div class="card section"><h3 style="margin-bottom:6px">Rezervace je hotová</h3>
      <p class="muted">Stáhněte si potvrzení s podmínkami rezervace a uschovejte si ho.</p>
      <button class="btn sm" data-conf="${[...list].sort((a, b) => b.id - a.id)[0].id}">Stáhnout potvrzení</button></div>` : ''}
    ${sectionTitle('ticket', 'Moje rezervace')}
    <div class="segmented"><span class="seg-thumb"></span>
      <button data-tab="upcoming">${icon('ticket')} Nadcházející (${upcoming.length})</button>
      <button data-tab="history">${icon('calendar')} Historie (${past.length})</button></div>
    <div id="blist"></div>
    </div>`;
  const draw = () => {
    $('.segmented').dataset.active = tab;
    $$('.segmented button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    const rows = tab === 'upcoming' ? upcoming : past;
    $('#blist').innerHTML = rows.length ? `<div class="card">${rows.map(item).join('')}</div>`
      : emptyState(tab === 'upcoming' ? 'calendar' : 'clock',
        tab === 'upcoming' ? 'Nemáte žádné nadcházející tréninky.' : 'Zatím žádné proběhlé tréninky.',
        tab === 'upcoming' ? '<a class="btn" href="#/book">Rezervovat trénink</a>' : '');
  };
  draw();
  app.onclick = async (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { tab = t.dataset.tab; draw(); return; }
    const conf = e.target.closest('[data-conf]')?.dataset.conf;
    if (conf) { downloadConfirmation(list.find((b) => String(b.id) === conf)); return; }
    const id = e.target.closest('[data-cancel]')?.dataset.cancel;
    if (!id || !confirm('Zrušit tento trénink?')) return;
    try {
      await api(`/api/bookings/${id}/cancel`, { method: 'POST' });
      toast('Rezervace byla zrušena.');
      viewMyBookings();
    } catch (ex) { toast(ex.message, true); }
  };
}

function planHtml(p) {
  return `
    ${p.goal ? `<div class="card" style="margin-bottom:16px"><label>Cíl</label><b>${esc(p.goal)}</b></div>` : ''}
    <div class="grid c2">${p.days.map((d) => `
      <div class="card plan-day"><h3>${esc(d.name || 'Trénink')}</h3>
        ${d.exercises.map((e) => `<div class="ex"><b>${esc(e.name)}</b>
          <span class="meta">${[e.sets && e.reps ? `${esc(e.sets)} × ${esc(e.reps)}` : esc(e.sets || e.reps), esc(e.weight), e.rest ? `pauza ${esc(e.rest)}` : ''].filter(Boolean).join(' · ')}</span>
          ${e.notes ? `<span class="note">${esc(e.notes)}</span>` : ''}</div>`).join('') || '<p class="muted">Den volna</p>'}
      </div>`).join('')}
    </div>
    ${p.notes ? `<div class="card section"><h3>Poznámky trenéra</h3><p style="white-space:pre-wrap">${esc(p.notes)}</p></div>` : ''}`;
}
async function viewMyPlan() {
  const p = await api('/api/my/plan');
  app.innerHTML = p
    ? `<div class="page-head"><div><h1>${esc(p.title)}</h1><p class="muted">Aktualizováno ${fmtDate(p.updated_at + 'Z')}</p></div></div>${planHtml(p)}`
    : `<div class="page-head"><h1>Můj plán</h1></div>${emptyState('dumbbell', "Trenér zatím nezveřejnil váš plán.", '<a class="btn" href="#/book">Rezervovat první trénink</a>')}`;
}

// ---------- trainer ----------
const weakBanner = () => (ME?.weak_pw ? `<div class="weak-banner"><b>Vaše heslo je snadné na uhodnutí.</b>
  Útočník by se s ním mohl dostat ke všem klientským údajům. Změňte ho prosím hned níže v části „Změna hesla“ (aspoň 10 znaků, ideálně tři náhodná slova).</div>` : '');
async function viewAdmin() {
  const [o, list] = await Promise.all([api('/api/admin/overview'), api('/api/admin/bookings')]);
  app.innerHTML = `
    ${weakBanner()}
    <div class="page-head"><div><h1>Přehled</h1><p class="muted">Ahoj trenére 👋 tady vidíte, kdo k vám přijde.</p></div>
      <a class="btn" href="#/admin/schedule">Přidat volné termíny</a></div>
    <div class="grid c4">
      <div class="stat accent">${o.week}<small>Rezervace na 7 dní</small></div>
      <div class="stat">${o.upcoming}<small>Všechny nadcházející</small></div>
      <div class="stat">${o.openSlots}<small>Volné termíny</small></div>
      <div class="stat">${o.clients}<small>Klienti</small></div>
    </div>
    <div class="card section">
      <div class="tabs"><button class="tab active" data-scope="upcoming">Nadcházející</button><button class="tab" data-scope="past">Proběhlé</button></div>
      <div id="blist"></div>
    </div>
    ${passwordCard()}`;
  bindPasswordCard();
  const dayLabel = (d) => {
    const k = new Date(d).toDateString();
    if (k === new Date().toDateString()) return `Dnes · ${fmtDay(d)}`;
    if (k === new Date(Date.now() + 864e5).toDateString()) return `Zítra · ${fmtDay(d)}`;
    return fmtDay(d);
  };
  const draw = (rows) => {
    const days = groupByDay(rows);
    $('#blist').innerHTML = rows.length ? [...days].map(([, list]) => `
      <div class="agenda-day"><h4>${dayLabel(list[0].starts_at)}</h4>${list.map((b) => `
        <div class="list-item"><div class="agenda-row"><span class="agenda-time">${fmtTime(b.starts_at)}</span>
          <div><h3>${esc(b.client_name)}</h3>
          <span class="muted">${esc(b.service_name)} · ${esc(b.client_email)}${b.client_phone ? ' · ' + esc(b.client_phone) : ''}</span></div></div>
          <div class="row" style="flex:0 0 auto;align-items:center">${statusBadge(b)}
            <a class="btn ghost sm" href="#/admin/clients/${b.client_id}">Plán cvičení</a>
            ${b.status === 'confirmed' && new Date(b.starts_at) > new Date() ? `<button class="btn danger sm" data-cancel="${b.id}">Zrušit</button>` : ''}
          </div></div>`).join('')}</div>`).join('') : '<div class="empty">Zatím žádné rezervace.</div>';
  };
  draw(list);
  app.onclick = async (e) => {
    const tab = e.target.closest('.tab');
    if (tab) {
      $$('.tab').forEach((t) => t.classList.toggle('active', t === tab));
      draw(await api('/api/admin/bookings?scope=' + tab.dataset.scope));
    }
    const id = e.target.closest('[data-cancel]')?.dataset.cancel;
    if (id && confirm('Zrušit tuto rezervaci? Klient uvidí, že ji zrušil trenér.')) {
      try { await api(`/api/bookings/${id}/cancel`, { method: 'POST' }); toast('Rezervace byla zrušena.'); viewAdmin(); }
      catch (ex) { toast(ex.message, true); }
    }
  };
}

async function viewSchedule(keep) {
  const slots = await api('/api/admin/slots');
  const selectedDay = typeof keep === 'string' ? keep : null;
  const DAYS = [['Po', 1], ['Út', 2], ['St', 3], ['Čt', 4], ['Pá', 5], ['So', 6], ['Ne', 0]];
  const RANGES = [[1, '1 týden'], [2, '2 týdny'], [4, '4 týdny'], [8, '8 týdnů']];
  let days = new Set([1, 2, 3, 4, 5]);
  let weeks = 4;
  let times = ['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'];
  let onTimes = new Set(['07:00', '08:00', '17:00', '18:00', '19:00']);

  app.innerHTML = `
    <div class="page-head"><div><h1>Rozvrh</h1><p class="muted">Klepněte na den a uvidíte jeho termíny a kdo si je rezervoval. Nové termíny přidáte níže.</p></div></div>
    <div class="book-grid"><div class="card cal" id="cal"></div><div class="card times" id="times"></div></div>
    <div class="card section"><h2>Přidat volné termíny</h2>
      <form id="f">
        <div class="field"><label>1. Které dny v týdnu?</label><div class="chips" id="wd"></div></div>
        <div class="field"><label>2. Které začátky? Klepnutím zapnete nebo vypnete</label><div class="chips" id="hrs"></div>
          <div class="row" style="margin-top:10px;align-items:end"><div class="field" style="flex:0 1 150px"><label>Jiný čas</label><input type="time" id="extra"></div>
            <button class="btn ghost sm" type="button" id="addExtra" style="flex:0 0 auto;margin-bottom:14px">+ Přidat</button></div></div>
        <div class="field"><label>3. Na jak dlouho se mají opakovat?</label><div class="chips" id="rng"></div></div>
        <div class="field" style="max-width:220px"><label>Délka jednoho tréninku (minuty)</label><select name="dur"><option>30</option><option selected>60</option><option>90</option><option>120</option></select></div>
        <p class="preview" id="pv"></p><p class="error"></p>
        <button class="btn" type="submit">Přidat tyto termíny</button>
      </form>
    </div>`;

  // --- calendar of existing times ---
  const drawDay = (day, list) => {
    $('#times').innerHTML = list && list.length
      ? `<h3>${fmtDay(list[0].starts_at)}</h3><p class="muted">Rezervováno: ${list.filter((s) => s.booked_by).length}, volných: ${list.filter((s) => !s.booked_by).length}</p>
         ${list.map((s) => `<div class="time-row${s.booked_by ? ' booked' : ''}"><b>${fmtTime(s.starts_at)}</b>
           <span>${s.booked_by ? `Rezervace: <b>${esc(s.booked_by)}</b>` : 'Volné'}</span>
           ${s.booked_by ? '' : `<button type="button" class="btn danger sm" data-del="${s.id}">Odebrat</button>`}</div>`).join('')}`
      : `<h3>Zatím žádné termíny</h3><p class="muted">${slots.length ? 'Klepněte na den s termíny.' : 'Pomocí formuláře níže přidejte první termíny.'}</p>`;
  };
  calendarWidget($('#cal'), slots, { selected: selectedDay, mark: (list) => list.some((s) => s.booked_by), onPick: drawDay });

  // --- form: day chips, time chips, range ---
  const drawChips = () => {
    $('#wd').innerHTML = DAYS.map(([n, i]) => `<span class="chip${days.has(i) ? ' on' : ''}" data-d="${i}">${n}</span>`).join('');
    $('#hrs').innerHTML = times.map((t) => `<span class="chip${onTimes.has(t) ? ' on' : ''}" data-t="${t}">${t}</span>`).join('');
    $('#rng').innerHTML = RANGES.map(([n, l]) => `<span class="chip${weeks === n ? ' on' : ''}" data-w="${n}">${l}</span>`).join('');
    const n = starts().length;
    $('#pv').textContent = days.size && onTimes.size
      ? `Přidá se až ${n} ${plural(n, 'termín', 'termíny', 'termínů')} na dalších ${weeks} ${plural(weeks, 'týden', 'týdny', 'týdnů')}.`
      : 'Vyberte alespoň jeden den a jeden čas.';
  };
  const starts = () => {
    const out = [], today = new Date(), now = new Date();
    today.setHours(0, 0, 0, 0);
    const end = new Date(today); end.setDate(end.getDate() + weeks * 7 - 1);
    for (const d = new Date(today); d <= end; d.setDate(d.getDate() + 1)) {
      if (!days.has(d.getDay())) continue;
      for (const t of onTimes) {
        const [h, m] = t.split(':').map(Number);
        const s = new Date(d); s.setHours(h, m, 0, 0);
        if (s > now) out.push(s.toISOString());
      }
    }
    return out;
  };
  $('#f').addEventListener('click', (e) => {
    const d = e.target.closest('[data-d]'), t = e.target.closest('[data-t]'), w = e.target.closest('[data-w]');
    if (d) { const i = Number(d.dataset.d); days.has(i) ? days.delete(i) : days.add(i); drawChips(); }
    if (t) { onTimes.has(t.dataset.t) ? onTimes.delete(t.dataset.t) : onTimes.add(t.dataset.t); drawChips(); }
    if (w) { weeks = Number(w.dataset.w); drawChips(); }
  });
  $('#addExtra').onclick = () => {
    const v = $('#extra').value;
    if (!v) return;
    if (!times.includes(v)) times = [...times, v].sort();
    onTimes.add(v); $('#extra').value = ''; drawChips();
  };
  drawChips();
  onSubmit($('#f'), async (d) => {
    const list = starts();
    if (!list.length) throw new Error('Vyberte alespoň jeden den a jeden čas.');
    if (list.length > 500) throw new Error(`To je ${list.length} termínů, najednou jich lze přidat nejvýše 500. Vyberte méně dnů, časů nebo týdnů.`);
    const r = await api('/api/admin/slots', { method: 'POST', body: { starts: list, duration_min: Number(d.dur) } });
    toast(`Přidáno termínů: ${r.added}.`);
    viewSchedule(dayKey(list[0]));
  });
  app.onclick = async (e) => {
    const id = e.target.closest('[data-del]')?.dataset.del;
    if (!id) return;
    const day = $('#cal .cal-day.sel')?.dataset.day;
    try { await api('/api/admin/slots/' + id, { method: 'DELETE' }); toast('Termín byl odebrán.'); viewSchedule(day); }
    catch (ex) { toast(ex.message, true); }
  };
}

async function viewClients() {
  let [list, total] = await apiList('/api/admin/clients');
  const inactive = await api('/api/admin/clients/inactive');
  app.innerHTML = `
    <div class="page-head"><div><h1>Klienti a plány</h1><p class="muted">Otevřete klienta a napište mu osobní cvičební plán. Uvidí ho ve své aplikaci.</p></div>
      <input id="q" placeholder="Hledat jméno nebo e-mail…" style="max-width:280px"></div>
    <div id="inactive"></div>
    <p class="muted list-note" id="cnote"></p>
    <div class="card" id="cl"></div>`;
  // GDPR storage limitation: accounts unused for 3 years should be deleted
  if (inactive.length) $('#inactive').innerHTML = `<div class="card section" style="margin-bottom:24px">
    <h3 style="margin-bottom:6px">Neaktivní déle než 3 roky (${inactive.length})</h3>
    <p class="muted">Tito klienti se 3 roky nepřihlásili ani neměli trénink. Podle zásad ochrany osobních údajů jejich účty smažte. Smazáním zmizí i jejich rezervace a plán.</p>
    ${inactive.map((c) => `<div class="list-item"><div><h3>${esc(c.name)}</h3><span class="muted">${esc(c.email)} · naposledy aktivní ${fmtDate(c.last_active.replace(' ', 'T') + 'Z')}</span></div>
      <button class="btn danger sm" data-del-inactive="${c.id}" data-name="${esc(c.name)}">Smazat</button></div>`).join('')}</div>`;
  app.onclick = async (e) => {
    const b = e.target.closest('[data-del-inactive]'); if (!b) return;
    if (!confirm(`Smazat klienta ${b.dataset.name} včetně rezervací a cvičebního plánu? Tento krok nejde vrátit.`)) return;
    try { await api(`/api/admin/clients/${b.dataset.delInactive}`, { method: 'DELETE' }); toast('Klient byl smazán.'); viewClients(); }
    catch (ex) { toast(ex.message, true); }
  };
  const draw = () => {
    const rows = list;
    $('#cnote').textContent = total > rows.length ? `Zobrazeno ${rows.length} z ${total} klientů. Další najdete vyhledáním.` : '';
    $('#cl').innerHTML = rows.length ? rows.map((c) => `
      <div class="list-item"><div><h3>${esc(c.name)}</h3>
        <span class="muted">${esc(c.email)}${c.phone ? ' · ' + esc(c.phone) : ''}</span>
        <span class="bal-line">Absolvováno: <b>${c.done}</b> · Rezervováno: <b>${c.upcoming}</b> · K zaplacení: <b class="${c.charged_cents - c.paid_cents > 0 ? 'owe' : ''}">${money(c.charged_cents - c.paid_cents)}</b></span></div>
        <div class="row" style="flex:0 0 auto;align-items:center">
          <a class="btn ghost sm" href="#/admin/clients/${c.id}/balance">Zůstatek</a>
          ${c.plan_updated ? `<span class="badge ok">Plán aktualizován ${fmtDate(c.plan_updated + 'Z')}</span>` : '<span class="badge warn">Zatím bez plánu</span>'}
          <a class="btn sm" href="#/admin/clients/${c.id}">${c.plan_updated ? 'Upravit plán' : 'Vytvořit plán'}</a></div></div>`).join('')
      : `<div class="empty">${$('#q').value.trim() ? 'Nikoho takového jsme nenašli.' : 'Zatím žádní klienti. Až se někdo zaregistruje, objeví se tady.'}</div>`;
  };
  $('#q').oninput = debounce(async (e) => {
    try { [list, total] = await apiList('/api/admin/clients?q=' + encodeURIComponent(e.target.value.trim())); draw(); } catch (ex) { toast(ex.message, true); }
  });
  draw();
}

async function viewBalance(id) {
  const load = () => api(`/api/admin/clients/${id}/balance`);
  let d = await load();
  const draw = () => {
    const owe = d.balance_cents;
    app.innerHTML = `
      <div class="page-head"><div><a href="#/admin/clients" class="muted">← Klienti</a><h1>Zůstatek: ${esc(d.client.name)}</h1>
        <p class="muted">${esc(d.client.email)} · <a class="accent" href="#/admin/clients/${d.client.id}">Plán cvičení</a> · <a class="accent" href="#/admin/chat/${d.client.id}">Zprávy</a></p></div></div>
      <div class="grid c3 bal-tiles">
        <div class="card"><small class="muted">Absolvované tréninky</small><b class="big">${d.done}</b></div>
        <div class="card"><small class="muted">Rezervované (budoucí)</small><b class="big">${d.upcoming}</b></div>
        <div class="card"><small class="muted">Celkem za tréninky</small><b class="big">${money(d.charged_cents)}</b></div>
        <div class="card"><small class="muted">Zaplaceno</small><b class="big">${money(d.paid_cents)}</b></div>
        <div class="card ${owe > 0 ? 'bal-owe' : ''}"><small class="muted">${owe < 0 ? 'Přeplaceno' : 'K zaplacení'}</small><b class="big">${money(Math.abs(owe))}</b></div>
      </div>
      <p class="muted" style="margin:10px 0 0">Každá nová rezervace se klientovi hned připíše na účet a zrušená rezervace se odečte. Cena je ta, která platila v den rezervace.</p>
      <div class="card section"><h3 style="margin-bottom:10px">Zapsat přijatou platbu</h3>
        <form id="pf" class="row" style="align-items:flex-end">
          <div class="field" style="flex:0 1 160px"><label>Částka</label><input name="amount" type="number" step="0.01" min="0.01" required placeholder="např. 1200"></div>
          <div class="field"><label>Poznámka (nepovinné)</label><input name="note" maxlength="200" placeholder="např. hotově, 4 tréninky"></div>
          <button class="btn" type="submit" style="flex:0 0 auto">Přidat platbu</button></form><p class="error"></p></div>
      <div class="grid c2 section">
        <div class="card"><h3 style="margin-bottom:8px">Tréninky (${d.sessions.length})</h3>
          ${d.sessions.length ? d.sessions.map((x) => `<div class="list-item"><div><h3>${esc(x.service)}</h3><span class="muted">${fmtFull(x.starts_at)}</span></div>
            <div style="text-align:right"><b>${money(x.amount_cents)}</b><br><span class="badge ${x.done ? '' : 'ok'}">${x.done ? 'Proběhlo' : 'Rezervováno'}</span></div></div>`).join('')
            : '<p class="muted">Zatím žádné potvrzené tréninky.</p>'}</div>
        <div class="card"><h3 style="margin-bottom:8px">Platby (${d.payments.length})</h3>
          ${d.payments.length ? d.payments.map((p) => `<div class="list-item"><div><h3>${money(p.amount_cents)}</h3><span class="muted">${fmtDate(p.created_at.replace(' ', 'T') + 'Z')}${p.note ? ' · ' + esc(p.note) : ''}</span></div>
            <button class="btn danger sm" data-delpay="${p.id}">Smazat</button></div>`).join('')
            : '<p class="muted">Zatím žádné platby.</p>'}</div>
      </div>`;
    onSubmit($('#pf'), async (f) => { d = { ...d, ...(await api(`/api/admin/clients/${id}/payments`, { method: 'POST', body: f })) }; toast('Platba byla zapsána.'); draw(); });
    app.onclick = async (e) => {
      const b = e.target.closest('[data-delpay]'); if (!b || !confirm('Smazat tuto platbu?')) return;
      try { d = { ...d, ...(await api(`/api/admin/payments/${b.dataset.delpay}`, { method: 'DELETE' })) }; draw(); } catch (ex) { toast(ex.message, true); }
    };
  };
  draw();
}
async function viewPlanEditor(id) {
  const { client, plan } = await api(`/api/admin/clients/${id}/plan`);
  const p = plan || { title: `Plán – ${client.name.split(' ')[0]}`, goal: '', notes: '',
    days: [{ name: 'Den 1 — Horní polovina těla', exercises: [{ name: '', sets: '3', reps: '10', weight: '', rest: '90s', notes: '' }] }] };

  const exRow = (e = {}) => `
    <div class="ex-edit">
      <input class="name" placeholder="Cvik (např. Bench press)" data-k="name" value="${esc(e.name)}">
      <input placeholder="Série" data-k="sets" value="${esc(e.sets)}">
      <input placeholder="Opakování" data-k="reps" value="${esc(e.reps)}">
      <input placeholder="Váha" data-k="weight" value="${esc(e.weight)}">
      <input placeholder="Pauza" data-k="rest" value="${esc(e.rest)}">
      <button type="button" class="icon-btn" data-rm-ex title="Odebrat">✕</button>
      <input class="notes" placeholder="Poznámky (nepovinné)" data-k="notes" value="${esc(e.notes)}">
    </div>`;
  const dayBox = (d = { name: '', exercises: [{}] }) => `
    <div class="card plan-day-edit section">
      <div class="row" style="align-items:center"><input class="day-name" placeholder="Název dne (např. Den 2 — Nohy)" value="${esc(d.name)}" style="font-weight:700">
        <button type="button" class="btn danger sm" data-rm-day style="flex:0 0 auto">Odebrat den</button></div>
      <div class="exs" style="margin-top:14px">${(d.exercises.length ? d.exercises : [{}]).map(exRow).join('')}</div>
      <button type="button" class="btn ghost sm" data-add-ex>+ Přidat cvik</button>
    </div>`;

  app.innerHTML = `
    <div class="page-head"><div><a href="#/admin/clients" class="muted">← Klienti</a><h1>Plán pro ${esc(client.name)}</h1>
      <p class="muted">${esc(client.email)} · <a class="accent" href="#/admin/clients/${client.id}/balance">Zůstatek a platby</a></p>
      ${client.health_consent_at ? `<span class="badge ok">Souhlas s údaji o zdraví: udělen ${fmtDate(client.health_consent_at.replace(' ', 'T') + 'Z')}</span>`
        : '<p class="health-warn"><b>Klient nedal souhlas se zpracováním údajů o zdraví.</b> Do plánu nezapisujte zranění, nemoci, těhotenství ani jiné informace o zdraví. Pokud tam už nějaké jsou, odstraňte je.</p>'}</div>
      <div class="row" style="flex:0 0 auto"><button class="btn danger" id="delc">Smazat klienta</button><button class="btn ghost" id="preview">Náhled</button><button class="btn" id="save">Uložit plán</button></div></div>
    <div class="card">
      <div class="row"><div class="field"><label>Název plánu</label><input id="title" value="${esc(p.title)}"></div>
        <div class="field"><label>Cíl</label><input id="goal" value="${esc(p.goal)}" placeholder="např. zhubnout 8 kg, první shyb"></div></div>
      <div class="field"><label>Poznámky trenéra (strava, kardio, připomínky…)</label><textarea id="notes">${esc(p.notes)}</textarea></div>
    </div>
    <div id="days">${p.days.map(dayBox).join('')}</div>
    <button class="btn ghost section" id="add-day">+ Přidat tréninkový den</button>
    <div id="pv"></div>`;

  const collect = () => ({
    title: $('#title').value, goal: $('#goal').value, notes: $('#notes').value,
    days: $$('.plan-day-edit').map((d) => ({
      name: $('.day-name', d).value,
      exercises: $$('.ex-edit', d).map((r) => Object.fromEntries($$('[data-k]', r).map((i) => [i.dataset.k, i.value.trim()]))).filter((e) => e.name),
    })),
  });
  let dirty = false;
  app.oninput = () => (dirty = true);
  app.onclick = (e) => {
    if (e.target.closest('[data-add-ex]')) { $('.exs', e.target.closest('.plan-day-edit')).insertAdjacentHTML('beforeend', exRow()); dirty = true; }
    if (e.target.closest('[data-rm-ex]')) { e.target.closest('.ex-edit').remove(); dirty = true; }
    if (e.target.closest('[data-rm-day]') && confirm('Odebrat tento den?')) { e.target.closest('.plan-day-edit').remove(); dirty = true; }
  };
  $('#add-day').onclick = () => { $('#days').insertAdjacentHTML('beforeend', dayBox({ name: `Den ${$$('.plan-day-edit').length + 1}`, exercises: [{}] })); dirty = true; };
  $('#preview').onclick = () => {
    $('#pv').innerHTML = `<div class="section"><h2>Co vidí ${esc(client.name.split(' ')[0])}</h2><h1>${esc($('#title').value)}</h1>${planHtml(collect())}</div>`;
    $('#pv').scrollIntoView({ behavior: 'smooth' });
  };
  $('#save').onclick = async () => {
    try { await api(`/api/admin/clients/${id}/plan`, { method: 'PUT', body: collect() }); dirty = false; toast('Plán uložen, klient ho už vidí.'); }
    catch (ex) { toast(ex.message, true); }
  };
  window.onbeforeunload = () => (dirty ? true : undefined);
  $('#delc').onclick = async () => {
    if (!confirm(`Smazat klienta ${client.name} včetně rezervací a cvičebního plánu? Tento krok nejde vrátit.`)) return;
    try { await api(`/api/admin/clients/${id}`, { method: 'DELETE' }); dirty = false; location.hash = '#/admin/clients'; toast('Klient byl smazán.'); }
    catch (ex) { toast(ex.message, true); }
  };
}

async function viewServices() {
  const list = await api('/api/admin/services');
  const form = (s = {}) => `
    <form class="card svc-form" style="margin-bottom:16px">
      <input type="hidden" name="id" value="${s.id || ''}">
      <div class="row"><div class="field"><label>Název</label><input name="name" value="${esc(s.name)}" required></div>
        <div class="field" style="flex:0 1 140px"><label>Cena</label><input name="price" type="number" step="0.01" min="0.5" value="${s.price_cents ? String(s.price_cents / 100) : ''}" required></div>
        <div class="field" style="flex:0 1 140px"><label>Minuty</label><input name="duration_min" type="number" min="15" step="5" value="${s.duration_min || 60}"></div></div>
      <div class="field"><label>Popis</label><input name="description" value="${esc(s.description)}"></div>
      <div class="row" style="align-items:center"><label style="flex:0 0 auto;display:flex;gap:8px;align-items:center;margin:0">
        <input type="checkbox" name="active" style="width:auto" ${s.active === 0 ? '' : 'checked'}> Viditelné pro klienty</label>
        <span class="error"></span><button class="btn sm" type="submit" style="flex:0 0 auto">${s.id ? 'Uložit' : 'Přidat službu'}</button></div>
    </form>`;
  app.innerHTML = `
    <div class="page-head"><div><h1>Služby a ceny</h1><p class="muted">Co si mohou klienti rezervovat a kolik to stojí.</p></div></div>
    ${list.map(form).join('')}<h2 class="section">Nová služba</h2>${form()}`;
  $$('.svc-form').forEach((f) => onSubmit(f, async (d) => {
    await api('/api/admin/services', { method: 'POST', body: {
      id: d.id || undefined, name: d.name, description: d.description, duration_min: Number(d.duration_min),
      price_cents: Math.round(Number(d.price) * 100), active: !!d.active } });
    toast('Uloženo.'); viewServices();
  }));
}

// ---------- 3D tilt: big tiles lean towards the mouse ----------
if (matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
  let tilted = null;
  const reset = () => { if (tilted) { tilted.style.transform = ''; tilted = null; } };
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest ? e.target.closest('.service-pick, .action-card, .stat, .quote') : null;
    if (tilted && tilted !== el) reset();
    if (!el) return;
    tilted = el;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    el.style.transform = `perspective(800px) rotateX(${(-y * 8).toFixed(2)}deg) rotateY(${(x * 10).toFixed(2)}deg) translateY(-5px) scale(1.025)`;
  });
  document.addEventListener('pointerout', (e) => { if (!e.relatedTarget) reset(); });
}

// ---------- boot ----------
async function loadMe() { ME = (await api('/api/me')).user; }
(async () => {
  [CONFIG] = await Promise.all([api('/api/config'), loadMe()]);
  await refreshUnread();
  router();
  cookieNotice();
  setInterval(() => { if (!document.hidden) refreshUnread(); }, 60000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
