#!/usr/bin/env node

import { EExitCode } from '@ladamczyk/qoq-utils';
import cac from 'cac';
import c from 'picocolors';

import { findConfig } from './config.ts';
import { format } from './format.ts';
import { askStatsConsent, writeStatsConsent } from './helpers/usage-stats.ts';
import { profile } from './profile.ts';

import type { IProfileOptions, TAggregate } from './types.ts';

/** The only strategies {@link IProfileOptions.aggregate} accepts. */
const AGGREGATE_STRATEGIES: TAggregate[] = ['mean', 'median', 'trimmed'];

/**
 * Raw flags as cac hands them over — `runs` may still be a string. cac itself
 * rejects a value-taking flag passed without one, so neither can arrive as
 * `true` here.
 */
interface IRawOptions {
  runs?: string | number;
  aggregate?: string;
  out?: string;
  json?: boolean;
}

/** Coerces `--runs` into a positive integer, throwing a clear error otherwise. */
const parseRuns = (value: string | number): number => {
  const runs = Number(value);

  if (!Number.isInteger(runs) || runs <= 0) {
    throw new Error(`--runs must be a positive integer, received "${value}".`);
  }

  return runs;
};

/** Validates `--aggregate` against {@link AGGREGATE_STRATEGIES}. */
const parseAggregate = (value: string): TAggregate => {
  if (!AGGREGATE_STRATEGIES.includes(value as TAggregate)) {
    throw new Error(
      `--aggregate must be one of: ${AGGREGATE_STRATEGIES.join(', ')}; received "${value}".`
    );
  }

  return value as TAggregate;
};

/** Validates and narrows raw cac flags into {@link IProfileOptions}. */
const toProfileOptions = (raw: IRawOptions): IProfileOptions => {
  const options: IProfileOptions = {};

  if (raw.runs !== undefined) {
    options.runs = parseRuns(raw.runs);
  }

  if (raw.aggregate !== undefined) {
    options.aggregate = parseAggregate(raw.aggregate);
  }

  if (raw.out !== undefined) {
    options.out = raw.out;
  }

  if (raw.json !== undefined) {
    options.json = raw.json;
  }

  return options;
};

/**
 * Reports a fatal error the way the CLI contract requires — a JSON payload on
 * stdout under `--json`, otherwise a colorized line on stderr — and exits with
 * the usage-error code.
 */
const fail = (error: unknown, json: boolean): never => {
  const message = error instanceof Error ? error.message : String(error);

  if (json) {
    process.stdout.write(`${JSON.stringify({ passed: false, error: message }, null, 2)}\n`);
  } else {
    const line = c.red(`✖ ${message}`);

    process.stderr.write(`${line}\n`);
  }

  return process.exit(EExitCode.EXCEPTION);
};

/**
 * Asks for stats consent once, only where an answer can be both given and
 * stored: `--json` is a machine-readable contract a prompt would corrupt,
 * a non-TTY has nobody to answer, and without a config file there is nowhere to
 * record the answer. Any failure to read or write the config is swallowed —
 * this is a side question, and `profile()` reports config problems properly.
 */
const ensureStatsConsent = async (json: boolean): Promise<void> => {
  if (json || !process.stdout.isTTY) {
    return;
  }

  try {
    const found = await findConfig();

    if (found && found.config.stats === undefined) {
      writeStatsConsent(found.filepath, await askStatsConsent());
    }
  } catch {
    // Never let the stats question be the thing that breaks a run.
  }
};

const cli = cac('react-compiler-profiler');

cli
  .command('', 'Profile a React app with and without React Compiler and report the difference')
  .option('--runs <n>', 'Repetitions per build (default 3)')
  .option(
    '--aggregate <strategy>',
    'How repetitions are collapsed: mean | median | trimmed (default median)'
  )
  .option('--out <dir>', 'Directory to write report.json and report.html to')
  .option('--json', 'Output machine-readable JSON')
  .action(async (raw: IRawOptions) => {
    try {
      const options = toProfileOptions(raw);

      // Before the run, not after: the answer decides whether the run itself is
      // counted, and a prompt is unwelcome once a build is already going.
      await ensureStatsConsent(options.json ?? false);

      const result = await profile(options, 'cli');

      process.stdout.write(format(result, options.json ?? false));
      process.exit(result.passed ? EExitCode.OK : EExitCode.ERROR);
    } catch (error) {
      fail(error, raw.json ?? false);
    }
  });

cli.help();

try {
  cli.parse();
} catch (error) {
  // cac throws synchronously for usage errors (a missing option value, an
  // unknown flag) from outside the action's own handler — without this the
  // user gets a raw stack trace and exit code 1 instead of the documented 2.
  fail(error, process.argv.includes('--json'));
}
