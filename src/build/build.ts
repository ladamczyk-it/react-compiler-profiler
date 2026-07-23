import { join } from 'node:path';

import { build } from 'vite';

import { COMPILER_ENV_VAR } from '../vite.ts';

import type { IBuildOutput, IBuildOutputs, IResolvedConfig, TBuildVariant } from '../types.ts';

/** Directory name each variant is built into, under `<outDir>/builds/`. */
export const BUILD_DIR_NAMES: Record<TBuildVariant, string> = {
  compilerOff: 'compiler-off',
  compilerOn: 'compiler-on',
};

/**
 * Sets {@link COMPILER_ENV_VAR} for the duration of `fn`, restoring the previous
 * value afterwards — including restoring "was not set" by deleting the key. Vite
 * re-evaluates the target project's config on every `build()` call, which is what
 * lets the same env var toggle the plugin between passes.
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
    await withCompilerEnv(variant === 'compilerOn', () =>
      build({
        root: config.root,
        logLevel: 'silent',
        build: { outDir, emptyOutDir: true },
      })
    );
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
