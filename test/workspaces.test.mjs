import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { buildAgentCommand, runPrompt } from '../server/agent-runner.mjs';
import { createWorkspaceRunner } from '../server/app.mjs';
import { openGraphStore } from '../server/graph-store.mjs';
import { handleApiRequest } from '../server/http-api.mjs';
import { checkFolder, chooseFolder } from '../server/workspace-folder.mjs';

const apiUrl = 'http://127.0.0.1:4174';

function setup(t) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'notewii-workspaces-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ['data', 'project']) mkdirSync(join(root, name));
  const store = openGraphStore({ databasePath: join(root, 'data', 'workspace.rl'), seed: false });
  return { root, folder: join(root, 'project'), store };
}

async function waitUntil(check) {
  for (let started = Date.now(); !check();) {
    if (Date.now() - started > 5000) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test('only a real project folder is accepted', (t) => {
  const { root } = setup(t);
  const home = join(root, 'home');
  for (const path of ['home/code/app', 'home/.ssh', 'home/Library/Keychains']) mkdirSync(join(root, path), { recursive: true });
  writeFileSync(join(home, 'code', 'file.txt'), '');
  symlinkSync(join(home, '.ssh'), join(home, 'code', 'link'));
  const options = { home, dataDirectory: join(root, 'data') };
  assert.equal(checkFolder('~/code/app', options), join(home, 'code', 'app'));
  assert.equal(checkFolder(` ${join(home, 'code', 'app')}/ `, options), join(home, 'code', 'app'));
  for (const path of ['', 'code/app', '/', home, root, join(home, 'missing'), join(home, 'code', 'file.txt'), join(home, '.ssh'), join(home, 'Library', 'Keychains'), join(home, 'code', 'link'), join(root, 'data'), null]) {
    assert.throws(() => checkFolder(path, options), TypeError, String(path));
  }
});

test('the folder dialog runs a fixed command and treats cancel as no choice', async () => {
  const answer = (error, stdout = '') => (command, args, options, done) => done(error, stdout);
  assert.equal(await chooseFolder({ platform: 'darwin', execFileImpl: answer(null, '/Users/you/app/\n') }), '/Users/you/app/');
  assert.equal(await chooseFolder({ platform: 'darwin', execFileImpl: answer(Object.assign(new Error('cancelled'), { code: 1 })) }), null);
  await assert.rejects(chooseFolder({ platform: 'linux', execFileImpl: answer(Object.assign(new Error('missing'), { code: 'ENOENT' })) }), /Type the path/);
  await assert.rejects(chooseFolder({ platform: 'win32' }), /Type the path/);
});

test('a workspace gets one board, and its folder covers everything under the page', (t) => {
  const { store, folder } = setup(t);
  const { id, boardId } = store.setWorkspace({ path: folder });
  const page = store.snapshot().notes.find((note) => note.id === id);
  assert.deepEqual([page.title, page.workspacePath], ['project', folder]);
  const board = store.snapshot().databases.find((database) => database.id === boardId);
  assert.equal(board.parentId, id);
  assert.deepEqual(board.properties[0].options, ['Todo', 'In progress', 'Needs approval', 'Done']);

  const child = store.createNote({ title: 'Design', body: '' });
  assert.throws(() => store.setWorkspace({ id: boardId, path: folder }), /unavailable/);
  store.movePage({ id: child.id, parentId: id, index: 0 });
  assert.throws(() => store.setWorkspace({ id: child.id, path: folder }), /top-level/);
  const card = store.addRow({ databaseId: boardId, title: 'Fix it', values: { status: 'Todo' } });
  const outside = store.createNote({ title: 'Diary', body: '' });
  const folderFor = (target) => store.folderForTask(store.createTask({ title: 'x', prompt: 'x', ...target }).id);
  assert.equal(folderFor({ noteId: id }), folder);
  assert.equal(folderFor({ noteId: child.id }), folder);
  assert.equal(folderFor({ noteId: card.id }), folder);
  assert.equal(folderFor({ noteId: outside.id }), null);

  store.setWorkspace({ id, path: null });
  assert.equal(folderFor({ noteId: card.id }), null);
  store.setWorkspace({ id, path: folder });
  assert.equal(store.snapshot().databases.length, 1);
  rmSync(folder, { recursive: true });
  assert.throws(() => folderFor({ noteId: id }), /No folder/);
});

test('from the workspace page the agent can add cards to its board, and to no other database', (t) => {
  const { store, folder } = setup(t);
  const { id, boardId } = store.setWorkspace({ path: folder });
  const other = store.createDatabase({ title: 'Other' });
  const task = store.createTask({ title: 'Plan', prompt: 'List the work', noteId: id });
  assert.equal(store.getNextTask({ taskId: task.id }).database.id, boardId);
  const change = { taskId: task.id, title: 'Cards', rationale: 'Asked.', addRows: [{ title: 'Write tests', values: { status: 'Todo' } }] };
  assert.throws(() => store.proposeDatabaseChange({ ...change, addRows: [{ title: 'Write tests' }], databaseId: other.id }), /only the database/);
  store.decideProposal(store.proposeDatabaseChange({ ...change, databaseId: boardId }).id, 'approved');
  assert.equal(store.snapshot().notes.find((note) => note.title === 'Write tests').values.status, 'Todo');
});

/** A runner whose agent does what `work` says for each claimed task. */
function boardRunner(t, work) {
  const context = setup(t);
  const { store, root, folder } = context;
  const { boardId } = store.setWorkspace({ path: folder });
  const calls = [];
  const spawnImpl = (command, args, options) => {
    const taskId = args.join(' ').match(/taskId "([^"]+)"/)[1];
    calls.push({ args, cwd: options.cwd });
    return spawn(process.execPath, ['-e', work(taskId, calls.length) ?? ''], options);
  };
  const runner = createWorkspaceRunner({ store, settingsPath: join(root, 'settings.json'), env: { PATH: '/bin' }, logger: {}, platform: 'darwin', locate: () => '/bin/claude', spawnImpl });
  const add = (title, status = 'Todo') => store.addRow({ databaseId: boardId, title, values: { status } });
  const column = (card) => store.snapshot().notes.find((note) => note.id === card.id).values.status;
  return { ...context, boardId, calls, runner, add, column };
}

test('cards in the first column are worked on one by one and end in Done', async (t) => {
  let seen = null;
  const board = boardRunner(t, (taskId) => {
    const { noteId } = board.store.getNextTask({ taskId });
    seen ??= board.column({ id: noteId });
    board.store.recordTaskResult({ taskId, status: 'succeeded', summary: 'Did it.' });
  });
  const cards = [board.add('First'), board.add('Second')];
  const unnamed = board.add('Untitled');
  const parked = board.add('Parked', 'Done');
  board.runner.pickUpCards({ apiUrl });
  assert.equal(board.calls.length, 0, 'nothing runs before an agent is chosen');
  board.runner.setAgent('claude');
  board.runner.pickUpCards({ apiUrl });
  await waitUntil(() => cards.every((card) => board.column(card) === 'Done') && board.runner.status().run.state !== 'running');
  assert.equal(seen, 'In progress');
  assert.equal(board.calls.length, 2);
  assert.deepEqual([board.column(unnamed), board.column(parked)], ['Todo', 'Done']);
  assert.equal(board.calls[0].cwd, board.folder);
  assert.equal(board.store.snapshot().tasks.find((task) => task.pageId === cards[0].id).result, 'Did it.');

  // A card put back in the first column is worked on again.
  board.store.updateRowValues({ databaseId: board.boardId, noteId: cards[0].id, values: { status: 'Todo' } });
  board.runner.pickUpCards({ apiUrl });
  await waitUntil(() => board.calls.length === 3 && board.column(cards[0]) === 'Done');
});

test('a card that fails waits for the person instead of running again', async (t) => {
  const board = boardRunner(t, (taskId, call) => {
    board.store.getNextTask({ taskId });
    if (call === 1) return 'process.exit(1)';
    return '';
  });
  const failing = board.add('Breaks');
  const next = board.add('Works');
  board.runner.setAgent('claude');
  board.runner.pickUpCards({ apiUrl });
  await waitUntil(() => board.column(next) === 'Done' && board.runner.status().run.state !== 'running');
  assert.equal(board.column(failing), 'Needs approval');
  board.runner.pickUpCards({ apiUrl });
  assert.equal(board.calls.length, 2);
});

test('a queued card that leaves the first column is not worked on', (t) => {
  const { store, folder } = setup(t);
  const { boardId } = store.setWorkspace({ path: folder });
  const card = store.addRow({ databaseId: boardId, title: 'Maybe', values: { status: 'Todo' } });
  assert.equal(store.queueTodoCards().length, 1);
  assert.equal(store.queueTodoCards().length, 0, 'a waiting card is queued once');
  store.updateRowValues({ databaseId: boardId, noteId: card.id, values: { status: 'Done' } });
  store.queueTodoCards();
  assert.equal(store.nextQueuedTaskId(), null);
  assert.equal(store.snapshot().notes.find((note) => note.id === card.id).values.status, 'Done');
  store.privacy.setConfidential({ id: card.id, confidential: true });
  store.updateRowValues({ databaseId: boardId, noteId: card.id, values: { status: 'Todo' } });
  assert.equal(store.queueTodoCards().length, 0, 'a confidential card is never sent');
});

test('the agent gets file tools only in a workspace folder, and writes only with auto-apply', () => {
  const input = { executable: '/bin/agent', nodePath: '/bin/node', mcpScript: '/app/mcp.mjs', apiUrl, workDir: '/tmp/work', taskId: 'task-1' };
  const value = (args, flag) => args[args.indexOf(flag) + 1];
  const claude = (extra) => buildAgentCommand('claude', { ...input, ...extra }).args;
  assert.equal(value(claude({ autoApply: true }), '--tools'), '');
  assert.equal(value(claude({ folder: '/code' }), '--tools'), 'Read,Glob,Grep');
  const write = claude({ folder: '/code', autoApply: true });
  assert.equal(value(write, '--tools'), 'Read,Glob,Grep,Edit,Write');
  assert.ok(write.includes('--restricted'));
  assert.ok(value(write, '--disallowedTools').includes('Read(**/.env)'));
  assert.ok(!write.join(' ').includes('Bash'));

  const codex = (extra) => buildAgentCommand('codex', { ...input, ...extra }).args;
  assert.equal(value(codex({ autoApply: true }), '--sandbox'), 'read-only');
  assert.equal(value(codex({ folder: '/code' }), '--sandbox'), 'read-only');
  assert.equal(value(codex({ folder: '/code', autoApply: true }), '--sandbox'), 'workspace-write');
  assert.equal(value(codex({ folder: '/code', autoApply: true }), '-C'), '/code');
  for (const option of ['network_access=false', 'exclude_slash_tmp=true', 'exclude_tmpdir_env_var=true']) assert.ok(codex({ folder: '/code', autoApply: true }).includes(`sandbox_workspace_write.${option}`));
  assert.match(runPrompt('task-1'), /Do not edit files/);
  assert.doesNotMatch(runPrompt('task-1', { autoApply: true, inFolder: true }), /Do not edit files/);
});

test('only the app can set a workspace or open the folder dialog', async (t) => {
  const { store, folder } = setup(t);
  let dialogs = 0;
  const call = async (path, body, origin) => {
    const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: path, headers: { host: '127.0.0.1:4174', 'content-type': 'application/json', ...(origin ? { origin } : {}) } });
    const response = { writeHead(status) { this.status = status; }, end(payload) { this.body = JSON.parse(payload); } };
    await handleApiRequest(store, request, response, { logger: {}, folderDialog: async () => { dialogs += 1; return folder; } });
    return response;
  };
  for (const origin of [undefined, 'https://attacker.example']) {
    assert.equal((await call('/api/workspaces', { path: folder }, origin)).status, 403);
    assert.equal((await call('/api/workspaces/choose', {}, origin)).status, 403);
  }
  assert.equal(dialogs, 0);
  const app = 'http://127.0.0.1:5173';
  assert.equal((await call('/api/workspaces/choose', {}, app)).body.path, folder);
  assert.equal((await call('/api/workspaces', { path: folder }, app)).status, 200);
  assert.equal((await call('/api/workspaces', { path: '/' }, app)).status, 400);
});
