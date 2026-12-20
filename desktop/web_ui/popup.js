// ── Cipher quick-access popup ──
const pop = {
  passwords: [],
  site: '',          // host detected from the window the hotkey was pressed in
  siteLoading: false,
  typed: { user: '', pass: '' },
  rows: [],          // flattened rows currently rendered: { entry, username }
  sel: 0,
  pane: 'list',
  token: 0           // bumps on every show so stale context responses are ignored
};

// siteFromContext and domainMatches live in common.js

// ── Panes ──
function showPane(name) {
  pop.pane = name;
  for (const p of ['list', 'locked', 'offline', 'create', 'generate']) $('#pane-' + p).classList.toggle('hidden', p !== name);
  const listy = name === 'list';
  $('#search-box').style.visibility = name === 'locked' || name === 'offline' ? 'hidden' : 'visible';
  $('#foot-keys').style.visibility = listy ? 'visible' : 'hidden';
  $$('.foot-actions [data-action]').forEach(b => { b.disabled = name === 'locked' || name === 'offline'; });
  if (listy) setTimeout(() => $('#q').focus(), 10);
}

async function refresh() {
  const token = ++pop.token;
  pop.site = '';
  pop.typed = { user: '', pass: '' };
  $('#q').value = '';
  pop.sel = 0;
  let status;
  try {
    status = await api('/api/status');
  } catch (e) {
    renderContext();
    showPane('offline');
    return;
  }
  if (token !== pop.token) return;
  if (!status.is_setup || !status.is_unlocked) {
    renderContext();
    showPane('locked');
    $('#unlock-error').textContent = status.is_setup ? '' : 'Create your vault in the main Cipher window first.';
    $('#unlock-input').disabled = !status.is_setup;
    $('#unlock-input').value = '';
    if (status.is_setup && status.lockout_seconds > 0) startPopLockout(status.lockout_seconds);
    else setTimeout(() => $('#unlock-input').focus(), 30);
    return;
  }
  showPane('list');
  pop.siteLoading = true;
  renderContext();
  // The backend started reading the address bar when the hotkey fired; fetch it alongside the vault
  let ctxDone = false;
  const ctxPromise = api('/api/popup/context').catch(() => null).finally(() => { ctxDone = true; });
  try {
    pop.passwords = await api('/api/passwords');
    setTagMeta(await api('/api/tag-meta').catch(() => []));
  } catch (e) { pop.passwords = []; }
  if (token !== pop.token) return;

  const applyContext = (ctx) => {
    if (ctx) {
      pop.site = siteFromContext(ctx);
      pop.typed = { user: ctx.typed_user || '', pass: ctx.typed_pass || '' };
    }
    pop.siteLoading = false;
    pop.sel = 0;
    renderContext();
    renderResults();
  };
  // Usually the site is known within a few ms; wait briefly so the list renders once instead of jumping
  const quick = await Promise.race([ctxPromise, sleep(250).then(() => undefined)]);
  if (token !== pop.token) return;
  if (ctxDone) { applyContext(quick); return; }
  renderResults();
  const ctx = await ctxPromise;
  if (token !== pop.token) return;
  applyContext(ctx);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function renderContext() {
  const el = $('#context');
  if (pop.pane !== 'list') { el.innerHTML = ''; return; }
  if (pop.siteLoading) {
    el.innerHTML = '<span class="detecting"><span class="spinner"></span>Detecting site…</span>';
  } else if (pop.site) {
    el.innerHTML = `<span class="site-chip">${icon('globe')}<span>${esc(pop.site)}</span><button data-action="clear-site" title="Show all logins">${icon('x')}</button></span>`;
  } else {
    el.innerHTML = '';
  }
}

// ── Results ──
function expand(entries) {
  // One row per username so merged entries (a, b) let you pick which account to fill
  return entries.flatMap(entry => {
    const users = splitUsernames(entry.username);
    return (users.length ? users : ['']).map(username => ({ entry, username }));
  });
}

// Same line colours as the main window: tags in use, sorted
function popLineTags() {
  const byKey = new Map();
  for (const p of pop.passwords) if (p.category && !byKey.has(p.category.toLowerCase())) byKey.set(p.category.toLowerCase(), p.category);
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

function rowHtml(r, i) {
  return `
    <div class="row ${i === pop.sel ? 'sel' : ''}" data-row="${i}">
      ${avatar(r.entry.domain, '', lineColor(r.entry.category, pop.lineTags))}
      <div class="row-text"><span class="row-title">${esc(r.entry.domain)}</span><span class="row-sub">${esc(r.username || '—')}</span></div>
      <div class="row-actions">
        <button class="icon-btn" data-action="copy-user" data-row="${i}" title="Copy username">${icon('user')}</button>
        <button class="icon-btn" data-action="copy-pass" data-row="${i}" title="Copy password (Ctrl+C)">${icon('copy')}</button>
        <button class="fill-btn" data-action="fill" data-row="${i}" title="Type into the site (Enter)">${icon('zap')}Fill</button>
      </div>
    </div>`;
}

function renderResults() {
  const q = $('#q').value.trim().toLowerCase();
  pop.lineTags = popLineTags();
  const sorted = pop.passwords.slice().sort((a, b) => siteLabel(a.domain).localeCompare(siteLabel(b.domain)) || a.username.localeCompare(b.username));
  const host = $('#results');
  let html = '';
  pop.rows = [];

  const typedBanner = (pop.typed.pass && !q)
    ? `<div class="typed-banner">${icon('sparkles')}<span>Save the login you just typed${pop.typed.user ? ` as <strong>${esc(pop.typed.user)}</strong>` : ''}?</span><button class="btn btn-sm" data-action="save-typed">Save</button></div>`
    : '';

  if (q) {
    const matches = sorted.filter(p => p.domain.toLowerCase().includes(q) || p.username.toLowerCase().includes(q) || (p.tags || []).some(t => t.toLowerCase().includes(q)));
    pop.rows = expand(matches);
    if (pop.rows.length) {
      html = pop.rows.map(rowHtml).join('');
    } else {
      const looksLikeSite = /\.[a-z]{2,}$/.test(q);
      html = `<div class="suggest-card"><p>No logins match <strong>${esc(q)}</strong></p>
        <button class="btn btn-sm btn-primary" data-action="show-create" data-domain="${looksLikeSite ? esc(q) : ''}">${icon('plus')}New login${looksLikeSite ? ` for ${esc(q)}` : ''}</button></div>`;
    }
  } else if (pop.site) {
    const forSite = sorted.filter(p => domainMatches(p.domain, pop.site));
    const others = sorted.filter(p => !forSite.includes(p));
    const siteRows = expand(forSite);
    const otherRows = expand(others);
    pop.rows = siteRows.concat(otherRows);
    html = typedBanner;
    if (siteRows.length) {
      html += `<div class="section-label">For ${esc(pop.site)}</div>` + siteRows.map(rowHtml).join('');
    } else {
      html += `<div class="suggest-card"><p>No saved logins for <strong>${esc(pop.site)}</strong></p>
        <button class="btn btn-sm btn-primary" data-action="show-create" data-domain="${esc(pop.site)}">${icon('plus')}Save a login for this site</button></div>`;
    }
    if (otherRows.length) html += `<div class="section-label">All logins</div>` + otherRows.map((r, i) => rowHtml(r, i + siteRows.length)).join('');
  } else {
    pop.rows = expand(sorted);
    html = typedBanner + (pop.rows.length
      ? `<div class="section-label">All logins</div>` + pop.rows.map(rowHtml).join('')
      : `<div class="empty-pop">${icon('key')}<span>Your vault is empty.</span><button class="btn btn-sm btn-primary" data-action="show-create">${icon('plus')}Add a login</button></div>`);
  }
  if (pop.sel >= pop.rows.length) pop.sel = Math.max(0, pop.rows.length - 1);
  host.innerHTML = html;
  markSelection(false);
}

function markSelection(scroll = true) {
  $$('.row', $('#results')).forEach(el => el.classList.toggle('sel', Number(el.dataset.row) === pop.sel));
  if (scroll) $(`.row[data-row="${pop.sel}"]`)?.scrollIntoView({ block: 'nearest' });
}

async function fill(i) {
  const r = pop.rows[i];
  if (!r) return;
  // Main process hides the popup, refocuses the captured window and types the credentials
  const res = await bridge.invoke('autotype', { username: r.username, password: r.entry.password });
  if (res && !res.ok) toast(res.error, 'error');
}

// ── Create ──
function openCreate(domain = '') {
  showPane('create');
  $('#c-domain').value = domain || pop.site || '';
  $('#c-user').value = pop.typed.user || '';
  const pass = $('#c-pass');
  pass.value = pop.typed.pass || generatePassword({ length: 20 });
  pass.type = pop.typed.pass ? 'password' : 'text';
  $('#c-reveal').innerHTML = icon(pass.type === 'password' ? 'eye' : 'eyeOff');
  $('#create-error').textContent = '';
  setTimeout(() => ($('#c-domain').value ? $('#c-user') : $('#c-domain')).focus(), 20);
}

async function saveCreate(e) {
  e.preventDefault();
  const domain = normalizeHost($('#c-domain').value) || $('#c-domain').value.trim();
  const username = $('#c-user').value.trim();
  const password = $('#c-pass').value;
  if (!domain || !username || !password) { $('#create-error').textContent = 'Fill in all three fields.'; return; }
  try {
    await api('/api/passwords', { method: 'POST', body: { domain, username, password } });
    toast('Login saved');
    pop.typed = { user: '', pass: '' };
    pop.passwords = await api('/api/passwords');
    showPane('list');
    renderContext();
    $('#q').value = '';
    renderResults();
    const idx = pop.rows.findIndex(r => r.entry.domain === domain && r.username === splitUsernames(username)[0]);
    if (idx >= 0) { pop.sel = idx; markSelection(); }
  } catch (ex) {
    $('#create-error').textContent = ex.message;
  }
}

// ── Generate ──
function genValue() {
  $('#g-length-val').textContent = $('#g-length').value;
  const r = $('#g-length');
  r.style.setProperty('--fill', ((r.value - r.min) / (r.max - r.min) * 100) + '%');
  const v = generatePassword({ length: Number(r.value), upper: $('#g-upper').checked, digits: $('#g-digits').checked, symbols: $('#g-symbols').checked });
  $('#g-value').innerHTML = colorizePassword(v);
  $('#g-value').dataset.value = v;
}

// ── Events ──
const actions = {
  'close': () => bridge.invoke('popup-close'),
  'open-main': () => bridge.invoke('open-main'),
  'lock': async () => {
    await bridge.invoke('lock-all').catch(() => {});
    refresh();
  },
  'retry': () => refresh(),
  'back': () => { showPane('list'); renderContext(); renderResults(); },
  'clear-site': () => { pop.site = ''; renderContext(); renderResults(); },
  'show-create': (el) => openCreate(el.dataset.domain || ''),
  'save-typed': () => openCreate(pop.site),
  'show-generate': () => { showPane('generate'); genValue(); },
  'g-refresh': () => genValue(),
  'g-copy': () => copySecret($('#g-value').dataset.value, 'Password copied'),
  'g-use': () => { const v = $('#g-value').dataset.value; openCreate(pop.site); $('#c-pass').value = v; $('#c-pass').type = 'text'; },
  'copy-user': (el) => { const r = pop.rows[Number(el.dataset.row)]; if (r) copySecret(r.username, 'Username copied'); },
  'copy-pass': (el) => { const r = pop.rows[Number(el.dataset.row)]; if (r) copySecret(r.entry.password, 'Password copied'); },
  'fill': (el) => fill(Number(el.dataset.row))
};

document.addEventListener('DOMContentLoaded', () => {
  hydrateIcons();
  onUnauthorized = () => refresh();

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (el && !el.disabled && actions[el.dataset.action]) {
      e.preventDefault();
      actions[el.dataset.action](el, e);
      return;
    }
    const row = e.target.closest('.row');
    if (row) { pop.sel = Number(row.dataset.row); markSelection(false); }
  });
  document.addEventListener('dblclick', (e) => {
    const row = e.target.closest('.row');
    if (row && !e.target.closest('[data-action]')) fill(Number(row.dataset.row));
  });

  $('#q').addEventListener('input', () => { pop.sel = 0; renderResults(); });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (pop.pane === 'create' || pop.pane === 'generate') actions.back();
      else if ($('#q').value) { $('#q').value = ''; renderResults(); }
      else bridge.invoke('popup-close');
      return;
    }
    if (pop.pane !== 'list') return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!pop.rows.length) return;
      pop.sel = (pop.sel + (e.key === 'ArrowDown' ? 1 : -1) + pop.rows.length) % pop.rows.length;
      markSelection();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      fill(pop.sel);
    } else if (e.ctrlKey && e.key.toLowerCase() === 'c') {
      const input = $('#q');
      const hasSelection = document.activeElement === input && input.selectionStart !== input.selectionEnd;
      if (!hasSelection && pop.rows[pop.sel]) {
        e.preventDefault();
        copySecret(pop.rows[pop.sel].entry.password, 'Password copied');
      }
    } else if (e.ctrlKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      openCreate();
    }
  });

  $('#unlock-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#unlock-input');
    if (!input.value) return;
    $('#unlock-error').textContent = '';
    input.disabled = true;
    try {
      await api('/api/unlock', { method: 'POST', body: { master_password: input.value } });
      input.value = '';
      input.disabled = false;
      refresh();
    } catch (ex) {
      input.disabled = false;
      if (ex.status === 429) {
        const st = await api('/api/status').catch(() => null);
        startPopLockout(st?.lockout_seconds || 30);
        return;
      }
      $('#unlock-error').textContent = ex.message;
      input.select();
    }
  });

  $('#create-form').addEventListener('submit', saveCreate);
  $('#c-reveal').addEventListener('click', () => {
    const p = $('#c-pass');
    p.type = p.type === 'password' ? 'text' : 'password';
    $('#c-reveal').innerHTML = icon(p.type === 'password' ? 'eye' : 'eyeOff');
  });
  $('#c-gen').addEventListener('click', () => {
    $('#c-pass').value = generatePassword({ length: 20 });
    $('#c-pass').type = 'text';
    $('#c-reveal').innerHTML = icon('eyeOff');
  });

  $('#g-length').addEventListener('input', genValue);
  ['#g-upper', '#g-digits', '#g-symbols'].forEach(id => $(id).addEventListener('change', genValue));

  bridge.on('popup-shown', () => refresh());
  bridge.on('popup-hidden', () => {
    // Drop decrypted data whenever the popup is dismissed
    pop.token++;
    pop.passwords = [];
    pop.rows = [];
    $('#results').innerHTML = '';
  });
  bridge.on('popup-error', (msg) => toast(msg, 'error'));
  bridge.on('vault-locked', () => refresh());

  refresh();
});

// Too many wrong master passwords: keep the field shut until the wait is over
let cancelPopLockout = null;
function startPopLockout(seconds) {
  if (cancelPopLockout) cancelPopLockout();
  const input = $('#unlock-input');
  input.value = '';
  input.disabled = true;
  cancelPopLockout = runLockout(seconds, (left) => {
    $('#unlock-error').textContent = `Too many wrong attempts. Try again in ${fmtCountdown(left)}.`;
  }, () => {
    cancelPopLockout = null;
    input.disabled = false;
    $('#unlock-error').textContent = '';
    input.focus();
  });
}
