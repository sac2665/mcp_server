// Deliveries: works out what is coming and when from order and shipping
// emails (fetched by email.js straight from your accounts).
'use strict';
const DAY = 86400e3;

// ---------- Is this email about a delivery? ----------
// Subjects that only an actual order sends. A bare "delivery" isn't enough:
// shops put "last call for Christmas delivery" in every sales email.
const SHIP = /(dispatched|has shipped|shipped:|been shipped|is shipped|order shipped|(has been|we've|we have) (sent|posted)|is with (royal mail|evri|dpd|dhl|ups|yodel|parcelforce|inpost|the courier|our courier)|(coming|expected|arriving|delivered) (today|tomorrow)|your .{1,30} (order|parcel|delivery) (is|has|was)|on (its|the|your) way|out for delivery|(has been|was) delivered|^delivered\b|delivered:|your (order|parcel|package|delivery|item)|order (confirm|received|placed|update|#|no\.?|number)|order\s+#?[A-Z0-9-]*\d|ordered:|thanks? (you )?for your (order|purchase)|tracking (number|info|update)|track your (order|parcel|package)|arriving (today|tomorrow|on|by|soon)|ready (for|to) (collect|collection|pick)|collect(ion)? (is )?ready|delivery (update|confirmation|scheduled|attempt)|we('ve| have) (received|dispatched|shipped)|you (sold|made a sale))/i;
const PROMO = /(\d+\s?% off|£\d+ off|\bsale\b|\bdeals?\b|newsletter|\boffers?\b|webinar|review your|rate your|how did we do|feedback|survey|tell us what|recommended for you|back in stock|price drop|black friday|cyber monday|\bwin\b|competition|christmas|xmas|festive|last (call|chance|order date|posting)|\d+ days? (left|to go)|time (left|to order)|still time|guaranteed|in time for|gifts?\b|shop now|hurry|don'?t miss|ends (today|tonight|soon|midnight)|free (delivery|shipping|gift)|new (in|arrivals|season|collection)|limited|exclusive|treat yourself|order (now|today|by)|\bnew\b.*\bcollection\b|🎁|🚨|🎄|⏰)/i;
function looksLikeDelivery(subject) {
  if (!subject || /^(re|fwd?|aw):/i.test(subject)) return false;
  return SHIP.test(subject) && !PROMO.test(subject);
}
// Shops that send order data hidden in the email (schema.org, the same thing
// Gmail's "Happening soon" reads) are certain; otherwise go by the subject, and
// let an order or tracking number outweigh a product name like "Gift Set".
const TRACK_NO = /\b[A-Z]{2}\d{9}GB\b|\b1Z[0-9A-Z]{16}\b/;
function isDeliveryEmail({ subject, text, html }) {
  if (!subject || /^(re|fwd?|aw):/i.test(subject)) return false;
  if (hasSchema(html)) return true;
  if (!SHIP.test(subject)) return false;
  if (!PROMO.test(subject)) return true;
  return !!(findOrderId(text || '') || TRACK_NO.test(text || ''));
}
// Belt and braces: a real delivery also has an order number, tracking, or a
// clear shipping status in its subject.
function isRealDelivery(i) {
  if (i.strong) return true;
  if (!looksLikeDelivery(i.subject)) return false;
  return !!(i.orderId || i.tracking || (i.url && /track|ship|parcel|progress/i.test(i.url)) || i.status !== 'ordered' || /order (confirm|received|placed)|thanks? (you )?for your (order|purchase)/i.test(i.subject));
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
  const g = text.match(/order\s*(?:number|no\.?|#|id|ref(?:erence)?)\s*(?:is)?\s*[:#]?\s*#?([A-Z0-9][A-Z0-9-]{3,19})\b/i) || text.match(/order\s+#([A-Z0-9-]{4,19})\b/i);
  return g && /\d{3}/.test(g[1]) ? g[1].toUpperCase() : '';
}
function htmlToText(html) {
  return String(html || '').replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"')
    .replace(/&[a-z]+;/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n');
}

function extract({ from, subject, date, text, links, html }) {
  const base = extractText({ from, subject, date, text, links });
  const sc = fromSchema(html);
  // Passed only because of an order or tracking number (the subject alone looked like a sale).
  if (!sc) return looksLikeDelivery(subject) ? base : { ...base, strong: !!(base.orderId || base.tracking) };
  if (sc.merchant) sc.merchant = cleanMerchant(sc.merchant, '');
  return { ...base, ...sc, strong: true };
}
function extractText({ from, subject, date, text, links }) {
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

// ---------- Order data hidden in the email (schema.org) ----------
const SCHEMA_TYPES = /^(ParcelDelivery|Order)$/;
function hasSchema(html) {
  return /"@type"\s*:\s*"(?:https?:\/\/schema\.org\/)?(ParcelDelivery|Order)"|itemtype=["']https?:\/\/schema\.org\/(ParcelDelivery|Order)["']/i.test(String(html || ''));
}
const nameOf = (x) => (typeof x === 'string' ? x : x?.name || '');
const STATUS_OF = (s) => {
  s = String(s || '').replace(/^.*\//, '');
  if (/Delivered/i.test(s)) return 'delivered';
  if (/OutForDelivery|PickupAvailable/i.test(s)) return 'out';
  if (/InTransit|Shipped|Dispatched/i.test(s)) return 'shipped';
  return s ? 'ordered' : '';
};
function fromSchema(html) {
  const found = [];
  const walk = (j) => {
    if (!j || typeof j !== 'object') return;
    if (Array.isArray(j)) return j.forEach(walk);
    if (j['@graph']) walk(j['@graph']);
    const t = [].concat(j['@type'] || []).map(String).find((x) => SCHEMA_TYPES.test(x));
    if (t) found.push({ type: t, j });
  };
  for (const m of String(html || '').matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1].trim().replace(/^<!--|-->$/g, ''))); } catch { /* bad JSON in the email */ }
  }
  if (!found.length) return hasSchema(html) ? {} : null;
  const out = {};
  for (const { type, j } of found) {
    const order = type === 'Order' ? j : j.partOfOrder || {};
    const del = type === 'ParcelDelivery' ? j : [].concat(j.orderDelivery || [])[0] || {};
    const items = [].concat(del.itemShipped || [], [].concat(order.acceptedOffer || []).map((o) => o.itemOffered || o), order.orderedItem || []).map(nameOf).filter(Boolean);
    out.item = out.item || (items.length > 1 ? `${items.length} items` : items[0]) || '';
    out.merchant = out.merchant || nameOf(order.merchant || order.seller || order.broker);
    out.orderId = out.orderId || String(order.orderNumber || '');
    out.tracking = out.tracking || String(del.trackingNumber || '');
    out.url = out.url || del.trackingUrl || order.orderUrl || '';
    out.carrier = out.carrier || nameOf(del.carrier || del.provider);
    const eta = Date.parse(del.expectedArrivalUntil || del.expectedArrivalFrom || '');
    if (!out.eta && eta) out.eta = eta;
    const st = STATUS_OF(del.deliveryStatus?.name || del.deliveryStatus || order.orderStatus) || (type === 'ParcelDelivery' ? 'shipped' : '');
    if (st && (!out.status || RANK[st] > RANK[out.status])) out.status = st;
  }
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}

// ---------- Putting it together ----------
function group(infos) {
  const byKey = new Map();
  for (const i of infos.filter(isRealDelivery).sort((a, b) => a.date - b.date)) {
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

module.exports = { extract, looksLikeDelivery, isDeliveryEmail, isRealDelivery, fromSchema, htmlToText, group };
