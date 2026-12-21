// Desk: one calendar for every account.
// Each Outlook account publishes a private ICS link; Desk reads them all and
// shows a single week view, colour-coded by account. Read-only by design:
// to accept, move or create a meeting, use that account's Outlook.
'use strict';

const CAL_STORE = 'desk.calendar.v1';
const CAL_COLOURS = ['#4f8cf0', '#e0567a', '#3fae6a', '#e08a2f', '#7c6cf2', '#2fa4a9'];
const HOUR_PX = 48;
const JOIN_RE = /https:\/\/(?:teams\.microsoft\.com|teams\.live\.com|[\w.-]*zoom\.us|meet\.google\.com)\/[^\s<>"')\]]+/i;

const CAL = {
  feeds: [],          // { id, name, url, color }
  texts: {},          // feed id -> raw ICS text (memory only)
  errors: {},         // feed id -> last error
  weekStart: null,
  hidden: new Set(),
  el: null,
  loadedAt: 0,
};

(function loadCal() {
  const s = JSON.parse(localStorage.getItem(CAL_STORE) || 'null') || {};
  CAL.feeds = s.feeds || [];
  CAL.hidden = new Set(s.hidden || []);
  CAL.weekStart = mondayOf(new Date());
})();
function saveCal() { localStorage.setItem(CAL_STORE, JSON.stringify({ feeds: CAL.feeds, hidden: [...CAL.hidden] })); }

function mondayOf(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
const hm = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const calEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Fetching & parsing ----------
async function refreshCalendars() {
  if (!window.desk?.fetchText) return;
  await Promise.all(CAL.feeds.map(async (f) => {
    const r = await window.desk.fetchText(f.url);
    if (r.ok && /BEGIN:VCALENDAR/.test(r.text)) { CAL.texts[f.id] = r.text; delete CAL.errors[f.id]; }
    else CAL.errors[f.id] = r.ok ? 'That link is not a calendar (ICS) link' : r.error;
  }));
  CAL.loadedAt = Date.now();
  paintCalendar();
  paintNextUp();
  loadPeople();
}

function parseFeed(text, feed, from, to) {
  const out = [];
  if (!window.ICAL) return out;
  let comp;
  try { comp = new ICAL.Component(ICAL.parse(text)); } catch { CAL.errors[feed.id] = 'Could not read this calendar'; return out; }
  for (const tz of comp.getAllSubcomponents('vtimezone')) {
    const id = tz.getFirstPropertyValue('tzid');
    if (id && !ICAL.TimezoneService.has(id)) ICAL.TimezoneService.register(id, new ICAL.Timezone(tz));
  }
  const vevents = comp.getAllSubcomponents('vevent');
  const masters = new Map();
  for (const v of vevents) if (!v.hasProperty('recurrence-id')) masters.set(v.getFirstPropertyValue('uid'), new ICAL.Event(v));
  for (const v of vevents) {
    if (!v.hasProperty('recurrence-id')) continue;
    const m = masters.get(v.getFirstPropertyValue('uid'));
    if (m) m.relateException(v);
    else masters.set(Math.random(), new ICAL.Event(v));   // moved occurrence with no master in the feed
  }
  const add = (ev, s, e) => {
    if (String(ev.component.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED') return;
    const start = s.toJSDate(), end = e ? e.toJSDate() : new Date(start.getTime() + 30 * 60e3);
    if (end <= from || start >= to) return;
    out.push({
      uid: ev.uid, title: ev.summary || '(No title)', start, end, allDay: s.isDate,
      location: ev.location || '', description: ev.description || '', feeds: [feed.id], ...icsPeople(ev.component),
    });
  };
  for (const ev of masters.values()) {
    try {
      if (ev.isRecurring()) {
        const it = ev.iterator();
        for (let n, guard = 0; (n = it.next()) && guard < 20000; guard++) {
          if (n.toJSDate() >= to) break;
          const o = ev.getOccurrenceDetails(n);
          add(o.item, o.startDate, o.endDate);
        }
      } else add(ev, ev.startDate, ev.endDate);
    } catch { /* skip one malformed event rather than lose the whole calendar */ }
  }
  return out;
}

// Who's invited, when the calendar feed includes it (ORGANIZER and ATTENDEE lines).
function icsPeople(comp) {
  const who = (p) => {
    const email = String(p.getFirstValue() || '').replace(/^mailto:/i, '');
    return { name: p.getParameter('cn') || '', email, response: ({ ACCEPTED: 'accepted', DECLINED: 'declined', TENTATIVE: 'tentativelyAccepted' })[String(p.getParameter('partstat') || '').toUpperCase()] || 'none', optional: /OPT/i.test(p.getParameter('role') || '') };
  };
  try {
    const org = comp.getFirstProperty('organizer');
    const attendees = comp.getAllProperties('attendee').filter((p) => !/ROOM|RESOURCE/i.test(p.getParameter('cutype') || '')).map(who);
    return attendees.length || org ? { organizer: org ? who(org) : null, attendees } : {};
  } catch { return {}; }
}

// Fills in who's invited from Microsoft 365 when the feed leaves it out.
CAL.people = { events: [], reconnect: [] };
async function loadPeople() {
  if (!window.desk?.calendarPeople) return;
  const from = new Date(Date.now() - 7 * 86400e3).toISOString(), to = new Date(Date.now() + 28 * 86400e3).toISOString();
  const r = await window.desk.calendarPeople({ from, to }).catch(() => null);
  if (r?.ok) { CAL.people = r.value; paintNextUp(); }
}
function graphFor(e) {
  const t = +e.start;
  return CAL.people.events.find((x) => x.uid && x.uid === e.uid && Math.abs(x.start - t) < 60e3)
    || CAL.people.events.find((x) => Math.abs(x.start - t) < 60e3 && x.subject.trim().toLowerCase() === e.title.trim().toLowerCase());
}
function peopleFor(e) {
  if (e.attendees?.length) return { organizer: e.organizer, attendees: e.attendees };
  const g = graphFor(e);
  return g ? { organizer: g.organizer, attendees: g.attendees } : e.organizer ? { organizer: e.organizer, attendees: [] } : null;
}
const RESPONSE = { accepted: ['✓', 'Accepted', 'ok'], declined: ['✕', 'Declined', 'no'], tentativelyAccepted: ['?', 'Maybe', 'maybe'], organizer: ['★', 'Organiser', 'org'], none: ['·', 'No reply yet', 'none'], notResponded: ['·', 'No reply yet', 'none'] };
function peopleHTML(e) {
  if (e.todoId) return '';
  const p = peopleFor(e);
  if (!p) {
    const rc = CAL.people.reconnect?.[0];
    return rc ? `<button class="ghost cal-people-connect" data-reconnect="${calEsc(rc.profile)}">See who's invited (reconnect ${calEsc(rc.email)})</button>` : '';
  }
  const seen = new Set();
  const list = [];
  if (p.organizer?.email || p.organizer?.name) { list.push({ ...p.organizer, response: 'organizer' }); seen.add((p.organizer.email || p.organizer.name).toLowerCase()); }
  for (const a of p.attendees || []) { const k = (a.email || a.name).toLowerCase(); if (!seen.has(k)) { seen.add(k); list.push(a); } }
  if (!list.length) return '';
  const count = (r) => list.filter((x) => x.response === r).length;
  const bits = [count('accepted') && `${count('accepted')} accepted`, count('declined') && `${count('declined')} declined`, count('tentativelyAccepted') && `${count('tentativelyAccepted')} maybe`].filter(Boolean);
  return `<div class="cal-people">
    <div class="cal-people-head">${list.length} ${list.length === 1 ? 'person' : 'people'}${bits.length ? ` · ${bits.join(', ')}` : ''}</div>
    <div class="cal-people-list">${list.map((x) => {
      const [ic, label, cls] = RESPONSE[x.response] || RESPONSE.none;
      return `<div class="cal-person" title="${calEsc(x.email)} · ${label}${x.optional ? ' · optional' : ''}"><i class="r-${cls}">${ic}</i><span>${calEsc(x.name || x.email)}</span>${x.optional ? '<small>optional</small>' : ''}${x.email ? `<button class="cal-copy" data-copy="${calEsc(x.email)}" title="Copy ${calEsc(x.email)}">⧉</button>` : ''}</div>`;
    }).join('')}</div></div>`;
}

// For Desk's MCP tools: upcoming meetings, so an assistant can join one or prepare for it.
function listMeetings({ days = 2 } = {}) {
  const now = new Date(), pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return eventsBetween(new Date(+now - 3600e3), new Date(+now + Math.min(14, Math.max(1, +days || 2)) * 86400e3))
    .filter((e) => !e.allDay && !e.todoId && e.end > now).slice(0, 40).map((e) => {
      const p = peopleFor(e);
      return {
        title: e.title, start: local(e.start), end: local(e.end), location: e.location || '',
        join: joinLink(e) || '',
        organizer: p?.organizer ? `${p.organizer.name} <${p.organizer.email}>` : '',
        attendees: (p?.attendees || []).map((a) => `${a.name || a.email}${a.email && a.name ? ` <${a.email}>` : ''}${a.response === 'declined' ? ' (declined)' : ''}`),
        docs: typeof docsForEvent === 'function' ? docsForEvent(e).map((d) => d.title) : [],
      };
    });
}

// All visible events in a range, merged across accounts. The same meeting in
// two inboxes shows once, with both account colours.
function eventsBetween(from, to) {
  const byKey = new Map();
  const feeds = CAL.feeds.length ? CAL.feeds : (DEMO ? DEMO_FEEDS : []);
  for (const f of feeds) {
    if (CAL.hidden.has(f.id)) continue;
    const list = f.demo ? demoEvents(f, from, to) : CAL.texts[f.id] ? parseFeed(CAL.texts[f.id], f, from, to) : [];
    for (const ev of list) {
      const key = `${ev.uid}|${ev.start.getTime()}`;
      const prev = byKey.get(key);
      if (prev) { if (!prev.feeds.includes(f.id)) prev.feeds.push(f.id); }
      else byKey.set(key, ev);
    }
  }
  if (!CAL.hidden.has('todo') && typeof todoEvents === 'function') for (const ev of todoEvents(from, to)) byKey.set(ev.uid, ev);
  return [...byKey.values()].sort((a, b) => a.start - b.start || b.end - a.end);
}
function feedById(id) { return id === 'todo' ? TODO_FEED : CAL.feeds.find((f) => f.id === id) || DEMO_FEEDS.find((f) => f.id === id); }

// ---------- Week view ----------
function startCalendar(item, v) {
  CAL.el = v.el;
  v.el.addEventListener('mousedown', () => focusId(item.id));
  v.el.addEventListener('click', onCalClick);
  paintCalendar(true);
  requestAnimationFrame(() => requestAnimationFrame(() => paintCalendar(true)));   // once it has a size
  if (Date.now() - CAL.loadedAt > 5 * 60e3) refreshCalendars();
}

function paintCalendar(scrollToNow = false) {
  const el = CAL.el;
  if (!el) return;
  const feeds = CAL.feeds.length ? CAL.feeds : (DEMO ? DEMO_FEEDS : []);
  if (!feeds.length) {
    el.innerHTML = `
      <div class="cal-empty">
        <h3>One calendar for all your accounts</h3>
        <p>For each Outlook account, publish its calendar and paste the ICS link here. It takes about a minute per account:</p>
        <ol>
          <li>Open that account in Desk (Mail 1, 2 or 3) and click the gear icon, then <b>Calendar</b>, then <b>Shared calendars</b>.</li>
          <li>Under <b>Publish a calendar</b>, pick <b>Calendar</b> and <b>Can view all details</b>, then <b>Publish</b>.</li>
          <li>Copy the <b>ICS</b> link (not the HTML one).</li>
        </ol>
        <button class="primary" data-cal="settings">Add accounts</button>
        <p class="cal-small">If Publish is greyed out, your organisation has turned it off. See the README for the alternative.</p>
      </div>`;
    return;
  }
  const scroller = el.querySelector('.cal-scroll');
  const keepScroll = scroller && !scrollToNow ? scroller.scrollTop : null;
  const days = [...Array(7)].map((_, i) => addDays(CAL.weekStart, i));
  const end = addDays(CAL.weekStart, 7);
  if (calIndex.length > 5000) calIndex = [];
  const events = eventsBetween(CAL.weekStart, end);
  const today = new Date();
  const monthLabel = (() => {
    const a = days[0], b = days[6];
    const f = (d, o) => d.toLocaleDateString('en-GB', o);
    return a.getMonth() === b.getMonth() ? f(a, { month: 'long', year: 'numeric' }) : `${f(a, { month: 'short' })} – ${f(b, { month: 'short', year: 'numeric' })}`;
  })();

  const legend = feeds.map((f) => `
    <button class="cal-chip${CAL.hidden.has(f.id) ? ' off' : ''}" data-feed="${f.id}" title="${CAL.errors[f.id] ? calEsc(CAL.errors[f.id]) : 'Show or hide'}">
      <i style="background:${f.color}"></i>${calEsc(f.name)}${CAL.errors[f.id] ? ' <b class="cal-warn">!</b>' : ''}
    </button>`).join('') + (typeof openTodos === 'function' && openTodos().some((t) => t.at) ? `
    <button class="cal-chip${CAL.hidden.has('todo') ? ' off' : ''}" data-feed="todo" title="Show or hide timed to-dos"><i style="background:${TODO_FEED.color}"></i>To-do</button>` : '');

  const allDay = days.map((d) => {
    const dEnd = addDays(d, 1);
    return `<div class="cal-ad-cell">${events.filter((e) => e.allDay && e.start < dEnd && e.end > d).map((e) => evChip(e)).join('')}</div>`;
  }).join('');

  const cols = days.map((d) => {
    const dEnd = addDays(d, 1);
    const dayEvents = events.filter((e) => !e.allDay && e.start < dEnd && e.end > d);
    const laid = layoutDay(dayEvents, d);
    const nowLine = sameDay(d, today)
      ? `<div class="cal-now" style="top:${(today.getHours() + today.getMinutes() / 60) * HOUR_PX}px"></div>` : '';
    return `<div class="cal-col${sameDay(d, today) ? ' today' : ''}">${laid.map(evBlock).join('')}${nowLine}</div>`;
  }).join('');

  el.innerHTML = `
    <div class="cal">
      <div class="cal-bar">
        <button class="pbtn" data-cal="prev" title="Previous week">‹</button>
        <button class="cal-today" data-cal="today">Today</button>
        <button class="pbtn" data-cal="next" title="Next week">›</button>
        <h3>${monthLabel}</h3>
        <div class="cal-legend">${legend}</div>
        <button class="pbtn" data-cal="refresh" title="Refresh">↻</button>
        <button class="cal-today" data-cal="settings">Accounts</button>
      </div>
      <div class="cal-head"><div class="cal-gutter"></div>${days.map((d) => `
        <div class="cal-dh${sameDay(d, today) ? ' today' : ''}"><span>${d.toLocaleDateString('en-GB', { weekday: 'short' })}</span><b>${d.getDate()}</b></div>`).join('')}
      </div>
      <div class="cal-allday"><div class="cal-gutter">all day</div>${allDay}</div>
      <div class="cal-scroll">
        <div class="cal-grid" style="height:${24 * HOUR_PX}px">
          <div class="cal-hours">${[...Array(24)].map((_, h) => `<span style="top:${h * HOUR_PX}px">${h ? String(h).padStart(2, '0') + ':00' : ''}</span>`).join('')}</div>
          ${cols}
        </div>
      </div>
    </div>`;
  const sc = el.querySelector('.cal-scroll');
  sc.scrollTop = keepScroll ?? Math.max(0, (Math.min(today.getHours(), 17) - 1.5) * HOUR_PX);
}

// Side-by-side layout for overlapping meetings in one day column.
function layoutDay(list, day) {
  const dayStart = day.getTime(), dayEnd = addDays(day, 1).getTime();
  const items = list.map((e) => ({
    e, s: Math.max(e.start.getTime(), dayStart), t: Math.min(Math.max(e.end.getTime(), e.start.getTime() + 15 * 60e3), dayEnd),
  }));
  const out = [];
  let cluster = [], clusterEnd = -1;
  const flush = () => {
    const colsEnd = [];
    for (const it of cluster) {
      let c = colsEnd.findIndex((end) => end <= it.s);
      if (c === -1) { c = colsEnd.length; colsEnd.push(0); }
      colsEnd[c] = it.t; it.col = c;
    }
    cluster.forEach((it) => { it.cols = colsEnd.length; out.push(it); });
    cluster = []; clusterEnd = -1;
  };
  for (const it of items) {
    if (cluster.length && it.s >= clusterEnd) flush();
    cluster.push(it); clusterEnd = Math.max(clusterEnd, it.t);
  }
  flush();
  return out.map((it) => ({ ...it, top: ((it.s - dayStart) / 3600e3) * HOUR_PX, height: ((it.t - it.s) / 3600e3) * HOUR_PX }));
}

let calIndex = [];
function evRef(e) { calIndex.push(e); return calIndex.length - 1; }
function evColours(e) { return e.feeds.map((id) => feedById(id)?.color || '#888'); }
function evBlock(it) {
  const e = it.e, [c, ...more] = evColours(e);
  const w = 100 / it.cols;
  const short = it.height < 34;
  return `<button class="cal-ev${e.end < new Date() ? ' past' : ''}${e.todoId ? ' cal-todo' : ''}${it.height < 22 ? ' tiny' : ''}" data-ev="${evRef(e)}"
      style="top:${it.top}px;height:${Math.max(it.height - 2, e.todoId ? 20 : 16)}px;left:calc(${it.col * w}% + 2px);width:calc(${w}% - 4px);--c:${c}">
      <b>${calEsc(e.title)}</b>${short ? '' : `<span>${hm(e.start)} – ${hm(e.end)}${e.location ? ' · ' + calEsc(e.location) : ''}</span>`}
      ${more.length ? `<i class="cal-more">${more.map((m) => `<u style="background:${m}"></u>`).join('')}</i>` : ''}
    </button>`;
}
function evChip(e) {
  return `<button class="cal-ad" data-ev="${evRef(e)}" style="--c:${evColours(e)[0]}">${calEsc(e.title)}</button>`;
}

function onCalClick(e) {
  const act = e.target.closest('[data-cal]')?.dataset.cal;
  if (act === 'prev') { CAL.weekStart = addDays(CAL.weekStart, -7); paintCalendar(); }
  if (act === 'next') { CAL.weekStart = addDays(CAL.weekStart, 7); paintCalendar(); }
  if (act === 'today') { CAL.weekStart = mondayOf(new Date()); paintCalendar(true); }
  if (act === 'refresh') { toast('Refreshing calendars…'); refreshCalendars(); }
  if (act === 'settings') openCalSettings();
  const chip = e.target.closest('[data-feed]');
  if (chip) {
    const id = chip.dataset.feed;
    CAL.hidden.has(id) ? CAL.hidden.delete(id) : CAL.hidden.add(id);
    saveCal(); paintCalendar(); paintNextUp();
  }
  const ev = e.target.closest('[data-ev]');
  if (ev) showEventCard(calIndex[+ev.dataset.ev], ev.getBoundingClientRect());
}

// ---------- Event details ----------
function joinLink(e) { return (`${e.location} ${e.description}`.match(JOIN_RE) || [])[0] || (e.todoId ? undefined : graphFor(e)?.join) || undefined; }
function showEventCard(e, rect) {
  if (!e) return;
  let card = document.getElementById('cal-card');
  if (!card) { card = document.createElement('div'); card.id = 'cal-card'; card.className = 'cal-card'; document.body.appendChild(card); }
  const when = e.allDay
    ? e.start.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
    : `${e.start.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${hm(e.start)} – ${hm(e.end)}`;
  const join = joinLink(e);
  let desc = e.description.replace(/_{5,}[\s\S]*$/, '').replace(JOIN_RE, '').trim().slice(0, 600);   // drop Teams boilerplate
  if (desc === e.location.trim() || /^(microsoft teams( meeting)?|teams|zoom|join( the meeting| here| now)?)[:\s]*$/i.test(desc)) desc = '';
  card.innerHTML = `
    <h4>${calEsc(e.title)}</h4>
    <div class="cal-when">${when}</div>
    <div class="cal-accts">${e.feeds.map((id) => { const f = feedById(id); return `<span><i style="background:${f?.color}"></i>${calEsc(f?.name)}</span>`; }).join('')}</div>
    ${e.location ? `<div class="cal-loc">${calEsc(e.location)}</div>` : ''}
    ${peopleHTML(e)}
    ${desc ? `<p>${calEsc(desc)}</p>` : ''}
    ${(() => { const ds = typeof docsForEvent === 'function' ? docsForEvent(e) : []; return ds.length ? `<div class="cal-docs">${ds.map((d) => `<button class="ghost" data-doc="${calEsc(d.id)}">▤ ${calEsc(d.title)}</button>`).join('')}</div>` : ''; })()}
    ${join ? `<div class="cal-join"><button class="primary" data-join="${calEsc(join)}">${typeof CALLS !== 'undefined' && CALLS.inDesk ? 'Join in Desk' : 'Join meeting'}</button>${typeof CALLS !== 'undefined' && CALLS.inDesk ? `<button class="ghost" data-joinapp="${calEsc(join)}" title="Open in the Teams or Zoom app instead">App</button>` : ''}</div>` : ''}
    ${e.todoId ? `<div class="cal-todo-btns"><button class="primary" data-tododone="${calEsc(e.todoId)}">Done</button><button class="ghost" data-todoedit="${calEsc(e.todoId)}">Change time</button></div>` : ''}`;
  card.hidden = false;
  const x = Math.min(rect.right + 8, innerWidth - 340), y = Math.min(rect.top, innerHeight - card.offsetHeight - 16);
  card.style.left = (x < rect.right ? Math.max(8, rect.left - 340) : x) + 'px';
  card.style.top = Math.max(8, y) + 'px';
  card.onclick = (ev) => {
    const j = ev.target.closest('[data-join]'); if (j) { card.hidden = true; joinCall(e, j.dataset.join); }
    const ja = ev.target.closest('[data-joinapp]'); if (ja) { card.hidden = true; openExternal(ja.dataset.joinapp); }
    const dc = ev.target.closest('[data-doc]'); if (dc) { card.hidden = true; openDoc(dc.dataset.doc); }
    const cp = ev.target.closest('[data-copy]'); if (cp) { navigator.clipboard.writeText(cp.dataset.copy); toast('Email address copied'); }
    const rc = ev.target.closest('[data-reconnect]');
    if (rc) {
      card.hidden = true;
      const profile = rc.dataset.reconnect;
      window.desk.email.addMicrosoft({ profile, partition: profile ? `persist:desk-${profile}` : '' }).then((r) => {
        toast(r.ok ? 'Connected. Meeting attendees will show in a moment.' : r.error);
        if (r.ok) loadPeople();
      });
    }
    const done = ev.target.closest('[data-tododone]');
    if (done) { const t = TODO.items.find((x) => x.id === done.dataset.tododone); if (t) { t.done = true; t.doneAt = Date.now(); saveTodos(); paintTodos(); toast('Done'); } card.hidden = true; }
    const edit = ev.target.closest('[data-todoedit]');
    if (edit) { card.hidden = true; toggleTodo(true); const row = drawer.querySelector(`.todo-row[data-id="${edit.dataset.todoedit}"]`); const t = TODO.items.find((x) => x.id === edit.dataset.todoedit); if (row && t) editWhen(row, t); }
  };
}
document.addEventListener('mousedown', (e) => {
  const card = document.getElementById('cal-card');
  if (card && !card.hidden && !e.target.closest('#cal-card') && !e.target.closest('[data-ev]')) card.hidden = true;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const c = document.getElementById('cal-card'); if (c) c.hidden = true; } });

// ---------- Home: next up ----------
function paintNextUp() {
  if (typeof renderNav === 'function' && typeof S !== 'undefined') renderNav();   // keeps "next meeting" fresh in the sidebar
  const box = document.getElementById('next-up');
  if (!box) return;
  const now = new Date();
  const list = eventsBetween(now, addDays(mondayOf(now), 14)).filter((e) => !e.allDay && e.end > now).slice(0, 3);
  if (!list.length) { box.innerHTML = ''; return; }
  calIndex = calIndex.length > 5000 ? [] : calIndex;
  box.innerHTML = list.map((e) => {
    const live = e.start <= now;
    const day = sameDay(e.start, now) ? '' : e.start.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ';
    const join = joinLink(e);
    return `<button class="nu" data-ev="${evRef(e)}" style="--c:${evColours(e)[0]}">
      <span class="nu-time">${live ? 'Now' : day + hm(e.start)}</span><span class="nu-title">${calEsc(e.title)}</span>
      ${typeof docsForEvent === 'function' && docsForEvent(e).length ? '<span class="nu-doc" title="Has a crib sheet">▤</span>' : ''}${join ? `<span class="nu-join" data-join="${calEsc(join)}">Join</span>` : ''}</button>`;
  }).join('');
}
document.addEventListener('click', (e) => {
  const nu = e.target.closest('#next-up [data-ev]');
  if (!nu) return;
  const j = e.target.closest('[data-join]');
  if (j) joinCall(calIndex[+nu.dataset.ev], j.dataset.join);
  else showEventCard(calIndex[+nu.dataset.ev], nu.getBoundingClientRect());
});

// ---------- Account settings ----------
function openCalSettings() {
  let ov = document.getElementById('cal-settings');
  if (!ov) {
    ov = document.createElement('div'); ov.id = 'cal-settings'; ov.className = 'overlay';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) ov.hidden = true; });
  }
  const draft = CAL.feeds.map((f) => ({ ...f }));
  if (!draft.length) {
    const mails = (typeof S !== 'undefined' ? S.apps : []).filter((a) => a.profile);
    (mails.length ? mails : [{ name: 'Work' }]).forEach((m, i) => draft.push({ id: 'f' + Math.random().toString(36).slice(2, 8), name: m.name, url: '', color: m.color || CAL_COLOURS[i % CAL_COLOURS.length] }));
  }
  const mailApps = (typeof S !== 'undefined' ? S.apps : []).filter((a) => a.profile);
  const mailOpts = (f) => `<option value="">Calls: match by name</option>${mailApps.map((m) => `<option value="${calEsc(m.profile)}"${f.profile === m.profile ? ' selected' : ''}>Calls: ${calEsc(m.name)}</option>`).join('')}`;
  const row = (f) => `
    <div class="cal-row" data-id="${f.id}">
      <input type="color" value="${f.color}" name="color" title="Colour">
      <input name="name" value="${calEsc(f.name)}" placeholder="Account name">
      <input name="url" value="${calEsc(f.url)}" placeholder="Published ICS link (https://outlook.office365.com/owa/calendar/…/calendar.ics)">
      <select name="profile" title="Teams calls from this calendar open signed in as">${mailOpts(f)}</select>
      <button type="button" class="pbtn" data-rm title="Remove">×</button>
    </div>`;
  ov.innerHTML = `
    <form class="modal cal-modal">
      <h2>Calendar accounts</h2>
      <p class="cal-small">Paste each account's published ICS link. In Outlook: gear icon, then Calendar, then Shared calendars, then Publish a calendar ("Can view all details"), then copy the ICS link.</p>
      <div class="cal-rows">${draft.map(row).join('')}</div>
      <button type="button" class="ghost" data-add>+ Add account</button>
      <div class="modal-actions"><button type="button" class="ghost" data-cancel>Cancel</button><button class="primary">Save</button></div>
    </form>`;
  ov.hidden = false;
  ov.querySelector('[name=url]')?.focus();
  const form = ov.querySelector('form');
  form.onclick = (e) => {
    if (e.target.closest('[data-rm]')) e.target.closest('.cal-row').remove();
    if (e.target.closest('[data-cancel]')) ov.hidden = true;
    if (e.target.closest('[data-add]')) {
      const n = form.querySelectorAll('.cal-row').length;
      form.querySelector('.cal-rows').insertAdjacentHTML('beforeend', row({ id: 'f' + Math.random().toString(36).slice(2, 8), name: '', url: '', color: CAL_COLOURS[n % CAL_COLOURS.length] }));
    }
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    CAL.feeds = [...form.querySelectorAll('.cal-row')].map((r) => ({
      id: r.dataset.id, name: r.querySelector('[name=name]').value.trim() || 'Calendar',
      url: r.querySelector('[name=url]').value.trim(), color: r.querySelector('[name=color]').value,
      profile: r.querySelector('[name=profile]')?.value || '',
    })).filter((f) => f.url);
    CAL.texts = {}; CAL.errors = {};
    saveCal(); ov.hidden = true;
    paintCalendar(true); refreshCalendars();
  };
}

// Check for changes every 10 minutes (Outlook updates published calendars every so often, not instantly).
setInterval(() => { if (CAL.feeds.length) refreshCalendars(); }, 10 * 60e3);
setTimeout(() => { if (CAL.feeds.length) refreshCalendars(); else paintNextUp(); }, 300);
setInterval(paintNextUp, 60e3);

// ---------- Preview data (browser preview only) ----------
const DEMO_FEEDS = [
  { id: 'd1', name: 'Work', color: '#4f8cf0', demo: true },
  { id: 'd2', name: 'Consulting', color: '#e0567a', demo: true },
  { id: 'd3', name: 'Personal', color: '#3fae6a', demo: true },
];
function demoEvents(feed, from, to) {
  const plan = {
    d1: [[0, 9, 0.5, 'Team stand-up', 'Microsoft Teams Meeting https://teams.microsoft.com/l/meetup-join/x', [0, 1, 2, 3, 4]], [1, 14, 1.5, 'Q1 forecast review', 'Board room'], [3, 11, 1, 'Pricing deck dry run', 'https://teams.microsoft.com/l/x'], [2, 16, 1, 'Investor call', 'Teams https://teams.microsoft.com/l/y']],
    d2: [[0, 11, 1, 'Client kickoff', 'Teams https://teams.microsoft.com/l/z'], [2, 10, 2, 'Workshop', 'Client office'], [4, 15, 1, 'Weekly report due', ''], [1, 14.5, 1, 'Scoping call', 'Zoom https://zoom.us/j/123']],
    d3: [[1, 18.5, 1.5, 'Gym', ''], [3, 19, 2, 'Dinner with Sam', 'Dishoom'], [5, 10, 2, 'Football', ''], [4, 12.5, 1, 'Dentist', 'High St']],
  }[feed.id] || [];
  const week = mondayOf(from), out = [];
  for (const [day, h, len, title, loc, repeat] of plan) {
    for (const d of repeat || [day]) {
      const start = addDays(week, d); start.setHours(Math.floor(h), (h % 1) * 60);
      const end = new Date(start.getTime() + len * 3600e3);
      if (end > from && start < to) out.push({ uid: feed.id + title + d, title, start, end, allDay: false, location: loc.replace(JOIN_RE, '').trim() || (JOIN_RE.test(loc) ? 'Microsoft Teams' : ''), description: loc, feeds: [feed.id] });
    }
  }
  if (feed.id === 'd2') {
    const s = addDays(week, 3), e = addDays(week, 5);
    if (e > from && s < to) out.push({ uid: 'trip', title: 'Edinburgh trip', start: s, end: e, allDay: true, location: '', description: '', feeds: ['d2'] });
  }
  if (feed.id === 'd1') {   // the same meeting in two inboxes, merged into one
    out.forEach((x) => { if (x.title === 'Q1 forecast review') x.uid = 'shared'; });
  }
  if (feed.id === 'd2') {
    const s = addDays(week, 1); s.setHours(14);
    if (s > from && s < to) out.push({ uid: 'shared', title: 'Q1 forecast review', start: s, end: new Date(s.getTime() + 5400e3), allDay: false, location: 'Board room', description: '', feeds: ['d2'] });
  }
  return out;
}
