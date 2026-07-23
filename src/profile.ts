import { buildBoth } from './build/build.ts';
import { serve } from './build/serve.ts';
import { loadConfig, resolveConfig } from './config.ts';
import { assertPeerDeps } from './helpers/peer-deps.ts';
import { diffScenarios } from './report/diff.ts';
import { buildReport, writeReport } from './report/json.ts';
import { runBuild } from './run/runner.ts';

import type {
  IBuildMeasurement,
  IBuildOutput,
  ICoverage,
  IProfileOptions,
  IProfileResult,
  IResolvedConfig,
} from './types.ts';

/**
 * Coverage is not collected yet — it needs the set of components the app
 * _contains_, not merely the ones some scenario happened to render, and
 * discovering those is M9.3's job. Reported as an empty block rather than
 * guessed at: `capturePage` knows which components rendered, but nothing yet
 * knows which ones never did.
 */
const NO_COVERAGE: ICoverage = {
  totalComponents: 0,
  measuredComponents: 0,
  unmeasuredComponents: [],
};

/** Waits `ms` milliseconds; a no-op for a non-positive value. */
const delay = (ms: number): Promise<void> =>
  ms > 0
    ? new Promise((resolvePromise) => {
        setTimeout(resolvePromise, ms);
      })
    : Promise.resolve();

/**
 * Serves one built variant and replays every scenario against it, always
 * stopping the server afterwards — including when the run throws, which would
 * otherwise leave a listening port open for the lifetime of the process.
 */
const measureVariant = async (
  output: IBuildOutput,
  config: IResolvedConfig
): Promise<IBuildMeasurement> => {
  const server = await serve(output.outDir);

  try {
    return await runBuild(server.baseUrl, output.variant, config);
  } finally {
    await server.close();
  }
};

/**
 * Orchestrates a profiling run — builds and serves the app with and without
 * React Compiler, replays every scenario against both, diffs the two, and
 * writes `report.json`.
 *
 * Returns a result and throws on failure: it never prints and never exits.
 * Rendering belongs to `format`, exit codes to `cli`.
 */
export const profile = async (options: IProfileOptions): Promise<IProfileResult> => {
  const config = resolveConfig(await loadConfig(), options);

  assertPeerDeps(config.root);

  const outputs = await buildBoth(config);

  // Sequential, never concurrent: the two variants are compared on timing, so
  // letting them contend for the same CPU would corrupt the measurement. The
  // cooldown between them is there for the same reason.
  const compilerOff = await measureVariant(outputs.compilerOff, config);

  await delay(config.cooldown.betweenComparisonRunsMs);

  const compilerOn = await measureVariant(outputs.compilerOn, config);

  const scenarios = diffScenarios(compilerOff, compilerOn, config);
  const report = buildReport(scenarios, NO_COVERAGE, config);

  await writeReport(report, config.outDir);

  return {
    passed: scenarios.every((scenario) => !scenario.flagged && scenario.error === undefined),
    report,
    outDir: config.outDir,
  };
};
