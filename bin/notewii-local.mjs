#!/usr/bin/env node
// notewii-local            start the app (UI + API) on http://127.0.0.1:4174
// notewii-local mcp        run the MCP bridge on stdio (the app must be running)
import { fileURLToPath } from 'node:url';

const command = process.argv[2] ?? 'start';
const projectRoot = fileURLToPath(new URL('../', import.meta.url));

if (command === 'mcp') {
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
  const { createMcpServer } = await import('../server/mcp-server.mjs');
  await createMcpServer().connect(new StdioServerTransport());
} else if (command === 'start') {
  const { startApp } = await import('../server/app.mjs');
  startApp({ projectRoot });
} else {
  console.log('Usage: notewii-local [start|mcp]\n  start  Open the local app on http://127.0.0.1:4174 (set NOTEWII_PORT to change)\n  mcp    Run the MCP bridge for a coding agent (start the app first)');
  process.exitCode = command === '--help' || command === '-h' ? 0 : 1;
}
