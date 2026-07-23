import { createServer } from 'node:net';

import type { AddressInfo } from 'node:net';

/**
 * Allocates a free ephemeral port by binding `:0` on `127.0.0.1`, reading the
 * assigned port back, then releasing it. Inherently racy — the caller should bind
 * the returned port promptly.
 */
export const getFreePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer();

    server.once('error', reject);

    server.listen({ port: 0, host: '127.0.0.1' }, () => {
      const address: AddressInfo | string | null = server.address();

      if (address === null || typeof address === 'string') {
        server.close(() => {
          reject(new Error('Could not read an ephemeral port back from the probe socket.'));
        });

        return;
      }

      const { port } = address;

      server.close(() => {
        resolve(port);
      });
    });
  });
