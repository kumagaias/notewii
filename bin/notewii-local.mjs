#!/usr/bin/env node
// notewii-local [--demo]   start the app (UI + API) on http://127.0.0.1:4174; --demo uses a disposable sample
// notewii-local mcp        run the MCP bridge on stdio (the app must be running)
// notewii-local setup-codex register the bridge in Codex's user configuration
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
  startApp({ projectRoot, demo });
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
  console.log('Usage: notewii-local [start|mcp|setup-codex] [--demo]\n  start        Open the local app on http://127.0.0.1:4174 (set NOTEWII_PORT to change; --demo opens a disposable sample)\n  mcp          Run the MCP bridge for a coding agent (start the app first)\n  setup-codex  Register the MCP bridge in Codex once');
  process.exitCode = command === '--help' || command === '-h' ? 0 : 1;
}
