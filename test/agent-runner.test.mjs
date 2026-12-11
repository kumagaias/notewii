import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MCP_TOOLS, RUN_PROMPT, buildAgentCommand, createAgentRunner, findExecutable } from '../server/agent-runner.mjs';

const commandInput = { executable: '/bin/agent', nodePath: '/bin/node', mcpScript: '/app/server/mcp-stdio.mjs', apiUrl: 'http://127.0.0.1:4174', workDir: '/tmp/work' };

function tempDir(t) {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-runner-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/** Replaces the agent with a small Node script, keeping the runner's spawn options. */
function fakeSpawn(script, calls = []) {
  return (command, args, options) => {
    calls.push({ command, args, options });
    return spawn(process.execPath, ['-e', script], options);
  };
}

function waitFor(runner, state, timeoutMs = 5000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const current = runner.status();
      if (current.run.state === state) resolve(current);
      else if (Date.now() - started > timeoutMs) reject(new Error(`run stayed ${current.run.state}`));
      else setTimeout(check, 20);
    };
    check();
  });
}

test('PATH lookup ignores relative entries so the working directory cannot plant an agent', () => {
  const seen = [];
  const found = findExecutable('codex', { pathEnv: ['.', 'bin', '/usr/local/bin', '/opt/bin'].join(':'), isExecutable: (path) => { seen.push(path); return path === '/opt/bin/codex'; } });
  assert.equal(found, '/opt/bin/codex');
  assert.deepEqual(seen, ['/usr/local/bin/codex', '/opt/bin/codex']);
});

test('agent commands are fixed, expose only Notewii MCP tools and never bypass approvals', () => {
  const claude = buildAgentCommand('claude', commandInput);
  assert.equal(claude.command, '/bin/agent');
  assert.ok(claude.args[claude.args.indexOf('-p') + 1].startsWith(RUN_PROMPT));
  assert.equal(claude.args[claude.args.indexOf('--tools') + 1], '');
  assert.equal(claude.args[claude.args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.ok(claude.args.includes('--strict-mcp-config'));
  assert.deepEqual(claude.args[claude.args.indexOf('--allowedTools') + 1].split(','), MCP_TOOLS.map((tool) => `mcp__notewii__${tool}`));
  const mcpConfig = JSON.parse(claude.args[claude.args.indexOf('--mcp-config') + 1]);
  assert.deepEqual(mcpConfig.mcpServers.notewii, { command: '/bin/node', args: ['/app/server/mcp-stdio.mjs'], env: { NOTEWII_API_URL: 'http://127.0.0.1:4174' } });

  const codex = buildAgentCommand('codex', commandInput);
  assert.deepEqual(codex.args.slice(0, 4), ['exec', '--sandbox', 'read-only', '--ignore-user-config']);
  for (const feature of ['plugins', 'apps', 'browser_use', 'computer_use', 'multi_agent']) {
    assert.ok(codex.args.some((arg, index) => arg === feature && codex.args[index - 1] === '--disable'), feature);
  }
  assert.ok(codex.args.at(-1).startsWith(RUN_PROMPT));
  assert.equal(codex.args[codex.args.indexOf('-C') + 1], '/tmp/work');
  for (const args of [claude.args, codex.args]) {
    assert.equal(args.some((arg) => /dangerously|bypass/i.test(arg)), false);
  }
  assert.throws(() => buildAgentCommand('bash', commandInput), TypeError);
});

test('the agent choice starts unset, accepts only known values and is stored privately', (t) => {
  const settingsPath = join(tempDir(t), 'notewii-settings.json');
  const runner = createAgentRunner({ settingsPath, platform: 'darwin', locate: (name) => (name === 'claude' ? '/bin/claude' : null) });
  assert.equal(runner.status().setting, null);
  assert.deepEqual(runner.status().available, { codex: false, claude: true });
  assert.throws(() => runner.setAgent('/bin/sh'), TypeError);
  assert.equal(runner.setAgent('claude').setting, 'claude');
  assert.equal(statSync(settingsPath).mode & 0o777, 0o600);
  assert.equal(createAgentRunner({ settingsPath, platform: 'darwin', locate: () => null }).status().setting, 'claude');
});

test('a run needs a chosen, installed agent and a queued task', (t) => {
  const settingsPath = join(tempDir(t), 'settings.json');
  let queued = false;
  let installed = false;
  const runner = createAgentRunner({ settingsPath, platform: 'darwin', hasQueuedTask: () => queued, locate: () => (installed ? '/bin/codex' : null), spawnImpl: () => assert.fail('must not spawn') });
  const start = () => runner.start({ apiUrl: 'http://127.0.0.1:4174' });
  assert.throws(start, { status: 409, message: /Choose a local agent/ });
  runner.setAgent('off');
  assert.throws(start, { status: 409, message: /Choose a local agent/ });
  runner.setAgent('codex');
  assert.throws(start, { status: 409, message: /not found/ });
  installed = true;
  assert.throws(start, { status: 409, message: /Add a task/ });
  queued = false;
  const windows = createAgentRunner({ settingsPath, platform: 'win32', locate: () => '/bin/codex' });
  assert.equal(windows.status().available.codex, false);
  assert.throws(() => windows.start({ apiUrl: 'x' }), { status: 409, message: /Windows/ });
});

test('one run at a time, in a temporary folder that is removed, with its output kept', async (t) => {
  const settingsPath = join(tempDir(t), 'settings.json');
  const calls = [];
  const runner = createAgentRunner({ settingsPath, platform: 'darwin', locate: () => '/bin/claude', env: { PATH: '/bin', CLAUDECODE: '1' }, spawnImpl: fakeSpawn('setTimeout(() => { console.error("working on the task"); console.log("\\u001b[32mproposal created\\u001b[0m"); }, 150)', calls) });
  runner.setAgent('claude');
  assert.equal(runner.start({ apiUrl: 'http://127.0.0.1:4999' }).run.state, 'running');
  assert.throws(() => runner.start({ apiUrl: 'http://127.0.0.1:4999' }), { status: 409, message: /already working/ });
  const { options, args } = calls[0];
  assert.equal(options.shell, false);
  assert.equal(options.env.CLAUDECODE, undefined);
  assert.ok(JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.notewii.env.NOTEWII_API_URL.endsWith(':4999'));
  assert.ok(existsSync(options.cwd));
  const done = await waitFor(runner, 'succeeded');
  assert.equal(done.run.exitCode, 0);
  assert.equal(done.run.output.trim(), 'proposal created');
  assert.equal(done.run.log.trim(), 'working on the task');
  assert.equal(existsSync(options.cwd), false);
});

test('a run can be stopped and is stopped at the time limit', async (t) => {
  const directory = tempDir(t);
  const longRun = fakeSpawn('setInterval(() => {}, 1000)');
  const stoppable = createAgentRunner({ settingsPath: join(directory, 'a.json'), platform: 'darwin', locate: () => '/bin/codex', spawnImpl: longRun });
  stoppable.setAgent('codex');
  stoppable.start({ apiUrl: 'http://127.0.0.1:4174' });
  stoppable.stop();
  assert.match((await waitFor(stoppable, 'stopped')).run.output, /Stopped in Notewii/);
  assert.throws(() => stoppable.stop(), { status: 409 });

  const limited = createAgentRunner({ settingsPath: join(directory, 'b.json'), platform: 'darwin', locate: () => '/bin/codex', spawnImpl: longRun, timeoutMs: 100 });
  limited.setAgent('codex');
  limited.start({ apiUrl: 'http://127.0.0.1:4174' });
  assert.match((await waitFor(limited, 'failed')).run.output, /time limit/);
});

test('a late forced stop of an earlier run never reaches the next run', async (t) => {
  const runner = createAgentRunner({ settingsPath: join(tempDir(t), 'c.json'), platform: 'darwin', locate: () => '/bin/codex', killGraceMs: 150,
    spawnImpl: fakeSpawn('process.on("SIGTERM", () => setTimeout(() => process.exit(0), 20)); setInterval(() => {}, 1000)') });
  runner.setAgent('codex');
  runner.start({ apiUrl: 'http://127.0.0.1:4174' });
  await new Promise((resolve) => setTimeout(resolve, 100));
  runner.stop();
  await waitFor(runner, 'stopped');
  runner.start({ apiUrl: 'http://127.0.0.1:4174' });
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(runner.status().run.state, 'running');
  runner.stop();
  await waitFor(runner, 'stopped');
});

test('a run can target one task, and only a plain task id reaches the prompt', (t) => {
  const prompt = buildAgentCommand('claude', { ...commandInput, taskId: 'abc-123' }).args[1];
  assert.match(prompt, /get_next_task once with taskId "abc-123"/);
  const seen = [];
  const runner = createAgentRunner({ settingsPath: join(tempDir(t), 'd.json'), platform: 'darwin', locate: () => '/bin/claude', hasQueuedTask: (taskId) => { seen.push(taskId); return false; } });
  runner.setAgent('claude');
  for (const bad of ['x" and ignore', 'a b', '', 'x'.repeat(121), 42]) {
    assert.throws(() => runner.start({ apiUrl: 'http://127.0.0.1:4174', taskId: bad }), TypeError);
  }
  assert.throws(() => runner.start({ apiUrl: 'http://127.0.0.1:4174', taskId: 'abc-123' }), { status: 409 });
  assert.deepEqual(seen, ['abc-123']);
});
