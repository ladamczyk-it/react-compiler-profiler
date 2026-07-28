import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PEER_DEP_RANGES } from '../helpers/peer-deps.ts';

/**
 * A fresh temp directory standing in for a target project's root.
 *
 * Test-only. A temp dir has no `node_modules` above it, so nothing resolves from
 * it unless {@link installFake} puts it there — this repo's own dependencies stay
 * out of reach, which is the point when the code under test resolves peers from a
 * project root. The caller owns the cleanup.
 */
export const createFakeProject = (): string => mkdtempSync(join(tmpdir(), 'profiler-project-'));

/** The lowest version `name`'s declared range accepts, so fakes pass unnoticed. */
const supportedVersion = (name: string): string => {
  const [comparator = '^1'] = (PEER_DEP_RANGES[name] ?? '^1').split('||');
  const [major = '1', minor = '0', patch = '0'] = comparator.trim().replace('^', '').split('.');

  return `${major}.${minor}.${patch}`;
};

/** Installs a resolvable stand-in for `name` into `root`'s `node_modules`. */
export const installFake = (root: string, name: string, version?: string): void => {
  const dir = join(root, 'node_modules', name);

  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name, version: version ?? supportedVersion(name), main: 'index.js' })
  );
  writeFileSync(join(dir, 'index.js'), 'module.exports = {};');
};
