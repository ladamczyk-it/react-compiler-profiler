import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { connect, createServer as createNetServer } from 'node:net';
import { dirname, extname, join, resolve, sep } from 'node:path';

import type { IStaticServer, TBundler } from '../types.ts';
import type { Stats } from 'node:fs';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';

/** Options controlling how {@link serve} hosts a built variant. */
export interface IServeOptions {
  bundler?: TBundler;
  root?: string;
}

const SSR_STARTUP_TIMEOUT_MS = 15_000;
const SSR_POLL_INTERVAL_MS = 50;

/** `Content-Type` by file extension; anything else falls back to octet-stream. */
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

/**
 * Resolves a request path against `dir`, returning `null` for anything that
 * escapes it — including percent-encoded traversal, since decoding happens
 * before the boundary check — or that fails to decode at all.
 */
const resolveRequestPath = (dir: string, urlPath: string): string | null => {
  const withoutQuery = urlPath.split('?')[0] ?? '/';

  let decoded: string;

  try {
    decoded = decodeURIComponent(withoutQuery === '/' ? '/index.html' : withoutQuery);
  } catch {
    return null;
  }

  const resolved = resolve(dir, `.${decoded}`);

  if (resolved !== dir && !resolved.startsWith(dir + sep)) {
    return null;
  }

  return resolved;
};

/** Reads a file's stats, returning `null` rather than throwing when it's absent. */
const statOrNull = async (path: string): Promise<Stats | null> => {
  try {
    return await stat(path);
  } catch {
    return null;
  }
};

/**
 * Serves `filePath`'s contents with a `Content-Type` inferred from its extension.
 * `head` skips the body, per the HTTP HEAD contract.
 */
const sendFile = async (res: ServerResponse, filePath: string, head: boolean): Promise<void> => {
  const contentType = CONTENT_TYPES[extname(filePath)] ?? 'application/octet-stream';

  if (head) {
    res.writeHead(200, { 'Content-Type': contentType });
    res.end();

    return;
  }

  // Read before writing the head: a failed read after headers are already sent
  // leaves the error handler unable to respond at all.
  const body = await readFile(filePath);

  res.writeHead(200, { 'Content-Type': contentType });
  res.end(body);
};

/** Handles one request: traversal guard, SSG/SPA fallback, 403/404/405 as appropriate. */
const handleRequest = async (
  dir: string,
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');

    return;
  }

  const requestPath = resolveRequestPath(dir, req.url ?? '/');

  if (requestPath === null) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');

    return;
  }

  const head = req.method === 'HEAD';
  const stats = await statOrNull(requestPath);

  if (stats?.isFile()) {
    await sendFile(res, requestPath, head);

    return;
  }

  // Static site generators (Docusaurus) emit `<route>/index.html` or `<route>.html`.
  if (stats?.isDirectory()) {
    const dirIndexPath = join(requestPath, 'index.html');
    const dirIndexStats = await statOrNull(dirIndexPath);

    if (dirIndexStats?.isFile()) {
      await sendFile(res, dirIndexPath, head);

      return;
    }
  }

  // A path with a file extension that didn't resolve is a broken asset, not a
  // client-side route — 404 rather than silently serving HTML for it.
  if (extname(requestPath) !== '') {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');

    return;
  }

  const htmlPath = `${requestPath}.html`;
  const htmlStats = await statOrNull(htmlPath);

  if (htmlStats?.isFile()) {
    await sendFile(res, htmlPath, head);

    return;
  }

  const indexPath = join(dir, 'index.html');
  const indexStats = await statOrNull(indexPath);

  if (!indexStats?.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');

    return;
  }

  await sendFile(res, indexPath, head);
};

/** Reads back the port `server` was bound to by `listen({ port: 0, ... })`. */
const readAssignedPort = (server: Server): number => {
  const address = server.address();

  if (address === null || typeof address === 'string') {
    throw new Error('Could not read an ephemeral port back from the static server.');
  }

  return address.port;
};

/** Finds an ephemeral free TCP port on `127.0.0.1`. */
const allocatePort = (): Promise<number> =>
  new Promise((resolvePromise, reject) => {
    const probe = createNetServer();

    probe.once('error', reject);
    probe.listen({ port: 0, host: '127.0.0.1' }, () => {
      const address = probe.address();

      probe.close((closeError) => {
        if (closeError) {
          reject(closeError);

          return;
        }

        if (address === null || typeof address === 'string') {
          reject(new Error('Could not allocate an ephemeral port.'));

          return;
        }

        resolvePromise(address.port);
      });
    });
  });

/** Resolves the `@react-router/serve` executable entry via its `package.json` `bin` field. */
const resolveReactRouterServeBin = (root: string): string => {
  const siteReq = createRequire(join(root, 'noop.js'));
  const pkgPath = siteReq.resolve('@react-router/serve/package.json');
  const manifest = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
    bin?: string | Record<string, string>;
  };
  const binRel =
    typeof manifest.bin === 'string'
      ? manifest.bin
      : (manifest.bin?.['react-router-serve'] ?? 'bin.cjs');

  return resolve(dirname(pkgPath), binRel);
};

/** Checks once whether `127.0.0.1:port` is accepting TCP connections. */
const canConnect = (port: number): Promise<boolean> =>
  new Promise((resolvePromise) => {
    const socket = connect({ host: '127.0.0.1', port });

    socket.once('connect', () => {
      socket.destroy();
      resolvePromise(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolvePromise(false);
    });
  });

/** Waits until the SSR server opens `port`, failing fast if the child exits early. */
const waitForPort = async (
  port: number,
  getExitReason: () => string | undefined
): Promise<void> => {
  const deadline = Date.now() + SSR_STARTUP_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const exitReason = getExitReason();

    if (exitReason !== undefined) {
      throw new Error(exitReason);
    }

    if (await canConnect(port)) {
      return;
    }

    await new Promise((resolveDelay) => {
      setTimeout(resolveDelay, SSR_POLL_INTERVAL_MS);
    });
  }

  throw new Error(
    `React Router SSR server did not start listening on port ${port} within ${SSR_STARTUP_TIMEOUT_MS}ms.`
  );
};

/**
 * Starts `@react-router/serve` against `<dir>/server/index.js` on an ephemeral
 * port, forwarding `.env` from `root` when present.
 */
const serveReactRouter = async (dir: string, root: string): Promise<IStaticServer> => {
  const port = await allocatePort();
  const serveBin = resolveReactRouterServeBin(root);
  const serverEntry = resolve(dir, 'server', 'index.js');
  const envArgs = existsSync(join(root, '.env')) ? ['--env-file=.env'] : [];
  const child = spawn(process.execPath, [...envArgs, serveBin, serverEntry], {
    cwd: root,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      NODE_ENV: 'production',
      PORT: String(port),
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });

  let stderr = '';
  let exitedReason: string | undefined;

  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  const exitPromise = new Promise<void>((resolveExit) => {
    child.once('exit', (code, signal) => {
      exitedReason = `React Router SSR server exited (${signal ?? code ?? 'unknown'}): ${stderr.trim()}`;
      resolveExit();
    });
    child.once('error', (error) => {
      exitedReason = `React Router SSR server failed to start: ${error.message}`;
      resolveExit();
    });
  });

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) {
      return;
    }

    closed = true;

    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
    }

    await exitPromise;
  };

  try {
    await waitForPort(port, () => exitedReason);
  } catch (error) {
    await close();
    throw error;
  }

  return { baseUrl: `http://127.0.0.1:${port}`, close };
};

/** Serves a built static directory over HTTP on an ephemeral port. */
const serveStatic = (dir: string): Promise<IStaticServer> => {
  const root = resolve(dir);

  return new Promise((resolvePromise, reject) => {
    const server = createServer((req, res) => {
      handleRequest(root, req, res).catch(() => {
        // Node's http server won't surface a rejected async handler on its own,
        // and the socket would hang. The reason is deliberately not echoed back —
        // it carries absolute paths from the machine under test.
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }

        res.end('Internal Server Error');
      });
    });

    server.once('error', reject);

    server.listen({ port: 0, host: '127.0.0.1' }, () => {
      const port = readAssignedPort(server);
      let closed = false;

      const close = (): Promise<void> => {
        if (closed) {
          return Promise.resolve();
        }

        closed = true;
        server.closeAllConnections();

        return new Promise((resolveClose) => {
          server.close(() => {
            resolveClose();
          });
        });
      };

      resolvePromise({ baseUrl: `http://127.0.0.1:${port}`, close });
    });
  });
};

/**
 * Serves a built variant on an ephemeral `127.0.0.1` port — static HTTP with
 * SSG/SPA fallback for Vite/Docusaurus, or `@react-router/serve` for React Router SSR.
 */
export const serve = (dir: string, options: IServeOptions = {}): Promise<IStaticServer> => {
  if (options.bundler === 'react-router') {
    return serveReactRouter(dir, options.root ?? process.cwd());
  }

  return serveStatic(dir);
};
