import { join } from 'node:path';
import { prepareDatabasePath } from './database-path.mjs';
import { openGraphStore } from './graph-store.mjs';
import { createHttpApi } from './http-api.mjs';
import { buildStaticIndex } from './static-files.mjs';

function readPort(value, name) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`${name} must be a port from 1 to 65535.`);
  return port;
}

/** Single-process app: one Relate writer, the API and the built UI on one loopback port. */
export function startApp({ projectRoot, env = process.env, logger = console }) {
  const port = readPort(env.NOTEWII_PORT ?? 4174, 'NOTEWII_PORT');
  const staticIndex = buildStaticIndex(join(projectRoot, 'dist'));
  const store = openGraphStore({ databasePath: prepareDatabasePath({ projectRoot }) });
  const server = createHttpApi(store, { port, staticIndex, logger });
  server.on('listening', () => {
    logger.log(`Notewii Local is running at http://127.0.0.1:${server.address().port}`);
    logger.log('Notes stay in a local Relate file. Press Ctrl+C to stop.');
  });
  server.on('error', (error) => {
    logger.error(error.code === 'EADDRINUSE'
      ? `Port ${port} is busy. Stop the other Notewii Local, or set NOTEWII_PORT to a free port.`
      : `Notewii Local could not start (${error.code ?? 'unknown error'}).`);
    process.exitCode = 1;
  });
  const shutdown = () => {
    try { store.checkpoint(); } catch { process.exitCode = 1; }
    server.close();
    server.closeAllConnections();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return server;
}
