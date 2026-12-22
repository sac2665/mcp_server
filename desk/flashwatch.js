// Watches one web app for a minute and works out where a flash comes from.
// It compares two pictures many times a second: what the page itself is
// drawing, and what Desk's window shows in that spot. If both go blank, the
// page did it. If only the window does, it's Desk or the graphics layer.
// The pictures are measured and thrown away; only the numbers are kept.
'use strict';

// Average brightness, and how much it varies. A blank page barely varies.
function measure(img) {
  if (!img || img.isEmpty()) return null;
  const b = img.resize({ width: 48, height: 48, quality: 'good' }).toBitmap();
  let n = 0, sum = 0, sq = 0;
  for (let i = 0; i + 3 < b.length; i += 4) { const v = (b[i] + b[i + 1] + b[i + 2]) / 3; n++; sum += v; sq += v * v; }
  if (!n) return null;
  const mean = sum / n;
  return { mean: Math.round(mean), blank: Math.sqrt(Math.max(0, sq / n - mean * mean)) < 2 };
}

// Turns a run of samples into flashes: spells that were blank, and brief
// jumps in brightness that went back to where they were.
function findFlashes(samples, side) {
  const out = [];
  const s = samples.filter((x) => x[side]);
  let i = 1;
  while (i < s.length) {
    const before = s[i - 1][side], now = s[i][side];
    const odd = (m) => (m.blank && !before.blank) || Math.abs(m.mean - before.mean) > 25;
    if (!odd(now)) { i++; continue; }
    let j = i;
    while (j < s.length && odd(s[j][side])) j++;
    const ms = (j < s.length ? s[j].at : s[s.length - 1].at) - s[i].at;
    const back = j < s.length;
    // A page that changes and stays changed is you opening something else.
    if (now.blank || (back && ms < 1500)) out.push({ at: s[i].at, ms, blank: now.blank, from: before.mean, to: now.mean, back });
    i = j + 1;
  }
  return out;
}

async function watch({ win, guest, rect, ms = 60e3, every = 40 }) {
  const samples = [];
  const end = Date.now() + ms;
  const soon = (p) => Promise.race([p.then(measure, () => null), new Promise((r) => setTimeout(r, 1000, null))]);
  while (Date.now() < end && !win.isDestroyed() && !guest.isDestroyed()) {
    const at = Date.now();
    if (win.isVisible() && !win.isMinimized()) {
      const [page, shown] = await Promise.all([soon(guest.capturePage()), soon(win.webContents.capturePage(rect()))]);
      samples.push({ at, page, shown });
    }
    await new Promise((r) => setTimeout(r, Math.max(5, every - (Date.now() - at))));
  }
  return { samples: samples.length, page: findFlashes(samples, 'page'), shown: findFlashes(samples, 'shown') };
}
module.exports = { watch, findFlashes, measure };
