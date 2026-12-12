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
  const task = snapshot.tasks.find((item) => item.id === first.id);
  assert.deepEqual([task.created, task.changed], [[], [{ kind: 'note', id: note.id }]]);
  assert.equal(runner.status().run.taskId, second.id);

  assert.throws(() => runner.setAutoApply('yes'), TypeError);
  assert.equal(runner.setAutoApply(false).autoApply, false);
});

test('the browser opens only a loopback app URL, with a fixed program and no shell', async () => {
  const { openInBrowser } = await import('../server/app.mjs');
  const calls = [];
  const spawnImpl = (command, args, options) => { calls.push({ command, args, options }); return { on() {}, unref() {} }; };
  assert.equal(openInBrowser('http://127.0.0.1:4174/', { platform: 'darwin', spawnImpl }), true);
  assert.equal(openInBrowser('http://127.0.0.1:4174/', { platform: 'linux', spawnImpl }), true);
  assert.equal(openInBrowser('https://example.com/', { platform: 'darwin', spawnImpl }), false);
  assert.equal(openInBrowser('http://127.0.0.1:4174/;rm', { platform: 'darwin', spawnImpl }), false);
  assert.deepEqual(calls.map((call) => [call.command, call.args[0], call.options.shell]), [['open', 'http://127.0.0.1:4174/', false], ['xdg-open', 'http://127.0.0.1:4174/', false]]);
});

test('the agent is told whether its change is applied automatically', async () => {
  const { runPrompt } = await import('../server/agent-runner.mjs');
  assert.match(runPrompt('task-1', { autoApply: true }), /applies your proposed change/);
  assert.match(runPrompt('task-1', { autoApply: false }), /waiting for their approval/);
});
