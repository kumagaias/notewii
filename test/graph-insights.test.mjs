import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openGraphStore } from '../server/graph-store.mjs';

function openTemporaryStore(t, prefix) {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return openGraphStore({ databasePath: join(directory, 'workspace.rl') });
}

test('impact preview finds notes that share a decision, never through hubs', (t) => {
  const store = openTemporaryStore(t, 'notewii-impact-');
  const unrelated = store.createNote({ title: 'Unrelated', body: 'Nothing shared.' });
  const impact = store.getImpact('note-capture');
  const review = impact.notes.find((note) => note.id === 'note-review-trail');
  assert.ok(review, 'the review note shares the local-first decision');
  assert.equal(review.depth, 2);
  assert.deepEqual(review.via, [{ type: 'Decision', title: 'Keep capture on this device' }]);
  assert.equal(impact.notes.some((note) => note.id === unrelated.id), false);
  assert.match(impact.cypher, /\*1\.\.3\]/);
  assert.doesNotMatch(impact.cypher, /NEEDS_CONTEXT|HAS_NOTE/, 'impact never travels through tasks or the workspace');
  assert.throws(() => store.getImpact('missing'), { status: 404 });
});

test('shortest connection explains how two notes relate', (t) => {
  const store = openTemporaryStore(t, 'notewii-path-');
  const linked = store.createNote({ title: 'Linked idea', body: 'Builds on [[Field notes: offline capture]].' });
  const lonely = store.createNote({ title: 'Lonely', body: '' });

  const path = store.getConnection('note-review-trail', linked.id);
  assert.equal(path.found, true);
  assert.deepEqual(path.steps.map((step) => step.id), ['note-review-trail', 'decision-local-first', 'note-capture', linked.id]);
  assert.deepEqual(path.relationships, ['FOLLOWS_DECISION', 'FOLLOWS_DECISION', 'LINKS_TO']);
  assert.match(path.cypher, /shortestPath/);

  const none = store.getConnection('note-review-trail', lonely.id);
  assert.equal(none.found, false, 'the workspace hub must not count as a connection');
  assert.equal(store.getConnection('note-capture', 'note-capture').found, false);
});

test('gaps list missing patterns and close once knowledge is added', (t) => {
  const store = openTemporaryStore(t, 'notewii-gaps-');
  const note = store.createNote({ title: 'Pricing idea', body: 'Charge per workspace.' });
  let gaps = store.getGaps();
  assert.ok(gaps.notesWithoutEvidence.some((gap) => gap.id === note.id));
  assert.equal(gaps.decisionsWithoutEvidence.length, 0);

  const decision = store.addNoteKnowledge({ noteId: note.id, kind: 'Decision', title: 'Price per workspace', text: 'Simple to explain.' });
  gaps = store.getGaps();
  assert.deepEqual(gaps.decisionsWithoutEvidence.map((gap) => [gap.id, gap.noteId]), [[decision.id, note.id]]);
  assert.ok(gaps.decisionsWithoutChecks.some((gap) => gap.id === decision.id));

  const task = store.createGapTask({ gap: 'decisionsWithoutEvidence', targetId: decision.id });
  assert.equal(task.status, 'queued');
  assert.match(task.prompt, /titled "Price per workspace"/);
  assert.equal(store.getNextTask().noteId, note.id);

  store.addNoteKnowledge({ noteId: note.id, kind: 'Evidence', title: 'Interview 07', text: 'Teams buy per workspace.', decisionId: decision.id });
  store.addNoteKnowledge({ noteId: note.id, kind: 'Check', title: 'Pricing page test', text: 'pending', decisionId: decision.id });
  gaps = store.getGaps();
  assert.equal(gaps.decisionsWithoutEvidence.some((gap) => gap.id === decision.id), false);
  assert.equal(gaps.decisionsWithoutChecks.some((gap) => gap.id === decision.id), false);
  assert.equal(gaps.notesWithoutEvidence.some((gap) => gap.id === note.id), false);
  assert.throws(() => store.createGapTask({ gap: 'decisionsWithoutEvidence', targetId: decision.id }), { status: 409 });
  assert.throws(() => store.createGapTask({ gap: 'constructor', targetId: decision.id }), /known gap type/);
});

test('knowledge input is allowlisted and decisions must be connected', (t) => {
  const store = openTemporaryStore(t, 'notewii-knowledge-');
  const note = store.createNote({ title: 'Separate', body: '' });
  assert.throws(() => store.addNoteKnowledge({ noteId: note.id, kind: 'Workspace', title: 'x' }), /kind must be/);
  assert.throws(() => store.addNoteKnowledge({ noteId: note.id, kind: '__proto__', title: 'x' }), /kind must be/);
  assert.throws(() => store.addNoteKnowledge({ noteId: note.id, kind: 'Check', title: 'No decision' }), /validate a decision/);
  assert.throws(() => store.addNoteKnowledge({ noteId: note.id, kind: 'Evidence', title: 'x', decisionId: 'decision-local-first' }), /already be connected/);
  assert.throws(() => store.addNoteKnowledge({ noteId: note.id, kind: 'Evidence', title: 'x', text: 'y'.repeat(1201) }), /too long/);
  const viaLink = store.createNote({ title: 'Via link', body: '[[Field notes: offline capture]]' });
  assert.throws(() => store.addNoteKnowledge({ noteId: viaLink.id, kind: 'Check', title: 'x', decisionId: 'decision-local-first' }), /already be connected/,
    'a decision reached only through another note is not this note\'s decision');
  assert.throws(() => store.addNoteKnowledge({ noteId: 'missing', kind: 'Evidence', title: 'x' }), { status: 404 });
});

test('note history shows review decisions with their citations', (t) => {
  const store = openTemporaryStore(t, 'notewii-history-');
  assert.deepEqual(store.getHistory('note-review-trail').entries, []);
  store.decideProposal('proposal-sample', 'approved');
  const [entry] = store.getHistory('note-review-trail').entries;
  assert.equal(entry.decision, 'approved');
  assert.equal(entry.author, 'Local coding agent');
  assert.equal(typeof entry.id, 'string');
  assert.deepEqual([...entry.citations].sort(), ['Keep capture on this device', 'Relaunch preserves notes']);
});
