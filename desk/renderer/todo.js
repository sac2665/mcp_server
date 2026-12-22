// Desk: to-do list. Slides in from the right with ⌘J, over whatever you're doing.
'use strict';

const TODO_STORE = 'desk.todo.v1';
const TODO = { items: JSON.parse(localStorage.getItem(TODO_STORE) || '[]'), showDone: false, showAll: false, showLater: false, sel: null, nowId: null, prepId: null };
startGame(TODO.items);
const tEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function saveTodos() {
  localStorage.setItem(TODO_STORE, JSON.stringify(TODO.items)); paintTodoCount(); paintHomeTodos();
  if (typeof paintCalendar === 'function') { paintCalendar(); paintNextUp(); }
}
const openTodos = () => TODO.items.filter((t) => !t.done);
// Long links in a to-do show as a short chip ("Outlook email ↗") instead of the whole address.
const URL_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;
function linkLabel(url) {
  try {
    const u = new URL(url), h = u.hostname.replace(/^www\./, '');
    if (/outlook\.(office365|office|live)\.com$/.test(h)) return 'Outlook email';
    if (/mail\.google\.com$/.test(h)) return 'Gmail';
    if (/notion\.(so|com)$/.test(h)) return 'Notion';
    if (/docs\.google\.com$/.test(h)) return 'Google Doc';
    if (/(^|\.)github\.com$/.test(h)) return 'GitHub';
    return h.replace(/^app\./, '');
  } catch { return 'link'; }
}
function todoTextHTML(text) {
  let out = '', last = 0;
  for (const m of String(text).matchAll(URL_RE)) {
    out += tEsc(text.slice(last, m.index)) + `<a class="todo-url" data-url="${tEsc(m[0])}" title="${tEsc(m[0])}">${tEsc(linkLabel(m[0]))} ↗</a>`;
    last = m.index + m[0].length;
  }
  return out + tEsc(text.slice(last));
}
const todoPlain = (text) => String(text).replace(URL_RE, (u) => linkLabel(u));
document.addEventListener('click', (e) => {
  const a = e.target.closest('.todo-url');
  if (!a) return;
  e.preventDefault(); e.stopPropagation();
  openUrl(a.dataset.url, {});
}, true);
// Where a to-do came from (the page or app you added it from); click to go back there.
function srcHTML(t, attr) {
  if (!t.source) return '';
  let label = t.source.title || '';
  try { if (!label && t.source.url) label = new URL(t.source.url).hostname.replace(/^www\./, ''); } catch {}
  label = label.replace(/ [-|–] [^-|–]*$/, '');
  return t.source.url && /^https?:/.test(t.source.url)
    ? `<a class="todo-src" ${attr}="src" title="${tEsc(t.source.url)}">↗ ${tEsc(label)}</a>`
    : `<span class="todo-src">from ${tEsc(label)}</span>`;
}

// Outlook links open in the Desk mail app that's signed in to that account.
function openSource(src) { openUrl(src.url, {}, src.profile || undefined); }

// ---------- Times ----------
// "Call Priya tomorrow at 10am for 5 min" → text "Call Priya", tomorrow 10:00, 5 minutes.
const WD_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
function parseWhen(input) {
  let text = ` ${input} `, at = null, mins = null;
  const dur = text.match(/\s(?:for\s+)?(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b|\sfor\s+(\d{1,3})\s*(m|h)\b/i);
  if (dur) {
    const n = +(dur[1] || dur[3]), u = (dur[2] || dur[4]).toLowerCase();
    mins = u.startsWith('h') ? n * 60 : n;
    text = text.replace(dur[0], ' ');
  }
  const tm = text.match(/\s(?:at|@)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?(?=[\s,.]|$)/i);
  if (tm) {
    let h = +tm[1]; const m = +(tm[2] || 0), ap = (tm[3] || '').toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    if (!ap && !tm[2] && h >= 1 && h <= 7) h += 12;              // "at 3" means the afternoon
    if (h < 24 && m < 60) {
      text = text.replace(tm[0], ' ');
      const d = new Date(); d.setSeconds(0, 0);
      const day = text.match(/\s(?:on\s+)?(today|tonight|tomorrow|(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?)(?=[\s,.]|$)/i);
      if (day) {
        const w = day[1].toLowerCase();
        text = text.replace(day[0], ' ');
        if (w === 'tomorrow') d.setDate(d.getDate() + 1);
        else if (!/^to/.test(w)) { const i = WD_NAMES.findIndex((n) => n.startsWith(w.slice(0, 3))); d.setDate(d.getDate() + (((i - d.getDay()) + 7) % 7 || 7)); }
      }
      d.setHours(h, m);
      if (!day && d < new Date()) d.setDate(d.getDate() + 1);   // a time that's passed today means tomorrow
      at = +d;
    }
  }
  text = text.replace(/\s+/g, ' ').trim().replace(/[,\s]+$/, '');
  let on = null;
  const end = dayAtEnd(text);
  if (end) {
    text = end.text;
    if (at) { const t = { at }; setTodoDay(t, end.key); at = t.at; } else on = end.key;
  }
  return { text: text || input.trim(), at, mins, on };
}
function todoWhenText(t, short = false) {
  if (!t.at && t.on) return isLater(t) ? dayLabel(t.on) : '';
  if (!t.at) return t.mins ? `${t.mins} min` : '';
  const d = new Date(t.at), now = new Date();
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 864e5);
  const day = days === 0 ? (short ? '' : 'Today ') : days === 1 ? 'Tomorrow ' : days > 1 && days < 7 ? d.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ';
  return `${day}${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · ${t.mins || 15} min`;
}
const todoWhenHTML = (t, attr) => todoWhenText(t)
  ? `<button class="todo-when${t.at && t.at < Date.now() && !t.done ? ' late' : ''}" ${attr}="when" title="Change the day or time">◷ ${tEsc(todoWhenText(t))}</button>` : '';

// Timed to-dos as calendar entries (used by calendar.js).
const TODO_FEED = { id: 'todo', name: 'To-do', color: '#f5a524' };
function todoEvents(from, to) {
  return openTodos().filter((t) => t.at && t.at < +to && t.at + (t.mins || 15) * 60e3 > +from).map((t) => ({
    uid: 'todo-' + t.id, todoId: t.id, title: todoPlain(t.text), start: new Date(t.at), end: new Date(t.at + (t.mins || 15) * 60e3),
    allDay: false, location: '', description: '', feeds: ['todo'],
  })).concat(openTodos().filter((t) => !t.at && t.on).map((t) => {
    const start = keyDate(t.on), end = new Date(start); end.setDate(end.getDate() + 1);
    return { uid: 'todo-' + t.id, todoId: t.id, title: todoPlain(t.text), start, end, allDay: true, location: '', description: '', feeds: ['todo'] };
  }).filter((e) => e.start < to && e.end > from));
}

function addTodo(text, { top = false, source = null, at = null, mins = null, on = null, parse = false } = {}) {
  text = text.trim();
  if (!text) return;
  if (parse) ({ text, at, mins, on } = { ...parseWhen(text), ...(at ? { at } : {}), ...(mins ? { mins } : {}), ...(on ? { on } : {}) });
  const t = { id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text, done: false, created: Date.now() };
  if (at) t.at = +at; else if (on) t.on = on;
  if (mins) t.mins = Math.max(1, Math.min(600, Math.round(+mins)));
  if (source && (source.url || source.title)) t.source = { url: source.url || '', title: (source.title || '').slice(0, 80), ...(source.profile ? { profile: source.profile } : {}) };
  top ? TODO.items.unshift(t) : TODO.items.push(t);
  saveTodos(); paintTodos();
  if (parse && isLater(t)) toast(`Added for ${dayLabel(todoDay(t))}`);
}

// ---------- Drawer ----------
const drawer = document.createElement('aside');
drawer.id = 'todo';
drawer.className = 'todo';
drawer.innerHTML = `
  <div class="todo-head"><h3>To-do</h3><span class="todo-sub"></span><button class="pbtn" data-t="close" title="Close (⌘J)">×</button></div>
  <form class="todo-add"><input placeholder="Add a to-do and press Enter" autocomplete="off" spellcheck="true"></form>
  <div class="todo-scroll">
    <div class="todo-score"></div>
    <div class="todo-now"></div>
    <div class="todo-suggest" id="todo-suggest"></div>
    <div class="todo-list"></div>
  </div>
  <div class="todo-foot"></div>`;
document.body.appendChild(drawer);
const todoInput = drawer.querySelector('.todo-add input');

function toggleTodo(force) {
  const open = force ?? !drawer.classList.contains('open');
  drawer.classList.toggle('open', open);
  if (open) { paintTodos(); setTimeout(() => todoInput.focus(), 60); }
  else if (typeof focusView === 'function') focusView();
}

function paintTodos() {
  const open = currentTodos(), later = laterTodos(), done = TODO.items.filter((t) => t.done), sel = TODO.sel;
  drawer.classList.toggle('selecting', !!sel);
  drawer.querySelector('.todo-sub').textContent = [open.length && `${open.length} to do`, later.length && `${later.length} later`].filter(Boolean).join(' · ');
  const row = (t) => `
    <div class="todo-row${t.done ? ' done' : ''}${sel?.has(t.id) ? ' sel' : ''}" data-id="${t.id}" draggable="${!t.done && !sel}">
      ${t.done || sel ? '' : '<span class="todo-grip" title="Drag to move">⠿</span>'}
      <button class="todo-check" data-t="check" title="${t.done ? 'Mark as not done' : sel ? 'Pick' : 'Done'}">${t.done || sel?.has(t.id) ? '✓' : ''}</button>
      ${t.done ? '' : `<span class="todo-ico">${todoIcon(t)}</span>`}
      <div class="todo-body"><div class="todo-text" data-t="edit">${todoTextHTML(t.text)}</div>${t.at || !isLater(t) ? todoWhenHTML(t, 'data-t') : ''}${srcHTML(t, 'data-t')}${t.done ? '' : prepHTML(t, 'data-t')}</div>
      ${t.done ? '' : '<button class="todo-del todo-up" data-t="up" title="Do this one now">↑</button>'}
      ${t.done ? '' : '<button class="todo-del todo-clock" data-t="when" title="Give it a day or time">◷</button><button class="todo-del todo-prep" data-t="prep" title="Add prep steps or files">+</button>'}
      <button class="todo-del" data-t="del" title="Delete">×</button>
    </div>${t.done || sel ? '' : prepBoxHTML(t)}`;
  const now = sel ? null : pickNow(open), rest = open.filter((t) => t !== now), shown = TODO.showAll || sel ? rest : rest.slice(0, 6);
  drawer.querySelector('.todo-score').innerHTML = scoreHTML('data-t');
  drawer.querySelector('.todo-now').innerHTML = sel
    ? `<div class="todo-when-edit sel-bar"><div class="sel-head"><strong>${sel.size ? `${sel.size} picked` : 'Pick the ones to move'}</strong><button class="todo-link" data-t="sel-all">${open.length && open.every((t) => sel.has(t.id)) ? 'Pick none' : 'Pick all'}</button></div>${dayBoxHTML()}</div>`
    : nowHTML(now, 'data-t', open);
  drawer.querySelector('.todo-list').innerHTML = open.length || later.length
    ? (rest.length ? `<div class="todo-then">${sel ? 'To do' : 'After that'}${sel ? '' : '<button class="todo-link" data-t="select">Move several</button>'}</div>` : '') + shown.map(row).join('')
      + (rest.length > 6 && !sel ? `<button class="todo-link todo-more" data-t="more">${TODO.showAll ? 'Show fewer' : `Show ${rest.length - 6} more`}</button>` : '')
      + (later.length ? `<button class="later-head" data-t="later">${TODO.showLater || sel ? '▾' : '▸'} Later <span>${later.length}</span><em>${TODO.showLater || sel ? '' : `next is ${dayLabel(todoDay(later[0]))}`}</em></button>` : '')
      + (TODO.showLater || sel ? later.map((t, i) => (i && todoDay(later[i - 1]) === todoDay(t) ? '' : `<div class="todo-then">${dayLabel(todoDay(t))}</div>`) + row(t)).join('') : '')
    : '<div class="todo-empty">Nothing on the list.<br>Type above, or press ⌘K and type “todo …” from anywhere.<br>Add a day like “Call Priya on 5 Jan”, or a time like “at 3pm for 5 min”.</div>';
  drawer.querySelector('.todo-foot').innerHTML = done.length ? `
    <button class="todo-link" data-t="showdone">${TODO.showDone ? 'Hide' : 'Show'} ${done.length} done</button>
    ${TODO.showDone ? `<button class="todo-link" data-t="clear">Clear done</button>` : ''}
    <button class="todo-link" data-t="sound">Sound ${GAME.sound ? 'on' : 'off'}</button>
    ${TODO.showDone ? `<div class="todo-donelist">${done.slice().reverse().map(row).join('')}</div>` : ''}` : '';
}

drawer.querySelector('.todo-add').addEventListener('submit', (e) => {
  e.preventDefault();
  addTodo(todoInput.value, { parse: true });
  todoInput.value = '';
});
todoInput.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); toggleTodo(false); } });

drawer.addEventListener('click', (e) => {
  const act = e.target.closest('[data-t]')?.dataset.t;
  const id = e.target.closest('.todo-row, .prep-box')?.dataset.id;
  const t = TODO.items.find((x) => x.id === id);
  if (act === 'close') toggleTodo(false);
  if (/^when-/.test(act || '')) { dayAction(act, e.target); return; }
  if (act === 'select') { TODO.sel = new Set(); paintTodos(); drawer.querySelector('.todo-scroll').scrollTop = 0; return; }
  if (act === 'sel-all') { const all = currentTodos(); TODO.sel = new Set(all.every((x) => TODO.sel.has(x.id)) ? [] : all.map((x) => x.id)); paintTodos(); return; }
  if (TODO.sel && t && !t.done) { TODO.sel.has(id) ? TODO.sel.delete(id) : TODO.sel.add(id); paintTodos(); return; }
  if (t && /^(prep|step|file)/.test(act || '')) { prepAction(act, t, e.target); return; }
  if (act === 'later') { TODO.showLater = !TODO.showLater; paintTodos(); return; }
  if (act === 'when' && t) { editWhen(e.target.closest('.todo-row'), t); return; }
  if (act === 'when-save' || act === 'when-clear') {
    const box = e.target.closest('.todo-when-edit'), tt = TODO.items.find((x) => x.id === box.dataset.id);
    if (tt && act === 'when-clear') { delete tt.at; delete tt.mins; }
    if (tt && act === 'when-save') {
      const d = box.querySelector('[name=d]').value, h = box.querySelector('[name=h]').value;
      if (!d || !h) { toast('Pick a day and a time'); return; }
      tt.at = +new Date(`${d}T${h}`); tt.mins = +box.querySelector('[name=m]').value; delete tt.notified;
    }
    saveTodos(); paintTodos(); return;
  }
  if (act === 'when-cancel') { paintTodos(); return; }
  if (act === 'src' && t?.source?.url) openSource(t.source);
  if (act === 'check' && t) {
    if (!t.done) finishTodo(t, e.target.closest('[data-t]'));
    else if (!e.target.closest('.ticking')) { t.done = false; delete t.doneAt; recordUndone(t); saveTodos(); paintTodos(); }
  }
  if (act === 'skip' && t) { GAME.skip[t.id] = dayKey(); gameSave(); paintTodos(); paintHomeTodos(); }
  if (act === 'unskip') { GAME.skip = {}; gameSave(); paintTodos(); paintHomeTodos(); }
  if (act === 'up' && t) { doNow(t); }
  if (act === 'more') { TODO.showAll = !TODO.showAll; paintTodos(); }
  if (act === 'goal') { cycleGoal(); paintTodos(); paintHomeTodos(); }
  if (act === 'sound') { GAME.sound = !GAME.sound; gameSave(); paintTodos(); chime(); }
  if (act === 'del' && t) { TODO.items = TODO.items.filter((x) => x !== t); saveTodos(); paintTodos(); }
  if (act === 'showdone') { TODO.showDone = !TODO.showDone; paintTodos(); }
  if (act === 'clear') { TODO.items = openTodos(); saveTodos(); paintTodos(); }
  if (act === 'edit' && t && !t.done) editTodo(e.target.closest('.todo-text'), t);
});

// Put one at the top and make it the one to do now.
function doNow(t) {
  TODO.items = [t, ...TODO.items.filter((x) => x !== t)];
  if (isLater(t)) { delete t.on; if (t.at) setTodoDay(t, dayKey()); }
  delete GAME.skip[t.id]; TODO.nowId = t.id; gameSave(); saveTodos(); paintTodos();
  drawer.querySelector('.todo-scroll').scrollTop = 0;
}

// A nudge when a timed to-do is due.
setInterval(() => {
  const now = Date.now();
  for (const t of openTodos()) {
    if (!t.at || t.notified === t.at || t.at > now || now - t.at > 10 * 60e3) continue;
    t.notified = t.at; saveTodos();
    try { new Notification('To-do', { body: `${todoPlain(t.text)} (${t.mins || 15} min)`, silent: false }); } catch {}
    if (typeof toast === 'function') toast(`Now: ${todoPlain(t.text)}`);
  }
}, 20e3);

function editTodo(el, t) {
  if (el.isContentEditable) return;
  el.textContent = t.text;              // edit the full text, links included
  el.contentEditable = 'plaintext-only';
  el.focus();
  document.getSelection().selectAllChildren(el);
  document.getSelection().collapseToEnd();
  const finish = (save) => {
    el.contentEditable = 'false';
    const text = el.textContent.trim();
    if (save && text) t.text = text;
    if (save && !text) TODO.items = TODO.items.filter((x) => x !== t);
    saveTodos(); paintTodos();
  };
  el.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); el.onblur = null; finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); el.onblur = null; finish(false); }
  };
  el.onblur = () => finish(true);
}

// ---------- Sidebar count and Home ----------
function paintTodoCount() {
  const b = document.getElementById('todo-count');
  const open = currentTodos();
  if (b) { const n = open.length; b.textContent = n || ''; b.hidden = !n; }
  const sub = document.getElementById('todo-sub');
  const now = pickNow(open);
  if (sub) sub.textContent = now ? todoPlain(now.text) : laterTodos().length ? 'Nothing for today' : 'Nothing on the list';
}
function paintHomeTodos() {
  const box = document.getElementById('home-todo');
  if (!box) return;
  const open = currentTodos(), later = laterTodos(), now = pickNow(open), rest = open.filter((t) => t !== now);
  box.dataset.for = `${dayKey()} ${now?.id}`;
  box.innerHTML = `
    <div class="ht-head"><h4>To-do</h4><button class="todo-link" data-ht="open">${open.length > 4 ? `All ${open.length}` : 'Open list'} <kbd>⌘J</kbd></button></div>
    ${scoreHTML('data-ht')}${nowHTML(now, 'data-ht', open)}
    ${rest.slice(0, 3).map((t) => `<div class="ht-row" data-id="${t.id}" draggable="true"><button class="todo-check" data-ht="check"></button><span class="todo-ico">${todoIcon(t)}</span><span class="ht-body"><span class="ht-text">${todoTextHTML(t.text)}</span>${t.at ? `<span class="todo-when">◷ ${tEsc(todoWhenText(t))}</span>` : ''}${srcHTML(t, 'data-ht')}${prepHTML(t, 'data-ht')}</span><button class="todo-del" data-ht="when" title="Give it a day or time">◷</button></div>`).join('')}
    ${later.length ? `<button class="todo-link ht-later" data-ht="later">${later.length} for later · next is ${dayLabel(todoDay(later[0]))}</button>` : ''}
    <form class="ht-add"><input placeholder="+ Add a to-do" autocomplete="off"></form>`;
}
document.addEventListener('click', (e) => {
  const act = e.target.closest('#home-todo [data-ht]')?.dataset.ht;
  if (act === 'open') toggleTodo(true);
  if (/^(prep|step|file)/.test(act || '')) { const t = TODO.items.find((x) => x.id === e.target.closest('.ht-row')?.dataset.id); if (t) prepAction(act, t, e.target); }
  if (act === 'later') { TODO.showLater = true; toggleTodo(true); }
  if (act === 'when') openWhen(TODO.items.find((x) => x.id === e.target.closest('.ht-row')?.dataset.id));
  if (act === 'src') {
    const t = TODO.items.find((x) => x.id === e.target.closest('.ht-row')?.dataset.id);
    if (t?.source?.url) openSource(t.source);
  }
  if (act === 'check') {
    const t = TODO.items.find((x) => x.id === e.target.closest('.ht-row').dataset.id);
    if (t) finishTodo(t, e.target.closest('[data-ht]'));
  }
  if (act === 'skip') { GAME.skip[e.target.closest('.ht-row').dataset.id] = dayKey(); gameSave(); paintHomeTodos(); paintTodos(); }
  if (act === 'unskip') { GAME.skip = {}; gameSave(); paintHomeTodos(); paintTodos(); }
  if (act === 'goal') { cycleGoal(); paintHomeTodos(); paintTodos(); }
});
document.addEventListener('submit', (e) => {
  if (!e.target.closest('#home-todo .ht-add')) return;
  e.preventDefault();
  const input = e.target.querySelector('input');
  addTodo(input.value, { parse: true });
  paintHomeTodos();
  document.querySelector('#home-todo .ht-add input')?.focus();
});

document.addEventListener('DOMContentLoaded', () => { paintTodoCount(); paintHomeTodos(); });   // once every script is in
// A new day, or something falling due, changes what Home should show.
setInterval(() => {
  const box = document.getElementById('home-todo'), input = box?.querySelector('.ht-add input');
  if (!box || input?.value || document.activeElement === input) return;
  if (box.dataset.for !== `${dayKey()} ${pickNow(currentTodos())?.id}`) { paintHomeTodos(); paintTodoCount(); }
}, 30e3);

// Used by Desk's MCP tools (mcp/handler.js), so assistants such as Grok Bot can manage the list.
const DATE_ONLY = /^\d{4}-\d\d-\d\d$/;
function deskTodoApi(op, a = {}) {
  if (op === 'add') {
    const at = a.start ? Date.parse(a.start) : NaN;
    const on = DATE_ONLY.test(a.start || '') ? a.start : null;
    addTodo(a.text, { top: !!a.top, source: { title: a.from || 'your assistant' }, on, at: on || isNaN(at) ? null : at, mins: a.minutes || null });
    return { ok: true, when: on ? dayLabel(on) : isNaN(at) ? '' : todoWhenText({ at, mins: a.minutes }) };
  }
  if (op === 'meetings') return typeof listMeetings === 'function' ? listMeetings(a) : [];
  if (op === 'list') return openTodos().map((t) => ({ id: t.id, text: t.text, when: todoWhenText(t) }));
  if (op === 'schedule') {
    const open = openTodos(), words = String(a.text || '').toLowerCase().trim();
    let t = a.id && open.find((x) => x.id === a.id);
    if (!t && words) {
      const many = open.filter((x) => x.text.toLowerCase().includes(words));
      if (many.length > 1) return { error: `More than one to-do matches. Which one? ${many.map((x) => `"${x.text}" [id: ${x.id}]`).join(', ')}` };
      t = many[0];
    }
    if (!t) return { error: 'No open to-do matches that.' };
    if (DATE_ONLY.test(a.start)) { delete t.at; delete t.mins; setTodoDay(t, a.start); saveTodos(); paintTodos(); return { scheduled: `${t.text}, ${dayLabel(a.start)}` }; }
    delete t.on; t.at = Date.parse(a.start); if (a.minutes) t.mins = Math.max(1, Math.min(600, Math.round(+a.minutes)));
    delete t.notified; saveTodos(); paintTodos();
    return { scheduled: `${t.text}, ${todoWhenText(t)}` };
  }
  if (op === 'complete') {
    const open = openTodos();
    const words = String(a.text || '').toLowerCase().trim();
    let t = a.id && open.find((x) => x.id === a.id);
    if (!t && words) {
      t = open.find((x) => x.text.toLowerCase() === words);
      const many = open.filter((x) => x.text.toLowerCase().includes(words));
      if (!t && many.length > 1) return { error: `More than one to-do matches. Which one? ${many.map((x) => `"${x.text}" [id: ${x.id}]`).join(', ')}` };
      t = t || many[0];
    }
    if (!t) return { error: 'No open to-do matches that.' };
    finishTodo(t);
    return { done: t.text };
  }
  return { error: 'Unknown operation' };
}
