import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openGraphStore } from '../server/graph-store.mjs';
import { createHttpApi } from '../server/http-api.mjs';
import { buildStaticIndex } from '../server/static-files.mjs';

function call(port, { method = 'GET', path = '/', host = `127.0.0.1:${port}`, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const request = httpRequest({ host: '127.0.0.1', port, method, path, headers: { host, ...headers } }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    request.on('error', reject);
    request.end(body);
  });
}

test('single-port mode serves only built files and guards Host and Origin', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'notewii-app-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const dist = join(directory, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Notewii</title>');
  writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)');
  writeFileSync(join(dist, '.env'), 'SECRET=1');
  writeFileSync(join(directory, 'outside.txt'), 'outside');
  symlinkSync(join(directory, 'outside.txt'), join(dist, 'assets', 'leak.js'));

  const index = buildStaticIndex(dist);
  assert.deepEqual([...index.keys()].sort(), ['/assets/app.js', '/index.html']);
  assert.throws(() => buildStaticIndex(join(directory, 'missing-dist')), /ENOENT/);

  const store = openGraphStore({ databasePath: join(directory, 'workspace.rl') });
  const server = createHttpApi(store, { port: 0, staticIndex: index, logger: {} });
  t.after(() => server.close());
  await once(server, 'listening');
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;

  const home = await call(port);
  assert.equal(home.status, 200);
  assert.match(home.headers['content-security-policy'], /default-src 'self'/);
  assert.match(home.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(home.headers['x-content-type-options'], 'nosniff');

  const asset = await call(port, { path: '/assets/app.js' });
  assert.equal(asset.headers['content-type'], 'text/javascript; charset=utf-8');
  assert.match(asset.headers['cache-control'], /immutable/);

  for (const path of ['/.env', '/assets/leak.js', '/../outside.txt', '/%2e%2e/outside.txt', '/assets/']) {
    const response = await call(port, { path });
    assert.equal(response.text.includes('outside') || response.text.includes('SECRET'), false, path);
    assert.match(response.text, /<title>Notewii<\/title>/, `${path} falls back to the app shell`);
  }
  assert.equal((await call(port, { method: 'POST', path: '/' })).status, 405);
  const rawStatus = await new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.end(`GET http://[ HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`));
    let data = '';
    socket.on('data', (chunk) => { data += chunk; });
    socket.on('end', () => resolve(data.split(' ')[1]));
    socket.on('error', reject);
  });
  assert.equal(rawStatus, '400', 'a malformed request URL is answered, not thrown');
  assert.equal((await call(port, { path: '/api/health' })).status, 200, 'the server survives it');
  assert.equal((await call(port, { host: `rebind.example:${port}` })).status, 421);
  assert.equal((await call(port, { path: '/api/snapshot', host: `rebind.example:${port}` })).status, 421);

  const created = await call(port, {
    method: 'POST', path: '/api/notes', headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Same-origin note', body: '' }),
  });
  assert.equal(created.status, 201, 'the served UI origin is the app origin in single-port mode');
  const foreign = await call(port, {
    method: 'POST', path: '/api/notes', headers: { origin: 'http://127.0.0.1:5173', 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Dev origin is not allowed here', body: '' }),
  });
  assert.equal(foreign.status, 403);
});
