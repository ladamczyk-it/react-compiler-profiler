import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Absolute path to the demo app the integration tests build, serve and drive.
 *
 * Test-only: every suite that touches the fixture needs this same four-line
 * `import.meta.url` dance, so it lives in one place rather than four.
 */
export const FIXTURE_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../fixtures/demo-app'
);
