import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { handleApiRequest } from '../server/http-api.mjs';
import { openGraphStore } from '../server/graph-store.mjs';

const APP = 'http://127.0.0.1:5173';

async function call(store, method, path, body, origin) {
  const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  Object.assign(request, { method, url: path, headers: { host: '127.0.0.1:4174', ...(origin ? { origin } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) } });
  const response = { writeHead(status) { this.status = status; }, end(payload = '') { this.payload = payload; } };
  await handleApiRequest(store, request, response, { logger: {}, appPort: 5173, apiPort: 4174 });
  return { status: response.status, json: JSON.parse(response.payload || '{}') };
}

function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-privacy-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return openGraphStore({ databasePath: join(directory, 'workspace.rl'), seed: false });
}

test('sensitive values are replaced before the agent sees them and matched back when it proposes', async (t) => {
  const store = setup(t);
  const note = store.createNote({ title: 'Deal with Acme Corp', body: 'Contact taro@example.com or 090-1234-5678. Key sk-abcdefghijklmnopqrstu. Card 4242 4242 4242 4242.' });
  assert.equal((await call(store, 'POST', '/api/privacy/terms', { value: 'Acme Corp' }, APP)).status, 201);
  assert.equal((await call(store, 'POST', '/api/privacy/terms', { value: 'Nope' })).status, 403, 'only the app can add terms');
  const task = store.createTask({ title: 'Tidy', prompt: 'Tidy the Acme Corp note', noteId: note.id });
  const sent = (await call(store, 'POST', '/api/agent/next', { taskId: task.id })).json.task;
  const raw = JSON.stringify(sent);
  for (const secret of ['Acme Corp', 'taro@example.com', '090-1234-5678', 'sk-abcdefghijklmnopqrstu', '4242 4242 4242 4242']) assert.ok(!raw.includes(secret), secret);
  assert.match(sent.noteBody, /⟦EMAIL_[0-9a-f]{8}⟧/);
  assert.match(sent.prompt, /⟦TERM_[0-9a-f]{8}⟧/);

  // The agent rewrites the note keeping the placeholders; the saved proposal has the real values.
  const body = `## Contacts\n\n${sent.noteBody}`;
  const created = await call(store, 'POST', '/api/agent/proposals', { taskId: task.id, noteId: note.id, title: 'Tidy', body, rationale: 'Asked.', proposedTitle: sent.noteTitle });
  assert.equal(created.status, 201);
  store.decideProposal(created.json.proposal.id, 'approved');
  const saved = store.snapshot().notes.find((item) => item.id === note.id);
  assert.equal(saved.title, 'Deal with Acme Corp');
  assert.match(saved.body, /taro@example\.com.*090-1234-5678/s);

  // A placeholder the app never issued is refused.
  const second = store.createTask({ title: 'x', prompt: 'x', noteId: note.id });
  await call(store, 'POST', '/api/agent/next', { taskId: second.id });
  const forged = await call(store, 'POST', '/api/agent/proposals', { taskId: second.id, noteId: note.id, title: 'x', body: 'Send to ⟦EMAIL_deadbeef⟧', rationale: 'x' });
  assert.equal(forged.status, 400);
});

test('confidential pages, and everything under them, never reach the agent', async (t) => {
  const store = setup(t);
  const secret = store.createNote({ title: 'Salary review', body: 'Private numbers.' });
  const child = store.createNote({ title: 'Notes under salary', body: 'Also private.' });
  const open = store.createNote({ title: 'Team plan', body: 'Links to [[Notes under salary]] and [[Salary review]].' });
  store.movePage({ id: child.id, parentId: secret.id, index: 0 });
  assert.equal((await call(store, 'POST', '/api/privacy/confidential', { id: secret.id, confidential: true }, APP)).status, 200);

  // Marking the parent covers the sub-page, found by following CHILD_OF in Relate.
  assert.deepEqual([...store.privacy.confidentialIds()].sort(), [child.id, secret.id].sort());
  const flags = Object.fromEntries(store.snapshot().notes.map((note) => [note.title, note.confidential]));
  assert.deepEqual(flags, { 'Salary review': true, 'Notes under salary': true, 'Team plan': false });

  assert.throws(() => store.createTask({ title: 'x', prompt: 'x', noteId: child.id }), (error) => error.status === 403);
  const task = store.createTask({ title: 'x', prompt: 'Summarise', noteId: open.id });
  const sent = (await call(store, 'POST', '/api/agent/next', { taskId: task.id })).json.task;
  assert.ok(!JSON.stringify(sent.context).includes('Salary'), 'no confidential page in the context');
  assert.ok(!JSON.stringify(sent).includes('Salary'), 'not even a [[link]] to it in the open page');
  assert.match(sent.noteBody, /\[\[⟦PAGE_[0-9a-f]{8}⟧\]\]/);
  const context = (await call(store, 'GET', `/api/agent/notes/${open.id}/context`)).json;
  assert.ok(!JSON.stringify(context.items).includes('Salary'));
  assert.equal((await call(store, 'GET', `/api/agent/notes/${secret.id}/context`)).status, 403);
  // A message queued before the page was marked is not sent either.
  const queued = store.createTask({ title: 'x', prompt: 'x', noteId: open.id });
  await call(store, 'POST', '/api/privacy/confidential', { id: open.id, confidential: true }, APP);
  assert.equal((await call(store, 'POST', '/api/agent/next', { taskId: queued.id })).status, 403);
  assert.equal(store.snapshot().tasks.find((item) => item.id === queued.id).status, 'blocked');
  const search = (await call(store, 'GET', '/api/agent/context?query=private')).json;
  assert.deepEqual(search.items, []);
});

test('a short term never breaks a placeholder made for a longer one', async (t) => {
  const store = setup(t);
  await call(store, 'POST', '/api/privacy/terms', { value: 'Project Falcon' }, APP);
  await call(store, 'POST', '/api/privacy/terms', { value: 'ab' }, APP);
  await call(store, 'POST', '/api/privacy/terms', { value: 'TERM' }, APP);
  const sent = store.privacy.redact('Project Falcon and ab, written by a TERM team.');
  assert.ok(!/Falcon|\bab\b|TERM team/.test(sent.replace(/⟦[A-Z]+_[0-9a-f]{8}⟧/g, '')), sent);
  assert.equal(store.privacy.restore(sent), 'Project Falcon and ab, written by a TERM team.');
});
