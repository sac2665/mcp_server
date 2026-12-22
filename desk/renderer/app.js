// Desk: renderer. Everything you see lives here.
'use strict';

const DEMO = !window.desk;           // opened in a normal browser: show placeholders
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const uid = (p) => p + Math.random().toString(36).slice(2, 8);

// ---------- Defaults: edit freely, or use "Add app" in the sidebar ----------
const DEFAULT_APPS = [
  { id: 'claude', name: 'Claude', kind: 'web', url: 'https://claude.ai/new', space: 'AI', color: '#d97757' },
  { id: 'chatgpt', name: 'ChatGPT', kind: 'web', url: 'https://chatgpt.com/', space: 'AI', color: '#10a37f' },
  // Grok Bot is a Mac app, so Desk launches it rather than showing it in a pane.
  { id: 'grok', name: 'Grok Bot', kind: 'native', native: 'Grok Bot', space: 'AI', color: '#f08a1c' },
  // Three Outlook accounts. Each has its own "profile", so each keeps its own login.
  // Right-click > Edit to rename them (e.g. "Work", "Consulting", "Personal").
  { id: 'mail1', name: 'Mail 1', kind: 'web', url: 'https://outlook.office.com/mail/', profile: 'mail1', zoom: 0.85, space: 'Mail', color: '#4f8cf0' },
  { id: 'mail2', name: 'Mail 2', kind: 'web', url: 'https://outlook.office.com/mail/', profile: 'mail2', zoom: 0.85, space: 'Mail', color: '#e0567a' },
  { id: 'mail3', name: 'Mail 3', kind: 'web', url: 'https://outlook.office.com/mail/', profile: 'mail3', zoom: 0.85, space: 'Mail', color: '#3fae6a' },
  { id: 'calendar', name: 'Calendar', kind: 'calendar', space: 'Mail', color: '#0f6cbd' },
  { id: 'whatsapp', name: 'WhatsApp', kind: 'web', url: 'https://web.whatsapp.com/', space: 'Chat', color: '#25d366' },
  { id: 'messages', name: 'Messages', kind: 'native', native: 'Messages', space: 'Chat', color: '#34c759' },
  { id: 'linkedin', name: 'LinkedIn', kind: 'web', url: 'https://www.linkedin.com/feed/', space: 'Chat', color: '#0a66c2' },
  { id: 'searchconsole', name: 'Search Console', kind: 'web', url: 'https://search.google.com/search-console', space: 'Work', color: '#4285f4' },
  { id: 'cloudflare', name: 'Cloudflare', kind: 'web', url: 'https://dash.cloudflare.com/', space: 'Work', color: '#f38020' },
  { id: 'drive', name: 'Drive', kind: 'web', url: 'https://drive.google.com/', space: 'Work', color: '#e2a300' },
  { id: 'powerpoint', name: 'PowerPoint', kind: 'native', native: 'Microsoft PowerPoint', url: 'https://www.office.com/launch/powerpoint', space: 'Work', color: '#c43e1c' },
  { id: 'excel', name: 'Excel', kind: 'native', native: 'Microsoft Excel', url: 'https://www.office.com/launch/excel', space: 'Work', color: '#107c41' },
  { id: 'chrome', name: 'Chrome', kind: 'native', native: 'Google Chrome', space: 'Work', color: '#3b82f6' },
  // dock: false = opens normally rather than snapping beside Desk.
  { id: 'music', name: 'Music', kind: 'native', native: 'Music', space: 'Media', color: '#fa2d48', dock: false },
  { id: 'podcasts', name: 'Podcasts', kind: 'native', native: 'Podcasts', space: 'Media', color: '#9b59f6', dock: false },
  { id: 'terminal', name: 'Terminal', kind: 'terminal', space: 'Dev', color: '#2b2b33' },
];

// Prompt-in-URL support. If a site changes this, the app still opens; the prompt just won't prefill.
const ASK = {
  claude: (q) => `https://claude.ai/new?q=${encodeURIComponent(q)}`,
  chatgpt: (q) => `https://chatgpt.com/?q=${encodeURIComponent(q)}`,
};

// ---------- State ----------
const STORE = 'desk.v1';
const saved = JSON.parse(localStorage.getItem(STORE) || 'null') || {};
// Default apps added in later versions appear for people with saved settings too,
// unless they removed them on purpose.
const removedDefaults = new Set(saved.removedDefaults || []);
// One-off: mail apps saved before zoom existed start at the smaller default too.
if (saved.apps && !saved.mailZoomSet) {
  saved.apps.forEach((a) => { if (/^mail[123]$/.test(a.id) && a.zoom == null) a.zoom = 0.85; });
  saved.mailZoomSet = true;
}
if (saved.apps) {
  // Earlier versions had Grok's website here; swap it for the Grok Bot app unless it was customised.
  const oldGrok = saved.apps.find((a) => a.id === 'grok' && a.kind === 'web' && /^https:\/\/grok\.com\/?$/.test(a.url || ''));
  if (oldGrok) Object.assign(oldGrok, DEFAULT_APPS.find((d) => d.id === 'grok'), { url: undefined });
  for (const d of DEFAULT_APPS) {
    if (!saved.apps.some((a) => a.id === d.id) && !removedDefaults.has(d.id)) saved.apps.push({ ...d });
  }
}
const S = {
  apps: saved.apps || DEFAULT_APPS,
  tabs: (saved.tabs || []).filter((t) => t.kind === 'web' || t.kind === 'doc'),   // shells don't survive a restart
  panes: [],
  focus: 0,
  mru: [],
  compact: !!saved.compact,
  docked: null,                       // Mac app currently snapped beside Desk
  dockRatio: saved.dockRatio || 0.5,  // share of the screen Desk keeps while docked
  codes: saved.codes !== false,       // copy login codes from Messages
  codesAsked: !!saved.codesAsked,
  lastCode: null,
};
S.panes = (saved.panes || []).filter((id) => find(id) && find(id).kind !== 'native');
const views = new Map();   // id -> { el, title, badge, favicon, url, loading, term, fit, exited }

function persist() {
  localStorage.setItem(STORE, JSON.stringify({
    apps: S.apps, tabs: S.tabs.filter((t) => t.kind === 'web' || t.kind === 'doc'), compact: S.compact, removedDefaults: [...removedDefaults], dockRatio: S.dockRatio, mailZoomSet: true, codes: S.codes, codesAsked: S.codesAsked,
    panes: S.panes.filter((id) => find(id)?.kind === 'web' || find(id)?.kind === 'doc' || id === 'terminal' || id === 'calendar'),
  }));
}
function find(id) { return S.apps.find((a) => a.id === id) || S.tabs.find((t) => t.id === id); }
function spaces() { return [...new Set(S.apps.map((a) => a.space || 'Apps'))]; }
function navOrder() { return [...spaces().flatMap((sp) => S.apps.filter((a) => (a.space || 'Apps') === sp)), ...S.tabs]; }
function label(item) { const v = views.get(item.id); return (item.kind === 'terminal' && v?.title) || item.name; }

// ---------- Icons ----------
// Every app gets the same rounded tile. Known apps have a sharp logo stored in
// Desk (renderer/logos), so it's there before the page has ever been opened.
// [tile colour, how much of the tile the logo fills]
const LOGOS = {
  claude: ['#d97757', 62], chatgpt: ['#fff', 66], grok: ['#111', 58], outlook: ['#fff', 74], gmail: ['#fff', 66], gcal: ['#fff', 72],
  whatsapp: ['#25d366', 66], messages: ['#fff', 100], linkedin: ['#fff', 100], searchconsole: ['#fff', 70], cloudflare: ['#fff', 76],
  drive: ['#fff', 68], powerpoint: ['#fff', 76], excel: ['#fff', 76], chrome: ['#fff', 74], music: ['#fff', 100], podcasts: ['#fff', 100],
  teams: ['#fff', 72], notion: ['#fff', 70], slack: ['#fff', 60], github: ['#fff', 74], figma: ['#fff', 66], shopify: ['#fff', 68],
  stripe: ['#635bff', 60], xero: ['#fff', 78], dropbox: ['#fff', 66], hubspot: ['#ff7a59', 62], linear: ['#fff', 66], gemini: ['#fff', 70],
  perplexity: ['#fff', 68], youtube: ['#fff', 74], analytics: ['#fff', 62], meet: ['#fff', 70], google: ['#fff', 64], posthog: ['#fff', 72],
  spotify: ['#fff', 74], x: ['#fff', 58], instagram: ['#e1306c', 64], facebook: ['#fff', 76],
};
// Which logo an address uses. First match wins, so narrower ones come first.
const LOGO_SITES = [
  [/^claude\.(ai|com)$/, 'claude'], [/^(chatgpt\.com|chat\.openai\.com)$/, 'chatgpt'], [/^grok\.com$/, 'grok'],
  [/^outlook\./, 'outlook'], [/^mail\.google\.com$/, 'gmail'], [/^calendar\.google\.com$/, 'gcal'], [/^drive\.google\.com$/, 'drive'],
  [/^meet\.google\.com$/, 'meet'], [/^gemini\.google\.com$/, 'gemini'], [/^analytics\.google\.com$/, 'analytics'], [/^(www\.)?google\.(com|co\.uk)$/, 'google'],
  [/^(web|www)\.whatsapp\.com$/, 'whatsapp'], [/^teams\.(microsoft|live|cloud\.microsoft)/, 'teams'], [/(^|\.)linkedin\.com$/, 'linkedin'],
  [/^dash\.cloudflare\.com$|^(www\.)?cloudflare\.com$/, 'cloudflare'], [/(^|\.)notion\.(so|com)$/, 'notion'], [/(^|\.)slack\.com$/, 'slack'],
  [/^(gist\.)?github\.com$/, 'github'], [/^(www\.)?figma\.com$/, 'figma'], [/^(admin|www|partners)\.shopify\.com$/, 'shopify'],
  [/^(dashboard|www)\.stripe\.com$/, 'stripe'], [/^(go|www|login)\.xero\.com$/, 'xero'], [/^(www\.)?dropbox\.com$/, 'dropbox'],
  [/^app[\w-]*\.hubspot\.com$/, 'hubspot'], [/^linear\.app$/, 'linear'], [/^(www\.)?perplexity\.ai$/, 'perplexity'], [/^(www\.)?youtube\.com$/, 'youtube'],
  [/^(us|eu|app)\.posthog\.com$/, 'posthog'], [/^open\.spotify\.com$/, 'spotify'], [/^(www\.)?(x|twitter)\.com$/, 'x'],
  [/^(www\.)?instagram\.com$/, 'instagram'], [/^(www\.)?facebook\.com$/, 'facebook'],
];
const LOGO_APPS = { 'Grok Bot': 'grok', Messages: 'messages', 'Microsoft PowerPoint': 'powerpoint', 'Microsoft Excel': 'excel', 'Microsoft Outlook': 'outlook', 'Microsoft Teams': 'teams', 'Google Chrome': 'chrome', Music: 'music', Podcasts: 'podcasts', Slack: 'slack', Notion: 'notion', Figma: 'figma', Spotify: 'spotify', WhatsApp: 'whatsapp', Claude: 'claude', ChatGPT: 'chatgpt' };
function logoFor(item) {
  if (item.kind === 'native') return LOGO_APPS[item.native];
  let u; try { u = new URL(item.url); } catch { return ''; }
  if (u.hostname === 'search.google.com' && u.pathname.startsWith('/search-console')) return 'searchconsole';
  return LOGO_SITES.find(([re]) => re.test(u.hostname))?.[1] || '';
}
const tile = (size, bg, inner, cls = '') => `<span class="icon ${size} ${cls}" style="background:${bg}">${inner}</span>`;
function iconHTML(item, size = '') {
  const v = views.get(item.id);
  const letter = esc((item.name || '?')[0].toUpperCase());
  const bg = item.color || '#3a3a44';
  if (item.kind === 'terminal') {
    return tile(size, bg, '<svg viewBox="0 0 20 20" width="60%" height="60%"><path d="M5 6l4 4-4 4M10.5 14H15" fill="none" stroke="#9cf0b0" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  }
  if (item.kind === 'calendar') {                     // today's date, like the Mac's own
    const d = new Date();
    return tile(size, '#fff', `<svg viewBox="0 0 32 32"><rect width="32" height="10.5" fill="#ff3b30"/><text x="16" y="8" text-anchor="middle" font-size="7.2" font-weight="700" fill="#fff" letter-spacing=".3">${d.toLocaleDateString('en-GB', { weekday: 'short' }).toUpperCase()}</text><text x="16" y="27" text-anchor="middle" font-size="17.5" font-weight="500" fill="#1c1c1e">${d.getDate()}</text></svg>`, 'full');
  }
  if (item.kind === 'doc') return tile(size, bg, '<svg viewBox="0 0 20 20" width="60%" height="60%"><path d="M5 5h10M5 8.5h10M5 12h10M5 15.5h6" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>');
  if (item.kind === 'native') {
    const ic = appIcon(item);
    if (ic) return tile(size, 'transparent', `<img src="${ic}">`);
  }
  const logo = logoFor(item);
  if (logo) return tile(size, LOGOS[logo][0], `<img src="logos/${logo}.svg" style="width:${LOGOS[logo][1]}%;height:${LOGOS[logo][1]}%">`);
  // Anything else: the site's own icon on the same tile, largest version first.
  if (item.kind === 'web' && !DEMO && (item.url || v?.favicon)) {
    const big = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host(item.url))}&sz=128`;
    return tile(size, '#fff', `<img src="${esc(big)}" data-next="${esc(v?.favicon || '')}" data-letter="${letter}" data-bg="${esc(bg)}" style="width:64%;height:64%">`);
  }
  return tile(size, bg, letter);
}
// The calendar's date changes at midnight.
let iconDay = new Date().getDate();
setInterval(() => { const d = new Date().getDate(); if (d !== iconDay) { iconDay = d; renderNav(); renderHome(); paintPanes(); } }, 60e3);
// Mac apps use their real icon, read from the installed app.
const appIcons = new Map();   // native app name -> data URL, null (none), or a pending Promise
function appIcon(item) {
  if (DEMO || !item.native || !window.desk.appIcon) return null;
  const got = appIcons.get(item.native);
  if (typeof got === 'string' || got === null) return got;
  if (!got) {
    appIcons.set(item.native, window.desk.appIcon(item.native)
      .then((url) => { appIcons.set(item.native, url || null); if (url) { renderNav(); renderHome(); } })
      .catch(() => appIcons.set(item.native, null)));
  }
  return null;
}
document.addEventListener('error', (e) => {           // favicon failed: fall back to the letter tile
  const img = e.target;
  if (img.tagName === 'IMG' && img.parentElement?.classList.contains('icon')) {
    const next = img.dataset.next;
    if (next) { img.dataset.next = ''; img.src = next; return; }
    const span = img.parentElement;
    span.style.background = img.dataset.bg || '#3a3a44';
    span.textContent = img.dataset.letter || '';
  }
}, true);

// ---------- Sidebar ----------
// Second line under each sidebar app: what it's showing right now.
function subtitle(item, v) {
  if (S.docked === item.id) return 'Docked beside Desk';
  if (item.id === 'messages' && item.kind === 'native') {
    if (S.lastCode && Date.now() - S.lastCode.at < 10 * 60e3) return `Code ${S.lastCode.code} copied ${S.lastCode.time}`;
    return S.codes && !DEMO ? 'Codes copy automatically' : 'Mac app';
  }
  if (item.kind === 'native') return 'Mac app';
  if (item.kind === 'doc') return 'Doc';
  if (item.kind === 'terminal') return v?.exited ? 'Exited' : v?.title || (v ? 'Shell' : 'Built-in shell');
  if (item.kind === 'calendar') {
    try {
      const now = new Date(), end = new Date(now); end.setHours(23, 59, 59);
      const next = eventsBetween(now, end).find((e) => !e.allDay && e.end > now);
      if (next) return `${next.start <= now ? 'Now' : next.start.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · ${next.title}`;
    } catch { /* calendar not ready */ }
    return 'All accounts';
  }
  let title = (v?.title || '').replace(/\(\d[\d,]*\)\s*/, '').trim();
  const parts = title.split(/\s+[-–|·]\s+/);
  if (parts.length > 1) title = parts.slice(0, -1).join(' - ');   // drop the site name on the end ("… - Outlook")
  return title && title !== item.name ? title : host(v?.url || item.url);
}

function renderNav() {
  const order = navOrder();
  const active = S.panes[S.focus];
  const row = (item) => {
    const v = views.get(item.id);
    const n = order.indexOf(item) + 1;
    const docked = S.docked === item.id;
    const cls = ['item', item.id === active && 'active', ((S.panes.length > 1 && S.panes.includes(item.id)) || docked) && 'in-split', docked && 'docked'].filter(Boolean).join(' ');
    const meta = [
      v?.badge ? `<span class="badge">${esc(v.badge)}</span>` : '',
      docked ? '<span class="undock" data-undock="1" title="Undock: Desk goes back to full size">Undock</span>'
        : item.kind === 'native' ? '<span class="ext">↗</span>' : '',
      v && !v.badge && item.kind !== 'native' && !S.panes.includes(item.id) ? '<span class="dot" title="Running"></span>' : '',
      S.tabs.includes(item) ? `<span class="close" data-close="${item.id}" title="Close">×</span>` : '',
      n <= 9 ? `<span class="num">⌘${n}</span>` : '',
    ].join('');
    return `<button class="${cls}" data-id="${item.id}" title="${esc(label(item))}">${iconHTML(item)}<span class="text"><span class="name">${esc(label(item))}</span><span class="sub">${esc(subtitle(item, v))}</span></span><span class="meta">${meta}</span>${v?.badge ? '<span class="badge-mini"></span>' : ''}</button>`;
  };
  let html = spaces().map((sp) => `<div class="group-title">${esc(sp)}</div>` + S.apps.filter((a) => (a.space || 'Apps') === sp).map(row).join('')).join('');
  if (S.tabs.length) html += `<div class="group-title">Open</div>` + S.tabs.map(row).join('');
  // Rebuild only when something changed, so icons don't flicker.
  const nav = $('#nav');
  if (nav._html !== html) { nav.innerHTML = html; nav._html = html; }
}

$('#nav').addEventListener('click', (e) => {
  if (e.target.closest('[data-undock]')) { e.stopPropagation(); undockApp(); return; }
  const close = e.target.closest('[data-close]');
  if (close) { e.stopPropagation(); closeTab(close.dataset.close); return; }
  const btn = e.target.closest('.item');
  if (btn) show(btn.dataset.id, { split: e.shiftKey });
});
$('#nav').addEventListener('auxclick', (e) => {
  const btn = e.target.closest('.item');
  if (btn && e.button === 1 && S.tabs.some((t) => t.id === btn.dataset.id)) closeTab(btn.dataset.id);
});
$('#nav').addEventListener('contextmenu', (e) => {
  const btn = e.target.closest('.item');
  if (!btn) return;
  e.preventDefault();
  itemMenu(find(btn.dataset.id), e.clientX, e.clientY);
});

// ---------- Views ----------
function ensureView(item) {
  if (views.has(item.id)) return views.get(item.id);
  const v = { title: '', badge: '', favicon: '', url: item.url, loading: false };
  views.set(item.id, v);
  if (item.kind === 'calendar') { v.el = document.createElement('div'); v.el.className = 'view cal-view'; $('#stage').appendChild(v.el); startCalendar(item, v); return v; }
  if (item.kind === 'doc') { startDocView(item, v); return v; }
  if (item.kind === 'terminal') { v.el = document.createElement('div'); v.el.className = 'view term'; $('#stage').appendChild(v.el); startTerminal(item, v); return v; }
  if (DEMO) { v.el = placeholder(item); $('#stage').appendChild(v.el); return v; }

  const wv = document.createElement('webview');
  wv.className = 'view';
  wv.setAttribute('partition', partitionFor(item));  // logins survive restarts
  wv.setAttribute('allowpopups', '');
  wv.setAttribute('src', item.url);
  // Only a load of the page itself counts. Outlook and Gmail keep loading
  // hidden frames in the background, and showing each one made the pane flicker.
  const setLoading = (on) => { if (v.loading !== on) { v.loading = on; paintPanes(); } };
  wv.addEventListener('did-start-loading', () => { let main = true; try { main = wv.isLoadingMainFrame(); } catch { /* not attached yet */ } if (main) setLoading(true); });
  wv.addEventListener('did-stop-loading', () => setLoading(false));
  wv.addEventListener('dom-ready', () => { if (item.zoom) wv.setZoomFactor(item.zoom); });
  wv.addEventListener('page-title-updated', (e) => {
    if (v.title === e.title) return;
    v.title = e.title;
    const m = e.title.match(/\((\d[\d,]*)\)/);       // "Inbox (12)" style unread counts
    // Outlook flips its title every second or two (new-mail alerts), so a
    // count shows at once but only clears once it has stayed gone for 5s.
    clearTimeout(v.badgeTimer);
    if (m) v.badge = m[1];
    else if (v.badge) v.badgeTimer = setTimeout(() => { v.badge = ''; renderNav(); }, 5000);
    if (S.tabs.includes(item)) item.name = e.title.replace(/\s*[-|–—]\s*[^-|–—]*$/, '') || item.name;
    renderNav(); paintPanes();
  });
  wv.addEventListener('page-favicon-updated', (e) => { const f = e.favicons[0] || ''; if (f !== v.favicon) { v.favicon = f; renderNav(); } });
  wv.addEventListener('did-navigate', (e) => { v.url = e.url; paintPanes(); persistTabUrl(item, e.url); });
  wv.addEventListener('did-navigate-in-page', (e) => { if (e.isMainFrame && e.url !== v.url) { v.url = e.url; paintPanes(); persistTabUrl(item, e.url); } });
  wv.addEventListener('focus', () => { note(v, 'focus'); focusId(item.id); });
  watchHealth(item, v, wv);
  v.el = wv;
  $('#stage').appendChild(wv);
  return v;
}
// Apps with a profile get their own cookie jar, so three Outlook accounts can be signed in at once.
// ---------- Pane health ----------
// Keeps a short record of what each web app does (page loads, failures,
// crashes), so a pane that keeps flashing or reloading can be explained.
// Only addresses without their query strings are kept, never page content.
function note(v, kind, detail = '') {
  const log = (v.log ||= []);
  const last = log[log.length - 1];
  if (last && last.kind === kind && last.detail === detail && Date.now() - last.at < 1000) { last.n = (last.n || 1) + 1; return; }
  log.push({ at: Date.now(), kind, detail });
  if (log.length > 200) log.splice(0, log.length - 200);
}
const bareUrl = (u) => { try { const x = new URL(u); return x.host + x.pathname.replace(/\/[^/]{24,}/g, '/…'); } catch { return String(u || '').slice(0, 60); } };
function watchHealth(item, v, wv) {
  wv.addEventListener('did-navigate', (e) => {
    note(v, 'page load', bareUrl(e.url));
    const recent = v.log.filter((x) => x.kind === 'page load' && Date.now() - x.at < 60e3);
    if (recent.length >= 5 && !(v.warnedAt > Date.now() - 5 * 60e3)) {
      v.warnedAt = Date.now();
      const hosts = [...new Set(recent.map((x) => x.detail.split('/')[0]))].join(' → ');
      toast(`${item.name} has reloaded ${recent.length} times in a minute (${hosts}). Right-click it in the sidebar for “Sign out and reset”.`);
    }
  });
  wv.addEventListener('did-fail-load', (e) => { if (e.isMainFrame && e.errorCode !== -3) note(v, 'failed', `${e.errorDescription} ${bareUrl(e.validatedURL)}`); });
  wv.addEventListener('render-process-gone', (e) => note(v, 'crashed', e.details?.reason || ''));
  wv.addEventListener('crashed', () => note(v, 'crashed'));
  wv.addEventListener('unresponsive', () => note(v, 'froze'));
  wv.addEventListener('responsive', () => note(v, 'recovered'));
  wv.addEventListener('did-start-loading', () => { let main = true; try { main = wv.isLoadingMainFrame(); } catch {} note(v, main ? 'loading page' : 'loading frame'); });
  wv.addEventListener('page-title-updated', () => note(v, 'title changed'));
  wv.addEventListener('blur', () => note(v, 'blur'));
  let size = '';
  new ResizeObserver(() => { const s = `${wv.offsetWidth}x${wv.offsetHeight}`; if (s !== size) { size = s; note(v, 'resized', s); } }).observe(wv);
}
window.desk?.onGpuGone?.((why) => { for (const v of views.values()) note(v, 'graphics restarted', why); });
// Watches an app for a minute and adds what it saw to that app's report.
async function watchFlashing(item, ms) {
  const v = views.get(item.id);
  if (!v?.el?.getWebContentsId || !S.panes.includes(item.id)) return toast(`Open ${item.name} first`);
  const b = v.el.getBoundingClientRect();
  toast(`Watching ${item.name} for a minute. Carry on using it as normal.`);
  const r = await window.desk.watchFlash(v.el.getWebContentsId(), { x: b.x, y: b.y, width: b.width, height: b.height }, ms);
  if (r.error) return toast(r.error);
  v.flash = { ...r, at: Date.now() };
  const n = Math.max(r.page.length, r.shown.length);
  toast(`${n ? `Caught ${n} flash${n === 1 ? '' : 'es'}` : 'No flashes caught'}. Right-click ${item.name} > “Copy a report on this app”.`);
}
function flashReport(v) {
  const f = v?.flash;
  if (!f) return ['Flash watch: not run'];
  // The same moment in both lists means the page itself went blank.
  const inPage = (x) => f.page.some((p) => Math.abs(p.at - x.at) < 250);
  const line = (x, who) => {
    const near = (v.log || []).filter((e) => e.at <= x.at + 100 && x.at - e.at < 1500).slice(-4).map((e) => `${e.kind} ${e.detail} (${x.at - e.at}ms before)`);
    return `  ${new Date(x.at).toLocaleTimeString('en-GB')}  ${who}  ${x.blank ? 'blank' : 'jump'} ${x.from}→${x.to} for ${x.ms}ms${x.back ? '' : ' (still going at the end)'}${near.length ? `  after: ${near.join(', ')}` : ''}`;
  };
  const desk = f.shown.filter((x) => !inPage(x));
  return [`Flash watch: ${f.samples} checks, ${f.page.length} in the page itself, ${desk.length} only in Desk's window`,
    ...f.page.slice(0, 20).map((x) => line(x, 'page')), ...desk.slice(0, 20).map((x) => line(x, 'Desk'))];
}
function healthReport(item) {
  const v = views.get(item.id);
  const log = v?.log || [];
  const now = Date.now();
  const since = (t) => { const s = Math.round((now - t) / 1000); return s < 90 ? `${s}s` : `${Math.round(s / 60)}m`; };
  const count = (k, ms = 10 * 60e3) => log.filter((x) => x.kind === k && now - x.at < ms).reduce((a, x) => a + (x.n || 1), 0);
  return [
    `Desk report: ${item.name} (${item.profile || 'default'} profile)`,
    `Open ${views.has(item.id) ? 'yes' : 'no'}, on screen ${S.panes.includes(item.id) ? 'yes' : 'no'}, panes ${S.panes.length}, zoom ${item.zoom || 1}, window ${innerWidth}x${innerHeight}`,
    `Last 10 minutes: ${count('page load')} page loads, ${count('loading frame')} frame loads, ${count('title changed')} title changes, ${count('focus')} focus, ${count('blur')} blur, ${count('failed')} failed, ${count('crashed')} crashes, ${count('froze')} freezes`,
    `Browser: ${navigator.userAgent}`,
    `Graphics: ${GFX.plain ? 'plain window' : 'see-through window'}, acceleration ${GFX.noGpu ? 'off' : 'on'}, scale ${devicePixelRatio}`,
    `Also: ${count('resized')} resizes, ${count('redraw')} redraws, ${count('graphics restarted')} graphics restarts`,
    ...flashReport(v),
    '',
    ...log.slice(-60).map((x) => `${since(x.at)} ago  ${x.kind}${x.n ? ` ×${x.n}` : ''}  ${x.detail}`),
  ].join('\n');
}
async function copyHealthReport(item) {
  try { await navigator.clipboard.writeText(healthReport(item)); toast(`Copied a report on ${item.name}. Paste it into the chat.`); } catch { toast('Couldn\'t copy the report'); }
}
async function resetProfile(item) {
  if (!confirm(`Sign ${item.name} out and clear what it has stored? You'll need to sign in again. Other apps aren't affected.`)) return;
  destroyView(item.id);
  const r = await window.desk?.resetProfile?.(partitionFor(item));
  if (!r?.ok) toast(r?.error || 'Couldn\'t reset it');
  if (S.panes.includes(item.id)) { ensureView(item); layout(); }
  if (r?.ok) toast(`${item.name} reset. Sign in again.`);
}
// ---------- From your phone ----------
window.desk?.phone?.onAdded((x) => toast(x.kind === 'todo' ? `From your phone: ${x.title.length > 60 ? x.title.slice(0, 60) + '…' : x.title}` : `Saved to read later: ${x.title}`));
async function openPhoneSetup() {
  let ov = document.getElementById('phone-setup');
  if (!ov) {
    ov = document.createElement('div'); ov.id = 'phone-setup'; ov.className = 'overlay';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) ov.hidden = true; });
  }
  const host = localStorage.getItem('desk.phoneHost') || '';
  const mine = typeof EM !== 'undefined' ? [...new Set((EM.accounts || []).map((x) => x.email))] : [];
  ov.hidden = false;
  ov.innerHTML = `<div class="modal phone-modal"><h2>Add from your phone</h2>
    <h4>Works even when your Mac is asleep: email yourself</h4>
    ${mine.length ? `<p>From your iPhone's Mail app, send an email from ${mine.map((m) => `<b>${esc(m)}</b>`).join(' or ')} to the same address. Start the subject with:</p>
    <ul class="phone-subj"><li><code>To-do:</code> then the to-do, e.g. <i>To-do: call the plumber</i></li><li><code>Read:</code> then a title, with the text or link in the email</li></ul>
    <p>Desk picks it up within 15 minutes of your Mac being awake, however long it's been. To do it from the Share button, make a shortcut in the Shortcuts app: turn on <b>Show in Share Sheet</b>, add <b>Choose from Menu</b> (To-do, Read later), and under each a <b>Send Email</b> to yourself with the subject <code>To-do: </code> or <code>Read: </code>, the Shortcut Input in the message, and <b>Show Compose Sheet</b> turned off.</p>`
    : `<p>Connect an email account first (Email accounts, from the Deliveries card). Then emails you send yourself with a subject starting <code>To-do:</code> or <code>Read:</code> land in Desk, even after the Mac has been asleep.</p>`}
    <h4>Instant, while your Mac is awake</h4>
    <p>Through your tunnel's HTTPS address. Your Mac needs to be awake with Desk open.</p>
    <label class="em-field">Your tunnel address <input name="host" value="${esc(host)}" placeholder="desk.yourdomain.com" autocomplete="off" spellcheck="false"></label>
    <button class="primary" data-ph="make">Show the link</button>
    <div class="phone-out"></div>
    <div class="modal-actions"><button class="primary" data-ph="close">Done</button></div></div>`;
  const out = ov.querySelector('.phone-out');
  const make = async () => {
    const h = ov.querySelector('[name=host]').value.trim();
    const r = await window.desk?.phone?.link(h);
    if (!r?.ok) { out.innerHTML = `<p class="em-err">${esc(r?.error || 'Only in the Desk app')}</p>`; return; }
    localStorage.setItem('desk.phoneHost', h);
    out.innerHTML = `
      <h4>A page for typing or pasting</h4>
      <div class="phone-qr"><img src="${r.qr}" alt="QR code"><p>Point your iPhone camera at this and open the link. In Safari, tap Share, then <b>Add to Home Screen</b>, and you have a Desk icon.</p></div>
      <h4>From the Share button in any app</h4>
      <p>In the Shortcuts app, make a new shortcut called <b>Send to Desk</b>:</p>
      <ol>
        <li>Tap ⓘ and turn on <b>Show in Share Sheet</b>. Set it to receive Text and URLs.</li>
        <li>Add <b>Choose from Menu</b> with two options: <b>To-do</b> and <b>Read later</b>.</li>
        <li>Under each, add <b>Get Contents of URL</b>. Method <b>POST</b>, Request Body <b>JSON</b>, one field <code>text</code> set to <b>Shortcut Input</b>. URL: the matching link below.</li>
        <li>Add <b>Show Notification</b> with <b>Contents of URL</b>, so you see it worked.</li>
      </ol>
      <div class="phone-links">
        <button class="ghost" data-ph="copy" data-v="${esc(r.add)}">Copy the To-do link</button>
        <button class="ghost" data-ph="copy" data-v="${esc(r.read)}">Copy the Read later link</button>
        <button class="ghost" data-ph="copy" data-v="${esc(r.page)}">Copy the page link</button>
      </div>
      <p class="phone-warn">These links contain Desk's key. Anyone with one can add to your list, so keep them to yourself.</p>`;
  };
  ov.onclick = async (e) => {
    const b = e.target.closest('[data-ph]');
    if (!b) return;
    if (b.dataset.ph === 'close') ov.hidden = true;
    if (b.dataset.ph === 'make') make();
    if (b.dataset.ph === 'copy') { await navigator.clipboard.writeText(b.dataset.v); toast('Copied. Paste it into Notes or AirDrop it to your phone'); }
  };
  ov.querySelector('[name=host]').onkeydown = (e) => { if (e.key === 'Enter') make(); };
  if (host) make(); else ov.querySelector('[name=host]').focus();
}

// Flicker fixes, kept by the main process because they apply at start-up.
let GFX = {};
window.desk?.graphics?.().then((g) => { GFX = g || {}; document.body.classList.toggle('plain', !!GFX.plain); });
function setGraphics(change) {
  if (!window.desk?.setGraphics) return toast('Only in the Desk app');
  toast('Restarting Desk…');
  setTimeout(() => window.desk.setGraphics({ ...GFX, ...change }), 400);
}
// Makes visible web pages draw again by nudging their size for one frame,
// which gives them a fresh surface. Fixes a page stuck on a white screen.
let redrawTimer = null;
function redrawViews() {
  clearTimeout(redrawTimer);
  redrawTimer = setTimeout(() => {
    for (const id of S.panes) {
      const el = views.get(id)?.el;
      if (el?.tagName !== 'WEBVIEW') continue;
      const w = el.style.width;
      note(views.get(id), 'redraw');
      el.style.width = `calc(${w} - 1px)`;
      requestAnimationFrame(() => requestAnimationFrame(() => { el.style.width = w; }));
    }
  }, 120);
}
function partitionFor(item) {
  const p = String(item.profile || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return p ? `persist:desk-${p}` : 'persist:desk';
}
function persistTabUrl(item, url) { if (S.tabs.includes(item)) { item.url = url; persist(); } }

function placeholder(item) {
  const el = document.createElement('div');
  el.className = 'view placeholder';
  el.innerHTML = `<div class="ph-inner">${iconHTML(item, 'xl')}<h3>${esc(item.name)}</h3><code>${esc(item.url || '')}</code>
    <div class="ph-lines"><i></i><i></i><i></i></div></div>`;
  el.addEventListener('mousedown', () => focusId(item.id));
  return el;
}

function destroyView(id) {
  const v = views.get(id);
  if (!v) return;
  if (v.term) { window.desk?.pty.kill(id); v.term.dispose(); }
  v.el.remove();
  views.delete(id);
}

// ---------- Terminal ----------
const TERM_THEME = {
  background: '#141414', foreground: '#e4e4e9', cursor: '#f6a03a', cursorAccent: '#141414',
  selectionBackground: '#f6a03a44', black: '#1c1c21', brightBlack: '#5d5d66',
  red: '#ff6b6b', green: '#7ee2a0', yellow: '#f5d37a', blue: '#8b9cff', magenta: '#d39bff', cyan: '#78d6e6', white: '#d6d6dc',
  brightRed: '#ff8a8a', brightGreen: '#9cf0b8', brightYellow: '#ffe299', brightBlue: '#a9b6ff', brightMagenta: '#e2b8ff', brightCyan: '#9ae6f2', brightWhite: '#ffffff',
};

function startTerminal(item, v) {
  if (DEMO || !window.Terminal || !window.FitAddon) {
    v.el.classList.add('placeholder');
    v.el.innerHTML = `<pre class="fake-term"><b>~</b> <i>❯</i> npm run dev\n\n  <i>▲</i> ready on http://localhost:3000\n\n<b>~</b> <i>❯</i> <span class="cur"> </span></pre>`;
    v.el.addEventListener('mousedown', () => focusId(item.id));
    return;
  }
  const term = new window.Terminal({
    fontFamily: '"SF Mono", Menlo, Monaco, monospace', fontSize: 13, lineHeight: 1.25,
    cursorBlink: true, macOptionIsMeta: true, scrollback: 10000, theme: TERM_THEME, allowProposedApi: true,
  });
  const fit = new window.FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(v.el);
  v.term = term; v.fit = fit;
  term.textarea?.addEventListener('focus', () => focusId(item.id));
  term.onTitleChange((t) => { v.title = t.replace(/^.*?:\s*/, '') || ''; renderNav(); paintPanes(); });

  if (!window.desk?.pty) { term.write('Terminal needs the Desk app (npm start).\r\n'); return; }
  const spawn = () => {
    v.exited = false;
    safeFit(v);
    window.desk.pty.spawn({ id: item.id, cols: term.cols, rows: term.rows }).then((r) => {
      if (!r.ok) term.write(`\x1b[31m${r.error}\x1b[0m\r\n`);
    });
  };
  term.onData((d) => {
    if (v.exited) { if (d === '\r') { term.clear(); spawn(); } return; }
    window.desk.pty.write(item.id, d);
  });
  term.onResize(({ cols, rows }) => window.desk.pty.resize(item.id, cols, rows));
  new ResizeObserver(() => safeFit(v)).observe(v.el);
  requestAnimationFrame(spawn);
}
function safeFit(v) {
  if (!v.fit || v.el.classList.contains('parked')) return;
  try { v.fit.fit(); } catch { /* not laid out yet */ }
}
if (window.desk?.pty) {
  window.desk.pty.onData((id, data) => views.get(id)?.term?.write(data));
  window.desk.pty.onExit((id) => {
    const v = views.get(id);
    if (!v?.term) return;
    v.exited = true; v.title = '';
    v.term.write('\r\n\x1b[90m[shell exited, press Enter to start a new one]\x1b[0m\r\n');
    renderNav(); paintPanes();
  });
}

function newTerminal(opts = {}) {
  const n = S.tabs.filter((t) => t.kind === 'terminal').length + 2;
  const tab = { id: uid('term-'), name: `Terminal ${n}`, kind: 'terminal', color: '#2b2b33' };
  S.tabs.push(tab);
  show(tab.id, opts);
}

// ---------- Panes & layout ----------
const GAP = 10, HEAD = 44;
function geom(i, n) {
  const w = `((100% - ${GAP * (n + 1)}px) / ${n})`;
  return { left: `calc(${GAP}px + ${i} * (${w} + ${GAP}px))`, width: `calc(${w})` };
}

function placeView(v, g) {
  Object.assign(v.el.style, {
    left: `calc(${g.left} + 1px)`, width: `calc(${g.width} - 2px)`,
    top: `${GAP + 1 + HEAD}px`, height: `calc(100% - ${GAP * 2 + 2 + HEAD}px)`,
  });
}
function layout() {
  const stage = $('#stage');
  const n = S.panes.length;
  stage.classList.toggle('stage-multi', n > 1);
  $('#home').hidden = n > 0;

  // Pane chrome (headers and frames)
  stage.querySelectorAll('.pane').forEach((p) => { if (+p.dataset.i >= n) p.remove(); });
  S.panes.forEach((id, i) => {
    let p = stage.querySelector(`.pane[data-i="${i}"]`);
    if (!p) { p = document.createElement('div'); p.className = 'pane'; p.dataset.i = i; stage.insertBefore(p, stage.firstChild.nextSibling); }
    const g = geom(i, n);
    p.style.left = g.left; p.style.width = g.width;
  });

  // Views: visible ones sit inside their pane, the rest are parked (still alive, never reloaded).
  for (const [id, v] of views) {
    const i = S.panes.indexOf(id);
    if (i === -1) {
      // Hidden, but kept at its size: shrinking it made Outlook rebuild its
      // whole layout, tiny and then full size, on every switch.
      if (!v.el.style.width) placeView(v, geom(0, 1));
      v.el.classList.add('parked');
      continue;
    }
    const g = geom(i, n);
    placeView(v, g);
    const wasParked = v.el.classList.contains('parked');
    v.el.classList.remove('parked');
    if (wasParked && id === 'calendar') requestAnimationFrame(() => paintCalendar(true));
    if (v.term) requestAnimationFrame(() => safeFit(v));
  }
  paintPanes();
}

const ICONS = {
  back: '<svg viewBox="0 0 16 16"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  fwd: '<svg viewBox="0 0 16 16"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  reload: '<svg viewBox="0 0 16 16"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  split: '<svg viewBox="0 0 16 16"><rect x="2" y="3" width="12" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 3v10" stroke="currentColor" stroke-width="1.5"/></svg>',
  ext: '<svg viewBox="0 0 16 16"><path d="M9 3h4v4M13 3L7.5 8.5M11 9.5V13H3V5h3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  screen: '<svg viewBox="0 0 16 16"><rect x="1.5" y="3" width="8" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="11" y="4.5" width="3.5" height="7.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M4 13h3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  close: '<svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
};

function paintPanes() {
  const n = S.panes.length;
  S.panes.forEach((id, i) => {
    const p = $(`#stage .pane[data-i="${i}"]`);
    const item = find(id), v = views.get(id);
    if (!p || !item) return;
    p.classList.toggle('focused', i === S.focus);
    p.classList.toggle('loading', !!v?.loading);
    const isWeb = item.kind === 'web';
    const sub = isWeb ? host(v?.url || item.url) : item.kind === 'terminal' ? (v?.exited ? 'exited' : 'shell') : item.kind === 'calendar' ? 'all accounts' : '';
    const html = `
      <div class="pane-head">
        ${isWeb ? `<button class="pbtn" data-act="back" title="Back (⌘[)">${ICONS.back}</button><button class="pbtn" data-act="fwd" title="Forward (⌘])">${ICONS.fwd}</button><button class="pbtn" data-act="reload" title="Reload (⌘R)">${ICONS.reload}</button>` : ''}
        <div class="title">${iconHTML(item)}<b>${esc(label(item))}</b><span>${esc(sub)}</span></div>
        ${isWeb ? `<button class="pbtn" data-act="popout" title="Send to other screen (⌘⇧O)">${ICONS.screen}</button><button class="pbtn" data-act="ext" title="Open in browser">${ICONS.ext}</button>` : ''}
        ${n < 3 ? `<button class="pbtn" data-act="split" title="Split (⌘\\)">${ICONS.split}</button>` : ''}
        ${n > 1 ? `<button class="pbtn" data-act="close" title="Close pane (⌘W)">${ICONS.close}</button>` : ''}
      </div><div class="progress"></div>`;
    // Rewriting the header restarts the loading bar, so only do it on a real change.
    if (p._html !== html) { p.innerHTML = html; p._html = html; }
  });
}

$('#stage').addEventListener('click', (e) => {
  const p = e.target.closest('.pane');
  if (!p) return;
  const i = +p.dataset.i;
  S.focus = i;
  const act = e.target.closest('[data-act]')?.dataset.act;
  const id = S.panes[i], v = views.get(id), wv = v?.el;
  const isWv = wv?.tagName === 'WEBVIEW';
  if (act === 'back' && isWv && wv.canGoBack()) wv.goBack();
  if (act === 'fwd' && isWv && wv.canGoForward()) wv.goForward();
  if (act === 'reload' && isWv) wv.reload();
  if (act === 'ext') openExternal(v?.url || find(id).url);
  if (act === 'close') closePane(i);
  if (act === 'popout') { popout(id); return; }
  if (act === 'split') openPalette('split');
  renderNav(); paintPanes();
});

function focusId(id) {
  const i = S.panes.indexOf(id);
  if (i === -1 || i === S.focus) return;
  S.focus = i; touch(id); renderNav(); paintPanes();
}
function focusView() {
  const v = views.get(S.panes[S.focus]);
  if (!v) return;
  if (v.term) v.term.focus(); else v.el.focus?.();
}
function touch(id) { S.mru = [id, ...S.mru.filter((x) => x !== id)].slice(0, 30); }

// ---------- Opening things ----------
function show(id, { split = false } = {}) {
  const item = find(id);
  if (!item) return;
  if (item.kind === 'native') return launchNative(item);
  ensureView(item);
  const at = S.panes.indexOf(id);
  if (at !== -1) S.focus = at;
  else if (!S.panes.length) { S.panes = [id]; S.focus = 0; }
  else if (split && S.panes.length < 3) { S.panes.splice(S.focus + 1, 0, id); S.focus += 1; }
  else S.panes[S.focus] = id;
  touch(id); persist(); renderNav(); layout();
  requestAnimationFrame(focusView);
}

function openUrl(url, opts, profile) {
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const tab = { id: uid('tab-'), name: host(url) || url, kind: 'web', url, color: '#3a3a44', profile };
  S.tabs.push(tab);
  show(tab.id, opts);
  return tab;
}

const permAsked = new Set();
// Mac apps open docked: Desk takes the left of the screen, the app snaps into the right.
async function launchNative(item, { dock = item.dock !== false } = {}) {
  const canDock = DEMO || window.desk.platform === 'darwin';
  if (!dock || !canDock) {
    toast(`Opening ${item.name}…`);
    if (DEMO) return;
    const r = await window.desk.launch(item.native);
    if (!r.ok) toast(item.url ? `Couldn't find ${item.native}. Right-click for the web version.` : `Couldn't open ${item.native}`);
    return;
  }
  if (DEMO) { S.docked = item.id; renderNav(); toast(`${item.name} docked beside Desk`); return; }
  toast(`Opening ${item.name} beside Desk…`);
  const r = await window.desk.dock(item.native, S.dockRatio);
  if (r.ok) {
    S.docked = item.id; renderNav();
    toast(`${item.name} docked. Drag Desk's right edge to resize both`);
    return;
  }
  S.docked = null; renderNav();
  if (r.needsPermission) {
    // Explain once each time Desk is opened, not on every click.
    if (!permAsked.has(r.needsPermission)) { permAsked.add(r.needsPermission); permissionHelp(r.needsPermission, item); }
    else toast(`Opened ${item.name}. To snap it beside Desk, press ⌘K and type “permission”`);
    return;
  }
  toast(r.error || `Couldn't dock ${item.name}`);
}
async function undockApp() {
  const item = find(S.docked);
  S.docked = null; renderNav();
  if (!DEMO) await window.desk.undock();
  if (item) toast(`${item.name} undocked`);
}
async function nudgeDock(delta) {
  S.dockRatio = Math.min(0.8, Math.max(0.25, S.dockRatio + delta));
  persist();
  if (!DEMO) await window.desk.setDockRatio(S.dockRatio);
}

function whoAmI() {
  return window.desk?.installed ? '' : 'You started Desk from Terminal, so macOS lists it as <b>Terminal</b> (or <b>Electron</b>).';
}
function permissionHelp(which, item) {
  let ov = document.getElementById('perm');
  if (!ov) {
    ov = document.createElement('div'); ov.id = 'perm'; ov.className = 'overlay';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) ov.hidden = true; });
  }
  const body = which === 'fulldisk'
    ? `<p>Desk copies login codes from your texts to the clipboard. For that, macOS needs to give Desk Full Disk Access. Desk only looks for codes, and nothing leaves your Mac.</p>
       <ol><li>Click <b>Open Settings</b> below (Privacy &amp; Security, Full Disk Access).</li>
       <li>Switch on Desk. ${whoAmI()} If it isn't listed, click <b>+</b> and add it.</li>
       <li>Quit Desk with ⌘Q and start it again.</li>
       <li>On your iPhone: Settings, Apps, Messages, Text Message Forwarding, and switch on this Mac. That brings ordinary SMS codes across too, not just iMessages.</li></ol>`
    : `<p>${which === 'copy' ? 'To add selected text from any app with ⌥⌘J, Desk presses ⌘C for you, and macOS has to allow that.' : `To snap ${esc(item.name)} beside Desk, macOS has to let Desk move windows.${which === 'automation' ? '' : ` ${esc(item.name)} has opened anyway.`}`}</p>
       <p><b>Already switched it on?</b> After Desk is reinstalled, macOS can show the switch as on but ignore it. <b>Fix it</b> clears the old approval so you can give it once more, and it should then stick.</p>
       <ol><li>Click <b>Fix it</b>. macOS will ask about Desk.</li>
       <li>${which === 'automation' ? 'Click <b>Allow</b>.' : `Click <b>Open System Settings</b> and switch on Desk. ${whoAmI()}`}</li>
       <li>Come back here. Desk notices by itself.</li></ol>`;
  const title = which === 'fulldisk' ? 'Login codes' : 'One permission needed';
  ov.innerHTML = `<div class="modal perm"><h2>${title}</h2>${body}
    <div class="modal-actions"><button class="ghost" data-p="close">Not now</button>${which === 'fulldisk' ? '<button class="primary" data-p="open">Open Settings</button>' : '<button class="primary" data-p="fix">Fix it</button>'}</div></div>`;
  ov.hidden = false;
  ov.onclick = (e) => {
    const a = e.target.closest('[data-p]')?.dataset.p;
    if (a === 'open') window.desk?.openPermissionSettings(which);
    if (a === 'fix') fixPermission(which, item);
    if (a) ov.hidden = true;
  };
}
async function fixPermission(which, item) {
  const r = await window.desk.fixPermission(which);
  if (r.ok) {
    permAsked.clear();
    toast('Approved');
    if (item?.native && which !== 'copy') launchNative(item);
  } else if (r.manual) {
    window.desk.openPermissionSettings(which);
    toast('In the list, pick Desk, click −, then + to add it again');
  } else if (!r.stopped) toast('Not approved yet. If the switch is on, quit Desk with ⌘Q and open it again');
}
// ---------- Login codes ----------
async function startCodes({ explain = false } = {}) {
  if (DEMO || !window.desk.codes) return;
  const r = await window.desk.codes.start();
  if (r.ok) { if (explain) toast('Login codes from Messages will copy automatically'); renderNav(); return; }
  if (r.needsPermission && (explain || !S.codesAsked)) {
    S.codesAsked = true; persist();
    permissionHelp(r.needsPermission, find('messages') || { name: 'Messages' });
  } else if (explain) toast(r.error || "Couldn't read Messages");
}
function toggleCodes() {
  S.codes = !S.codes; persist();
  if (S.codes) startCodes({ explain: true });
  else { window.desk?.codes?.stop(); toast('Stopped copying login codes'); }
  renderNav();
}
function gotCode({ code }) {
  S.lastCode = { code, at: Date.now(), time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) };
  toast(`Code ${code} copied. Press ⌘V to paste`);
  renderNav();
}
function openExternal(url) { if (DEMO) window.open(url, '_blank'); else window.desk.openExternal(url); }

function closePane(i) {
  S.panes.splice(i, 1);
  S.focus = Math.max(0, Math.min(S.focus, S.panes.length - 1));
  persist(); renderNav(); layout();
}
function closeTab(id) {
  const i = S.panes.indexOf(id);
  if (i !== -1) S.panes.splice(i, 1);
  S.focus = Math.max(0, Math.min(S.focus, S.panes.length - 1));
  destroyView(id);
  S.tabs = S.tabs.filter((t) => t.id !== id);
  persist(); renderNav(); layout();
}
function unload(id) {
  const i = S.panes.indexOf(id);
  if (i !== -1) closePane(i);
  destroyView(id); renderNav(); layout();
  if (!unload.quiet) toast('Unloaded to free memory');
}
// Second screen: send the focused page over as its own window, or move all of Desk.
async function popout(id = S.panes[S.focus]) {
  const item = find(id);
  if (!item || item.kind !== 'web') return toast('Only web pages can go to the other screen');
  const url = views.get(id)?.url || item.url;
  if (DEMO) return toast(`Sent ${item.name} to the other screen`);
  const r = await window.desk.popout(url, partitionFor(item));
  if (!r.ok) return toast(r.error);
  toast(r.otherScreen ? `${item.name} is on your other screen` : `${item.name} opened in its own window`);
  unload.quiet = true;
  if (S.tabs.includes(item)) closeTab(id); else unload(id);
  unload.quiet = false;
}
async function swapDisplay() {
  if (DEMO) return toast('Moved Desk to the other screen');
  const r = await window.desk.swapDisplay();
  if (!r.ok) toast(r.error);
}

// Text size per app: ⌘− and ⌘= on the focused pane, remembered for next time.
const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
function setZoom(item, z) {
  item.zoom = z === 1 ? undefined : z;
  const el = views.get(item.id)?.el;
  if (el?.tagName === 'WEBVIEW') el.setZoomFactor(z);
  else if (el && DEMO) el.style.zoom = z;
  persist();
  toast(`${item.name}: text ${Math.round(z * 100)}%`);
}
function zoomFocused(dir) {
  const item = find(S.panes[S.focus]);
  if (!item || item.kind !== 'web') return toast('Open a web app first, then ⌘− or ⌘= to change its text size');
  const cur = item.zoom || 1;
  const next = dir > 0 ? ZOOM_STEPS.find((z) => z > cur + 0.001) : [...ZOOM_STEPS].reverse().find((z) => z < cur - 0.001);
  if (next) setZoom(item, next);
}

function goHome() { S.panes = []; S.focus = 0; persist(); renderNav(); layout(); }

// Mac apps can't take a question through a link, so the question goes on the
// clipboard and the app opens, ready for ⌘V.
const ASK_APPS = ['grok'];
async function askNative(id, q) {
  const item = find(id);
  if (item?.kind !== 'native') return false;
  try { await navigator.clipboard.writeText(q); } catch { /* clipboard unavailable */ }
  await launchNative(item);
  toast(`Question copied. Press ⌘V in ${item.name}`);
  return true;
}
function askTargets() { return [...Object.keys(ASK), ...ASK_APPS].filter(find); }

function askAll(q) {
  q = q.trim();
  if (!q) return;
  askTargets().forEach((id) => askNative(id, q));
  const ids = Object.keys(ASK).filter((id) => find(id)?.kind === 'web');
  ids.forEach((id) => {
    const url = ASK[id](q), v = views.get(id);
    if (!v) { ensureView({ ...find(id), url }); return; }
    if (v.el.tagName === 'WEBVIEW') v.el.loadURL(url);
  });
  S.panes = ids; S.focus = 0;
  ids.forEach(touch); persist(); renderNav(); layout();
}
function askOne(id, q) {
  if (find(id)?.kind === 'native') return askNative(id, q);
  const url = ASK[id](q), v = views.get(id);
  if (!v) ensureView({ ...find(id), url });
  else if (v.el.tagName === 'WEBVIEW') v.el.loadURL(url);
  show(id);
}

// ---------- Command palette ----------
let palMode = 'go', palRows = [], palSel = 0;

function openPalette(mode = 'go', prefill = '') {
  palMode = mode;
  $('#palette').hidden = false;
  const input = $('#palette-input');
  input.value = prefill;
  input.placeholder = mode === 'split' ? 'Open beside the current pane…' : 'Jump to an app, open a URL, or ask an AI…';
  input.focus();
  renderPalette();
}
function closePalette() { $('#palette').hidden = true; focusView(); }

function fuzzy(q, s) {
  q = q.toLowerCase(); s = (s || '').toLowerCase();
  if (!q) return 1;
  let qi = 0, score = 0, last = -2;
  for (let i = 0; i < s.length && qi < q.length; i++) {
    if (s[i] === q[qi]) {
      score += 1 + (i === last + 1 ? 3 : 0) + (i === 0 || s[i - 1] === ' ' || s[i - 1] === '.' ? 4 : 0);
      last = i; qi++;
    }
  }
  return qi === q.length ? score - s.length * 0.01 : 0;
}
function highlight(q, s) {
  if (!q) return esc(s);
  let qi = 0, out = '';
  for (const ch of s) {
    if (qi < q.length && ch.toLowerCase() === q[qi].toLowerCase()) { out += `<em>${esc(ch)}</em>`; qi++; }
    else out += esc(ch);
  }
  return out;
}

function renderPalette() {
  const q = $('#palette-input').value.trim();
  const rows = [];
  const items = [...S.apps, ...S.tabs];
  const split = palMode === 'split';

  // Apps and open tabs
  let matches = items.map((it) => ({ it, s: Math.max(fuzzy(q, label(it)), fuzzy(q, host(views.get(it.id)?.url || it.url)) * 0.6) }))
    .filter((m) => m.s > 0 && !(split && m.it.kind === 'native'));
  if (!q) {
    const rank = (id) => { const r = S.mru.indexOf(id); return r === -1 ? 99 : r; };
    matches.sort((a, b) => rank(a.it.id) - rank(b.it.id));
  } else matches.sort((a, b) => b.s - a.s);
  matches.slice(0, q ? 8 : 12).forEach(({ it }) => rows.push({
    sec: q ? 'Apps' : (S.mru.includes(it.id) ? 'Recent' : 'Apps'),
    html: `${iconHTML(it)}<span class="p-label">${highlight(q, label(it))}</span><span class="p-sub">${it.kind === 'native' ? 'Mac app' : it.kind === 'terminal' ? 'Terminal' : it.kind === 'calendar' ? 'All accounts' : esc(host(views.get(it.id)?.url || it.url))}</span>`,
    run: (shift) => show(it.id, { split: split || shift }),
  }));

  if (!split && typeof docPaletteRows === 'function') rows.push(...docPaletteRows(q));
  if (q && !split && /^(todo|to-do|task)\b/i.test(q)) {
    const text = q.replace(/^(todo|to-do|task)[:\s]*/i, '');
    if (text) rows.push({ sec: 'To-do', html: `<span class="glyph">✓</span><span class="p-label">Add to-do: “${esc(text)}”</span><span class="p-sub">↵</span>`, run: () => { addTodo(text, { parse: true }); toast('Added to your to-do list'); } });
  }
  if (q && !split) {
    const looksUrl = /^https?:\/\//i.test(q) || (/^[^\s]+\.[a-z]{2,}(\/\S*)?$/i.test(q));
    if (looksUrl) rows.unshift({ sec: 'Open', html: `<span class="glyph">↗</span><span class="p-label">Open <b>${esc(q)}</b></span><span class="p-sub">new tab</span>`, run: (sh) => openUrl(q, { split: sh }) });
    const ask = q.replace(/^ask\s+/i, '');
    rows.push({ sec: 'Ask', html: `<span class="glyph">✦</span><span class="p-label">Ask all: “${esc(ask)}”</span><span class="p-sub">${esc(askTargets().map((id) => find(id).name).join(', '))}</span>`, run: () => askAll(ask) });
    askTargets().forEach((id) => rows.push({
      sec: 'Ask', html: `${iconHTML(find(id))}<span class="p-label">Ask ${esc(find(id).name)}: “${esc(ask)}”</span>`, run: () => askOne(id, ask),
    }));
    rows.push({ sec: 'Ask', html: `<span class="glyph">⌕</span><span class="p-label">Search Google for “${esc(q)}”</span>`, run: (sh) => openUrl(`https://www.google.com/search?q=${encodeURIComponent(q)}`, { split: sh }) });
  }

  // Commands
  const cmds = [
    ...(split ? [] : [{ name: 'Open to-do list', key: '⌘J', run: () => toggleTodo(true) }, { name: 'Docs', run: () => openDocsList() }, { name: 'Calls: join in Desk, notetaker…', run: () => openCallSettings() },
      { name: 'Fix permission to move windows…', run: () => permissionHelp('accessibility', { name: 'Mac apps' }) },
      { name: 'Add from your phone…', run: () => openPhoneSetup() },
      { name: NEWS.hidden ? 'Show news on Home' : 'Hide news on Home', run: () => toggleNews() },
      { name: `Flicker fix: plain window, square page corners (${GFX.plain ? 'on' : 'off'}, restarts Desk)`, run: () => setGraphics({ plain: !GFX.plain }) },
      { name: `Flicker fix: graphics acceleration off (${GFX.noGpu ? 'on' : 'off'}, restarts Desk)`, run: () => setGraphics({ noGpu: !GFX.noGpu }) }]),
    { name: 'New terminal', key: '⌘E', run: (sh) => newTerminal({ split: split || sh }) },
    ...(split ? [] : [
      { name: S.panes.length > 1 ? 'Close split' : 'Split view', key: '⌘\\', run: () => toggleSplit() },
      ...(S.docked ? [
        { name: `Undock ${find(S.docked)?.name}`, run: undockApp },
        { name: `Make ${find(S.docked)?.name} wider`, run: () => nudgeDock(-0.1) },
        { name: `Make ${find(S.docked)?.name} narrower`, run: () => nudgeDock(0.1) },
      ] : []),
      { name: 'Smaller text in this app', key: '⌘−', run: () => zoomFocused(-1) },
      { name: 'Larger text in this app', key: '⌘=', run: () => zoomFocused(1) },
      { name: 'Reset text size in this app', run: () => { const it = find(S.panes[S.focus]); if (it?.kind === 'web') setZoom(it, 1); } },
      { name: 'Send this pane to the other screen', key: '⌘⇧O', run: () => popout() },
      { name: 'Move Desk to the other screen', key: '⌘⇧M', run: swapDisplay },
      { name: S.codes ? 'Stop copying login codes from Messages' : 'Copy login codes from Messages', run: toggleCodes },
      { name: 'Set up login codes from Messages…', run: () => permissionHelp('fulldisk', find('messages') || { name: 'Messages' }) },
      ...(window.desk?.installed ? [{ name: 'Open Desk at login: on/off', run: async () => {
        const cur = await window.desk.loginItem(); const r = await window.desk.loginItem(!cur.on);
        toast(r.on ? 'Desk will open when you log in' : "Desk won't open at login");
      } }] : []),
      { name: 'Email accounts and to-do suggestions…', run: () => openEmailSettings() },
      { name: 'Check email for to-dos and deliveries now', run: () => checkEmailNow() },
      { name: 'Add an app…', run: () => openModal() },
      { name: 'Go home', key: '⌘0', run: goHome },
      { name: S.compact ? 'Expand sidebar' : 'Collapse sidebar', key: '⌘⇧S', run: toggleCompact },
    ]),
  ];
  cmds.map((c) => ({ c, s: fuzzy(q, c.name) })).filter((m) => m.s > 0).sort((a, b) => b.s - a.s).slice(0, q ? 3 : 5)
    .forEach(({ c }) => rows.push({ sec: 'Commands', html: `<span class="glyph">›</span><span class="p-label">${highlight(q, c.name)}</span><span class="p-sub">${c.key || ''}</span>`, run: c.run }));

  palRows = rows; palSel = 0;
  let last = '';
  $('#palette-list').innerHTML = rows.map((r, i) => {
    const head = r.sec !== last ? `<div class="p-sec">${r.sec}</div>` : '';
    last = r.sec;
    return `${head}<button class="p-row${i === 0 ? ' sel' : ''}" data-i="${i}">${r.html}</button>`;
  }).join('') || '<div class="p-sec">Nothing matches</div>';
}
function movePal(d) {
  if (!palRows.length) return;
  palSel = (palSel + d + palRows.length) % palRows.length;
  document.querySelectorAll('.p-row').forEach((r) => r.classList.toggle('sel', +r.dataset.i === palSel));
  document.querySelector('.p-row.sel')?.scrollIntoView({ block: 'nearest' });
}
function runPal(i, shift) { const r = palRows[i]; if (!r) return; $('#palette').hidden = true; r.run(shift); }

$('#palette-input').addEventListener('input', renderPalette);
$('#palette-input').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) { e.preventDefault(); movePal(1); }
  else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) { e.preventDefault(); movePal(-1); }
  else if (e.key === 'Enter') { e.preventDefault(); runPal(palSel, e.shiftKey); }
  else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
});
$('#palette-list').addEventListener('click', (e) => { const r = e.target.closest('.p-row'); if (r) runPal(+r.dataset.i, e.shiftKey); });
$('#palette').addEventListener('mousedown', (e) => { if (e.target.id === 'palette') closePalette(); });

function toggleSplit() {
  if (S.panes.length > 1) { S.panes = [S.panes[S.focus]]; S.focus = 0; persist(); renderNav(); layout(); }
  else openPalette('split');
}
function toggleCompact() { S.compact = !S.compact; document.body.classList.toggle('compact', S.compact); persist(); }

// ---------- Context menu ----------
function itemMenu(item, x, y) {
  const isTab = S.tabs.includes(item), loaded = views.has(item.id);
  const entries = [];
  if (item.kind === 'native') {
    entries.push([S.docked === item.id ? 'Re-snap beside Desk' : 'Open beside Desk', () => launchNative(item, { dock: true })]);
    entries.push(['Open without docking', () => launchNative(item, { dock: false })]);
    if (item.id === 'messages') entries.push([S.codes ? 'Stop copying login codes' : 'Copy login codes automatically', toggleCodes]);
    if (S.docked === item.id) entries.push(['Undock', undockApp]);
    if (item.url) entries.push(['Open web version here', () => openUrl(item.url)]);
  } else {
    entries.push(['Open', () => show(item.id)], ['Open in split', () => show(item.id, { split: true })]);
    if (item.kind === 'web') entries.push(['Open on other screen', () => { show(item.id); popout(item.id); }]);
    if (item.kind === 'calendar') entries.push(['Calendar accounts…', () => openCalSettings()]);
    if (item.kind === 'web') entries.push(['Open in browser', () => openExternal(views.get(item.id)?.url || item.url)]);
    if (loaded && item.kind === 'web') entries.push(['Reload', () => views.get(item.id).el.reload?.()]);
    if (loaded && item.kind === 'web') entries.push(['Redraw (if it’s blank)', () => redrawViews()]);
    if (loaded && item.kind === 'web' && window.desk?.watchFlash) entries.push(['Watch for flashing (1 minute)', () => watchFlashing(item)]);
    if (loaded && item.kind === 'web') entries.push(['Copy a report on this app', () => copyHealthReport(item)]);
    if (item.kind === 'web') entries.push(['Sign out and reset…', () => resetProfile(item)]);
    if (loaded && !isTab) entries.push(['Unload (free memory)', () => unload(item.id)]);
  }
  entries.push('-');
  if (isTab) {
    if (item.kind === 'web') entries.push(['Pin to sidebar', () => pinTab(item)]);
    entries.push(['Close', () => closeTab(item.id)]);
  } else {
    entries.push(['Edit…', () => openModal(item)], ['Remove from sidebar', () => removeApp(item)]);
  }
  const ctx = $('#ctx');
  ctx.innerHTML = entries.map((e, i) => (e === '-' ? '<hr>' : `<button data-i="${i}">${esc(e[0])}</button>`)).join('');
  ctx.hidden = false;
  ctx.style.left = Math.min(x, innerWidth - 210) + 'px';
  ctx.style.top = Math.min(y, innerHeight - ctx.offsetHeight - 10) + 'px';
  ctx.onclick = (e) => { const b = e.target.closest('button'); if (b) { ctx.hidden = true; entries[+b.dataset.i][1](); } };
}
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#ctx')) $('#ctx').hidden = true; });

function pinTab(tab) {
  S.tabs = S.tabs.filter((t) => t !== tab);
  S.apps.push({ ...tab, space: 'Pinned' });
  persist(); renderNav(); renderHome();
}
function removeApp(item) {
  const i = S.panes.indexOf(item.id);
  if (i !== -1) closePane(i);
  destroyView(item.id);
  if (DEFAULT_APPS.some((d) => d.id === item.id)) removedDefaults.add(item.id);
  S.apps = S.apps.filter((a) => a !== item);
  persist(); renderNav(); renderHome(); layout();
}

// ---------- Add / edit app ----------
let editing = null;
const form = $('#app-form');
function openModal(item = null) {
  editing = item;
  $('#modal-title').textContent = item ? `Edit ${item.name}` : 'Add an app';
  form.reset();
  if (item) {
    form.name.value = item.name; form.url.value = item.url || ''; form.native.value = item.native || ''; form.space.value = item.space || '';
    form.profile.value = item.profile || '';
    form.querySelector(`[name=kind][value=${item.kind === 'native' ? 'native' : 'web'}]`).checked = true;
  }
  $('#space-list').innerHTML = spaces().map((s) => `<option value="${esc(s)}">`).join('');
  syncKind();
  $('#modal').hidden = false;
  form.name.focus();
}
function syncKind() {
  const native = form.kind.value === 'native';
  form.querySelector('.for-web').hidden = native;
  form.querySelector('.for-native').hidden = !native;
}
form.addEventListener('change', (e) => { if (e.target.name === 'kind') syncKind(); });
$('#modal-cancel').onclick = () => { $('#modal').hidden = true; };
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const kind = form.kind.value;
  let url = form.url.value.trim();
  if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
  if (kind === 'web' && !url) return form.url.focus();
  if (kind === 'native' && !form.native.value.trim()) return form.native.focus();
  const data = {
    name: form.name.value.trim(), kind, url: url || undefined,
    native: kind === 'native' ? form.native.value.trim() : undefined,
    space: form.space.value.trim() || 'Apps',
    profile: kind === 'web' ? form.profile.value.trim() || undefined : undefined,
  };
  if (editing) {
    const changedUrl = editing.url !== data.url || editing.profile !== data.profile;
    Object.assign(editing, data);
    if (changedUrl) destroyView(editing.id);
  } else {
    const palette = ['#7c6cf2', '#e0567a', '#2fa4a9', '#e08a2f', '#4f8cf0', '#3fae6a'];
    S.apps.push({ id: uid('app-'), color: palette[S.apps.length % palette.length], ...data });
  }
  $('#modal').hidden = true;
  persist(); renderNav(); renderHome(); layout();
});

// ---------- Home ----------
function renderHome() {
  $('#home-grid').innerHTML = spaces().map((sp) => `
    <div class="home-group"><h4>${esc(sp)}</h4><div class="cards">
      ${S.apps.filter((a) => (a.space || 'Apps') === sp).map((a) => `
        <button class="card" data-id="${a.id}">${iconHTML(a, 'lg')}
          <span><div class="c-name">${esc(a.name)}</div><div class="c-sub">${a.kind === 'native' ? 'Mac app' : a.kind === 'terminal' ? 'Built-in shell' : a.kind === 'calendar' ? 'All accounts' : esc(host(a.url)) + (a.profile ? ' · own login' : '')}</div></span>
        </button>`).join('')}
    </div></div>`).join('');
}
$('#home-grid').addEventListener('click', (e) => { const c = e.target.closest('.card'); if (c) show(c.dataset.id, { split: e.shiftKey }); });
$('#home-grid').addEventListener('contextmenu', (e) => { const c = e.target.closest('.card'); if (c) { e.preventDefault(); itemMenu(find(c.dataset.id), e.clientX, e.clientY); } });
$('#ask-form').addEventListener('submit', (e) => { e.preventDefault(); askAll($('#ask-input').value); $('#ask-input').value = ''; });

function tick() {
  const d = new Date();
  $('#clock').textContent = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const h = d.getHours();
  const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  $('#date').textContent = `${part}  ·  ${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`;
}

// ---------- Keyboard ----------
function shortcut({ key, meta, ctrl, shift }) {
  const mod = meta || (!/Mac/.test(navigator.platform) && ctrl);
  if (ctrl && key === 'tab') {                    // flip to the last app you used
    const prev = S.mru.find((id) => id !== S.panes[S.focus] && find(id));
    if (prev) show(prev);
    return true;
  }
  if (!mod) return false;
  if (key === 'k' || key === 'l' || key === 't') { openPalette(); return true; }
  if (key === 'e') { newTerminal({ split: shift }); return true; }
  if (key === 'j') { toggleTodo(); return true; }
  if (key === 's' && shift) { toggleCompact(); return true; }
  if (key === 'o' && shift) { popout(); return true; }
  if (key === 'm' && shift) { swapDisplay(); return true; }
  if (key === '\\') { toggleSplit(); return true; }
  if (key === '0') { goHome(); return true; }
  if (/^[1-9]$/.test(key)) { const it = navOrder()[+key - 1]; if (it) show(it.id, { split: shift }); return true; }
  const v = views.get(S.panes[S.focus]);
  const wv = v?.el?.tagName === 'WEBVIEW' ? v.el : null;
  if (key === 'w') {
    const id = S.panes[S.focus];
    if (id && S.tabs.some((t) => t.id === id)) closeTab(id);
    else if (S.panes.length) closePane(S.focus);
    return true;
  }
  if (key === 'r') { wv?.reload(); return true; }
  if (key === '-' || key === '=' || key === '+') { zoomFocused(key === '-' ? -1 : 1); return true; }
  if (key === '[') { if (wv?.canGoBack()) wv.goBack(); return true; }
  if (key === ']') { if (wv?.canGoForward()) wv.goForward(); return true; }
  return false;
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Meta') document.body.classList.add('cmd-held');
  if (e.key === 'Escape') { $('#modal').hidden = true; $('#ctx').hidden = true; }
  if (!$('#palette').hidden && !e.metaKey) return;   // palette has its own keys
  if (!$('#modal').hidden) return;
  if (shortcut({ key: e.key.toLowerCase(), meta: e.metaKey, ctrl: e.ctrlKey, shift: e.shiftKey })) e.preventDefault();
});
document.addEventListener('keyup', (e) => { if (e.key === 'Meta') document.body.classList.remove('cmd-held'); });
window.addEventListener('blur', () => document.body.classList.remove('cmd-held'));

// ---------- Wiring ----------
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200);
}
$('#search-btn').onclick = () => openPalette();
$('#home-btn').onclick = goHome;
$('#add-btn').onclick = () => openModal();
$('#todo-btn').onclick = () => toggleTodo();
$('#compact-btn').onclick = toggleCompact;

if (window.desk) {
  // A link opened from Mail 2 should open signed in as Mail 2.
  window.desk.onOpenUrl((url, fromId) => {
    let profile;
    for (const [id, v] of views) {
      if (v.el.tagName === 'WEBVIEW' && v.el.getWebContentsId?.() === fromId) profile = find(id)?.profile;
    }
    openUrl(url, { split: false }, profile);
  });
  window.desk.onDockRatio?.((r) => { S.dockRatio = r; persist(); });
  window.desk.codes?.onCode(gotCode);
  window.desk.onAddTodo?.(({ text, source }) => { addTodo(text, { source, top: !!source?.top, at: source?.at, mins: source?.mins }); toast(`Added to to-do: ${text.length > 50 ? text.slice(0, 50) + '…' : text}`); });
  window.desk.onTodoQuick?.(() => { toggleTodo(true); });
  window.desk.onPermission?.((which) => permissionHelp(which, { name: 'Desk' }));
  if (S.codes && window.desk.platform === 'darwin') setTimeout(() => startCodes(), 1500);
  window.desk.onShortcut((k) => { if (!$('#palette').hidden && k.key === 'k') closePalette(); else shortcut(k); });
  window.desk.onSummoned(() => focusView());
  window.desk.onRedraw?.(() => redrawViews());
}

document.body.classList.toggle('demo', DEMO);
document.body.classList.toggle('compact', S.compact);
S.panes.forEach((id) => ensureView(find(id)));
renderNav(); renderHome(); layout(); tick();
setInterval(tick, 10_000);

// Lets a browser preview open a given state, e.g. index.html#split=claude,terminal
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('split')) hash.get('split').split(',').forEach((id, i) => show(id, { split: i > 0 }));
if (hash.get('palette') !== null) openPalette('go', hash.get('palette'));
