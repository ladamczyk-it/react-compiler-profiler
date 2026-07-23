import { loadConfig, resolveConfig } from './config.ts';
import { assertPeerDeps } from './helpers/peer-deps.ts';

import type { IProfileOptions, IProfileResult } from './types.ts';

/**
 * Orchestrates a profiling run — builds and serves the app with and without
 * React Compiler, replays every scenario against both, and writes the report.
 *
 * Config loading and preflight are wired; everything downstream of them lands
 * with the build, run and report milestones.
 */
export const profile = async (options: IProfileOptions): Promise<IProfileResult> => {
  const config = resolveConfig(await loadConfig(), options);

  assertPeerDeps(config.root);

  throw new Error('profile() is not implemented yet: the build and run stages are pending.');
};
