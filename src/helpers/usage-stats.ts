import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';

import { sendStats as send, STATS_URL, PIXEL_URL } from '@ladamczyk/qoq-utils';
import c from 'picocolors';

import type { IProfileOptions, TStatsSource } from '../types.ts';

/** One counter per surface, so a CLI run and a `profile()` call don't share a bucket. */
const TOOLS: Record<TStatsSource, string> = { cli: 'rtc', api: 'rtc-api' };

/**
 * The only option names ever reported — an allow-list, not a key walk, because
 * this is a trust boundary: an API caller passing an extra key must not get it
 * forwarded. Values never travel, only names, so a path or an output directory
 * cannot ride along in `--out`.
 */
const REPORTED_OPTIONS = [
  'runs',
  'aggregate',
  'out',
  'json',
] as const satisfies readonly (keyof IProfileOptions)[];

/** Names of the options actually set on this run, e.g. `['--runs', '--json']`. */
export const usedOptions = (options: IProfileOptions): string[] =>
  REPORTED_OPTIONS.filter((key) => options[key] !== undefined).map((key) => `--${key}`);

/**
 * Asks once, on stdout, whether stats may be sent. Defaults to no on an empty
 * answer — consent is opt-in, so anything short of an explicit yes is a no.
 * Callers gate this on an interactive TTY; there is nobody to ask otherwise.
 */
export const askStatsConsent = async (): Promise<boolean> => {
  process.stdout.write(
    [
      c.bold('\nreact-compiler-profiler usage stats\n'),
      `Send a count of profiler runs to ${STATS_URL}? Each run posts exactly two things:\n`,
      `  • the tool name — always the literal ${c.cyan('"rtc"')} or ${c.cyan('"rtc-api"')}\n`,
      `  • the option names you used, e.g. ${c.cyan('["--runs", "--json"]')}\n`,
      c.gray(`Blocked POST? The same values go to ${PIXEL_URL} as a GET.\n`),
      c.gray(
        'Never sent: your code, component names, file names, paths, scenarios,\n' +
          'measurements, report contents, and nothing identifying you or your machine.\n'
      ),
      c.gray('Stored as `stats: true|false` in your profiler config — edit it any time.\n\n'),
    ].join('')
  );

  const rl = createInterface({ input: process.stdin, output: process.stdout });

  try {
    const answer = await rl.question(`Send anonymous usage stats? ${c.gray('[y/N]')} `);

    return /^y(es)?$/i.test(answer.trim());
  } finally {
    rl.close();
  }
};

/**
 * Splices the single key into the user's own config source; re-serializing the
 * parsed config would drop their comments, imports and formatting. Tolerates a
 * wrapper call (`export default defineConfig({`) as well as a bare object.
 */
export const writeStatsConsent = (filepath: string, stats: boolean): void => {
  const source = readFileSync(filepath, 'utf8');
  const patched = source.replace(
    /((?:module\.exports\s*=|export\s+default)\s*(?:\w+\(\s*)?\{)/,
    `$1 stats: ${stats},`
  );

  if (patched === source) {
    process.stderr.write(
      c.yellow(`\nCouldn't update ${filepath} — add \`stats: ${stats}\` to it to stop asking.\n`)
    );

    return;
  }

  writeFileSync(filepath, patched);
};

/**
 * Transport — both endpoints, the shared 2s cap, the swallowed failures — is
 * qoq-utils', so a URL changes in one place for every tool that counts runs.
 * All that is bound here is which of the two counters the run belongs to.
 */
export const sendStats = async (source: TStatsSource, options: string[]): Promise<void> =>
  send(TOOLS[source], options);
