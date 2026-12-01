import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openGraphStore } from './graph-store.mjs';
import { createHttpApi } from './http-api.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const databasePath = resolve(process.env.NOTEWII_DB_PATH ?? `${projectRoot}/data/notewii.rl`);
const requestedPort = Number(process.env.NOTEWII_API_PORT ?? 4174);
if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) {
  throw new Error('NOTEWII_API_PORT must be a port from 0 to 65535.');
}

const store = openGraphStore({ databasePath });
const server = createHttpApi(store, { port: requestedPort });
server.on('listening', () => {
  const address = server.address();
  console.log(`Notewii local API listening on http://127.0.0.1:${address.port}`);
  console.log('Relate store opened in this process; external clients use the local API.');
});

function shutdown(signal) {
  console.log(`${new Date().toISOString()} event=shutdown signal=${signal}`);
  server.close((error) => {
    if (error) {
      console.error(`${new Date().toISOString()} event=shutdown outcome=failure`);
      process.exitCode = 1;
    }
  });
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));
