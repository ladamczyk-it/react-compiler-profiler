import { createServer } from 'node:net';

import { describe, expect, it } from 'vitest';

import { getFreePort } from './ports.ts';

/** How many allocations the distinctness check makes in a tight loop. */
const TIGHT_LOOP_SIZE = 10;

/** Resolves true when `port` can still be bound — i.e. the probe socket released it. */
const canBind = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const server = createServer();

    server.once('error', () => {
      resolve(false);
    });

    server.listen({ port, host: '127.0.0.1' }, () => {
      server.close(() => {
        resolve(true);
      });
    });
  });

describe('getFreePort', () => {
  it('resolves an integer inside the unprivileged port range', async () => {
    const port = await getFreePort();

    expect(Number.isInteger(port)).toBe(true);
    expect(port).toBeGreaterThan(1023);
    expect(port).toBeLessThan(65536);
  });

  it('releases the port it probed, so the caller can bind it', async () => {
    const port = await getFreePort();

    await expect(canBind(port)).resolves.toBe(true);
  });

  it('never returns the same port twice in a tight loop', async () => {
    const ports: number[] = [];

    for (let index = 0; index < TIGHT_LOOP_SIZE; index += 1) {
      ports.push(await getFreePort());
    }

    expect(new Set(ports).size).toBe(TIGHT_LOOP_SIZE);
  });

  it('hands out distinct ports to concurrent callers', async () => {
    const ports = await Promise.all(Array.from({ length: TIGHT_LOOP_SIZE }, () => getFreePort()));

    expect(new Set(ports).size).toBe(TIGHT_LOOP_SIZE);
  });
});
