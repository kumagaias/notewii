import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const allowedOrigins = new Set(['http://127.0.0.1:5173', 'http://localhost:5173']);
const maxBodyBytes = 64 * 1024;

function sendJson(response, status, body, origin) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...(origin ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {}),
  });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
    throw Object.assign(new Error('Expected application/json.'), { status: 415 });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBodyBytes) throw Object.assign(new Error('Request body is too large.'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Invalid JSON.'), { status: 400 });
  }
}

export async function handleApiRequest(store, request, response, { logger = console } = {}) {
    const requestId = randomUUID();
    const origin = request.headers.origin;
    const method = request.method ?? 'GET';
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;

    if (origin && !allowedOrigins.has(origin)) {
      sendJson(response, 403, { error: 'This local API only accepts the Notewii app origin.' });
      logger.info?.(`${new Date().toISOString()} request=${requestId} route=${pathname} status=403`);
      return;
    }
    if (method === 'OPTIONS') {
      response.writeHead(204, {
        'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
        'access-control-allow-headers': 'Content-Type',
        ...(origin ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {}),
      });
      response.end();
      return;
    }

    try {
      let result;
      let status = 200;
      if (method === 'GET' && pathname === '/api/health') {
        result = { ok: true, localOnly: true };
      } else if (method === 'GET' && pathname === '/api/snapshot') {
        result = store.snapshot();
      } else if (method === 'GET' && pathname === '/api/context') {
        const query = new URL(request.url ?? '/', 'http://127.0.0.1').searchParams.get('query') ?? '';
        result = { items: query.trim() ? store.searchContext(query) : [] };
      } else if (method === 'POST' && pathname === '/api/notes') {
        result = { note: store.createNote(await readJson(request)) };
        status = 201;
      } else if (method === 'PATCH' && /^\/api\/notes\/[^/]+$/.test(pathname)) {
        const noteId = decodeURIComponent(pathname.slice('/api/notes/'.length));
        result = { note: store.updateNote({ ...await readJson(request), noteId }) };
      } else if (method === 'POST' && pathname === '/api/tasks') {
        result = { task: store.createTask(await readJson(request)) };
        status = 201;
      } else if (method === 'POST' && pathname === '/api/agent/next') {
        await readJson(request);
        const task = store.getNextTask();
        if (task) store.markAgentSeen();
        result = { task };
      } else if (method === 'POST' && pathname === '/api/agent/proposals') {
        result = { proposal: store.createProposal(await readJson(request)) };
        status = 201;
      } else if (method === 'POST' && pathname === '/api/agent/results') {
        result = { result: store.recordTaskResult(await readJson(request)) };
        status = 201;
      } else {
        const approvalMatch = pathname.match(/^\/api\/proposals\/([^/]+)\/(approve|reject)$/);
        if (!approvalMatch || method !== 'POST') {
          sendJson(response, 404, { error: 'Route not found.' }, origin);
          logger.info?.(`${new Date().toISOString()} request=${requestId} route=${pathname} status=404`);
          return;
        }
        const [, proposalId, action] = approvalMatch;
        const body = await readJson(request);
        result = { decision: store.decideProposal(decodeURIComponent(proposalId), action === 'approve' ? 'approved' : 'rejected', body.reason ?? '') };
      }
      sendJson(response, status, result, origin);
      logger.info?.(`${new Date().toISOString()} request=${requestId} route=${pathname} status=${status}`);
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : error instanceof TypeError ? 400 : 500;
      const message = status < 500 ? error.message : 'The local request could not be completed.';
      sendJson(response, status, { error: message, requestId }, origin);
      logger.error?.(`${new Date().toISOString()} request=${requestId} route=${pathname} status=${status} outcome=failure`);
    }
}

export function createHttpApi(store, { logger = console, port = 4174 } = {}) {
  const server = createServer((request, response) => {
    void handleApiRequest(store, request, response, { logger });
  });
  server.listen(port, '127.0.0.1');
  return server;
}
