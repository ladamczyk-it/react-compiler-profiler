import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { COMPILER_ENV_VAR } from '../helpers/toggle.ts';

import type { IBuildOutput, IBuildOutputs, IResolvedConfig, TBuildVariant } from '../types.ts';

const execFileAsync = promisify(execFile);

/** Directory name each variant is built into, under `<outDir>/builds/`. */
export const BUILD_DIR_NAMES: Record<TBuildVariant, string> = {
  compilerOff: 'compiler-off',
  compilerOn: 'compiler-on',
};

/** Subset of the Vite module shape used by {@link buildVite} and {@link buildReactRouter}. */
interface IViteModule {
  build: (config: Record<string, unknown>) => Promise<unknown>;
  createBuilder: (config: Record<string, unknown>) => Promise<{
    buildApp: () => Promise<void>;
    config: { __reactRouterBuildContext?: { close?: () => Promise<void> } };
  }>;
}

/**
 * Sets {@link COMPILER_ENV_VAR} for the duration of `fn`, restoring the previous
 * value afterwards — including restoring "was not set" by deleting the key.
 */
const withCompilerEnv = async <T>(enabled: boolean, fn: () => Promise<T>): Promise<T> => {
  const previous = process.env[COMPILER_ENV_VAR];

  process.env[COMPILER_ENV_VAR] = enabled ? 'true' : 'false';

  try {
    return await fn();
  } finally {
    if (previous === undefined) {
      delete process.env[COMPILER_ENV_VAR];
    } else {
      process.env[COMPILER_ENV_VAR] = previous;
    }
  }
};

/** Loads Vite from `root` when present so multi-env builds use the app's copy. */
const loadVite = async (root: string): Promise<IViteModule> => {
  try {
    const entry = createRequire(join(root, 'noop.js')).resolve('vite');

    return (await import(pathToFileURL(entry).href)) as IViteModule;
  } catch {
    return (await import('vite')) as unknown as IViteModule;
  }
};

/** Builds a Vite SPA programmatically into `outDir`. */
const buildVite = async (root: string, outDir: string): Promise<void> => {
  const { build } = await loadVite(root);

  await build({
    root,
    logLevel: 'silent',
    build: { outDir, emptyOutDir: true },
  });
};

/**
 * Builds a React Router SSR app via Vite's Environment API (`createBuilder`),
 * redirecting the `client` and `ssr`/`rsc` environments into `<outDir>/client`
 * and `<outDir>/server` so the app's own `build/` directory is untouched and
 * `assetsBuildDirectory` baked into `server/index.js` points at `<outDir>/client`.
 */
const buildReactRouter = async (root: string, outDir: string): Promise<void> => {
  const { createBuilder } = await loadVite(root);
  const builder = await createBuilder({
    root,
    mode: 'production',
    logLevel: 'silent',
    build: { emptyOutDir: false },
    plugins: [
      {
        name: 'react-compiler-profiler:react-router-out',
        configEnvironment: (name: string) => {
          if (name === 'client') {
            return { build: { emptyOutDir: true, outDir: join(outDir, 'client') } };
          }

          if (name === 'ssr' || name === 'rsc') {
            return { build: { emptyOutDir: true, outDir: join(outDir, 'server') } };
          }

          return undefined;
        },
      },
    ],
  });

  try {
    await builder.buildApp();
  } finally {
    await builder.config.__reactRouterBuildContext?.close?.();
  }
};

/**
 * Builds a Docusaurus site in a subprocess via its own `@docusaurus/core` CLI.
 * Subprocess isolation keeps Docusaurus's `NODE_ENV`/`BABEL_ENV` mutations and
 * signal handlers out of the profiler process, and `DOCUSAURUS_NO_PERSISTENT_CACHE`
 * stops Rspack/Webpack from reusing the compiler-off cache on the compiler-on pass.
 */
const buildDocusaurus = async (root: string, outDir: string): Promise<void> => {
  const siteReq = createRequire(join(root, 'noop.js'));
  const docusaurusBin = siteReq.resolve('@docusaurus/core/bin/docusaurus.mjs');

  await execFileAsync(process.execPath, [docusaurusBin, 'build', root, '--out-dir', outDir], {
    cwd: root,
    env: {
      ...process.env,
      DOCUSAURUS_NO_PERSISTENT_CACHE: 'true',
    },
  });
};

/** Dispatches the build to the configured bundler adapter. */
const runBundlerBuild = (config: IResolvedConfig, outDir: string): Promise<void> => {
  if (config.bundler === 'docusaurus') {
    return buildDocusaurus(config.root, outDir);
  }

  if (config.bundler === 'react-router') {
    return buildReactRouter(config.root, outDir);
  }

  return buildVite(config.root, outDir);
};

/**
 * Builds the app at `config.root` once for `variant`, into
 * `<config.outDir>/builds/<BUILD_DIR_NAMES[variant]>`. Failures are re-thrown
 * naming the pass, so a caller running both passes never has to guess which one
 * broke.
 */
export const buildVariant = async (
  config: IResolvedConfig,
  variant: TBuildVariant
): Promise<IBuildOutput> => {
  const outDir = join(config.outDir, 'builds', BUILD_DIR_NAMES[variant]);

  try {
    await withCompilerEnv(variant === 'compilerOn', () => runBundlerBuild(config, outDir));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    throw new Error(`${BUILD_DIR_NAMES[variant]} build failed: ${message}`, { cause: error });
  }

  return { variant, outDir };
};

/**
 * Builds both halves of the comparison, compiler-off first. Runs sequentially —
 * the two passes mutate the same process-level env var and write sibling
 * directories, so running them concurrently would race.
 */
export const buildBoth = async (config: IResolvedConfig): Promise<IBuildOutputs> => {
  const compilerOff = await buildVariant(config, 'compilerOff');
  const compilerOn = await buildVariant(config, 'compilerOn');

  return { compilerOff, compilerOn };
};
