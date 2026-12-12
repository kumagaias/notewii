import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { serveStatic } from './static-files.mjs';
import { chooseFolder } from './workspace-folder.mjs';

const maxBodyBytes = 64 * 1024;

function allowedAppOrigins(port) {
  return new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
}

// A rebinding DNS name can make a hostile page same-origin with this port, and same-origin
// GET requests omit Origin. Only loopback Host values reach the handler.
function allowedHosts(apiPort, appPort) {
  return new Set([apiPort, appPort].flatMap((port) => [`127.0.0.1:${port}`, `localhost:${port}`]));
}

// Routes that change notes or decide proposals are for the person using the app. They require the
// app's browser Origin so the MCP bridge (and an agent calling the API directly) cannot self-approve.
function isHumanRoute(method, pathname) {
  if (method === 'GET' || method === 'OPTIONS') return false;
  return pathname === '/api/notes' || pathname.startsWith('/api/notes/')
    || pathname === '/api/tasks' || pathname.startsWith('/api/proposals/') || pathname.startsWith('/api/gaps/')
    || pathname.startsWith('/api/runner') || pathname.startsWith('/api/pages/') || pathname.startsWith('/api/workspaces') || pathname.startsWith('/api/privacy/') || pathname === '/api/databases' || pathname.startsWith('/api/databases/');
}

/** Drop confidential context and database rows from a task before it goes to the agent. */
function forAgentWith(privacy) {
  return (task) => {
    const hidden = privacy.confidentialIds();
    const next = { ...task };
    if (next.context) next.context = privacy.withoutConfidential(next.context, hidden);
    if (next.noteId && next.database && hidden.has(next.database.id)) delete next.database;
    if (next.database) next.database = { ...next.database, rows: next.database.rows.filter((row) => !hidden.has(row.id)) };
    return next;
  };
}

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

export async function handleApiRequest(store, request, response, { logger = console, appPort = 5173, apiPort = 4174, runner = null, demo = false, folderDialog = chooseFolder } = {}) {
    const requestId = randomUUID();
    const privacy = store.privacy;
    const forAgent = forAgentWith(privacy);
    const origin = request.headers.origin;
    const method = request.method ?? 'GET';
    let url;
    try {
      url = new URL(request.url ?? '/', 'http://127.0.0.1');
    } catch {
      sendJson(response, 400, { error: 'Invalid request URL.' });
      return;
    }
    const { pathname } = url;
    const refuse = (status, message) => {
      sendJson(response, status, { error: message });
      logger.info?.(`${new Date().toISOString()} request=${requestId} route=${pathname} status=${status}`);
    };

    if (!allowedHosts(apiPort, appPort).has(request.headers.host ?? '')) {
      refuse(421, 'This local API only answers loopback requests.');
      return;
    }
    if (origin && !allowedAppOrigins(appPort).has(origin)) {
      refuse(403, 'This local API only accepts the Notewii app origin.');
      return;
    }
    if (!origin && isHumanRoute(method, pathname)) {
      refuse(403, 'Note edits and approvals are made in the Notewii app.');
      return;
    }
    if (method === 'OPTIONS') {
      response.writeHead(204, {
        'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
        'access-control-allow-headers': 'Content-Type',
        'access-control-max-age': '600',
        ...(origin ? { 'access-control-allow-origin': origin, vary: 'Origin' } : {}),
      });
      response.end();
      return;
    }

    const databaseRoute = pathname.match(/^\/api\/databases\/([^/]+)(\/rows(?:\/([^/]+))?)?$/);
    const noteRead = pathname.match(/^\/api\/notes\/([^/]+)\/(context|impact|history|path)$/);
    try {
      let result;
      let status = 200;
      if (method === 'GET' && pathname === '/api/health') {
        result = { ok: true, localOnly: true, demo };
      } else if (method === 'GET' && pathname === '/api/snapshot') {
        result = store.snapshot();
      } else if (method === 'GET' && pathname === '/api/context') {
        const query = url.searchParams.get('query') ?? '';
        result = { items: query.trim() ? store.searchContext(query) : [] };
      } else if (method === 'GET' && noteRead) {
        const [, encodedId, view] = noteRead;
        const noteId = decodeURIComponent(encodedId);
        if (view === 'context') result = store.getNoteContext(noteId);
        else if (view === 'impact') result = store.getImpact(noteId);
        else if (view === 'history') result = store.getHistory(noteId);
        else result = store.getConnection(noteId, url.searchParams.get('to') ?? '');
      } else if (method === 'GET' && pathname === '/api/agent/context') {
        // The agent's view of search: confidential pages dropped, sensitive values replaced.
        const query = url.searchParams.get('query') ?? '';
        result = { items: query.trim() ? privacy.redact(privacy.withoutConfidential(store.searchContext(privacy.restore(query, { strict: false })))) : [] };
      } else if (method === 'GET' && /^\/api\/agent\/notes\/[^/]+\/context$/.test(pathname)) {
        const noteId = decodeURIComponent(pathname.slice('/api/agent/notes/'.length, -'/context'.length));
        const hidden = privacy.confidentialIds();
        if (hidden.has(noteId)) throw Object.assign(new Error('This page is confidential.'), { status: 403 });
        const context = store.getNoteContext(noteId);
        const items = privacy.withoutConfidential(context.items, hidden);
        const kept = new Set([noteId, ...items.map((item) => item.id)]);
        result = privacy.redact({ note: context.note, items, relationships: context.relationships.filter((link) => kept.has(link.sourceId) && kept.has(link.targetId)) });
      } else if (method === 'GET' && pathname === '/api/gaps') {
        result = store.getGaps();
      } else if (method === 'POST' && pathname === '/api/gaps/tasks') {
        result = { task: store.createGapTask(await readJson(request)) };
        status = 201;
      } else if (method === 'POST' && /^\/api\/notes\/[^/]+\/knowledge$/.test(pathname)) {
        const noteId = decodeURIComponent(pathname.slice('/api/notes/'.length, -'/knowledge'.length));
        result = { item: store.addNoteKnowledge({ ...await readJson(request), noteId }) };
        status = 201;
      } else if (method === 'POST' && pathname === '/api/privacy/terms') {
        result = { term: privacy.addTerm((await readJson(request)).value) };
        status = 201;
      } else if (method === 'POST' && pathname === '/api/privacy/terms/remove') {
        result = privacy.removeTerm((await readJson(request)).id);
      } else if (method === 'POST' && pathname === '/api/privacy/confidential') {
        result = privacy.setConfidential(await readJson(request));
      } else if (method === 'POST' && pathname === '/api/notes') {
        result = { note: store.createNote(await readJson(request)) };
        status = 201;
      } else if (method === 'PATCH' && /^\/api\/notes\/[^/]+$/.test(pathname)) {
        const noteId = decodeURIComponent(pathname.slice('/api/notes/'.length));
        result = { note: store.updateNote({ ...await readJson(request), noteId }) };
      } else if (method === 'POST' && pathname === '/api/databases') {
        result = { database: store.createDatabase(await readJson(request)) };
        status = 201;
      } else if (databaseRoute) {
        const [, databaseId, , noteId] = databaseRoute.map((part) => part && decodeURIComponent(part));
        if (method === 'PATCH' && !noteId && !databaseRoute[2]) result = { database: store.updateDatabase({ ...await readJson(request), databaseId }) };
        else if (method === 'POST' && databaseRoute[2] && !noteId) { result = { note: store.addRow({ ...await readJson(request), databaseId }) }; status = 201; }
        else if (method === 'PATCH' && noteId) result = { row: store.updateRowValues({ ...await readJson(request), databaseId, noteId }) };
        else throw Object.assign(new Error('Route not found.'), { status: 404 });
      } else if (method === 'POST' && pathname === '/api/pages/move') {
        result = store.movePage(await readJson(request));
      } else if (method === 'POST' && pathname === '/api/workspaces') {
        result = { workspace: store.setWorkspace(await readJson(request)) };
      } else if (method === 'POST' && pathname === '/api/workspaces/choose') {
        await readJson(request);
        result = { path: await folderDialog() };
      } else if (method === 'POST' && pathname === '/api/pages/favorite') {
        result = store.setFavorite(await readJson(request));
      } else if (method === 'POST' && pathname === '/api/tasks') {
        result = { task: store.createTask(await readJson(request)) };
        status = 201;
      } else if (runner && method === 'GET' && pathname === '/api/runner') {
        result = privacy.restore(runner.status(), { strict: false });
      } else if (runner && method === 'POST' && pathname === '/api/runner/settings') {
        const body = await readJson(request);
        if (body.model !== undefined) result = runner.setModel(body.agent, body.model);
        else result = typeof body.autoApply === 'boolean' && body.agent === undefined ? runner.setAutoApply(body.autoApply) : runner.setAgent(body.agent);
      } else if (runner && method === 'POST' && pathname === '/api/runner/runs') {
        const { taskId } = await readJson(request);
        result = runner.start({ apiUrl: `http://127.0.0.1:${apiPort}`, taskId });
        status = 202;
      } else if (runner && method === 'POST' && pathname === '/api/runner/stop') {
        await readJson(request);
        result = runner.stop();
      } else if (method === 'POST' && pathname === '/api/agent/next') {
        const { taskId } = await readJson(request);
        const task = store.getNextTask({ taskId });
        if (task) store.markAgentSeen();
        // A page marked confidential after the message was queued is not sent either.
        if (task && privacy.confidentialIds().has(task.noteId ?? task.database?.id)) {
          store.recordTaskResult({ taskId: task.id, status: 'blocked', summary: 'Not sent: the page is confidential.' });
          throw Object.assign(new Error('This page is confidential, so it is not sent to the agent.'), { status: 403 });
        }
        result = { task: task && privacy.redact(forAgent(task)) };
      } else if (method === 'POST' && pathname === '/api/agent/proposals') {
        result = { proposal: store.createProposal(privacy.restore(await readJson(request))) };
        status = 201;
      } else if (method === 'POST' && pathname === '/api/agent/page-proposals') {
        result = { proposal: store.proposeNewPage(privacy.restore(await readJson(request))) };
        status = 201;
      } else if (method === 'POST' && pathname === '/api/agent/database-proposals') {
        result = { proposal: store.proposeDatabaseChange(privacy.restore(await readJson(request))) };
        status = 201;
      } else if (method === 'POST' && pathname === '/api/agent/results') {
        result = { result: store.recordTaskResult(privacy.restore(await readJson(request), { strict: false })) };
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
      // Any of these can put a card into a board's first column, or make an agent available for the ones there.
      if (databaseRoute || pathname === '/api/runner/settings' || pathname.startsWith('/api/proposals/') || pathname === '/api/workspaces') {
        try { runner?.pickUpCards?.({ apiUrl: `http://127.0.0.1:${apiPort}` }); } catch (error) { logger.error?.(`cards not picked up: ${error.message}`); }
      }
      // Successful requests are not logged; the UI polls every few seconds. Refusals and failures are.
      sendJson(response, status, result, origin);
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : error instanceof TypeError || error instanceof URIError ? 400 : 500;
      const message = status < 500 ? error.message : 'The local request could not be completed.';
      sendJson(response, status, { error: message, requestId }, origin);
      const code = typeof error?.code === 'string' ? ` code=${error.code}` : '';
      logger.error?.(`${new Date().toISOString()} request=${requestId} route=${pathname} status=${status}${code} outcome=failure`);
    }
}

/**
 * Start the loopback server. With `staticIndex`, the built UI and the API share one port
 * (the CLI); without it, the UI comes from Vite on `appPort` (development).
 */
export function createHttpApi(store, { logger = console, port = 4174, appPort = 5173, staticIndex = null, runner = null, demo = false } = {}) {
  const server = createServer((request, response) => {
    const actualPort = server.address()?.port ?? port;
    const uiPort = staticIndex ? actualPort : appPort;
    let pathname;
    try {
      pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    } catch {
      response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('Invalid request URL.');
      return;
    }
    if (staticIndex && !pathname.startsWith('/api/')) {
      if (!allowedHosts(actualPort, uiPort).has(request.headers.host ?? '')) {
        response.writeHead(421, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('This local app only answers loopback requests.');
        return;
      }
      serveStatic(staticIndex, request, response);
      return;
    }
    void handleApiRequest(store, request, response, { logger, appPort: uiPort, apiPort: actualPort, runner, demo });
  });
  server.listen(port, '127.0.0.1');
  return server;
}
