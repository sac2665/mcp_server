// Desk's MCP tools, so assistants like Grok Bot can manage your to-do list.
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
        start: { type: 'string', description: 'Optional: when to do it, as a local date and time, e.g. "2026-12-22T14:30". It then appears in their calendar.' },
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
    description: "Give an existing to-do a time slot so it shows in the user's calendar. Pass the id from list_todos (or words from it), a start time and optionally minutes.",
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, text: { type: 'string' }, start: { type: 'string', description: 'Local date and time, e.g. "2026-12-22T14:30".' }, minutes: { type: 'integer' } },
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
];

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });

// api: { add, list, complete, schedule }, each async.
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
        serverInfo: { name: 'desk', title: 'Desk to-do list', version: '0.1.0' },
        instructions: "Manages the user's to-do list in their Desk app. Add a to-do when they ask you to; list or tick off items when asked.",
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

module.exports = { handle, TOOLS, PORT: 47821 };
