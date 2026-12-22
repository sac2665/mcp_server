// Desk: days for to-dos. One with a future day waits under Later and joins
// today's list when the day comes. A to-do has a day (t.on, '2027-01-04') or a
// day and a time (t.at), or neither.
'use strict';

const todoDay = (t) => t.at ? dayKey(t.at) : t.on || '';
const isLater = (t) => todoDay(t) > dayKey();
const currentTodos = () => TODO.items.filter((t) => !t.done && !isLater(t));
const laterTodos = () => TODO.items.filter((t) => !t.done && isLater(t))
  .sort((a, b) => todoDay(a).localeCompare(todoDay(b)) || (a.at || 0) - (b.at || 0));
const keyDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const dayLabel = (key) => key === dayKey() ? 'Today' : key === dayKey(+daysBack(-1)) ? 'Tomorrow'
  : keyDate(key).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(+key.slice(0, 4) > new Date().getFullYear() + 1 ? { year: 'numeric' } : {}) });

function setTodoDay(t, key) {
  if (t.at) {                                  // keep its time, change the day
    const d = new Date(t.at), k = keyDate(key);
    d.setFullYear(k.getFullYear(), k.getMonth(), k.getDate()); t.at = +d; delete t.notified;
  } else t.on = key;
  delete GAME.skip[t.id];
  if (TODO.nowId === t.id && isLater(t)) TODO.nowId = null;
}
const nextWeekday = (from, wd) => { const d = new Date(from); d.setDate(d.getDate() + (((wd - d.getDay()) + 7) % 7 || 7)); return d; };
// The first Monday from 2 January, when people are back at work.
function newYearKey() {
  const now = new Date(), y = now.getFullYear() + (now.getMonth() === 0 && now.getDate() < 2 ? 0 : 1);
  return dayKey(+nextWeekday(new Date(y, 0, 1, 12), 1));
}
function dayChoices() {
  const m = new Date().getMonth(), out = [['Tomorrow', dayKey(+daysBack(-1))], ['Next week', dayKey(+nextWeekday(daysBack(0), 1))]];
  if (m >= 10) out.push(['New year', newYearKey()]);
  return out.filter(([, k], i) => !out.slice(i + 1).some((o) => o[1] === k));
}

// A day at the end of what you typed: "tomorrow", "next week", "on Friday",
// "on 5 Jan", "in the new year". Returns the text without it.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY_RE = /\s(?:(today|tomorrow|next week)|((?:in|after)(?: the)? new year)|(?:on|next)\s+(mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?|on\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)[\s.]*$/i;
function dayAtEnd(text) {
  const m = ` ${text.trim()}`.match(DAY_RE);
  if (!m || !m.index) return null;
  let key = '';
  if (m[1]) key = /today/i.test(m[1]) ? dayKey() : /tomorrow/i.test(m[1]) ? dayKey(+daysBack(-1)) : dayKey(+nextWeekday(daysBack(0), 1));
  else if (m[2]) key = newYearKey();
  else if (m[3]) key = dayKey(+nextWeekday(daysBack(0), WD_NAMES.findIndex((n) => n.startsWith(m[3].slice(0, 3).toLowerCase()))));
  else {
    const mo = MONTHS.indexOf(m[5].toLowerCase()), d = new Date(new Date().getFullYear(), mo, +m[4], 12);
    if (d.getMonth() !== mo) return null;      // 31 Feb
    if (dayKey(+d) < dayKey()) d.setFullYear(d.getFullYear() + 1);
    key = dayKey(+d);
  }
  return { key, text: ` ${text.trim()}`.slice(0, m.index).trim() };
}

// ---------- Choosing a day, for one to-do or several ----------
function dayBoxHTML(t) {
  const has = !t || t.at || t.on, d = t?.at && new Date(t.at), pad = (n) => String(n).padStart(2, '0');
  const chips = [...(!t || isLater(t) ? [['Today', dayKey()]] : []), ...dayChoices()];
  return `<div class="day-chips">${chips.map(([n, k]) => `<button data-t="when-day" data-day="${k}">${n}${n === 'Today' || n === 'Tomorrow' ? '' : `<small>${dayLabel(k)}</small>`}</button>`).join('')}</div>
    <label>Day<input type="date" name="d" min="${dayKey()}" value="${t ? todoDay(t) : ''}"></label>
    ${t ? `<label>Time, if it needs one<input type="time" name="h" value="${d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : ''}" step="300"></label>
    <label class="wide">How long<select name="m">${[5, 10, 15, 30, 45, 60, 90, 120].map((m) => `<option value="${m}"${(t.mins || 15) === m ? ' selected' : ''}>${m < 60 ? m + ' min' : m / 60 + ' hr'}</option>`).join('')}</select></label>` : ''}
    <div class="todo-when-btns"><button class="primary" data-t="when-save">${t ? 'Save' : 'Move'}</button>${has ? '<button class="ghost" data-t="when-clear">No date</button>' : ''}<button class="ghost" data-t="when-cancel">Cancel</button></div>`;
}
function editWhen(row, t) {
  drawer.querySelectorAll('.todo-when-edit').forEach((x) => x.remove());
  const box = document.createElement('div');
  box.className = 'todo-when-edit'; box.dataset.id = t.id; box.innerHTML = dayBoxHTML(t);
  row.after(box);
  box.scrollIntoView({ block: 'nearest' });
}
// Open the list at one to-do with its day showing (from Home or the calendar).
function openWhen(t) {
  if (!t) return;
  TODO.sel = null; TODO.showAll = true; if (isLater(t)) TODO.showLater = true;
  toggleTodo(true);
  const row = drawer.querySelector(`.todo-row[data-id="${t.id}"]`);
  if (row) editWhen(row, t);
}
function dayAction(act, target) {
  const box = target.closest('.todo-when-edit'), key = target.closest('[data-day]')?.dataset.day || box.querySelector('[name=d]').value;
  const many = !!TODO.sel, list = many ? TODO.items.filter((t) => TODO.sel.has(t.id) && !t.done) : TODO.items.filter((t) => t.id === box.dataset.id);
  if (act === 'when-cancel') { TODO.sel = null; paintTodos(); return; }
  if (!list.length) { toast('Pick some to-dos first'); return; }
  if (act !== 'when-clear' && !key) { toast('Pick a day'); return; }
  for (const t of list) {
    if (act === 'when-clear') { delete t.at; delete t.mins; delete t.on; continue; }
    const time = act === 'when-save' && !many ? box.querySelector('[name=h]').value : null;
    if (time) { delete t.on; t.at = +new Date(`${key}T${time}`); t.mins = +box.querySelector('[name=m]').value; delete t.notified; delete GAME.skip[t.id]; }
    else { if (time === '') { delete t.at; delete t.mins; } setTodoDay(t, key); }
  }
  if (act !== 'when-clear') toast(`${many ? `${list.length} moved to` : 'Set for'} ${dayLabel(key)}`);
  TODO.sel = null; gameSave(); saveTodos(); paintTodos();
}

// ---------- Drag to put them in order ----------
// Works in the list and on Home. Dropping on another day's to-do takes that day.
function moveTodo(id, overId, after) {
  const t = TODO.items.find((x) => x.id === id), over = TODO.items.find((x) => x.id === overId);
  if (!t || !over || t === over) return;
  const now = pickNow(currentTodos());
  const from = isLater(t) ? todoDay(t) : '', to = isLater(over) ? todoDay(over) : '';
  if (from !== to) { if (to || t.at) setTodoDay(t, to || dayKey()); else delete t.on; toast(to ? `Moved to ${dayLabel(to)}` : 'Moved to today'); }
  TODO.items = TODO.items.filter((x) => x !== t);
  TODO.items.splice(TODO.items.indexOf(over) + (after ? 1 : 0), 0, t);
  if (over === now && !after) { TODO.nowId = t.id; delete GAME.skip[t.id]; }
  else if (t === now) TODO.nowId = null;
  gameSave(); saveTodos(); paintTodos();
}
let dragId = null;
const dropRow = (e) => { const r = e.target.closest?.('#todo .todo-row:not(.done), #home-todo .ht-row'); return r && r.dataset.id !== dragId ? r : null; };
const dropAfter = (e, r) => { const b = r.getBoundingClientRect(); return e.clientY > b.top + b.height / 2; };
const clearDrop = () => document.querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
document.addEventListener('dragstart', (e) => {
  const r = e.target.closest?.('#todo .todo-row[draggable=true], #home-todo .ht-row');
  if (!r) return;
  if (r.querySelector('[contenteditable]:not([contenteditable=false])')) { e.preventDefault(); return; }
  dragId = r.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-desk-todo', dragId);
  e.dataTransfer.setDragImage(r, 20, 16);
  requestAnimationFrame(() => r.classList.add('dragging'));
});
document.addEventListener('dragover', (e) => {
  if (!dragId) return;
  const r = dropRow(e); clearDrop();
  if (!r) return;
  e.preventDefault(); r.classList.add(dropAfter(e, r) ? 'drop-after' : 'drop-before');
});
document.addEventListener('drop', (e) => {
  if (!dragId) return;
  const r = dropRow(e), id = dragId;
  dragId = null; clearDrop();
  if (r) { e.preventDefault(); moveTodo(id, r.dataset.id, dropAfter(e, r)); }
});
document.addEventListener('dragend', () => { dragId = null; clearDrop(); document.querySelectorAll('.dragging').forEach((x) => x.classList.remove('dragging')); });
