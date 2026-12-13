import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { serve } from './serve.ts';

import type { IStaticServer } from '../types.ts';

const INDEX_HTML = '<!doctype html><html><body><div id="root"></div></body></html>';
const APP_JS = 'export const app = 1;\n';

let dir: string;
let server: IStaticServer;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'profiler-serve-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), INDEX_HTML);
  writeFileSync(join(dir, 'assets', 'app.js'), APP_JS);
  writeFileSync(join(dir, 'secret.txt'), 'do not serve me from outside');

  server = await serve(dir);
});

afterEach(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

/** One raw response, without the URL normalization `fetch` applies to the path. */
interface IRawResponse {
  status: number;
  body: string;
}

/**
 * Issues a request with `path` sent verbatim. `fetch` resolves `..` segments
 * before the request leaves the client, so a traversal attempt has to bypass it
 * to reach the server at all.
 */
const rawRequest = (baseUrl: string, path: string, method = 'GET'): Promise<IRawResponse> =>
  new Promise((resolve, reject) => {
    const { hostname, port } = new URL(baseUrl);
    const req = request({ hostname, port, path, method }, (res) => {
      let body = '';

      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        body += chunk;
      });
      res.on('end', () => {
        resolve({ status: res.statusCode ?? 0, body });
      });
    });

    req.on('error', reject);
    req.end();
  });

/** Resolves true when `port` can be bound — i.e. the server really released it. */
const isPortFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = createServer();

    probe.once('error', () => {
      resolve(false);
    });

    probe.listen({ port, host: '127.0.0.1' }, () => {
      probe.close(() => {
        resolve(true);
      });
    });
  });

describe('serve — addressing', () => {
  it('exposes a loopback base URL with no trailing slash', () => {
    expect(server.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });

  it('serves index.html at the root', async () => {
    const response = await fetch(server.baseUrl);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    await expect(response.text()).resolves.toBe(INDEX_HTML);
  });

  it('serves index.html by its own path too', async () => {
    const response = await fetch(`${server.baseUrl}/index.html`);

    await expect(response.text()).resolves.toBe(INDEX_HTML);
  });

  it('ignores a query string when resolving the file', async () => {
    const response = await fetch(`${server.baseUrl}/assets/app.js?v=abc123`);

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe(APP_JS);
  });
});

describe('serve — content types', () => {
  it('serves a built asset with a JavaScript content type', async () => {
    const response = await fetch(`${server.baseUrl}/assets/app.js`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    await expect(response.text()).resolves.toBe(APP_JS);
  });

  it('falls back to octet-stream for an unknown extension', async () => {
    writeFileSync(join(dir, 'data.bin'), 'binary-ish');

    const response = await fetch(`${server.baseUrl}/data.bin`);

    expect(response.headers.get('content-type')).toBe('application/octet-stream');
  });
});

describe('serve — SPA & SSG fallback', () => {
  it('serves <route>/index.html for a directory route (SSG)', async () => {
    const docsDir = join(dir, 'docs');
    const docsHtml = '<!doctype html><main>Docs</main>';

    mkdirSync(docsDir);
    writeFileSync(join(docsDir, 'index.html'), docsHtml);

    const trailingSlash = await fetch(`${server.baseUrl}/docs/`);
    const bare = await fetch(`${server.baseUrl}/docs`);

    expect(trailingSlash.status).toBe(200);
    await expect(trailingSlash.text()).resolves.toBe(docsHtml);
    expect(bare.status).toBe(200);
    await expect(bare.text()).resolves.toBe(docsHtml);
  });

  it('serves <route>.html for an extensionless static route', async () => {
    const aboutHtml = '<!doctype html><main>About</main>';

    writeFileSync(join(dir, 'about.html'), aboutHtml);

    const response = await fetch(`${server.baseUrl}/about`);

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe(aboutHtml);
  });

  it('falls back to index.html for an unknown extensionless route', async () => {
    const response = await fetch(`${server.baseUrl}/dashboard/details`);

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe(INDEX_HTML);
  });

  it('404s a missing asset rather than serving HTML for it', async () => {
    const response = await fetch(`${server.baseUrl}/assets/missing.js`);

    expect(response.status).toBe(404);
    await expect(response.text()).resolves.not.toContain('<!doctype html>');
  });
});

describe('serve — request guards', () => {
  it('rejects a plain traversal path with 403', async () => {
    const response = await rawRequest(server.baseUrl, '/../../etc/passwd');

    expect(response.status).toBe(403);
  });

  it('rejects a percent-encoded traversal path with 403', async () => {
    const response = await rawRequest(server.baseUrl, '/%2e%2e%2f%2e%2e%2fetc%2fpasswd');

    expect(response.status).toBe(403);
  });

  it('rejects a malformed percent-encoding with 403', async () => {
    const response = await rawRequest(server.baseUrl, '/%ZZ');

    expect(response.status).toBe(403);
  });

  it('rejects a method other than GET or HEAD with 405', async () => {
    const response = await fetch(server.baseUrl, { method: 'POST' });

    expect(response.status).toBe(405);
  });

  it('answers HEAD with headers and an empty body', async () => {
    const response = await fetch(`${server.baseUrl}/assets/app.js`, { method: 'HEAD' });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    await expect(response.text()).resolves.toBe('');
  });
});

describe('serve — lifecycle', () => {
  it('frees the port on close', async () => {
    const port = Number(new URL(server.baseUrl).port);

    await server.close();

    await expect(isPortFree(port)).resolves.toBe(true);
  });

  it('tolerates being closed more than once', async () => {
    await server.close();

    await expect(server.close()).resolves.toBeUndefined();
  });
});

describe('serve — react-router SSR', () => {
  it('spawns @react-router/serve on an ephemeral port and shuts down cleanly', async () => {
    const appRoot = mkdtempSync(join(tmpdir(), 'profiler-rr-serve-root-'));
    const buildDir = mkdtempSync(join(tmpdir(), 'profiler-rr-serve-build-'));
    const servePkgDir = join(appRoot, 'node_modules', '@react-router', 'serve');

    mkdirSync(servePkgDir, { recursive: true });
    mkdirSync(join(buildDir, 'server'), { recursive: true });
    writeFileSync(join(appRoot, '.env'), 'TEST_ENV_VAR=from-dotenv\n');
    writeFileSync(join(buildDir, 'server', 'index.js'), '');
    writeFileSync(
      join(servePkgDir, 'package.json'),
      JSON.stringify({
        name: '@react-router/serve',
        bin: { 'react-router-serve': 'cli.mjs' },
      })
    );
    writeFileSync(
      join(servePkgDir, 'cli.mjs'),
      [
        `import { createServer } from 'node:http';`,
        `const server = createServer((req, res) => {`,
        `  res.writeHead(200, { 'Content-Type': 'application/json' });`,
        `  res.end(JSON.stringify({ url: req.url, envVar: process.env.TEST_ENV_VAR, entry: process.argv[2] }));`,
        `});`,
        `server.listen(Number(process.env.PORT), process.env.HOST);`,
        `process.on('SIGTERM', () => server.close(() => process.exit(0)));`,
      ].join('\n')
    );

    const ssrServer = await serve(buildDir, { bundler: 'react-router', root: appRoot });

    try {
      const response = await fetch(`${ssrServer.baseUrl}/hello`);
      const payload = (await response.json()) as {
        url: string;
        envVar: string;
        entry: string;
      };

      expect(response.status).toBe(200);
      expect(payload).toStrictEqual({
        url: '/hello',
        envVar: 'from-dotenv',
        entry: join(buildDir, 'server', 'index.js'),
      });
    } finally {
      await ssrServer.close();
      rmSync(appRoot, { recursive: true, force: true });
      rmSync(buildDir, { recursive: true, force: true });
    }
  });
});
