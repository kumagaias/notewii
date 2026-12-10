import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { prepareDatabasePath } from '../server/database-path.mjs';
import { openGraphStore } from '../server/graph-store.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));

test('default database is copied to a private user directory and keeps edits separate from the seed', (t) => {
  const directory = join(tmpdir(), `notewii-path-${process.pid}-${Date.now()}`);
  const projectRoot = join(directory, 'project');
  const home = join(directory, 'home');
  const seedPath = join(projectRoot, 'data', 'notewii.rl');
  mkdirSync(join(projectRoot, 'data'), { recursive: true });
  writeFileSync(seedPath, 'fictional seed');
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  const databasePath = prepareDatabasePath({ projectRoot, platform: 'darwin', home, explicitPath: '' });
  assert.equal(databasePath, join(home, 'Library', 'Application Support', 'Notewii Local', 'notewii.rl'));
  assert.equal(readFileSync(databasePath, 'utf8'), 'fictional seed');
  writeFileSync(databasePath, 'private note');
  assert.equal(readFileSync(seedPath, 'utf8'), 'fictional seed');
  assert.equal(statSync(databasePath).mode & 0o777, 0o600);

  const again = prepareDatabasePath({ projectRoot, platform: 'darwin', home, explicitPath: '' });
  assert.equal(again, databasePath);
  assert.equal(readFileSync(databasePath, 'utf8'), 'private note');
});

test('explicit NOTEWII_DB_PATH bypasses default seed copying', (t) => {
  const directory = join(tmpdir(), `notewii-path-explicit-${process.pid}-${Date.now()}`);
  const projectRoot = join(directory, 'project');
  const explicitPath = join(directory, 'alternate', 'workspace.rl');
  mkdirSync(join(projectRoot, 'data'), { recursive: true });
  writeFileSync(join(projectRoot, 'data', 'notewii.rl'), 'seed');
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  assert.equal(prepareDatabasePath({ projectRoot, explicitPath, platform: 'darwin' }), explicitPath);
  assert.equal(existsSync(explicitPath), false);
});

test('the packaged Relate seed stays unchanged when the copied runtime database is edited', (t) => {
  const directory = join(tmpdir(), `notewii-seed-copy-${process.pid}-${Date.now()}`);
  const seedPath = join(projectRoot, 'data', 'notewii.rl');
  const seedBytes = readFileSync(seedPath);
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  const databasePath = prepareDatabasePath({ projectRoot, platform: 'darwin', home: directory, explicitPath: '' });
  const store = openGraphStore({ databasePath });
  assert.ok(store.snapshot().graph.counts.nodes >= 9);
  store.updateNote({ noteId: 'note-review-trail', title: 'Private edit', body: 'A local-only change.' });
  assert.throws(() => store.decideProposal('proposal-sample', 'approved'), { status: 409, message: /changed after the proposal/ });
  assert.equal(store.snapshot().notes.find((note) => note.id === 'note-review-trail').body, 'A local-only change.');
  assert.deepEqual(readFileSync(seedPath), seedBytes);
});
