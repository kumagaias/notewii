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
