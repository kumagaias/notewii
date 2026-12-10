// Serves the built UI from an allowlist captured at startup: only regular files that were
// inside dist/ when the server started can be returned, so traversal, symlinks, dotfiles
// and directory listings are never reachable.
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self'",
  "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

function collectFiles(root, directory, files) {
  for (const entry of readdirSync(directory)) {
    if (entry.startsWith('.')) continue;
    const fullPath = join(directory, entry);
    const stats = lstatSync(fullPath);
    if (stats.isDirectory()) collectFiles(root, fullPath, files);
    else if (stats.isFile() && Object.hasOwn(MIME_TYPES, extname(entry))) {
      files.set(`/${relative(root, fullPath).split(sep).join('/')}`, { path: fullPath, mime: MIME_TYPES[extname(entry)] });
    }
  }
  return files;
}

/** Map of URL path → file, built once. Throws if the UI has not been built. */
export function buildStaticIndex(distDirectory) {
  const files = collectFiles(distDirectory, distDirectory, new Map());
  if (!files.has('/index.html')) throw new Error('The UI is not built. Run "npm run build" first.');
  return files;
}

export function serveStatic(index, request, response) {
  const method = request.method ?? 'GET';
  const headers = {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
    'content-security-policy': CONTENT_SECURITY_POLICY,
  };
  if (method !== 'GET' && method !== 'HEAD') {
    response.writeHead(405, { ...headers, allow: 'GET, HEAD' });
    response.end();
    return;
  }
  let pathname = '/';
  try { pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname; } catch { /* Serve the app shell. */ }
  // Unknown paths fall back to the app shell; the UI has a single page.
  const entry = index.get(pathname) ?? index.get('/index.html');
  const immutable = pathname.startsWith('/assets/') && index.has(pathname);
  const body = readFileSync(entry.path);
  response.writeHead(200, {
    ...headers,
    'content-type': entry.mime,
    'content-length': body.length,
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  response.end(method === 'HEAD' ? undefined : body);
}
