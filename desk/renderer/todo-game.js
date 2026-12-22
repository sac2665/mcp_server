// Desk: the fun part of the to-do list. A daily goal, a streak, points that
// grow the longer something has waited, and a small celebration on each tick.
'use strict';

const GAME_STORE = 'desk.todo.game.v1';
const GAME = Object.assign({ goal: 5, sound: true, days: null, skip: {} }, JSON.parse(localStorage.getItem(GAME_STORE) || '{}'));
const gameSave = () => localStorage.setItem(GAME_STORE, JSON.stringify(GAME));
const dayKey = (ms = Date.now()) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysBack = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return d; };
const waited = (t, now = Date.now()) => t.created ? Math.max(0, Math.floor((now - t.created) / 864e5)) : 0;
const pointsFor = (t, now) => 10 + Math.min(30, waited(t, now) * 2);   // 10, plus 2 for each day it has waited, up to 40

// days: { '2026-01-31': { n, pts, ids: { todoId: pts } } }. Kept apart from the
// list, so clearing finished to-dos doesn't wipe your score.
function recordDone(t) {
  const d = (GAME.days[dayKey(t.doneAt)] ||= { n: 0, pts: 0, ids: {} });
  if (d.ids?.[t.id]) return 0;
  const pts = pointsFor(t, t.doneAt);
  d.n++; d.pts += pts; (d.ids ||= {})[t.id] = pts;
  gameSave();
  return pts;
}
function recordUndone(t) {
  for (const d of Object.values(GAME.days)) {
    if (!d.ids?.[t.id]) continue;
    d.n--; d.pts -= d.ids[t.id]; delete d.ids[t.id];
  }
  gameSave();
}
// First run: count what you'd already ticked off.
function startGame(items) {
  if (!GAME.days) { GAME.days = {}; items.filter((t) => t.done && t.doneAt).forEach(recordDone); }
  const old = dayKey(+daysBack(30));
  for (const [k, d] of Object.entries(GAME.days)) if (k < old) delete d.ids;
  for (const [id, k] of Object.entries(GAME.skip)) if (k !== dayKey()) delete GAME.skip[id];
  gameSave();
}
const doneToday = () => GAME.days[dayKey()]?.n || 0;
// Days in a row with something ticked off. A quiet weekend doesn't break it,
// and nor does today until it's over.
function streak() {
  let n = 0;
  for (let i = 0; i < 1000; i++) {
    const d = daysBack(i);
    if (GAME.days[dayKey(+d)]?.n) n++;
    else if (i && d.getDay() % 6) break;
  }
  return n;
}
const totalPoints = () => Object.values(GAME.days).reduce((s, d) => s + d.pts, 0);
const levelAt = (pts) => Math.floor(Math.sqrt(pts / 50)) + 1;

// ---------- Which one to do now ----------
// Something due, else the top of the list. "Not now" passes over it until tomorrow.
function pickNow(open) {
  const soon = Date.now() + 15 * 60e3;
  const free = open.filter((t) => GAME.skip[t.id] !== dayKey());
  return free.find((t) => t.id === TODO.nowId) || free.filter((t) => t.at && t.at < soon).sort((a, b) => a.at - b.at)[0] || free.find((t) => !t.at) || free[0] || null;
}

const TODO_ICONS = [
  [/\b(call|ring|phone|dial)\b/i, '📞'],
  [/\b(pay|invoice|bill|refund|expenses?|vat|tax|bank)\b/i, '💷'],
  [/\b(flight|travel|hotel|train|trip|passport|visa)\b/i, '✈️'],
  [/\b(book|schedule|calendar|appointment|arrange)\b/i, '📅'],
  [/\b(buy|order|shop|groceries|return|parcel)\b/i, '🛒'],
  [/\b(meet|meeting|interview|catch up|lunch|coffee|dinner)\b/i, '☕'],
  [/\b(sign|contract|legal|lawyer|nda|insurance)\b/i, '🖋️'],
  [/\b(review|check|look at|look into|test|approve)\b/i, '🔍'],
  [/\b(write|draft|post|blog|copy|deck|slides|presentation)\b/i, '✍️'],
  [/\b(fix|bug|repair|broken|debug|update|install)\b/i, '🔧'],
  [/\b(read|article|report|research)\b/i, '📖'],
  [/\b(design|logo|photo|video|brand)\b/i, '🎨'],
  [/\b(gym|run|doctor|dentist|gp|health)\b/i, '💪'],
  [/\b(email|reply|respond|message|send|chase|follow up|text|whatsapp|ask|tell)\b/i, '✉️'],
];
const todoIcon = (t) => (TODO_ICONS.find(([re]) => re.test(String(t.text).replace(/https?:\S+/g, ''))) || [0, '📌'])[1];

// ---------- What it looks like ----------
function scoreHTML(attr) {
  const n = doneToday(), goal = GAME.goal, s = streak(), pts = totalPoints(), len = 2 * Math.PI * 22;
  const line = n >= goal ? 'Goal met' : n ? `${goal - n} to go` : 'Tick one off';
  const bars = [6, 5, 4, 3, 2, 1, 0].map((i) => {
    const d = daysBack(i), c = GAME.days[dayKey(+d)]?.n || 0;
    return `<span class="${i ? '' : 'today'}" title="${d.toLocaleDateString('en-GB', { weekday: 'long' })}: ${c} done"><i class="${c >= goal ? 'full' : c ? 'some' : ''}" style="height:${4 + Math.round(20 * Math.min(1, c / goal))}px"></i>${d.toLocaleDateString('en-GB', { weekday: 'narrow' })}</span>`;
  }).join('');
  return `<div class="score${n >= goal ? ' met' : ''}">
    <button class="score-ring" ${attr}="goal" title="${n} done today. Click to change your daily goal."><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="22"/>${n ? `<circle class="on" cx="26" cy="26" r="22" stroke-dasharray="${len * Math.min(1, n / goal)} ${len}"/>` : ''}</svg><b>${n}</b></button>
    <div class="score-text"><strong>${n} of ${goal} today</strong><span>${line} · Level ${levelAt(pts)}</span>${s > 1 ? `<span>🔥 ${s} days in a row</span>` : ''}</div>
    <div class="score-week">${bars}</div></div>`;
}
function nowHTML(t, attr, open) {
  if (!t) return open.length ? `<div class="now-none">You've passed on everything for today. <button class="todo-link" ${attr}="unskip">Bring them back</button></div>` : '';
  const w = waited(t);
  return `<div class="now ${attr === 'data-t' ? 'todo-row' : 'ht-row'}" data-id="${t.id}">
    <span class="now-ico">${todoIcon(t)}</span>
    <div class="now-body"><span class="now-label">Do this now · ${pointsFor(t)} points${w > 1 ? ` · waiting ${w} days` : ''}</span>
      <div class="todo-text now-text" ${attr}="edit">${todoTextHTML(t.text)}</div>${todoWhenHTML(t, attr)}${srcHTML(t, attr)}
      <div class="now-btns"><button class="now-done" ${attr}="check">Done</button>${open.length > 1 ? `<button class="now-skip" ${attr}="skip" title="Show me a different one. This stays on the list.">Not now</button>` : ''}</div></div></div>`;
}
function cycleGoal() {
  const g = [3, 5, 8, 10];
  GAME.goal = g[(g.indexOf(GAME.goal) + 1) % g.length]; gameSave();
  toast(`Daily goal: ${GAME.goal} to-dos`);
}

// ---------- The celebration ----------
let audio = null;
function chime(big) {
  if (!GAME.sound) return;
  try {
    audio ||= new AudioContext(); audio.resume();
    // Each tick of the day plays one step higher than the last.
    const scale = [0, 2, 4, 7, 9, 12, 14, 16], base = scale[Math.min(scale.length - 1, Math.max(0, doneToday() - 1))];
    (big ? [0, 4, 7, 12, 16] : [base, base + 7]).forEach((semi, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + i * 0.085;
      o.type = 'triangle'; o.frequency.value = 523.25 * 2 ** (semi / 12);
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.09, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
      o.connect(g).connect(audio.destination); o.start(at); o.stop(at + 0.45);
    });
  } catch { /* no sound available */ }
}
// Drawn on a small canvas around the tick, not the whole window.
function burst(x, y, big, label) {
  if (label) {
    const f = document.createElement('div');
    f.className = 'pts-float'; f.textContent = label; f.style.left = `${x}px`; f.style.top = `${y}px`;
    document.body.appendChild(f); setTimeout(() => f.remove(), 1100);
  }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const size = big ? 640 : 240, c = document.createElement('canvas'), k = devicePixelRatio || 1;
  c.className = 'confetti'; c.width = c.height = size * k;
  Object.assign(c.style, { width: `${size}px`, height: `${size}px`, left: `${x - size / 2}px`, top: `${y - size / 2}px` });
  document.body.appendChild(c);
  const g = c.getContext('2d'); g.scale(k, k);
  const colours = ['#f6a03a', '#ffd479', '#7ad7a1', '#8fb8ff', '#ff8fa3'], speed = big ? 460 : 190;
  const bits = Array.from({ length: big ? 110 : 22 }, () => {
    const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.65);
    return { vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.35, r: 2 + Math.random() * 3, s: Math.random() * 6, c: colours[Math.floor(Math.random() * colours.length)] };
  });
  const t0 = performance.now(), life = big ? 1.5 : 0.75;
  const frame = (now) => {
    const t = Math.max(0, (now - t0) / 1000);
    if (t > life) { c.remove(); return; }
    g.clearRect(0, 0, size, size); g.globalAlpha = 1 - (t / life) ** 2;
    for (const b of bits) {
      const drag = (1 - Math.exp(-3 * t)) / 3;
      g.save(); g.translate(size / 2 + b.vx * drag * 1.6, size / 2 + b.vy * drag * 1.6 + 160 * t * t); g.rotate(b.s + t * 7);
      g.fillStyle = b.c; g.fillRect(-b.r, -b.r / 2, b.r * 2, b.r); g.restore();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  setTimeout(() => c.remove(), life * 1000 + 500);        // in case the window is hidden part-way
}

// Tick a to-do off. Pass the thing that was clicked to celebrate there.
function finishTodo(t, from) {
  if (t.done) return;
  const before = levelAt(totalPoints());
  t.done = true; t.doneAt = Date.now(); delete GAME.skip[t.id];
  const pts = recordDone(t);
  const repaint = () => { saveTodos(); paintTodos(); };
  if (!from) { repaint(); return; }
  const n = doneToday(), left = openTodos().length, level = levelAt(totalPoints());
  const big = n === GAME.goal || !left || level > before;
  const r = from.getBoundingClientRect();
  burst(r.left + r.width / 2, r.top + r.height / 2, big, `+${pts}`);
  chime(big);
  if (!left) toast('All clear. Nothing left on the list.');
  else if (n === GAME.goal) toast(`That's your ${GAME.goal} for today`);
  else if (level > before) toast(`Level ${level}`);
  from.closest('.todo-row, .ht-row')?.classList.add('ticking');
  localStorage.setItem(TODO_STORE, JSON.stringify(TODO.items));   // saved now, redrawn once the row has gone
  setTimeout(repaint, 420);
}
