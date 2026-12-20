// ── Cipher main window ──
const state = {
  status: null,
  view: 'vault',
  query: '',
  passwords: [],
  notes: [],
  tags: [],
  logs: [],
  settings: null,
  flags: new Map(),
  vaultFilter: 'all',
  vaultTag: '',
  selectedId: null,
  revealed: new Set(),
  bulk: null,          // Set of selected login ids while select mode is on
  bulkAnchor: null,    // last toggled id, for Shift+click ranges
  noteTag: 'all',
  logFilter: 'all',
  hotkey: null,
  recording: null,
  gen: { mode: 'random', value: '', history: [] }
};

const VIEWS = {
  vault: { title: 'Passwords', search: 'Search passwords' },
  notes: { title: 'Secure notes', search: 'Search notes' },
  tags: { title: 'Tags', search: null },
  generator: { title: 'Generator', search: null },
  health: { title: 'Health', search: null },
  activity: { title: 'Activity', search: 'Search activity' },
  settings: { title: 'Settings', search: null }
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
let statusTimer = null;
let lastActivityPing = 0;

// ════════════════════════ BOOT & AUTH ════════════════════════
document.addEventListener('DOMContentLoaded', boot);

async function boot() {
  hydrateIcons();
  hydrateBrand();
  bindStatic();
  onUnauthorized = () => showLock('Your vault was locked.');
  bridge.on('vault-locked', () => showLock());
  bridge.on('hotkey-status', s => { state.hotkey = s; renderHotkey(); });
  bridge.on('update-status', s => { state.update = s; renderUpdate(); });
  state.hotkey = await bridge.invoke('hotkey-get').catch(() => null);
  renderHotkey();

  let tries = 0;
  for (;;) {
    try {
      state.status = await api('/api/status');
      break;
    } catch (e) {
      tries += 1;
      if (tries === 12) $('#boot-text').textContent = 'Still waiting for the backend… check valtr_backend.log if this persists.';
      await sleep(500);
    }
  }
  if (state.status.is_unlocked) enterApp();
  else showLock();
}

function showScreen(id) {
  for (const s of ['screen-boot', 'screen-lock', 'screen-app']) $('#' + s).classList.toggle('hidden', s !== id);
}

async function showLock(reason = '') {
  Tour.close();
  clearInterval(statusTimer);
  cancelHotkeyRecording();
  closeAllModals();
  // Drop decrypted data from memory and the DOM
  state.passwords = [];
  state.notes = [];
  state.logs = [];
  state.revealed.clear();
  state.bulk = null;
  $('#vault-list').innerHTML = '';
  $('#vault-detail').innerHTML = '';
  $('#notes-grid').innerHTML = '';
  $('#log-body').innerHTML = '';

  try { state.status = await api('/api/status'); } catch (e) { /* keep last known */ }
  const setup = state.status && !state.status.is_setup;
  $$('.setup-only').forEach(el => el.classList.toggle('hidden', !setup));
  $$('.unlock-only').forEach(el => el.classList.toggle('hidden', setup));
  $('#lock-title').textContent = setup ? 'Create your vault' : 'Unlock Cipher';
  $('#lock-sub').textContent = setup
    ? 'Choose a strong master password. It encrypts everything and never leaves this device.'
    : (reason || 'Enter your master password to open your vault.');
  $('#lock-submit-text').textContent = setup ? 'Create vault' : 'Unlock';
  $('#master-input').setAttribute('autocomplete', setup ? 'new-password' : 'current-password');
  $('#master-input').value = '';
  $('#master-confirm').value = '';
  $('#lock-error').textContent = '';
  updateRequirements();
  showScreen('screen-lock');
  if (!setup && state.status?.lockout_seconds > 0) { startLockout(state.status.lockout_seconds); return; }
  setTimeout(() => (setup ? $('#setup-name') : $('#master-input')).focus(), 50);
}

// Too many wrong master passwords: the form stays shut until the backend's wait is over
let cancelLockout = null;
function startLockout(seconds) {
  if (cancelLockout) cancelLockout();
  const input = $('#master-input');
  const btn = $('#lock-submit');
  input.value = '';
  input.disabled = true;
  btn.disabled = true;
  $('#lock-form').classList.add('locked-out');
  cancelLockout = runLockout(seconds, (left) => {
    $('#lock-error').textContent = `Too many wrong attempts. Try again in ${fmtCountdown(left)}.`;
    $('#lock-submit-text').textContent = `Try again in ${fmtCountdown(left)}`;
  }, endLockout);
}
function endLockout() {
  if (cancelLockout) cancelLockout();
  cancelLockout = null;
  $('#lock-form').classList.remove('locked-out');
  $('#master-input').disabled = false;
  $('#lock-submit').disabled = false;
  $('#lock-submit-text').textContent = 'Unlock';
  $('#lock-error').textContent = '';
  if (!$('#screen-lock').classList.contains('hidden')) $('#master-input').focus();
}

function passwordRequirements(pw) {
  return {
    len: pw.length >= 8,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    digit: /[0-9]/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw)
  };
}

function updateRequirements() {
  const reqs = passwordRequirements($('#master-input').value);
  $$('#req-list li').forEach(li => li.classList.toggle('ok', reqs[li.dataset.req]));
}

async function handleLockSubmit(e) {
  e.preventDefault();
  const setup = !state.status?.is_setup;
  const password = $('#master-input').value;
  const err = $('#lock-error');
  err.textContent = '';

  if (setup) {
    const name = $('#setup-name').value.trim();
    if (!name) { err.textContent = 'Enter your name.'; return; }
    if (!Object.values(passwordRequirements(password)).every(Boolean)) { err.textContent = 'Your master password doesn\'t meet all the requirements yet.'; return; }
    if (password !== $('#master-confirm').value) { err.textContent = 'The passwords don\'t match.'; return; }
  } else if (!password) {
    err.textContent = 'Enter your master password.';
    return;
  }

  const btn = $('#lock-submit');
  btn.disabled = true;
  $('#lock-submit-text').textContent = setup ? 'Creating…' : 'Unlocking…';
  try {
    if (setup) await api('/api/setup', { method: 'POST', body: { master_password: password, user_name: $('#setup-name').value.trim() } });
    else await api('/api/unlock', { method: 'POST', body: { master_password: password } });
    $('#master-input').value = '';
    $('#master-confirm').value = '';
    state.status = await api('/api/status');
    enterApp();
  } catch (ex) {
    btn.disabled = false;
    $('#lock-submit-text').textContent = setup ? 'Create vault' : 'Unlock';
    if (ex.status === 429) {
      const st = await api('/api/status').catch(() => null);
      startLockout(st?.lockout_seconds || 30);
      return;
    }
    err.textContent = ex.message;
    $('#master-input').select();
    return;
  }
  btn.disabled = false;
  $('#lock-submit-text').textContent = setup ? 'Create vault' : 'Unlock';
}

async function enterApp() {
  if (cancelLockout) endLockout();
  showScreen('screen-app');
  clearInterval(statusTimer);
  statusTimer = setInterval(pollStatus, 15000);
  state.revision = state.status?.revision;
  await loadAll();
  switchView(state.view);
  if (!Tour.isDone()) startTour();
}

// ════ FIRST-RUN TOUR ════
function tourSteps() {
  const hk = keycaps((state.hotkey && state.hotkey.hotkey) || 'ctrl+shift+l');
  const view = (v) => () => { if (state.view !== v) switchView(v); };
  return [
    { icon: 'vault', title: 'Welcome to Cipher', before: view('vault'),
      text: 'Your passwords live only on this PC, encrypted with your master password. This quick tour shows you around; it takes about a minute.' },
    { target: '#topbar-actions [data-action="new-entry"]', icon: 'plus', title: 'Add a login', before: view('vault'),
      text: 'Save a site, username and password. Cipher scores its strength, suggests tags and remembers when you set it, so it can tell you when it\'s time for a new one. Bringing passwords from a browser? Settings → Data → Import.' },
    { target: '#vault-list', icon: 'key', title: 'Your logins', before: view('vault'),
      html: '<p>Logins are grouped by tag, and anything overdue floats to the top. Click one to see it.</p><ul><li>The <b>lifetime bar</b> shows when the password was set and when it\'s due.</li><li>Several accounts on one site stay separate; you can merge or split them.</li></ul>' },
    // The right rail hides in narrow windows; the step is dropped then
    { target: '#vault-rail', optional: true, icon: 'gauge', title: 'At a glance', before: view('vault'),
      text: 'Overdue, due soon, weak and reused passwords, counted for you. Click a row to show just those logins.' },
    { target: '.quick-card', icon: 'keyboard', title: 'Quick access, from any app',
      html: `<p>Press ${hk} in a browser or any app. Cipher spots the site, puts its logins on top, and <b>types the one you pick</b> straight into the page.</p><p>Just signed up somewhere? Press it and the new login is already filled in for you to save.</p>` },
    { target: '[data-view="health"]', icon: 'shieldCheck', title: 'Health',
      text: 'Everything that needs attention, plus a breach check against Have I Been Pwned. Your passwords never leave the PC: only the first 5 characters of each one\'s hash are sent.' },
    { target: '[data-view="tags"]', icon: 'tag', title: 'Tags',
      text: 'Give tags a colour and icon, put several on a login, set how often a tag\'s passwords should change (or "don\'t care"), and let Cipher tag new logins by site.' },
    { target: '[data-view="generator"]', icon: 'sparkles', title: 'Generator',
      text: 'Make a strong password or passphrase in one click. Secure notes, just above, keep recovery codes and Wi-Fi keys encrypted too.' },
    { target: '[data-view="settings"]', icon: 'sliders', title: 'Settings',
      text: 'Import from your browser, start Cipher with Windows, change the hotkey or auto-lock time, check for updates, and watch this tour again.' },
    { target: '[data-action="lock"]', icon: 'lock', title: 'Locking',
      html: `<p>Lock Cipher here or with ${keycaps('ctrl+l')}; it also locks itself when you're away. After 5 wrong master passwords it makes you wait, longer each time.</p><p><b>There's no way to recover a forgotten master password</b>, so keep it somewhere safe.</p>` },
    { icon: 'check', title: 'You\'re all set', before: view('vault'),
      text: `Add your first login or import your passwords, then try quick access on a site you use.` }
  ];
}

async function startTour() {
  closeAllModals();
  if (state.view !== 'vault') switchView('vault');
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const onScreen = (sel) => { const r = $(sel)?.getBoundingClientRect(); return !!(r && r.width && r.height); };
  await Tour.start(tourSteps().filter(s => !s.optional || onScreen(s.target)));
}

// The backend bumps `revision` on every write. Anything saved elsewhere (the quick-access popup,
// an import) shows up here without a restart: checked on focus, on show and every 15 s.
let refreshing = false;
async function pollStatus() {
  if ($('#screen-app').classList.contains('hidden')) return;
  try {
    state.status = await api('/api/status');
  } catch (e) { return; /* backend restarting */ }
  if (!state.status.is_unlocked) { showLock('Locked after inactivity.'); return; }
  if (state.status.revision !== state.revision) await refreshData(state.status.revision);
}

async function refreshData(revision) {
  if (refreshing) return;
  refreshing = true;
  try {
    state.revision = revision;
    await loadAll();
    // Generator and Settings hold half-typed form input; everything else redraws from state
    if (['vault', 'notes', 'health', 'activity'].includes(state.view)) renderView();
  } finally {
    refreshing = false;
  }
}

function pingActivity() {
  if ($('#screen-app').classList.contains('hidden')) return;
  const now = Date.now();
  if (now - lastActivityPing < 45000) return;
  lastActivityPing = now;
  api('/api/activity', { method: 'POST' }).catch(() => {});
}

async function lockNow() {
  try { await bridge.invoke('lock-all'); } catch (e) { /* fall through */ }
  try { await api('/api/lock', { method: 'POST' }); } catch (e) { /* already locked */ }
  showLock('Vault locked.');
}

// ════════════════════════ DATA ════════════════════════
async function loadAll() {
  await Promise.all([loadPasswords(), loadNotes(), loadTags(), loadSettings()]);
  computeFlags();
}

async function loadPasswords() {
  try {
    state.passwords = await api('/api/passwords');
  } catch (e) {
    if (e.status !== 401) toast(e.message, 'error');
    return;
  }
  computeFlags();
  updateNavCounts();
}

function updateNavCounts() {
  const issues = [...state.flags.values()].filter(needsAttention).length;
  $('#nav-count-health').textContent = issues || '';
}

async function loadNotes() {
  try {
    state.notes = await api('/api/notes');
  } catch (e) { /* locked */ }
}

async function loadTags() {
  try {
    state.tagMeta = await api('/api/tag-meta');
    state.tags = state.tagMeta.map(t => t.name);
    setTagMeta(state.tagMeta);
  } catch (e) { /* locked */ }
}

const tagsOf = (p) => p.tags || (p.category ? [p.category] : []);
const hasTag = (p, t) => tagsOf(p).some(x => x.toLowerCase() === String(t).toLowerCase());

// A tag's look: its icon if it has one, otherwise a dot in its ink
function tagMark(t) {
  const i = tagIcon(t);
  return i ? `<span class="tag-mark" style="--line:${lineColor(t, state.lineTags)}">${icon(i)}</span>` : `<i class="tag-dot" style="--line:${lineColor(t, state.lineTags)}"></i>`;
}
function tagPill(t) {
  return `<span class="line-pill" style="--line:${lineColor(t, state.lineTags)}">${tagIcon(t) ? icon(tagIcon(t)) : '<i></i>'}${esc(t)}</span>`;
}

// Same matching as the backend's auto-tag rules: "*.edu" matches the host, a word matches part of it
function patternMatches(pattern, domain) {
  const pt = String(pattern || '').trim().toLowerCase(), d = String(domain || '').trim().toLowerCase();
  if (!pt || !d) return false;
  if (/[*?]/.test(pt)) {
    const re = (x) => new RegExp('^' + x.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
    return re(pt).test(d) || re('*.' + pt.replace(/^[*.]+/, '')).test(d);
  }
  return d.includes(pt);
}
function autoTagsFor(domain) {
  return (state.tagMeta || []).filter(t => (t.patterns || []).some(pt => patternMatches(pt, domain))).map(t => t.name);
}

async function loadSettings() {
  try {
    state.settings = await api('/api/settings');
    const name = state.settings.user_name || 'You';
    $('#me-name').textContent = name;
    $('#me-avatar').textContent = (name.trim()[0] || '?').toUpperCase();
  } catch (e) { /* locked */ }
}

const needsAttention = f => f.breached || f.weak || f.reused || f.expired;

function computeFlags() {
  const byKey = new Map();
  for (const p of state.passwords) for (const t of tagsOf(p)) if (!byKey.has(t.toLowerCase())) byKey.set(t.toLowerCase(), t);
  for (const t of state.tags || []) if (!byKey.has(t.toLowerCase())) byKey.set(t.toLowerCase(), t);
  state.lineTags = [...byKey.values()].sort((a, b) => a.localeCompare(b));
  const counts = new Map();
  for (const p of state.passwords) counts.set(p.password, (counts.get(p.password) || 0) + 1);
  state.flags = new Map(state.passwords.map(p => {
    // A tag rule ("Finance rotates every 90 days") overrides the ML lifetime
    const ttl = p.rule_ttl_days || p.ttl_days || 365;
    const remaining = ttl - daysSince(p.updated_at || p.created_at);
    // "Don't care": kept for the record, never rotated. Reuse still counts: a leak of this site
    // would expose every other site that shares the password.
    const dontCare = !!p.dont_care || !!p.rule_dont_care;
    return [p.id, {
      dontCare,
      ruleTag: p.rule_tag || null,
      weak: !dontCare && (p.strength_score ?? 1) < 0.5,
      reused: counts.get(p.password) > 1,
      reuseCount: counts.get(p.password),
      // Found in a known data breach. Counted even for "don't care" logins: attackers try leaked
      // passwords everywhere, so a leaked one shared with another site still matters.
      breached: (p.breach_count || 0) > 0,
      breachCount: p.breach_count || 0,
      breachChecked: !!p.breach_checked_at,
      expired: !dontCare && remaining <= 0,
      expiring: !dontCare && remaining > 0 && remaining <= 30,
      remaining,
      ttl
    }];
  }));
}

function personalWords() {
  const s = state.settings || {};
  return [s.user_name, s.pet_name, ...(s.custom_words || [])].filter(Boolean).flatMap(w => [w, ...String(w).split(/\s+/)]);
}

// ════════════════════════ NAVIGATION ════════════════════════
function switchView(view) {
  if (!VIEWS[view]) view = 'vault';
  if (state.view !== view) {
    state.query = '';
    $('#search').value = '';
  }
  cancelHotkeyRecording();
  if (view !== 'vault') state.bulk = null;
  state.view = view;
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  const meta = VIEWS[view];
  $('#view-title').textContent = meta.title;
  $('#search-wrap').classList.toggle('hidden', !meta.search);
  if (meta.search) $('#search').placeholder = meta.search;
  renderTopbarActions();
  renderView();
}

function renderView() {
  const v = state.view;
  if (v === 'vault') renderVault();
  else if (v === 'notes') renderNotes();
  else if (v === 'tags') renderTags();
  else if (v === 'generator') renderGenerator();
  else if (v === 'health') renderHealth();
  else if (v === 'activity') loadActivity();
  else if (v === 'settings') renderSettings();
}

function renderTopbarActions() {
  const host = $('#topbar-actions');
  const v = state.view;
  let html = '';
  if (v === 'vault') html = `<button class="btn btn-primary" data-action="new-entry">${icon('plus')}New login</button>`;
  else if (v === 'notes') html = `<button class="btn btn-primary" data-action="new-note">${icon('plus')}New note</button>`;
  else if (v === 'tags') html = `<button class="btn btn-primary" data-action="new-tag">${icon('plus')}New tag</button>`;
  else if (v === 'activity') html = `<button class="btn" data-action="refresh-activity">${icon('refresh')}Refresh</button>`;
  host.innerHTML = html;
  $('#view-sub').textContent = '';
}

// ════════════════════════ PASSWORDS ════════════════════════
// The 4th field hides a filter from the chip row unless it is the active one (the right rail links to it)
const VAULT_FILTERS = [
  ['all', 'All', () => true],
  ['weak', 'Weak', f => f.weak],
  ['reused', 'Reused', f => f.reused],
  ['expiring', 'Due soon', f => f.expiring],
  ['dontcare', "Don't care", f => f.dontCare, true],
  ['overdue', 'Overdue', f => f.expired, true],
  ['breached', 'Breached', f => f.breached, true]
];

const lineFor = (p) => lineColor(p.category, state.lineTags);

// A login's mark in lists: its site's initial on a tile tinted with its tag's colour
function siteTile(p, size = '') {
  const letter = (siteLabel(p.domain).replace(/[^a-z0-9]/gi, '')[0] || '?').toUpperCase();
  return `<span class="site-tile ${size}" style="--line:${lineFor(p)}" aria-hidden="true">${esc(letter)}</span>`;
}

// Each status's plain name and tone, used on the rail and the Health board
const SERVICE = {
  breached: { label: 'Breached', tone: 'bad', test: f => f.breached },
  overdue: { label: 'Overdue', tone: 'bad', test: f => f.expired },
  expiring: { label: 'Due soon', tone: 'warn', test: f => f.expiring },
  weak: { label: 'Weak', tone: 'bad', test: f => f.weak },
  reused: { label: 'Reused', tone: 'warn', test: f => f.reused },
  dontcare: { label: "Don't care", tone: 'out', test: f => f.dontCare }
};

// Overdue logins first, then each tag's line (untagged last); inside a line, soonest due first
// The tag a login is listed under: the filtered tag while a tag filter is on, otherwise its main tag
function groupTag(p) {
  if (state.vaultTag && state.vaultTag !== '__none__') return tagsOf(p).find(t => t.toLowerCase() === state.vaultTag.toLowerCase()) || p.category;
  return p.category;
}
function vaultGroupKey(p) {
  if ((state.flags.get(p.id) || {}).expired) return '0';
  const t = groupTag(p);
  return t ? '1' + t.toLowerCase() : '2';
}
function vaultOrder(a, b) {
  const ga = vaultGroupKey(a), gb = vaultGroupKey(b);
  if (ga !== gb) return ga < gb ? -1 : 1;
  const fa = state.flags.get(a.id) || {}, fb = state.flags.get(b.id) || {};
  if (!!fa.dontCare !== !!fb.dontCare) return fa.dontCare ? 1 : -1;
  if (!fa.dontCare && fa.remaining !== fb.remaining) return fa.remaining - fb.remaining;
  return siteLabel(a.domain).localeCompare(siteLabel(b.domain)) || a.username.localeCompare(b.username);
}

function shortDays(n) {
  if (n < 60) return `${n}<small>d</small>`;
  if (n < 365) return `${Math.round(n / 30)}<small>mo</small>`;
  return `${Math.round(n / 36.5) / 10}<small>y</small>`;
}

function filteredPasswords() {
  const q = state.query.trim().toLowerCase();
  const filter = VAULT_FILTERS.find(f => f[0] === state.vaultFilter) || VAULT_FILTERS[0];
  return state.passwords
    .filter(p => filter[2](state.flags.get(p.id) || {}))
    .filter(p => !state.vaultTag || (state.vaultTag === '__none__' ? !tagsOf(p).length : hasTag(p, state.vaultTag)))
    .filter(p => !q || p.domain.toLowerCase().includes(q) || p.username.toLowerCase().includes(q) || tagsOf(p).some(t => t.toLowerCase().includes(q)))
    .sort(vaultOrder);
}

function renderVault() {
  const all = [...state.flags.values()];
  const overdue = all.filter(f => f.expired).length;
  const soon = all.filter(f => f.expiring).length;
  $('#view-sub').textContent = !state.passwords.length ? ''
    : [`${state.passwords.length} saved`, overdue && `${overdue} overdue`, soon && `${soon} due soon`].filter(Boolean).join(' · ');
  renderVaultFilters();
  renderVaultRail();
  const list = $('#vault-list');
  const items = filteredPasswords();

  $('.vault').classList.toggle('is-empty', !state.passwords.length);
  if (!state.passwords.length) {
    list.innerHTML = '';
    $('#vault-detail').innerHTML = `
      <div class="empty" style="height:100%">
        <div class="empty-icon">${icon('key')}</div>
        <h3>Your vault is empty</h3>
        <p>Save your first login, or bring everything over from your browser with a CSV export.</p>
        <div class="row">
          <button class="btn btn-primary" data-action="new-entry">${icon('plus')}Add a login</button>
          <button class="btn" data-action="import">${icon('upload')}Import CSV</button>
        </div>
      </div>`;
    return;
  }

  if (!items.length) {
    if (state.bulk) state.bulk.clear();
    renderBulkBar(items);
    list.innerHTML = `<div class="empty"><div class="empty-icon">${icon('search')}</div><h3>No matches</h3><p>Try a different search or filter.</p></div>`;
    state.selectedId = null;
    renderDetail();
    return;
  }

  if (!items.some(p => p.id === state.selectedId)) state.selectedId = items[0].id;
  if (state.bulk) {
    const visible = new Set(items.map(p => p.id));
    for (const id of [...state.bulk]) if (!visible.has(id)) state.bulk.delete(id);
  }
  renderBulkBar(items);

  // Group runs: each group is drawn as one line, with a station per login
  const groups = [];
  for (const p of items) {
    const key = vaultGroupKey(p);
    if (!groups.length || groups[groups.length - 1].key !== key) groups.push({ key, items: [] });
    groups[groups.length - 1].items.push(p);
  }
  let html = '';
  for (const g of groups) {
    const first = g.items[0];
    const over = g.key === '0';
    const gt = groupTag(first);
    const name = over ? 'Overdue' : gt || 'No tag';
    const ink = lineColor(gt, state.lineTags);
    const mark = over ? icon('clock') : gt && tagIcon(gt) ? `<b class="lh-ico" style="--line:${ink}">${icon(tagIcon(gt))}</b>` : `<i style="--line:${ink}"></i>`;
    html += `<div class="line-head ${over ? 'overdue' : ''}">${mark}<span>${esc(name)}</span><em>${g.items.length}</em></div>`;
    g.items.forEach((p) => {
      const f = state.flags.get(p.id) || {};
      const picked = state.bulk?.has(p.id);
      const cls = [
        p.id === state.selectedId && !state.bulk && 'selected',
        picked && 'picked',
        f.dontCare && 'dont-care',
        f.expired && 'is-overdue',
        f.expiring && 'is-soon'
      ].filter(Boolean).join(' ');
      const dots = (f.breached ? `<span class="flag-ico" title="Found in ${fmtCount(f.breachCount)} data breaches">${icon('alert')}</span>` : '') + (f.weak ? '<span class="flag-dot bad" title="Weak password"></span>' : '') + (f.reused ? '<span class="flag-dot warn" title="Reused password"></span>' : '');
      const fig = f.dontCare
        ? `<span class="entry-fig" title="Don't care: not tracked for rotation">${icon('moon')}</span>`
        : f.expired
          ? `<span class="entry-fig" title="Overdue by ${humanDays(-f.remaining)}">${shortDays(-f.remaining)}<small> late</small></span>`
          : `<span class="entry-fig" title="Due in ${humanDays(f.remaining)}">${shortDays(f.remaining)}</span>`;
      html += `
      <button class="entry ${cls}" data-action="select-entry" data-id="${p.id}" ${state.bulk ? `aria-pressed="${!!picked}"` : ''}>
        ${state.bulk ? `<span class="pick-box">${picked ? icon('check') : ''}</span>` : siteTile(p)}
        <span class="entry-text">
          <span class="entry-title">${esc(p.domain)}</span>
          <span class="entry-sub">${esc(p.username)}</span>
        </span>
        <span class="entry-end"><span class="entry-flags">${dots}</span>${fig}</span>
      </button>`;
    });
  }
  list.innerHTML = html;
  renderDetail();
}

function renderVaultFilters() {
  const counts = {};
  for (const [key, , test] of VAULT_FILTERS) counts[key] = state.passwords.filter(p => test(state.flags.get(p.id) || {})).length;
  let html = VAULT_FILTERS.filter(([key, , , hidden]) => !hidden || state.vaultFilter === key).map(([key, label]) =>
    `<button class="chip ${state.vaultFilter === key ? 'active' : ''}" data-action="vault-filter" data-filter="${key}">${label}<span class="count">${counts[key]}</span></button>`
  ).join('');
  // Tag menu: every tag with how many logins carry it
  const tags = state.lineTags || [];
  if (tags.length) {
    const untagged = state.passwords.filter(p => !tagsOf(p).length).length;
    const opts = tags.map(t => `<option value="${esc(t)}" ${state.vaultTag.toLowerCase() === t.toLowerCase() ? 'selected' : ''}>${esc(t)} (${state.passwords.filter(p => hasTag(p, t)).length})</option>`).join('')
      + (untagged ? `<option value="__none__" ${state.vaultTag === '__none__' ? 'selected' : ''}>No tag (${untagged})</option>` : '');
    const active = !!state.vaultTag;
    html += `<span class="chip chip-tag ${active ? 'active' : ''}" ${active && state.vaultTag !== '__none__' ? `style="--line:${lineColor(state.vaultTag, tags)}"` : ''}>${active && state.vaultTag !== '__none__' ? tagMark(state.vaultTag) : icon('tag')}<select id="vault-tag-select" aria-label="Filter by tag"><option value="">All tags</option>${opts}</select>${icon('chevronDown')}</span>`;
    if (active) html += `<button class="chip chip-clear" data-action="clear-vault-tag" title="Show every tag" aria-label="Clear tag filter">${icon('x')}</button>`;
  }
  html += `<button class="chip chip-select ${state.bulk ? 'active' : ''}" data-action="bulk-toggle" title="${state.bulk ? 'Done selecting (Esc)' : 'Select several logins (or Ctrl+click a row)'}">${icon('check')}${state.bulk ? 'Done' : 'Select'}</button>`;
  $('#vault-filters').innerHTML = html;
  $('#vault-tag-select')?.addEventListener('change', (e) => { state.vaultTag = e.target.value; renderVault(); });
}

// Vault health, averaged over the logins you care about: strength, discounted for reuse and overdue rotation
function healthScore(pws = state.passwords) {
  const cared = pws.filter(p => !state.flags.get(p.id)?.dontCare);
  const score = cared.length ? Math.round(cared.reduce((acc, p) => {
    const f = state.flags.get(p.id) || {};
    let s = p.strength_score ?? 0.5;
    if (f.reused) s *= 0.6;
    if (f.expired) s *= 0.8;
    if (f.breached) s *= 0.3;
    return acc + s;
  }, 0) / cared.length * 100) : 100;
  const tone = score >= 75 ? 'good' : score >= 50 ? 'warn' : 'bad';
  const grade = !pws.length ? 'No data' : score >= 85 ? 'Excellent' : score >= 70 ? 'Good' : score >= 50 ? 'Fair' : 'At risk';
  const issues = pws.filter(p => needsAttention(state.flags.get(p.id) || {})).length;
  return { score, tone, grade, issues, dontCareCount: pws.length - cared.length };
}

// Status rows on the rail and the Health board; Breached shows once a breach check has run
function railKeys() {
  const checked = state.passwords.some(p => p.breach_checked_at);
  return [...(checked ? ['breached'] : []), 'overdue', 'expiring', 'weak', 'reused', 'dontcare'];
}

function fmtCount(n) {
  return n >= 1e6 ? `${Math.round(n / 1e5) / 10}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : Number(n).toLocaleString();
}

// Right rail: one health card (score, then what needs doing, each a filter) and the next few due
function renderVaultRail() {
  const host = $('#vault-rail');
  if (!host) return;
  const pws = state.passwords;
  const fl = (p) => state.flags.get(p.id) || {};
  const h = healthScore();
  const next = pws.filter(p => !fl(p).dontCare && !fl(p).expired).sort((a, b) => fl(a).remaining - fl(b).remaining).slice(0, 3);
  const n = (key) => pws.filter(p => SERVICE[key].test(fl(p))).length;
  const row = (key) => {
    const count = n(key);
    const tone = key === 'dontcare' || !count ? 'zero' : SERVICE[key].tone;
    const active = state.vaultFilter === key;
    return `<button class="rail-row ${active ? 'active' : ''}" data-action="vault-filter" data-filter="${active ? 'all' : key}" aria-pressed="${active}">
      <span>${SERVICE[key].label}</span><b class="tone-${tone}">${count}</b></button>`;
  };
  host.innerHTML = `
    <section class="tile-card">
      <button class="health-head" data-action="goto-health" title="Open the full health report">
        <span class="health-score tone-${h.tone}">${pws.length ? h.score : '–'}</span>
        <span class="health-grade"><b>${h.grade}</b><small>Vault health</small></span>
        ${icon('chevronRight')}
      </button>
      <div class="health-bar"><i class="bg-${h.tone}" style="width:${pws.length ? h.score : 0}%"></i></div>
      <div class="rail-rows">
        ${railKeys().map(row).join('')}
      </div>
    </section>
    <section class="tile-card">
      <h3>Due next</h3>
      ${next.length ? next.map(p => `<button class="arrival ${fl(p).expiring ? 'soon' : ''}" data-action="select-entry" data-id="${p.id}">${siteTile(p, 'sm')}<span>${esc(p.domain)}${sameSiteAccounts(p).length ? `<small>${esc(splitUsernames(p.username)[0] || p.username)}</small>` : ''}</span><b>${shortDays(fl(p).remaining)}</b></button>`).join('')
        : '<p class="rail-empty">Nothing is waiting for rotation.</p>'}
    </section>`;
}

function shortDate(ms) {
  const d = new Date(ms);
  const opts = { day: 'numeric', month: 'short' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString(undefined, opts);
}

// Rotation lifetime: one bar from the day the password was set to the day it's due, on a plain linear
// scale, with a Today marker. Overdue logins stretch the scale to today and the late stretch turns red.
// Labels never share a spot: Changed and Due hang below the bar, Today rides above it.
const HEADS_UP_DAYS = 15;
function journeyHtml(p, f) {
  if (f.dontCare) {
    return `<section class="journey out"><div class="journey-top"><span class="journey-big">Not tracked</span>
      <span>Marked "don't care": no rotation reminders and no Motion task. Still checked for reuse.</span></div></section>`;
  }
  const DAY = 864e5;
  const now = Date.now();
  const start = new Date(p.updated_at || p.created_at).getTime();
  const due = start + f.ttl * DAY;
  const heads = due - HEADS_UP_DAYS * DAY;
  const endT = Math.max(due, now);
  const pos = (t) => Math.max(0, Math.min(100, (t - start) / (endT - start || 1) * 100));
  const nowPos = pos(now), duePos = pos(due);
  const used = Math.min(100, Math.round((now - start) / (due - start || 1) * 100));

  const tone = f.expired ? 'over' : f.expiring ? 'soon' : '';
  const big = f.expired ? `${humanDays(-f.remaining)} late` : `${humanDays(f.remaining)} left`;
  const sub = f.expired ? `It was due on ${shortDate(due)}. Change it to restart the clock.`
    : `Due on ${shortDate(due)}. ${used}% of its ${humanDays(f.ttl).replace(/s$/, '').replace(' ', '-')} life used.`;
  const headsNote = !f.expired && f.ttl > HEADS_UP_DAYS
    ? (heads > now ? `Motion reminds you on ${shortDate(heads)}` : `Motion reminded you on ${shortDate(heads)}`) : '';

  // Overdue a long way past a short lifetime puts Due right next to Changed: merge the two labels
  const crowded = duePos < 24;
  const place = (x) => x < 12 ? 'al-l' : x > 88 ? 'al-r' : '';
  const label = (x, title, when, cls = '') => `<span class="stop-l ${place(x)} ${cls}" style="left:${x}%"><b>${title}</b>${when}</span>`;
  return `
    <section class="journey ${tone}">
      <div class="journey-top">
        <span class="journey-big">${big}</span>
        ${f.expired || f.expiring ? `<button class="btn btn-sm ${f.expired ? 'btn-primary' : ''}" data-action="change-password" data-id="${p.id}">${icon('refresh')}Change password</button>` : ''}
      </div>
      <p class="journey-sub">${sub}</p>
      <div class="life" role="img" aria-label="Changed ${shortDate(start)}, due ${shortDate(due)}, today ${shortDate(now)}">
        <span class="life-bar"></span>
        <span class="life-used" style="width:${Math.min(nowPos, duePos)}%"></span>
        ${f.expired ? `<span class="life-late" style="left:${duePos}%"></span>` : ''}
        ${f.expired ? `<span class="life-due" style="left:${duePos}%"></span>` : ''}
        <span class="life-now" style="left:${nowPos}%"></span>
        ${label(nowPos, 'Today', '', 'above')}
        ${crowded ? label(0, 'Changed', `${shortDate(start)} · due ${shortDate(due)}`)
          : label(0, 'Changed', shortDate(start)) + label(duePos, 'Due', shortDate(due))}
      </div>
      ${headsNote ? `<p class="journey-note">${icon('clock')}${headsNote}</p>` : ''}
    </section>`;
}

function selectEntry(id, scroll = false) {
  state.selectedId = id;
  state.revealed.clear();
  $$('#vault-list .entry').forEach(el => el.classList.toggle('selected', Number(el.dataset.id) === id));
  if (scroll) $(`#vault-list .entry[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  renderDetail();
}

function moveSelection(delta) {
  const items = filteredPasswords();
  if (!items.length) return;
  const idx = items.findIndex(p => p.id === state.selectedId);
  const next = items[Math.max(0, Math.min(items.length - 1, idx + delta))];
  if (next) selectEntry(next.id, true);
}

// Other logins on the same site (separate accounts), for the account strip and labels
function sameSiteAccounts(p) {
  const host = normalizeHost(p.domain);
  return state.passwords.filter(o => o.id !== p.id && normalizeHost(o.domain) === host);
}

// "google.com" alone when it's the only login there, "you@x.com on google.com" when there are several
function loginName(p) {
  return sameSiteAccounts(p).length ? `${splitUsernames(p.username)[0] || p.username} on ${siteLabel(p.domain)}` : siteLabel(p.domain);
}

// Pairs the user said are separate accounts: never suggest merging them again
const KEEP_APART_KEY = 'cipher.keepApart';
function keepApartKey(group) { return group.map(g => g.id).sort((a, b) => a - b).join('-'); }
function isKeptApart(group) {
  try { return JSON.parse(localStorage.getItem(KEEP_APART_KEY) || '[]').includes(keepApartKey(group)); } catch { return false; }
}
function keepApart(group) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem(KEEP_APART_KEY) || '[]'); } catch { /* reset */ }
  list.push(keepApartKey(group));
  localStorage.setItem(KEEP_APART_KEY, JSON.stringify([...new Set(list)]));
}

function sameSitePasswordSiblings(p) {
  const host = normalizeHost(p.domain);
  return state.passwords.filter(o => normalizeHost(o.domain) === host && o.password === p.password);
}

function renderDetail() {
  const host = $('#vault-detail');
  const p = state.passwords.find(x => x.id === state.selectedId);
  if (!p) {
    host.innerHTML = `<div class="empty" style="height:100%"><div class="empty-icon">${icon('key')}</div><p>Select a login to see its details.</p></div>`;
    return;
  }
  const f = state.flags.get(p.id) || {};
  const score = Math.round((p.strength_score ?? 0) * 100);
  const strength = strengthLabel(p.strength_score ?? 0);
  const revealed = state.revealed.has('pw');
  const users = splitUsernames(p.username);
  const host_ = normalizeHost(p.domain);
  const isSite = /\.[a-z]{2,}$/i.test(host_) && !/\s/.test(p.domain);
  const note = p.note_id ? state.notes.find(n => n.id === p.note_id) : null;
  const siblings = sameSitePasswordSiblings(p);
  const accounts = sameSiteAccounts(p);
  const suggestMerge = siblings.length > 1 && !isKeptApart(siblings);

  const badges = [];
  if (f.dontCare) badges.push(`<span class="badge" ${p.rule_dont_care && !p.dont_care ? `title="Set by the ${esc(p.rule_tag)} tag"` : ''}>${icon('moon')}Don't care</span>`);
  for (const t of tagsOf(p)) badges.push(tagPill(t));
  if (f.weak) badges.push(`<span class="badge bad">${icon('alert')}Weak</span>`);
  if (f.breached) badges.push(`<span class="badge bad" title="Seen ${Number(f.breachCount).toLocaleString()} times in known data breaches">${icon('alert')}Breached</span>`);
  if (f.reused) badges.push(`<span class="badge warn">${icon('copy')}Reused ×${f.reuseCount}</span>`);

  const userRow = users.length > 1
    ? `<div class="user-chips">${users.map(u => `<span class="user-chip">${esc(u)}<button class="icon-btn" data-action="copy-text" data-value="${esc(u)}" data-label="Username copied" title="Copy">${icon('copy')}</button></span>`).join('')}</div>`
    : esc(p.username);

  const history = (p.history || []).slice().reverse();

  host.innerHTML = `
    <div class="detail">
      <div class="detail-head">
        ${siteTile(p, 'lg')}
        <div style="min-width:0">
          <h2 class="${p.domain.length > 15 ? 'long' : ''}">${esc(p.domain).replace(/\./g, '.<wbr>')}</h2>
          ${accounts.length ? `<div class="head-user">${esc(p.username)}</div>` : ''}
          <div class="sub">${badges.join('') || '<span class="dim">No issues</span>'}</div>
        </div>
        <div class="actions">
          ${isSite ? `<button class="icon-btn" data-action="open-site" data-host="${esc(host_)}" title="Open ${esc(host_)}">${icon('external')}</button>` : ''}
          ${p.rule_dont_care && !p.dont_care
            ? `<button class="icon-btn on" disabled title="Don't care, set by the ${esc(p.rule_tag)} tag. Change it on the Tags page.">${icon('moon')}</button>`
            : `<button class="icon-btn ${f.dontCare ? 'on' : ''}" data-action="toggle-dont-care" data-id="${p.id}" title="${f.dontCare ? 'Track this login for rotation again' : "Don't care: stop rotation reminders for this login"}" aria-pressed="${f.dontCare}">${icon('moon')}</button>`}
          <button class="icon-btn" data-action="change-password" data-id="${p.id}" title="Change password">${icon('refresh')}</button>
          <button class="btn btn-sm" data-action="edit-entry" data-id="${p.id}">${icon('pencil')}Edit</button>
          <button class="icon-btn danger" data-action="delete-entry" data-id="${p.id}" title="Delete">${icon('trash')}</button>
        </div>
      </div>

      ${accounts.length ? `
        <div class="account-strip"><span class="dim">${accounts.length + 1} accounts on ${esc(siteLabel(p.domain))}</span>
          ${[p, ...accounts].sort((a, b) => a.username.localeCompare(b.username)).map(a => `<button class="account-chip ${a.id === p.id ? 'on' : ''}" data-action="select-entry" data-id="${a.id}" ${a.id === p.id ? 'aria-current="true"' : ''}>${esc(splitUsernames(a.username)[0] || a.username)}${splitUsernames(a.username).length > 1 ? ` <em>+${splitUsernames(a.username).length - 1}</em>` : ''}</button>`).join('')}
        </div>` : ''}

      ${suggestMerge ? `
        <div class="banner info banner-stack">${icon('merge')}<div><b>Same account, different sign-ins?</b>
          <p>${siblings.length} logins here share a password. Merge them only if they're one account, like its email and phone number: a merged login has a single password.</p>
          <div class="banner-btns"><button class="btn btn-sm" data-action="merge-entries" data-id="${p.id}">Merge</button><button class="btn btn-sm btn-ghost" data-action="keep-apart" data-id="${p.id}">They're separate accounts</button></div></div></div>` : ''}

      ${journeyHtml(p, f)}

      <div class="fields">
        <div class="frow">
          <span class="flabel">Username</span>
          <span class="fvalue">${userRow}</span>
          <span class="fbtns">${users.length > 1 ? `<button class="btn btn-sm btn-ghost" data-action="split-entry" data-id="${p.id}" title="Make each username its own login">Split</button>` : `<button class="icon-btn" data-action="copy-text" data-value="${esc(p.username)}" data-label="Username copied" title="Copy username">${icon('copy')}</button>`}</span>
        </div>
        <div class="frow">
          <span class="flabel">Password</span>
          <span class="fvalue mono ${revealed ? '' : 'masked'}">${revealed ? colorizePassword(p.password) : '•'.repeat(Math.min(p.password.length, 16))}</span>
          <span class="fbtns">
            <button class="icon-btn" data-action="reveal" data-key="pw" title="${revealed ? 'Hide' : 'Reveal'}">${icon(revealed ? 'eyeOff' : 'eye')}</button>
            <button class="icon-btn" data-action="copy-password" data-id="${p.id}" title="Copy password">${icon('copy')}</button>
          </span>
        </div>
        <div class="frow">
          <span class="flabel">ML strength</span>
          <span class="fvalue strength-line">
            ${meterHtml(p.strength_score ?? 0, strength.tone)}
            <span class="num tone-${strength.tone}">${score}</span>
            <span class="tone-${strength.tone}" style="font-weight:600">${strength.label}</span>
            <span class="forecast dim">The ML score gives this password ${humanDays(p.ttl_days || 365)} before rotation${p.rule_ttl_days ? `; the ${esc(p.rule_tag)} tag sets ${humanDays(p.rule_ttl_days)}` : ''}</span>
          </span>
          <span></span>
        </div>
      </div>

      <div class="detail-section">
        <div class="meta-grid">
          <div class="meta"><span>Rotation</span><strong>${f.dontCare ? `<span class="dim">Not tracked${p.rule_dont_care && !p.dont_care ? ` (${esc(p.rule_tag)} tag)` : ''}</span>` : `Every ${humanDays(f.ttl)}${p.rule_ttl_days ? ` <span class="dim">(${esc(p.rule_tag)} tag)</span>` : ''}`}</strong></div>
          <div class="meta"><span>Last changed</span><strong>${esc(relativeTime(p.updated_at))}</strong></div>
          <div class="meta"><span>Created</span><strong>${esc(shortDate(new Date(p.created_at).getTime()))}</strong></div>
        </div>
      </div>

      <div class="detail-section">
        <h4>${icon('note')}Note</h4>
        ${note ? `
          <div class="note-preview">${note.is_hidden && !state.revealed.has('note') ? '<span class="dim">Hidden — click reveal to show.</span>' : esc(note.content)}</div>
          <div style="display:flex;gap:6px;margin-top:8px">
            ${note.is_hidden ? `<button class="btn btn-sm btn-ghost" data-action="reveal" data-key="note">${icon(state.revealed.has('note') ? 'eyeOff' : 'eye')}${state.revealed.has('note') ? 'Hide' : 'Reveal'}</button>` : ''}
            <button class="btn btn-sm btn-ghost" data-action="edit-note" data-id="${note.id}">${icon('pencil')}Edit note</button>
          </div>`
        : `<button class="btn btn-sm" data-action="edit-entry" data-id="${p.id}" data-focus="note">${icon('plus')}Add a note</button>`}
      </div>

      ${history.length ? `
        <div class="detail-section">
          <h4>${icon('history')}Password history <span class="dim" style="text-transform:none;letter-spacing:0;font-weight:500">${history.length} previous</span></h4>
          <div class="history-list">
            ${history.map((h, i) => {
              const key = 'hist' + i;
              const shown = state.revealed.has(key);
              return `<div class="history-row">
                <span class="mono ${shown ? '' : 'masked'}">${shown ? colorizePassword(h.password) : '•'.repeat(Math.min(h.password.length, 12))}</span>
                <span class="dim">${esc(relativeTime(h.timestamp))}</span>
                <button class="icon-btn" data-action="reveal" data-key="${key}" title="${shown ? 'Hide' : 'Reveal'}">${icon(shown ? 'eyeOff' : 'eye')}</button>
                <button class="icon-btn" data-action="copy-history" data-id="${p.id}" data-index="${history.length - 1 - i}" title="Copy">${icon('copy')}</button>
              </div>`;
            }).join('')}
          </div>
        </div>` : ''}
    </div>`;
}

function humanDays(days) {
  if (days >= 365) { const y = Math.round(days / 36.5) / 10; return `${y} year${y === 1 ? '' : 's'}`; }
  if (days >= 60) return `${Math.round(days / 30)} months`;
  return `${days} day${days === 1 ? '' : 's'}`;
}

function meterHtml(score, tone) {
  const on = score <= 0 ? 0 : score < 0.35 ? 1 : score < 0.6 ? 2 : score < 0.8 ? 3 : 4;
  return `<div class="meter" data-tone="${tone}">${[0, 1, 2, 3].map(i => `<i class="${i < on ? 'on' : ''}"></i>`).join('')}</div>`;
}

// ── Bulk actions ──
function renderBulkBar(items) {
  const host = $('#vault-bulk');
  if (!state.bulk) { host.innerHTML = ''; return; }
  const n = state.bulk.size;
  const sel = state.passwords.filter(p => state.bulk.has(p.id));
  const allOut = n && sel.every(p => p.dont_care);
  const dis = n ? '' : 'disabled';
  host.innerHTML = `
    <div class="bulk-bar">
      <div class="bulk-top">
        <span class="bulk-count"><b>${n}</b> selected</span>
        ${n < items.length ? `<button class="link-btn" data-action="bulk-all">Select all ${items.length}</button>` : ''}
        ${n ? `<button class="link-btn" data-action="bulk-none">Clear</button>` : ''}
        <button class="icon-btn" data-action="bulk-toggle" title="Done (Esc)">${icon('x')}</button>
      </div>
      <div class="bulk-actions">
        <button class="btn btn-sm" data-action="bulk-tag" ${dis}>${icon('tag')}Tag</button>
        <button class="btn btn-sm" data-action="bulk-dontcare" ${dis}>${icon('moon')}${allOut ? 'Track again' : "Don't care"}</button>
        <button class="btn btn-sm btn-danger" data-action="bulk-delete" ${dis}>${icon('trash')}Delete</button>
      </div>
    </div>`;
}

function setBulk(on) {
  state.bulk = on ? new Set() : null;
  state.bulkAnchor = null;
  renderVault();
}

function bulkPick(id, range) {
  if (!state.bulk) state.bulk = new Set();
  const items = filteredPasswords().map(p => p.id);
  if (range && state.bulkAnchor != null && items.includes(state.bulkAnchor)) {
    const [a, b] = [items.indexOf(state.bulkAnchor), items.indexOf(id)].sort((x, y) => x - y);
    for (const i of items.slice(a, b + 1)) state.bulk.add(i);
  } else if (state.bulk.has(id)) state.bulk.delete(id);
  else state.bulk.add(id);
  state.bulkAnchor = id;
  renderVault();
}

async function bulkRun(action, extra = {}, message) {
  const ids = [...state.bulk];
  try {
    await api('/api/passwords/bulk', { method: 'POST', body: { ids, action, ...extra } });
  } catch (e) { toast(e.message, 'error'); return; }
  state.bulk = null;
  await Promise.all([loadPasswords(), loadTags()]);
  renderVault();
  toast(message(ids.length));
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

async function bulkTag() {
  await loadTags();
  const sel = state.passwords.filter(p => state.bulk.has(p.id));
  let picked = [];
  let mode = 'add';
  const modal = openModal({
    title: `Tag ${plural(sel.length, 'login')}`,
    body: `
      <div class="seg seg-sm" id="bt-mode"><button class="active" data-mode="add">Add tags</button><button data-mode="remove">Remove tags</button></div>
      <div class="tag-picker" id="bt-tags" style="margin-top:14px"></div>
      <div class="form-error" id="bt-error"></div>`,
    foot: `<button class="btn btn-ghost" data-action="modal-close">Cancel</button><button class="btn btn-primary" id="bt-ok">Add</button>`
  });
  const draw = () => {
    // Removing only offers tags the selection actually has
    const pool = mode === 'remove' ? [...new Set(sel.flatMap(tagsOf))] : [...new Set([...state.tags, ...picked])];
    picked = picked.filter(t => pool.some(x => x.toLowerCase() === t.toLowerCase()));
    $('#bt-tags', modal).innerHTML = (pool.length ? tagPickerHtml(pool, picked) : '<span class="hint">These logins have no tags.</span>') + (mode === 'add' ? `<button type="button" class="tag-opt add" id="bt-new">${icon('plus')}New tag</button>` : '');
    $('#bt-ok', modal).textContent = mode === 'add' ? 'Add' : 'Remove';
  };
  draw();
  $('#bt-mode', modal).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    mode = b.dataset.mode;
    $$('#bt-mode button', modal).forEach(x => x.classList.toggle('active', x === b));
    draw();
  });
  $('#bt-tags', modal).addEventListener('click', async (e) => {
    const b = e.target.closest('.tag-opt');
    if (!b) return;
    if (b.id === 'bt-new') {
      const name = await promptDialog({ title: 'New tag', label: 'Tag name', placeholder: 'e.g. Work', confirmText: 'Create', stack: true });
      if (name && !picked.some(t => t.toLowerCase() === name.toLowerCase())) picked.push(name.trim());
    } else {
      const t = b.dataset.tag;
      picked = picked.some(x => x.toLowerCase() === t.toLowerCase()) ? picked.filter(x => x.toLowerCase() !== t.toLowerCase()) : [...picked, t];
    }
    draw();
  });
  $('#bt-ok', modal).addEventListener('click', async () => {
    if (!picked.length) { $('#bt-error', modal).textContent = 'Pick at least one tag.'; return; }
    closeModal();
    const names = picked.join(', ');
    await bulkRun('tag', { tags: picked, mode }, n => mode === 'add' ? `Tagged ${plural(n, 'login')} ${names}` : `Removed ${names} from ${plural(n, 'login')}`);
  });
}

// Toggle chips for picking tags; picked ones come first, in the order picked
function tagPickerHtml(all, picked) {
  const on = (t) => picked.some(x => x.toLowerCase() === t.toLowerCase());
  const order = [...picked, ...all.filter(t => !on(t)).sort((a, b) => a.localeCompare(b))];
  return order.map(t => `<button type="button" class="tag-opt ${on(t) ? 'on' : ''}" data-tag="${esc(t)}" aria-pressed="${on(t)}" style="--line:${lineColor(t, state.lineTags)}">${tagIcon(t) ? icon(tagIcon(t)) : '<i></i>'}${esc(t)}${on(t) ? icon('check') : ''}</button>`).join('');
}

async function bulkDontCare() {
  const sel = state.passwords.filter(p => state.bulk.has(p.id));
  const track = sel.every(p => p.dont_care);
  await bulkRun(track ? 'track' : 'dont_care', {}, n => track ? `${plural(n, 'login')} tracked for rotation again` : `${plural(n, 'login')} marked don't care`);
}

async function bulkDelete() {
  const sel = state.passwords.filter(p => state.bulk.has(p.id));
  const names = sel.slice(0, 5).map(p => `<strong>${esc(p.domain)}</strong>`).join(', ') + (sel.length > 5 ? ` and ${sel.length - 5} more` : '');
  const ok = await confirmDialog({
    title: `Delete ${plural(sel.length, 'login')}?`,
    message: `${names} will be permanently deleted, including their password history. This can't be undone.`,
    confirmText: `Delete ${plural(sel.length, 'login')}`,
    danger: true
  });
  if (!ok) return;
  await bulkRun('delete', {}, n => `Deleted ${plural(n, 'login')}`);
}

async function toggleDontCare(id) {
  const p = state.passwords.find(x => x.id === id);
  if (!p) return;
  const value = !p.dont_care;
  try {
    await api(`/api/passwords/${id}/dont-care`, { method: 'PUT', body: { dont_care: value } });
  } catch (e) {
    toast(e.message, 'error');
    return;
  }
  p.dont_care = value;
  computeFlags();
  renderVault();
  updateNavCounts();
  toast(value ? `${siteLabel(p.domain)}: no more rotation reminders` : `${siteLabel(p.domain)} is tracked for rotation again`);
}

async function deleteEntry(id) {
  const p = state.passwords.find(x => x.id === id);
  if (!p) return;
  const ok = await confirmDialog({
    title: 'Delete this login?',
    message: `<strong>${esc(p.username)}</strong> on <strong>${esc(p.domain)}</strong> will be permanently deleted, including its password history.`,
    confirmText: 'Delete',
    danger: true
  });
  if (!ok) return;
  try {
    await api(`/api/passwords/${id}`, { method: 'DELETE' });
    toast('Login deleted');
    await loadPasswords();
    renderVault();
  } catch (e) { toast(e.message, 'error'); }
}

async function mergeEntries(id) {
  const p = state.passwords.find(x => x.id === id);
  if (!p) return;
  const group = sameSitePasswordSiblings(p);
  if (group.length < 2) return;
  const usernames = [...new Set(group.flatMap(g => splitUsernames(g.username)))];
  const ok = await confirmDialog({
    title: `Merge ${group.length} logins?`,
    message: `They'll become one login for <strong>${esc(p.domain)}</strong> with the usernames <strong>${esc(usernames.join(', '))}</strong>, and AutoFill lets you pick which one to type. A merged login has <strong>one password</strong>: only merge sign-ins for the same account. You can split it again later.`,
    confirmText: 'Merge'
  });
  if (!ok) return;
  const [primary, ...rest] = group;
  try {
    // Delete the duplicates first so the merged username can't clash with one of them
    for (const r of rest) await api(`/api/passwords/${r.id}`, { method: 'DELETE' });
    await api(`/api/passwords/${primary.id}`, {
      method: 'PUT',
      body: { domain: primary.domain, username: usernames.join(', '), password: primary.password, note_id: primary.note_id, tags: [...new Set(group.flatMap(tagsOf))] }
    });
    toast(`Merged into one entry`);
    state.selectedId = primary.id;
    await loadPasswords();
    renderVault();
  } catch (e) { toast(e.message, 'error'); }
}

// ── Split a login into one per account ──
// Each username becomes its own login and keeps the current password or one from history, so an
// account whose password a shared change overwrote gets its own back.
function openSplitFlow(id) {
  const p = state.passwords.find(x => x.id === id);
  if (!p) return;
  const users = splitUsernames(p.username);
  if (users.length < 2) return;
  const history = p.history || [];
  let show = false;
  const options = (sel) => [
    `<option value="current" ${sel === 'current' ? 'selected' : ''}>Current password${show ? ` · ${esc(p.password)}` : `, set ${esc(relativeTime(p.updated_at))}`}</option>`,
    ...history.map((h, i) => ({ h, i })).reverse().map(({ h, i }) =>
      `<option value="${i}" ${sel === String(i) ? 'selected' : ''}>Previous password${show ? ` · ${esc(h.password)}` : `, replaced ${esc(relativeTime(h.timestamp))}`}</option>`)
  ].join('');
  const rows = (sels) => users.map((u, k) => `
    <div class="split-row"><span class="split-user">${esc(u)}</span><select class="input" data-k="${k}">${options(sels[k])}</select></div>`).join('');

  const modal = openModal({
    title: `Split ${siteLabel(p.domain)} into ${users.length} logins`,
    wide: true,
    body: `
      <p>Each username becomes its own login with its own password and rotation clock. Pick the password each account uses now.${history.length ? ' If you changed the password for only one of them, the others are still on the previous one.' : ''}</p>
      <div class="split-rows" id="sp-rows">${rows(users.map(() => 'current'))}</div>
      ${history.length ? `<label class="check-row"><input type="checkbox" id="sp-show"> Show passwords</label>` : ''}
      <div class="form-error" id="sp-error"></div>`,
    foot: `<button class="btn btn-ghost" data-action="modal-close">Cancel</button><button class="btn btn-primary" id="sp-ok">Split into ${users.length} logins</button>`
  });
  const current = () => $$('#sp-rows select', modal).map(s => s.value);
  $('#sp-show', modal)?.addEventListener('change', (e) => { show = e.target.checked; const sels = current(); $('#sp-rows', modal).innerHTML = rows(sels); });
  $('#sp-ok', modal).addEventListener('click', async () => {
    $('#sp-ok', modal).disabled = true;
    try {
      const sources = current();
      await api(`/api/passwords/${p.id}/split`, { method: 'POST', body: { accounts: users.map((u, k) => ({ username: u, source: sources[k] })) } });
      closeModal();
      toast(`Split into ${users.length} logins`);
      state.selectedId = p.id;
      await loadPasswords();
      renderVault();
    } catch (e) {
      $('#sp-error', modal).textContent = e.message;
      $('#sp-ok', modal).disabled = false;
    }
  });
}

// ── Entry editor ──
function cleanDomainInput(value) {
  const v = value.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) || /^[^\s/]+\.[^\s/]+\//.test(v)) return normalizeHost(v);
  return v.replace(/^www\./i, '');
}

async function openEntryEditor(id = null, opts = {}) {
  const p = id ? state.passwords.find(x => x.id === id) : null;
  await Promise.all([loadTags(), loadNotes()]);
  let picked = p ? [...tagsOf(p)] : autoTagsFor(opts.domain || '');
  let touched = !!p;
  const linked = p?.note_id ? state.notes.find(n => n.id === p.note_id) : null;

  const modal = openModal({
    title: p ? 'Edit login' : 'New login',
    wide: true,
    body: `
      <form id="entry-form" autocomplete="off">
        <div class="row-2">
          <div class="field"><label for="e-domain">Website or app</label><input class="input" id="e-domain" placeholder="github.com" value="${esc(p?.domain || opts.domain || '')}" required></div>
          <div class="field"><label for="e-user">Username or email</label><input class="input" id="e-user" placeholder="you@example.com" value="${esc(p?.username || '')}" required></div>
        </div>
        ${p && splitUsernames(p.username).length > 1 ? `<p class="hint field-hint">${icon('info')}These usernames share one password. If they're separate accounts, split the login instead of changing the password here.</p>` : ''}
        <div class="field">
          <label for="e-pass">Password</label>
          <div class="input-group">
            <input class="input mono" id="e-pass" type="password" value="${esc(p?.password || opts.password || '')}" required>
            <button type="button" class="icon-btn" id="e-reveal" title="Show password">${icon('eye')}</button>
            <button type="button" class="icon-btn" id="e-generate" title="Generate a strong password">${icon('sparkles')}</button>
          </div>
          <div class="pw-strength"><div class="meter" id="e-meter"><i></i><i></i><i></i><i></i></div><span id="e-strength"></span></div>
        </div>
        <div class="field" style="margin-top:14px"><label>Tags <span class="dim" id="e-tags-hint"></span></label>
          <div class="tag-picker" id="e-tags"></div>
        </div>
        <div class="row-2">
          <div class="field"><label for="e-note-link">Linked note</label>
            <select class="input" id="e-note-link"><option value="">New note (if text below)</option>${state.notes.map(n => `<option value="${n.id}" ${linked?.id === n.id ? 'selected' : ''}>${esc(n.title)}</option>`).join('')}</select>
          </div>
        </div>
        <div class="field"><label for="e-note">Note</label><textarea class="input" id="e-note" rows="3" placeholder="Security questions, recovery codes, anything else…">${esc(linked?.content || '')}</textarea></div>
        <div class="form-error" id="e-error"></div>
      </form>`,
    foot: `<button class="btn btn-ghost" data-action="modal-close">Cancel</button><button class="btn btn-primary" id="e-save">${p ? 'Save changes' : 'Save login'}</button>`
  });

  const pass = $('#e-pass', modal);
  const updateMeter = () => {
    const s = estimateStrength(pass.value, personalWords());
    const m = $('#e-meter', modal);
    m.dataset.tone = s.tone;
    const on = !pass.value ? 0 : s.score < 0.35 ? 1 : s.score < 0.6 ? 2 : s.score < 0.8 ? 3 : 4;
    $$('i', m).forEach((el, i) => el.classList.toggle('on', i < on));
    $('#e-strength', modal).textContent = pass.value ? s.label : '';
    $('#e-strength', modal).className = pass.value ? 'tone-' + s.tone : '';
  };
  pass.addEventListener('input', updateMeter);
  updateMeter();
  if (opts.password) pass.type = 'text';

  $('#e-reveal', modal).addEventListener('click', () => {
    const show = pass.type === 'password';
    pass.type = show ? 'text' : 'password';
    $('#e-reveal', modal).innerHTML = icon(show ? 'eyeOff' : 'eye');
  });
  $('#e-generate', modal).addEventListener('click', () => {
    pass.value = generatePassword(genOptions());
    pass.type = 'text';
    $('#e-reveal', modal).innerHTML = icon('eyeOff');
    updateMeter();
  });
  const drawTags = () => {
    const all = [...new Set([...state.tags, ...picked])];
    $('#e-tags', modal).innerHTML = tagPickerHtml(all, picked) + `<button type="button" class="tag-opt add" id="e-tag-new">${icon('plus')}New tag</button>`;
    $('#e-tags-hint', modal).textContent = picked.length > 1 ? `· ${picked[0]} sets the colour and group` : !touched && picked.length ? '· picked by auto-tag rules' : '';
  };
  drawTags();
  $('#e-tags', modal).addEventListener('click', async (ev) => {
    const b = ev.target.closest('.tag-opt');
    if (!b) return;
    touched = true;
    if (b.id === 'e-tag-new') {
      const name = await promptDialog({ title: 'New tag', label: 'Tag name', placeholder: 'e.g. Work', confirmText: 'Create', stack: true });
      if (!name) return;
      try {
        await api('/api/tags', { method: 'POST', body: { name } });
        await loadTags();
        if (!picked.some(t => t.toLowerCase() === name.toLowerCase())) picked.push(name);
      } catch (e) { toast(e.message, 'error'); }
    } else {
      const t = b.dataset.tag;
      picked = picked.some(x => x.toLowerCase() === t.toLowerCase()) ? picked.filter(x => x.toLowerCase() !== t.toLowerCase()) : [...picked, t];
    }
    drawTags();
  });
  // New logins: suggest tags from the auto-tag rules until you pick your own
  if (!p) $('#e-domain', modal).addEventListener('input', () => { if (!touched) { picked = autoTagsFor(cleanDomainInput($('#e-domain', modal).value)); drawTags(); } });
  $('#e-note-link', modal).addEventListener('change', (ev) => {
    const n = state.notes.find(x => x.id === Number(ev.target.value));
    $('#e-note', modal).value = n ? n.content : '';
  });

  const save = async () => {
    const domain = cleanDomainInput($('#e-domain', modal).value);
    const username = $('#e-user', modal).value.trim();
    const password = pass.value;
    const noteText = $('#e-note', modal).value;
    let noteId = Number($('#e-note-link', modal).value) || null;
    const err = $('#e-error', modal);
    if (!domain || !username || !password) { err.textContent = 'Website, username and password are required.'; return; }

    $('#e-save', modal).disabled = true;
    try {
      if (noteId) {
        const n = state.notes.find(x => x.id === noteId);
        if (n && noteText !== n.content) {
          await api(`/api/notes/${noteId}`, { method: 'PUT', body: { title: n.title, content: noteText, tags: n.tags, is_hidden: n.is_hidden } });
        }
      } else if (noteText.trim()) {
        noteId = await createNoteUnique(`${domain} — ${username}`, noteText, picked.slice(0, 1));
      }
      const body = { domain, username, password, tags: picked, note_id: noteId };
      if (p) await api(`/api/passwords/${p.id}`, { method: 'PUT', body });
      else await api('/api/passwords', { method: 'POST', body });
      closeModal();
      toast(p ? 'Login updated' : 'Login saved');
      await Promise.all([loadPasswords(), loadNotes()]);
      const saved = state.passwords.find(x => x.domain.toLowerCase() === domain.toLowerCase() && x.username.toLowerCase() === username.toLowerCase());
      if (saved) {
        state.selectedId = saved.id;
        // A filter, tag or search that hides the login you just saved would make it look lost
        if (!filteredPasswords().some(x => x.id === saved.id)) {
          state.vaultFilter = 'all';
          state.vaultTag = '';
          state.query = '';
          $('#search').value = '';
        }
      }
      if (state.view !== 'vault') switchView('vault'); else renderVault();
    } catch (e) {
      err.textContent = e.message;
      $('#e-save', modal).disabled = false;
    }
  };
  $('#e-save', modal).addEventListener('click', save);
  $('#entry-form', modal).addEventListener('submit', (ev) => { ev.preventDefault(); save(); });
  setTimeout(() => {
    const target = opts.focus === 'note' ? $('#e-note', modal) : (p ? $('#e-pass', modal) : $('#e-domain', modal));
    target.focus();
  }, 30);
}

// ── Guided password change ──
// Walks through changing the password on the site itself (its standard change-password page, the
// current password, a fresh generated one), then saves the new one here. The old password moves to
// history, so a change the site rejected can still be recovered.
function openChangeFlow(id) {
  const p = state.passwords.find(x => x.id === id);
  if (!p) return;
  const host = normalizeHost(p.domain);
  const isSite = /\.[a-z]{2,}$/i.test(host) && !/\s/.test(p.domain);
  const fresh = () => generatePassword({ length: 20, avoidAmbiguous: true });
  const users = splitUsernames(p.username);
  const multi = users.length > 1;
  const step = (n, title, body = '') => `<li><span class="cf-n">${n}</span><div><b>${title}</b>${body}</div></li>`;

  const modal = openModal({
    title: `Change password for ${loginName(p)}`,
    wide: true,
    body: `
      <p>Change it on the site first, then save it here. Your current password moves to history, so nothing is lost if the site rejects the change.</p>
      ${multi ? `<div class="cf-which"><b>Which account are you changing?</b>
        <div class="cf-choices">${users.map((u, k) => `<label class="radio-row"><input type="radio" name="cf-who" value="${k}"> ${esc(u)}</label>`).join('')}
        <label class="radio-row"><input type="radio" name="cf-who" value="all"> All of them: they're one account</label></div>
        <p class="hint">Picking one account splits it into its own login, so the others keep their current password.</p></div>` : ''}
      <ol class="cf-steps">
        ${step(1, 'Open the site\'s change-password page', isSite
          ? `<p>Most sites send <span class="mono">/.well-known/change-password</span> to the right page. If it doesn't, sign in and look in account or security settings.</p>
             <div class="cf-row"><button class="btn btn-sm" data-action="open-url" data-url="https://${esc(host)}/.well-known/change-password">${icon('external')}Open change page</button><button class="btn btn-sm btn-ghost" data-action="open-site" data-host="${esc(host)}">Open ${esc(host)}</button></div>`
          : `<p>Sign in to ${esc(p.domain)} and find its change-password setting.</p>`)}
        ${step(2, 'Enter your current password', `<div class="cf-row"><button class="btn btn-sm" data-action="copy-password" data-id="${p.id}">${icon('copy')}Copy current password</button><span class="dim">${esc(p.username)}</span></div>`)}
        ${step(3, 'Enter the new one', `
          <div class="input-group" style="margin-top:8px">
            <input class="input mono" id="cf-new" type="text" autocomplete="off" spellcheck="false">
            <button type="button" class="icon-btn" id="cf-regen" title="Generate another">${icon('refresh')}</button>
          </div>
          <div class="pw-strength"><div class="meter" id="cf-meter"><i></i><i></i><i></i><i></i></div><span id="cf-strength"></span></div>
          <div class="cf-row"><button class="btn btn-sm" id="cf-copy">${icon('copy')}Copy new password</button></div>`)}
        ${step(4, 'Save it here once the site accepts it')}
      </ol>
      <div class="form-error" id="cf-error"></div>`,
    foot: `<button class="btn btn-ghost" data-action="modal-close">Cancel</button><button class="btn btn-primary" id="cf-save">Save new password</button>`
  });

  const input = $('#cf-new', modal);
  const meter = () => {
    const st = estimateStrength(input.value, personalWords());
    const m = $('#cf-meter', modal);
    m.dataset.tone = st.tone;
    const on = !input.value ? 0 : st.score < 0.35 ? 1 : st.score < 0.6 ? 2 : st.score < 0.8 ? 3 : 4;
    $$('i', m).forEach((el, i) => el.classList.toggle('on', i < on));
    $('#cf-strength', modal).textContent = input.value ? st.label : '';
    $('#cf-strength', modal).className = input.value ? 'tone-' + st.tone : '';
  };
  input.value = fresh();
  meter();
  input.addEventListener('input', meter);
  $('#cf-regen', modal).addEventListener('click', () => { input.value = fresh(); meter(); });
  $('#cf-copy', modal).addEventListener('click', () => { if (input.value) copySecret(input.value, 'New password copied'); });
  $('#cf-save', modal).addEventListener('click', async () => {
    const password = input.value;
    const err = $('#cf-error', modal);
    if (!password) { err.textContent = 'Enter the new password.'; return; }
    if (password === p.password) { err.textContent = 'That\'s the current password. Generate a new one, or type the one you set on the site.'; return; }
    const who = multi ? $('input[name="cf-who"]:checked', modal)?.value : 'all';
    if (!who) { err.textContent = 'Pick the account you changed the password for.'; return; }
    $('#cf-save', modal).disabled = true;
    try {
      let target = p.id, username = p.username;
      if (who !== 'all') {
        // Split the changed account off first; the rest stay together on the current password
        username = users[Number(who)];
        const rest = users.filter((_, k) => k !== Number(who)).join(', ');
        const res = await api(`/api/passwords/${p.id}/split`, { method: 'POST', body: { accounts: [{ username: rest, source: 'current' }, { username, source: 'current' }] } });
        target = res.ids[username];
      }
      await api(`/api/passwords/${target}`, { method: 'PUT', body: { domain: p.domain, username, password, category: p.category || null, note_id: target === p.id ? (p.note_id || null) : null } });
      closeModal();
      toast(`Password changed for ${who === 'all' ? loginName(p) : `${username} on ${siteLabel(p.domain)}`}`);
      state.selectedId = target;
      await loadPasswords();
      renderView();
    } catch (e) {
      err.textContent = e.message;
      $('#cf-save', modal).disabled = false;
    }
  });
}

async function createNoteUnique(title, content, tags) {
  for (let i = 0; i < 20; i++) {
    const t = i ? `${title} (${i + 1})` : title;
    try {
      const res = await api('/api/notes', { method: 'POST', body: { title: t, content, tags, is_hidden: true } });
      return res.id;
    } catch (e) {
      if (e.status !== 409) throw e;
    }
  }
  throw new Error('Could not create the note.');
}

// ════════════════════════ NOTES ════════════════════════
const visibleTags = tags => (tags || []).filter(t => t.toLowerCase() !== 'notes');

function renderNotes() {
  $('#view-sub').textContent = state.notes.length ? `${state.notes.length} encrypted` : '';
  // Tags match case-insensitively; show each with the casing it was first written in
  const tagLabels = new Map();
  for (const n of state.notes) for (const t of visibleTags(n.tags)) if (!tagLabels.has(t.toLowerCase())) tagLabels.set(t.toLowerCase(), t);
  const allTags = [...tagLabels.keys()].sort();
  if (state.noteTag !== 'all' && !allTags.includes(state.noteTag)) state.noteTag = 'all';
  $('#note-filters').innerHTML = state.notes.length ? [
    `<button class="chip ${state.noteTag === 'all' ? 'active' : ''}" data-action="note-filter" data-tag="all">All<span class="count">${state.notes.length}</span></button>`,
    ...allTags.map(t => `<button class="chip ${state.noteTag === t ? 'active' : ''}" data-action="note-filter" data-tag="${esc(t)}">${esc(tagLabels.get(t))}</button>`)
  ].join('') : '';

  const q = state.query.trim().toLowerCase();
  const notes = state.notes
    .filter(n => state.noteTag === 'all' || visibleTags(n.tags).some(t => t.toLowerCase() === state.noteTag))
    .filter(n => !q || n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q) || visibleTags(n.tags).some(t => t.toLowerCase().includes(q)))
    .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));

  const grid = $('#notes-grid');
  if (!state.notes.length) {
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="empty-icon">${icon('note')}</div><h3>No secure notes yet</h3><p>Keep recovery codes, Wi-Fi keys, licence numbers and other secrets encrypted alongside your passwords.</p><div class="row"><button class="btn btn-primary" data-action="new-note">${icon('plus')}New note</button></div></div>`;
    return;
  }
  if (!notes.length) {
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="empty-icon">${icon('search')}</div><h3>No matches</h3></div>`;
    return;
  }
  grid.innerHTML = notes.map(n => {
    const shown = !n.is_hidden || state.revealed.has('note' + n.id);
    const preview = shown ? esc(n.content) : esc('•••• •••••• ••• ••••••••• •••• ••••• •••••• •••• ••••••• ••• ••••••');
    return `
      <div class="note-card" data-action="edit-note" data-id="${n.id}" tabindex="0">
        <h3>${esc(n.title)}</h3>
        <div class="note-body ${shown ? '' : 'concealed'}">${preview}</div>
        ${visibleTags(n.tags).length ? `<div class="note-tags">${visibleTags(n.tags).map(t => `<span class="badge">${esc(t)}</span>`).join('')}</div>` : ''}
        <div class="note-foot">
          <span>${esc(relativeTime(n.updated_at))}</span>
          <span>
            ${n.is_hidden ? `<button class="icon-btn" data-action="reveal-note" data-id="${n.id}" title="${shown ? 'Hide' : 'Reveal'}">${icon(shown ? 'eyeOff' : 'eye')}</button>` : ''}
            <button class="icon-btn" data-action="copy-note" data-id="${n.id}" title="Copy content">${icon('copy')}</button>
          </span>
        </div>
      </div>`;
  }).join('') + `<button class="note-card note-new" data-action="new-note">${icon('plus')}New note</button>`;
}

function openNoteEditor(id = null) {
  const n = id ? state.notes.find(x => x.id === id) : null;
  const modal = openModal({
    title: n ? 'Edit note' : 'New secure note',
    wide: true,
    body: `
      <div class="field"><label for="n-title">Title</label><input class="input" id="n-title" value="${esc(n?.title || '')}" placeholder="e.g. Router admin, Backup codes" maxlength="120"></div>
      <div class="field"><label for="n-content">Content</label><textarea class="input" id="n-content" rows="8" placeholder="Anything you want encrypted">${esc(n?.content || '')}</textarea></div>
      <div class="field"><label for="n-tags">Tags</label><input class="input" id="n-tags" value="${esc(visibleTags(n?.tags).join(', '))}" placeholder="Comma separated, e.g. work, wifi"></div>
      <div class="check-row"><div><div class="set-title">Hide content in the list</div><div class="hint">Blurs the preview until you click reveal.</div></div><span class="switch"><input type="checkbox" id="n-hidden" ${n ? (n.is_hidden ? 'checked' : '') : 'checked'}><span></span></span></div>
      <div class="form-error" id="n-error"></div>`,
    foot: `${n ? `<button class="btn btn-danger left" id="n-delete">${icon('trash')}Delete</button>` : ''}<button class="btn btn-ghost" data-action="modal-close">Cancel</button><button class="btn btn-primary" id="n-save">${n ? 'Save changes' : 'Save note'}</button>`
  });
  $('#n-save', modal).addEventListener('click', async () => {
    const title = $('#n-title', modal).value.trim();
    const content = $('#n-content', modal).value;
    const tags = $('#n-tags', modal).value.split(',').map(t => t.trim()).filter(Boolean);
    const is_hidden = $('#n-hidden', modal).checked;
    if (!title) { $('#n-error', modal).textContent = 'Give the note a title.'; return; }
    try {
      if (n) await api(`/api/notes/${n.id}`, { method: 'PUT', body: { title, content, tags, is_hidden } });
      else await api('/api/notes', { method: 'POST', body: { title, content, tags, is_hidden } });
      closeModal();
      toast(n ? 'Note updated' : 'Note saved');
      await loadNotes();
      renderView();
    } catch (e) { $('#n-error', modal).textContent = e.message; }
  });
  $('#n-delete', modal)?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Delete this note?', message: `“${esc(n.title)}” will be permanently deleted and unlinked from any login.`, confirmText: 'Delete', danger: true, stack: true });
    if (!ok) return;
    try {
      await api(`/api/notes/${n.id}`, { method: 'DELETE' });
      closeModal();
      toast('Note deleted');
      await Promise.all([loadNotes(), loadPasswords()]);
      renderView();
    } catch (e) { toast(e.message, 'error'); }
  });
  setTimeout(() => (n ? $('#n-content', modal) : $('#n-title', modal)).focus(), 30);
}

// ════════════════════════ GENERATOR ════════════════════════
function genOptions() {
  return {
    length: Number($('#gen-length').value),
    upper: $('#gen-upper').checked,
    digits: $('#gen-digits').checked,
    symbols: $('#gen-symbols').checked,
    avoidAmbiguous: $('#gen-ambiguous').checked
  };
}

function renderGenerator() {
  const s = state.settings || {};
  $('#ctx-name').value = s.user_name || '';
  $('#ctx-pet').value = s.pet_name || '';
  $('#ctx-words').value = (s.custom_words || []).join(', ');
  updateLengthFill();
  if (!state.gen.value) regenerate();
  else showGenerated();
}

function updateLengthFill() {
  const r = $('#gen-length');
  $('#gen-length-val').textContent = r.value;
  r.style.setProperty('--fill', ((r.value - r.min) / (r.max - r.min) * 100) + '%');
}

async function regenerate() {
  if (state.gen.mode === 'smart') {
    try {
      const res = await api('/api/generate');
      state.gen.value = res.generated_password;
    } catch (e) {
      toast('Smart generation unavailable — used random instead', 'warn');
      state.gen.value = generatePassword(genOptions());
    }
  } else {
    state.gen.value = generatePassword(genOptions());
  }
  state.gen.history = [state.gen.value, ...state.gen.history.filter(v => v !== state.gen.value)].slice(0, 8);
  showGenerated();
}

function showGenerated() {
  const v = state.gen.value;
  $('#gen-value').innerHTML = colorizePassword(v);
  const s = estimateStrength(v, personalWords());
  const m = $('#gen-meter');
  m.dataset.tone = s.tone;
  const on = s.score < 0.35 ? 1 : s.score < 0.6 ? 2 : s.score < 0.8 ? 3 : 4;
  $$('i', m).forEach((el, i) => el.classList.toggle('on', i < on));
  $('#gen-label').textContent = s.label;
  $('#gen-label').className = 'strong tone-' + s.tone;
  $('#gen-bits').textContent = `~${s.bits} bits of entropy`;
  $('#gen-crack').textContent = `Takes ${crackTime(s.bits)} to crack`;
  const hist = state.gen.history.slice(1);
  $('#gen-history-card').classList.toggle('hidden', !hist.length);
  $('#gen-history').innerHTML = hist.map((h, i) => `
    <div class="history-row"><span class="mono">${colorizePassword(h)}</span>
    <button class="icon-btn" data-action="copy-gen-history" data-index="${i + 1}" title="Copy">${icon('copy')}</button></div>`).join('');
}

function setGenMode(mode) {
  state.gen.mode = mode;
  $$('#gen-mode button').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  $('#gen-random-options').classList.toggle('hidden', mode !== 'random');
  $('#gen-smart-options').classList.toggle('hidden', mode !== 'smart');
  $('#gen-mode-hint').textContent = mode === 'random' ? 'Cryptographically random characters' : 'Learns the style of your existing passwords';
  regenerate();
}

async function savePersonalContext() {
  const body = {
    user_name: $('#ctx-name').value.trim(),
    pet_name: $('#ctx-pet').value.trim(),
    custom_words: $('#ctx-words').value.split(',').map(w => w.trim()).filter(Boolean)
  };
  try {
    await api('/api/settings', { method: 'POST', body });
    await loadSettings();
    showGenerated();
    toast('Personal context saved');
  } catch (e) { toast(e.message, 'error'); }
}

// ════════════════════════ HEALTH ════════════════════════
function renderHealth() {
  const pws = state.passwords;
  const fl = (p) => state.flags.get(p.id) || {};
  const weak = pws.filter(p => fl(p).weak);
  const expired = pws.filter(p => fl(p).expired);
  const expiring = pws.filter(p => fl(p).expiring);
  const reuseGroups = new Map();
  for (const p of pws) {
    if (!fl(p).reused) continue;
    if (!reuseGroups.has(p.password)) reuseGroups.set(p.password, []);
    reuseGroups.get(p.password).push(p);
  }
  const reusedCount = [...reuseGroups.values()].reduce((a, g) => a + g.length, 0);

  const { score, tone, grade, issues, dontCareCount } = healthScore();

  $('#health-score').textContent = pws.length ? score : '–';
  $('#health-score').className = 'health-score tone-' + (pws.length ? tone : 'zero');
  $('#health-grade').textContent = grade;
  const fill = $('#health-bar-fill');
  fill.className = 'bg-' + tone;
  requestAnimationFrame(() => { fill.style.width = (pws.length ? score : 0) + '%'; });

  // issues counts logins, not problems, so it matches the sidebar badge (one login can be weak *and* reused)
  $('#health-headline').textContent = !pws.length ? 'Nothing to check yet' : issues ? `${issues} login${issues === 1 ? ' needs' : 's need'} attention` : 'Your vault is in great shape';
  $('#health-text').textContent = !pws.length
    ? 'Add some logins and Cipher will audit them for weak, reused and stale passwords.'
    : `Checked ${pws.length} login${pws.length === 1 ? '' : 's'} for weak, reused and overdue passwords. Rotation dates come from each password's ML strength score, so stronger passwords can live longer.`
      + (dontCareCount ? ` ${dontCareCount} marked "don't care" ${dontCareCount === 1 ? 'is' : 'are'} only checked for reuse.` : '');

  // Same rows as the rail: a count that's coloured only when something needs doing. A row with
  // something in it jumps to its section below; Don't care has no section, so it filters the vault.
  const breached = pws.filter(p => fl(p).breached);
  const boardCount = { breached: breached.length, overdue: expired.length, expiring: expiring.length, weak: weak.length, reused: reusedCount, dontcare: dontCareCount };
  const jump = { breached: 'breached', overdue: 'expired', expiring: 'expiring', weak: 'weak', reused: 'reused' };
  $('#health-board').innerHTML = railKeys().map(k => {
    const n = boardCount[k];
    const toneCls = k === 'dontcare' || !n ? 'zero' : SERVICE[k].tone;
    const act = !n ? 'disabled' : jump[k] ? `data-action="health-jump" data-target="${jump[k]}"` : `data-action="vault-filter-go" data-filter="${k}"`;
    return `<button class="rail-row" ${act}><span>${SERVICE[k].label}</span><b class="tone-${toneCls}">${n}</b></button>`;
  }).join('');

  const master = $('#health-master');
  if (state.status?.master_decayed) {
    master.classList.remove('hidden');
    master.innerHTML = `${icon('alert')}<span>Your master password is older than its recommended ${state.status.master_ttl_days}-day lifetime.</span><button class="btn btn-sm" data-action="open-change-master">Change it</button>`;
  } else master.classList.add('hidden');

  const row = (p, fig = '') => `
    <div class="issue">${siteTile(p)}
      <span class="entry-text"><span class="entry-title">${esc(p.domain)}</span><span class="entry-sub">${esc(p.username)}</span></span>
      ${fig}
      <button class="btn btn-sm btn-ghost" data-action="goto-entry" data-id="${p.id}">View</button>
      <button class="btn btn-sm" data-action="change-password" data-id="${p.id}">Change</button>
    </div>`;
  const fig = (tone, html, title) => `<span class="issue-fig tone-${tone}" title="${title}">${html}</span>`;
  const head = (title, n, tone) => `<h3>${title}<span class="issue-count tone-${tone}">${n}</span></h3>`;

  // Most urgent first: overdue, then weak, reused, and what's coming up
  renderBreachCard();
  const sections = [];
  if (breached.length) sections.push(`<div class="card issue-card" id="hs-breached">${head('Found in data breaches', breached.length, 'bad')}<p class="hint">These exact passwords appear in leaked password lists, so attackers will try them first. Change them, even on sites you rarely use.</p>
    <div class="issue-list">${breached.sort((a, b) => fl(b).breachCount - fl(a).breachCount).map(p => row(p, fig('bad', `${fmtCount(fl(p).breachCount)}<small>×</small>`, `Seen ${Number(fl(p).breachCount).toLocaleString()} times in known breaches`))).join('')}</div></div>`);
  if (expired.length) sections.push(`<div class="card issue-card" id="hs-expired">${head('Overdue for rotation', expired.length, 'bad')}<p class="hint">Past their recommended lifetime. Change them to restart the clock.</p>
    <div class="issue-list">${expired.sort((a, b) => fl(a).remaining - fl(b).remaining).map(p => row(p, fig('bad', `${shortDays(-fl(p).remaining)}<small> late</small>`, `Overdue by ${humanDays(-fl(p).remaining)}`))).join('')}</div></div>`);
  if (weak.length) sections.push(`<div class="card issue-card" id="hs-weak">${head('Weak passwords', weak.length, 'bad')}<p class="hint">Short, predictable, or found in breach dictionaries. Replace them with generated ones.</p>
    <div class="issue-list">${weak.sort((a, b) => a.strength_score - b.strength_score).map(p => row(p, fig('bad', `${Math.round(p.strength_score * 100)}<small>/100</small>`, 'ML strength score'))).join('')}</div></div>`);
  if (reuseGroups.size) sections.push(`<div class="card issue-card" id="hs-reused">${head('Reused passwords', reusedCount, 'warn')}<p class="hint">If one of these sites is breached, attackers can get into the others. Give each a unique password.</p>
    <div class="issue-list">${[...reuseGroups.values()].sort((a, b) => b.length - a.length).map(g => `<div class="reuse-group"><span class="label">Same password on ${g.length} logins</span>${g.map(p => row(p)).join('')}</div>`).join('')}</div></div>`);
  if (expiring.length) sections.push(`<div class="card issue-card" id="hs-expiring">${head('Due soon', expiring.length, 'warn')}<p class="hint">Due within 30 days. Plan to rotate these soon.</p>
    <div class="issue-list">${expiring.sort((a, b) => fl(a).remaining - fl(b).remaining).map(p => row(p, fig('warn', `${shortDays(fl(p).remaining)}<small> left</small>`, `Due in ${humanDays(fl(p).remaining)}`))).join('')}</div></div>`);
  if (!sections.length && pws.length) sections.push(`<div class="card"><div class="empty"><div class="empty-icon">${icon('shieldCheck')}</div><h3>No issues found</h3><p>Every password is strong, unique and within its rotation window.</p></div></div>`);
  $('#health-sections').innerHTML = sections.join('');
}

// Breach check card: what it sends, when it last ran, and the button that runs it
let breachRunning = false;
function renderBreachCard() {
  const host = $('#health-breach');
  const pws = state.passwords;
  if (!pws.length) { host.innerHTML = ''; return; }
  const checkedAt = pws.map(p => p.breach_checked_at).filter(Boolean).sort().pop();
  const unchecked = pws.filter(p => !p.breach_checked_at).length;
  const btn = `<button class="btn ${checkedAt ? '' : 'btn-primary'}" data-action="breach-check" ${breachRunning ? 'disabled' : ''}>${icon('shieldCheck')}${breachRunning ? 'Checking…' : checkedAt ? 'Check again' : 'Check now'}</button>`;
  const privacy = 'Only the first 5 characters of each password\'s SHA-1 hash are sent to Have I Been Pwned. Your passwords, usernames and sites never leave this device.';
  host.innerHTML = checkedAt
    ? `<div class="breach-card"><span class="breach-icon">${icon('shield')}</span><div><b>Breach check</b><p>Last checked ${esc(relativeTime(checkedAt))}${unchecked ? ` · ${unchecked} new or changed password${unchecked === 1 ? '' : 's'} not checked yet` : ''}. <span class="dim" title="${privacy}">Private by design.</span></p></div>${btn}</div>`
    : `<div class="breach-card"><span class="breach-icon">${icon('shield')}</span><div><b>Check for leaked passwords</b><p>Compare your passwords with billions leaked in known data breaches. ${privacy}</p></div>${btn}</div>`;
}

async function runBreachCheck() {
  if (breachRunning) return;
  breachRunning = true;
  renderBreachCard();
  try {
    const res = await api('/api/breach-check', { method: 'POST' });
    await loadPasswords();
    toast(res.breached ? `${res.breached} password${res.breached === 1 ? ' was' : 's were'} found in data breaches` : `Checked ${res.checked} passwords: none found in breaches`, res.breached ? 'warn' : undefined);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    breachRunning = false;
    if (state.view === 'health') renderHealth(); else renderView();
  }
}

// ════════════════════════ TAGS ════════════════════════
// One card per tag: its look, what it holds, how healthy that is, and the rules it carries
function tagRuleChips(t) {
  const chips = [];
  if (t.dont_care) chips.push(`<span class="rule-chip">${icon('moon')}Don't care</span>`);
  else if (t.rotate_days) chips.push(`<span class="rule-chip">${icon('refresh')}Rotate every ${humanDays(t.rotate_days)}</span>`);
  if ((t.patterns || []).length) chips.push(`<span class="rule-chip" title="${esc(t.patterns.join(', '))}">${icon('zap')}Auto: ${esc(t.patterns.slice(0, 3).join(', '))}${t.patterns.length > 3 ? ` +${t.patterns.length - 3}` : ''}</span>`);
  return chips.join('');
}

async function renderTags() {
  await loadTags();
  computeFlags();
  const host = $('#tags-body');
  const list = state.tagMeta || [];
  const untagged = state.passwords.filter(p => !tagsOf(p).length);
  const tagged = state.passwords.length - untagged.length;
  const ruleCount = list.filter(t => (t.patterns || []).length).length;
  $('#view-sub').textContent = list.length ? `${plural(list.length, 'tag')} · ${tagged} of ${state.passwords.length} logins tagged` : '';

  if (!list.length) {
    host.innerHTML = `<div class="empty"><div class="empty-icon">${icon('tag')}</div><h3>No tags yet</h3><p>Tags group logins, give them a colour and icon, and can set how often they rotate.</p><div class="row"><button class="btn btn-primary" data-action="new-tag">${icon('plus')}New tag</button></div></div>`;
    return;
  }

  // Tags in use first, most logins first; tags nothing uses yet go in a compact row below
  const countOf = (t) => state.passwords.filter(p => hasTag(p, t.name)).length;
  const used = list.filter(t => countOf(t)).sort((a, b) => countOf(b) - countOf(a));
  const unused = list.filter(t => !countOf(t));
  const card = (t) => {
    const pws = state.passwords.filter(p => hasTag(p, t.name));
    const h = healthScore(pws);
    const rated = pws.length > h.dontCareCount;  // a tag of only "don't care" logins has no score
    const color = lineColor(t.name, state.lineTags);
    return `
      <article class="tag-card" style="--line:${color}">
        <button class="tag-card-main" data-action="edit-tag" data-tag="${esc(t.name)}" title="Edit ${esc(t.name)}">
          <span class="tag-badge">${icon(tagIcon(t.name) || 'tag')}</span>
          <span class="tag-card-text"><b>${esc(t.name)}</b><span>${t.description ? esc(t.description) : `<span class="dim">No description</span>`}</span></span>
          <span class="tag-edit">${icon('pencil')}</span>
        </button>
        <div class="tag-stats">
          <div><b>${pws.length}</b><span>login${pws.length === 1 ? '' : 's'}</span></div>
          <div ${!rated && pws.length ? `title="Every login here is don't care"` : ''}><b class="${rated ? 'tone-' + h.tone : 'dim'}">${rated ? h.score : '–'}</b><span>health</span></div>
          <div><b class="${h.issues ? 'tone-bad' : 'dim'}">${h.issues}</b><span>need attention</span></div>
        </div>
        <div class="tag-rules">${tagRuleChips(t) || '<span class="dim">ML lifetime · no auto-tag rule</span>'}</div>
        ${pws.length ? `<button class="btn btn-sm btn-ghost tag-open" data-action="tag-view" data-tag="${esc(t.name)}">View logins${icon('chevronRight')}</button>` : ''}
      </article>`;
  };

  host.innerHTML = `
    ${ruleCount ? `<div class="tags-bar"><span>${icon('zap')}${plural(ruleCount, 'tag')} with auto-tag rules. New and imported logins are tagged as they're saved.</span><button class="btn btn-sm" data-action="apply-tag-rules">Apply to existing logins</button></div>` : ''}
    <div class="tag-grid">
      ${used.map(card).join('')}
      ${untagged.length ? `
        <article class="tag-card untagged">
          <div class="tag-card-main static"><span class="tag-badge">${icon('tag')}</span><span class="tag-card-text"><b>No tag</b><span class="dim">Logins without any tag</span></span></div>
          <div class="tag-stats"><div><b>${untagged.length}</b><span>login${untagged.length === 1 ? '' : 's'}</span></div></div>
          <button class="btn btn-sm btn-ghost tag-open" data-action="tag-view" data-tag="__none__">View logins${icon('chevronRight')}</button>
        </article>` : ''}
    </div>
    ${unused.length ? `
      <div class="tags-unused"><h3>Not used yet</h3>
        <div class="tag-picker">${unused.map(t => `<button class="tag-opt" data-action="edit-tag" data-tag="${esc(t.name)}" style="--line:${lineColor(t.name, state.lineTags)}" title="Edit ${esc(t.name)}">${tagIcon(t.name) ? icon(tagIcon(t.name)) : '<i></i>'}${esc(t.name)}${tagRuleChips(t) ? `<span class="dim">· ${t.dont_care ? "don't care" : t.rotate_days ? humanDays(t.rotate_days) : ''}${(t.patterns || []).length ? (t.dont_care || t.rotate_days ? ', ' : '') + 'auto' : ''}</span>` : ''}</button>`).join('')}</div>
      </div>` : ''}`;
}

async function applyTagRules() {
  try {
    const res = await api('/api/tags/apply-rules', { method: 'POST' });
    await loadPasswords();
    toast(res.updated ? `Auto-tagged ${plural(res.updated, 'login')}` : 'Every matching login already has its tags', res.updated ? undefined : 'info');
    renderView();
  } catch (e) { toast(e.message, 'error'); }
}

// Tag editor: name, colour, icon, description, rotation rule, auto-tag patterns; merge and delete
function openTagEditor(name) {
  const t = name ? (state.tagMeta || []).find(x => x.name.toLowerCase() === name.toLowerCase()) : null;
  const v = {
    name: t?.name || '', color: t?.color || '', icon: t?.icon || '', description: t?.description || '',
    rule: t?.dont_care ? 'dontcare' : t?.rotate_days ? 'days' : 'ml', days: t?.rotate_days || 90, patterns: (t?.patterns || []).join(', ')
  };
  const autoColor = t ? (() => { const keep = TAG_META[t.name.toLowerCase()]; delete TAG_META[t.name.toLowerCase()]; const c = lineColor(t.name, state.lineTags); if (keep) TAG_META[t.name.toLowerCase()] = keep; return c; })() : LINE_INKS[(state.lineTags || []).length % LINE_INKS.length];
  const others = (state.tagMeta || []).filter(x => !t || x.name.toLowerCase() !== t.name.toLowerCase());
  const DAY_PRESETS = [30, 60, 90, 180, 365];

  const modal = openModal({
    title: t ? `Edit ${t.name}` : 'New tag',
    wide: true,
    body: `
      <div class="tag-preview" id="tg-preview"></div>
      <div class="row-2">
        <div class="field"><label for="tg-name">Name</label><input class="input" id="tg-name" maxlength="40" placeholder="e.g. Finance" value="${esc(v.name)}"></div>
        <div class="field"><label for="tg-desc">Description</label><input class="input" id="tg-desc" maxlength="200" placeholder="What belongs here" value="${esc(v.description)}"></div>
      </div>
      <div class="field"><label>Colour</label>
        <div class="swatches tag-swatches" id="tg-colors">
          <button type="button" class="swatch auto ${!v.color ? 'active' : ''}" data-color="" style="--sw:${autoColor}" title="Automatic"><span>A</span></button>
          ${TAG_COLORS.map(c => `<button type="button" class="swatch ${v.color.toLowerCase() === c ? 'active' : ''}" data-color="${c}" style="--sw:${c}" title="${c}"></button>`).join('')}
        </div>
      </div>
      <div class="field"><label>Icon</label>
        <div class="icon-grid" id="tg-icons">
          <button type="button" class="icon-opt ${!v.icon ? 'active' : ''}" data-icon="" title="Dot"><i class="tag-dot"></i></button>
          ${TAG_ICONS.map(i => `<button type="button" class="icon-opt ${v.icon === i ? 'active' : ''}" data-icon="${i}" title="${i}">${icon(i)}</button>`).join('')}
        </div>
      </div>
      <div class="field"><label>Rotation</label>
        <div class="seg seg-sm" id="tg-rule">
          <button type="button" data-rule="ml" class="${v.rule === 'ml' ? 'active' : ''}">ML lifetime</button>
          <button type="button" data-rule="days" class="${v.rule === 'days' ? 'active' : ''}">Fixed schedule</button>
          <button type="button" data-rule="dontcare" class="${v.rule === 'dontcare' ? 'active' : ''}">Don't care</button>
        </div>
        <div class="rule-days ${v.rule === 'days' ? '' : 'hidden'}" id="tg-days-wrap">
          <span>Rotate every</span>
          <input class="input" id="tg-days" type="number" min="1" max="3650" value="${v.days}">
          <span>days</span>
          <span class="rule-presets">${DAY_PRESETS.map(d => `<button type="button" class="chip" data-days="${d}">${humanDays(d)}</button>`).join('')}</span>
        </div>
        <p class="hint" id="tg-rule-hint"></p>
      </div>
      <div class="field"><label for="tg-patterns">Auto-tag</label>
        <input class="input" id="tg-patterns" placeholder="e.g. bank, paypal, *.edu" value="${esc(v.patterns)}">
        <p class="hint">New and imported logins whose site contains one of these words, or matches a pattern like <span class="mono">*.edu</span>, get this tag. Separate with commas.</p>
        <div id="tg-matches"></div>
      </div>
      ${t ? `
        <div class="tag-danger">
          ${others.length ? `<div class="tag-merge"><span>Merge into</span><select class="input" id="tg-merge-into">${others.map(o => `<option value="${esc(o.name)}">${esc(o.name)}</option>`).join('')}</select><button type="button" class="btn btn-sm" id="tg-merge">${icon('merge')}Merge</button></div>` : ''}
          <button type="button" class="btn btn-sm btn-danger" id="tg-delete">${icon('trash')}Delete tag</button>
        </div>` : ''}
      <div class="form-error" id="tg-error"></div>`,
    foot: `<button class="btn btn-ghost" data-action="modal-close">Cancel</button><button class="btn btn-primary" id="tg-save">${t ? 'Save tag' : 'Create tag'}</button>`
  });

  const patterns = () => $('#tg-patterns', modal).value.split(',').map(x => x.trim()).filter(Boolean);
  const matching = () => {
    const ps = patterns();
    const nm = $('#tg-name', modal).value.trim() || v.name;
    return ps.length ? state.passwords.filter(p => ps.some(pt => patternMatches(pt, p.domain)) && !hasTag(p, nm)) : [];
  };
  const draw = () => {
    const nm = $('#tg-name', modal).value.trim() || 'New tag';
    const color = v.color || autoColor;
    $('#tg-preview', modal).innerHTML = `<span class="line-pill" style="--line:${color}">${v.icon ? icon(v.icon) : '<i></i>'}${esc(nm)}</span><span class="line-head-demo" style="--line:${color}">${v.icon ? `<b class="lh-ico">${icon(v.icon)}</b>` : '<i></i>'}<span>${esc(nm)}</span></span>`;
    $('#tg-days-wrap', modal).classList.toggle('hidden', v.rule !== 'days');
    $('#tg-rule-hint', modal).textContent = v.rule === 'ml' ? 'Each login rotates on the lifetime its ML strength score gives it.'
      : v.rule === 'days' ? 'Overrides the ML lifetime for these logins. A login with several tags follows the shortest schedule.'
      : 'No rotation reminders for these logins. Reuse, weak and breach checks still apply.';
    const m = matching();
    $('#tg-matches', modal).innerHTML = m.length
      ? `<label class="check-row tag-apply"><input type="checkbox" id="tg-apply" checked> Also tag ${plural(m.length, 'existing login')} now: <span class="dim">${esc(m.slice(0, 4).map(p => p.domain).join(', '))}${m.length > 4 ? ` and ${m.length - 4} more` : ''}</span></label>` : '';
  };
  draw();

  $('#tg-name', modal).addEventListener('input', draw);
  $('#tg-patterns', modal).addEventListener('input', draw);
  $('#tg-colors', modal).addEventListener('click', (e) => {
    const b = e.target.closest('.swatch'); if (!b) return;
    v.color = b.dataset.color;
    $$('#tg-colors .swatch', modal).forEach(x => x.classList.toggle('active', x === b));
    draw();
  });
  $('#tg-icons', modal).addEventListener('click', (e) => {
    const b = e.target.closest('.icon-opt'); if (!b) return;
    v.icon = b.dataset.icon;
    $$('#tg-icons .icon-opt', modal).forEach(x => x.classList.toggle('active', x === b));
    draw();
  });
  $('#tg-rule', modal).addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    v.rule = b.dataset.rule;
    $$('#tg-rule button', modal).forEach(x => x.classList.toggle('active', x === b));
    draw();
  });
  $('#tg-days-wrap', modal).addEventListener('click', (e) => {
    const b = e.target.closest('[data-days]'); if (!b) return;
    $('#tg-days', modal).value = b.dataset.days;
  });

  $('#tg-save', modal).addEventListener('click', async () => {
    const err = $('#tg-error', modal);
    const newName = $('#tg-name', modal).value.trim();
    const days = Number($('#tg-days', modal).value);
    if (!newName) { err.textContent = 'Give the tag a name.'; return; }
    if (!t && (state.tagMeta || []).some(x => x.name.toLowerCase() === newName.toLowerCase())) { err.textContent = `There's already a tag called ${newName}.`; return; }
    if (v.rule === 'days' && !(days >= 1 && days <= 3650)) { err.textContent = 'Pick a schedule between 1 day and 10 years.'; return; }
    const apply = $('#tg-apply', modal)?.checked;
    $('#tg-save', modal).disabled = true;
    try {
      await api(`/api/tag-meta/${encodeURIComponent(t ? t.name : newName)}`, { method: 'PUT', body: {
        name: newName, color: v.color || null, icon: v.icon || null, description: $('#tg-desc', modal).value.trim(),
        rotate_days: v.rule === 'days' ? Math.round(days) : null, dont_care: v.rule === 'dontcare', patterns: patterns()
      } });
      let tagged = 0;
      if (apply) tagged = (await api('/api/tags/apply-rules', { method: 'POST' })).updated;
      if (t && state.vaultTag.toLowerCase() === t.name.toLowerCase()) state.vaultTag = newName;
      closeModal();
      await Promise.all([loadTags(), loadPasswords(), loadNotes()]);
      toast(`${t ? 'Saved' : 'Created'} ${newName}${tagged ? ` and tagged ${plural(tagged, 'login')}` : ''}`);
      renderView();
    } catch (e) {
      err.textContent = e.message;
      $('#tg-save', modal).disabled = false;
    }
  });

  $('#tg-merge', modal)?.addEventListener('click', async () => {
    const into = $('#tg-merge-into', modal).value;
    const n = state.passwords.filter(p => hasTag(p, t.name)).length;
    closeModal();
    const ok = await confirmDialog({ title: `Merge ${esc(t.name)} into ${esc(into)}?`, message: `${plural(n, 'login')} tagged <strong>${esc(t.name)}</strong> will be tagged <strong>${esc(into)}</strong> instead, and ${esc(t.name)} goes away. Its auto-tag words move to ${esc(into)}.`, confirmText: 'Merge' });
    if (!ok) return;
    try {
      await api(`/api/tags/${encodeURIComponent(t.name)}/merge`, { method: 'POST', body: { into } });
      if (state.vaultTag.toLowerCase() === t.name.toLowerCase()) state.vaultTag = into;
      await Promise.all([loadTags(), loadPasswords(), loadNotes()]);
      toast(`Merged ${t.name} into ${into}`);
      renderView();
    } catch (e) { toast(e.message, 'error'); }
  });

  $('#tg-delete', modal)?.addEventListener('click', async () => {
    const n = state.passwords.filter(p => hasTag(p, t.name)).length;
    closeModal();
    const ok = await confirmDialog({ title: `Delete ${esc(t.name)}?`, message: `The tag comes off ${plural(n, 'login')} and any notes, along with its colour, icon and rules. The logins themselves are kept.`, confirmText: 'Delete tag', danger: true });
    if (!ok) return;
    try {
      await api(`/api/tags/${encodeURIComponent(t.name)}`, { method: 'DELETE' });
      if (state.vaultTag.toLowerCase() === t.name.toLowerCase()) state.vaultTag = '';
      await Promise.all([loadTags(), loadPasswords(), loadNotes()]);
      toast(`Deleted ${t.name}`);
      renderView();
    } catch (e) { toast(e.message, 'error'); }
  });
  setTimeout(() => $('#tg-name', modal).focus(), 30);
}

// ════════════════════════ ACTIVITY ════════════════════════
const LOG_FILTERS = [['all', 'All'], ['info', 'Info'], ['warn', 'Warnings'], ['danger', 'Critical']];

async function loadActivity() {
  try { state.logs = await api('/api/logs'); } catch (e) { return; }
  renderActivity();
}

function renderActivity() {
  const counts = { all: state.logs.length };
  for (const l of state.logs) counts[l.severity] = (counts[l.severity] || 0) + 1;
  $('#log-filters').innerHTML = LOG_FILTERS.map(([k, label]) =>
    `<button class="chip ${state.logFilter === k ? 'active' : ''}" data-action="log-filter" data-filter="${k}">${label}<span class="count">${counts[k] || 0}</span></button>`).join('');
  const q = state.query.trim().toLowerCase();
  const rows = state.logs
    .filter(l => state.logFilter === 'all' || l.severity === state.logFilter)
    .filter(l => !q || l.event_type.toLowerCase().includes(q) || l.description.toLowerCase().includes(q));
  $('#view-sub').textContent = state.logs.length ? `${state.logs.length} events` : '';
  const sev = { info: ['accent', 'Info'], warn: ['warn', 'Warning'], danger: ['bad', 'Critical'] };
  $('#log-body').innerHTML = rows.length ? rows.map(l => {
    const [tone, label] = sev[l.severity] || sev.info;
    return `<tr>
      <td>${esc(formatDate(l.timestamp))}<div class="dim" style="font-size:11.5px">${esc(relativeTime(l.timestamp))}</div></td>
      <td><span class="event-name">${esc(l.event_type)}</span></td>
      <td>${esc(l.description)}</td>
      <td><span class="badge ${tone}">${label}</span></td>
    </tr>`;
  }).join('') : `<tr><td colspan="4"><div class="empty"><div class="empty-icon">${icon('activity')}</div><p>No events${q || state.logFilter !== 'all' ? ' match this filter' : ' yet'}.</p></div></td></tr>`;
}

// ════════════════════════ SETTINGS ════════════════════════
async function renderSettings() {
  await Promise.all([loadSettings(), loadTags()]);
  const s = state.settings || {};
  $('#set-autolock').checked = !!s.auto_lock_enabled;
  const sel = $('#set-autolock-min');
  if (![...sel.options].some(o => Number(o.value) === s.auto_lock_minutes)) {
    sel.insertAdjacentHTML('beforeend', `<option value="${Number(s.auto_lock_minutes)}">${Number(s.auto_lock_minutes)} minutes</option>`);
  }
  sel.value = String(s.auto_lock_minutes || 15);
  sel.disabled = !s.auto_lock_enabled;
  $('#set-popup-pos').value = s.popup_position || 'cursor';
  const startup = await bridge.invoke('get-startup-setting').catch(() => false);
  $('#set-startup').checked = !!startup;

  const theme = readPref('valtr.theme', 'system');
  $$('#theme-seg button').forEach(b => b.classList.toggle('active', b.dataset.theme === theme));
  const accent = readPref('valtr.accent', 'indigo');
  $('#accent-swatches').innerHTML = Object.entries(ACCENTS).map(([k, a]) =>
    `<button class="swatch ${k === accent ? 'active' : ''}" style="--sw:${a.hex}" data-action="set-accent" data-accent="${k}" title="${a.label}"></button>`).join('');

  renderHotkey();
  state.update = await bridge.invoke('update-get').catch(() => null);
  renderUpdate();
}

// Settings → Updates: what the auto-updater in the main process is doing
function renderUpdate() {
  const u = state.update;
  const btn = $('#update-btn');
  if (!btn) return;
  $('#app-version').textContent = u?.version ? u.version : '';
  const supported = !!u?.supported;
  $('#update-auto-row').classList.toggle('hidden', !supported);
  btn.classList.toggle('hidden', !supported);
  if (!supported) {
    $('#update-status').textContent = 'Running from source: update with git pull.';
    return;
  }
  $('#set-auto-update').checked = !!u.auto;
  const checked = u.checkedAt ? ` Checked ${timeAgoShort(u.checkedAt)}.` : '';
  const text = {
    idle: u.auto ? 'Checks for updates automatically.' : 'Automatic updates are off.',
    checking: 'Checking for updates…',
    current: `You're on the latest version.${checked}`,
    downloading: `Downloading ${u.available}… ${u.progress || 0}%`,
    ready: `Version ${u.available} is ready. It installs when Cipher restarts.`,
    error: `${u.error || 'Couldn\'t check for updates.'}${checked}`
  }[u.status] || '';
  $('#update-status').textContent = text;
  const ready = u.status === 'ready';
  btn.dataset.action = ready ? 'update-install' : 'update-check';
  btn.classList.toggle('btn-primary', ready);
  btn.disabled = u.status === 'checking' || u.status === 'downloading';
  btn.innerHTML = ready ? `${icon('refresh')}Restart and update` : `${icon('refresh')}Check now`;
}

function timeAgoShort(ms) {
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
}

async function saveSetting(body, message = 'Settings saved') {
  try {
    await api('/api/settings', { method: 'POST', body });
    await loadSettings();
    if (message) toast(message);
    return true;
  } catch (e) {
    toast(e.message, 'error');
    return false;
  }
}

function renderHotkey() {
  const hk = state.hotkey || { hotkey: 'ctrl+shift+l', ok: true };
  $('#sidebar-hotkey').innerHTML = keycaps(hk.hotkey);
  const dot = $('#hotkey-dot');
  dot.className = 'status-dot ' + (state.hotkey ? (hk.ok ? 'ok' : 'bad') : '');
  if (state.recording) return;
  $('#hotkey-caps').classList.remove('recording');
  $('#hotkey-caps').innerHTML = keycaps(hk.hotkey);
  const status = $('#hotkey-status');
  if (!state.hotkey) {
    status.textContent = 'Opens the AutoFill popup from any app.';
    status.classList.remove('bad');
  } else if (hk.ok) {
    status.textContent = 'Active — press it in any app to open the AutoFill popup.';
    status.classList.remove('bad');
  } else {
    status.textContent = `Not working: ${hk.error || 'registration failed'} Choose another shortcut.`;
    status.classList.add('bad');
  }
}

const KEY_NAMES = {
  Space: 'space', Tab: 'tab', Enter: 'enter', Backspace: 'backspace', Delete: 'delete', Insert: 'insert', Home: 'home', End: 'end',
  PageUp: 'pageup', PageDown: 'pagedown', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Minus: '-', Equal: '=', Backquote: '`'
};

function codeToKey(code) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return code.toLowerCase();
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code.toLowerCase();
  return KEY_NAMES[code] || null;
}

async function startHotkeyRecording() {
  if (state.recording) { cancelHotkeyRecording(); return; }
  await bridge.invoke('hotkey-suspend').catch(() => {});
  const caps = $('#hotkey-caps');
  caps.classList.add('recording');
  caps.innerHTML = '<span class="rec-hint">Press a shortcut…</span>';
  $('#hotkey-record').innerHTML = `${icon('x')}Cancel`;
  $('#hotkey-status').textContent = 'Hold Ctrl, Alt, Shift or Win and press a key. Esc cancels.';
  $('#hotkey-status').classList.remove('bad');

  const onKey = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') { cancelHotkeyRecording(); return; }
    const mods = [];
    if (e.ctrlKey) mods.push('ctrl');
    if (e.altKey) mods.push('alt');
    if (e.shiftKey) mods.push('shift');
    if (e.metaKey) mods.push('win');
    const key = codeToKey(e.code);
    if (!key) {
      caps.innerHTML = mods.length ? keycaps(mods.join('+')) + '<kbd>…</kbd>' : '<span class="rec-hint">Press a shortcut…</span>';
      return;
    }
    if (!mods.length && !/^f\d+$/.test(key)) {
      $('#hotkey-status').textContent = 'Add a modifier key (Ctrl, Alt, Shift or Win) so the shortcut doesn\'t interfere with typing.';
      return;
    }
    const combo = [...mods, key].join('+');
    finishRecording();
    const result = await bridge.invoke('hotkey-set', combo).catch(() => null);
    if (!result) {
      toast('Hotkeys can only be changed in the desktop app', 'warn');
      return;
    }
    state.hotkey = result;
    if (result.ok) {
      await saveSetting({ hotkey: combo }, null);
      toast(`Quick access is now ${prettyHotkey(combo).join('+')}`);
    } else {
      toast(result.error || 'That shortcut is unavailable', 'error');
    }
    renderHotkey();
  };
  const onBlur = () => cancelHotkeyRecording();
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', onBlur);
  state.recording = { onKey, onBlur };
}

function finishRecording() {
  if (!state.recording) return;
  window.removeEventListener('keydown', state.recording.onKey, true);
  window.removeEventListener('blur', state.recording.onBlur);
  state.recording = null;
  $('#hotkey-record').innerHTML = `${icon('keyboard')}Change`;
}

function cancelHotkeyRecording() {
  if (!state.recording) return;
  finishRecording();
  // Re-register the existing hotkey: leaving it suspended is what used to kill quick access
  bridge.invoke('hotkey-resume').then(s => { if (s) state.hotkey = s; renderHotkey(); }).catch(() => renderHotkey());
}

function openChangeMaster() {
  const modal = openModal({
    title: 'Change master password',
    body: `
      <p>Every password and note is re-encrypted with the new key. Keep Cipher open until it finishes.</p>
      <div class="field"><label for="cm-old">Current master password</label><input class="input" id="cm-old" type="password" autocomplete="current-password"></div>
      <div class="field"><label for="cm-new">New master password</label><input class="input" id="cm-new" type="password" autocomplete="new-password"></div>
      <div class="field"><label for="cm-confirm">Confirm new password</label><input class="input" id="cm-confirm" type="password" autocomplete="new-password"></div>
      <ul class="req-list" id="cm-req"><li data-req="len">At least 8 characters</li><li data-req="upper">An uppercase letter</li><li data-req="lower">A lowercase letter</li><li data-req="digit">A number</li><li data-req="symbol">A symbol</li></ul>
      <div class="form-error" id="cm-error"></div>`,
    foot: `<button class="btn btn-ghost" data-action="modal-close">Cancel</button><button class="btn btn-primary" id="cm-save">Change password</button>`
  });
  $('#cm-new', modal).addEventListener('input', () => {
    const r = passwordRequirements($('#cm-new', modal).value);
    $$('#cm-req li', modal).forEach(li => li.classList.toggle('ok', r[li.dataset.req]));
  });
  $('#cm-save', modal).addEventListener('click', async () => {
    const oldPw = $('#cm-old', modal).value;
    const newPw = $('#cm-new', modal).value;
    const err = $('#cm-error', modal);
    if (!Object.values(passwordRequirements(newPw)).every(Boolean)) { err.textContent = 'The new password doesn\'t meet all the requirements.'; return; }
    if (newPw !== $('#cm-confirm', modal).value) { err.textContent = 'The new passwords don\'t match.'; return; }
    const btn = $('#cm-save', modal);
    btn.disabled = true;
    btn.textContent = 'Re-encrypting…';
    try {
      const res = await api('/api/change-master', { method: 'POST', body: { old_password: oldPw, new_password: newPw } });
      closeModal();
      toast(res.message);
      state.status = await api('/api/status');
      if (state.view === 'health') renderHealth();
    } catch (e) {
      err.textContent = e.message;
      btn.disabled = false;
      btn.textContent = 'Change password';
    }
  });
  setTimeout(() => $('#cm-old', modal).focus(), 30);
}

// Ask for the master password and run `onSubmit` with it; the dialog stays open (showing the
// error) until onSubmit succeeds, so a typo can simply be retried.
function askMasterPassword({ title, message, confirmText, danger = false, onSubmit }) {
  const modal = openModal({
    title,
    body: `${message}<div class="field"><label for="mp-input">Master password</label><input class="input" id="mp-input" type="password" autocomplete="current-password"></div><div class="form-error" id="mp-error"></div>`,
    foot: `<button class="btn btn-ghost" data-action="modal-close">Cancel</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="mp-ok">${esc(confirmText)}</button>`
  });
  const input = $('#mp-input', modal);
  const btn = $('#mp-ok', modal);
  const submit = async () => {
    if (!input.value || btn.disabled) return;
    btn.disabled = true;
    try {
      await onSubmit(input.value);
      closeModal();
    } catch (e) {
      $('#mp-error', modal).textContent = e.message;
      btn.disabled = false;
      input.select();
    }
  };
  btn.addEventListener('click', submit);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  setTimeout(() => input.focus(), 30);
}

function exportVault() {
  askMasterPassword({
    title: 'Export passwords',
    message: '<p>The CSV file contains <strong class="danger-text">every password in plain text</strong>. Anyone who opens it can read them. Delete it once you\'ve used it.</p>',
    confirmText: 'Export',
    danger: true,
    onSubmit: async (password) => {
      const data = await api('/api/export', { method: 'POST', body: { master_password: password } });
      const url = URL.createObjectURL(new Blob([data.csv_content], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `cipher-export-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast('Export ready');
    }
  });
}

async function importVault(file) {
  const text = await file.text();
  const rows = Math.max(0, text.trim().split('\n').length - 1);
  askMasterPassword({
    title: 'Import passwords',
    message: `<p>Importing <strong>${esc(file.name)}</strong> (${rows} row${rows === 1 ? '' : 's'}). Logins that already exist are skipped.</p>`,
    confirmText: 'Import',
    onSubmit: async (password) => {
      const data = await api('/api/import', { method: 'POST', body: { master_password: password, csv_content: text } });
      toast(data.message);
      await Promise.all([loadPasswords(), loadTags()]);
      renderView();
    }
  });
}

function openReset() {
  const modal = openModal({
    title: 'Reset vault',
    body: `
      <p>This permanently deletes <strong class="danger-text">every password, note, tag, setting and log</strong>. There is no undo, and no way to recover the data afterwards.</p>
      <div class="field"><label for="reset-confirm">Type <span class="mono">RESET</span> to confirm</label><input class="input mono" id="reset-confirm" autocomplete="off"></div>
      <div class="form-error" id="reset-error"></div>`,
    foot: `<button class="btn btn-ghost" data-action="modal-close">Cancel</button><button class="btn btn-danger" id="reset-go" disabled>Delete everything</button>`
  });
  const input = $('#reset-confirm', modal);
  input.addEventListener('input', () => { $('#reset-go', modal).disabled = input.value !== 'RESET'; });
  $('#reset-go', modal).addEventListener('click', async () => {
    try {
      await api('/api/reset', { method: 'POST', body: { confirm: input.value } });
      closeModal();
      state.view = 'vault';
      state.settings = null;
      showLock();
      toast('Vault reset');
    } catch (e) { $('#reset-error', modal).textContent = e.message; }
  });
  setTimeout(() => input.focus(), 30);
}

// ════════════════════════ MODALS ════════════════════════
let modalCloseHandler = null;
let modalStack = [];

function openModal({ title, body, foot = '', wide = false, onClose = null, stack = false }) {
  const root = $('#modal-root');
  const modal = $('#modal');
  if (stack && !root.classList.contains('hidden')) {
    // Remember the current modal so a nested dialog (e.g. confirm) can return to it
    modalStack.push({ wide: modal.classList.contains('wide'), onClose: modalCloseHandler, nodes: Array.from(modal.childNodes) });
  } else if (modalCloseHandler) {
    const h = modalCloseHandler;
    modalCloseHandler = null;
    h();
  }
  modal.classList.toggle('wide', wide);
  modal.innerHTML = `
    <div class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-action="modal-close" title="Close">${icon('x')}</button></div>
    <div class="modal-body">${body}</div>
    ${foot ? `<div class="modal-foot">${foot}</div>` : ''}`;
  modalCloseHandler = onClose;
  root.classList.remove('hidden');
  return modal;
}

function closeModal() {
  const handler = modalCloseHandler;
  modalCloseHandler = null;
  if (handler) handler();
  const modal = $('#modal');
  const prev = modalStack.pop();
  if (prev) {
    modal.replaceChildren(...prev.nodes);
    modal.classList.toggle('wide', prev.wide);
    modalCloseHandler = prev.onClose;
    return;
  }
  $('#modal-root').classList.add('hidden');
  modal.innerHTML = '';
}

function closeAllModals() {
  while (modalStack.length) closeModal();
  if (!$('#modal-root').classList.contains('hidden')) closeModal();
}

function confirmDialog({ title, message, confirmText = 'Confirm', danger = false, stack = false }) {
  return new Promise(resolve => {
    const modal = openModal({
      title,
      body: `<p>${message}</p>`,
      foot: `<button class="btn btn-ghost" data-action="modal-close">Cancel</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="cf-ok">${esc(confirmText)}</button>`,
      onClose: () => resolve(false),
      stack
    });
    $('#cf-ok', modal).addEventListener('click', () => {
      modalCloseHandler = null;
      closeModal();
      resolve(true);
    });
    setTimeout(() => $('#cf-ok', modal)?.focus(), 30);
  });
}

function promptDialog({ title, label, value = '', placeholder = '', confirmText = 'Save', stack = false }) {
  return new Promise(resolve => {
    const modal = openModal({
      title,
      body: `<div class="field"><label for="pd-input">${esc(label)}</label><input class="input" id="pd-input" value="${esc(value)}" placeholder="${esc(placeholder)}" maxlength="60"></div>`,
      foot: `<button class="btn btn-ghost" data-action="modal-close">Cancel</button><button class="btn btn-primary" id="pd-ok">${esc(confirmText)}</button>`,
      onClose: () => resolve(null),
      stack
    });
    const input = $('#pd-input', modal);
    const ok = () => {
      const v = input.value.trim();
      if (!v) return;
      modalCloseHandler = null;
      closeModal();
      resolve(v);
    };
    $('#pd-ok', modal).addEventListener('click', ok);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
    setTimeout(() => { input.focus(); input.select(); }, 30);
  });
}

// ════════════════════════ EVENTS ════════════════════════
const actions = {
  'lock': () => lockNow(),
  'toggle-visibility': (el) => {
    const input = $('#' + el.dataset.target);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    el.innerHTML = icon(show ? 'eyeOff' : 'eye');
  },
  'open-reset': () => openReset(),
  'goto-hotkey': () => { switchView('settings'); setTimeout(() => $('#settings-quick').scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); },
  'modal-close': () => closeModal(),

  'new-entry': () => openEntryEditor(),
  'edit-entry': (el) => openEntryEditor(Number(el.dataset.id), { focus: el.dataset.focus }),
  'delete-entry': (el) => deleteEntry(Number(el.dataset.id)),
  'toggle-dont-care': (el) => toggleDontCare(Number(el.dataset.id)),
  'select-entry': (el, e) => {
    const id = Number(el.dataset.id);
    // In select mode (or with Ctrl held) a click picks the row; Shift picks a range
    if (state.view === 'vault' && el.closest('#vault-list') && (state.bulk || e.ctrlKey || e.metaKey)) bulkPick(id, e.shiftKey);
    else selectEntry(id);
  },
  'bulk-toggle': () => setBulk(!state.bulk),
  'bulk-all': () => { for (const p of filteredPasswords()) state.bulk.add(p.id); renderVault(); },
  'bulk-none': () => { state.bulk.clear(); state.bulkAnchor = null; renderVault(); },
  'bulk-tag': () => bulkTag(),
  'bulk-dontcare': () => bulkDontCare(),
  'bulk-delete': () => bulkDelete(),
  'goto-entry': (el) => { state.vaultFilter = 'all'; state.vaultTag = ''; state.selectedId = Number(el.dataset.id); switchView('vault'); setTimeout(() => $(`#vault-list .entry[data-id="${el.dataset.id}"]`)?.scrollIntoView({ block: 'center' }), 30); },
  'merge-entries': (el) => mergeEntries(Number(el.dataset.id)),
  'split-entry': (el) => openSplitFlow(Number(el.dataset.id)),
  'keep-apart': (el) => {
    const p = state.passwords.find(x => x.id === Number(el.dataset.id));
    if (p) keepApart(sameSitePasswordSiblings(p));
    renderDetail();
    toast("Kept as separate accounts");
  },
  'vault-filter': (el) => { state.vaultFilter = el.dataset.filter; renderVault(); },
  'vault-filter-go': (el) => { state.vaultFilter = el.dataset.filter; state.vaultTag = ''; switchView('vault'); },
  'goto-health': () => switchView('health'),
  'goto-tags': () => switchView('tags'),
  'start-tour': () => startTour(),
  'clear-vault-tag': () => { state.vaultTag = ''; renderVault(); },
  'tag-view': (el) => { state.vaultTag = el.dataset.tag; state.vaultFilter = 'all'; switchView('vault'); },
  'new-tag': () => openTagEditor(null),
  'edit-tag': (el) => openTagEditor(el.dataset.tag),
  'apply-tag-rules': () => applyTagRules(),
  'reveal': (el) => {
    const k = el.dataset.key;
    if (state.revealed.has(k)) state.revealed.delete(k); else state.revealed.add(k);
    renderDetail();
  },
  'copy-text': (el) => copySecret(el.dataset.value, el.dataset.label || 'Copied'),
  'copy-password': (el) => {
    const p = state.passwords.find(x => x.id === Number(el.dataset.id));
    if (p) copySecret(p.password, 'Password copied');
  },
  'copy-history': (el) => {
    const p = state.passwords.find(x => x.id === Number(el.dataset.id));
    const h = p?.history?.[Number(el.dataset.index)];
    if (h) copySecret(h.password, 'Old password copied');
  },
  'open-site': (el) => window.open('https://' + el.dataset.host, '_blank'),
  'open-url': (el) => { if (/^https:\/\//.test(el.dataset.url)) window.open(el.dataset.url, '_blank'); },
  'change-password': (el) => openChangeFlow(Number(el.dataset.id)),

  'new-note': () => openNoteEditor(),
  'edit-note': (el) => openNoteEditor(Number(el.dataset.id)),
  'note-filter': (el) => { state.noteTag = el.dataset.tag; renderNotes(); },
  'reveal-note': (el, e) => {
    e.stopPropagation();
    const k = 'note' + el.dataset.id;
    if (state.revealed.has(k)) state.revealed.delete(k); else state.revealed.add(k);
    renderNotes();
  },
  'copy-note': (el, e) => {
    e.stopPropagation();
    const n = state.notes.find(x => x.id === Number(el.dataset.id));
    if (n) copySecret(n.content, 'Note copied');
  },

  'gen-copy': () => copySecret(state.gen.value, 'Password copied'),
  'gen-regenerate': () => regenerate(),
  'gen-save': () => openEntryEditor(null, { password: state.gen.value }),
  'copy-gen-history': (el) => copySecret(state.gen.history[Number(el.dataset.index)], 'Password copied'),
  'save-context': () => savePersonalContext(),

  'breach-check': () => runBreachCheck(),
  'health-jump': (el) => $('#hs-' + el.dataset.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  'open-change-master': () => openChangeMaster(),
  'update-check': async () => { state.update = await bridge.invoke('update-check').catch(() => state.update); renderUpdate(); },
  'update-install': () => bridge.invoke('update-install'),

  'log-filter': (el) => { state.logFilter = el.dataset.filter; renderActivity(); },
  'refresh-activity': () => loadActivity(),

  'record-hotkey': () => startHotkeyRecording(),
  'set-accent': (el) => { writePref('valtr.accent', el.dataset.accent); applyAppearance(); renderSettings(); },
  'import': () => $('#import-file').click(),
  'export': () => exportVault()
};

function bindStatic() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.action];
    if (!fn) return;
    e.preventDefault();
    fn(el, e);
  });

  $$('.nav-item').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));
  $('#lock-form').addEventListener('submit', handleLockSubmit);
  $('#master-input').addEventListener('input', updateRequirements);

  $('#search').addEventListener('input', (e) => {
    state.query = e.target.value;
    if (state.view === 'vault') renderVault();
    else if (state.view === 'notes') renderNotes();
    else if (state.view === 'activity') renderActivity();
  });
  $('#search').addEventListener('keydown', (e) => {
    if (state.view !== 'vault') return;
    if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(1); }
    if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(-1); }
    if (e.key === 'Enter') {
      const p = state.passwords.find(x => x.id === state.selectedId);
      if (p) copySecret(p.password, 'Password copied');
    }
  });
  $('#vault-list').addEventListener('keydown', (e) => {
    if (state.bulk && e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); actions['bulk-all'](); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(1); }
    if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(-1); }
  });

  // Generator
  $('#gen-length').addEventListener('input', () => { updateLengthFill(); if (state.gen.mode === 'random') regenerate(); });
  ['#gen-upper', '#gen-digits', '#gen-symbols', '#gen-ambiguous'].forEach(id => $(id).addEventListener('change', () => regenerate()));
  $$('#gen-mode button').forEach(b => b.addEventListener('click', () => setGenMode(b.dataset.mode)));

  // Settings
  $('#set-autolock').addEventListener('change', async (e) => {
    $('#set-autolock-min').disabled = !e.target.checked;
    await saveSetting({ auto_lock_enabled: e.target.checked }, e.target.checked ? 'Auto-lock on' : 'Auto-lock off');
  });
  $('#set-autolock-min').addEventListener('change', (e) => saveSetting({ auto_lock_minutes: Number(e.target.value) }, 'Auto-lock timer updated'));
  $('#set-popup-pos').addEventListener('change', async (e) => {
    if (await saveSetting({ popup_position: e.target.value }, 'Popup position updated')) bridge.invoke('popup-position-set', e.target.value).catch(() => {});
  });
  $('#set-auto-update').addEventListener('change', async (e) => {
    const s = await bridge.invoke('update-set-auto', e.target.checked).catch(() => null);
    if (!s) return;
    state.update = s;
    renderUpdate();
    toast(s.auto ? 'Cipher will update itself' : 'Automatic updates are off');
  });
  $('#set-startup').addEventListener('change', async (e) => {
    const enabled = await bridge.invoke('set-startup-setting', e.target.checked).catch(() => null);
    if (enabled === null) { toast('Only available in the desktop app', 'warn'); e.target.checked = false; return; }
    e.target.checked = !!enabled;
    toast(enabled ? 'Cipher will start with Windows' : 'Cipher won\'t start with Windows');
  });
  $$('#theme-seg button').forEach(b => b.addEventListener('click', () => {
    writePref('valtr.theme', b.dataset.theme);
    applyAppearance();
    $$('#theme-seg button').forEach(x => x.classList.toggle('active', x === b));
  }));
  $('#import-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) importVault(file);
  });

  // Modal: click outside / Esc
  $('#modal-root').addEventListener('mousedown', (e) => { if (e.target.id === 'modal-root') closeModal(); });

  document.addEventListener('keydown', (e) => {
    if (state.recording) return;
    const inApp = !$('#screen-app').classList.contains('hidden');
    const modalOpen = !$('#modal-root').classList.contains('hidden');
    if (e.key === 'Escape') {
      if (modalOpen) { closeModal(); return; }
      if (state.bulk && state.view === 'vault') { setBulk(false); return; }
      if (document.activeElement === $('#search') && state.query) {
        $('#search').value = '';
        state.query = '';
        $('#search').dispatchEvent(new Event('input'));
      }
      return;
    }
    if (!inApp || modalOpen || !e.ctrlKey) return;
    const k = e.key.toLowerCase();
    if (k === 'f' && VIEWS[state.view].search) { e.preventDefault(); $('#search').focus(); $('#search').select(); }
    else if (k === 'n') { e.preventDefault(); state.view === 'notes' ? openNoteEditor() : openEntryEditor(); }
    else if (k === 'l') { e.preventDefault(); lockNow(); }
  });

  for (const evt of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(evt, pingActivity, { passive: true });
  window.addEventListener('focus', pollStatus);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pollStatus(); });
}
