// Desk: news on the home page. Times headlines, or your own X feed.
//
// The Times has no feed of its own, so the headlines come from Google News's
// feed of Times stories (free for personal feed readers). Clicking one opens
// it in Desk, where you stay signed in to The Times.
'use strict';

const NEWS_STORE = 'desk.news.v1';
const NEWS = Object.assign({ tab: 'top', hidden: false, read: {} }, JSON.parse(localStorage.getItem(NEWS_STORE) || '{}'));
const newsSave = () => localStorage.setItem(NEWS_STORE, JSON.stringify({ tab: NEWS.tab, hidden: NEWS.hidden, read: NEWS.read }));
const NEWS_TABS = [['top', 'Latest', ''], ['uk', 'UK', '/uk'], ['world', 'World', '/world'], ['business', 'Business', '/business'], ['comment', 'Comment', '/comment'], ['x', 'X']];
const NEWS_FRESH = 15 * 60e3;
const newsCache = {};        // tab -> { at, items, error, loading }
let newsMore = false;
const newsPath = () => NEWS_TABS.find((t) => t[0] === NEWS.tab)?.[2] || '';
const newsShowing = () => !document.getElementById('home').hidden;

function parseNews(xml) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror') || !doc.querySelector('channel')) throw new Error('the feed came back unreadable');
  const seen = new Set();
  return [...doc.querySelectorAll('item')].map((it) => ({
    title: (it.querySelector('title')?.textContent || '').replace(/\s+-\s+(The Times|The Sunday Times|thetimes\.com|The Times & The Sunday Times)\s*$/i, '').trim(),
    url: it.querySelector('link')?.textContent.trim() || '',
    at: Date.parse(it.querySelector('pubDate')?.textContent || '') || 0,
  })).filter((n) => {
    // Pages that aren't stories (Login, Sudoku, section fronts) turn up too.
    // Their short addresses give them away: Google's code for one is under
    // 140 characters, and for a story it's over 155.
    const code = n.url.match(/\/articles\/([^?]+)/)?.[1] || '';
    if (!n.title || !/^https:\/\//.test(n.url) || code.length < 145 || /latest (news|headlines)|breaking headlines/i.test(n.title) || seen.has(n.title)) return false;
    seen.add(n.title); return true;
  }).sort((a, b) => b.at - a.at).slice(0, 40);
}

async function loadNews(force) {
  const tab = NEWS.tab;
  if (tab === 'x' || NEWS.hidden || DEMO) return paintNews();
  const c = (newsCache[tab] ||= { at: 0, items: [] });
  if (c.loading || (!force && Date.now() - c.at < NEWS_FRESH)) return paintNews();
  c.loading = true; paintNews();
  const r = await window.desk.fetchText(`https://news.google.com/rss/search?q=${encodeURIComponent(`site:thetimes.com${newsPath()} when:2d`)}&hl=en-GB&gl=GB&ceid=GB:en`);
  try {
    if (!r.ok) throw new Error(r.error || 'no connection');
    c.items = parseNews(r.text); c.at = Date.now(); c.error = '';
  } catch (e) { c.error = e.message; }
  c.loading = false;
  paintNews();
}

function paintNews() {
  const box = document.getElementById('home-news');
  if (!box) return;
  box.hidden = NEWS.hidden || DEMO;
  if (box.hidden) { dropX(); return; }
  if (!box.firstChild) box.innerHTML = '<div class="ht-head"></div><div class="nw-list"></div><div class="nw-x" hidden></div>';
  const isX = NEWS.tab === 'x', c = newsCache[NEWS.tab] || { items: [] };
  const head = `<h4>News</h4><span class="nw-tabs">${NEWS_TABS.map(([id, name]) => `<button data-nw="tab" data-id="${id}" class="${id === NEWS.tab ? 'on' : ''}">${name}</button>`).join('')}</span>
    <button class="todo-link" data-nw="${isX ? 'xopen' : 'refresh'}" title="${isX ? 'Open X in its own pane' : 'Check for new stories'}">${isX ? 'Open full size' : c.loading ? 'Checking…' : 'Refresh'}</button>`;
  const h = box.children[0], list = box.children[1], x = box.children[2];
  if (h._html !== head) { h.innerHTML = head; h._html = head; }
  list.hidden = isX; x.hidden = !isX;
  if (isX) { showX(x); return; }
  dropX();
  const shown = c.items.slice(0, newsMore ? 25 : 6);
  const html = shown.map((n) => `<button class="nw-row ${NEWS.read[n.url] ? 'read' : ''}" data-nw="open" data-url="${esc(n.url)}"><span class="nw-title">${esc(n.title)}</span><span class="nw-ago">${esc(ago(n.at))}</span></button>`).join('')
    + (c.items.length > 6 ? `<button class="todo-link nw-more" data-nw="more">${newsMore ? 'Show fewer' : 'Show more'}</button>` : '')
    + (c.error ? `<p class="hc-note">Couldn't get the headlines: ${esc(c.error)}</p>` : '')
    + (!shown.length && !c.error ? `<p class="hc-note">${c.loading || !c.at ? 'Getting the headlines…' : 'Nothing new here in the last two days.'}</p>` : '');
  if (list._html !== html) { list.innerHTML = html; list._html = html; }
}

// X runs as its own page inside the card, only while you're looking at it.
// It goes quiet when you leave Home and closes after ten minutes away.
let xView = null, xTimer = null;
function showX(box) {
  if (!newsShowing()) return;
  clearTimeout(xTimer); xTimer = null;
  if (xView) { try { xView.setAudioMuted(false); } catch { /* still loading */ } return; }
  xView = document.createElement('webview');
  xView.setAttribute('partition', 'persist:desk');
  xView.setAttribute('allowpopups', '');
  xView.setAttribute('src', 'https://x.com/home');
  box.appendChild(xView);
}
function dropX() { clearTimeout(xTimer); xTimer = null; xView?.remove(); xView = null; }
new MutationObserver(() => {
  if (newsShowing()) return loadNews();
  if (xView && !xTimer) { try { xView.setAudioMuted(true); } catch { /* still loading */ } xTimer = setTimeout(dropX, 10 * 60e3); }
}).observe(document.getElementById('home'), { attributes: true, attributeFilter: ['hidden'] });

// Stories share one tab, so reading ten doesn't leave ten behind.
// Shift-click opens one in a tab of its own.
function openStory(url, own) {
  NEWS.read[url] = Date.now();
  for (const [k, t] of Object.entries(NEWS.read)) if (Date.now() - t > 4 * 864e5) delete NEWS.read[k];
  newsSave(); paintNews();
  const tab = !own && S.tabs.find((t) => t.news);
  if (!tab) { const t = openUrl(url); t.name = 'The Times'; if (!own) t.news = true; persist(); renderNav(); return; }
  tab.url = url;
  const wv = views.get(tab.id)?.el;
  show(tab.id);
  if (wv) wv.src = url;
}
function toggleNews() { NEWS.hidden = !NEWS.hidden; newsSave(); loadNews(); toast(NEWS.hidden ? 'News hidden. Bring it back from ⌘K.' : 'News is on your home page'); }

document.addEventListener('click', (e) => {
  const b = e.target.closest('#home-news [data-nw]');
  if (!b) return;
  const a = b.dataset.nw;
  if (a === 'tab') { NEWS.tab = b.dataset.id; newsMore = false; newsSave(); loadNews(); }
  if (a === 'refresh') loadNews(true);
  if (a === 'more') { newsMore = !newsMore; paintNews(); }
  if (a === 'open') openStory(b.dataset.url, e.shiftKey);
  if (a === 'xopen') openUrl('https://x.com/home');
});
setInterval(() => { if (newsShowing() && !document.hidden) loadNews(); }, 5 * 60e3);
loadNews();
