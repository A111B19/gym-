// ---------- tiny helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let ME = null;
let CONFIG = { currency: 'usd', cancelHours: 24 };

async function api(url, opts = {}) {
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(t._h); t._h = setTimeout(() => (t.hidden = true), 3500);
}
const money = (c) => new Intl.NumberFormat(undefined, { style: 'currency', currency: CONFIG.currency.toUpperCase() }).format(c / 100);
const fmtDay = (d) => new Date(d).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
const fmtTime = (d) => new Date(d).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const fmtFull = (d) => `${fmtDay(d)} · ${fmtTime(d)}`;
const statusBadge = (b) => {
  if (b.status === 'cancelled') return `<span class="badge bad">Cancelled${b.cancelled_by === 'trainer' ? ' by coach' : ''}</span>`;
  if (new Date(b.ends_at) < new Date()) return `<span class="badge">Completed</span>`;
  return `<span class="badge ok">Booked</span>`;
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
  if (!ME) return [['#/', 'home', 'Home'], ['#/programs', 'star', 'Programs'], ['#/register', 'calendar', 'Book'], ['#/login', 'login', 'Log in']];
  if (ME.role === 'trainer') return [['#/admin', 'grid', 'Dashboard'], ['#/admin/schedule', 'calendar', 'Schedule'],
    ['#/admin/clients', 'users', 'Clients'], ['#/admin/services', 'tag', 'Services']];
  return [['#/home', 'home', 'Home'], ['#/book', 'calendar', 'Book'], ['#/bookings', 'ticket', 'Bookings'], ['#/plan', 'dumbbell', 'Plan']];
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
      `<a href="${h}" class="tab-item">${icon(ic)}<span>${t}</span></a>`).join('') +
      (ME ? `<div class="side-foot"><span class="row-ico">${esc(ME.name.trim()[0] || '?').toUpperCase()}</span>
        <span class="row-txt"><b>${esc(ME.name)}</b><small>${ME.role === 'trainer' ? 'Admin' : 'Member'}</small></span>
        <a href="#logout" class="side-out" title="Log out" aria-label="Log out">${icon('logout')}</a></div>` : '');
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
}

// ---------- nav ----------
function renderNav() {
  renderTabbar();
  const links = !ME
    ? [['#/', 'Home'], ['#/programs', 'Programs'], ['#/results', 'Results'], ['#/contact', 'Contact'], ['#/login', 'Log in']]
    : ME.role === 'trainer'
      ? [['#/admin', 'Dashboard'], ['#/admin/schedule', 'Schedule'], ['#/admin/clients', 'Clients & plans'], ['#/admin/services', 'Services'], ['#logout', 'Log out']]
      : [['#/home', 'Home'], ['#/book', 'Book'], ['#/bookings', 'My bookings'], ['#/plan', 'My plan'], ['#logout', 'Log out']];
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
  [/^\/login$/, viewLogin], [/^\/register$/, viewRegister],
  [/^\/home$/, viewClientHome, 'client'], [/^\/book$/, viewBook, 'client'],
  [/^\/bookings$/, viewMyBookings, 'client'], [/^\/plan$/, viewMyPlan, 'client'],
  [/^\/admin$/, viewAdmin, 'trainer'], [/^\/admin\/schedule$/, viewSchedule, 'trainer'],
  [/^\/admin\/clients$/, viewClients, 'trainer'], [/^\/admin\/clients\/(\d+)$/, viewPlanEditor, 'trainer'],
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
    app.onclick = null; app.oninput = null; window.onbeforeunload = null;
    try { await fn(...m.slice(1), params); }
    catch (e) { app.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    return;
  }
  app.innerHTML = `<div class="empty"><h2>Page not found</h2><a class="btn" href="#/">Go home</a></div>`;
}
window.addEventListener('hashchange', router);

// ---------- public pages ----------
async function viewHome(scrollTo) {
  const services = await api('/api/services');
  if (ME && typeof scrollTo !== 'string') { location.hash = ME.role === 'trainer' ? '#/admin' : '#/home'; return; }
  const bookHref = ME ? (ME.role === 'trainer' ? '#/admin' : '#/book') : '#/register';
  app.innerHTML = `
    <section class="hero">
      <h1>Build the body you want.</h1>
      <p>1-on-1 training and custom plans.</p>
      <a class="btn lg" href="${bookHref}">Book a session</a>
      <div class="stats">
        <div class="stat">120+ clients</div><div class="stat">8 yrs</div><div class="stat">24/7 chat</div>
      </div>
    </section>
    <section class="section" id="programs">
      <h2>Programs</h2>
      <div class="grid c3">${services.map((s) => `
        <div class="card"><h3>${esc(s.name)}</h3><p class="muted">${esc(s.description)}</p>
          <div class="row" style="align-items:center"><span class="price">${money(s.price_cents)}</span>
          <span class="muted" style="text-align:right">${s.duration_min} min</span></div></div>`).join('')}
      </div>
    </section>
    <section class="section" id="results">
      <h2>Results</h2>
      <div class="grid c3">
        <div class="card quote">“Down 14 kg in 5 months and stronger than ever. The custom plan made it simple.”<b>— Marko, client since 2024</b></div>
        <div class="card quote">“First pull-up at 38. My coach knows exactly when to push and when to back off.”<b>— Ivana</b></div>
        <div class="card quote">“Booking and paying online is so easy, and my workouts are always in the app.”<b>— Luka</b></div>
      </div>
    </section>
    <section class="section" id="contact">
      <h2>Contact</h2>
      <div class="card"><p>Questions before you book? Message me any time — I reply within a few hours.</p>
        <p class="muted">Email: coach@coachalex.com</p>
        <a class="btn" href="${bookHref}">Book a session</a></div>
    </section>
    <footer>© ${new Date().getFullYear()} Návrh</footer>`;
  if (typeof scrollTo === 'string') $('#' + scrollTo)?.scrollIntoView({ behavior: 'smooth' });
}

function afterLogin() {
  const next = sessionStorage.getItem('after'); sessionStorage.removeItem('after');
  location.hash = next || (ME.role === 'trainer' ? '#/admin' : '#/home');
}
function viewLogin() {
  if (ME) return afterLogin();
  app.innerHTML = `
    <div class="center-box card">
      <h2>Welcome back</h2><p class="muted">Log in to book sessions and see your plan.</p>
      <form id="f">
        <div class="field"><label>Email</label><input name="email" type="email" required autocomplete="email"></div>
        <div class="field"><label>Password</label><input name="password" type="password" required autocomplete="current-password"></div>
        <p class="error"></p>
        <button class="btn" style="width:100%" type="submit">Log in</button>
      </form>
      <p class="muted" style="text-align:center">New here? <a href="#/register" class="accent">Create an account</a></p>
    </div>`;
  onSubmit($('#f'), async (d) => { await api('/api/login', { method: 'POST', body: d }); await loadMe(); afterLogin(); });
}
function viewRegister() {
  if (ME) return afterLogin();
  app.innerHTML = `
    <div class="center-box card">
      <h2>Create your account</h2><p class="muted">Takes 30 seconds. Then pick a time.</p>
      <form id="f">
        <div class="field"><label>Full name</label><input name="name" required autocomplete="name"></div>
        <div class="field"><label>Email</label><input name="email" type="email" required autocomplete="email"></div>
        <div class="field"><label>Phone (optional)</label><input name="phone" type="tel" autocomplete="tel"></div>
        <div class="field"><label>Password (min 8 characters)</label><input name="password" type="password" minlength="8" required autocomplete="new-password"></div>
        <p class="error"></p>
        <button class="btn" style="width:100%" type="submit">Create account</button>
      </form>
      <p class="muted" style="text-align:center">Have an account? <a href="#/login" class="accent">Log in</a></p>
    </div>`;
  onSubmit($('#f'), async (d) => { await api('/api/register', { method: 'POST', body: d }); await loadMe(); afterLogin(); });
}

function passwordCard() {
  return `${sectionTitle('shield', 'Account')}
    <div class="grid c2">
      <form class="card" id="em"><h3 style="margin-bottom:12px">Login email</h3>
        <div class="field"><label>Email</label><input name="email" type="email" required autocomplete="email" value="${esc(ME.email)}"></div>
        <div class="field"><label>Current password</label><input name="current" type="password" required autocomplete="current-password"></div>
        <p class="error"></p><button class="btn sm" type="submit">Update email</button></form>
      <form class="card" id="pw"><h3 style="margin-bottom:12px">Change password</h3>
        <div class="field"><label>Current password</label><input name="current" type="password" required autocomplete="current-password"></div>
        <div class="field"><label>New password</label><input name="next" type="password" minlength="8" required autocomplete="new-password"></div>
        <p class="error"></p><button class="btn sm" type="submit">Update password</button></form>
    </div>`;
}
function bindPasswordCard() {
  const pw = $('#pw'), em = $('#em');
  if (pw) onSubmit(pw, async (d) => { await api('/api/me/password', { method: 'POST', body: d }); pw.reset(); toast('Password updated.'); });
  if (em) onSubmit(em, async (d) => { await api('/api/me/email', { method: 'POST', body: d }); await loadMe(); $('[name=current]', em).value = ''; toast('Email updated.'); });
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
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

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
        <button type="button" class="cal-nav" data-nav="-1" aria-label="Previous month" ${view <= minView ? 'disabled' : ''}>${icon('chevron', 'flip')}</button>
        <h3>${view.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
        <button type="button" class="cal-nav" data-nav="1" aria-label="Next month" ${view >= maxView ? 'disabled' : ''}>${icon('chevron')}</button>
      </div>
      <div class="cal-week">${labels.map((l) => `<span>${l}</span>`).join('')}</div>
      <div class="cal-grid">${cells}</div>
      <p class="cal-legend"><i></i> Days with free times. The small number is how many.</p>`;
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
  const [services, slots] = await Promise.all([api('/api/services'), api('/api/slots/open')]);
  let svc = services[0]?.id, slot = null;
  app.innerHTML = `
    <div class="page-head"><div><h1>Book a session</h1><p class="muted">Pick a session type, a day and a time. You pay at the gym.</p></div></div>
    <h3>1. Session type</h3>
    <div class="grid c3" id="svcs">${services.map((s) => `
      <div class="card service-pick" data-id="${s.id}"><h3>${esc(s.name)}</h3>
        <p class="muted">${esc(s.description)}</p><span class="price">${money(s.price_cents)}</span> <span class="muted">· ${s.duration_min} min</span></div>`).join('')}
    </div>
    <h3 class="section">2. Pick a day, then a time</h3>
    ${slots.length ? '<div class="book-grid"><div class="card cal" id="cal"></div><div class="card times" id="times"></div></div>'
      : `<div class="card">${emptyState('calendar', 'No open times right now — check back soon.')}</div>`}
    <div class="card sticky-bar" id="bar" hidden>
      <div id="summary"></div>
      <button class="btn" id="pay">Book this session</button>
    </div>`;
  let dayList = [];
  const drawTimes = (day, list) => {
    dayList = list || [];
    if (!slots.length) return;
    $('#times').innerHTML = dayList.length
      ? `<h3>${fmtDay(dayList[0].starts_at)}</h3><p class="muted">${dayList.length} free time${dayList.length === 1 ? '' : 's'}. Tap one.</p>
         <div class="time-grid">${dayList.map((s) => `<button type="button" class="slot${s.id === slot ? ' selected' : ''}" data-id="${s.id}">${fmtTime(s.starts_at)}</button>`).join('')}</div>`
      : '<p class="muted">Tap a day with free times.</p>';
  };
  const update = () => {
    $$('.service-pick').forEach((el) => el.classList.toggle('selected', Number(el.dataset.id) === svc));
    $$('.slot').forEach((el) => el.classList.toggle('selected', Number(el.dataset.id) === slot));
    const s = services.find((x) => x.id === svc), t = slots.find((x) => x.id === slot);
    $('#bar').hidden = !(s && t);
    if (s && t) $('#summary').innerHTML = `<b>${esc(s.name)}</b> · ${fmtFull(t.starts_at)}<br><span class="accent" style="font-weight:700">${money(s.price_cents)} at the gym</span>`;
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
    } catch (e) { toast(e.message, true); $('#pay').disabled = false; if (/taken/.test(e.message)) viewBook(); }
  };
  update();
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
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
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const today = new Date().getDay();
  const first = esc(ME.name.split(' ')[0]);
  app.innerHTML = `
    <div class="mobile-stack">
    ${sectionTitle('zap', 'Quick actions')}
    <a class="action-card" href="#/book">${icon('cart')}<span><b>Book a session</b><small>Pick a time that suits you</small></span></a>

    <div class="home-grid"><section>
    ${sectionTitle('info', 'Overview')}
    <div class="card panel">
      <h2 class="hello">${greeting()}, ${first} 💪</h2>
      ${next ? `<div class="next-card"><small>Next session</small><b>${fmtDay(next.starts_at)}</b>
          <span class="big-time">${fmtTime(next.starts_at)}</span><span class="muted">${esc(next.service_name)}</span>
          <a class="btn sm ghost" href="#/bookings">Manage</a></div>`
        : `<div class="next-card none"><small>Next session</small><span class="muted">Nothing booked yet.</span>
          <a class="btn sm" href="#/book">Book now</a></div>`}
      <div class="hours-row"><span class="row-ico accent-bg">${icon('shield')}</span>
        <span class="row-txt"><b>${st.o ? `${st.o} – ${st.c}` : 'Closed today'}</b><small>${dayNames[today]}</small></span>
        <span class="pill ${st.open ? 'on' : 'off'}">${st.open ? 'OPEN' : 'CLOSED'}</span></div>
      <details class="nav-row"><summary><span class="row-ico">${icon('clock')}</span>
        <span class="row-txt"><b>Opening hours</b><small>See the full week</small></span>${icon('chevron', 'chev')}</summary>
        <div class="hours-list">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<div class="${d === today ? 'today' : ''}">
          <span>${dayNames[d]}</span><span>${HOURS[d] ? HOURS[d].join(' – ') : 'Closed'}</span></div>`).join('')}</div></details>
      <details class="nav-row"><summary><span class="row-ico">${icon('tag')}</span>
        <span class="row-txt"><b>Prices</b><small>Sessions & pricing</small></span>${icon('chevron', 'chev')}</summary>
        <div class="hours-list">${services.map((s) => `<div><span>${esc(s.name)} · ${s.duration_min} min</span><span class="accent">${money(s.price_cents)}</span></div>`).join('')}</div></details>
    </div>
    </section><section>
    ${sectionTitle('dumbbell', 'Training')}
    <div class="card panel">
      ${navRow('dumbbell', plan ? esc(plan.title) : 'My plan', plan ? `${plan.days.length} training day${plan.days.length === 1 ? '' : 's'}${plan.goal ? ' · ' + esc(plan.goal) : ''}` : 'Your coach will post it soon', '#/plan')}
      ${navRow('ticket', 'My bookings', `${bookings.filter((b) => b.status === 'confirmed').length} confirmed`, '#/bookings')}
      ${navRow('chat', 'Contact coach', 'Questions? Send a message', 'mailto:coach@coachalex.com')}
    </div>
    </section></div>
    ${passwordCard()}
    </div>`;
  bindPasswordCard();
}

async function viewMyBookings(params) {
  const list = await api('/api/my/bookings');
  if (params?.get('booked')) toast('You are booked! See you there 💪');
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
      ${canCancel ? (lateNote ? `<span class="muted" style="font-size:13px">Within ${CONFIG.cancelHours}h — message coach to cancel</span>`
        : `<button class="btn danger sm" data-cancel="${b.id}">Cancel</button>`) : ''}</div></div>`;
  };
  app.innerHTML = `
    <div class="mobile-stack">
    ${sectionTitle('zap', 'Quick actions')}
    <a class="action-card" href="#/book">${icon('cart')}<span><b>Book a session</b><small>Cancel online up to ${CONFIG.cancelHours}h before</small></span></a>
    ${sectionTitle('ticket', 'My bookings')}
    <div class="segmented"><span class="seg-thumb"></span>
      <button data-tab="upcoming">${icon('ticket')} Upcoming (${upcoming.length})</button>
      <button data-tab="history">${icon('calendar')} History (${past.length})</button></div>
    <div id="blist"></div>
    </div>`;
  const draw = () => {
    $('.segmented').dataset.active = tab;
    $$('.segmented button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    const rows = tab === 'upcoming' ? upcoming : past;
    $('#blist').innerHTML = rows.length ? `<div class="card">${rows.map(item).join('')}</div>`
      : emptyState(tab === 'upcoming' ? 'calendar' : 'clock',
        tab === 'upcoming' ? 'You have no upcoming sessions.' : 'No past sessions yet.',
        tab === 'upcoming' ? '<a class="btn" href="#/book">Book a session</a>' : '');
  };
  draw();
  app.onclick = async (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { tab = t.dataset.tab; draw(); return; }
    const id = e.target.closest('[data-cancel]')?.dataset.cancel;
    if (!id || !confirm('Cancel this session?')) return;
    try {
      await api(`/api/bookings/${id}/cancel`, { method: 'POST' });
      toast('Booking cancelled.');
      viewMyBookings();
    } catch (ex) { toast(ex.message, true); }
  };
}

function planHtml(p) {
  return `
    ${p.goal ? `<div class="card" style="margin-bottom:16px"><label>Goal</label><b>${esc(p.goal)}</b></div>` : ''}
    <div class="grid c2">${p.days.map((d) => `
      <div class="card plan-day"><h3>${esc(d.name || 'Workout')}</h3>
        ${d.exercises.map((e) => `<div class="ex"><b>${esc(e.name)}</b>
          <span class="meta">${[e.sets && e.reps ? `${esc(e.sets)} × ${esc(e.reps)}` : esc(e.sets || e.reps), esc(e.weight), e.rest ? `rest ${esc(e.rest)}` : ''].filter(Boolean).join(' · ')}</span>
          ${e.notes ? `<span class="note">${esc(e.notes)}</span>` : ''}</div>`).join('') || '<p class="muted">Rest day</p>'}
      </div>`).join('')}
    </div>
    ${p.notes ? `<div class="card section"><h3>Coach notes</h3><p style="white-space:pre-wrap">${esc(p.notes)}</p></div>` : ''}`;
}
async function viewMyPlan() {
  const p = await api('/api/my/plan');
  app.innerHTML = p
    ? `<div class="page-head"><div><h1>${esc(p.title)}</h1><p class="muted">Updated ${new Date(p.updated_at + 'Z').toLocaleDateString()}</p></div></div>${planHtml(p)}`
    : `<div class="page-head"><h1>My plan</h1></div>${emptyState('dumbbell', "Your coach hasn't posted your plan yet.", '<a class="btn" href="#/book">Book your first session</a>')}`;
}

// ---------- trainer ----------
async function viewAdmin() {
  const [o, list] = await Promise.all([api('/api/admin/overview'), api('/api/admin/bookings')]);
  app.innerHTML = `
    <div class="page-head"><div><h1>Dashboard</h1><p class="muted">Hi Coach 👋 here's who you have coming up.</p></div>
      <a class="btn" href="#/admin/schedule">Add available times</a></div>
    <div class="grid c4">
      <div class="stat accent">${o.week}<small>Booked next 7 days</small></div>
      <div class="stat">${o.upcoming}<small>All upcoming</small></div>
      <div class="stat">${o.openSlots}<small>Open slots</small></div>
      <div class="stat">${o.clients}<small>Clients</small></div>
    </div>
    <div class="card section">
      <div class="tabs"><button class="tab active" data-scope="upcoming">Upcoming</button><button class="tab" data-scope="past">Past</button></div>
      <div id="blist"></div>
    </div>
    ${passwordCard()}`;
  bindPasswordCard();
  const dayLabel = (d) => {
    const k = new Date(d).toDateString();
    if (k === new Date().toDateString()) return `Today · ${fmtDay(d)}`;
    if (k === new Date(Date.now() + 864e5).toDateString()) return `Tomorrow · ${fmtDay(d)}`;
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
            <a class="btn ghost sm" href="#/admin/clients/${b.client_id}">Workout plan</a>
            ${b.status === 'confirmed' && new Date(b.starts_at) > new Date() ? `<button class="btn danger sm" data-cancel="${b.id}">Cancel</button>` : ''}
          </div></div>`).join('')}</div>`).join('') : '<div class="empty">No sessions booked yet.</div>';
  };
  draw(list);
  app.onclick = async (e) => {
    const tab = e.target.closest('.tab');
    if (tab) {
      $$('.tab').forEach((t) => t.classList.toggle('active', t === tab));
      draw(await api('/api/admin/bookings?scope=' + tab.dataset.scope));
    }
    const id = e.target.closest('[data-cancel]')?.dataset.cancel;
    if (id && confirm('Cancel this booking? The client will see it as cancelled by you.')) {
      try { await api(`/api/bookings/${id}/cancel`, { method: 'POST' }); toast('Booking cancelled.'); viewAdmin(); }
      catch (ex) { toast(ex.message, true); }
    }
  };
}

async function viewSchedule(keep) {
  const slots = await api('/api/admin/slots');
  const selectedDay = typeof keep === 'string' ? keep : null;
  const DAYS = [['Mon', 1], ['Tue', 2], ['Wed', 3], ['Thu', 4], ['Fri', 5], ['Sat', 6], ['Sun', 0]];
  const RANGES = [[1, '1 week'], [2, '2 weeks'], [4, '4 weeks'], [8, '8 weeks']];
  let days = new Set([1, 2, 3, 4, 5]);
  let weeks = 4;
  let times = ['06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'];
  let onTimes = new Set(['07:00', '08:00', '17:00', '18:00', '19:00']);

  app.innerHTML = `
    <div class="page-head"><div><h1>Schedule</h1><p class="muted">Tap a day to see its times and who booked them. Add new times below.</p></div></div>
    <div class="book-grid"><div class="card cal" id="cal"></div><div class="card times" id="times"></div></div>
    <div class="card section"><h2>Add available times</h2>
      <form id="f">
        <div class="field"><label>1. Which days of the week?</label><div class="chips" id="wd"></div></div>
        <div class="field"><label>2. Which start times? Tap to switch on or off</label><div class="chips" id="hrs"></div>
          <div class="row" style="margin-top:10px;align-items:end"><div class="field" style="flex:0 1 150px"><label>Another time</label><input type="time" id="extra"></div>
            <button class="btn ghost sm" type="button" id="addExtra" style="flex:0 0 auto;margin-bottom:14px">+ Add</button></div></div>
        <div class="field"><label>3. For how long should these repeat?</label><div class="chips" id="rng"></div></div>
        <div class="field" style="max-width:220px"><label>Length of each session (minutes)</label><select name="dur"><option>30</option><option selected>60</option><option>90</option><option>120</option></select></div>
        <p class="preview" id="pv"></p><p class="error"></p>
        <button class="btn" type="submit">Add these times</button>
      </form>
    </div>`;

  // --- calendar of existing times ---
  const drawDay = (day, list) => {
    $('#times').innerHTML = list && list.length
      ? `<h3>${fmtDay(list[0].starts_at)}</h3><p class="muted">${list.filter((s) => s.booked_by).length} booked, ${list.filter((s) => !s.booked_by).length} free</p>
         ${list.map((s) => `<div class="time-row${s.booked_by ? ' booked' : ''}"><b>${fmtTime(s.starts_at)}</b>
           <span>${s.booked_by ? `Booked by <b>${esc(s.booked_by)}</b>` : 'Free'}</span>
           ${s.booked_by ? '' : `<button type="button" class="btn danger sm" data-del="${s.id}">Remove</button>`}</div>`).join('')}`
      : `<h3>No times yet</h3><p class="muted">${slots.length ? 'Tap a day with a dot.' : 'Use the form below to add your first times.'}</p>`;
  };
  calendarWidget($('#cal'), slots, { selected: selectedDay, mark: (list) => list.some((s) => s.booked_by), onPick: drawDay });

  // --- form: day chips, time chips, range ---
  const drawChips = () => {
    $('#wd').innerHTML = DAYS.map(([n, i]) => `<span class="chip${days.has(i) ? ' on' : ''}" data-d="${i}">${n}</span>`).join('');
    $('#hrs').innerHTML = times.map((t) => `<span class="chip${onTimes.has(t) ? ' on' : ''}" data-t="${t}">${t}</span>`).join('');
    $('#rng').innerHTML = RANGES.map(([n, l]) => `<span class="chip${weeks === n ? ' on' : ''}" data-w="${n}">${l}</span>`).join('');
    const n = starts().length;
    $('#pv').textContent = days.size && onTimes.size
      ? `This will add up to ${n} time${n === 1 ? '' : 's'} over the next ${weeks} week${weeks === 1 ? '' : 's'}.`
      : 'Pick at least one day and one time.';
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
    if (!list.length) throw new Error('Pick at least one day and one time.');
    if (list.length > 500) throw new Error(`That is ${list.length} times, the most you can add at once is 500. Pick fewer days, times or weeks.`);
    const r = await api('/api/admin/slots', { method: 'POST', body: { starts: list, duration_min: Number(d.dur) } });
    toast(`Added ${r.added} time${r.added === 1 ? '' : 's'}.`);
    viewSchedule(dayKey(list[0]));
  });
  app.onclick = async (e) => {
    const id = e.target.closest('[data-del]')?.dataset.del;
    if (!id) return;
    const day = $('#cal .cal-day.sel')?.dataset.day;
    try { await api('/api/admin/slots/' + id, { method: 'DELETE' }); toast('Time removed.'); viewSchedule(day); }
    catch (ex) { toast(ex.message, true); }
  };
}

async function viewClients() {
  const list = await api('/api/admin/clients');
  app.innerHTML = `
    <div class="page-head"><div><h1>Clients & plans</h1><p class="muted">Open a client to write their personal workout plan. They see it in their app.</p></div>
      <input id="q" placeholder="Search clients…" style="max-width:280px"></div>
    <div class="card" id="cl"></div>`;
  const draw = (q = '') => {
    const rows = list.filter((c) => (c.name + c.email).toLowerCase().includes(q.toLowerCase()));
    $('#cl').innerHTML = rows.length ? rows.map((c) => `
      <div class="list-item"><div><h3>${esc(c.name)}</h3>
        <span class="muted">${esc(c.email)}${c.phone ? ' · ' + esc(c.phone) : ''} · ${c.sessions} session${c.sessions === 1 ? '' : 's'}</span></div>
        <div class="row" style="flex:0 0 auto;align-items:center">
          ${c.plan_updated ? `<span class="badge ok">Plan updated ${new Date(c.plan_updated + 'Z').toLocaleDateString()}</span>` : '<span class="badge warn">No plan yet</span>'}
          <a class="btn sm" href="#/admin/clients/${c.id}">${c.plan_updated ? 'Edit plan' : 'Create plan'}</a></div></div>`).join('')
      : '<div class="empty">No clients yet. When people sign up they appear here.</div>';
  };
  $('#q').oninput = (e) => draw(e.target.value);
  draw();
}

async function viewPlanEditor(id) {
  const { client, plan } = await api(`/api/admin/clients/${id}/plan`);
  const p = plan || { title: `${client.name.split(' ')[0]}'s plan`, goal: '', notes: '',
    days: [{ name: 'Day 1 — Upper body', exercises: [{ name: '', sets: '3', reps: '10', weight: '', rest: '90s', notes: '' }] }] };

  const exRow = (e = {}) => `
    <div class="ex-edit">
      <input class="name" placeholder="Exercise (e.g. Bench press)" data-k="name" value="${esc(e.name)}">
      <input placeholder="Sets" data-k="sets" value="${esc(e.sets)}">
      <input placeholder="Reps" data-k="reps" value="${esc(e.reps)}">
      <input placeholder="Weight" data-k="weight" value="${esc(e.weight)}">
      <input placeholder="Rest" data-k="rest" value="${esc(e.rest)}">
      <button type="button" class="icon-btn" data-rm-ex title="Remove">✕</button>
      <input class="notes" placeholder="Notes / cues (optional)" data-k="notes" value="${esc(e.notes)}">
    </div>`;
  const dayBox = (d = { name: '', exercises: [{}] }) => `
    <div class="card plan-day-edit section">
      <div class="row" style="align-items:center"><input class="day-name" placeholder="Day name (e.g. Day 2 — Legs)" value="${esc(d.name)}" style="font-weight:700">
        <button type="button" class="btn danger sm" data-rm-day style="flex:0 0 auto">Remove day</button></div>
      <div class="exs" style="margin-top:14px">${(d.exercises.length ? d.exercises : [{}]).map(exRow).join('')}</div>
      <button type="button" class="btn ghost sm" data-add-ex>+ Add exercise</button>
    </div>`;

  app.innerHTML = `
    <div class="page-head"><div><a href="#/admin/clients" class="muted">← Clients</a><h1>Plan for ${esc(client.name)}</h1>
      <p class="muted">${esc(client.email)}</p></div>
      <div class="row" style="flex:0 0 auto"><button class="btn ghost" id="preview">Preview</button><button class="btn" id="save">Save plan</button></div></div>
    <div class="card">
      <div class="row"><div class="field"><label>Plan title</label><input id="title" value="${esc(p.title)}"></div>
        <div class="field"><label>Goal</label><input id="goal" value="${esc(p.goal)}" placeholder="e.g. Lose 8 kg, first pull-up"></div></div>
      <div class="field"><label>Coach notes (nutrition, cardio, reminders…)</label><textarea id="notes">${esc(p.notes)}</textarea></div>
    </div>
    <div id="days">${p.days.map(dayBox).join('')}</div>
    <button class="btn ghost section" id="add-day">+ Add training day</button>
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
    if (e.target.closest('[data-rm-day]') && confirm('Remove this day?')) { e.target.closest('.plan-day-edit').remove(); dirty = true; }
  };
  $('#add-day').onclick = () => { $('#days').insertAdjacentHTML('beforeend', dayBox({ name: `Day ${$$('.plan-day-edit').length + 1}`, exercises: [{}] })); dirty = true; };
  $('#preview').onclick = () => {
    $('#pv').innerHTML = `<div class="section"><h2>What ${esc(client.name.split(' ')[0])} sees</h2><h1>${esc($('#title').value)}</h1>${planHtml(collect())}</div>`;
    $('#pv').scrollIntoView({ behavior: 'smooth' });
  };
  $('#save').onclick = async () => {
    try { await api(`/api/admin/clients/${id}/plan`, { method: 'PUT', body: collect() }); dirty = false; toast('Plan saved — client can see it now.'); }
    catch (ex) { toast(ex.message, true); }
  };
  window.onbeforeunload = () => (dirty ? true : undefined);
}

async function viewServices() {
  const list = await api('/api/admin/services');
  const form = (s = {}) => `
    <form class="card svc-form" style="margin-bottom:16px">
      <input type="hidden" name="id" value="${s.id || ''}">
      <div class="row"><div class="field"><label>Name</label><input name="name" value="${esc(s.name)}" required></div>
        <div class="field" style="flex:0 1 140px"><label>Price</label><input name="price" type="number" step="0.01" min="0.5" value="${s.price_cents ? (s.price_cents / 100).toFixed(2) : ''}" required></div>
        <div class="field" style="flex:0 1 140px"><label>Minutes</label><input name="duration_min" type="number" min="15" step="5" value="${s.duration_min || 60}"></div></div>
      <div class="field"><label>Description</label><input name="description" value="${esc(s.description)}"></div>
      <div class="row" style="align-items:center"><label style="flex:0 0 auto;display:flex;gap:8px;align-items:center;margin:0">
        <input type="checkbox" name="active" style="width:auto" ${s.active === 0 ? '' : 'checked'}> Visible to clients</label>
        <span class="error"></span><button class="btn sm" type="submit" style="flex:0 0 auto">${s.id ? 'Save' : 'Add service'}</button></div>
    </form>`;
  app.innerHTML = `
    <div class="page-head"><div><h1>Services & prices</h1><p class="muted">What clients can book and what it costs.</p></div></div>
    ${list.map(form).join('')}<h2 class="section">New service</h2>${form()}`;
  $$('.svc-form').forEach((f) => onSubmit(f, async (d) => {
    await api('/api/admin/services', { method: 'POST', body: {
      id: d.id || undefined, name: d.name, description: d.description, duration_min: Number(d.duration_min),
      price_cents: Math.round(Number(d.price) * 100), active: !!d.active } });
    toast('Saved.'); viewServices();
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
  router();
})();
