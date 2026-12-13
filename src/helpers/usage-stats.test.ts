import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sendStats, usedOptions, writeStatsConsent } from './usage-stats.ts';

import type { IProfileOptions } from '../types.ts';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'profiler-stats-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('usedOptions', () => {
  it('reports the names of the options that were set', () => {
    expect(usedOptions({ runs: 5, json: true })).toStrictEqual(['--runs', '--json']);
  });

  it('reports nothing for a default run', () => {
    expect(usedOptions({})).toStrictEqual([]);
  });

  it('never carries a value, only the name', () => {
    expect(usedOptions({ out: '/home/someone/secret-project/reports' })).toStrictEqual(['--out']);
  });

  it('drops keys that are not part of the documented option set', () => {
    // An API caller can hand over anything at runtime; the allow-list is what
    // stops an unknown key from being forwarded to the endpoint.
    const rogue = { runs: 1, projectName: 'acme-internal' } as IProfileOptions;

    expect(usedOptions(rogue)).toStrictEqual(['--runs']);
  });

  it('ignores explicitly-undefined options', () => {
    // `exactOptionalPropertyTypes` forbids this shape, but a JS caller can still
    // build one — an unset option must not be counted as used.
    const explicit = { runs: undefined, json: true } as unknown as IProfileOptions;

    expect(usedOptions(explicit)).toStrictEqual(['--json']);
  });
});

describe('writeStatsConsent', () => {
  const write = (source: string): string => {
    const filepath = join(root, 'profiler.config.js');

    writeFileSync(filepath, source);
    writeStatsConsent(filepath, true);

    return readFileSync(filepath, 'utf8');
  };

  it('splices the key into a bare default-exported object', () => {
    expect(write('export default { scenarios: [] };\n')).toContain('{ stats: true, scenarios:');
  });

  it('splices the key into a CommonJS export', () => {
    expect(write('module.exports = { scenarios: [] };\n')).toContain('{ stats: true, scenarios:');
  });

  it('splices the key inside a wrapper call', () => {
    expect(write('export default defineConfig({ scenarios: [] });\n')).toContain(
      '{ stats: true, scenarios:'
    );
  });

  it('preserves the rest of the file, comments included', () => {
    const patched = write('// keep me\nexport default { scenarios: [] };\n');

    expect(patched).toContain('// keep me');
  });

  it('warns instead of mangling a shape it does not recognise', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const filepath = join(root, 'profiler.config.js');
    const source = 'const config = { scenarios: [] };\nexport { config as default };\n';

    writeFileSync(filepath, source);
    writeStatsConsent(filepath, false);

    expect(readFileSync(filepath, 'utf8')).toBe(source);
    expect(String(stderr.mock.calls[0]?.[0])).toContain('stats: false');
  });
});

describe('sendStats', () => {
  const capture = () => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null));

  it('posts the CLI tool name and the options', async () => {
    const fetchSpy = capture();

    await sendStats('cli', ['--json']);

    const [, init] = fetchSpy.mock.calls[0] ?? [];

    expect(JSON.parse((init?.body ?? '') as string)).toStrictEqual({
      tool: 'rtc',
      options: ['--json'],
    });
  });

  it('labels a programmatic run apart from a CLI one', async () => {
    const fetchSpy = capture();

    await sendStats('api', []);

    const [, init] = fetchSpy.mock.calls[0] ?? [];

    expect(JSON.parse((init?.body ?? '') as string)).toStrictEqual({
      tool: 'rtc-api',
      options: [],
    });
  });

  // Transport — both endpoints, the shared deadline, the swallowed failures —
  // is qoq-utils' and tested there. All this binds is which counter a run
  // belongs to, asserted by the two cases above.
});
