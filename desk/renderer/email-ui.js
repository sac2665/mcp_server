// Desk: connected email accounts, to-do suggestions from email, and the settings for both.
'use strict';

let EM = { accounts: [], suggestions: [], deliveries: [], ai: { enabled: true, autoAdd: false }, hasAiKey: false, msClientId: '', running: false, lastRun: 0, aiError: '' };
const emApi = () => (DEMO ? null : window.desk?.email);

function emailState(st) {
  EM = st;
  setDeliveries(st);
  paintSuggestions();
  const ov = document.getElementById('email-set');
  // Repaint the settings if open, unless you're typing in them.
  if (ov && !ov.hidden && !(ov.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName))) paintEmailSettings();
}

// ---------- Suggestions (to-do drawer and home) ----------
function sugRow(s) {
  const due = s.due ? `<span class="sg-due${s.priority === 'high' ? ' hi' : ''}">${esc(s.due)}</span>` : (s.priority === 'high' ? '<span class="sg-due hi">Soon</span>' : '');
  return `<div class="sg-row" data-sg="${esc(s.id)}" title="${esc(s.why || '')}">
    <div class="sg-body"><div class="sg-task">${esc(s.task)}${due}</div>
      <div class="sg-from">${esc(s.from)}${s.subject ? ` · ${esc(s.subject)}` : ''}</div></div>
    <div class="sg-acts">
      ${s.link ? '<button class="sg-btn" data-sa="open" title="Open the email">↗</button>' : ''}
      <button class="sg-btn add" data-sa="add" title="Add to to-do">+</button>
      <button class="sg-btn" data-sa="dismiss" title="Not needed">×</button>
    </div></div>`;
}
function paintSuggestions() {
  const list = EM.suggestions.slice().sort((a, b) => (b.priority === 'high') - (a.priority === 'high') || b.date - a.date);
  const status = EM.running ? 'Checking…' : EM.lastRun ? `Checked ${new Date(EM.lastRun).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '';
  const warn = EM.aiError ? `<div class="sg-warn" data-sa="settings">⚠ ${esc(EM.aiError)}</div>` : '';
  const head = (n) => `<div class="sg-head"><span>From your email${n ? ` · ${n}` : ''}</span><span class="sg-status">${status}</span>
    ${n > 3 ? '<button class="todo-link" data-sa="clearall" title="Dismiss all suggestions">Clear all</button>' : ''}<button class="todo-link" data-sa="check" title="Check now">↻</button><button class="todo-link" data-sa="settings" title="Email accounts">⚙</button></div>`;

  const drawerBox = document.getElementById('todo-suggest');
  if (drawerBox) {
    if (!EM.accounts.length) drawerBox.innerHTML = `<button class="todo-link sg-setup" data-sa="settings">✦ Get to-do suggestions from your email</button>`;
    else if (!EM.hasAiKey || !EM.ai.enabled) drawerBox.innerHTML = `<button class="todo-link sg-setup" data-sa="settings">✦ Add a Claude API key to get to-do suggestions from your email</button>`;
    else drawerBox.innerHTML = head(list.length) + warn + (list.length ? `<div class="sg-list">${list.map(sugRow).join('')}</div>` : '<div class="sg-none">Nothing new needs you.</div>');
  }
  const homeBox = document.getElementById('home-suggest');
  if (homeBox) {
    homeBox.hidden = !(list.length || EM.aiError);
    homeBox.innerHTML = head(list.length) + warn + `<div class="sg-list">${list.slice(0, 4).map(sugRow).join('')}</div>`
      + (list.length > 4 ? `<button class="todo-link" data-sa="drawer">${list.length - 4} more in your to-do list <kbd>⌘J</kbd></button>` : '');
  }
}

function addSuggestion(s) {
  // New ones go at the top, so they show on Home (which lists the first five).
  addTodo(s.due ? `${s.task} (by ${s.due})` : s.task, { top: true, source: s.link ? { url: s.link, title: `Email from ${s.from}`, profile: s.profile } : { title: `email from ${s.from}` } });
}

document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-sa]')?.dataset.sa;
  if (!act) return;
  const id = e.target.closest('[data-sg]')?.dataset.sg;
  const s = EM.suggestions.find((x) => x.id === id);
  if (act === 'settings') openEmailSettings();
  if (act === 'check') checkEmailNow();
  if (act === 'clearall' && confirm(`Dismiss all ${EM.suggestions.length} suggestions? Your to-do list isn't affected.`)) {
    const ids = EM.suggestions.map((x) => x.id);
    EM.suggestions = []; paintSuggestions();
    ids.forEach((i) => emApi()?.mark(i, 'dismissed'));
  }
  if (act === 'drawer') toggleTodo(true);
  if (act === 'open' && s?.link) openUrl(s.link, {}, s.profile || undefined);
  if ((act === 'add' || act === 'dismiss') && s) {
    if (act === 'add') { addSuggestion(s); toast('Added to your to-do list'); }
    EM.suggestions = EM.suggestions.filter((x) => x !== s);
    paintSuggestions();
    emApi()?.mark(s.id, act === 'add' ? 'added' : 'dismissed');
  }
});

async function checkEmailNow() {
  if (!emApi()) { toast('Email checking works in the Desk app'); return; }
  if (!EM.accounts.length) { openEmailSettings(); return; }
  toast('Checking your email…');
  const r = await emApi().run();
  if (!r.ok) toast(r.error);
}

// ---------- Settings ----------
function mailApps() { return S.apps.filter((a) => a.kind === 'web' && a.profile && /outlook|office|microsoft/i.test(a.url || '')); }

function openEmailSettings() {
  let ov = document.getElementById('email-set');
  if (!ov) {
    ov = document.createElement('div'); ov.id = 'email-set'; ov.className = 'overlay';
    document.body.appendChild(ov);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) ov.hidden = true; });
    ov.addEventListener('click', emailSettingsClick);
    ov.addEventListener('change', emailSettingsChange);
  }
  ov.hidden = false;
  paintEmailSettings();
}

function paintEmailSettings(note = '') {
  const ov = document.getElementById('email-set');
  const acct = (a) => `<li class="em-acct"><span class="em-type">${a.type === 'gmail' ? 'Gmail' : 'Microsoft'}</span>
      <span class="em-addr"><span>${esc(a.email)}${a.profile ? ` <small>· opens in ${esc(S.apps.find((x) => x.profile === a.profile)?.name || a.profile)}</small>` : ''}</span>
        ${a.error ? `<small class="em-err">${esc(a.error)}</small>` : a.lastOk ? `<small>Checked ${new Date(a.lastOk).toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</small>` : '<small>Not checked yet</small>'}</span>
      <button class="hc-link" data-em="remove" data-id="${esc(a.id)}">Remove</button></li>`;
  const mails = mailApps();
  ov.innerHTML = `<div class="modal em-modal">
    <h2>Email accounts</h2>
    <p class="em-lead">Desk reads your email straight from Microsoft and Google, read-only, to find deliveries and things you need to do. Nothing is stored on your Mac apart from what's shown here.</p>
    ${note ? `<p class="em-note">${esc(note)}</p>` : ''}
    <ul class="em-list">${EM.accounts.map(acct).join('') || '<li class="em-empty">No accounts connected yet.</li>'}</ul>

    <details class="em-sec" ${EM.accounts.some((a) => a.type === 'microsoft') ? '' : 'open'}>
      <summary>Add a Microsoft 365 account</summary>
      ${EM.msClientId ? '' : `<p>One-off setup: Microsoft needs Desk to have an app ID in your organisation.</p>
      <ol>
        <li>Go to <a data-em="link" href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade">entra.microsoft.com</a>, then App registrations, New registration.</li>
        <li>Name it <b>Desk</b>. Under Supported account types pick <b>Accounts in any organizational directory</b>.</li>
        <li>Under Redirect URI choose <b>Public client/native (mobile &amp; desktop)</b> and paste <code>https://login.microsoftonline.com/common/oauth2/nativeclient</code></li>
        <li>Click Register, then copy the <b>Application (client) ID</b> into the box below.</li>
      </ol>
      <p class="em-small">If your organisation blocks this, ask IT to register it or to approve Desk reading mail (Mail.Read).</p>`}
      <label class="em-field">Microsoft app ID <input name="msClientId" value="${esc(EM.msClientId)}" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" spellcheck="false"></label>
      <label class="em-field">Opens in
        <select name="msProfile">${mails.map((a) => `<option value="${esc(a.profile)}">${esc(a.name)}</option>`).join('')}<option value="">A new tab</option></select></label>
      <button class="primary" data-em="ms">Sign in with Microsoft</button>
      <p class="em-small">Sign in with the account that belongs to the mail app you picked. Repeat for each account.</p>
    </details>

    <details class="em-sec" ${EM.accounts.some((a) => a.type === 'gmail') ? '' : 'open'}>
      <summary>Add a Gmail account</summary>
      <p>Google needs an app password for this (2-Step Verification has to be on). Make one at <a data-em="link" href="https://myaccount.google.com/apppasswords">myaccount.google.com/apppasswords</a>, call it Desk, and paste the 16 letters here.</p>
      <label class="em-field">Gmail address <input name="gmEmail" type="email" placeholder="you@gmail.com" spellcheck="false"></label>
      <label class="em-field">App password <input name="gmPass" type="password" placeholder="xxxx xxxx xxxx xxxx" autocomplete="off"></label>
      <button class="primary" data-em="gm">Connect Gmail</button>
    </details>

    <details class="em-sec" ${EM.hasAiKey ? '' : 'open'}>
      <summary>To-do suggestions (Claude)</summary>
      <p>Claude reads new emails from the last two days and suggests to-dos, like replying to someone or posting an eBay sale. Each check sends the text of new emails to Anthropic's API. Order and delivery emails stay on your Mac. Get a key at <a data-em="link" href="https://platform.claude.com/settings/keys">platform.claude.com</a>.</p>
      <label class="em-field">Claude API key <input name="aiKey" type="password" placeholder="${EM.hasAiKey ? 'Saved. Paste a new one to replace it' : 'sk-ant-…'}" autocomplete="off"></label>
      <button class="ghost" data-em="key">${EM.hasAiKey ? 'Replace key' : 'Save key'}</button>${EM.hasAiKey ? ' <button class="hc-link" data-em="nokey">Remove key</button>' : ''}
      <label class="em-check"><input type="checkbox" name="aiEnabled" ${EM.ai.enabled ? 'checked' : ''}> Suggest to-dos from my email</label>
      <label class="em-check"><input type="checkbox" name="autoAdd" ${EM.ai.autoAdd ? 'checked' : ''}> Add them to my list straight away (instead of asking first)</label>
      ${EM.aiError ? `<p class="em-err">${esc(EM.aiError)}</p>` : ''}
    </details>
    <details class="em-sec" open>
      <summary>Always add to my to-do list</summary>
      <p>Every new email from these goes straight on your list, without asking. Match a sender's name, address or domain, or words in the subject. One per line.</p>
      <textarea class="em-always" name="alwaysAdd" rows="3" placeholder="Suma Forms">${esc((EM.alwaysAdd || []).join('\n'))}</textarea>
    </details>

    <div class="modal-actions"><button class="ghost" data-em="check">${EM.running ? 'Checking…' : 'Check now'}</button><button class="primary" data-em="close">Done</button></div>
  </div>`;
}

async function emCall(promise, okNote) {
  const r = await promise;
  if (!r?.ok) { paintEmailSettings(r?.error || 'Something went wrong'); return null; }
  if (okNote) paintEmailSettings(okNote);
  return r.value;
}

async function emailSettingsClick(e) {
  const btn = e.target.closest('[data-em]');
  if (!btn) return;
  const ov = document.getElementById('email-set');
  const val = (n) => ov.querySelector(`[name="${n}"]`)?.value.trim() || '';
  const a = btn.dataset.em;
  if (a === 'link') { e.preventDefault(); openUrl(btn.getAttribute('href')); ov.hidden = true; return; }
  if (a === 'close') { ov.hidden = true; return; }
  const api = emApi();
  if (!api) { paintEmailSettings('This works in the Desk app, not the browser preview.'); return; }
  if (a === 'ms') {
    if (val('msClientId') !== EM.msClientId) await api.settings({ msClientId: val('msClientId') });
    const profile = val('msProfile');
    btn.disabled = true; btn.textContent = 'Waiting for Microsoft…';
    const email = await emCall(api.addMicrosoft({ profile, partition: profile ? `persist:desk-${profile}` : '' }));
    if (email) { paintEmailSettings(`Connected ${email}. Checking it now…`); api.run(); }
  }
  if (a === 'gm') {
    btn.disabled = true; btn.textContent = 'Checking…';
    const email = await emCall(api.addGmail({ email: val('gmEmail'), password: ov.querySelector('[name="gmPass"]').value }));
    if (email) { paintEmailSettings(`Connected ${email}. Checking it now…`); api.run(); }
  }
  if (a === 'key') {
    const k = val('aiKey');
    if (!k) { paintEmailSettings('Paste your Claude API key first.'); return; }
    await emCall(api.settings({ anthropicKey: k }), 'Key saved. It is encrypted with your Mac\'s keychain.');
  }
  if (a === 'nokey') await emCall(api.settings({ anthropicKey: '' }), 'Key removed.');
  if (a === 'remove') { if (confirm('Disconnect this account from Desk?')) await emCall(api.remove(btn.dataset.id), 'Account removed.'); }
  if (a === 'check') { if (!EM.accounts.length) paintEmailSettings('Add an account first.'); else { api.run(); } }
}

function emailSettingsChange(e) {
  const n = e.target.name;
  if (n === 'alwaysAdd') emApi()?.settings({ alwaysAdd: e.target.value.split('\n') });
  if (n === 'aiEnabled' || n === 'autoAdd') emApi()?.settings({ ai: { [n === 'aiEnabled' ? 'enabled' : 'autoAdd']: e.target.checked } });
}

// ---------- Start ----------
function demoEmail() {
  const h = (n) => Date.now() - n * 3600e3;
  return { ...EM, accounts: [{ id: 'ms:demo', type: 'microsoft', email: 'suma@example.com', profile: 'mail1', lastOk: h(0.2) }, { id: 'gm:demo', type: 'gmail', email: 'me@gmail.com', lastOk: h(0.2) }],
    hasAiKey: true, msClientId: 'demo', lastRun: h(0.2), deliveries: [],
    suggestions: [
      { id: 's1', task: 'Reply to Sam Patel about the Q1 numbers', why: 'Sam asked if the figures can be ready for Thursday.', due: 'Thu', priority: 'high', from: 'Sam Patel', subject: 'Q1 numbers', link: 'https://outlook.office.com/mail/', profile: 'mail1', date: h(3) },
      { id: 's2', task: 'Post the eBay order to J. Smith', why: 'Your item sold and needs posting within 2 working days.', due: null, priority: 'normal', from: 'eBay', subject: 'You made a sale: Vintage lamp', link: 'https://mail.google.com/', date: h(5) },
      { id: 's3', task: 'Send Priya the signed contract', why: 'Priya asked for the signed copy back.', due: '23 Dec', priority: 'normal', from: 'Priya Shah', subject: 'Contract for January', link: 'https://outlook.office.com/mail/', profile: 'mail2', date: h(20) },
    ] };
}

(async () => {
  if (DEMO) { emailState(demoEmail()); return; }
  const api = emApi();
  if (!api) return;
  api.onState(emailState);
  api.onAutoAdded((list) => {
    list = list.filter((x) => x.task?.trim());
    if (!list.length) return;
    list.forEach(addSuggestion);
    toast(list.length === 1 ? `Added to your to-do list: ${list[0].task}` : `${list.length} to-dos added from your email, at the top of your list`);
  });
  emailState(await api.state());
})();
