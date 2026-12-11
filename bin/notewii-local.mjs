#!/usr/bin/env node
// notewii [--demo] [--no-open]  start the app (UI + API) on http://127.0.0.1:4174 and open it in the browser;
//                               --demo uses a disposable sample, --no-open skips the browser
// notewii mcp        run the MCP bridge on stdio (the app must be running)
// notewii setup-codex register the bridge in Codex's user configuration
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const command = args.find((arg) => !arg.startsWith('-')) ?? 'start';
const demo = args.includes('--demo');
const projectRoot = fileURLToPath(new URL('../', import.meta.url));

if (command === 'mcp') {
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
  const { createMcpServer } = await import('../server/mcp-server.mjs');
  await createMcpServer().connect(new StdioServerTransport());
} else if (command === 'start') {
  const { startApp } = await import('../server/app.mjs');
  startApp({ projectRoot, demo, openBrowser: !args.includes('--no-open') && process.env.NOTEWII_NO_OPEN !== '1' });
} else if (command === 'setup-codex') {
  const codexCommand = process.platform === 'win32' ? 'codex.cmd' : 'codex';
  const result = spawnSync(codexCommand, [
    'mcp', 'add', 'notewii-local', '--', process.execPath, fileURLToPath(import.meta.url), 'mcp',
  ], { stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error) {
    console.error(`Could not configure Codex MCP: ${result.error.message}`);
    process.exitCode = 1;
  } else {
    process.exitCode = result.status ?? 1;
  }
} else {
  console.log('Usage: notewii [start|mcp|setup-codex] [--demo] [--no-open]\n  start        Open the local app on http://127.0.0.1:4174 in your browser (set NOTEWII_PORT to change; --demo opens a disposable sample; --no-open skips the browser)\n  mcp          Run the MCP bridge for a coding agent (start the app first)\n  setup-codex  Register the MCP bridge in Codex once');
  process.exitCode = command === '--help' || command === '-h' ? 0 : 1;
}
