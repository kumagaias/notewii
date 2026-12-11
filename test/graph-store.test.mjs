import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openGraphStore } from '../server/graph-store.mjs';

test('Relate stores notes, connected context, tasks, and reviewed changes locally', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-graph-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  let ticks = 0;
  const store = openGraphStore({
    databasePath: join(directory, 'workspace.rl'),
    now: () => new Date(Date.UTC(2026, 11, 1, 0, 0, ticks++)).toISOString(),
  });

  const initial = store.snapshot();
  assert.equal(initial.workspace.name, 'Personal');
  assert.ok(initial.graph.counts.nodes >= 9);
  assert.ok(store.searchContext('offline capture').some((item) => item.type === 'Evidence'));

  const note = store.createNote({ title: 'Daily scratchpad', body: '' });
  assert.equal(note.body, '');
  const edited = store.updateNote({ noteId: note.id, title: 'Daily notes', body: 'A local draft.' });
  assert.equal(edited.title, 'Daily notes');
  assert.equal(store.snapshot().notes.find((item) => item.id === note.id).body, 'A local draft.');

  const firstTask = store.createTask({ title: 'Review source trail', prompt: 'Connect the idea to its evidence.', noteId: 'note-capture' });
  assert.equal(firstTask.status, 'queued');
  const claimedFirst = store.getNextTask();
  assert.equal(claimedFirst.id, firstTask.id);
  const rejected = store.createProposal({
    taskId: firstTask.id,
    noteId: claimedFirst.noteId,
    title: 'A rejected edit',
    body: 'This must not replace the existing text.',
    rationale: 'Used to verify that rejection is a no-op for the note.',
  });
  store.decideProposal(rejected.id, 'rejected', 'The reviewer wants more evidence.');
  assert.equal(store.snapshot().notes.find((item) => item.id === 'note-capture').body, initial.notes.find((item) => item.id === 'note-capture').body);
  assert.equal(store.snapshot().tasks.find((item) => item.id === firstTask.id).status, 'blocked');

  const secondTask = store.createTask({ title: 'Approve a grounded edit', prompt: 'Make a small reviewed update.', noteId: 'note-capture' });
  const claimedSecond = store.getNextTask();
  assert.equal(claimedSecond.id, secondTask.id);
  const approved = store.createProposal({
    taskId: secondTask.id,
    noteId: claimedSecond.noteId,
    title: 'Offline capture with a source trail',
    body: 'Keep the first draft local, then attach its evidence and follow-up work.',
    rationale: 'The connected interview supports this workflow.',
  });
  store.decideProposal(approved.id, 'approved');
  const final = store.snapshot();
  assert.equal(final.notes.find((item) => item.id === 'note-capture').body, 'Keep the first draft local, then attach its evidence and follow-up work.');
  assert.equal(final.proposals.find((item) => item.id === approved.id).status, 'approved');
  assert.equal(final.proposals.find((item) => item.id === rejected.id).status, 'rejected');
  assert.equal(final.tasks.find((item) => item.id === secondTask.id).status, 'succeeded');
});

test('approval refuses a proposal based on an outdated note revision', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-stale-proposal-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl') });
  const task = store.createTask({ title: 'Update review note', prompt: 'Propose an edit.', noteId: 'note-review-trail' });
  const claimed = store.getNextTask();
  const proposal = store.createProposal({
    taskId: task.id,
    noteId: claimed.noteId,
    title: 'Proposed update',
    body: 'This should not replace a newer note.',
    rationale: 'The note changed after this proposal was made.',
  });
  store.updateNote({ noteId: claimed.noteId, title: 'Updated review note', body: 'A newer, human-edited version.' });

  assert.throws(() => store.decideProposal(proposal.id, 'approved'), { status: 409, message: /changed after the proposal/ });
  const snapshot = store.snapshot();
  assert.equal(snapshot.notes.find((note) => note.id === claimed.noteId).body, 'A newer, human-edited version.');
  assert.equal(snapshot.proposals.find((item) => item.id === proposal.id).status, 'pending');
});

test('graph inputs stay bounded and invalid proposals cannot be applied', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-validation-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl') });

  assert.throws(() => store.createNote({ title: ' '.repeat(4), body: '' }), /title is required/);
  assert.throws(() => store.createNote({ title: 'Too much', body: 'x'.repeat(12001) }), /body is too long/);
  assert.throws(() => store.createTask({ title: 'No note', prompt: 'Try a missing note.', noteId: 'missing' }), /selected note is unavailable/);
  assert.throws(() => store.decideProposal('missing', 'approved'), /no longer awaiting review/);
});

test('get_next_task can claim a specific queued task instead of the oldest', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-target-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl'), seed: false });
  const note = store.createNote({ title: 'Target', body: 'Body' });
  const older = store.createTask({ title: 'Older', prompt: 'Older task', noteId: note.id });
  const newer = store.createTask({ title: 'Newer', prompt: 'Newer task', noteId: note.id });
  assert.equal(store.getNextTask({ taskId: newer.id }).id, newer.id);
  assert.equal(store.getNextTask({ taskId: newer.id }), null);
  assert.equal(store.getNextTask().id, older.id);
});

test('connected pages say what they connect through', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-via-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl') });
  const page = store.getNoteContext('note-review-trail').items.find((item) => item.id === 'note-capture');
  assert.deepEqual([page.viaTitles, page.viaTypes], [['Keep capture on this device'], ['Decision']]);
  const found = store.searchContext('offline').find((item) => item.id === 'note-review-trail');
  assert.deepEqual(found.viaTitles, ['Keep capture on this device']);
});
