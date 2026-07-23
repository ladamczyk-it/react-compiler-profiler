import { createRequire } from 'node:module';
import { join } from 'node:path';

/** Packages the target project must provide itself; never auto-installed. */
export const REQUIRED_PEER_DEPS = ['playwright', 'babel-plugin-react-compiler'] as const;

/**
 * Checks that every required peer dependency resolves from `root` (the target
 * project's directory, not this package's). Returns the names of the missing ones,
 * in `REQUIRED_PEER_DEPS` order; empty when all are present.
 */
export const findMissingPeerDeps = (root: string): string[] => {
  const require = createRequire(join(root, 'noop.js'));
  const missing: string[] = [];

  for (const pkg of REQUIRED_PEER_DEPS) {
    try {
      require.resolve(pkg);
    } catch {
      missing.push(pkg);
    }
  }

  return missing;
};

/**
 * Throws when any required peer dependency is missing from `root`, with a message
 * naming every missing package and the exact `npm i -D <pkgs>` command to install
 * them. Never installs anything.
 */
export const assertPeerDeps = (root: string): void => {
  const missing = findMissingPeerDeps(root);

  if (missing.length === 0) {
    return;
  }

  const pkgList = missing.join(' ');
  const message =
    `Missing required peer dependencies: ${missing.join(', ')}.\n` +
    `Install them with: npm i -D ${pkgList}`;

  throw new Error(message);
};
