// Desk's MCP tools, so assistants like Grok Bot can manage your to-do list
// and save documents (crib sheets, meeting prep, summaries) into Desk.
// Shared by the local HTTP endpoint (main.js) and the stdio bridge (desk-mcp.js).
'use strict';
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const TOOLS = [
  {
    name: 'add_todo',
    description: "Add an item to the user's to-do list in Desk. Use when they ask you to add, note or remember something to do. Write it as a short action starting with a verb, e.g. \"Call Priya about the invoice\".",
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The to-do, as a short action.' },
        due: { type: 'string', description: 'Optional: when it is due, e.g. "Friday" or "3 Jan".' },
        top: { type: 'boolean', description: 'Optional: put it at the top of the list.' },
        start: { type: 'string', description: 'Optional: when to do it, as a local date and time, e.g. "2026-12-22T14:30", or just a day, e.g. "2027-01-04". It waits under Later until then and appears in their calendar.' },
        minutes: { type: 'integer', description: 'Optional: how long it takes, in minutes (default 15 when a start is given).' },
      },
      required: ['text'],
    },
  },
  {
    name: 'list_todos',
    description: "List the open items on the user's to-do list in Desk, in their order, with ids.",
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'schedule_todo',
    description: "Give an existing to-do a day, or a day and time, so it waits until then and shows in the user's calendar. Pass the id from list_todos (or words from it), a start time and optionally minutes.",
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, text: { type: 'string' }, start: { type: 'string', description: 'Local date and time, e.g. "2026-12-22T14:30", or just a day, e.g. "2027-01-04".' }, minutes: { type: 'integer' } },
      required: ['start'],
    },
  },
  {
    name: 'complete_todo',
    description: "Tick off an item on the user's to-do list. Pass the id from list_todos, or some text from the item.",
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, text: { type: 'string', description: 'Words from the to-do, if you have no id.' } },
    },
  },
  {
    name: 'list_meetings',
    description: "List the user's upcoming meetings from their Desk calendar: title, start and end (local time), join link (Teams, Zoom or Meet), organiser, attendees, and any crib sheets saved for it. Use it to join a meeting they mention (\"join my 3:30\"), or to prepare for one.",
    inputSchema: { type: 'object', properties: { days: { type: 'integer', description: 'How many days ahead to look, 1 to 14 (default 2).' } } },
  },
  {
    name: 'save_doc',
    description: "Save a document into the user's Desk app, where they can open it from the Home screen. Use this whenever you write something they will want to read or come back to: a crib sheet or prep notes before a call or meeting, a briefing, a summary, a plan or a draft. Write it in Markdown with headings and short bullet points. If it is for a meeting, pass the meeting's title (and start time if you know it) so Desk shows it with that meeting in the calendar and opens it beside the call.",
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'A short title, e.g. "Crib sheet: Simon Hudson interview".' },
        content: { type: 'string', description: 'The document, in Markdown.' },
        meeting: { type: 'string', description: 'Optional: the title of the calendar meeting it is for, as it appears in their calendar.' },
        meeting_start: { type: 'string', description: 'Optional: the meeting start as a local date and time, e.g. "2026-12-21T15:30".' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'list_docs',
    description: "List the documents saved in the user's Desk app, newest first, with ids.",
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'read_doc',
    description: "Read a document saved in Desk. Pass its id from list_docs, or words from its title.",
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' } } },
  },
  {
    name: 'update_doc',
    description: "Change a document saved in Desk: replace its content, or add to the end with append true (e.g. notes after a call). Pass its id from list_docs, or words from its title.",
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, title: { type: 'string' }, content: { type: 'string', description: 'Markdown.' }, append: { type: 'boolean' } },
      required: ['content'],
    },
  },
];

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });

// api: { add, list, complete, schedule } (each async) and docs (a store from docs.js).
let client = '';   // the app that last connected, e.g. "Grok Bot", shown as where a to-do came from
async function handle(msg, api) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return msg && 'id' in msg ? fail(msg.id ?? null, -32600, 'Invalid request') : null;
  const { id, method, params = {} } = msg;
  if (!('id' in msg)) return null;                         // a notification: nothing to answer
  switch (method) {
    case 'initialize':
      client = String(params.clientInfo?.title || params.clientInfo?.name || '').slice(0, 40);
      return ok(id, {
        protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'desk', title: 'Desk', version: '0.2.0' },
        instructions: "Desk is the user's workspace app. Add a to-do when they ask you to; list or tick off items when asked. list_meetings gives their upcoming meetings with join links and attendees. When you write them a document they'll want to keep (a crib sheet before a call, meeting prep, a summary), save it with save_doc so it appears in Desk, linked to the meeting if there is one.",
      });
    case 'ping': return ok(id, {});
    case 'tools/list': return ok(id, { tools: TOOLS });
    case 'tools/call': {
      const a = params.arguments || {};
      try {
        if (params.name === 'add_todo') {
          const t = String(a.text || '').replace(/\s+/g, ' ').trim();
          if (!t) return ok(id, text('No to-do text given.', true));
          const full = a.due ? `${t} (by ${String(a.due).trim()})` : t;
          const r = await api.add({ text: full, top: !!a.top, start: a.start, minutes: a.minutes, from: client || 'your assistant' });
          return ok(id, text(`Added to the to-do list: ${full}${r?.when ? ` (in the calendar ${r.when})` : ''}`));
        }
        if (params.name === 'list_todos') {
          const items = await api.list();
          return ok(id, text(items.length ? items.map((t, i) => `${i + 1}. ${t.text}${t.when ? ` (${t.when})` : ''} [id: ${t.id}]`).join('\n') : 'The to-do list is empty.'));
        }
        if (params.name === 'schedule_todo') {
          if (isNaN(Date.parse(a.start))) return ok(id, text('start must be a date and time like 2026-12-22T14:30.', true));
          const r = await api.schedule({ id: a.id, text: a.text, start: a.start, minutes: a.minutes });
          return ok(id, text(r.scheduled ? `Scheduled: ${r.scheduled}` : r.error || 'No matching to-do.', !r.scheduled));
        }
        if (params.name === 'complete_todo') {
          const r = await api.complete({ id: a.id, text: a.text });
          return ok(id, text(r.done ? `Ticked off: ${r.done}` : r.error || 'No matching to-do.', !r.done));
        }
        if (params.name === 'list_meetings') {
          const ms = await api.meetings({ days: a.days });
          return ok(id, text(ms.length ? ms.map((m) => [`- ${m.title}: ${m.start.replace('T', ' ')} to ${m.end.slice(11)}`,
            m.join && `  Join: ${m.join}`, m.location && !m.join && `  Where: ${m.location}`, m.organizer && `  Organiser: ${m.organizer}`,
            m.attendees.length && `  Attendees: ${m.attendees.join(', ')}`, m.docs.length && `  Crib sheets in Desk: ${m.docs.join('; ')}`].filter(Boolean).join('\n')).join('\n')
            : 'No meetings in that time.'));
        }
        if (/_doc|_docs$/.test(params.name)) return ok(id, await docTool(params.name, a, api));
        return fail(id, -32602, `Unknown tool: ${params.name}`);
      } catch (e) {
        return ok(id, text(e.message || String(e), true));
      }
    }
    case 'resources/list': return ok(id, { resources: [] });
    case 'prompts/list': return ok(id, { prompts: [] });
    default: return fail(id, -32601, `Method not found: ${method}`);
  }
}

async function docTool(name, a, api) {
  const store = api.docs;
  if (!store) return text("Desk isn't open. Open Desk and try again.", true);
  const when = (ms) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  if (name === 'save_doc') {
    if (!String(a.content || '').trim()) return text('No content given.', true);
    if (a.meeting_start && isNaN(Date.parse(a.meeting_start))) return text('meeting_start must be a date and time like 2026-12-21T15:30.', true);
    const d = await store.save({ title: a.title, markdown: a.content, from: client || 'your assistant', meeting: a.meeting, meetingStart: a.meeting_start });
    return text(`Saved to Desk: "${d.title}" [id: ${d.id}]${d.meeting ? `, linked to the meeting "${d.meeting}"` : ''}.`);
  }
  if (name === 'list_docs') {
    const all = await store.list();
    return text(all.length ? all.slice(0, 50).map((d) => `- ${d.title} (${when(d.updated)}${d.meeting ? `, for "${d.meeting}"` : ''}) [id: ${d.id}]`).join('\n') : 'No documents saved in Desk yet.');
  }
  const d = await store.find(a.id || a.title);
  if (!d) return text('No matching document. Use list_docs to see what is there.', true);
  if (name === 'read_doc') return text(`# ${d.title}\n\n${(await store.read(d.id)).markdown}`);
  if (name === 'update_doc') {
    const u = await store.save({ id: d.id, markdown: String(a.content || ''), append: !!a.append });
    return text(`${a.append ? 'Added to' : 'Updated'} "${u.title}".`);
  }
  return text(`Unknown tool: ${name}`, true);
}

module.exports = { handle, TOOLS, PORT: 47821 };
