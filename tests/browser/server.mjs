// Static server for the browser tests: theme files as they are, fixtures with the theme <head>.
import { readFile, realpath } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildThemeHead } from './theme-head.mjs';

const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

// Compared in lower case: the file system may be case-insensitive.
const isPrivate = (segment) => {
  const name = segment.toLowerCase();
  return name.startsWith('.') || name === 'node_modules' || name.endsWith('.local.md');
};

/** The file a request may read, or null when it must be refused. */
export function resolveRequestPath(root, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  if (pathname.includes('\0') || pathname.includes('\\')) return null;
  const segments = pathname.split('/').filter(Boolean);
  if (segments.some(isPrivate)) return null;
  const file = path.resolve(root, ...segments);
  return file.startsWith(path.resolve(root) + path.sep) ? file : null;
}

export function createFixtureServer({ root }) {
  const realRoot = realpathSync(root);

  return createServer(async (request, response) => {
    const reply = (status, type, body) => {
      response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
      response.end(body);
    };
    const notFound = () => reply(404, 'text/plain; charset=utf-8', 'Not found');

    const file = resolveRequestPath(realRoot, request.url);
    if (!file) return notFound();

    let body;
    try {
      // A symlink must not lead out of the repository.
      if (!(await realpath(file)).startsWith(realRoot + path.sep)) return notFound();
      body = await readFile(file);
    } catch (error) {
      if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code)) return notFound();
      console.error(error);
      return reply(500, 'text/plain; charset=utf-8', 'Server error');
    }

    const extension = path.extname(file);
    if (extension === '.html') {
      try {
        const head = buildThemeHead({ root: realRoot });
        body = body.toString('utf8').replace('<!--theme:head-->', () => head);
      } catch (error) {
        console.error(error);
        return reply(500, 'text/plain; charset=utf-8', `Theme head failed: ${error.message}`);
      }
    }
    reply(200, TYPES[extension] ?? 'application/octet-stream', body);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const port = Number(process.env.PLAYWRIGHT_PORT ?? 4173);
  createFixtureServer({ root }).listen(port, '127.0.0.1');
}
