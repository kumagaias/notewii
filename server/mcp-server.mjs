import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

const defaultApiUrl = `http://127.0.0.1:${process.env.NOTEWII_PORT ?? process.env.NOTEWII_API_PORT ?? 4174}`;

async function apiError(response) {
  const payload = await response.json().catch(() => ({}));
  const detail = typeof payload.error === 'string' ? ` ${payload.error.slice(0, 300)}` : '';
  return `Notewii Local returned status ${response.status}.${detail}`;
}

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
  if (!response.ok) throw new Error(await apiError(response));
  return response.json();
}

async function getApi(apiUrl, pathname) {
  let response;
  try {
    response = await fetch(new URL(pathname, apiUrl), { signal: AbortSignal.timeout(5000) });
  } catch {
    throw new Error('Start the Notewii Local app before calling its MCP tools.');
  }
  if (!response.ok) throw new Error(await apiError(response));
  return response.json();
}

function textResult(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

export function createMcpServer({ apiUrl = process.env.NOTEWII_API_URL ?? defaultApiUrl } = {}) {
  const server = new McpServer({ name: 'notewii-local', version: '0.1.0' });

  server.registerTool('get_next_task', {
    title: 'Get the next Notewii task',
    description: 'Claim one queued task and return its linked note plus the note\'s connected graph context (decisions, evidence, checks) with relationship paths. The claim is stored locally in Relate.',
    inputSchema: { taskId: z.string().min(1).max(120).optional().describe('Claim this task id. Omit to claim the oldest queued task.') },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async ({ taskId }) => textResult(await requestApi(apiUrl, '/api/agent/next', taskId ? { taskId } : {})));

  server.registerTool('search_connected_context', {
    title: 'Search connected context',
    description: 'Find notes by keyword and return their connected decisions, evidence, checks, and graph paths.',
    inputSchema: { query: z.string().trim().min(1).max(160) },
    annotations: { readOnlyHint: true },
  }, async ({ query }) => textResult(await getApi(apiUrl, `/api/context?query=${encodeURIComponent(query)}`)));

  server.registerTool('get_note_context', {
    title: 'Get a note\'s connected context',
    description: 'Return the decisions, evidence, checks, tasks and linked notes within three relationships of a note, with the relationship path to each. Use these ids as citations.',
    inputSchema: { noteId: z.string().min(1).max(120) },
    annotations: { readOnlyHint: true },
  }, async ({ noteId }) => textResult(await getApi(apiUrl, `/api/notes/${encodeURIComponent(noteId)}/context`)));

  server.registerTool('propose_note_update', {
    title: 'Propose a note update',
    description: 'Create a pending proposal linked to a task and note. Cite the connected decisions, evidence or checks that support it; Notewii rejects citations that are not connected to the note in the graph. This tool never edits the note; a person must approve it in Notewii.',
    inputSchema: {
      taskId: z.string().min(1).max(120),
      noteId: z.string().min(1).max(120),
      title: z.string().trim().min(1).max(160).describe('Short summary of the change, shown to the reviewer.'),
      body: z.string().trim().min(1).max(6000).describe('The complete proposed note body.'),
      rationale: z.string().trim().min(1).max(1200),
      proposedTitle: z.string().trim().min(1).max(160).optional().describe('New note title. Omit to keep the current title.'),
      citedNodeIds: z.array(z.string().min(1).max(120)).max(8).optional().describe('Ids from get_note_context that support the change.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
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
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async (input) => textResult(await requestApi(apiUrl, '/api/agent/results', input)));

  return server;
}
