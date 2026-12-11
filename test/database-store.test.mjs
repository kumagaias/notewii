import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openGraphStore } from '../server/graph-store.mjs';

test('a page database keeps rows as notes and relations as graph edges', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-db-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl'), seed: false });
  const target = store.createNote({ title: 'Pricing research', body: '' });

  const database = store.createDatabase({ title: 'Projects', locale: 'en' });
  assert.deepEqual(database.properties.map((property) => property.kind), ['select', 'date', 'relation']);
  const row = store.addRow({ databaseId: database.id, title: 'Launch' });
  const updated = store.updateRowValues({ databaseId: database.id, noteId: row.id, values: { status: 'Done', date: '2026-12-12', related: [target.id, 'missing-note'] } });
  assert.deepEqual(updated.values, { status: 'Done', date: '2026-12-12', related: [target.id] });

  const snapshot = store.snapshot();
  assert.deepEqual(snapshot.databases[0].rowIds, [row.id]);
  const rowNote = snapshot.notes.find((note) => note.id === row.id);
  assert.equal(rowNote.databaseId, database.id);
  assert.equal(rowNote.values.status, 'Done');
  assert.ok(snapshot.graph.relationships.some((link) => link.type === 'RELATES_TO' && link.sourceId === row.id && link.targetId === target.id));
  assert.ok(store.getNoteContext(row.id).items.some((item) => item.id === target.id));

  assert.throws(() => store.updateRowValues({ databaseId: database.id, noteId: row.id, values: { status: 'Shipped' } }), /no option/);
  assert.throws(() => store.updateRowValues({ databaseId: database.id, noteId: row.id, values: { unknown: 'x' } }), /Unknown property/);
  assert.throws(() => store.updateDatabase({ databaseId: database.id, properties: [{ id: 'a', name: 'A', kind: 'formula' }] }), /kind/);

  const cleared = store.updateRowValues({ databaseId: database.id, noteId: row.id, values: { related: [] } });
  assert.equal(cleared.values.related, undefined);
  assert.ok(!store.snapshot().graph.relationships.some((link) => link.type === 'RELATES_TO'));
  const renamed = store.updateDatabase({ databaseId: database.id, title: 'Roadmap' });
  assert.equal(renamed.title, 'Roadmap');
});

test('an agent can propose a new database with rows, and it is created only when approved', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-dbprop-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl'), seed: false });
  const note = store.createNote({ title: 'Sweets', body: '' });
  const task = store.createTask({ title: 'Make a table', prompt: 'Make a sweets database', noteId: note.id });
  store.getNextTask({ taskId: task.id });
  const proposal = store.proposeDatabaseChange({
    taskId: task.id, title: 'Sweets database', rationale: 'Asked for a table.',
    newDatabase: { title: 'World sweets', properties: [{ id: 'country', name: 'Country', kind: 'text' }, { id: 'kind', name: 'Kind', kind: 'select', options: ['Cake', 'Pastry'] }] },
    addRows: [{ title: 'Tiramisu', values: { country: 'Italy', kind: 'Cake' } }, { title: 'Baklava', body: '**Layers** of filo.', values: { country: 'Türkiye', kind: 'Pastry' } }],
  });
  assert.equal(store.listDatabases().length, 0);
  assert.throws(() => store.proposeDatabaseChange({ taskId: task.id, title: 'Bad', rationale: 'x', newDatabase: { title: 'X', properties: [] }, addRows: [{ title: 'A', values: { nope: 1 } }] }), /unknown property/);
  assert.equal(store.snapshot().proposals.find((item) => item.id === proposal.id).kind, 'database');
  store.decideProposal(proposal.id, 'approved', 'ok');
  const [database] = store.listDatabases();
  assert.equal(database.title, 'World sweets');
  const rows = store.snapshot().notes.filter((item) => item.databaseId === database.id);
  assert.deepEqual(rows.map((row) => [row.title, row.values.country, row.values.kind]).sort(), [['Baklava', 'Türkiye', 'Pastry'], ['Tiramisu', 'Italy', 'Cake']]);
  assert.equal(rows.find((row) => row.title === 'Baklava').body, '**Layers** of filo.');

  // A task on the database page sees its columns and rows, and can add a column and fill it in.
  const second = store.createTask({ title: 'Add origin year', prompt: 'Add a year column', databaseId: database.id });
  const claimed = store.getNextTask({ taskId: second.id });
  assert.equal(claimed.database.rows.length, 2);
  const tiramisu = claimed.database.rows.find((row) => row.title === 'Tiramisu');
  const change = store.proposeDatabaseChange({ taskId: second.id, title: 'Year', rationale: 'Asked.', databaseId: database.id,
    addProperties: [{ id: 'year', name: 'Year', kind: 'text' }], updateRows: [{ noteId: tiramisu.id, values: { year: '1960s' } }] });
  store.decideProposal(change.id, 'approved');
  assert.equal(store.snapshot().notes.find((item) => item.id === tiramisu.id).values.year, '1960s');
  assert.equal(store.snapshot().tasks.find((item) => item.id === second.id).status, 'succeeded');
});

test('pages and databases can be reordered and nested, never inside themselves', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-tree-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl'), seed: false });
  const a = store.createNote({ title: 'A' });
  const b = store.createNote({ title: 'B' });
  const c = store.createNote({ title: 'C' });
  const database = store.createDatabase({ title: 'Table' });
  const place = () => Object.fromEntries([...store.snapshot().notes, ...store.snapshot().databases]
    .filter((item) => !item.databaseId).map((item) => [item.title, [item.parentId, item.position]]));
  store.movePage({ id: c.id, parentId: null, index: 0 });
  assert.equal(place().C[1], 0);
  store.movePage({ id: b.id, parentId: a.id, index: 0 });
  store.movePage({ id: database.id, parentId: a.id, index: 0 });
  assert.deepEqual([place().B, place().Table], [[a.id, 1], [a.id, 0]]);
  assert.throws(() => store.movePage({ id: a.id, parentId: b.id, index: 0 }), /inside itself/);
  assert.throws(() => store.movePage({ id: a.id, parentId: database.id, index: 0 }), /only be nested under a page/);
  // A sub-page is a connection Relate can follow.
  assert.ok(store.getNoteContext(b.id).items.some((item) => item.id === a.id));
  store.movePage({ id: b.id, parentId: null, index: 5 });
  assert.equal(place().B[0], null);
});

test('property ids that reach Object.prototype are refused', async () => {
  const { validateProperties } = await import('../server/database-store.mjs');
  for (const id of ['__proto__', 'constructor', 'prototype']) {
    assert.throws(() => validateProperties([{ id, name: 'x', kind: 'text' }]), /invalid or repeated/);
  }
});

test('a database proposal that no longer fits is not applied, not even partly', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-dbstale-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl'), seed: false });
  const database = store.createDatabase({ title: 'Table' });
  store.updateDatabase({ databaseId: database.id, properties: [{ id: 'year', name: 'Year', kind: 'text' }] });
  const task = store.createTask({ title: 'Fill', prompt: 'Add rows', databaseId: database.id });
  store.getNextTask({ taskId: task.id });
  const proposal = store.proposeDatabaseChange({ taskId: task.id, title: 'Rows', rationale: 'Asked.', databaseId: database.id,
    addRows: [{ title: 'One', values: { year: '2020' } }, { title: 'Two', values: { year: '2021' } }] });
  // The person removes the column before the proposal is applied.
  store.updateDatabase({ databaseId: database.id, properties: [] });
  assert.throws(() => store.decideProposal(proposal.id, 'approved'), /unknown property/);
  assert.equal(store.listDatabases()[0].rowIds.length, 0);
  assert.equal(store.snapshot().proposals.find((item) => item.id === proposal.id).status, 'pending');
});
