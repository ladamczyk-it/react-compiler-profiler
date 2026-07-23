import { createRequire } from 'node:module';
import { join } from 'node:path';

/** Packages the CLI's own preflight requires the target project to provide. */
export const REQUIRED_PEER_DEPS = ['playwright', 'babel-plugin-react-compiler'] as const;

/**
 * Packages the Vite plugin needs before it can turn React Compiler on. Since
 * `@vitejs/plugin-react` v6 transforms with oxc rather than Babel, the compiler
 * runs as a Babel preset fed through `@rolldown/plugin-babel` — see D7.
 */
export const COMPILER_PEER_DEPS = [
  '@vitejs/plugin-react',
  '@rolldown/plugin-babel',
  '@babel/core',
  'babel-plugin-react-compiler',
] as const;

/**
 * Checks that every package in `packages` resolves from `root` (the target
 * project's directory, not this package's). Returns the names of the missing
 * ones, in the given order; empty when all are present.
 */
export const findMissingPeerDeps = (
  root: string,
  packages: readonly string[] = REQUIRED_PEER_DEPS
): string[] => {
  const require = createRequire(join(root, 'noop.js'));

  return packages.filter((pkg) => {
    try {
      require.resolve(pkg);

      return false;
    } catch {
      return true;
    }
  });
};

/**
 * Throws when any package in `packages` is missing from `root`, with a message
 * naming every missing package and the exact `npm i -D <pkgs>` command to install
 * them. Never installs anything.
 */
export const assertPeerDeps = (
  root: string,
  packages: readonly string[] = REQUIRED_PEER_DEPS
): void => {
  const missing = findMissingPeerDeps(root, packages);

  if (missing.length === 0) {
    return;
  }

  throw new Error(
    `Missing required peer dependencies: ${missing.join(', ')}.\n` +
      `Install them with: npm i -D ${missing.join(' ')}`
  );
};
