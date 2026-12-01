import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

const defaultApiUrl = 'http://127.0.0.1:4174';

async function requestApi(apiUrl, pathname, body) {
  let response;
  try {
    response = await fetch(new URL(pathname, apiUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new Error('Start the Notewii Local app before calling its MCP tools.');
  }
  if (!response.ok) throw new Error(`Notewii Local returned status ${response.status}.`);
  return response.json();
}

function textResult(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

export function createMcpServer({ apiUrl = process.env.NOTEWII_API_URL ?? defaultApiUrl } = {}) {
  const server = new McpServer({ name: 'notewii-local', version: '0.1.0' });

  server.registerTool('get_next_task', {
    title: 'Get the next Notewii task',
    description: 'Claim one queued task and return its linked note. The result is stored locally in Relate.',
    inputSchema: {},
  }, async () => textResult(await requestApi(apiUrl, '/api/agent/next', {})));

  server.registerTool('search_connected_context', {
    title: 'Search connected context',
    description: 'Find notes by keyword and return their connected decisions, evidence, checks, and graph paths.',
    inputSchema: { query: z.string().trim().min(1).max(160) },
  }, async ({ query }) => {
    let response;
    try {
      response = await fetch(new URL(`/api/context?query=${encodeURIComponent(query)}`, apiUrl), { signal: AbortSignal.timeout(5000) });
    } catch {
      throw new Error('Start the Notewii Local app before calling its MCP tools.');
    }
    if (!response.ok) throw new Error(`Notewii Local returned status ${response.status}.`);
    return textResult(await response.json());
  });

  server.registerTool('propose_note_update', {
    title: 'Propose a note update',
    description: 'Create a pending proposal linked to a task and note. This tool never edits the note; a person must approve it in Notewii.',
    inputSchema: {
      taskId: z.string().min(1).max(120),
      noteId: z.string().min(1).max(120),
      title: z.string().trim().min(1).max(160),
      body: z.string().trim().min(1).max(6000),
      rationale: z.string().trim().min(1).max(1200),
    },
  }, async (input) => textResult(await requestApi(apiUrl, '/api/agent/proposals', input)));

  server.registerTool('record_task_result', {
    title: 'Record task result',
    description: 'Record a bounded task outcome and checks in the local graph. This does not approve or apply a note proposal.',
    inputSchema: {
      taskId: z.string().min(1).max(120),
      status: z.enum(['succeeded', 'blocked', 'failed']),
      summary: z.string().trim().min(1).max(1600),
      checks: z.string().max(1200).optional(),
    },
  }, async (input) => textResult(await requestApi(apiUrl, '/api/agent/results', input)));

  return server;
}
