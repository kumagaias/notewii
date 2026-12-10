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
  assert.deepEqual(health.json(), { ok: true, localOnly: true });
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
