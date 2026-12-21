// Desk: to-do list. Slides in from the right with ⌘J, over whatever you're doing.
'use strict';

const TODO_STORE = 'desk.todo.v1';
const TODO = { items: JSON.parse(localStorage.getItem(TODO_STORE) || '[]'), showDone: false };
const tEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function saveTodos() { localStorage.setItem(TODO_STORE, JSON.stringify(TODO.items)); paintTodoCount(); paintHomeTodos(); }
const openTodos = () => TODO.items.filter((t) => !t.done);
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

function addTodo(text, { top = false, source = null } = {}) {
  text = text.trim();
  if (!text) return;
  const t = { id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text, done: false, created: Date.now() };
  if (source && (source.url || source.title)) t.source = { url: source.url || '', title: (source.title || '').slice(0, 80), ...(source.profile ? { profile: source.profile } : {}) };
  top ? TODO.items.unshift(t) : TODO.items.push(t);
  saveTodos(); paintTodos();
}

// ---------- Drawer ----------
const drawer = document.createElement('aside');
drawer.id = 'todo';
drawer.className = 'todo';
drawer.innerHTML = `
  <div class="todo-head"><h3>To-do</h3><span class="todo-sub"></span><button class="pbtn" data-t="close" title="Close (⌘J)">×</button></div>
  <form class="todo-add"><input placeholder="Add a to-do and press Enter" autocomplete="off" spellcheck="true"></form>
  <div class="todo-scroll">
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
  const open = openTodos(), done = TODO.items.filter((t) => t.done);
  drawer.querySelector('.todo-sub').textContent = open.length ? `${open.length} open` : '';
  const row = (t) => `
    <div class="todo-row${t.done ? ' done' : ''}" data-id="${t.id}" draggable="${!t.done}">
      <button class="todo-check" data-t="check" title="${t.done ? 'Mark as not done' : 'Done'}">${t.done ? '✓' : ''}</button>
      <div class="todo-body"><div class="todo-text" data-t="edit">${tEsc(t.text)}</div>${srcHTML(t, 'data-t')}</div>
      <button class="todo-del" data-t="del" title="Delete">×</button>
    </div>`;
  drawer.querySelector('.todo-list').innerHTML = open.length
    ? open.map(row).join('')
    : '<div class="todo-empty">Nothing on the list.<br>Type above, or press ⌘K and type “todo …” from anywhere.</div>';
  drawer.querySelector('.todo-foot').innerHTML = done.length ? `
    <button class="todo-link" data-t="showdone">${TODO.showDone ? 'Hide' : 'Show'} ${done.length} done</button>
    ${TODO.showDone ? `<button class="todo-link" data-t="clear">Clear done</button>` : ''}
    ${TODO.showDone ? `<div class="todo-donelist">${done.slice().reverse().map(row).join('')}</div>` : ''}` : '';
}

drawer.querySelector('.todo-add').addEventListener('submit', (e) => {
  e.preventDefault();
  addTodo(todoInput.value);
  todoInput.value = '';
});
todoInput.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); toggleTodo(false); } });

drawer.addEventListener('click', (e) => {
  const act = e.target.closest('[data-t]')?.dataset.t;
  const id = e.target.closest('.todo-row')?.dataset.id;
  const t = TODO.items.find((x) => x.id === id);
  if (act === 'close') toggleTodo(false);
  if (act === 'src' && t?.source?.url) openSource(t.source);
  if (act === 'check' && t) {
    t.done = !t.done; t.doneAt = t.done ? Date.now() : undefined;
    const row = e.target.closest('.todo-row');
    row.classList.add('ticking');
    setTimeout(() => { saveTodos(); paintTodos(); }, t.done ? 260 : 0);
  }
  if (act === 'del' && t) { TODO.items = TODO.items.filter((x) => x !== t); saveTodos(); paintTodos(); }
  if (act === 'showdone') { TODO.showDone = !TODO.showDone; paintTodos(); }
  if (act === 'clear') { TODO.items = openTodos(); saveTodos(); paintTodos(); }
  if (act === 'edit' && t && !t.done) editTodo(e.target.closest('.todo-text'), t);
});

function editTodo(el, t) {
  if (el.isContentEditable) return;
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

// Drag to reorder
let dragId = null;
drawer.addEventListener('dragstart', (e) => { dragId = e.target.closest('.todo-row')?.dataset.id; e.target.classList.add('dragging'); });
drawer.addEventListener('dragend', (e) => { e.target.classList?.remove('dragging'); dragId = null; });
drawer.addEventListener('dragover', (e) => {
  const over = e.target.closest('.todo-list .todo-row');
  if (!dragId || !over || over.dataset.id === dragId) return;
  e.preventDefault();
  const from = TODO.items.findIndex((x) => x.id === dragId);
  const [moved] = TODO.items.splice(from, 1);
  const to = TODO.items.findIndex((x) => x.id === over.dataset.id);
  const after = e.clientY > over.getBoundingClientRect().top + over.offsetHeight / 2;
  TODO.items.splice(to + (after ? 1 : 0), 0, moved);
  const list = drawer.querySelector('.todo-list');
  const dragged = list.querySelector(`[data-id="${dragId}"]`);
  after ? over.after(dragged) : over.before(dragged);
});
drawer.addEventListener('drop', (e) => { e.preventDefault(); saveTodos(); });

// ---------- Sidebar count and Home ----------
function paintTodoCount() {
  const b = document.getElementById('todo-count');
  const open = openTodos();
  if (b) { const n = open.length; b.textContent = n || ''; b.hidden = !n; }
  const sub = document.getElementById('todo-sub');
  if (sub) sub.textContent = open[0]?.text || 'Nothing on the list';
}
function paintHomeTodos() {
  const box = document.getElementById('home-todo');
  if (!box) return;
  const open = openTodos();
  box.innerHTML = `
    <div class="ht-head"><h4>To-do</h4><button class="todo-link" data-ht="open">${open.length > 5 ? `All ${open.length}` : 'Open list'} <kbd>⌘J</kbd></button></div>
    ${open.slice(0, 5).map((t) => `<div class="ht-row" data-id="${t.id}"><button class="todo-check" data-ht="check"></button><span class="ht-body"><span>${tEsc(t.text)}</span>${srcHTML(t, 'data-ht')}</span></div>`).join('')}
    <form class="ht-add"><input placeholder="+ Add a to-do" autocomplete="off"></form>`;
}
document.addEventListener('click', (e) => {
  const act = e.target.closest('#home-todo [data-ht]')?.dataset.ht;
  if (act === 'open') toggleTodo(true);
  if (act === 'src') {
    const t = TODO.items.find((x) => x.id === e.target.closest('.ht-row')?.dataset.id);
    if (t?.source?.url) openSource(t.source);
  }
  if (act === 'check') {
    const t = TODO.items.find((x) => x.id === e.target.closest('.ht-row').dataset.id);
    if (t) { t.done = true; t.doneAt = Date.now(); e.target.closest('.ht-row').classList.add('ticking'); setTimeout(saveTodos, 260); }
  }
});
document.addEventListener('submit', (e) => {
  if (!e.target.closest('#home-todo .ht-add')) return;
  e.preventDefault();
  const input = e.target.querySelector('input');
  addTodo(input.value);
  paintHomeTodos();
  document.querySelector('#home-todo .ht-add input')?.focus();
});

setTimeout(() => { paintTodoCount(); paintHomeTodos(); }, 0);

// Used by Desk's MCP tools (mcp/handler.js), so assistants such as Grok Bot can manage the list.
function deskTodoApi(op, a = {}) {
  if (op === 'add') { addTodo(a.text, { top: !!a.top, source: { title: a.from || 'your assistant' } }); return { ok: true }; }
  if (op === 'list') return openTodos().map((t) => ({ id: t.id, text: t.text }));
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
    t.done = true; t.doneAt = Date.now(); saveTodos(); paintTodos();
    return { done: t.text };
  }
  return { error: 'Unknown operation' };
}
