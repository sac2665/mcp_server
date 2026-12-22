// Desk: what a to-do needs before you can do it. Small prep steps to tick off
// (t.steps) and files to have to hand (t.files). Files are linked, not copied,
// so you always open the current version.
'use strict';

const fileName = (p) => String(p).split('/').filter(Boolean).pop() || p;
const fileChip = (f, i, attr, del) => `<span class="file-chip"><button ${attr}="file" data-i="${i}" title="${tEsc(f.path || 'Desk doc')}">${f.doc ? '▤' : '📎'} ${tEsc(f.name)}</button>${del ? `<button class="chip-x" ${attr}="file-del" data-i="${i}" title="Remove from this to-do (the file stays where it is)">×</button>` : ''}</span>`;
const stepRow = (s, attr, del) => `<div class="step${s.done ? ' done' : ''}"><button class="todo-check" ${attr}="step" data-step="${s.id}">${s.done ? '✓' : ''}</button><span>${todoTextHTML(s.text)}</span>${del ? `<button class="chip-x" ${attr}="step-del" data-step="${s.id}" title="Delete">×</button>` : ''}</div>`;

// Under a to-do. The top card lists its steps; other rows just say how many.
function prepHTML(t, attr, full) {
  const steps = t.steps || [], files = t.files || [], n = steps.filter((s) => s.done).length;
  if (TODO.prepId === t.id && attr === 'data-t') return '';
  const list = !steps.length ? '' : full ? `<div class="steps">${steps.map((s) => stepRow(s, attr)).join('')}</div>`
    : `<button class="prep-count${n === steps.length ? ' ready' : ''}" ${attr}="prep">${n === steps.length ? '✓ Prep done' : `Prep ${n} of ${steps.length}`}</button>`;
  const add = full ? `<button class="prep-count" ${attr}="prep">${steps.length || files.length ? 'Edit prep and files' : '+ Prep or files'}</button>` : '';
  return list || files.length || add ? `${full ? list : ''}<div class="prep-line">${full ? '' : list}${files.map((f, i) => fileChip(f, i, attr)).join('')}${add}</div>` : '';
}
function prepBoxHTML(t) {
  if (TODO.prepId !== t.id) return '';
  const docs = typeof DOCS !== 'undefined' ? (DOCS.list || []).filter((d) => !t.files?.some((f) => f.doc === d.id)) : [];
  return `<div class="prep-box" data-id="${t.id}">
    <div class="prep-title">Before you start</div>
    ${(t.steps || []).map((s) => stepRow(s, 'data-t', true)).join('')}
    <input class="step-new" placeholder="Add a prep step and press Enter" autocomplete="off">
    <div class="prep-line">${(t.files || []).map((f, i) => fileChip(f, i, 'data-t', true)).join('')}<button class="prep-count" data-t="file-add">📎 Attach a file</button>
      ${docs.length ? `<select class="doc-add"><option value="">▤ Attach a Desk doc</option>${docs.slice(0, 30).map((d) => `<option value="${tEsc(d.id)}">${tEsc(d.title)}</option>`).join('')}</select>` : ''}</div>
    <div class="prep-foot"><span>Or drop files on any to-do</span><button class="todo-link" data-t="prep-close">Close</button></div></div>`;
}
function openPrep(t) {
  if (!t) return;
  TODO.prepId = t.id; TODO.sel = null;
  if (t !== pickNow(currentTodos())) { TODO.showAll = true; if (isLater(t)) TODO.showLater = true; }
  if (drawer.classList.contains('open')) paintTodos(); else toggleTodo(true);
  setTimeout(() => { const i = drawer.querySelector('.step-new'); i?.focus(); i?.scrollIntoView({ block: 'nearest' }); }, 80);
}
function attachFiles(t, files) {
  let n = 0, lost = 0;
  for (const f of files) {
    const p = window.desk.board.pathFor(f);
    if (!p) { lost++; continue; }
    if ((t.files ||= []).some((x) => x.path === p)) continue;
    t.files.push({ path: p, name: fileName(p) }); n++;
  }
  if (lost) toast('Save that one to your Mac first, then attach it');
  else if (n) toast(n === 1 ? `Attached ${t.files.at(-1).name}` : `Attached ${n} files`);
  if (n) { saveTodos(); paintTodos(); }
}
function prepAction(act, t, target) {
  const i = +target.closest('[data-i]')?.dataset.i, step = t.steps?.find((s) => s.id === target.closest('[data-step]')?.dataset.step);
  if (act === 'prep') { openPrep(t); return; }
  if (act === 'prep-close') TODO.prepId = null;
  if (act === 'file') {
    const f = t.files[i];
    if (f.doc) openDoc(f.doc);
    else window.desk.board.openPath(f.path).then((err) => { if (err) toast(`Can't open ${f.name}. It may have been moved or deleted.`); });
    return;
  }
  if (act === 'file-del') t.files.splice(i, 1);
  if (act === 'step-del') t.steps = t.steps.filter((s) => s !== step);
  if (act === 'step' && step) {
    step.done = !step.done;
    if (step.done) { const r = target.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2); chime(); if (t.steps.every((s) => s.done)) toast('Prep done'); }
  }
  if (act === 'file-add') {
    const pick = document.createElement('input'); pick.type = 'file'; pick.multiple = true;
    pick.onchange = () => attachFiles(t, pick.files); pick.click(); return;
  }
  saveTodos(); paintTodos();
}
const prepTodo = (el) => TODO.items.find((x) => x.id === el.closest('.prep-box')?.dataset.id);
drawer.addEventListener('keydown', (e) => {
  if (!e.target.matches('.step-new')) return;
  if (e.key === 'Escape') { e.stopPropagation(); TODO.prepId = null; paintTodos(); }
  const text = e.target.value.trim(), t = prepTodo(e.target);
  if (e.key !== 'Enter' || !text || !t || e.isComposing) return;
  (t.steps ||= []).push({ id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text, done: false });
  saveTodos(); paintTodos();
  drawer.querySelector('.step-new')?.focus();
});
drawer.addEventListener('change', (e) => {
  if (!e.target.matches('.doc-add') || !e.target.value) return;
  const t = prepTodo(e.target), d = DOCS.list.find((x) => x.id === e.target.value);
  if (t && d) { (t.files ||= []).push({ doc: d.id, name: d.title }); saveTodos(); paintTodos(); }
});

// Files dragged in from Finder. Caught before the whiteboard, which also takes files.
const filesOver = (e) => !dragId && [...(e.dataTransfer?.types || [])].includes('Files') && e.target.closest?.('#todo, #home-todo');
const fileRow = (e) => e.target.closest('#todo .todo-row:not(.done), #todo .prep-box, #home-todo .ht-row');
const clearFileDrop = () => document.querySelectorAll('.drop-file').forEach((x) => x.classList.remove('drop-file'));
document.addEventListener('dragover', (e) => {
  clearFileDrop();
  if (!filesOver(e)) return;
  e.preventDefault(); e.stopPropagation();
  const r = fileRow(e); e.dataTransfer.dropEffect = r ? 'link' : 'none'; r?.classList.add('drop-file');
}, true);
document.addEventListener('drop', (e) => {
  clearFileDrop();
  if (!filesOver(e)) return;
  e.preventDefault(); e.stopPropagation();
  const t = TODO.items.find((x) => x.id === fileRow(e)?.dataset.id);
  if (t) attachFiles(t, e.dataTransfer.files); else toast('Drop it on a to-do');
}, true);
