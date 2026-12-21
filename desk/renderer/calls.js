// Desk: video calls inside Desk. "Join" opens the meeting in a pane, signed in
// with the right work account, puts the meeting's crib sheet (a doc) beside it,
// and starts your notetaker.
'use strict';

const CALL_STORE = 'desk.calls.v1';
const CALLS = { inDesk: true, notetaker: 'granola', ...JSON.parse(localStorage.getItem(CALL_STORE) || '{}') };
const saveCalls = () => localStorage.setItem(CALL_STORE, JSON.stringify({ inDesk: CALLS.inDesk, notetaker: CALLS.notetaker }));
const NOTETAKERS = { granola: 'Granola', grok: 'Grok Bot', none: 'No notetaker' };

// Zoom's own web page for a meeting, so it runs in Desk rather than the Zoom app.
function callUrl(link) {
  const z = link.match(/^https:\/\/([\w-]+\.)?zoom\.us\/j\/(\d+)(?:\?(.*))?$/i);
  if (z) {
    const pwd = new URLSearchParams(z[3] || '').get('pwd');
    return `https://app.zoom.us/wc/${z[2]}/join${pwd ? `?pwd=${encodeURIComponent(pwd)}` : ''}`;
  }
  return link;
}
// Which signed-in mail profile to join from: the one set for the event's
// calendar, else the mail app with the same name, else Mail 1.
function profileForEvent(e) {
  const feed = e?.feeds?.map((id) => feedById(id)).find(Boolean);
  const mails = S.apps.filter((a) => a.profile);
  if (feed?.profile && mails.some((m) => m.profile === feed.profile)) return feed.profile;
  const byName = feed && mails.find((m) => m.name.toLowerCase() === String(feed.name).toLowerCase());
  return (byName || mails[0])?.profile;
}

async function joinCall(e, link) {
  if (!CALLS.inDesk || !window.desk?.calls) { openExternal(link); return; }
  if (!/teams\.(microsoft|live)\.com|zoom\.us|meet\.google\.com/i.test(link)) { openExternal(link); return; }
  const media = await window.desk.calls.prepare().catch(() => ({}));
  if (media.microphone === 'denied') toast('Desk can’t use your microphone. Allow it in System Settings, Privacy & Security, Microphone.');
  const tab = openUrl(callUrl(link), {}, profileForEvent(e));
  if (tab) { tab.name = e?.title ? `Call: ${e.title}` : 'Call'; tab.call = true; renderNav(); }
  // The crib sheet for this meeting goes beside the call.
  const doc = e && typeof docsForEvent === 'function' ? docsForEvent(e)[0] : null;
  if (doc) {
    openDoc(doc.id, { split: true });
    if (tab) show(tab.id);          // keep the call focused
  }
  startNotetaker(link);
}
async function startNotetaker(link) {
  if (CALLS.notetaker === 'granola') {
    const r = await window.desk.launch('Granola');
    toast(r.ok ? 'Granola is open. It takes notes from your Mac’s audio, so check it has started.' : 'Couldn’t find the Granola app.');
  }
  if (CALLS.notetaker === 'grok') {
    await navigator.clipboard.writeText(link).catch(() => {});
    const r = await window.desk.launch('Grok Bot');
    toast(r.ok ? 'Grok Bot is open and the meeting link is copied. Paste it in, or ask Grok Bot to “join my meeting” (it can find it in Desk).' : 'Couldn’t find the Grok Bot app.');
  }
}

// ---------- Settings ----------
function openCallSettings() {
  let ov = document.getElementById('call-settings');
  if (!ov) {
    ov = document.createElement('div'); ov.id = 'call-settings'; ov.className = 'overlay';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) ov.hidden = true; });
  }
  ov.innerHTML = `<form class="modal call-modal"><h2>Calls</h2>
    <label class="call-row"><span>Join meetings</span><select name="inDesk"><option value="1"${CALLS.inDesk ? ' selected' : ''}>Inside Desk</option><option value="0"${CALLS.inDesk ? '' : ' selected'}>In the Teams or Zoom app</option></select></label>
    <label class="call-row"><span>When a call starts, open</span><select name="notetaker">${Object.entries(NOTETAKERS).map(([k, v]) => `<option value="${k}"${CALLS.notetaker === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
    <p class="cal-small">Teams opens signed in with the Outlook login that goes with that calendar (set in Calendar accounts). A crib sheet saved for the meeting opens beside the call.</p>
    <div class="modal-actions"><button type="button" class="ghost" data-cancel>Cancel</button><button class="primary">Save</button></div></form>`;
  ov.hidden = false;
  const f = ov.querySelector('form');
  f.querySelector('[data-cancel]').onclick = () => { ov.hidden = true; };
  f.onsubmit = (e) => {
    e.preventDefault();
    CALLS.inDesk = f.inDesk.value === '1';
    CALLS.notetaker = f.notetaker.value;
    saveCalls(); ov.hidden = true; toast('Saved');
  };
}

// ---------- Sharing your screen ----------
// Teams asks to share; Desk shows your screens and windows to pick from.
window.desk?.calls?.onPickScreen((sources) => {
  let ov = document.getElementById('screen-pick');
  if (!ov) { ov = document.createElement('div'); ov.id = 'screen-pick'; ov.className = 'overlay'; document.body.appendChild(ov); }
  ov.innerHTML = `<div class="modal pick-modal"><h2>Share your screen</h2><div class="pick-grid">${sources.map((s) => `
    <button class="pick" data-id="${dEsc(s.id)}"><img src="${s.thumb}" alt=""><span>${dEsc(s.name)}</span></button>`).join('')}</div>
    <div class="modal-actions"><button class="ghost" data-cancel>Cancel</button></div></div>`;
  ov.hidden = false;
  ov.onclick = (e) => {
    const b = e.target.closest('[data-id]');
    if (b) { ov.hidden = true; window.desk.calls.picked(b.dataset.id); }
    if (e.target.closest('[data-cancel]') || e.target === ov) { ov.hidden = true; window.desk.calls.picked(null); }
  };
});
