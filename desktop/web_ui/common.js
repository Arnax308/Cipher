// Shared helpers for the main window and the quick-access popup.
const API_BASE = 'http://127.0.0.1:5000';
const bridge = window.valtr || { invoke: async () => null, on: () => {} };

// ── API ──
class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let onUnauthorized = null; // set by each page; called when the backend reports the vault is locked

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(API_BASE + path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch (e) {
    throw new ApiError(0, "Can't reach the Cipher backend.");
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* empty body */ }
  if (!res.ok) {
    const detail = data && data.detail;
    const message = typeof detail === 'string' ? detail : (Array.isArray(detail) ? 'Some fields are invalid.' : `Request failed (${res.status})`);
    if (res.status === 401 && path !== '/api/unlock' && onUnauthorized) onUnauthorized();
    throw new ApiError(res.status, message);
  }
  return data;
}

// Master password lockout: the backend makes you wait after 5 wrong tries, longer each time.
// Runs tick(secondsLeft) every second until the wait is over, then done(). Returns a cancel function.
function runLockout(seconds, tick, done) {
  const end = Date.now() + seconds * 1000;
  let timer = null;
  const step = () => {
    const left = Math.ceil((end - Date.now()) / 1000);
    if (left <= 0) { clearInterval(timer); done(); return; }
    tick(left);
  };
  step();
  timer = setInterval(step, 1000);
  return () => clearInterval(timer);
}
function fmtCountdown(s) { return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

// ── DOM ──
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Lucide-style 24px stroke icons, inlined so the app works fully offline
const ICONS = {
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2M2 13h20"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h8.1a2 2 0 0 0 2-1.5L22 7H6"/>',
  gamepad: '<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 10.5v4M5 12.5h4"/><circle cx="15.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="18" cy="14" r="1" fill="currentColor" stroke="none"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-5A8 8 0 1 1 21 12z"/>',
  book: '<path d="M4 19.5V5a2 2 0 0 1 2-2h14v15H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h14"/>',
  code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
  film: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
  heart: '<path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  key: '<path d="M2.6 17.4A2 2 0 0 0 2 18.8V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.2a2 2 0 0 0 1.4-.6l.8-.8a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r="1.2" fill="currentColor" stroke="none"/>',
  shield: '<path d="M12 22s8-3.5 8-10V5l-8-3-8 3v7c0 6.5 8 10 8 10z"/>',
  shieldCheck: '<path d="M12 22s8-3.5 8-10V5l-8-3-8 3v7c0 6.5 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M9.9 4.2A9 9 0 0 1 12 4c6.5 0 10 8 10 8a17.6 17.6 0 0 1-2.2 3.2M6.6 6.6C3.9 8.4 2 12 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.4-1.6"/><path d="M14.1 14.1a3 3 0 1 1-4.2-4.2"/><path d="m2 2 20 20"/>',
  pencil: '<path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>',
  trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  sliders: '<path d="M20 7h-9M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>',
  note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
  sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M8 17h8M10 13h4"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  tag: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  merge: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  arrowLeft: '<path d="m12 19-7-7 7-7M19 12H5"/>',
  arrowUp: '<path d="m5 12 7-7 7 7M12 19V5"/>',
  arrowDown: '<path d="m19 12-7 7-7-7M12 5v14"/>',
  vault: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="10.5" r="2.5"/><path d="M12 13v4"/>',
  enter: '<path d="M9 10 4 15l5 5"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>'
};

function icon(name, cls = '') {
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

function hydrateIcons(root = document) {
  $$('i[data-icon]', root).forEach(el => {
    el.outerHTML = icon(el.dataset.icon, el.className);
  });
}

// ── TOASTS ──
function toast(message, type = 'success') {
  const host = $('#toasts');
  if (!host) return;
  const iconName = type === 'success' ? 'check' : type === 'warn' ? 'alert' : type === 'info' ? 'info' : 'x';
  const node = document.createElement('div');
  node.className = `toast toast-${type}`;
  node.innerHTML = `${icon(iconName)}<span>${esc(message)}</span>`;
  host.appendChild(node);
  requestAnimationFrame(() => node.classList.add('show'));
  setTimeout(() => {
    node.classList.remove('show');
    setTimeout(() => node.remove(), 250);
  }, type === 'error' ? 4200 : 2600);
}

async function copySecret(text, label = 'Copied') {
  try {
    const viaBridge = await bridge.invoke('copy-secret', text, 30000);
    if (!viaBridge) await navigator.clipboard.writeText(text);
    toast(`${label} — clears in 30s`);
  } catch (e) {
    toast('Could not copy to clipboard', 'error');
  }
}

// ── PASSWORDS ──
const CHARSETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*-_=+?.:;~'
};
const AMBIGUOUS = /[Il1O0o]/g;

function randomInt(max) {
  // Rejection sampling avoids modulo bias
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return buf[0] % max;
}

function generatePassword({ length = 20, upper = true, digits = true, symbols = true, avoidAmbiguous = false } = {}) {
  const sets = [CHARSETS.lower];
  if (upper) sets.push(CHARSETS.upper);
  if (digits) sets.push(CHARSETS.digits);
  if (symbols) sets.push(CHARSETS.symbols);
  const pools = sets.map(s => avoidAmbiguous ? s.replace(AMBIGUOUS, '') : s);
  const all = pools.join('');
  // Guarantee one character from every selected class, then fill and shuffle
  const chars = pools.map(p => p[randomInt(p.length)]);
  while (chars.length < length) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.slice(0, length).join('');
}

const COMMON_FRAGMENTS = ['password', 'passw0rd', 'qwerty', 'letmein', 'welcome', 'admin', 'iloveyou', 'monkey', 'dragon', 'abc123', '123456', '111111', 'football', 'baseball', 'sunshine', 'master', 'login'];

// Client-side estimate used for live feedback while typing; the backend's ML score is authoritative
function estimateStrength(pw, personal = []) {
  if (!pw) return { score: 0, bits: 0, label: 'Empty', tone: 'muted' };
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) pool += 32;
  let bits = pw.length * Math.log2(Math.max(pool, 1));
  const lower = pw.toLowerCase();
  if (/(.)\1{2,}/.test(pw)) bits *= 0.8;
  if (/(012|123|234|345|456|567|678|789|abc|bcd|cde|qwe|wer|asd)/i.test(pw)) bits *= 0.85;
  if (COMMON_FRAGMENTS.some(f => lower.includes(f))) bits *= 0.45;
  if (personal.some(w => w && w.length >= 3 && lower.includes(w.toLowerCase()))) bits *= 0.5;
  const score = Math.max(0, Math.min(1, bits / 100));
  return { score, bits: Math.round(bits), ...strengthLabel(score) };
}

function strengthLabel(score) {
  if (score < 0.35) return { label: 'Weak', tone: 'bad' };
  if (score < 0.6) return { label: 'Fair', tone: 'warn' };
  if (score < 0.8) return { label: 'Strong', tone: 'good' };
  return { label: 'Excellent', tone: 'good' };
}

function crackTime(bits) {
  const seconds = Math.pow(2, bits) / 1e10 / 2; // offline attack, 10B guesses/s, average case
  const units = [['century', 3.15e9], ['year', 3.15e7], ['month', 2.6e6], ['day', 86400], ['hour', 3600], ['minute', 60]];
  if (seconds < 1) return 'instantly';
  if (seconds > 3.15e9 * 1000) return 'millennia';
  for (const [name, size] of units) {
    if (seconds >= size) {
      const n = Math.round(seconds / size);
      return `${n} ${name === 'century' ? (n === 1 ? 'century' : 'centuries') : name + (n === 1 ? '' : 's')}`;
    }
  }
  return `${Math.round(seconds)} seconds`;
}

// Wrap digits and symbols in spans so generated / revealed passwords are easy to read
function colorizePassword(pw) {
  return Array.from(pw).map(ch => {
    if (/[0-9]/.test(ch)) return `<span class="pw-digit">${esc(ch)}</span>`;
    if (/[^a-zA-Z0-9]/.test(ch)) return `<span class="pw-symbol">${esc(ch)}</span>`;
    return esc(ch);
  }).join('');
}

// ── DOMAINS ──
function normalizeHost(value) {
  let v = String(value || '').trim().toLowerCase();
  if (!v) return '';
  v = v.replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0].split(':')[0];
  return v.replace(/^www\./, '');
}

function siteLabel(domain) {
  const host = normalizeHost(domain);
  return host || String(domain || '');
}

function avatar(domain, size = '', line = '') {
  const label = siteLabel(domain);
  const letter = (label.replace(/[^a-z0-9]/gi, '')[0] || '?').toUpperCase();
  return `<span class="avatar ${size}"${line ? ` style="--line:${line}"` : ''}>${esc(letter)}</span>`;
}

function splitUsernames(username) {
  return String(username || '').split(/\s*[,/]\s*/).map(u => u.trim()).filter(Boolean);
}

// ── SITE MATCHING (which saved logins belong to the site the hotkey was pressed on) ──
// Two hosts are the same site when they share a registrable domain: login.github.com ~ github.com,
// mail.google.co.uk ~ google.co.uk. Never by name alone across endings (paypal.com is not
// paypal.xyz: that is how lookalike phishing sites work), and never across hosting platforms
// where every subdomain belongs to someone else (alice.github.io is not github.com).

// Endings where the registrable domain is one label longer (bbc.co.uk, not co.uk)
const MULTI_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'co.in', 'net.in', 'org.in', 'ac.in', 'gov.in', 'edu.in', 'res.in',
  'com.au', 'net.au', 'org.au', 'edu.au', 'co.nz', 'co.jp', 'ne.jp', 'or.jp', 'com.br', 'com.mx', 'com.sg', 'com.tr',
  'co.za', 'com.cn', 'com.hk', 'co.kr', 'com.ar', 'com.my', 'com.ph', 'com.pk', 'com.ng', 'com.eg', 'co.id', 'com.tw', 'com.vn'
]);
// Platforms that host other people's sites, one per subdomain
const SHARED_HOSTS = new Set([
  'github.io', 'gitlab.io', 'vercel.app', 'netlify.app', 'pages.dev', 'workers.dev', 'herokuapp.com', 'web.app',
  'firebaseapp.com', 'appspot.com', 'blogspot.com', 'wordpress.com', 'azurewebsites.net', 'cloudfront.net', 'onrender.com',
  'glitch.me', 'replit.app', 'repl.co', 'notion.site', 'substack.com', 'tumblr.com', 'myshopify.com', 'wixsite.com',
  'weebly.com', 'neocities.org', 'surge.sh', 'fly.dev', 'up.railway.app', 's3.amazonaws.com', 'translate.goog', 'ngrok.io',
  'ngrok-free.app', 'streamlit.app', 'hf.space', 'sharepoint.com'
]);
// Different domains that share one sign-in
const LOGIN_GROUPS = [
  ['google.com', 'gmail.com', 'youtube.com'],
  ['microsoft.com', 'live.com', 'outlook.com', 'hotmail.com', 'office.com', 'microsoftonline.com', 'microsoft365.com', 'xbox.com', 'skype.com', 'bing.com'],
  ['x.com', 'twitter.com'],
  ['facebook.com', 'messenger.com'],
  ['apple.com', 'icloud.com'],
  ['steampowered.com', 'steamcommunity.com'],
  ['epicgames.com', 'unrealengine.com'],
  ['atlassian.com', 'atlassian.net', 'bitbucket.org'],
  ['riotgames.com', 'leagueoflegends.com', 'playvalorant.com'],
  ['ubisoft.com', 'ubi.com'],
  ['playstation.com', 'sonyentertainmentnetwork.com']
];
const LOGIN_GROUP = new Map(LOGIN_GROUPS.flatMap((g, i) => g.map(d => [d, i])));
// Apps and page titles that name a site without showing its address
const KNOWN_SITES = {
  github: 'github.com', google: 'google.com', gmail: 'google.com', youtube: 'youtube.com', facebook: 'facebook.com',
  instagram: 'instagram.com', twitter: 'x.com', reddit: 'reddit.com', netflix: 'netflix.com', linkedin: 'linkedin.com',
  microsoft: 'microsoft.com', outlook: 'outlook.com', discord: 'discord.com', spotify: 'spotify.com', amazon: 'amazon.com',
  steam: 'steampowered.com', 'epic games': 'epicgames.com', notion: 'notion.so', figma: 'figma.com', zoom: 'zoom.us',
  ubisoft: 'ubisoft.com', 'nexus mods': 'nexusmods.com', riot: 'riotgames.com', 'riot client': 'riotgames.com',
  twitch: 'twitch.tv', apple: 'apple.com', whatsapp: 'whatsapp.com', telegram: 'telegram.org', slack: 'slack.com',
  battle: 'battle.net', 'battle.net': 'battle.net', 'ea app': 'ea.com', origin: 'ea.com', chatgpt: 'chatgpt.com', claude: 'claude.ai'
};
// Words that look like a domain in a window title but are file names (app.py, notes.md)
const FILE_ENDINGS = new Set(['py', 'js', 'ts', 'md', 'txt', 'json', 'html', 'htm', 'css', 'pdf', 'doc', 'docx', 'xls', 'xlsx',
  'ppt', 'pptx', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'csv', 'zip', 'exe', 'bat', 'ps1', 'sh', 'yml', 'yaml', 'xml', 'log',
  'cpp', 'java', 'rs', 'go', 'rb', 'php', 'sql', 'db', 'ipynb', 'tsx', 'jsx', 'mp4', 'mp3', 'wav', 'mkv', 'dll', 'lnk', 'ini', 'cfg', 'toml', 'lock']);

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** The registrable domain of a host: "accounts.google.co.uk" -> "google.co.uk", "alice.github.io" -> "alice.github.io". */
function siteKey(value) {
  const host = normalizeHost(value);
  if (!host || !host.includes('.') || IPV4.test(host)) return host;
  const parts = host.split('.');
  for (const n of [3, 2]) {
    const suffix = parts.slice(-n).join('.');
    if (SHARED_HOSTS.has(suffix)) return parts.length > n ? parts.slice(-(n + 1)).join('.') : suffix;
  }
  return parts.slice(MULTI_SUFFIXES.has(parts.slice(-2).join('.')) ? -3 : -2).join('.');
}

function sameLogin(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const g = LOGIN_GROUP.get(a);
  return g !== undefined && g === LOGIN_GROUP.get(b);
}

/** Does a vault entry belong to the detected site? The entry may hold a host or just a name ("GitHub", "Epic Games"). */
function domainMatches(entryDomain, site) {
  const b = siteKey(site);
  if (!b || !b.includes('.')) return false;
  const raw = normalizeHost(entryDomain);
  if (!raw) return false;
  if (raw.includes('.')) return sameLogin(siteKey(raw), b);
  const name = String(entryDomain).trim().toLowerCase();
  if (KNOWN_SITES[name]) return sameLogin(siteKey(KNOWN_SITES[name]), b);
  const flat = name.replace(/[^a-z0-9]/g, '');
  return flat.length > 3 && flat === b.split('.')[0].replace(/-/g, '');
}

/** The site the hotkey was pressed on: the browser's address bar, else what the window title names. */
function siteFromContext(ctx) {
  const host = normalizeHost(ctx.browser_url);
  if (host && host.includes('.') && host !== 'localhost') return host;
  // Drop the browser's own name ("… - Google Chrome", "… - Personal - Microsoft Edge"): it isn't the site
  const title = String(ctx.title || '').toLowerCase().replace(/\u200b/g, '')
    .replace(/\s[-\u2013\u2014]\s(?:[^-\u2013\u2014]*\s[-\u2013\u2014]\s)?(?:google chrome|microsoft edge|mozilla firefox|brave|opera(?: gx)?|vivaldi|chromium|thorium|arc|zen browser|zen|librewolf|waterfox|floorp)$/, '');
  if (ctx.is_browser !== false) { // a page title may carry its address ("example.com - Sign in")
    for (const m of title.matchAll(/(?:^|[^a-z0-9.@-])((?:[a-z0-9-]+\.)+([a-z]{2,}))(?![a-z0-9@-])/g)) {
      if (!FILE_ENDINGS.has(m[2])) return normalizeHost(m[1]);
    }
  }
  for (const [k, v] of Object.entries(KNOWN_SITES)) {
    if (new RegExp(`(^|[^a-z0-9])${k.replace(/[.]/g, '\\.')}($|[^a-z0-9])`).test(title)) return v;
  }
  return '';
}

// ── TIME ──
function daysSince(iso) {
  const t = iso ? new Date(iso).getTime() : Date.now();
  return Math.floor((Date.now() - t) / 86400000);
}

function relativeTime(iso) {
  if (!iso) return '—';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function prettyHotkey(str) {
  return String(str || '').split('+').filter(Boolean).map(p => {
    const k = p.trim();
    if (k.length === 1) return k.toUpperCase();
    return { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', win: 'Win', esc: 'Esc' }[k] || k.charAt(0).toUpperCase() + k.slice(1);
  });
}

function keycaps(str) {
  return prettyHotkey(str).map(k => `<kbd>${esc(k)}</kbd>`).join('');
}

// ── THEME ──
// The 'indigo' key is kept so saved preferences still load; it now draws as cobalt.
const ACCENTS = {
  indigo: { label: 'Cobalt', hex: '#3d7bff' },
  emerald: { label: 'Emerald', hex: '#1fb874' },
  sky: { label: 'Sky', hex: '#1fb3e0' },
  amber: { label: 'Amber', hex: '#f5a524' },
  rose: { label: 'Rose', hex: '#ff5fa2' }
};

// Tags are drawn as metro lines. Red, amber and green stay reserved for overdue, due-soon and healthy,
// so line inks avoid them.
const LINE_INKS = ['#3d7bff', '#9d6bff', '#12b5a5', '#e2489b', '#2fb2ec', '#c98a4b', '#6f7cff', '#3fbf9f'];
// What a tag can be given on the Tags page: one of these inks and one of these icons
const TAG_COLORS = ['#3d7bff', '#6f7cff', '#9d6bff', '#c56bf0', '#e2489b', '#f07aa8', '#2fb2ec', '#12b5a5', '#3fbf9f', '#c98a4b', '#a3866a', '#8b95a8'];
const TAG_ICONS = ['tag', 'briefcase', 'home', 'card', 'cart', 'gamepad', 'chat', 'book', 'code', 'film', 'music', 'plane', 'heart', 'star', 'mail', 'shield', 'globe', 'user', 'zap', 'lock'];

// Per-tag settings from /api/tag-meta, keyed by lower-case name
let TAG_META = {};
function setTagMeta(list) {
  TAG_META = Object.fromEntries((list || []).map(t => [t.name.toLowerCase(), t]));
}
function tagIcon(tag) {
  const i = tag && TAG_META[String(tag).toLowerCase()]?.icon;
  return i && ICONS[i] ? i : null;
}

function lineColor(tag, allTags) {
  if (!tag) return 'var(--no-line)';
  const own = TAG_META[String(tag).toLowerCase()]?.color;
  if (own) return own;
  const list = (allTags || []).map(t => t.toLowerCase());
  let i = list.indexOf(String(tag).toLowerCase());
  if (i < 0) { i = 0; for (const ch of String(tag).toLowerCase()) i = (i * 31 + ch.charCodeAt(0)) >>> 0; }
  return LINE_INKS[i % LINE_INKS.length];
}

// Interchange mark: a cobalt line and an amber line meeting at one station
// The Cipher mark (same drawing as assets/icon.svg, with the bolder small-size strokes).
// Each copy gets its own gradient ids: a shared id inside a hidden screen would leave the others unpainted.
let brandSeq = 0;
function brandSvg() {
  const n = ++brandSeq;
  return `<svg viewBox="0 0 1024 1024" aria-hidden="true"><defs>`
    + `<linearGradient id="bm-bg-${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b3478"/><stop offset="1" stop-color="#0b1638"/></linearGradient>`
    + `<linearGradient id="bm-ring-${n}" x1="0.15" y1="0" x2="0.85" y2="1"><stop offset="0" stop-color="#8cb8ff"/><stop offset="0.55" stop-color="#3d7bff"/><stop offset="1" stop-color="#2a55d6"/></linearGradient></defs>`
    + `<rect x="24" y="24" width="976" height="976" rx="210" fill="url(#bm-bg-${n})"/>`
    + `<rect x="28" y="28" width="968" height="968" rx="206" fill="none" stroke="#9fc0ff" stroke-opacity=".14" stroke-width="8"/>`
    + `<path d="M727.8 303.6A300 300 0 1 0 727.8 720.4" fill="none" stroke="url(#bm-ring-${n})" stroke-width="156" stroke-linecap="round"/>`
    + `<g fill="#fff"><circle cx="512" cy="466" r="96"/><path d="M468 496L556 496L592 678Q595 700 570 700L454 700Q429 700 432 678Z"/></g></svg>`;
}
function hydrateBrand(root = document) { $$('.brand-mark', root).forEach(el => { el.innerHTML = brandSvg(); }); }

function readPref(key, fallback) {
  try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; }
}

function writePref(key, value) {
  try { localStorage.setItem(key, value); } catch (e) { /* storage unavailable */ }
}

function applyAppearance() {
  const theme = readPref('valtr.theme', 'system');
  const accent = readPref('valtr.accent', 'indigo');
  const resolved = theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme;
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.accent = ACCENTS[accent] ? accent : 'indigo';
}

applyAppearance();
matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyAppearance);
window.addEventListener('storage', applyAppearance);
