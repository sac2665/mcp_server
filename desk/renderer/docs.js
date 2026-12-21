// Desk: docs. Documents assistants save for you (crib sheets, meeting prep,
// summaries) through Desk's MCP tools. They show on Home, open in a pane like
// any app, and appear with their meeting in the calendar.
'use strict';

const DOCS = { list: [], loaded: false };
const dEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Markdown (a small, safe subset: everything is escaped first) ----------
function mdInline(s) {
  const code = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { code.push(c); return `\u0000${code.length - 1}\u0000`; });
  s = s.replace(/\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)/g, '<a data-url="$2" title="$2">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, '$1<a data-url="$2" title="$2">$2</a>')
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a, b) => `<strong>${a ?? b}</strong>`)
    .replace(/(^|[^\w*])\*(?!\s)(.+?)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|\W)_(?!\s)(.+?)_(?=\W|$)/g, '$1<em>$2</em>')
    .replace(/~~(.+?)~~/g, '<s>$1</s>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${code[+i]}</code>`);
}
function mdToHtml(md) {
  const lines = dEsc(String(md || '').replace(/\r\n?/g, '\n')).split('\n');
  const out = [];
  let para = [];
  const flush = () => { if (para.length) out.push(`<p>${mdInline(para.join(' '))}</p>`); para = []; };
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => mdInline(c.trim()));
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if (/^\s*```/.test(l)) {
      flush();
      const buf = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i]);
      out.push(`<pre><code>${buf.join('\n')}</code></pre>`);
    } else if ((m = l.match(/^(#{1,6})\s+(.*?)\s*#*$/))) {
      flush(); out.push(`<h${m[1].length}>${mdInline(m[2])}</h${m[1].length}>`);
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) {
      flush(); out.push('<hr>');
    } else if (/^\s*&gt;/.test(l)) {
      flush();
      const buf = [];
      for (; i < lines.length && /^\s*&gt;/.test(lines[i]); i++) buf.push(lines[i].replace(/^\s*&gt;\s?/, ''));
      i--;
      out.push(`<blockquote>${mdToHtmlEscaped(buf)}</blockquote>`);
    } else if (l.includes('|') && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '') && (lines[i + 1] || '').includes('-')) {
      flush();
      const head = cells(l);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) rows.push(cells(lines[i]));
      i--;
      out.push(`<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      flush();
      const stack = [];   // { indent, tag }
      let html = '';
      for (; i < lines.length; i++) {
        const li = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (!li) {
          if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && stack.length) { html = html.replace(/<\/li>$/, ` ${mdInline(lines[i].trim())}</li>`); continue; }
          break;
        }
        const indent = li[1].replace(/\t/g, '    ').length, tag = /\d/.test(li[2]) ? 'ol' : 'ul';
        while (stack.length && indent < stack[stack.length - 1].indent) html += `</${stack.pop().tag}>`;
        if (!stack.length || indent > stack[stack.length - 1].indent) {
          if (stack.length) html = html.replace(/<\/li>$/, '');
          stack.push({ indent, tag }); html += `<${tag}>`;
        }
        let body = li[3];
        const task = body.match(/^\[([ xX])\]\s+(.*)$/);
        if (task) body = `<input type="checkbox" disabled${task[1] !== ' ' ? ' checked' : ''}> ${task[2]}`;
        html += `<li>${mdInline(body)}</li>`;
      }
      i--;
      while (stack.length) { const s = stack.pop(); html += `</${s.tag}>${stack.length ? '</li>' : ''}`; }
      out.push(html);
    } else if (!l.trim()) flush();
    else para.push(l.trim());
  }
  flush();
  return out.join('\n');
}
// Blockquotes hold lines that are already escaped.
function mdToHtmlEscaped(lines) {
  const un = lines.join('\n').replace(/&(amp|lt|gt|quot|#39);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[e]));
  return mdToHtml(un);
}

// ---------- Loading ----------
async function refreshDocs() {
  if (!window.desk?.docs) { DOCS.loaded = true; return; }
  try { DOCS.list = await window.desk.docs.list(); } catch { DOCS.list = []; }
  DOCS.loaded = true;
  paintHomeDocs();
  for (const t of S.tabs.filter((x) => x.kind === 'doc')) {
    const d = DOCS.list.find((x) => x.id === t.docId);
    if (d && t.name !== d.title) { t.name = d.title; renderNav(); }
    const v = views.get(t.id);
    if (v?.el && !v.editing) paintDocView(t, v);
  }
  if (typeof paintNextUp === 'function') paintNextUp();
}
window.desk?.docs?.onChanged(refreshDocs);

const ago = (ms) => {
  const d = new Date(ms), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

// ---------- Which meeting a doc is for ----------
const normTitle = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function docMatchesEvent(d, e) {
  if (!d.meeting || !e?.title) return false;
  const a = normTitle(d.meeting), b = normTitle(e.title);
  const titleOk = a === b || (a.length >= 6 && b.includes(a)) || (b.length >= 6 && a.includes(b));
  if (!titleOk) return false;
  const start = Date.parse(d.meetingStart);
  if (start) return Math.abs(start - e.start) < 12 * 3600e3;
  return e.start - d.created > -6 * 3600e3 && e.start - d.created < 7 * 86400e3;   // no time given: the next one after it was written
}
function docsForEvent(e) { return DOCS.list.filter((d) => docMatchesEvent(d, e)); }
function eventForDoc(d) {
  if (!d.meeting || typeof eventsBetween !== 'function') return null;
  const now = new Date();
  return eventsBetween(new Date(+now - 86400e3), new Date(+now + 14 * 86400e3)).find((e) => !e.allDay && docMatchesEvent(d, e)) || null;
}

// ---------- Home ----------
function paintHomeDocs() {
  let box = document.getElementById('home-docs');
  if (!box) {
    box = document.createElement('div'); box.id = 'home-docs'; box.className = 'home-docs';
    document.getElementById('home-todo')?.after(box);
  }
  paintHomeReading();
  const docsOnly = DOCS.list.filter((d) => d.kind !== 'reading');
  if (!docsOnly.length) { box.hidden = true; return; }
  box.hidden = false;
  // Docs for meetings coming up go first, then the newest.
  const now = Date.now();
  const scored = docsOnly.map((d) => ({ d, e: eventForDoc(d) }))
    .map((x) => ({ ...x, k: x.e && +x.e.end > now ? +x.e.start - now : 1e13 + (now - x.d.updated) }))
    .sort((a, b) => a.k - b.k).slice(0, 5);
  box.innerHTML = `
    <div class="ht-head"><h4>Docs</h4><button class="todo-link" data-hd="all">All ${docsOnly.length}</button></div>
    ${scored.map(({ d, e }) => `<button class="hd-row" data-hd="open" data-id="${dEsc(d.id)}">
      <span class="hd-ico">▤</span>
      <span class="hd-body"><span class="hd-title">${dEsc(d.title)}</span>
        <span class="hd-sub">${e ? `<span class="hd-meet">For ${dEsc(e.start.toLocaleDateString('en-GB') === new Date().toLocaleDateString('en-GB') ? '' : e.start.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ')}${e.start.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} ${dEsc(e.title)}</span> · ` : d.meeting ? `For ${dEsc(d.meeting)} · ` : ''}${d.from ? `${dEsc(d.from)} · ` : ''}${ago(d.updated)}</span></span>
    </button>`).join('')}`;
}
// Things saved to read later (from your phone, say), newest first, until you mark them read.
function paintHomeReading() {
  let box = document.getElementById('home-reading');
  if (!box) {
    box = document.createElement('div'); box.id = 'home-reading'; box.className = 'home-docs';
    document.getElementById('home-todo')?.after(box);
  }
  const unread = DOCS.list.filter((d) => d.kind === 'reading' && !d.read).sort((a, b) => b.created - a.created);
  if (!unread.length) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = `
    <div class="ht-head"><h4>To read</h4>${unread.length > 5 ? `<button class="todo-link" data-hd="all">All ${unread.length}</button>` : ''}</div>
    ${unread.slice(0, 5).map((d) => `<button class="hd-row" data-hd="open" data-id="${dEsc(d.id)}">
      <span class="hd-ico">❝</span>
      <span class="hd-body"><span class="hd-title">${dEsc(d.title)}</span>
        <span class="hd-sub">${d.url ? `${dEsc(d.url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0])} · ` : ''}${d.from ? `${dEsc(d.from)} · ` : ''}${ago(d.created)}</span></span>
    </button>`).join('')}`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('#home-docs [data-hd], #home-reading [data-hd]');
  if (!b) return;
  if (b.dataset.hd === 'all') openDocsList();
  if (b.dataset.hd === 'open') openDoc(b.dataset.id, { split: e.shiftKey });
});

// ---------- A doc in a pane ----------
function openDoc(id, opts = {}) {
  const d = DOCS.list.find((x) => x.id === id);
  let tab = S.tabs.find((t) => t.kind === 'doc' && t.docId === id);
  if (!tab) {
    tab = { id: uid('doc-'), name: d?.title || 'Doc', kind: 'doc', docId: id, color: '#5b6b8c' };
    S.tabs.push(tab);
  }
  show(tab.id, opts);
}
function startDocView(item, v) {
  v.el = document.createElement('div');
  v.el.className = 'view doc-view';
  v.el.tabIndex = -1;
  document.getElementById('stage').appendChild(v.el);
  paintDocView(item, v);
  v.el.addEventListener('click', (e) => docViewClick(e, item, v));
}
async function paintDocView(item, v) {
  let d;
  try { d = await window.desk.docs.read(item.docId); } catch { v.el.innerHTML = '<div class="doc-wrap"><p class="doc-gone">This doc has been deleted.</p></div>'; return; }
  const e = eventForDoc(d);
  v.el.innerHTML = `
    <div class="doc-bar">
      <div class="doc-meta">${d.from ? `From ${dEsc(d.from)} · ` : ''}Updated ${ago(d.updated)}${e ? ` · For <b>${dEsc(e.title)}</b>, ${e.start.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : d.meeting ? ` · For ${dEsc(d.meeting)}` : ''}</div>
      <div class="doc-actions">
        ${d.url ? '<button class="ghost" data-d="link">Open link</button>' : ''}
        ${d.kind === 'reading' ? `<button class="${d.read ? 'ghost' : 'primary'}" data-d="readtoggle">${d.read ? 'Mark unread' : 'Done reading'}</button>` : ''}
        <button class="ghost" data-d="edit">Edit</button>
        <button class="ghost" data-d="copy">Copy</button>
        <button class="ghost" data-d="finder">Show in Finder</button>
        <button class="ghost" data-d="del">Delete</button>
      </div>
    </div>
    <div class="doc-wrap"><article class="md">${/^#\s/.test(d.markdown.trimStart()) ? '' : `<h1>${dEsc(d.title)}</h1>`}${mdToHtml(d.markdown)}</article></div>`;
  v.doc = d;
}
async function docViewClick(e, item, v) {
  const a = e.target.closest('a[data-url]');
  if (a) { e.preventDefault(); openUrl(a.dataset.url, { split: e.shiftKey }); return; }
  const act = e.target.closest('[data-d]')?.dataset.d;
  const d = v.doc;
  if (!act || !d) return;
  if (act === 'copy') { await navigator.clipboard.writeText(d.markdown); toast('Copied'); }
  if (act === 'link' && d.url) openUrl(d.url, { split: true });
  if (act === 'readtoggle') {
    await window.desk.docs.save({ id: d.id, read: !d.read });
    toast(d.read ? 'Back on your reading list' : 'Done. Taken off your reading list');
    if (!d.read) closeTab(item.id);
    return;
  }
  if (act === 'finder') window.desk.docs.reveal(d.id);
  if (act === 'del') {
    if (!confirm(`Delete “${d.title}”?`)) return;
    await window.desk.docs.remove(d.id);
    closeTab(item.id);
    toast('Doc deleted');
  }
  if (act === 'edit') {
    v.editing = true;
    v.el.querySelector('.doc-wrap').innerHTML = `<textarea class="doc-edit" spellcheck="true">${dEsc(d.markdown)}</textarea>`;
    v.el.querySelector('.doc-actions').innerHTML = '<button class="ghost" data-d="cancel">Cancel</button><button class="primary" data-d="save">Save</button>';
    const ta = v.el.querySelector('textarea');
    ta.focus();
    ta.onkeydown = (k) => { if (k.key === 's' && k.metaKey) { k.preventDefault(); v.el.querySelector('[data-d="save"]').click(); } };
  }
  if (act === 'save') {
    await window.desk.docs.save({ id: d.id, markdown: v.el.querySelector('textarea').value });
    v.editing = false; paintDocView(item, v);
  }
  if (act === 'cancel') { v.editing = false; paintDocView(item, v); }
}

// ---------- All docs ----------
function openDocsList() {
  let ov = document.getElementById('docs-list');
  if (!ov) {
    ov = document.createElement('div'); ov.id = 'docs-list'; ov.className = 'overlay';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) ov.hidden = true; });
  }
  ov.innerHTML = `<div class="modal docs-modal"><h2>Docs</h2>
    <input class="docs-q" placeholder="Search docs" autocomplete="off">
    <div class="docs-rows"></div>
    <div class="modal-actions"><button class="ghost" data-dl="folder">Show folder in Finder</button><button class="primary" data-dl="close">Done</button></div></div>`;
  ov.hidden = false;
  const q = ov.querySelector('.docs-q'), rows = ov.querySelector('.docs-rows');
  const paint = () => {
    const s = q.value.trim().toLowerCase();
    const hits = DOCS.list.filter((d) => !s || `${d.title} ${d.meeting} ${d.from}`.toLowerCase().includes(s));
    rows.innerHTML = hits.map((d) => `<button class="hd-row" data-id="${dEsc(d.id)}"><span class="hd-ico">▤</span><span class="hd-body"><span class="hd-title">${dEsc(d.title)}</span><span class="hd-sub">${d.meeting ? `For ${dEsc(d.meeting)} · ` : ''}${d.from ? `${dEsc(d.from)} · ` : ''}${ago(d.updated)}</span></span></button>`).join('')
      || '<p class="cal-small">No docs yet. Ask Grok Bot (or Cursor, or Claude) to “save it to Desk” and it appears here.</p>';
  };
  paint();
  q.oninput = paint;
  q.focus();
  q.onkeydown = (e) => { if (e.key === 'Enter') rows.querySelector('[data-id]')?.click(); if (e.key === 'Escape') ov.hidden = true; };
  ov.onclick = (e) => {
    const r = e.target.closest('[data-id]');
    if (r) { ov.hidden = true; openDoc(r.dataset.id, { split: e.shiftKey }); }
    if (e.target.closest('[data-dl="folder"]')) window.desk.docs.reveal('');
    if (e.target.closest('[data-dl="close"]')) ov.hidden = true;
  };
}

// For the ⌘K palette.
function docPaletteRows(q) {
  if (!q) return [];
  return DOCS.list.map((d) => ({ d, s: fuzzy(q, d.title) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 4)
    .map(({ d }) => ({ sec: 'Docs', html: `<span class="glyph">▤</span><span class="p-label">${highlight(q, d.title)}</span><span class="p-sub">${dEsc(d.from || 'Doc')}</span>`, run: (sh) => openDoc(d.id, { split: sh }) }));
}

// Runs once app.js has loaded (it's after this file).
document.addEventListener('DOMContentLoaded', refreshDocs);
