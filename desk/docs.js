// Desk docs: documents that assistants write for you (a crib sheet before a
// call, meeting prep, a summary), kept as Markdown files in one folder.
// Each file starts with a few lines of details (title, who wrote it, which
// meeting it's for) between --- lines, then the document itself.
// No Electron here: the stdio MCP bridge uses this too when Desk is closed.
'use strict';
const fs = require('fs');
const path = require('path');

const MAX = 2e6;   // characters

function slug(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'doc';
}
function parse(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const meta = {};
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^(\w+):\s*(.*)$/);
      if (!kv) continue;
      try { meta[kv[1]] = JSON.parse(kv[2]); } catch { meta[kv[1]] = kv[2]; }
    }
  }
  return { meta, markdown: m ? raw.slice(m[0].length) : raw };
}
function serialise(meta, markdown) {
  const lines = Object.entries(meta).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
  return `---\n${lines.join('\n')}\n---\n${markdown.replace(/^\s+/, '')}${markdown.endsWith('\n') ? '' : '\n'}`;
}
const firstHeading = (md) => (md.match(/^#{1,3}\s+(.+)$/m) || [])[1]?.trim();

function createStore(dir) {
  const ensure = () => fs.mkdirSync(dir, { recursive: true });
  const fileOf = (id) => {
    if (!/^[a-z0-9-]+$/.test(id || '')) throw new Error('Unknown doc.');
    return path.join(dir, `${id}.md`);
  };
  function read(id) {
    const file = fileOf(id);
    const raw = fs.readFileSync(file, 'utf8');
    const { meta, markdown } = parse(raw);
    const st = fs.statSync(file);
    return {
      id, markdown, file,
      title: meta.title || firstHeading(markdown) || id.replace(/-/g, ' '),
      from: meta.from || '', meeting: meta.meeting || '', meetingStart: meta.meetingStart || '',
      kind: meta.kind || 'doc', url: meta.url || '', read: !!meta.read,
      created: Date.parse(meta.created) || +st.birthtime || +st.mtime,
      updated: Math.max(Date.parse(meta.updated) || 0, +st.mtime),
    };
  }
  function list() {
    ensure();
    return fs.readdirSync(dir).filter((f) => /^[a-z0-9-]+\.md$/.test(f)).map((f) => {
      try { const d = read(f.slice(0, -3)); delete d.markdown; return d; } catch { return null; }
    }).filter(Boolean).sort((a, b) => b.updated - a.updated);
  }
  // Finds a doc by id, or failing that by words from its title.
  function find(idOrTitle) {
    const q = String(idOrTitle || '').trim();
    if (!q) return null;
    const all = list();
    return all.find((d) => d.id === q) || all.find((d) => d.title.toLowerCase() === q.toLowerCase())
      || all.find((d) => d.title.toLowerCase().includes(q.toLowerCase())) || null;
  }
  // kind "reading" is something saved to read later (from your phone, say).
  function save({ id, title, markdown, from, meeting, meetingStart, append, kind, url, read: isRead }) {
    ensure();
    const keepBody = id && markdown === undefined;     // e.g. only marking it read
    markdown = String(markdown ?? '');
    if (markdown.length > MAX) throw new Error('That document is too long.');
    const now = new Date().toISOString();
    if (id) {
      const old = read(id);
      const body = keepBody ? old.markdown : append ? `${old.markdown.replace(/\s+$/, '')}\n\n${markdown}` : markdown;
      const meta = {
        title: title || old.title, from: old.from || from, meeting: meeting ?? old.meeting, meetingStart: meetingStart ?? old.meetingStart,
        kind: old.kind === 'doc' ? undefined : old.kind, url: old.url, read: isRead ?? (old.read || undefined),
        created: new Date(old.created).toISOString(), updated: now,
      };
      fs.writeFileSync(old.file, serialise(meta, body));
      return read(id);
    }
    title = String(title || firstHeading(markdown) || 'Untitled').replace(/\s+/g, ' ').trim().slice(0, 200);
    const base = `${now.slice(0, 10)}-${slug(title)}`;
    let newId = base;
    for (let n = 2; fs.existsSync(fileOf(newId)); n++) newId = `${base}-${n}`;
    fs.writeFileSync(fileOf(newId), serialise({ title, from, meeting, meetingStart, kind: kind === 'reading' ? 'reading' : undefined, url: url || undefined, created: now, updated: now }, markdown));
    return read(newId);
  }
  function remove(id) { fs.rmSync(fileOf(id), { force: true }); }
  return { dir, list, read, find, save, remove };
}

module.exports = { createStore };
