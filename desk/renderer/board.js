// Desk: the Home board. The space either side of the Home column is a board you
// can paste or drop things on: notes, pictures, links and files. Drag to move,
// drag the corner to resize, double-click empty space for a new note.
'use strict';

const BOARD_STORE = 'desk.board.v1';
const BOARD = { items: JSON.parse(localStorage.getItem(BOARD_STORE) || '[]'), pointer: null, sel: null, undo: [] };
const NOTE_COLOURS = { yellow: '#f5d76e', blue: '#8fb8ff', green: '#8ee0a8', pink: '#f6a6c8', grey: '#3a3a3a' };
const bEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const boardHome = document.getElementById('home');
const boardInner = boardHome.querySelector('.home-inner');
const boardLayer = document.createElement('div');
boardLayer.id = 'board';
boardLayer.className = 'board';
boardHome.prepend(boardLayer);

const saveBoard = () => localStorage.setItem(BOARD_STORE, JSON.stringify(BOARD.items));
const boardCx = () => boardLayer.clientWidth / 2;
const topZ = () => BOARD.items.reduce((z, i) => Math.max(z, i.z || 0), 0) + 1;
const fileFromHref = (href) => { try { return decodeURIComponent(new URL(href).pathname); } catch { return ''; } };

// ---------- Drawing ----------
function itemHTML(it) {
  const del = '<button class="bd-del" data-bd="del" title="Remove">×</button><i class="bd-size" data-bd="size"></i>';
  if (it.type === 'note') {
    const c = NOTE_COLOURS[it.color || 'yellow'];
    return `<div class="bd-note${it.color === 'grey' ? ' dark' : ''}" style="background:${c}"><div class="bd-text">${bEsc(it.text)}</div></div>${del}`;
  }
  if (it.type === 'image') return `<img src="${bEsc(it.src)}" draggable="false" alt="">${del}`;
  if (it.type === 'link') {
    const label = typeof linkLabel === 'function' ? linkLabel(it.url) : it.url;
    return `<div class="bd-card"><span class="bd-ico">↗</span><span class="bd-card-body"><b>${bEsc(it.title || label)}</b><small>${bEsc(it.url.replace(/^https?:\/\/(www\.)?/, ''))}</small></span></div>${del}`;
  }
  if (it.type === 'file') return `<div class="bd-card"><span class="bd-ico">📄</span><span class="bd-card-body"><b>${bEsc(it.name)}</b><small>${bEsc(it.path)}</small></span></div>${del}`;
  return '';
}
function placeEl(el, it) {
  // Always inside the window, however narrow it gets.
  el.style.left = Math.max(0, Math.min(boardLayer.clientWidth - Math.min(it.w, boardLayer.clientWidth), boardCx() + it.x)) + 'px';
  el.style.top = it.y + 'px';
  el.style.width = it.w + 'px';
  el.style.zIndex = it.z || 1;
}
function paintBoard() {
  const cx = boardCx(), side = cx - boardInner.offsetWidth / 2;
  boardLayer.innerHTML = BOARD.items.map((it) => `<div class="bd-item bd-t-${it.type}${BOARD.sel === it.id ? ' sel' : ''}" data-id="${it.id}">${itemHTML(it)}</div>`).join('')
    + (BOARD.items.length || side < 180 ? '' : `<div class="bd-hint" style="left:${Math.max(20, side / 2 - 110)}px">Your board<br><span>Paste (⌘V) or drop anything here.<br>Double-click for a note.</span></div>`);
  for (const el of boardLayer.querySelectorAll('.bd-item')) placeEl(el, BOARD.items.find((i) => i.id === el.dataset.id));
  sizeBoard();
}
function sizeBoard() {
  const bottom = BOARD.items.reduce((m, i) => {
    const el = boardLayer.querySelector(`[data-id="${i.id}"]`);
    return Math.max(m, i.y + (el ? el.offsetHeight : 200));
  }, 0);
  boardLayer.style.height = Math.max(boardHome.clientHeight, boardInner.offsetTop + boardInner.offsetHeight, bottom + 60) + 'px';
}
addEventListener('resize', paintBoard);
new ResizeObserver(() => sizeBoard()).observe(boardInner);

// ---------- Adding things ----------
// Where a new thing goes: where the pointer is if it's over the board, else
// the next spot down the left-hand side.
function dropPoint(w) {
  const p = BOARD.pointer;
  if (p && Date.now() - p.t < 60e3) return { x: p.x - boardCx() - w / 2, y: Math.max(10, p.y - 20) };
  const cx = boardCx(), left = -boardInner.offsetWidth / 2 - 30 - w;
  const n = BOARD.items.length;
  return { x: Math.max(left, 16 - cx), y: boardHome.scrollTop + 60 + (n % 8) * 36 };
}
function addBoardItem(it, at) {
  // Fit the space beside the Home column where there's room for it.
  const room = boardCx() - boardInner.offsetWidth / 2 - 32;
  const w = Math.max(140, Math.min(it.w || 220, room));
  it = { ...it, w };
  const p = at || dropPoint(w);
  // Keep new things out from under the Home column, on whichever side they landed.
  const half = boardInner.offsetWidth / 2 + 16;
  if (p.x + w / 2 > 0 && p.x < half) p.x = half;
  else if (p.x + w / 2 <= 0 && p.x + w > -half) p.x = -half - w;
  p.x = Math.max(8 - boardCx(), Math.min(boardCx() - w - 8, p.x));
  const item = { id: Math.random().toString(36).slice(2, 10), x: Math.round(p.x), y: Math.round(p.y), w, z: topZ(), ...it };
  BOARD.items.push(item);
  BOARD.sel = item.id;
  saveBoard(); paintBoard();
  return item;
}
const isUrl = (s) => /^https?:\/\/\S+$/i.test(s.trim());
function addText(text, at) {
  text = String(text || '').trim();
  if (!text) return;
  if (isUrl(text)) addBoardItem({ type: 'link', url: text, w: 250 }, at);
  else addBoardItem({ type: 'note', text, color: 'yellow', w: 210 }, at);
}
async function addImageFile(file, at) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  const src = await window.desk.board.saveImage(bytes, ext);
  const size = await new Promise((res) => { const im = new Image(); im.onload = () => res(im.naturalWidth); im.onerror = () => res(300); im.src = src; });
  // Retina screenshots come in at twice their on-screen size.
  addBoardItem({ type: 'image', src, w: Math.min(340, Math.round(size / (devicePixelRatio || 1))) || 300 }, at);
}
function addFiles(files, at) {
  let i = 0;
  for (const f of files) {
    const p = at ? { x: at.x + i * 24, y: at.y + i * 24 } : undefined;
    i++;
    if (/^image\/(png|jpe?g|gif|webp)$/.test(f.type)) addImageFile(f, p).catch((e) => toast(e.message || 'Could not add that picture'));
    else {
      const path = window.desk.board.pathFor(f);
      if (path) addBoardItem({ type: 'file', path, name: f.name, w: 240 }, p);
    }
  }
}

const homeShowing = () => !boardHome.hidden && !document.querySelector('.todo.open')
  && document.getElementById('palette')?.hidden !== false && document.getElementById('modal')?.hidden !== false;
const typingIn = (el) => el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName));

document.addEventListener('paste', (e) => {
  if (!homeShowing() || typingIn(document.activeElement)) return;
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); addFiles(files); return; }
  const text = e.clipboardData?.getData('text/plain');
  if (text) { e.preventDefault(); addText(text); }
});

// ---------- Pointer: track position, select, move, resize ----------
boardHome.addEventListener('pointermove', (e) => {
  const overBoard = !e.target.closest('.home-inner');
  if (overBoard) {
    const r = boardLayer.getBoundingClientRect();
    BOARD.pointer = { x: e.clientX - r.left, y: e.clientY - r.top, t: Date.now() };
  } else BOARD.pointer = null;
});
boardLayer.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const el = e.target.closest('.bd-item');
  if (!el) { BOARD.sel = null; boardLayer.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel')); return; }
  const it = BOARD.items.find((i) => i.id === el.dataset.id);
  if (!it || e.target.closest('[data-bd="del"]') || e.target.isContentEditable) return;
  e.preventDefault();
  BOARD.sel = it.id;
  boardLayer.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'));
  el.classList.add('sel');
  it.z = topZ(); el.style.zIndex = it.z;
  const resizing = e.target.dataset.bd === 'size';
  const start = { x: e.clientX, y: e.clientY, ix: it.x, iy: it.y, w: it.w };
  let moved = false;
  const onMove = (m) => {
    const dx = m.clientX - start.x, dy = m.clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true;
    if (resizing) it.w = Math.max(it.type === 'image' ? 60 : 140, Math.round(start.w + dx));
    else { it.x = start.ix + dx; it.y = Math.max(0, start.iy + dy); }
    placeEl(el, it);
  };
  const onUp = () => {
    removeEventListener('pointermove', onMove, true);
    removeEventListener('pointerup', onUp, true);
    if (moved) { saveBoard(); sizeBoard(); return; }
    if (it.type === 'link') openUrl(it.url, {});
    if (it.type === 'file') window.desk.board.openPath(it.path).then((err) => err && toast(err));
  };
  addEventListener('pointermove', onMove, true);
  addEventListener('pointerup', onUp, true);
});
boardLayer.addEventListener('click', (e) => {
  if (e.target.dataset.bd !== 'del') return;
  removeBoardItem(e.target.closest('.bd-item').dataset.id);
});
boardLayer.addEventListener('dblclick', (e) => {
  const el = e.target.closest('.bd-item');
  if (!el) {
    if (e.target !== boardLayer) return;
    const r = boardLayer.getBoundingClientRect();
    const it = addBoardItem({ type: 'note', text: '', color: 'yellow', w: 210 }, { x: e.clientX - r.left - boardCx() - 20, y: e.clientY - r.top - 20 });
    editNote(it);
    return;
  }
  const it = BOARD.items.find((i) => i.id === el.dataset.id);
  if (it?.type === 'note') editNote(it);
  if (it?.type === 'image') showPicture(it.src);
});

function editNote(it) {
  const el = boardLayer.querySelector(`[data-id="${it.id}"] .bd-text`);
  if (!el) return;
  el.contentEditable = 'plaintext-only';
  el.focus();
  document.getSelection().selectAllChildren(el);
  document.getSelection().collapseToEnd();
  const finish = () => {
    el.contentEditable = 'false';
    it.text = el.innerText.trim();
    if (!it.text) { BOARD.items = BOARD.items.filter((i) => i !== it); paintBoard(); }
    saveBoard(); sizeBoard();
  };
  el.onblur = finish;
  el.onkeydown = (k) => { if (k.key === 'Escape' || (k.key === 'Enter' && k.metaKey)) { k.preventDefault(); k.stopPropagation(); el.blur(); } };
}

function removeBoardItem(id) {
  const it = BOARD.items.find((i) => i.id === id);
  if (!it) return;
  BOARD.items = BOARD.items.filter((i) => i !== it);
  BOARD.undo.push(it);
  // Pictures stay on disk while they can still be brought back with ⌘Z.
  while (BOARD.undo.length > 20) { const old = BOARD.undo.shift(); if (old.type === 'image') window.desk.board.deleteFile(old.src); }
  saveBoard(); paintBoard();
  toast('Removed from board. ⌘Z brings it back.');
}
document.addEventListener('keydown', (e) => {
  if (!homeShowing() || typingIn(document.activeElement)) return;
  if (e.metaKey && e.key.toLowerCase() === 'z' && BOARD.undo.length) {
    e.preventDefault();
    BOARD.items.push(BOARD.undo.pop()); saveBoard(); paintBoard();
  }
  if ((e.key === 'Backspace' || e.key === 'Delete') && BOARD.sel) { e.preventDefault(); removeBoardItem(BOARD.sel); BOARD.sel = null; }
});

// ---------- Right-click ----------
boardLayer.addEventListener('contextmenu', (e) => {
  const el = e.target.closest('.bd-item');
  if (!el) return;
  e.preventDefault();
  const it = BOARD.items.find((i) => i.id === el.dataset.id);
  const set = (k, v) => () => { it[k] = v; saveBoard(); paintBoard(); };
  const entries = [];
  if (it.type === 'note') {
    entries.push(['Edit', () => editNote(it)]);
    for (const c of Object.keys(NOTE_COLOURS)) if (c !== (it.color || 'yellow')) entries.push([`Make it ${c}`, set('color', c)]);
    entries.push(['Add to to-do', () => { addTodo(it.text.replace(/\s+/g, ' '), {}); toast('Added to your to-do list'); }]);
    entries.push(['Copy text', () => navigator.clipboard.writeText(it.text)]);
  }
  if (it.type === 'link') entries.push(['Open', () => openUrl(it.url, {})], ['Open in browser', () => openExternal(it.url)], ['Copy link', () => navigator.clipboard.writeText(it.url)], ['Add to to-do', () => { addTodo(it.url, {}); toast('Added to your to-do list'); }]);
  if (it.type === 'image') entries.push(['View full size', () => showPicture(it.src)], ['Show in Finder', () => window.desk.board.reveal(fileFromHref(it.src))]);
  if (it.type === 'file') entries.push(['Open', () => window.desk.board.openPath(it.path)], ['Show in Finder', () => window.desk.board.reveal(it.path)]);
  entries.push('-', ['Remove', () => removeBoardItem(it.id)]);
  const ctx = document.getElementById('ctx');
  ctx.innerHTML = entries.map((x, i) => (x === '-' ? '<hr>' : `<button data-i="${i}">${bEsc(x[0])}</button>`)).join('');
  ctx.hidden = false;
  ctx.style.left = Math.min(e.clientX, innerWidth - 210) + 'px';
  ctx.style.top = Math.min(e.clientY, innerHeight - ctx.offsetHeight - 10) + 'px';
  ctx.onclick = (c) => { const b = c.target.closest('button'); if (b) { ctx.hidden = true; entries[+b.dataset.i][1](); } };
});

// ---------- Drop from Finder, a browser or another app ----------
boardLayer.addEventListener('dragover', (e) => { e.preventDefault(); boardLayer.classList.add('drop'); });
boardLayer.addEventListener('dragleave', (e) => { if (e.target === boardLayer) boardLayer.classList.remove('drop'); });
boardLayer.addEventListener('drop', (e) => {
  e.preventDefault();
  boardLayer.classList.remove('drop');
  const r = boardLayer.getBoundingClientRect();
  const at = { x: e.clientX - r.left - boardCx() - 100, y: e.clientY - r.top - 20 };
  const files = [...(e.dataTransfer?.files || [])];
  if (files.length) return addFiles(files, at);
  const url = (e.dataTransfer.getData('text/uri-list') || '').split('\n').find((l) => /^https?:/.test(l));
  addText(url || e.dataTransfer.getData('text/plain'), at);
});

// ---------- Full-size picture ----------
function showPicture(src) {
  const o = document.createElement('div');
  o.className = 'bd-view';
  o.innerHTML = `<img src="${bEsc(src)}" alt="">`;
  o.onclick = () => o.remove();
  document.addEventListener('keydown', function esc(k) { if (k.key === 'Escape') { o.remove(); document.removeEventListener('keydown', esc); } });
  document.body.appendChild(o);
}

// Repaint when Home comes back into view (its width may have changed meanwhile).
new MutationObserver(() => { if (!boardHome.hidden) paintBoard(); }).observe(boardHome, { attributes: true, attributeFilter: ['hidden'] });
setTimeout(paintBoard, 0);
