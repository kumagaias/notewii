import assert from 'node:assert/strict';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import test from 'node:test';
import { createMcpServer } from '../server/mcp-server.mjs';
import { openGraphStore } from '../server/graph-store.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('MCP exposes scoped graph tools and leaves note changes pending approval', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-mcp-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl') });
  const task = store.createTask({ title: 'MCP integration check', prompt: 'Use evidence before suggesting a change.', noteId: 'note-capture' });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    const body = options.body ? JSON.parse(options.body) : {};
    let payload;
    try {
    if (url.pathname === '/api/agent/next') payload = { task: store.getNextTask() };
    else if (url.pathname.endsWith('/context') && url.pathname.startsWith('/api/agent/notes/')) payload = store.getNoteContext(decodeURIComponent(url.pathname.split('/')[4]));
    else if (url.pathname === '/api/agent/context') payload = { items: store.searchContext(url.searchParams.get('query')) };
    else if (url.pathname === '/api/agent/proposals') payload = { proposal: store.createProposal(body) };
    else if (url.pathname === '/api/agent/results') payload = { result: store.recordTaskResult(body) };
    else return new Response(JSON.stringify({ error: 'Route not found.' }), { status: 404 });
    } catch (error) {
      return new Response(JSON.stringify({ error: error.message }), { status: 400 });
    }
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  const server = createMcpServer({ apiUrl: 'http://notewii.local' });
  const client = new Client({ name: 'notewii-mcp-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    globalThis.fetch = originalFetch;
    await client.close();
    await server.close();
  });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name).sort(), [
    'get_next_task', 'get_note_context', 'propose_database_change', 'propose_new_page', 'propose_note_update', 'record_task_result', 'search_connected_context',
  ]);

  const next = await client.callTool({ name: 'get_next_task', arguments: {} });
  const claimed = JSON.parse(next.content[0].text).task;
  assert.equal(claimed.id, task.id);
  const context = await client.callTool({ name: 'search_connected_context', arguments: { query: 'offline capture' } });
  assert.ok(JSON.parse(context.content[0].text).items.some((item) => item.type === 'Evidence'));
  assert.ok(claimed.context.some((item) => item.id === 'evidence-interview-03'));
  const noteContext = JSON.parse((await client.callTool({ name: 'get_note_context', arguments: { noteId: claimed.noteId } })).content[0].text);
  const evidence = noteContext.items.find((item) => item.type === 'Evidence');
  assert.deepEqual(evidence.relationPath, ['GROUNDED_IN']);

  const unsupported = await client.callTool({ name: 'propose_note_update', arguments: {
    taskId: task.id, noteId: claimed.noteId, title: 'Unconnected citation', body: 'Text.', rationale: 'Cites the wrong thing.',
    citedNodeIds: ['agent-local'],
  } });
  assert.equal(unsupported.isError, true);
  assert.match(unsupported.content[0].text, /connected to the target note/);

  const proposed = await client.callTool({ name: 'propose_note_update', arguments: {
    taskId: task.id, noteId: claimed.noteId, title: 'MCP proposal', body: 'Suggested text only.', rationale: 'A reviewable change.',
    citedNodeIds: [evidence.id],
  } });
  const proposal = JSON.parse(proposed.content[0].text).proposal;
  assert.equal(proposal.status, 'pending');
  assert.equal(proposal.proposedTitle, claimed.noteTitle);
  assert.deepEqual(store.snapshot().proposals.find((item) => item.id === proposal.id).citations.map((item) => item.id), [evidence.id]);
  assert.equal(store.snapshot().notes.find((note) => note.id === claimed.noteId).body, claimed.noteBody);
  const outcome = await client.callTool({ name: 'record_task_result', arguments: {
    taskId: task.id, status: 'succeeded', summary: 'Created a pending proposal.', checks: 'MCP tool call succeeded.',
  } });
  assert.equal(JSON.parse(outcome.content[0].text).result.status, 'waiting_approval');
  assert.equal(JSON.parse(outcome.content[0].text).result.outcome, 'succeeded');
});
