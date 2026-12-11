import { fileURLToPath } from 'node:url';
import { prepareDatabasePath } from './database-path.mjs';
import { openGraphStore } from './graph-store.mjs';
import { createHttpApi } from './http-api.mjs';
import { createAgentRunner } from './agent-runner.mjs';
import { agentSettingsPath, hasQueuedTask } from './app.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const demoMode = process.env.NOTEWII_DEMO_MODE === '1';
const databasePath = prepareDatabasePath({ projectRoot, includeSeed: demoMode });
const requestedPort = Number(process.env.NOTEWII_API_PORT ?? 4174);
if (!Number.isInteger(requestedPort) || requestedPort < 1 || requestedPort > 65535) {
  throw new Error('NOTEWII_API_PORT must be a port from 1 to 65535.');
}
const appPort = Number(process.env.NOTEWII_APP_PORT ?? 5173);
if (!Number.isInteger(appPort) || appPort < 1 || appPort > 65535) {
  throw new Error('NOTEWII_APP_PORT must be a port from 1 to 65535.');
}

const store = openGraphStore({ databasePath, seed: demoMode });
const runner = createAgentRunner({ settingsPath: agentSettingsPath(databasePath), hasQueuedTask: (taskId) => hasQueuedTask(store, taskId) });
const server = createHttpApi(store, { port: requestedPort, appPort, runner, demo: demoMode });
server.on('listening', () => {
  const address = server.address();
  console.log(`Notewii local API listening on http://127.0.0.1:${address.port}`);
  console.log('Relate store opened in this process; external clients use the local API.');
});

function shutdown(signal) {
  console.log(`${new Date().toISOString()} event=shutdown signal=${signal}`);
  runner.shutdown();
  try {
    store.checkpoint();
  } catch (error) {
    console.error(`${new Date().toISOString()} event=checkpoint outcome=failure code=${error?.code ?? 'unknown'}`);
    process.exitCode = 1;
  }
  server.close((error) => {
    if (error) {
      console.error(`${new Date().toISOString()} event=shutdown outcome=failure`);
      process.exitCode = 1;
    }
  });
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
