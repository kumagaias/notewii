import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { handleApiRequest } from '../server/http-api.mjs';
import { openGraphStore } from '../server/graph-store.mjs';

async function callApi(store, { method = 'GET', path = '/', origin, contentType, body } = {}) {
  const request = Readable.from(body === undefined ? [] : [Buffer.from(body)]);
  request.method = method;
  request.url = path;
  request.headers = {
    ...(origin ? { origin } : {}),
    ...(contentType ? { 'content-type': contentType } : {}),
  };
  const response = {
    writeHead(status, headers = {}) { this.status = status; this.headers = headers; },
    end(payload = '') { this.payload = payload; },
  };
  await handleApiRequest(store, request, response, { logger: {} });
  return { ...response, json: () => JSON.parse(response.payload || '{}') };
}

test('local API handler serves note operations and rejects foreign browser origins', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-api-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl') });

  const health = await callApi(store, { path: '/api/health' });
  assert.deepEqual(health.json(), { ok: true, localOnly: true });
  assert.equal(health.headers['cache-control'], 'no-store');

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

  const unsupported = await callApi(store, { method: 'POST', path: '/api/notes', contentType: 'text/plain', body: 'nope' });
  assert.equal(unsupported.status, 415);
});
