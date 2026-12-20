// Desk: weather and deliveries on the home page.
'use strict';

// ---------- Weather ----------
// Open-Meteo, free and keyless. In the UK it asks for the Met Office's own
// 2 km model (UKV), which is the most accurate short-range forecast there.
const WX_STORE = 'desk.weather.v1';
const WX = Object.assign({ place: null, data: null, at: 0, error: '' }, JSON.parse(localStorage.getItem(WX_STORE) || '{}'));
const wxSave = () => localStorage.setItem(WX_STORE, JSON.stringify({ place: WX.place }));

const WMO = {
  0: ['Clear', '☀️', '🌙'], 1: ['Mostly clear', '🌤️', '🌙'], 2: ['Partly cloudy', '⛅', '☁️'], 3: ['Cloudy', '☁️'],
  45: ['Fog', '🌫️'], 48: ['Freezing fog', '🌫️'], 51: ['Light drizzle', '🌦️'], 53: ['Drizzle', '🌦️'], 55: ['Heavy drizzle', '🌧️'],
  56: ['Freezing drizzle', '🌧️'], 57: ['Freezing drizzle', '🌧️'], 61: ['Light rain', '🌦️'], 63: ['Rain', '🌧️'], 65: ['Heavy rain', '🌧️'],
  66: ['Freezing rain', '🌧️'], 67: ['Freezing rain', '🌧️'], 71: ['Light snow', '🌨️'], 73: ['Snow', '🌨️'], 75: ['Heavy snow', '❄️'],
  77: ['Snow grains', '🌨️'], 80: ['Light showers', '🌦️'], 81: ['Showers', '🌧️'], 82: ['Heavy showers', '🌧️'],
  85: ['Snow showers', '🌨️'], 86: ['Heavy snow showers', '❄️'], 95: ['Thunderstorms', '⛈️'], 96: ['Thunder and hail', '⛈️'], 99: ['Thunder and hail', '⛈️'],
};
const wmo = (code, day = 1) => { const w = WMO[code] || ['', '🌡️']; return { text: w[0], icon: (!day && w[2]) || w[1] }; };
const inUK = (p) => p.lat > 49.8 && p.lat < 60.9 && p.lon > -8.7 && p.lon < 1.9;
const hhmm = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

async function getJSON(url) {
  if (DEMO) throw new Error('demo');
  const r = await window.desk.fetchText(url);
  if (!r.ok) throw new Error(r.error || 'No connection');
  return JSON.parse(r.text);
}

async function forecast(place) {
  const q = new URLSearchParams({
    latitude: place.lat, longitude: place.lon, timezone: 'auto', forecast_days: 2, wind_speed_unit: 'mph',
    current: 'temperature_2m,apparent_temperature,weather_code,is_day,precipitation,wind_speed_10m',
    hourly: 'temperature_2m,precipitation,precipitation_probability,weather_code,is_day',
    daily: 'temperature_2m_max,temperature_2m_min,sunrise,sunset',
  });
  const tries = inUK(place) ? ['ukmo_seamless', 'best_match'] : ['best_match'];
  for (const model of tries) {
    try {
      const d = await getJSON(`https://api.open-meteo.com/v1/forecast?${q}&models=${model}`);
      if (typeof d.current?.temperature_2m === 'number') return { ...d, model };
    } catch (e) { if (model === tries.at(-1)) throw e; }
  }
  throw new Error('No forecast');
}

// macOS can leave a location request hanging with no answer at all (Chromium's
// own timeout only starts once permission is granted), so Desk times it out
// itself and falls back to a rough location from your internet connection.
function locateExact() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('no geolocation'));
    const timer = setTimeout(() => reject(new Error('timeout')), 8000);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(timer); resolve({ lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3), exact: true }); },
      (e) => { clearTimeout(timer); reject(e); }, { timeout: 8000, maximumAge: 30 * 60e3 });
  });
}
async function locateByIP() {
  const d = await getJSON('https://get.geojs.io/v1/ip/geo.json');
  if (!d.latitude) throw new Error('no ip location');
  return { lat: +(+d.latitude).toFixed(3), lon: +(+d.longitude).toFixed(3), name: d.city || d.region || '', exact: false };
}
async function locate() {
  try { return await locateExact(); } catch { return locateByIP(); }
}
async function placeName(p) {
  try {
    const d = await getJSON(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${p.lat}&longitude=${p.lon}&localityLanguage=en`);
    return d.locality || d.city || d.principalSubdivision || 'Here';
  } catch { return 'Here'; }
}
async function searchPlace(text) {
  const d = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(text)}&count=1&language=en`);
  const r = d.results?.[0];
  if (!r) throw new Error(`Couldn't find ${text}`);
  return { name: r.name, region: [r.admin1, r.country_code].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude, auto: false };
}

async function refreshWeather({ relocate = false } = {}) {
  if (DEMO) { WX.place = { name: 'London' }; WX.data = demoWeather(); paintWeather(); return; }
  try {
    if (!WX.place || (relocate || WX.place.auto) && Date.now() - (WX.place.when || 0) > 3 * 3600e3) {
      try {
        WX.status = 'Finding your location…'; paintWeather();
        const p = await locate();
        WX.place = { ...p, name: p.exact ? await placeName(p) : (p.name || await placeName(p)), auto: true, when: Date.now() };
        wxSave();
      } catch {
        if (!WX.place) { WX.error = 'where'; paintWeather(); return; }
      }
    }
    WX.status = 'Getting the forecast…'; paintWeather();
    WX.data = await forecast(WX.place);
    WX.at = Date.now(); WX.error = '';
  } catch (e) { WX.error = e.message || 'No connection'; }
  WX.status = '';
  paintWeather();
}

function rainLine(d) {
  const now = Date.now(), h = d.hourly;
  const hours = h.time.map((t, i) => ({ t: new Date(t), mm: h.precipitation?.[i] ?? 0, p: h.precipitation_probability?.[i] })).filter((x) => x.t > now - 3600e3).slice(0, 12);
  const wet = (x) => x.mm >= 0.2 || (x.p ?? 0) >= 60;
  if ((d.current.precipitation ?? 0) > 0.1 || (hours[0] && wet(hours[0]))) {
    const dry = hours.find((x) => !wet(x));
    return dry ? `Rain until about ${hhmm(dry.t)}` : 'Rain for the next few hours';
  }
  const next = hours.find(wet);
  return next ? `Rain likely from ${hhmm(next.t)}` : 'Dry for the next 12 hours';
}

function paintWeather() {
  const el = document.getElementById('weather');
  if (!el) return;
  if (WX.error === 'where' || (!WX.data && !WX.place)) {
    el.innerHTML = `<div class="hc-head"><h4>Weather</h4></div>
      <form class="wx-where"><input placeholder="Your town or postcode" autocomplete="off"><button class="primary">Set</button></form>
      <p class="hc-note">Type your town once, or <button type="button" class="hc-link inline" data-wx="here">use my location</button>.</p>`;
    return;
  }
  if (!WX.data) {
    el.innerHTML = `<div class="hc-head"><h4>Weather</h4>${WX.place ? `<button class="hc-link" data-wx="place" title="Change location">${esc(WX.place.name || '')}</button>` : ''}</div>
      <p class="hc-note">${WX.error ? `Couldn't get the weather: ${esc(WX.error)}` : esc(WX.status || 'Loading…')}</p>
      ${WX.error ? '<button class="primary hc-btn" data-wx="retry">Try again</button>' : ''}`;
    return;
  }
  const d = WX.data, c = d.current, w = wmo(c.weather_code, c.is_day);
  const now = Date.now();
  const hours = d.hourly.time.map((t, i) => ({ t: new Date(t), temp: d.hourly.temperature_2m[i], code: d.hourly.weather_code[i], day: d.hourly.is_day[i] }))
    .filter((x) => x.t > now).slice(0, 6);
  el.innerHTML = `
    <div class="hc-head"><h4>Weather</h4><button class="hc-link" data-wx="place" title="Change location">${esc(WX.place?.name || '')}</button></div>
    <div class="wx-now"><span class="wx-icon">${w.icon}</span><span class="wx-temp">${Math.round(c.temperature_2m)}°</span>
      <span class="wx-desc"><b>${esc(w.text)}</b><span>Feels ${Math.round(c.apparent_temperature)}° · H ${Math.round(d.daily.temperature_2m_max[0])}° L ${Math.round(d.daily.temperature_2m_min[0])}°</span><span>${esc(rainLine(d))} · wind ${Math.round(c.wind_speed_10m)} mph</span></span></div>
    <div class="wx-hours">${hours.map((x) => `<span><small>${x.t.getHours().toString().padStart(2, '0')}</small><i>${wmo(x.code, x.day).icon}</i><b>${Math.round(x.temp)}°</b></span>`).join('')}</div>
    ${WX.error ? `<p class="hc-note">Couldn't update: ${esc(WX.error)}</p>` : ''}
    <p class="hc-src">${d.model === 'ukmo_seamless' ? 'Met Office UKV' : 'Best local model'} via Open-Meteo</p>`;
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-wx="place"]')) { WX.error = 'where'; paintWeather(); document.querySelector('.wx-where input')?.focus(); }
  if (e.target.closest('[data-wx="here"]')) { WX.place = null; WX.error = ''; refreshWeather({ relocate: true }); }
  if (e.target.closest('[data-wx="retry"]')) { WX.error = ''; refreshWeather(); }
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('.wx-where');
  if (!f) return;
  e.preventDefault();
  const text = f.querySelector('input').value.trim();
  if (!text) return;
  try { WX.place = await searchPlace(text); wxSave(); WX.error = ''; WX.data = null; paintWeather(); refreshWeather(); }
  catch (err) { toast(err.message); }
});

// ---------- Deliveries ----------
const DL_STORE = 'desk.deliveries.v1';
const DL = Object.assign({ hidden: [], items: null, state: 'loading', error: '' }, JSON.parse(localStorage.getItem(DL_STORE) || '{}'));
const dlSave = () => localStorage.setItem(DL_STORE, JSON.stringify({ hidden: DL.hidden.slice(-200) }));

async function refreshDeliveries() {
  if (DEMO) { DL.items = demoDeliveries(); DL.state = 'ok'; paintDeliveries(); return; }
  try {
    const r = await window.desk.deliveries();
    if (r.ok) { DL.items = r.items; DL.state = 'ok'; }
    else { DL.state = r.notConnected ? 'notconnected' : r.needsPermission ? 'permission' : r.noMail ? 'nomail' : 'error'; DL.error = r.error || ''; }
  } catch (e) { DL.state = 'error'; DL.error = e.message; }
  paintDeliveries();
}

function whenText(it) {
  if (it.status === 'delivered') return 'Delivered';
  if (it.status === 'out') return 'Out for delivery today';
  if (!it.eta) return it.status === 'shipped' ? 'On its way' : 'Ordered';
  const d = new Date(it.eta), today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - today) / 864e5);
  const word = days < 0 ? `Due ${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`
    : days === 0 ? 'Arriving today' : days === 1 ? 'Arriving tomorrow'
    : `Arriving ${d.toLocaleDateString('en-GB', days < 7 ? { weekday: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' })}`;
  return it.status === 'ordered' ? `Ordered · ${word.toLowerCase()}` : word;
}

function paintDeliveries() {
  const el = document.getElementById('deliveries');
  if (!el) return;
  const head = `<div class="hc-head"><h4>Deliveries</h4><button class="hc-link" data-dl="refresh" title="Check again">↻</button></div>`;
  if (DL.state === 'notconnected') {
    el.innerHTML = `${head}<p class="hc-note">Not connected yet. Desk will read order and shipping emails straight from your email accounts, without Apple Mail.</p>`;
    return;
  }
  if (DL.state === 'permission') {
    el.innerHTML = `${head}<p class="hc-note">Desk finds your deliveries in the order and shipping emails on this Mac. macOS needs to let it read them.</p>
      <button class="primary hc-btn" data-dl="perm">Allow Desk to read Mail</button>`;
    return;
  }
  if (DL.state === 'nomail') {
    el.innerHTML = `${head}<p class="hc-note">Add your email accounts to Apple's Mail app (Mail, then Settings, Accounts). Desk reads the order and shipping emails it downloads. Nothing leaves your Mac.</p>
      <button class="primary hc-btn" data-dl="mail">Open Mail</button>`;
    return;
  }
  if (DL.state !== 'ok') { el.innerHTML = `${head}<p class="hc-note">${DL.state === 'error' ? esc(DL.error || "Couldn't check") : 'Checking your emails…'}</p>`; return; }
  const items = DL.items.filter((i) => !DL.hidden.includes(i.key));
  el.innerHTML = head + (items.length ? `<ul class="dl-list">${items.slice(0, 6).map((i) => `
      <li class="dl s-${i.status}" data-key="${esc(i.key)}" ${i.url ? `data-url="${esc(i.url)}" title="Track it"` : ''}>
        <span class="dl-dot"></span>
        <span class="dl-text"><b>${esc(i.item)}</b><span>${esc(whenText(i))}${i.merchant && !i.item.includes(i.merchant) ? ` · ${esc(i.merchant)}` : ''}${i.carrier && i.carrier !== i.merchant ? ` · ${esc(i.carrier)}` : ''}</span></span>
        <button class="dl-hide" title="Hide">×</button>
      </li>`).join('')}</ul>${items.length > 6 ? `<p class="hc-note">and ${items.length - 6} more</p>` : ''}`
    : '<p class="hc-note">Nothing on its way.</p>');
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-dl]')?.dataset.dl;
  if (a === 'refresh') { DL.state = 'loading'; paintDeliveries(); refreshDeliveries(); }
  if (a === 'perm') permissionHelp('fulldisk', { name: 'Mail' });
  if (a === 'mail') window.desk?.launch('Mail');
  const row = e.target.closest('.dl');
  if (!row) return;
  if (e.target.closest('.dl-hide')) { DL.hidden.push(row.dataset.key); dlSave(); paintDeliveries(); return; }
  if (row.dataset.url) openUrl(row.dataset.url);
});

// ---------- Demo data for the browser preview ----------
function demoWeather() {
  const now = new Date(); now.setMinutes(0, 0, 0);
  const time = [...Array(48)].map((_, i) => new Date(+now + (i - 2) * 3600e3).toISOString());
  return {
    model: 'ukmo_seamless', current: { temperature_2m: 8.4, apparent_temperature: 5.9, weather_code: 2, is_day: 1, precipitation: 0, wind_speed_10m: 11 },
    daily: { temperature_2m_max: [10], temperature_2m_min: [3] },
    hourly: { time, temperature_2m: time.map((_, i) => 8 + Math.sin(i / 4) * 2), precipitation: time.map((_, i) => (i === 7 || i === 8 ? 0.6 : 0)),
      weather_code: time.map((_, i) => [2, 2, 3, 3, 61, 61, 3, 2][i % 8]), is_day: time.map(() => 1) },
  };
}
function demoDeliveries() {
  const d = (n) => Date.now() + n * 864e5;
  return [
    { key: 'a', item: 'Parcel from Nike', merchant: 'Nike', carrier: 'Evri', status: 'out', eta: d(0), url: 'https://www.evri.com/' },
    { key: 'b', item: 'Anker USB-C Charger 65W', merchant: 'Amazon', carrier: 'Amazon', status: 'shipped', eta: d(1), url: 'https://www.amazon.co.uk/' },
    { key: 'c', item: 'Parcel from John Lewis', merchant: 'John Lewis', carrier: 'Royal Mail', status: 'shipped', eta: d(3) },
    { key: 'd', item: 'Order #1043', merchant: 'Allbirds', carrier: '', status: 'ordered', eta: null },
  ];
}

paintWeather(); paintDeliveries();
refreshWeather();
setTimeout(refreshDeliveries, 2500);
setInterval(refreshWeather, 15 * 60e3);
setInterval(refreshDeliveries, 10 * 60e3);
