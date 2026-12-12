import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createAgentRunner } from './agent-runner.mjs';
import { prepareDatabasePath } from './database-path.mjs';
import { openGraphStore } from './graph-store.mjs';
import { createHttpApi } from './http-api.mjs';
import { buildStaticIndex } from './static-files.mjs';

function readPort(value, name) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`${name} must be a port from 1 to 65535.`);
  return port;
}

export function agentSettingsPath(databasePath) {
  return join(dirname(databasePath), 'notewii-settings.json');
}

export function hasQueuedTask(store, taskId = null) {
  return store.snapshot().tasks.some((task) => task.status === 'queued' && (!taskId || task.id === taskId));
}

const MAX_CHAINED_RUNS = 20;

/**
 * The runner for a workspace. When a run ends: with auto-apply on, approve that task's proposals; after a
 * successful run, start the next queued task, so messages sent while the agent works run in order.
 */
export function createWorkspaceRunner({ store, settingsPath, logger = console, env = process.env, ...options }) {
  let chained = 0;
  const runner = createAgentRunner({
    settingsPath,
    env,
    hasQueuedTask: (taskId) => hasQueuedTask(store, taskId),
    folderForTask: (taskId) => (taskId ? store.folderForTask(taskId) : null),
    onFinish: ({ taskId, state, apiUrl }) => {
      // An agent that ended without recording a result leaves its claimed task open; close it so nothing looks in progress.
      const unfinished = Boolean(taskId) && store.snapshot().tasks.find((task) => task.id === taskId)?.status === 'in_progress';
      if (unfinished) {
        const summary = { succeeded: 'Finished.', stopped: 'Stopped in Notewii.' }[state] ?? 'The run ended before the agent finished.';
        store.recordTaskResult({ taskId, status: state === 'succeeded' ? 'succeeded' : 'failed', summary });
      }
      if (taskId && runner.status().autoApply) {
        for (const proposalId of store.pendingProposalIds(taskId)) {
          try { store.decideProposal(proposalId, 'approved', 'Applied automatically (auto-apply is on).'); } catch (error) { logger.error?.(`auto-apply skipped: ${error.message}`); }
        }
      }
      if (ready()) store.queueTodoCards();
      // One task that failed on its own does not hold up the rest. A run that never claimed its task
      // (signed out, for example) or that the person stopped does.
      const goOn = state === 'succeeded' || (state === 'failed' && unfinished);
      const next = goOn ? store.nextQueuedTaskId() : null;
      // A task the agent never claimed is not started again right away.
      if (!next || next === taskId || chained >= MAX_CHAINED_RUNS) { chained = 0; return; }
      chained += 1;
      startNext(apiUrl, next);
    },
    ...options,
  });
  const ready = () => { const { setting, available } = runner.status(); return Boolean(setting && available[setting]); };
  function startNext(apiUrl, taskId) {
    try {
      runner.start({ apiUrl, taskId });
    } catch (error) {
      chained = 0;
      logger.error?.(`next task not started: ${error.message}`);
      // Such as a workspace folder that is gone: say so on the task instead of leaving it waiting.
      if (error instanceof TypeError) store.recordTaskResult({ taskId, status: 'failed', summary: error.message });
    }
  }

  /** The agent takes the cards waiting in a board's first column, one at a time. */
  function pickUpCards({ apiUrl }) {
    if (!ready()) return;
    const [first] = store.queueTodoCards();
    if (first && runner.status().run.state !== 'running') startNext(apiUrl, first);
  }
  return { ...runner, pickUpCards };
}

/**
 * Single-process app: one Relate writer, the API and the built UI on one loopback port.
 * A normal start opens the person's own workspace (empty at first). `demo` opens a disposable copy of the
 * fictional sample graph that is removed on exit.
 */
/** Open a loopback URL in the default browser. Fixed program per platform, no shell; failures are ignored. */
export function openInBrowser(url, { platform = process.platform, spawnImpl = spawn } = {}) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(url)) return false;
  const [command, args] = platform === 'darwin' ? ['open', [url]]
    : platform === 'win32' ? ['explorer.exe', [url]]
      : ['xdg-open', [url]];
  try {
    const child = spawnImpl(command, args, { stdio: 'ignore', detached: true, shell: false });
    child.on?.('error', () => {});
    child.unref?.();
    return true;
  } catch {
    return false;
  }
}

export function startApp({ projectRoot, env = process.env, logger = console, demo = false, openBrowser = false }) {
  const port = readPort(env.NOTEWII_PORT ?? 4174, 'NOTEWII_PORT');
  const staticIndex = buildStaticIndex(join(projectRoot, 'dist'));
  let demoDirectory = null;
  let databasePath;
  if (demo) {
    demoDirectory = mkdtempSync(join(tmpdir(), 'notewii-demo-'));
    databasePath = join(demoDirectory, 'notewii.rl');
    copyFileSync(join(projectRoot, 'data', 'notewii.rl'), databasePath);
  } else {
    databasePath = prepareDatabasePath({ projectRoot, includeSeed: false });
  }
  const store = openGraphStore({ databasePath, seed: demo });
  const runner = createWorkspaceRunner({ store, settingsPath: agentSettingsPath(databasePath), logger, env });
  const server = createHttpApi(store, { port, staticIndex, logger, runner, demo });
  server.on('listening', () => {
    const url = `http://127.0.0.1:${server.address().port}/`;
    logger.log(`Notewii is running at ${url}`);
    if (openBrowser) openInBrowser(url);
    logger.log(demo ? 'Demo workspace: changes are removed when you press Ctrl+C.' : 'Notes stay in a local Relate file. Press Ctrl+C to stop.');
  });
  server.on('error', (error) => {
    logger.error(error.code === 'EADDRINUSE'
      ? `Port ${port} is busy. Stop the other Notewii Local, or set NOTEWII_PORT to a free port.`
      : `Notewii Local could not start (${error.code ?? 'unknown error'}).`);
    process.exitCode = 1;
  });
  const shutdown = () => {
    runner.shutdown();
    try { store.checkpoint(); } catch { process.exitCode = 1; }
    server.close();
    server.closeAllConnections();
    if (demoDirectory) rmSync(demoDirectory, { recursive: true, force: true });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return server;
}
