import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createWorkspaceRunner } from '../server/app.mjs';
import { openGraphStore } from '../server/graph-store.mjs';

const waitUntil = async (check, timeoutMs = 5000) => {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

test('auto-apply approves the run\'s proposal and the next queued message runs by itself', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-workspace-runner-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl'), seed: false });
  const note = store.createNote({ title: 'Plan', body: 'First draft.' });
  const first = store.createTask({ title: 'Rewrite', prompt: 'Rewrite the plan.', noteId: note.id });
  const second = store.createTask({ title: 'Question', prompt: 'What is next?', noteId: note.id });
  const calls = [];
  // The fake agent claims its task and proposes a change through the store, as the MCP tools would.
  const spawnImpl = (command, args, options) => {
    const taskId = args.join(' ').match(/taskId "([^"]+)"/)?.[1];
    calls.push(taskId);
    const claimed = store.getNextTask({ taskId });
    if (taskId === first.id) store.createProposal({ taskId, noteId: claimed.noteId, title: 'Rewrite', body: 'Second draft.', rationale: 'Asked to rewrite.' });
    return spawn(process.execPath, ['-e', ''], options);
  };
  const runner = createWorkspaceRunner({ store, settingsPath: join(directory, 'settings.json'), env: { PATH: '/bin' }, logger: {}, platform: 'darwin', locate: () => '/bin/codex', spawnImpl });
  assert.equal(runner.status().autoApply, true);
  runner.setAgent('codex');
  runner.start({ apiUrl: 'http://127.0.0.1:4174', taskId: first.id });
  await waitUntil(() => calls.length === 2 && runner.status().run.state === 'succeeded');
  assert.deepEqual(calls, [first.id, second.id]);
  const snapshot = store.snapshot();
  assert.equal(snapshot.notes.find((item) => item.id === note.id).body, 'Second draft.');
  assert.equal(snapshot.pendingCount, 0);

  assert.throws(() => runner.setAutoApply('yes'), TypeError);
  assert.equal(runner.setAutoApply(false).autoApply, false);
});
