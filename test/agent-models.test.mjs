import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createModelList, parseCodexModels } from '../server/agent-models.mjs';
import { buildAgentCommand, createAgentRunner } from '../server/agent-runner.mjs';

function tempDir(t) {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-models-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test('only visible Codex models with a safe id are offered', (t) => {
  const cache = JSON.stringify({ models: [{ slug: 'gpt-a', display_name: 'GPT A', visibility: 'list' }, { slug: 'gpt-b', visibility: 'hide' }, { slug: '--yolo', visibility: 'list' }] });
  assert.deepEqual(parseCodexModels(cache), [{ id: 'gpt-a', label: 'GPT A' }]);
  assert.deepEqual(parseCodexModels('not json'), []);
  const home = tempDir(t);
  const list = createModelList({ env: { CODEX_HOME: home } });
  assert.deepEqual(list().codex, []);
  writeFileSync(join(home, 'models_cache.json'), cache);
  assert.deepEqual(list().codex, [{ id: 'gpt-a', label: 'GPT A' }]);
});

test('a chosen model is kept per agent and falls back to the default when it is gone', (t) => {
  let codex = [{ id: 'gpt-a', label: 'GPT A' }];
  const runner = createAgentRunner({ settingsPath: join(tempDir(t), 'agent.json'), platform: 'darwin', locate: () => '/bin/agent', listModels: () => ({ codex, claude: [{ id: 'opus', label: 'Opus' }] }) });
  assert.deepEqual(runner.status().model, { codex: null, claude: null });
  runner.setModel('codex', 'gpt-a');
  assert.deepEqual(runner.setModel('claude', 'opus').model, { codex: 'gpt-a', claude: 'opus' });
  assert.throws(() => runner.setModel('claude', 'gpt-a'), /from the list/);
  assert.throws(() => runner.setModel('other', null), TypeError);
  codex = [];
  assert.equal(runner.status().model.codex, null);
  assert.equal(runner.setModel('claude', null).model.claude, null);
});

test('the model reaches the agent command only when one is chosen', () => {
  const input = { executable: '/bin/agent', nodePath: '/bin/node', mcpScript: '/app/mcp.mjs', apiUrl: 'http://127.0.0.1:4174', workDir: '/tmp/work' };
  for (const agent of ['codex', 'claude']) {
    assert.ok(!buildAgentCommand(agent, input).args.includes('--model'));
    const { args } = buildAgentCommand(agent, { ...input, model: 'some-model' });
    assert.equal(args[args.indexOf('--model') + 1], 'some-model');
    assert.throws(() => buildAgentCommand(agent, { ...input, model: '--yolo' }), TypeError);
  }
});
