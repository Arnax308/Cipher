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
  noteTag: 'all',
  logFilter: 'all',
  hotkey: null,
  recording: null,
  gen: { mode: 'random', value: '', history: [] }
};

const VIEWS = {
  vault: { title: 'Passwords', search: 'Search passwords' },
  notes: { title: 'Secure notes', search: 'Search notes' },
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
  bindStatic();
  onUnauthorized = () => showLock('Your vault was locked.');
  bridge.on('vault-locked', () => showLock());
  bridge.on('hotkey-status', s => { state.hotkey = s; renderHotkey(); });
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
  clearInterval(statusTimer);
  cancelHotkeyRecording();
  closeAllModals();
  // Drop decrypted data from memory and the DOM
  state.passwords = [];
  state.notes = [];
  state.logs = [];
  state.revealed.clear();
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
  setTimeout(() => (setup ? $('#setup-name') : $('#master-input')).focus(), 50);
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
    err.textContent = ex.status === 401 ? 'Incorrect master password.' : ex.message;
    $('#master-input').select();
  } finally {
    btn.disabled = false;
    $('#lock-submit-text').textContent = setup ? 'Create vault' : 'Unlock';
  }
}

async function enterApp() {
  showScreen('screen-app');
  clearInterval(statusTimer);
  statusTimer = setInterval(pollStatus, 15000);
  await loadAll();
  switchView(state.view);
}

async function pollStatus() {
  try {
    state.status = await api('/api/status');
    if (!state.status.is_unlocked) showLock('Locked after inactivity.');
  } catch (e) { /* backend restarting */ }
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
  $('#nav-count-vault').textContent = state.passwords.length || '';
  const issues = [...state.flags.values()].filter(f => f.weak || f.reused || f.expired).length;
  $('#nav-count-health').textContent = issues || '';
}

async function loadNotes() {
  try {
    state.notes = await api('/api/notes');
    $('#nav-count-notes').textContent = state.notes.length || '';
  } catch (e) { /* locked */ }
}

async function loadTags() {
  try { state.tags = await api('/api/tags'); } catch (e) { /* locked */ }
}

async function loadSettings() {
  try {
    state.settings = await api('/api/settings');
    const name = state.settings.user_name || 'You';
    $('#me-name').textContent = name;
    $('#me-avatar').textContent = (name.trim()[0] || '?').toUpperCase();
  } catch (e) { /* locked */ }
}

function computeFlags() {
  const counts = new Map();
  for (const p of state.passwords) counts.set(p.password, (counts.get(p.password) || 0) + 1);
  state.flags = new Map(state.passwords.map(p => {
    const ttl = p.ttl_days || 365;
    const remaining = ttl - daysSince(p.updated_at || p.created_at);
    // "Don't care": kept for the record, never rotated. Reuse still counts: a leak of this site
    // would expose every other site that shares the password.
    const dontCare = !!p.dont_care;
    return [p.id, {
      dontCare,
      weak: !dontCare && (p.strength_score ?? 1) < 0.5,
      reused: counts.get(p.password) > 1,
      reuseCount: counts.get(p.password),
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
  else if (v === 'activity') html = `<button class="btn" data-action="refresh-activity">${icon('refresh')}Refresh</button>`;
  host.innerHTML = html;
  $('#view-sub').textContent = '';
}

// ════════════════════════ PASSWORDS ════════════════════════
const VAULT_FILTERS = [
  ['all', 'All', () => true],
  ['weak', 'Weak', f => f.weak],
  ['reused', 'Reused', f => f.reused],
  ['expiring', 'Expiring', f => f.expired || f.expiring],
  ['dontcare', "Don't care", f => f.dontCare]
];

function filteredPasswords() {
  const q = state.query.trim().toLowerCase();
  const filter = VAULT_FILTERS.find(f => f[0] === state.vaultFilter) || VAULT_FILTERS[0];
  return state.passwords
    .filter(p => filter[2](state.flags.get(p.id) || {}))
    .filter(p => !state.vaultTag || (p.category || '').toLowerCase() === state.vaultTag.toLowerCase())
    .filter(p => !q || p.domain.toLowerCase().includes(q) || p.username.toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q))
    .sort((a, b) => siteLabel(a.domain).localeCompare(siteLabel(b.domain)) || a.username.localeCompare(b.username));
}

function renderVault() {
  $('#view-sub').textContent = state.passwords.length ? `${state.passwords.length} saved` : '';
  renderVaultFilters();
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
    list.innerHTML = `<div class="empty"><div class="empty-icon">${icon('search')}</div><h3>No matches</h3><p>Try a different search or filter.</p></div>`;
    state.selectedId = null;
    renderDetail();
    return;
  }

  if (!items.some(p => p.id === state.selectedId)) state.selectedId = items[0].id;

  let html = '';
  let group = '';
  for (const p of items) {
    const label = siteLabel(p.domain);
    const letter = /[a-z]/i.test(label[0]) ? label[0].toUpperCase() : '#';
    if (letter !== group) {
      group = letter;
      html += `<div class="list-group-label">${esc(letter)}</div>`;
    }
    const f = state.flags.get(p.id) || {};
    const dot = f.weak || f.expired ? '<span class="flag-dot bad"></span>' : (f.reused || f.expiring ? '<span class="flag-dot warn"></span>' : '');
    html += `
      <button class="entry ${p.id === state.selectedId ? 'selected' : ''} ${f.dontCare ? 'dont-care' : ''}" data-action="select-entry" data-id="${p.id}" ${f.dontCare ? `title="Don't care: not checked for rotation"` : ''}>
        ${avatar(p.domain)}
        <span class="entry-text">
          <span class="entry-title">${esc(p.domain)}</span>
          <span class="entry-sub">${esc(p.username)}</span>
        </span>
        <span class="entry-flags">${dot}</span>
      </button>`;
  }
  list.innerHTML = html;
  renderDetail();
}

function renderVaultFilters() {
  const counts = {};
  for (const [key, , test] of VAULT_FILTERS) counts[key] = state.passwords.filter(p => test(state.flags.get(p.id) || {})).length;
  const tagsInUse = [...new Set(state.passwords.map(p => p.category).filter(Boolean))].sort();
  let html = VAULT_FILTERS.map(([key, label]) =>
    `<button class="chip ${state.vaultFilter === key ? 'active' : ''}" data-action="vault-filter" data-filter="${key}">${label}<span class="count">${counts[key]}</span></button>`
  ).join('');
  if (tagsInUse.length) {
    html += `<select class="input" id="vault-tag-select" title="Filter by tag"><option value="">All tags</option>${
      tagsInUse.map(t => `<option value="${esc(t)}" ${t === state.vaultTag ? 'selected' : ''}>${esc(t)}</option>`).join('')
    }</select>`;
  }
  $('#vault-filters').innerHTML = html;
  const sel = $('#vault-tag-select');
  if (sel) sel.addEventListener('change', () => { state.vaultTag = sel.value; renderVault(); });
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

  const badges = [];
  if (f.dontCare) badges.push(`<span class="badge">${icon('moon')}Don't care</span>`);
  if (p.category) badges.push(`<span class="badge">${icon('tag')}${esc(p.category)}</span>`);
  if (f.weak) badges.push(`<span class="badge bad">${icon('alert')}Weak</span>`);
  if (f.reused) badges.push(`<span class="badge warn">${icon('copy')}Reused ×${f.reuseCount}</span>`);
  if (f.expired) badges.push(`<span class="badge bad">${icon('clock')}Expired</span>`);
  else if (f.expiring) badges.push(`<span class="badge warn">${icon('clock')}Expires in ${f.remaining}d</span>`);

  const userRow = users.length > 1
    ? `<div class="user-chips">${users.map(u => `<span class="user-chip">${esc(u)}<button class="icon-btn" data-action="copy-text" data-value="${esc(u)}" data-label="Username copied" title="Copy">${icon('copy')}</button></span>`).join('')}</div>`
    : esc(p.username);

  const history = (p.history || []).slice().reverse();

  host.innerHTML = `
    <div class="detail">
      <div class="detail-head">
        ${avatar(p.domain, 'lg')}
        <div style="min-width:0">
          <h2>${esc(p.domain)}</h2>
          <div class="sub">${badges.join('') || '<span class="dim">No issues</span>'}</div>
        </div>
        <div class="actions">
          ${isSite ? `<button class="icon-btn" data-action="open-site" data-host="${esc(host_)}" title="Open ${esc(host_)}">${icon('external')}</button>` : ''}
          <button class="icon-btn ${f.dontCare ? 'on' : ''}" data-action="toggle-dont-care" data-id="${p.id}" title="${f.dontCare ? 'Track this login for rotation again' : "Don't care: stop rotation reminders for this login"}" aria-pressed="${f.dontCare}">${icon('moon')}</button>
          <button class="btn btn-sm" data-action="edit-entry" data-id="${p.id}">${icon('pencil')}Edit</button>
          <button class="icon-btn danger" data-action="delete-entry" data-id="${p.id}" title="Delete">${icon('trash')}</button>
        </div>
      </div>

      ${siblings.length > 1 ? `
        <div class="banner info">${icon('merge')}<span>${siblings.length} accounts on this site share the same password. Merge them into one entry?</span>
          <button class="btn btn-sm" data-action="merge-entries" data-id="${p.id}">Merge</button></div>` : ''}

      <div class="fields">
        <div class="frow">
          <span class="flabel">Username</span>
          <span class="fvalue">${userRow}</span>
          <span class="fbtns">${users.length > 1 ? '' : `<button class="icon-btn" data-action="copy-text" data-value="${esc(p.username)}" data-label="Username copied" title="Copy username">${icon('copy')}</button>`}</span>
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
          <span class="flabel">Strength</span>
          <span class="fvalue strength-line">
            ${meterHtml(p.strength_score ?? 0, strength.tone)}
            <span class="tone-${strength.tone}" style="font-weight:600">${strength.label}</span>
            <span class="dim">${score}/100</span>
          </span>
          <span></span>
        </div>
      </div>

      <div class="detail-section">
        <div class="meta-grid">
          <div class="meta"><span>Rotation</span><strong class="${f.expired ? 'tone-bad' : f.expiring ? 'tone-warn' : ''}">${f.dontCare ? `<span class="dim">Not tracked</span>` : f.expired ? `Overdue by ${humanDays(-f.remaining)}` : `Due in ${humanDays(f.remaining)}`}</strong></div>
          <div class="meta"><span>Last changed</span><strong>${esc(relativeTime(p.updated_at))}</strong></div>
          <div class="meta"><span>Created</span><strong>${esc(new Date(p.created_at).toLocaleDateString())}</strong></div>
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
    message: `They'll become one entry for <strong>${esc(p.domain)}</strong> with the usernames <strong>${esc(usernames.join(', '))}</strong>. AutoFill lets you pick which username to type.`,
    confirmText: 'Merge'
  });
  if (!ok) return;
  const [primary, ...rest] = group;
  try {
    // Delete the duplicates first so the merged username can't clash with one of them
    for (const r of rest) await api(`/api/passwords/${r.id}`, { method: 'DELETE' });
    await api(`/api/passwords/${primary.id}`, {
      method: 'PUT',
      body: { domain: primary.domain, username: usernames.join(', '), password: primary.password, note_id: primary.note_id, category: primary.category || group.find(g => g.category)?.category || null }
    });
    toast(`Merged into one entry`);
    state.selectedId = primary.id;
    await loadPasswords();
    renderVault();
  } catch (e) { toast(e.message, 'error'); }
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
  const tags = [...new Set([...state.tags, ...(p?.category ? [p.category] : [])])];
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
        <div class="field">
          <label for="e-pass">Password</label>
          <div class="input-group">
            <input class="input mono" id="e-pass" type="password" value="${esc(p?.password || opts.password || '')}" required>
            <button type="button" class="icon-btn" id="e-reveal" title="Show password">${icon('eye')}</button>
            <button type="button" class="icon-btn" id="e-generate" title="Generate a strong password">${icon('sparkles')}</button>
          </div>
          <div class="pw-strength"><div class="meter" id="e-meter"><i></i><i></i><i></i><i></i></div><span id="e-strength"></span></div>
        </div>
        <div class="row-2" style="margin-top:14px">
          <div class="field"><label for="e-tag">Tag</label>
            <select class="input" id="e-tag"><option value="">No tag</option>${tags.map(t => `<option value="${esc(t)}" ${p?.category === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}<option value="__new__">+ New tag…</option></select>
          </div>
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
  $('#e-tag', modal).addEventListener('change', async (ev) => {
    if (ev.target.value !== '__new__') return;
    const name = await promptDialog({ title: 'New tag', label: 'Tag name', placeholder: 'e.g. Work', confirmText: 'Create', stack: true });
    if (!name) { ev.target.value = p?.category || ''; return; }
    try {
      await api('/api/tags', { method: 'POST', body: { name } });
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      ev.target.insertBefore(opt, ev.target.lastElementChild);
      ev.target.value = name;
      loadTags();
    } catch (e) { toast(e.message, 'error'); ev.target.value = ''; }
  });
  $('#e-note-link', modal).addEventListener('change', (ev) => {
    const n = state.notes.find(x => x.id === Number(ev.target.value));
    $('#e-note', modal).value = n ? n.content : '';
  });

  const save = async () => {
    const domain = cleanDomainInput($('#e-domain', modal).value);
    const username = $('#e-user', modal).value.trim();
    const password = pass.value;
    const category = $('#e-tag', modal).value === '__new__' ? '' : $('#e-tag', modal).value;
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
        noteId = await createNoteUnique(`${domain} — ${username}`, noteText, category ? [category] : []);
      }
      const body = { domain, username, password, category: category || null, note_id: noteId };
      if (p) await api(`/api/passwords/${p.id}`, { method: 'PUT', body });
      else await api('/api/passwords', { method: 'POST', body });
      closeModal();
      toast(p ? 'Login updated' : 'Login saved');
      await Promise.all([loadPasswords(), loadNotes()]);
      const saved = state.passwords.find(x => x.domain.toLowerCase() === domain.toLowerCase() && x.username.toLowerCase() === username.toLowerCase());
      if (saved) state.selectedId = saved.id;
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
  const weak = pws.filter(p => state.flags.get(p.id)?.weak);
  const expired = pws.filter(p => state.flags.get(p.id)?.expired);
  const expiring = pws.filter(p => state.flags.get(p.id)?.expiring);
  const reuseGroups = new Map();
  for (const p of pws) {
    if (!state.flags.get(p.id)?.reused) continue;
    if (!reuseGroups.has(p.password)) reuseGroups.set(p.password, []);
    reuseGroups.get(p.password).push(p);
  }
  const reusedCount = [...reuseGroups.values()].reduce((a, g) => a + g.length, 0);

  // Per-entry health over the logins you care about: strength, discounted for reuse and overdue rotation
  const cared = pws.filter(p => !state.flags.get(p.id)?.dontCare);
  const dontCareCount = pws.length - cared.length;
  const score = cared.length ? Math.round(cared.reduce((acc, p) => {
    const f = state.flags.get(p.id) || {};
    let s = p.strength_score ?? 0.5;
    if (f.reused) s *= 0.6;
    if (f.expired) s *= 0.8;
    return acc + s;
  }, 0) / cared.length * 100) : 100;
  const tone = score >= 75 ? 'good' : score >= 50 ? 'warn' : 'bad';
  const grade = !pws.length ? 'No data' : score >= 85 ? 'Excellent' : score >= 70 ? 'Good' : score >= 50 ? 'Fair' : 'At risk';

  $('#health-score').textContent = pws.length ? score : '–';
  $('#health-grade').textContent = grade;
  const fg = $('#health-ring-fg');
  fg.style.stroke = `var(--${tone})`;
  requestAnimationFrame(() => { fg.style.strokeDashoffset = String(326.7 * (1 - (pws.length ? score : 0) / 100)); });

  // Count logins, not problems, so this matches the sidebar badge (one login can be weak *and* reused)
  const issues = pws.filter(p => { const f = state.flags.get(p.id) || {}; return f.weak || f.reused || f.expired; }).length;
  $('#health-headline').textContent = !pws.length ? 'Nothing to check yet' : issues ? `${issues} login${issues === 1 ? ' needs' : 's need'} attention` : 'Your vault is in great shape';
  $('#health-text').textContent = !pws.length
    ? 'Add some logins and Cipher will audit them for weak, reused and stale passwords.'
    : `Checked ${pws.length} login${pws.length === 1 ? '' : 's'} for weak, reused and overdue passwords. Rotation dates come from each password's ML strength score — stronger passwords can live longer.`
      + (dontCareCount ? ` ${dontCareCount} marked "don't care" ${dontCareCount === 1 ? 'is' : 'are'} only checked for reuse.` : '');
  const setTile = (id, n) => { const el = $(id); el.textContent = n; el.classList.toggle('zero', !n); };
  setTile('#h-weak', weak.length);
  setTile('#h-reused', reusedCount);
  setTile('#h-expiring', expiring.length);
  setTile('#h-expired', expired.length);

  const master = $('#health-master');
  if (state.status?.master_decayed) {
    master.classList.remove('hidden');
    master.innerHTML = `${icon('alert')}<span>Your master password is older than its recommended ${state.status.master_ttl_days}-day lifetime.</span><button class="btn btn-sm" data-action="open-change-master">Change it</button>`;
  } else master.classList.add('hidden');

  const row = (p, extra) => `
    <div class="issue">${avatar(p.domain, 'sm')}
      <span class="entry-text"><span class="entry-title">${esc(p.domain)}</span><span class="entry-sub">${esc(p.username)}</span></span>
      ${extra}
      <button class="btn btn-sm btn-ghost" data-action="goto-entry" data-id="${p.id}">View</button>
      <button class="btn btn-sm" data-action="edit-entry" data-id="${p.id}">Change</button>
    </div>`;

  const sections = [];
  if (weak.length) sections.push(`<div class="card issue-card" id="hs-weak"><h3>${icon('alert', 'tone-bad')}Weak passwords</h3><p class="hint">Short, predictable, or found in breach dictionaries. Replace them with generated ones.</p>
    <div class="issue-list">${weak.sort((a, b) => a.strength_score - b.strength_score).map(p => row(p, `<span class="badge bad">${Math.round(p.strength_score * 100)}/100</span>`)).join('')}</div></div>`);
  if (reuseGroups.size) sections.push(`<div class="card issue-card" id="hs-reused"><h3>${icon('copy', 'tone-warn')}Reused passwords</h3><p class="hint">If one of these sites is breached, attackers can get into the others. Give each a unique password.</p>
    <div class="issue-list">${[...reuseGroups.values()].map((g, i) => `<div class="reuse-group"><span class="label">Group ${i + 1} · used ${g.length} times</span>${g.map(p => row(p, '')).join('')}</div>`).join('')}</div></div>`);
  if (expired.length) sections.push(`<div class="card issue-card" id="hs-expired"><h3>${icon('clock', 'tone-bad')}Overdue for rotation</h3><p class="hint">Older than their recommended lifetime.</p>
    <div class="issue-list">${expired.map(p => row(p, `<span class="badge bad">${-state.flags.get(p.id).remaining}d overdue</span>`)).join('')}</div></div>`);
  if (expiring.length) sections.push(`<div class="card issue-card" id="hs-expiring"><h3>${icon('clock', 'tone-warn')}Due in the next 30 days</h3><p class="hint">Plan to rotate these soon.</p>
    <div class="issue-list">${expiring.sort((a, b) => state.flags.get(a.id).remaining - state.flags.get(b.id).remaining).map(p => row(p, `<span class="badge warn">${state.flags.get(p.id).remaining}d left</span>`)).join('')}</div></div>`);
  if (!sections.length && pws.length) sections.push(`<div class="card"><div class="empty"><div class="empty-icon">${icon('shieldCheck')}</div><h3>No issues found</h3><p>Every password is strong, unique and within its rotation window.</p></div></div>`);
  $('#health-sections').innerHTML = sections.join('');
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
  renderTagList();
}

function renderTagList() {
  const counts = new Map();
  for (const p of state.passwords) if (p.category) counts.set(p.category.toLowerCase(), (counts.get(p.category.toLowerCase()) || 0) + 1);
  $('#tag-list').innerHTML = state.tags.length ? state.tags.map(t => `
    <span class="tag-pill">${esc(t)}<span class="dim" style="font-size:11.5px;margin:0 2px 0 4px">${counts.get(t.toLowerCase()) || 0}</span>
      <button class="icon-btn" data-action="rename-tag" data-tag="${esc(t)}" title="Rename">${icon('pencil')}</button>
      <button class="icon-btn danger" data-action="delete-tag" data-tag="${esc(t)}" title="Delete">${icon('x')}</button>
    </span>`).join('') : '<span class="hint">No tags yet.</span>';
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
      $('#mp-error', modal).textContent = e.status === 401 ? 'Incorrect master password.' : e.message;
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
  'select-entry': (el) => selectEntry(Number(el.dataset.id)),
  'goto-entry': (el) => { state.vaultFilter = 'all'; state.vaultTag = ''; state.selectedId = Number(el.dataset.id); switchView('vault'); setTimeout(() => $(`#vault-list .entry[data-id="${el.dataset.id}"]`)?.scrollIntoView({ block: 'center' }), 30); },
  'merge-entries': (el) => mergeEntries(Number(el.dataset.id)),
  'vault-filter': (el) => { state.vaultFilter = el.dataset.filter; renderVault(); },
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

  'health-jump': (el) => $('#hs-' + el.dataset.target)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  'open-change-master': () => openChangeMaster(),

  'log-filter': (el) => { state.logFilter = el.dataset.filter; renderActivity(); },
  'refresh-activity': () => loadActivity(),

  'record-hotkey': () => startHotkeyRecording(),
  'set-accent': (el) => { writePref('valtr.accent', el.dataset.accent); applyAppearance(); renderSettings(); },
  'add-tag': async () => {
    const input = $('#tag-new');
    const name = input.value.trim();
    if (!name) return;
    try {
      await api('/api/tags', { method: 'POST', body: { name } });
      input.value = '';
      await loadTags();
      renderTagList();
      toast(`Tag “${name}” added`);
    } catch (e) { toast(e.message, 'error'); }
  },
  'rename-tag': async (el) => {
    const old = el.dataset.tag;
    const name = await promptDialog({ title: 'Rename tag', label: 'New name', value: old, confirmText: 'Rename' });
    if (!name || name === old) return;
    try {
      await api(`/api/tags/${encodeURIComponent(old)}`, { method: 'PUT', body: { new_name: name } });
      await Promise.all([loadTags(), loadPasswords(), loadNotes()]);
      renderTagList();
      toast('Tag renamed');
    } catch (e) { toast(e.message, 'error'); }
  },
  'delete-tag': async (el) => {
    const tag = el.dataset.tag;
    const ok = await confirmDialog({ title: `Delete “${esc(tag)}”?`, message: 'The tag is removed from every login and note. The items themselves are kept.', confirmText: 'Delete tag', danger: true });
    if (!ok) return;
    try {
      await api(`/api/tags/${encodeURIComponent(tag)}`, { method: 'DELETE' });
      await Promise.all([loadTags(), loadPasswords(), loadNotes()]);
      renderTagList();
      toast('Tag deleted');
    } catch (e) { toast(e.message, 'error'); }
  },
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
  $('#tag-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') actions['add-tag'](); });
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
}
