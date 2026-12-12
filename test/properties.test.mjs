import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openGraphStore } from '../server/graph-store.mjs';

function workspace(t) {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-properties-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  let tick = 0;
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl'), seed: false, now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString() });
  const database = store.createDatabase({ title: 'Projects', locale: 'en' });
  const row = store.addRow({ databaseId: database.id, title: 'Launch' });
  const note = (id = row.id) => store.snapshot().notes.find((item) => item.id === id);
  const set = (property) => store.updateDatabase({ databaseId: database.id, property });
  const fill = (values, id = row.id) => store.updateRowValues({ databaseId: database.id, noteId: id, values });
  return { store, database, row, note, set, fill };
}

test('changing a property type converts the values that fit and clears the rest', (t) => {
  const { store, database, row, note, set, fill } = workspace(t);
  const other = store.addRow({ databaseId: database.id, title: 'Later' });
  set({ id: 'due', name: 'Due', kind: 'text' });
  fill({ due: '2026-12-12' });
  fill({ due: 'soon' }, other.id);
  const before = note().updatedAt;

  set({ id: 'due', name: 'Due date', kind: 'date' });
  assert.equal(note().values.due, '2026-12-12');
  assert.equal(note(other.id).values.due, undefined);
  assert.equal(note().updatedAt, before, 'a column change is not an edit of the row');

  const select = set({ id: 'due', name: 'Due date', kind: 'select', options: [] });
  assert.deepEqual(select.properties.find((property) => property.id === 'due').options, ['2026-12-12']);
  assert.equal(note().values.due, '2026-12-12');
  set({ id: 'due', name: 'Due date', kind: 'checkbox' });
  assert.equal(note().values.due, undefined);
  assert.equal(row.id, note().id);
});

test('relations keep their graph edges in step with the property type', (t) => {
  const { store, note, set, fill } = workspace(t);
  const target = store.createNote({ title: 'Pricing research', body: '' });
  const edges = () => store.snapshot().graph.relationships.filter((link) => link.type === 'RELATES_TO').length;
  fill({ related: [target.id] });
  assert.equal(edges(), 1);
  set({ id: 'related', name: 'Related', kind: 'text' });
  assert.equal(note().values.related, 'Pricing research');
  assert.equal(edges(), 0);
  set({ id: 'related', name: 'Related', kind: 'relation' });
  assert.deepEqual(note().values.related, [target.id]);
  assert.equal(edges(), 1);
});

test('one property is edited or removed without touching the others', (t) => {
  const { store, database, note, set, fill } = workspace(t);
  fill({ status: 'Done', date: '2026-12-12' });
  set({ id: 'status', name: 'State', kind: 'select', options: ['Open', 'Done'] });
  assert.equal(note().values.status, 'Done');
  set({ id: 'status', name: 'State', kind: 'select', options: ['Open'] });
  assert.equal(note().values.status, undefined);

  const removed = store.updateDatabase({ databaseId: database.id, removePropertyId: 'status' });
  assert.deepEqual(removed.properties.map((property) => property.id), ['date', 'related']);
  assert.deepEqual(note().values, { date: '2026-12-12' });
  assert.throws(() => store.updateDatabase({ databaseId: database.id, removePropertyId: 'status' }), /unavailable/);
  assert.throws(() => set(null), TypeError);
});

test('a property id that matches an Object method is only a name', (t) => {
  const { note, set } = workspace(t);
  set({ id: 'toString', name: 'Odd', kind: 'relation' });
  set({ id: 'toString', name: 'Odd', kind: 'select', options: [] });
  assert.deepEqual(note().values, {});
});

test('pages, rows and databases can be favorites', (t) => {
  const { store, database, row, note } = workspace(t);
  assert.equal(note().favorite, false);
  store.setFavorite({ id: row.id, favorite: true });
  store.setFavorite({ id: database.id, favorite: true });
  assert.equal(note().favorite, true);
  assert.equal(store.snapshot().databases[0].favorite, true);
  store.setFavorite({ id: row.id, favorite: false });
  assert.equal(note().favorite, false);
  assert.throws(() => store.setFavorite({ id: 'missing', favorite: true }), /unavailable/);
  assert.throws(() => store.setFavorite({ id: row.id, favorite: 'yes' }), TypeError);
});
