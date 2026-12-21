#!/usr/bin/env node
// Prints what to paste into an AI app's MCP settings (e.g. Grok Bot) so it can use your Desk to-do list.
'use strict';
const path = require('path');
const { PORT } = require('../mcp/handler');
const script = path.resolve(__dirname, '..', 'mcp', 'desk-mcp.js');
console.log(`
Desk to-do list: MCP settings

If the app asks for a URL (HTTP / Streamable HTTP):
  http://127.0.0.1:${PORT}/mcp

If it asks for a command (stdio):
  Command:   ${process.execPath}
  Arguments: ${script}

As JSON, for apps that take a config file:
${JSON.stringify({ mcpServers: { desk: { command: process.execPath, args: [script] } } }, null, 2)}

Desk must be open for listing or ticking off to-dos. Adding one opens Desk if it isn't.
`);
