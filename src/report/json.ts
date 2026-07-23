import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import type {
  ICoverage,
  IReport,
  IReportMeta,
  IResolvedConfig,
  IScenarioResult,
} from '../types.ts';

/** File name written inside the report directory. */
export const REPORT_FILE_NAME = 'report.json';

/**
 * Assembles a report from aggregated scenario results, coverage data, and config.
 * Pure function: no I/O, no side effects.
 */
export const buildReport = (
  scenarios: IScenarioResult[],
  coverage: ICoverage,
  config: IResolvedConfig
): IReport => {
  const meta: IReportMeta = {
    runs: config.runs,
    aggregate: config.aggregate,
    generatedAt: new Date().toISOString(),
  };

  return {
    meta,
    scenarios,
    coverage,
  };
};

/**
 * Writes the report to a file and resolves with the absolute path it was written to.
 * Creates the output directory recursively if absent; overwrites an existing report.
 */
export const writeReport = async (report: IReport, outDir: string): Promise<string> => {
  const absoluteOutDir = resolve(outDir);

  await mkdir(absoluteOutDir, { recursive: true });

  const reportPath = resolve(absoluteOutDir, REPORT_FILE_NAME);

  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  return reportPath;
};
