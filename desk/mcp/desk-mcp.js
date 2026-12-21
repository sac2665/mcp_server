#!/usr/bin/env node
// Desk's to-do and doc tools over stdio, for assistants that start MCP servers as a
// command. It passes everything to the running Desk app; if Desk isn't open,
// adding a to-do opens it.
'use strict';
const http = require('http');
const { execFile } = require('child_process');
const { handle, PORT } = require('./handler');

function post(body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: '/mcp', method: 'POST', timeout: 8000,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' } }, (res) => {
      let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve(res.statusCode === 202 || !d ? null : JSON.parse(d)));
    });
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('Desk took too long to answer')));
    req.end(JSON.stringify(body));
  });
}

// When Desk isn't running. Docs are plain files, so they can be saved
// straight into Desk's folder and show up next time Desk opens.
const os = require('os');
const path = require('path');
const fs = require('fs');
const deskData = path.join(os.homedir(), 'Library', 'Application Support', 'Desk');
const offline = {
  docs: process.platform === 'darwin' && fs.existsSync(deskData) ? require('../docs').createStore(path.join(deskData, 'Docs')) : null,
  add: ({ text, top, from, start, minutes }) => new Promise((res, rej) => execFile('/usr/bin/open', [`desk://todo?text=${encodeURIComponent(text)}${top ? '&top=1' : ''}&from=${encodeURIComponent(from || 'your assistant')}${start ? `&at=${encodeURIComponent(start)}` : ''}${minutes ? `&mins=${+minutes}` : ''}`], (e) => (e ? rej(new Error('Desk isn\'t running and couldn\'t be opened.')) : res()))),
  list: async () => { throw new Error('Desk isn\'t open. Open Desk and try again.'); },
  meetings: async () => { throw new Error('Desk isn\'t open. Open Desk and try again.'); },
  complete: async () => { throw new Error('Desk isn\'t open. Open Desk and try again.'); },
  schedule: async () => { throw new Error('Desk isn\'t open. Open Desk and try again.'); },
};

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (line) onLine(line);
  }
});
async function onLine(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  let reply;
  try { reply = await post(msg); } catch { reply = await handle(msg, offline); }
  if (reply) send(reply);
}
function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }
