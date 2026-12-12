import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { handleApiRequest } from '../server/http-api.mjs';
import { openGraphStore } from '../server/graph-store.mjs';

async function callApi(store, { method = 'GET', path = '/', origin, contentType, body, appPort = 5173, host = '127.0.0.1:4174' } = {}) {
  const request = Readable.from(body === undefined ? [] : [Buffer.from(body)]);
  request.method = method;
  request.url = path;
  request.headers = {
    ...(host ? { host } : {}),
    ...(origin ? { origin } : {}),
    ...(contentType ? { 'content-type': contentType } : {}),
  };
  const response = {
    writeHead(status, headers = {}) { this.status = status; this.headers = headers; },
    end(payload = '') { this.payload = payload; },
  };
  await handleApiRequest(store, request, response, { logger: {}, appPort, apiPort: 4174 });
  return { ...response, json: () => JSON.parse(response.payload || '{}') };
}

test('local API handler serves note operations and rejects foreign browser origins', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-api-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl') });

  const health = await callApi(store, { path: '/api/health' });
  assert.deepEqual(health.json(), { ok: true, localOnly: true, demo: false });
  assert.equal(health.headers['cache-control'], 'no-store');

  const alternatePort = await callApi(store, { path: '/api/health', origin: 'http://127.0.0.1:5175', appPort: 5175 });
  assert.equal(alternatePort.status, 200);
  const wrongPort = await callApi(store, { path: '/api/health', origin: 'http://127.0.0.1:5174', appPort: 5175 });
  assert.equal(wrongPort.status, 403);

  const foreign = await callApi(store, {
    method: 'POST', path: '/api/notes', origin: 'https://attacker.example', contentType: 'application/json',
    body: JSON.stringify({ title: 'Blocked', body: 'Must not be stored.' }),
  });
  assert.equal(foreign.status, 403);
  assert.equal(store.snapshot().notes.some((note) => note.title === 'Blocked'), false);

  const created = await callApi(store, {
    method: 'POST', path: '/api/notes', origin: 'http://127.0.0.1:5173', contentType: 'application/json',
    body: JSON.stringify({ title: 'API-created note', body: 'Saved on this device.' }),
  });
  assert.equal(created.status, 201);
  const note = created.json().note;
  const updated = await callApi(store, {
    method: 'PATCH', path: `/api/notes/${encodeURIComponent(note.id)}`, origin: 'http://127.0.0.1:5173', contentType: 'application/json',
    body: JSON.stringify({ noteId: 'wrong-id-is-ignored', title: 'Updated through API', body: 'Edit persisted.' }),
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.json().note.body, 'Edit persisted.');

  const preflight = await callApi(store, {
    method: 'OPTIONS', path: `/api/notes/${note.id}`, origin: 'http://127.0.0.1:5173',
  });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers['access-control-allow-methods'], /PATCH/);

  const unsupported = await callApi(store, { method: 'POST', path: '/api/notes', origin: 'http://127.0.0.1:5173', contentType: 'text/plain', body: 'nope' });
  assert.equal(unsupported.status, 415);
});

test('local API refuses rebinding hosts and keeps approvals in the app', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-api-guard-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl') });
  const app = 'http://127.0.0.1:5173';

  const rebound = await callApi(store, { path: '/api/snapshot', host: 'attacker.example:4174' });
  assert.equal(rebound.status, 421);
  assert.equal(rebound.payload.includes('note-capture'), false);
  assert.equal((await callApi(store, { path: '/api/snapshot', host: '' })).status, 421);
  assert.equal((await callApi(store, { path: '/api/health', host: 'localhost:5173' })).status, 200);

  const selfApproval = await callApi(store, {
    method: 'POST', path: '/api/proposals/proposal-sample/approve', contentType: 'application/json', body: '{}',
  });
  assert.equal(selfApproval.status, 403);
  assert.equal(store.snapshot().proposals.find((item) => item.id === 'proposal-sample').status, 'pending');
  const directEdit = await callApi(store, {
    method: 'PATCH', path: '/api/notes/note-capture', contentType: 'application/json',
    body: JSON.stringify({ title: 'Agent edit', body: 'Bypassing review.' }),
  });
  assert.equal(directEdit.status, 403);

  const agentGapTask = await callApi(store, {
    method: 'POST', path: '/api/gaps/tasks', contentType: 'application/json',
    body: JSON.stringify({ gap: 'notesWithoutEvidence', targetId: 'note-review-trail' }),
  });
  assert.equal(agentGapTask.status, 403);
  const agentKnowledge = await callApi(store, {
    method: 'POST', path: '/api/notes/note-capture/knowledge', contentType: 'application/json',
    body: JSON.stringify({ kind: 'Evidence', title: 'Forged' }),
  });
  assert.equal(agentKnowledge.status, 403);
  const gaps = await callApi(store, { path: '/api/gaps', origin: app });
  assert.equal(gaps.status, 200);
  assert.ok(gaps.json().cypher.notesWithoutEvidence.includes('NOT EXISTS'));
  const path = await callApi(store, { path: '/api/notes/note-capture/path?to=note-review-trail', origin: app });
  assert.equal(path.json().found, true);
  assert.equal((await callApi(store, { path: `/api/notes/note-capture/path?to=${'x'.repeat(121)}`, origin: app })).status, 400);

  const agentClaim = await callApi(store, { method: 'POST', path: '/api/agent/next', contentType: 'application/json', body: '{}' });
  assert.equal(agentClaim.status, 200);

  const context = await callApi(store, { path: '/api/notes/note-capture/context', origin: app });
  assert.equal(context.status, 200);
  assert.ok(context.json().items.some((item) => item.id === 'decision-local-first'));
  assert.equal((await callApi(store, { path: '/api/notes/missing/context', origin: app })).status, 404);
  assert.equal((await callApi(store, { path: '/api/notes/%E0%A4%A/context', origin: app })).status, 400);

  const approved = await callApi(store, {
    method: 'POST', path: '/api/proposals/proposal-sample/approve', origin: app, contentType: 'application/json', body: '{}',
  });
  assert.equal(approved.status, 200);
});

test('only the app can choose or start a local agent; any loopback reader can see its status', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-api-runner-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl') });
  const calls = [];
  const runner = {
    status: () => ({ setting: null }),
    setModel: (agent, model) => { calls.push(['setModel', agent, model]); return {}; },
    setAgent: (agent) => { calls.push(['setAgent', agent]); return { setting: agent }; },
    start: (input) => { calls.push(['start', input]); return { run: { state: 'running' } }; },
    stop: () => { calls.push(['stop']); return { run: { state: 'stopped' } }; },
  };
  const call = (options) => {
    const request = Readable.from(options.body === undefined ? [] : [Buffer.from(options.body)]);
    request.method = options.method ?? 'GET';
    request.url = options.path;
    request.headers = { host: '127.0.0.1:4174', ...(options.origin ? { origin: options.origin } : {}), 'content-type': 'application/json' };
    const response = { writeHead(status) { this.status = status; }, end(payload = '') { this.payload = payload; } };
    return handleApiRequest(store, request, response, { logger: {}, apiPort: 4174, runner }).then(() => response);
  };
  assert.equal((await call({ path: '/api/runner' })).status, 200);
  for (const path of ['/api/runner/settings', '/api/runner/runs', '/api/runner/stop']) {
    assert.equal((await call({ method: 'POST', path, body: '{"agent":"codex"}' })).status, 403);
    assert.equal((await call({ method: 'POST', path, origin: 'https://attacker.example', body: '{"agent":"codex"}' })).status, 403);
  }
  assert.deepEqual(calls, []);
  const app = 'http://127.0.0.1:5173';
  assert.equal((await call({ method: 'POST', path: '/api/runner/settings', origin: app, body: '{"agent":"codex"}' })).status, 200);
  const started = await call({ method: 'POST', path: '/api/runner/runs', origin: app, body: '{"apiUrl":"http://evil.example","taskId":"task-1"}' });
  assert.equal(started.status, 202);
  assert.deepEqual(calls[1], ['start', { apiUrl: 'http://127.0.0.1:4174', taskId: 'task-1' }]);
  assert.equal((await call({ method: 'POST', path: '/api/runner/stop', origin: app, body: '{}' })).status, 200);
  await call({ method: 'POST', path: '/api/runner/settings', origin: app, body: '{"agent":"codex","model":null}' });
  assert.deepEqual(calls.at(-1), ['setModel', 'codex', null]);
});

test('page databases are changed only from the app origin', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-api-db-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl'), seed: false });
  const app = 'http://127.0.0.1:5173';
  const json = 'application/json';
  const noOrigin = await callApi(store, { method: 'POST', path: '/api/databases', contentType: json, body: '{"title":"Agent table"}' });
  assert.equal(noOrigin.status, 403);
  const foreign = await callApi(store, { method: 'POST', path: '/api/databases', origin: 'https://attacker.example', contentType: json, body: '{"title":"x"}' });
  assert.equal(foreign.status, 403);
  assert.equal(store.snapshot().databases.length, 0);

  const created = await callApi(store, { method: 'POST', path: '/api/databases', origin: app, contentType: json, body: '{"title":"Projects"}' });
  assert.equal(created.status, 201);
  const { id } = created.json().database;
  const row = await callApi(store, { method: 'POST', path: `/api/databases/${id}/rows`, origin: app, contentType: json, body: '{"title":"Launch"}' });
  assert.equal(row.status, 201);
  const noteId = row.json().note.id;
  const rowPath = `/api/databases/${id}/rows/${noteId}`;
  assert.equal((await callApi(store, { method: 'PATCH', path: rowPath, contentType: json, body: '{"values":{"status":"Done"}}' })).status, 403);
  const updated = await callApi(store, { method: 'PATCH', path: rowPath, origin: app, contentType: json, body: '{"values":{"status":"Done"}}' });
  assert.equal(updated.status, 200);
  assert.equal(updated.json().row.values.status, 'Done');
  const bad = await callApi(store, { method: 'PATCH', path: rowPath, origin: app, contentType: json, body: '{"values":{"status":"Nope"}}' });
  assert.equal(bad.status, 400);
  const favorite = { method: 'POST', path: '/api/pages/favorite', contentType: json, body: JSON.stringify({ id, favorite: true }) };
  assert.equal((await callApi(store, favorite)).status, 403);
  assert.equal((await callApi(store, { ...favorite, origin: app })).status, 200);
  const missing = await callApi(store, { method: 'PATCH', path: '/api/databases/none', origin: app, contentType: json, body: '{"title":"x"}' });
  assert.equal(missing.status, 404);
  const wrongMethod = await callApi(store, { method: 'DELETE', path: `/api/databases/${id}`, origin: app, contentType: json, body: '{}' });
  assert.equal(wrongMethod.status, 404);
});
