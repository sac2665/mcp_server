// Deliveries: reads order and shipping emails that Apple Mail has downloaded
// to this Mac (~/Library/Mail), and works out what is coming and when.
// Read-only, local only. Needs Full Disk Access, like login codes.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

let simpleParser = null;
try { ({ simpleParser } = require('mailparser')); } catch { /* run npm install */ }

const DAY = 86400e3;
const LOOKBACK_DAYS = 30;

// ---------- Finding the emails ----------
function mailRoot() {
  const base = process.env.DESK_MAIL_ROOT || path.join(os.homedir(), 'Library', 'Mail');
  let dirs;
  try { dirs = fs.readdirSync(base); } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EACCES') return { error: 'permission' };
    return { error: 'nomail' };
  }
  const v = dirs.filter((d) => /^V\d+$/.test(d)).sort((a, b) => +b.slice(1) - +a.slice(1))[0];
  return v ? { root: path.join(base, v) } : { error: 'nomail' };
}
const SKIP_BOX = /\/(Trash|Deleted (Items|Messages)|Junk|Spam|Bin|Sent( Items| Messages| Mail)?|Drafts|Outbox)\.mbox\//i;
function recentFiles(root) {
  return new Promise((resolve) => {
    execFile('find', [root, '-name', '*.emlx', '-mtime', `-${LOOKBACK_DAYS}`], { maxBuffer: 64 << 20 }, (_err, out) => {
      resolve(String(out || '').split('\n').filter((p) => p && !SKIP_BOX.test(p)));
    });
  });
}

// ---------- Is this email about a delivery? ----------
const SHIP = /(dispatch|shipped|shipping|on (its|the|your) way|out for delivery|delivered|deliver(y|ing)|arriv(ing|es|al)|parcel|package|tracking|track your|order (confirm|received|placed|update)|order\b[^:]{0,20}\b(confirm|received|placed)|your order|ordered:|collect(ion|ed)? from)/i;
const PROMO = /(\d+\s?% off|\bsale\b|\bdeals?\b|newsletter|\boffers?\b|webinar|review your|rate your|how did we do|feedback|survey|tell us what|recommended for you|back in stock|price drop|black friday|cyber monday|\bwin\b|competition)/i;
function headerOf(head, name) {
  const m = head.match(new RegExp(`^${name}:[ \\t]*((?:.*)(?:\\r?\\n[ \\t].*)*)`, 'im'));
  return m ? decodeWords(m[1].replace(/\r?\n[ \t]+/g, ' ')) : '';
}
function decodeWords(s) {   // =?UTF-8?B?...?= / =?UTF-8?Q?...?=
  return s.replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_m, _cs, enc, txt) => {
    try {
      if (enc.toLowerCase() === 'b') return Buffer.from(txt, 'base64').toString('utf8');
      return Buffer.from(txt.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (_x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
    } catch { return txt; }
  }).replace(/\?=\s+=\?/g, '');
}
function looksLikeDelivery(subject) {
  if (!subject || /^(re|fwd?|aw):/i.test(subject)) return false;
  return SHIP.test(subject) && !PROMO.test(subject);
}

// ---------- Pulling the details out ----------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MON = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WD = '(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?';
const DATE = `(today|tomorrow|${WD}(?:,?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:\\s+${MON})?)?|\\d{1,2}(?:st|nd|rd|th)?\\s+${MON}(?:\\s+\\d{4})?|${MON}\\s+\\d{1,2}(?:st|nd|rd|th)?)`;
const ETA_PATTERNS = [
  new RegExp(`(?:(?:expected|estimated|scheduled) delivery(?: date)?|arriv(?:ing|es|e|al)|due|expected|estimated delivery|delivery (?:date|estimate|by)|will be delivered|deliver(?:ing|ed)? (?:on|by)?|get it)\\s*(?:on|by|date|:|-)?\\s*(?:\\d{1,2}(?:st|nd|rd|th)?\\s*[-–]\\s*)?${DATE}`, 'i'),
  new RegExp(`${DATE}\\s*(?:between|by)\\s+\\d`, 'i'),
];
function resolveDate(txt, sent) {
  const t = txt.toLowerCase().trim();
  const base = new Date(sent); base.setHours(12, 0, 0, 0);
  if (t === 'today') return base;
  if (t === 'tomorrow') return new Date(+base + DAY);
  const dm = t.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)(?:\s+(\d{4}))?/) || t.match(/([a-z]+)\s+(\d{1,2})/);
  if (dm) {
    let day, mon, year;
    if (/^\d/.test(dm[1])) { day = +dm[1]; mon = MONTHS.indexOf(dm[2].slice(0, 3)); year = dm[3] ? +dm[3] : null; }
    else { mon = MONTHS.indexOf(dm[1].slice(0, 3)); day = +dm[2]; }
    if (mon >= 0) {
      const d = new Date(year || base.getFullYear(), mon, day, 12);
      if (!year && d < +base - 60 * DAY) d.setFullYear(d.getFullYear() + 1);
      return d;
    }
  }
  const wd = WEEKDAYS.indexOf(t.slice(0, 3));
  if (wd >= 0) {
    const d = new Date(base);
    const dayNum = t.match(/(\d{1,2})/);
    if (dayNum) {                                  // "Tuesday 23" with no month
      for (let i = 0; i < 40; i++) { const c = new Date(+base + i * DAY); if (c.getDate() === +dayNum[1]) return c; }
    }
    d.setDate(d.getDate() + ((wd - d.getDay() + 7) % 7));
    return d;
  }
  return null;
}
function findEta(text, sent) {
  for (const re of ETA_PATTERNS) {
    const m = text.match(re);
    if (m) { const d = resolveDate(m[1], sent); if (d) return d; }
  }
  return null;
}

const STATUS = [
  ['delivered', /\b(has been delivered|was delivered|delivered:|delivered to|been delivered|your (package|parcel|order) (was|has been) delivered|^delivered)\b/i],
  ['out', /out for delivery|arriving today|with (our|the) (driver|courier) today|on (its|the) way to you today/i],
  ['shipped', /dispatch|shipped|on (its|the|your) way|in transit|has left|handed (over )?to|tracking (number|info)|track your (parcel|package|order)/i],
  ['ordered', /order|ordered|thank(s| you) for (your )?(order|purchase)|receipt/i],
];
const RANK = { ordered: 0, shipped: 1, out: 2, delivered: 3 };
function findStatus(subject, text) {
  for (const [s, re] of STATUS) if (re.test(subject)) return s;
  for (const [s, re] of STATUS.slice(0, 3)) if (re.test(text.slice(0, 1500))) return s;
  return 'ordered';
}

const CARRIERS = [
  ['Royal Mail', /royal ?mail/i], ['Parcelforce', /parcelforce/i], ['Evri', /\bevri\b|myhermes|\bhermes\b/i],
  ['DPD', /\bdpd\b/i], ['DHL', /\bdhl\b/i], ['UPS', /\bups\b/i], ['FedEx', /fedex/i], ['Yodel', /\byodel\b/i],
  ['InPost', /inpost/i], ['Amazon', /amazon (logistics|delivery)|delivered by amazon/i],
];
function findTracking(text, links) {
  const has = (re) => re.test(text);
  let m;
  if ((m = text.match(/\b([A-Z]{2}\d{9}GB)\b/))) return { carrier: 'Royal Mail', tracking: m[1], url: `https://www.royalmail.com/track-your-item#/tracking-results/${m[1]}` };
  if ((m = text.match(/\b(1Z[0-9A-Z]{16})\b/))) return { carrier: 'UPS', tracking: m[1], url: `https://www.ups.com/track?loc=en_GB&tracknum=${m[1]}` };
  if (has(/\bevri\b|hermes/i) && (m = text.match(/\b([A-Z0-9]{16})\b/))) return { carrier: 'Evri', tracking: m[1], url: `https://www.evri.com/track/parcel/${m[1]}` };
  if (has(/\bdpd\b/i) && (m = text.match(/\b(\d{14})\b/))) return { carrier: 'DPD', tracking: m[1], url: `https://track.dpd.co.uk/parcels/${m[1]}` };
  if (has(/\bdhl\b/i) && (m = text.match(/\b(\d{10})\b/))) return { carrier: 'DHL', tracking: m[1], url: `https://www.dhl.com/gb-en/home/tracking/tracking-parcel.html?submit=1&tracking-id=${m[1]}` };
  const link = links.find((l) => /progress-tracker|ship-track|track(ing)?[/?=_-]|parcel|shipment/i.test(l) && !/unsubscribe|privacy|help|preferences/i.test(l));
  const carrier = CARRIERS.find(([, re]) => re.test(text))?.[0] || '';
  return { carrier, tracking: '', url: link || '' };
}

function cleanMerchant(name, address) {
  let n = (name || '').replace(/["']/g, '').trim();
  if (!n || /^(no-?reply|info|orders?|shipment-tracking|auto-confirm)$/i.test(n)) n = (address || '').split('@')[1]?.split('.').slice(-3, -1).find((p) => p.length > 3) || address || '';
  n = n.replace(/\.(co\.uk|com|uk|de|fr)$/i, '').replace(/\s*(orders?|shipping|delivery|customer service|team|notifications?)$/i, '');
  return n.charAt(0).toUpperCase() + n.slice(1);
}
function findItem(subject) {
  const q = subject.match(/[“"‘']([^”"’']{3,120})[”"’']/);
  if (q) return q[1].trim();
  return subject.replace(/^(your\s+)?(amazon\.co\.uk\s+)?(order|ordered|dispatched|shipped|delivered|arriving[^:]*|out for delivery)[:\s-]*/i, '')
    .replace(/\b(has|have) (been )?(dispatched|shipped|delivered)\b.*$/i, '').replace(/\s+/g, ' ').trim()
    .replace(/^#?([A-Z0-9-]*\d[A-Z0-9-]*)\s*(is\s+)?(confirmed|received|placed|update[d]?)?$/i, 'Order #$1') || subject;
}
function findOrderId(text) {
  const a = text.match(/\b(\d{3}-\d{7}-\d{7})\b/);
  if (a) return a[1];
  const g = text.match(/order\s*(?:number|no\.?|#|id)?\s*[:#]?\s*#?([A-Z0-9][A-Z0-9-]{3,19})\b/i);
  return g && /\d/.test(g[1]) ? g[1].toUpperCase() : '';
}
function htmlToText(html) {
  return String(html || '').replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"')
    .replace(/&[a-z]+;/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n');
}

function extract({ from, subject, date, text, links }) {
  let merchant = cleanMerchant(from?.name, from?.address);
  const all = `${subject}\n${text}`;
  const tr = findTracking(all, links);
  let item = findItem(subject);
  // A courier's email: name the shop it's from, not the courier.
  if (merchant !== 'Amazon' && CARRIERS.some(([name, re]) => re.test(merchant) || name === merchant)) {
    const seller = all.match(/(?:parcel|package|order|delivery) from ([A-Z][\w&'+.-]*(?: [A-Z&][\w&'+.-]*){0,3})/);
    if (seller) { tr.carrier = tr.carrier || merchant; merchant = seller[1].replace(/[.,]$/, ''); item = `Parcel from ${merchant}`; }
    else if (!tr.carrier) tr.carrier = merchant;
  }
  return {
    merchant, subject, item, date: +date,
    status: findStatus(subject, text),
    eta: findEta(all, date)?.getTime() || null,
    orderId: findOrderId(all),
    ...tr,
  };
}

// ---------- Putting it together ----------
const cache = new Map();   // path -> { mtime, info|null }
async function readOne(file) {
  const st = fs.statSync(file);
  const hit = cache.get(file);
  if (hit && hit.mtime === +st.mtimeMs) return hit.info;
  let info = null;
  try {
    const fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(16384); const n = fs.readSync(fd, head, 0, head.length, 0); fs.closeSync(fd);
    const h = head.slice(0, n).toString('utf8');
    const headers = h.slice(0, h.search(/\r?\n\r?\n/) + 1 || h.length);
    if (looksLikeDelivery(headerOf(headers, 'Subject')) && simpleParser) {
      let raw = fs.readFileSync(file);
      const nl = raw.indexOf(10);
      if (nl > 0 && nl < 12 && /^\d+\s*$/.test(raw.slice(0, nl).toString())) raw = raw.slice(nl + 1, nl + 1 + parseInt(raw.slice(0, nl).toString(), 10));
      const p = await simpleParser(raw, { skipImageLinks: true, skipTextToHtml: true });
      const links = [...String(p.html || '').matchAll(/href=["']([^"']+)["']/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
      const text = (p.text && p.text.trim().length > 40 ? p.text : htmlToText(p.html)).slice(0, 20000);
      info = extract({ from: p.from?.value?.[0], subject: p.subject || '', date: p.date || st.mtime, text, links });
    }
  } catch { info = null; }
  cache.set(file, { mtime: +st.mtimeMs, info });
  return info;
}

function group(infos) {
  const byKey = new Map();
  for (const i of infos.sort((a, b) => a.date - b.date)) {
    const key = i.orderId || i.tracking || `${i.merchant}|${i.item.toLowerCase().slice(0, 40)}`;
    const g = byKey.get(key) || { key, merchant: i.merchant, item: i.item, status: 'ordered', eta: null, carrier: '', tracking: '', url: '', orderId: i.orderId, updated: 0, emails: 0 };
    g.emails++;
    g.updated = Math.max(g.updated, i.date);
    if (RANK[i.status] >= RANK[g.status]) g.status = i.status;
    if (i.eta) g.eta = i.eta;
    if (i.carrier) g.carrier = i.carrier;
    if (i.tracking) g.tracking = i.tracking;
    if (i.url) g.url = i.url;
    if (i.item && i.item.length < (g.item?.length || 999) && !/^your order/i.test(i.item)) g.item = i.item;
    byKey.set(key, g);
  }
  const now = Date.now();
  return [...byKey.values()].filter((g) => {
    if (g.status === 'delivered') return now - g.updated < 2 * DAY;     // keep "Delivered" for two days
    if (g.eta && g.eta < now - 5 * DAY) return false;                  // long past its date: assume it came
    return now - g.updated < 21 * DAY;
  }).sort((a, b) => (a.status === 'delivered') - (b.status === 'delivered') || (a.eta || 9e15) - (b.eta || 9e15));
}

async function listDeliveries() {
  const r = mailRoot();
  if (r.error === 'permission') return { ok: false, needsPermission: 'fulldisk' };
  if (r.error) return { ok: false, noMail: true };
  if (!simpleParser) return { ok: false, error: 'Run npm install in the desk folder, then restart Desk' };
  const files = await recentFiles(r.root);
  if (!files.length) {
    try { fs.readdirSync(r.root); } catch { return { ok: false, needsPermission: 'fulldisk' }; }
  }
  const infos = [];
  for (const f of files) { try { const i = await readOne(f); if (i) infos.push(i); } catch {} }
  return { ok: true, items: group(infos), scanned: files.length };
}

module.exports = { listDeliveries, _test: { extract, looksLikeDelivery, findEta, group, htmlToText } };
