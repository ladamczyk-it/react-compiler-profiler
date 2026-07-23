import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { HTML_FILE_NAME, renderHtml, writeHtmlReport } from './html.ts';

import type { ICoverage, IReport, IReportMeta, IScenarioResult } from '../types.ts';

let tempDir: string;

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'profiler-html-report-'));
});

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

/** Common meta fixture. */
const meta = (overrides?: Partial<IReportMeta>): IReportMeta => ({
  runs: 3,
  aggregate: 'median',
  generatedAt: '2026-07-23T12:00:00.000Z',
  ...overrides,
});

/** A passing, fully-comparable scenario. */
const okScenario = (overrides?: Partial<IScenarioResult>): IScenarioResult => ({
  name: 'add-todo',
  compilerOff: { renderCount: 10, paintTimeMs: 50, loadTimeMs: 100 },
  compilerOn: { renderCount: 8, paintTimeMs: 45, loadTimeMs: 95 },
  delta: {
    renderCount: -2,
    renderCountPct: -20,
    paintTimeMs: -5,
    loadTimeMs: -5,
  },
  flagged: false,
  ...overrides,
});

/** A scenario flagged as a regression. */
const flaggedRegressedScenario = (overrides?: Partial<IScenarioResult>): IScenarioResult => ({
  name: 'toggle-panel',
  compilerOff: { renderCount: 10, paintTimeMs: 50, loadTimeMs: 100 },
  compilerOn: { renderCount: 25, paintTimeMs: 120, loadTimeMs: 200 },
  delta: {
    renderCount: 15,
    renderCountPct: 150,
    paintTimeMs: 70,
    loadTimeMs: 100,
  },
  flagged: true,
  ...overrides,
});

/** A scenario that failed on one of the builds — no compilerOff/On/delta, has an error. */
const failedScenario = (overrides?: Partial<IScenarioResult>): IScenarioResult => ({
  name: 'checkout-flow',
  flagged: false,
  error: 'Scenario "checkout-flow" failed: selector "#submit" not found',
  ...overrides,
});

const coverageWithGaps = (overrides?: Partial<ICoverage>): ICoverage => ({
  totalComponents: 5,
  measuredComponents: 3,
  unmeasuredComponents: ['Sidebar', 'Footer'],
  ...overrides,
});

const fullCoverage = (): ICoverage => ({
  totalComponents: 3,
  measuredComponents: 3,
  unmeasuredComponents: [],
});

const buildReport = (
  scenarios: IScenarioResult[],
  coverage: ICoverage,
  metaOverrides?: Partial<IReportMeta>
): IReport => ({
  meta: meta(metaOverrides),
  scenarios,
  coverage,
});

/** Extracts and parses the embedded `<script type="application/json">` block. */
const extractEmbeddedReport = (html: string): IReport => {
  const match = /<script type="application\/json" id="report-data">([\s\S]*?)<\/script>/.exec(html);

  if (!match?.[1]) {
    throw new Error('Embedded report-data script block not found');
  }

  return JSON.parse(match[1]) as IReport;
};

describe('renderHtml', () => {
  it('is a valid, complete document with the required head elements', () => {
    const html = renderHtml(buildReport([okScenario()], coverageWithGaps()));

    expect(html).toMatch(/^<!doctype html>/i);
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain('<title>');
    expect(html).toContain('<body>');
    expect(html).toContain('</html>');
  });

  it('renders the Overview view: coverage numbers, and the unmeasured list', () => {
    const html = renderHtml(buildReport([okScenario()], coverageWithGaps()));

    expect(html).toContain('Overview');
    expect(html).toContain('3 / 5');
    expect(html).toContain('Sidebar');
    expect(html).toContain('Footer');
  });

  it('states plainly when there are zero unmeasured components, not an empty list', () => {
    const html = renderHtml(buildReport([okScenario()], fullCoverage()));

    expect(html).toContain('All measured');
    expect(html).toContain('Every discovered component was rendered by at least one scenario.');
    expect(html).not.toContain('<ul class="unmeasured-list">');
  });

  it('renders the Results view: both charts and one table row per scenario', () => {
    const scenarios = [okScenario(), flaggedRegressedScenario()];
    const html = renderHtml(buildReport(scenarios, fullCoverage()));

    expect(html).toContain('Results');
    expect(html).toContain('Render count change');
    expect(html).toContain('Paint time change');
    // Two chart SVGs.
    expect(html.match(/<svg\b/g)?.length).toBe(2);
    // One data row per scenario in the drill-down (the header row uses `scope="col"`).
    expect(html.match(/<th scope="row">/g)?.length).toBe(scenarios.length);
    expect(html).toContain('add-todo');
    expect(html).toContain('toggle-panel');
  });

  it('surfaces meta provenance and a headline verdict of flagged/failed counts', () => {
    const scenarios = [okScenario(), flaggedRegressedScenario(), failedScenario()];
    const html = renderHtml(
      buildReport(scenarios, fullCoverage(), { runs: 7, aggregate: 'trimmed' })
    );

    expect(html).toContain('2026-07-23T12:00:00.000Z');
    expect(html).toContain('7 run(s)');
    expect(html).toContain('trimmed');
    expect(html).toContain('1 scenario(s) flagged, 1 failed.');
  });

  it('shows a passing verdict when nothing was flagged or failed', () => {
    const html = renderHtml(buildReport([okScenario()], fullCoverage()));

    expect(html).toContain('0 scenario(s) flagged.');
    expect(html).toContain('Passed');
  });

  it('puts a failed scenario in the table with its error, and excludes it from the charts', () => {
    const failed = failedScenario();
    const scenarios = [okScenario(), failed];
    const html = renderHtml(buildReport(scenarios, fullCoverage()));

    // Present in the table with its error.
    expect(html).toContain('checkout-flow');
    expect(html).toContain('selector &quot;#submit&quot; not found');
    expect(html).toContain('Failed');

    // Absent from the chart rows: neither chart plots a bar for it, since it has
    // no delta. Only the one comparable scenario (okScenario) should appear as a
    // <title> inside a <rect> — one occurrence per chart, two charts total.
    const rectTitleOccurrences = html.match(/<rect[^>]*><title>add-todo:/g);

    expect(rectTitleOccurrences?.length).toBe(2);
    expect(html).not.toMatch(/<rect[^>]*><title>checkout-flow:/);
  });

  it('renders a valid page with no crash when every scenario failed', () => {
    const scenarios = [failedScenario({ name: 'a' }), failedScenario({ name: 'b', error: 'boom' })];
    const html = renderHtml(buildReport(scenarios, coverageWithGaps()));

    expect(html).toMatch(/^<!doctype html>/i);
    expect(html).toContain('No scenario data to display.');
    expect(html.match(/<th scope="row">/g)?.length).toBe(2);
    expect(html).toContain('boom');
  });

  it('renders sanely for a single scenario', () => {
    const html = renderHtml(buildReport([okScenario()], fullCoverage()));

    expect(html).toMatch(/^<!doctype html>/i);
    expect(html.match(/<th scope="row">/g)?.length).toBe(1);
  });

  it('renders sanely for twenty scenarios', () => {
    const scenarios = Array.from({ length: 20 }, (_, index) =>
      okScenario({ name: `scenario-${index}` })
    );
    const html = renderHtml(buildReport(scenarios, fullCoverage()));

    expect(html).toMatch(/^<!doctype html>/i);
    expect(html.match(/<th scope="row">/g)?.length).toBe(20);

    for (const scenario of scenarios) {
      expect(html).toContain(scenario.name);
    }
  });

  it('HTML-escapes scenario names containing markup, with no raw tag surviving', () => {
    const scenarios = [okScenario({ name: '<img src=x onerror=alert(1)>' })];
    const html = renderHtml(buildReport(scenarios, fullCoverage()));

    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    expect(html).not.toMatch(/<img\b/);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('HTML-escapes error messages and unmeasured component names', () => {
    const scenarios = [failedScenario({ error: '<script>alert(1)</script> failed' })];
    const coverage = coverageWithGaps({ unmeasuredComponents: ['<b>Evil</b>'] });
    const html = renderHtml(buildReport(scenarios, coverage));

    expect(html).not.toMatch(/<script>alert\(1\)<\/script>/);
    expect(html).not.toMatch(/<b>Evil<\/b>/);
    expect(html).toContain('&lt;b&gt;Evil&lt;/b&gt;');
  });

  it('escapes a literal </script> inside a scenario name so it cannot break out of the JSON block', () => {
    const scenarios = [okScenario({ name: 'weird</script><script>alert(1)</script>name' })];
    const report = buildReport(scenarios, fullCoverage());
    const html = renderHtml(report);

    // No raw closing tag sequence should appear verbatim.
    expect(html).not.toMatch(/<\/script><script>alert\(1\)<\/script>/);

    // And the embedded JSON still parses back to the exact original report.
    const parsed = extractEmbeddedReport(html);

    expect(parsed).toEqual(report);
  });

  it('contains no http://, https://, <script src, or <link URLs anywhere in the output', () => {
    const scenarios = [okScenario(), flaggedRegressedScenario(), failedScenario()];
    const html = renderHtml(buildReport(scenarios, coverageWithGaps()));

    expect(html).not.toContain('http://');
    expect(html).not.toContain('https://');
    expect(html).not.toMatch(/<script\s+src/i);
    expect(html).not.toMatch(/<link\s/i);
  });

  it('embeds the raw report as JSON that round-trips to exactly the input report', () => {
    const report = buildReport(
      [okScenario(), flaggedRegressedScenario(), failedScenario()],
      coverageWithGaps(),
      { runs: 5, aggregate: 'mean' }
    );
    const html = renderHtml(report);
    const parsed = extractEmbeddedReport(html);

    expect(parsed).toEqual(report);
  });

  it('is deterministic: two calls with the same report return identical strings', () => {
    const report = buildReport([okScenario(), failedScenario()], coverageWithGaps());

    const first = renderHtml(report);
    const second = renderHtml(report);

    expect(first).toBe(second);
  });
});

describe('writeHtmlReport', () => {
  it('creates a directory that does not exist yet', async () => {
    const report = buildReport([okScenario()], fullCoverage());
    const newDir = join(tempDir, 'new-dir', 'nested', 'deep');
    const reportPath = await writeHtmlReport(report, newDir);

    expect(reportPath).toContain(join('new-dir', 'nested', 'deep', HTML_FILE_NAME));

    const content = readFileSync(reportPath, 'utf-8');

    expect(content).toContain('<!doctype html>');
  });

  it('overwrites an existing report.html', async () => {
    const outDir = join(tempDir, 'overwrite-test');
    const report1 = buildReport([okScenario({ name: 'first' })], fullCoverage());
    const path1 = await writeHtmlReport(report1, outDir);

    expect(readFileSync(path1, 'utf-8')).toContain('first');

    const report2 = buildReport([okScenario({ name: 'second' })], fullCoverage());
    const path2 = await writeHtmlReport(report2, outDir);

    expect(path2).toBe(path1);

    const content2 = readFileSync(path2, 'utf-8');

    expect(content2).toContain('second');
    expect(content2).not.toContain('>first<');
  });

  it('returns an absolute path ending with report.html when outDir is already absolute', async () => {
    const report = buildReport([], fullCoverage());
    const reportPath = await writeHtmlReport(report, join(tempDir, 'absolute-out-dir'));

    expect(isAbsolute(reportPath)).toBe(true);
    expect(reportPath.endsWith(HTML_FILE_NAME)).toBe(true);
    expect(reportPath).toContain('absolute-out-dir');
  });

  it('returns an absolute path ending with report.html when outDir is relative', async () => {
    const originalCwd = process.cwd();

    process.chdir(tempDir);

    try {
      const report = buildReport([], fullCoverage());
      const reportPath = await writeHtmlReport(report, './relative-html-out-dir');

      expect(isAbsolute(reportPath)).toBe(true);
      expect(reportPath.endsWith(join('relative-html-out-dir', HTML_FILE_NAME))).toBe(true);
    } finally {
      process.chdir(originalCwd);
    }
  });
});
