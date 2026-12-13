import { buildBoth } from './build/build.ts';
import { serve } from './build/serve.ts';
import { loadConfig, resolveConfig } from './config.ts';
import { sendStats, usedOptions } from './helpers/usage-stats.ts';
import { collectCoverage, discoverComponents } from './report/coverage.ts';
import { diffScenarios } from './report/diff.ts';
import { writeHtmlReport } from './report/html.ts';
import { buildReport, writeReport } from './report/json.ts';
import { collectVarianceWarnings } from './report/variance.ts';
import { runBuild } from './run/runner.ts';

import type {
  IBuildMeasurement,
  IBuildOutput,
  IProfileOptions,
  IProfileResult,
  IResolvedConfig,
  TStatsSource,
} from './types.ts';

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
  const server = await serve(output.outDir, { bundler: config.bundler, root: config.root });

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
 *
 * `source` only labels anonymous usage stats — the bundled CLI passes `'cli'`,
 * every other caller is an API caller and gets the default.
 */
export const profile = async (
  options: IProfileOptions,
  source: TStatsSource = 'api'
): Promise<IProfileResult> => {
  const raw = await loadConfig();
  const config = resolveConfig(raw, options);

  // Fired here, not at the end: opt-in, fire-and-forget, and the run that
  // follows takes minutes — long enough that the request has landed before the
  // CLI's `process.exit` could cut it off.
  if (raw.stats) {
    void sendStats(source, usedOptions(options));
  }

  const outputs = await buildBoth(config);

  // Sequential, never concurrent: the two variants are compared on timing, so
  // letting them contend for the same CPU would corrupt the measurement. The
  // cooldown between them is there for the same reason.
  const compilerOff = await measureVariant(outputs.compilerOff, config);

  await delay(config.cooldown.betweenComparisonRunsMs);

  const compilerOn = await measureVariant(outputs.compilerOn, config);

  const scenarios = diffScenarios(compilerOff, compilerOn, config);
  const coverage = collectCoverage(
    [compilerOff, compilerOn],
    await discoverComponents(config.root)
  );
  const report = buildReport(scenarios, coverage, config);

  // `report.json` is the source of truth and `report.html` is a view of it, but
  // neither is more urgent than the other — write both before returning.
  await Promise.all([writeReport(report, config.outDir), writeHtmlReport(report, config.outDir)]);

  // Advisory, from the raw per-run measurements before they were collapsed —
  // deliberately not folded into `passed`: it flags a noisy machine, not the
  // compiler. Empty at the default `runs: 3` only when the runs actually agree.
  const warnings = collectVarianceWarnings([compilerOff, compilerOn]);

  return {
    passed: scenarios.every((scenario) => !scenario.flagged && scenario.error === undefined),
    report,
    outDir: config.outDir,
    warnings,
  };
};
