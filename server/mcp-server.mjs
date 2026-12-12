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
  const server = new McpServer({ name: 'notewii-local', version: '0.1.8' });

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
  }, async ({ query }) => textResult(await getApi(apiUrl, `/api/agent/context?query=${encodeURIComponent(query)}`)));

  server.registerTool('get_note_context', {
    title: 'Get a note\'s connected context',
    description: 'Return the decisions, evidence, checks, tasks and linked notes within three relationships of a note, with the relationship path to each. Use these ids as citations.',
    inputSchema: { noteId: z.string().min(1).max(120) },
    annotations: { readOnlyHint: true },
  }, async ({ noteId }) => textResult(await getApi(apiUrl, `/api/agent/notes/${encodeURIComponent(noteId)}/context`)));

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

  const property = z.object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/).describe('Stable id used as the key in row values, e.g. "country".'),
    name: z.string().trim().min(1).max(60),
    kind: z.enum(['text', 'select', 'date', 'checkbox', 'relation']),
    options: z.array(z.string().trim().min(1).max(60)).max(30).optional().describe('Choices for a select column.'),
  });
  const values = z.record(z.string(), z.union([z.string(), z.boolean(), z.array(z.string()), z.null()]))
    .describe('Keyed by property id. text: string, select: one of its options, date: YYYY-MM-DD, checkbox: true/false, relation: list of note ids.');
  server.registerTool('propose_database_change', {
    title: 'Propose a database change',
    description: 'Create a pending proposal to create a page database (a table of rows with typed columns) or to change an existing one: add columns, add rows, or fill in row values. Give newDatabase to create one, or databaseId to change the database the task was sent from (only that one, or the board that came with a workspace page; Notewii refuses others). Every row is also a page. Like note proposals, this never edits anything itself; Notewii applies it after approval.',
    inputSchema: {
      taskId: z.string().min(1).max(120),
      title: z.string().trim().min(1).max(160).describe('Short summary of the change, shown to the person.'),
      rationale: z.string().trim().min(1).max(1200),
      newDatabase: z.object({ title: z.string().trim().min(1).max(160), properties: z.array(property).max(20) }).optional()
        .describe('Create a new database with these columns. The row title is always the first column; do not add it as a property.'),
      databaseId: z.string().min(1).max(120).optional().describe('Change this existing database instead.'),
      addProperties: z.array(property).max(20).optional().describe('New columns for an existing database.'),
      addRows: z.array(z.object({ title: z.string().trim().min(1).max(160), body: z.string().max(6000).optional().describe('Optional Markdown page text for the row.'), values: values.optional() })).max(100).optional(),
      updateRows: z.array(z.object({ noteId: z.string().min(1).max(120), values })).max(100).optional().describe('Set values on existing rows of databaseId.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async (input) => textResult(await requestApi(apiUrl, '/api/agent/database-proposals', input)));

  server.registerTool('propose_new_page', {
    title: 'Propose a new page',
    description: 'Create a pending proposal for a new page with a Markdown body, at the top level or as a sub-page of the page the task was sent from. Use it when the person asks for a new or separate page. It never changes an existing page; Notewii creates the page after approval.',
    inputSchema: {
      taskId: z.string().min(1).max(120),
      title: z.string().trim().min(1).max(160).describe('Short summary of the change, shown to the person.'),
      rationale: z.string().trim().min(1).max(1200),
      pageTitle: z.string().trim().min(1).max(160),
      body: z.string().max(12000).optional().describe('Markdown. Do not repeat the page title as a heading.'),
      asSubpage: z.boolean().optional().describe('Put the new page inside the page the task was sent from.'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, async (input) => textResult(await requestApi(apiUrl, '/api/agent/page-proposals', input)));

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
