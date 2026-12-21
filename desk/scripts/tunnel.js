#!/usr/bin/env node
// Puts an HTTPS address in front of Desk's MCP server with a Cloudflare Tunnel,
// so apps that need https (or that run off this Mac) can reach your to-do list.
//
//   npm run tunnel                                   quick tunnel, new random address each time
//   npm run tunnel -- --name desk --hostname desk.example.com
//                                                    your own named tunnel on your Cloudflare domain
//
// Every request through the tunnel must carry Desk's secret key; the address
// printed below includes it. Keep it private. Stop the tunnel with Ctrl+C.
'use strict';
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { PORT } = require('../mcp/handler');

const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : ''; };
const name = arg('name'), hostname = arg('hostname');
if (name && !hostname) { console.error('With --name, also give --hostname (the address you routed to the tunnel).'); process.exit(1); }

const keyFile = process.env.DESK_MCP_KEY_FILE || path.join(os.homedir(), 'Library', 'Application Support', 'Desk', 'desk-mcp-key');
let key = '';
try { key = fs.readFileSync(keyFile, 'utf8').trim(); } catch {}
if (!key) { console.error('Open Desk once first (after updating), so it can make its secret key.'); process.exit(1); }

function findCloudflared() {
  for (const p of ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared']) if (fs.existsSync(p)) return p;
  try { return execFileSync('/usr/bin/which', ['cloudflared']).toString().trim(); } catch { return ''; }
}
const bin = findCloudflared();
if (!bin) { console.error('cloudflared isn\'t installed. Install it with:\n\n  brew install cloudflared\n\nthen run this again.'); process.exit(1); }

// Check Desk is answering before opening the tunnel.
const ping = () => new Promise((res) => {
  const req = http.request({ host: '127.0.0.1', port: PORT, path: '/mcp', method: 'POST', timeout: 3000, headers: { 'Content-Type': 'application/json' } },
    (r) => { r.resume(); res(r.statusCode === 200); });
  req.on('error', () => res(false)); req.on('timeout', () => { req.destroy(); res(false); });
  req.end('{"jsonrpc":"2.0","id":1,"method":"ping"}');
});

function announce(base) {
  const url = `${base.replace(/\/$/, '')}/mcp`;
  console.log(`
Desk's MCP server is now at:

  ${url}?key=${key}

If the app has a separate field for a header or token, use the address without
?key=… and send:

  Authorization: Bearer ${key}

Anyone with the key can read and change your to-do list. Keep it private.
Leave this window open; Ctrl+C stops the tunnel.
`);
}

(async () => {
  if (!(await ping())) { console.error(`Desk isn't answering on 127.0.0.1:${PORT}. Open Desk (after updating) and try again.`); process.exit(1); }
  const args = name
    ? ['tunnel', '--no-autoupdate', 'run', '--url', `http://127.0.0.1:${PORT}`, name]
    : ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`];
  console.log(name ? `Starting the "${name}" tunnel…` : 'Starting a quick Cloudflare tunnel (the address changes each time)…');
  const cf = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let shown = false;
  const watch = (d) => {
    const s = d.toString();
    if (process.env.DEBUG) process.stderr.write(s);
    if (shown) return;
    const quick = s.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (!name && quick) { shown = true; announce(quick[0]); }
    if (name && /Registered tunnel connection/i.test(s)) { shown = true; announce(`https://${hostname}`); }
    if (/error/i.test(s) && /failed|unable|cannot/i.test(s)) process.stderr.write(s);
  };
  cf.stdout.on('data', watch); cf.stderr.on('data', watch);
  cf.on('exit', (code) => { console.log(`Tunnel stopped${code ? ` (cloudflared exited with ${code})` : ''}.`); process.exit(code || 0); });
  process.on('SIGINT', () => cf.kill('SIGINT'));
})();
