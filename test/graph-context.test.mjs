import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseWikiLinks } from '../server/graph-context.mjs';
import { openGraphStore } from '../server/graph-store.mjs';

function openTemporaryStore(t, prefix) {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return openGraphStore({ databasePath: join(directory, 'workspace.rl') });
}

test('connected context never travels through the workspace or agent hubs', (t) => {
  const store = openTemporaryStore(t, 'notewii-hub-');
  const unrelated = store.createNote({ title: 'Private salary note', body: 'Unrelated to capture.' });

  const searched = store.searchContext('offline capture', 24);
  assert.equal(searched.some((item) => item.id === unrelated.id), false);
  assert.equal(searched.some((item) => item.type === 'Workspace' || item.type === 'Agent'), false);
  assert.equal(new Set(searched.map((item) => item.id)).size, searched.length);

  const context = store.getNoteContext('note-capture');
  const ids = context.items.map((item) => item.id);
  assert.equal(ids.includes(unrelated.id), false);
  assert.equal(ids.includes('workspace-notewii'), false);
  assert.equal(ids.includes('agent-local'), false);
  assert.deepEqual(context.items.find((item) => item.id === 'evidence-interview-03').relationPath, ['GROUNDED_IN']);
  assert.ok(context.relationships.every((link) => [context.note.id, ...ids].includes(link.sourceId)));
  assert.throws(() => store.getNoteContext('missing'), { status: 404 });
});

test('[[wiki links]] become LINKS_TO relationships that stay in sync with the note body', (t) => {
  const store = openTemporaryStore(t, 'notewii-links-');
  const created = store.createNote({ title: 'Weekly plan', body: 'Start from [[field notes: offline capture]] and [[Nowhere]].' });
  assert.deepEqual(created.links.map((link) => link.id), ['note-capture']);
  const linked = store.getNoteContext(created.id).items;
  assert.deepEqual(linked.find((item) => item.id === 'note-capture').relationPath, ['LINKS_TO']);
  assert.ok(linked.some((item) => item.id === 'decision-local-first'), 'links extend the context to the linked note\'s decision');
  assert.ok(store.getNoteContext('note-capture').items.some((item) => item.id === created.id), 'backlinks are visible from the target');

  const edited = store.updateNote({ noteId: created.id, title: 'Weekly plan', body: 'No links any more.' });
  assert.deepEqual(edited.links, []);
  assert.equal(store.getNoteContext(created.id).items.length, 0);
  assert.deepEqual(parseWikiLinks('[[A]] [[a]] [[ ]] [[B]]'), ['a', 'b']);
});

test('proposals cite only connected context and approval keeps the lineage', (t) => {
  const store = openTemporaryStore(t, 'notewii-citations-');
  const other = store.createNote({ title: 'Unconnected', body: 'Not part of capture.' });
  const task = store.createTask({ title: 'Ground the capture note', prompt: 'Cite evidence.', noteId: 'note-capture' });
  const base = { taskId: task.id, noteId: 'note-capture', title: 'Grounded edit', body: 'Capture stays local.', rationale: 'Interview 03.' };

  assert.throws(() => store.createProposal(base), { status: 409, message: /Claim this task/ });
  store.getNextTask();
  assert.throws(() => store.createProposal({ ...base, citedNodeIds: [other.id] }), /connected to the target note/);
  assert.throws(() => store.createProposal({ ...base, citedNodeIds: ['task-sample-review'] }), /connected to the target note/);
  assert.throws(() => store.createProposal({ ...base, citedNodeIds: Array.from({ length: 9 }, (_, index) => `id-${index}`) }), /at most 8/);

  const proposal = store.createProposal({ ...base, citedNodeIds: ['evidence-interview-03', 'decision-local-first'] });
  assert.equal(proposal.proposedTitle, 'Field notes: offline capture', 'the note title is kept unless proposedTitle is given');
  const pending = store.snapshot().proposals.find((item) => item.id === proposal.id);
  assert.deepEqual(pending.citations.map((item) => item.id).sort(), ['decision-local-first', 'evidence-interview-03']);
  assert.ok(pending.citations.every((item) => Array.isArray(item.relationPath)));

  const decided = store.decideProposal(proposal.id, 'approved');
  assert.equal(decided.title, 'Field notes: offline capture');
  const supported = store.getNoteContext('note-capture').relationships
    .filter((link) => link.sourceId === 'note-capture' && link.type === 'SUPPORTED_BY').map((link) => link.targetId).sort();
  assert.deepEqual(supported, ['decision-local-first', 'evidence-interview-03']);
});

test('the starter proposal arrives with cited decision and check', (t) => {
  const store = openTemporaryStore(t, 'notewii-seed-citations-');
  const sample = store.snapshot().proposals.find((item) => item.id === 'proposal-sample');
  assert.deepEqual(sample.citations.map((item) => item.id).sort(), ['check-restart', 'decision-local-first']);
  assert.deepEqual(sample.citations.find((item) => item.id === 'decision-local-first').relationPath, ['FOLLOWS_DECISION']);
});
