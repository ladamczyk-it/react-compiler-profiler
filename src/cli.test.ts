import { EExitCode } from '@ladamczyk/qoq-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { IProfileResult } from './types.ts';

const profileMock = vi.fn();
const formatMock = vi.fn();

const findConfigMock = vi.fn();
const askStatsConsentMock = vi.fn();
const writeStatsConsentMock = vi.fn();

vi.mock('./profile.ts', () => ({ profile: profileMock }));
vi.mock('./format.ts', () => ({ format: formatMock }));
vi.mock('./config.ts', () => ({ findConfig: findConfigMock }));
vi.mock('./helpers/usage-stats.ts', () => ({
  askStatsConsent: askStatsConsentMock,
  writeStatsConsent: writeStatsConsentMock,
}));

const passingResult: IProfileResult = {
  passed: true,
  report: {
    meta: { runs: 3, aggregate: 'median', generatedAt: '2026-07-23T12:00:00.000Z' },
    scenarios: [],
    coverage: { totalComponents: 0, measuredComponents: 0, unmeasuredComponents: [] },
  },
  outDir: 'reports',
  warnings: [],
};

// cac snapshots `process.argv` into a module-level variable the first time it
// loads, so reassigning `process.argv` afterwards has no effect on it once
// loaded. Mutate the existing array in place instead of replacing it.
const cliArgv = process.argv;
const originalArgv = [...cliArgv];

/**
 * Silences and captures the process-level writes the CLI makes. Their types are
 * inferred from `vi.spyOn` rather than named explicitly — spelling the generics
 * out trips `vi.spyOn`'s key constraint on overloaded members like
 * `process.stdout.write`.
 */
const installSpies = () => ({
  exit: vi.spyOn(process, 'exit').mockImplementation(() => undefined as never),
  stdout: vi.spyOn(process.stdout, 'write').mockImplementation(() => true),
  stderr: vi.spyOn(process.stderr, 'write').mockImplementation(() => true),
});

let spies: ReturnType<typeof installSpies>;

beforeEach(() => {
  vi.resetModules();
  profileMock.mockReset();
  formatMock.mockReset();
  formatMock.mockReturnValue('');
  findConfigMock.mockReset();
  findConfigMock.mockResolvedValue(undefined);
  askStatsConsentMock.mockReset();
  askStatsConsentMock.mockResolvedValue(true);
  writeStatsConsentMock.mockReset();
  spies = installSpies();
});

afterEach(() => {
  cliArgv.length = 0;
  cliArgv.push(...originalArgv);
  vi.restoreAllMocks();
});

/** Sets argv, imports the CLI entrypoint fresh, and waits for it to exit. */
const runCli = async (args: string[] = []): Promise<void> => {
  cliArgv.length = 0;
  cliArgv.push('node', 'react-compiler-profiler', ...args);
  await import('./cli.ts');
  await vi.waitFor(() => expect(spies.exit).toHaveBeenCalled());
};

describe('cli — happy path', () => {
  it('prints the formatted result and exits OK when nothing is flagged', async () => {
    profileMock.mockResolvedValue(passingResult);
    formatMock.mockReturnValue('OK\n');

    await runCli();

    expect(formatMock).toHaveBeenCalledWith(passingResult, false);
    expect(spies.stdout).toHaveBeenCalledWith('OK\n');
    expect(spies.exit).toHaveBeenCalledWith(EExitCode.OK);
  });

  it('exits ERROR when a scenario was flagged', async () => {
    profileMock.mockResolvedValue({ ...passingResult, passed: false });

    await runCli();

    expect(spies.exit).toHaveBeenCalledWith(EExitCode.ERROR);
  });

  it('forwards every validated flag to profile', async () => {
    profileMock.mockResolvedValue(passingResult);

    await runCli(['--runs', '5', '--aggregate', 'mean', '--out', 'reports', '--json']);

    expect(profileMock).toHaveBeenCalledWith(
      {
        runs: 5,
        aggregate: 'mean',
        out: 'reports',
        json: true,
      },
      'cli'
    );
    expect(formatMock).toHaveBeenCalledWith(passingResult, true);
  });

  it('passes no options through when no flags were given', async () => {
    profileMock.mockResolvedValue(passingResult);

    await runCli();

    expect(profileMock).toHaveBeenCalledWith({}, 'cli');
  });
});

describe('cli — runs validation', () => {
  it('rejects a non-numeric value', async () => {
    await runCli(['--runs', 'abc']);

    expect(profileMock).not.toHaveBeenCalled();
    expect(spies.stderr).toHaveBeenCalledWith(
      expect.stringContaining('--runs must be a positive integer')
    );
    expect(spies.exit).toHaveBeenCalledWith(EExitCode.EXCEPTION);
  });

  it('rejects zero', async () => {
    await runCli(['--runs', '0']);

    expect(spies.stderr).toHaveBeenCalledWith(
      expect.stringContaining('--runs must be a positive integer')
    );
    expect(spies.exit).toHaveBeenCalledWith(EExitCode.EXCEPTION);
  });

  it('rejects a fractional value', async () => {
    await runCli(['--runs', '2.5']);

    expect(spies.stderr).toHaveBeenCalledWith(
      expect.stringContaining('--runs must be a positive integer')
    );
    expect(spies.exit).toHaveBeenCalledWith(EExitCode.EXCEPTION);
  });

  it('reports a missing value as a clean usage error rather than a stack trace', async () => {
    await runCli(['--runs']);

    expect(profileMock).not.toHaveBeenCalled();
    expect(spies.stderr).toHaveBeenCalledWith(expect.stringContaining('value is missing'));
    expect(spies.exit).toHaveBeenCalledWith(EExitCode.EXCEPTION);
  });
});

describe('cli — aggregate validation', () => {
  it('rejects an unknown strategy and names the valid ones', async () => {
    await runCli(['--aggregate', 'bogus']);

    expect(profileMock).not.toHaveBeenCalled();
    expect(spies.stderr).toHaveBeenCalledWith(
      expect.stringContaining('--aggregate must be one of: mean, median, trimmed')
    );
    expect(spies.exit).toHaveBeenCalledWith(EExitCode.EXCEPTION);
  });

  it('reports a missing value as a clean usage error', async () => {
    await runCli(['--aggregate']);

    expect(spies.stderr).toHaveBeenCalledWith(expect.stringContaining('value is missing'));
    expect(spies.exit).toHaveBeenCalledWith(EExitCode.EXCEPTION);
  });

  it('accepts every documented strategy', async () => {
    profileMock.mockResolvedValue(passingResult);

    await runCli(['--aggregate', 'trimmed']);

    expect(profileMock).toHaveBeenCalledWith({ aggregate: 'trimmed' }, 'cli');
    expect(spies.exit).toHaveBeenCalledWith(EExitCode.OK);
  });
});

describe('cli — failure reporting', () => {
  it('prints a plain error to stderr and exits EXCEPTION when profile throws', async () => {
    profileMock.mockRejectedValue(new Error('boom'));

    await runCli();

    expect(formatMock).not.toHaveBeenCalled();
    expect(spies.stderr).toHaveBeenCalledWith(expect.stringContaining('boom'));
    expect(spies.exit).toHaveBeenCalledWith(EExitCode.EXCEPTION);
  });

  it('prints a json error payload to stdout when --json is set', async () => {
    profileMock.mockRejectedValue(new Error('boom'));

    await runCli(['--json']);

    expect(spies.stdout).toHaveBeenCalledWith(expect.stringContaining('"error": "boom"'));
    expect(spies.stdout).toHaveBeenCalledWith(expect.stringContaining('"passed": false'));
    expect(spies.exit).toHaveBeenCalledWith(EExitCode.EXCEPTION);
  });

  it('stringifies a non-Error rejection', async () => {
    profileMock.mockRejectedValue('plain string failure');

    await runCli();

    expect(spies.stderr).toHaveBeenCalledWith(expect.stringContaining('plain string failure'));
    expect(spies.exit).toHaveBeenCalledWith(EExitCode.EXCEPTION);
  });
});

describe('cli — stats consent', () => {
  const configFile = { filepath: '/app/profiler.config.js', config: { scenarios: [] } };
  let originalIsTTY: boolean | undefined;

  beforeEach(() => {
    originalIsTTY = process.stdout.isTTY;
    process.stdout.isTTY = true;
    profileMock.mockResolvedValue(passingResult);
    findConfigMock.mockResolvedValue(configFile);
  });

  afterEach(() => {
    process.stdout.isTTY = originalIsTTY as boolean;
  });

  it('asks once and records the answer when the config has no `stats` key', async () => {
    await runCli();

    expect(askStatsConsentMock).toHaveBeenCalled();
    expect(writeStatsConsentMock).toHaveBeenCalledWith(configFile.filepath, true);
  });

  it('never asks again once the config has an answer', async () => {
    findConfigMock.mockResolvedValue({ ...configFile, config: { scenarios: [], stats: false } });

    await runCli();

    expect(askStatsConsentMock).not.toHaveBeenCalled();
  });

  it('never asks under --json — a prompt would corrupt machine-readable output', async () => {
    await runCli(['--json']);

    expect(askStatsConsentMock).not.toHaveBeenCalled();
  });

  it('never asks on a non-interactive stdout — there is nobody to answer', async () => {
    process.stdout.isTTY = false;

    await runCli();

    expect(askStatsConsentMock).not.toHaveBeenCalled();
  });

  it('never asks without a config file — there is nowhere to record the answer', async () => {
    findConfigMock.mockResolvedValue(undefined);

    await runCli();

    expect(askStatsConsentMock).not.toHaveBeenCalled();
  });

  it('runs anyway when the consent question itself fails', async () => {
    findConfigMock.mockRejectedValue(new Error('unreadable config'));

    await runCli();

    expect(profileMock).toHaveBeenCalledWith({}, 'cli');
    expect(spies.exit).toHaveBeenCalledWith(EExitCode.OK);
  });
});
