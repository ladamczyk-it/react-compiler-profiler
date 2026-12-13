/**
 * Self-contained HTML report — inline CSS, inline SVG (via {@link renderBarChart}),
 * and the raw {@link IReport} embedded as JSON. No `<script src>`, no `<link>`, no
 * webfonts, no images, no network requests of any kind: it opens from `file://`
 * and renders identically offline. Per D3, hand-rolled — no chart or templating
 * library.
 *
 * Two views, per `PRODUCT.md`'s "Output" section, Istanbul-coverage-report style:
 * an **Overview** (scenario coverage — what got measured, what did not) and a
 * **Results** view (bar charts sorted by gain, plus a per-scenario drill-down
 * table). A scenario that failed has no {@link IDelta} to plot, so it is excluded
 * from the charts — but it always gets a table row with its `error`, never
 * silently dropped.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { renderBarChart } from './svg.ts';

import type { ICoverage, IDelta, IMetrics, IReport, IScenarioResult } from '../types.ts';
import type { IChartRow } from './svg.ts';

/** File name written alongside `report.json`. */
export const HTML_FILE_NAME = 'report.html';

/** `id` of the `<script type="application/json">` block carrying the raw report. */
const REPORT_DATA_SCRIPT_ID = 'report-data';

/** Generic sans stack — matches `svg.ts`; no external/embedded fonts. */
const FONT_STACK = `system-ui, -apple-system, 'Segoe UI', sans-serif`;

/* ── Escaping ─────────────────────────────────────────────────────────────── */

/** HTML entities that must be escaped wherever user-authored text lands in markup. */
const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escapes `&`, `<`, `>`, `"` and `'`. Mandatory for every user-authored string this
 * module interpolates — scenario names, error messages, and component names all
 * come from `profiler.config` or the app under test, not from us.
 */
const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);

/* ── Number formatting — mirrors format.ts's sign convention exactly ────────── */

/** Renders a numeric delta with an explicit sign, e.g. `-28.5` or `+12`. */
const formatSigned = (value: number, digits: number): string => {
  const magnitude = Math.abs(value).toFixed(digits);

  return value < 0 ? `-${magnitude}` : `+${magnitude}`;
};

/** e.g. `-28.5%` — matches the `display` shape documented on {@link IChartRow}. */
const formatPercent = (value: number): string => `${formatSigned(value, 1)}%`;

/** e.g. `-120ms` — matches the `display` shape documented on {@link IChartRow}. */
const formatMs = (value: number): string => `${formatSigned(value, 0)}ms`;

/* ── Row state — mirrors format.ts's flagged/improvement logic exactly ──────── */

/** Which bucket a scenario's table row and badge fall into. */
type TRowState = 'failed' | 'flaggedImproved' | 'flaggedRegressed' | 'ok' | 'noData';

/** One row-state's badge presentation: an icon (the CVD-safe cue) plus a spelled-out label. */
interface IBadgeSpec {
  icon: string;
  label: string;
  className: string;
}

const ROW_STATE_BADGES: Record<TRowState, IBadgeSpec> = {
  failed: { icon: '✖', label: 'Failed', className: 'badge-critical' },
  flaggedImproved: { icon: '✔', label: 'Flagged · improved', className: 'badge-good' },
  flaggedRegressed: { icon: '✖', label: 'Flagged · regressed', className: 'badge-critical' },
  ok: { icon: '·', label: 'OK', className: 'badge-muted' },
  noData: { icon: '·', label: 'No comparable data', className: 'badge-muted' },
};

/**
 * Classifies one scenario's outcome. Kept in lockstep with `format.ts`'s
 * `formatScenarioLine`: a failure is `failed`; a scenario with no delta (and no
 * error) is `noData`; an unflagged scenario is `ok`; a flagged one is split into
 * `flaggedImproved`/`flaggedRegressed` by the same "both metrics moved the right
 * way" test `format.ts` uses, so the HTML never contradicts the console verdict.
 */
const rowState = (scenario: IScenarioResult): TRowState => {
  if (scenario.error !== undefined) {
    return 'failed';
  }

  if (!scenario.delta) {
    return 'noData';
  }

  if (!scenario.flagged) {
    return 'ok';
  }

  const isImprovement = scenario.delta.renderCountPct <= 0 && scenario.delta.paintTimeMs <= 0;

  return isImprovement ? 'flaggedImproved' : 'flaggedRegressed';
};

/** Renders a status badge: icon + spelled-out label, so meaning never rides on color alone. */
const renderBadge = (spec: IBadgeSpec): string =>
  `<span class="badge ${spec.className}"><span class="badge-icon" aria-hidden="true">${spec.icon}</span>${escapeHtml(spec.label)}</span>`;

/* ── Overview — scenario coverage ────────────────────────────────────────────── */

/** One stat tile: a label, a headline value, and an optional smaller sublabel. */
const renderStatTile = (label: string, value: string, sublabel?: string): string => `
  <div class="stat-tile">
    <div class="stat-label">${escapeHtml(label)}</div>
    <div class="stat-value">${value}</div>
    ${sublabel !== undefined ? `<div class="stat-sublabel">${escapeHtml(sublabel)}</div>` : ''}
  </div>`;

/**
 * The unmeasured-components block: a prominent gap panel when there is anything to
 * report, an explicit "all measured" statement when there is not — never an empty
 * list standing in for either.
 */
const renderUnmeasuredBlock = (coverage: ICoverage): string => {
  if (coverage.unmeasuredComponents.length === 0) {
    return `
      <p class="coverage-all-measured">
        ${renderBadge({ icon: '✔', label: 'All measured', className: 'badge-good' })}
        Every discovered component was rendered by at least one scenario.
      </p>`;
  }

  const items = coverage.unmeasuredComponents
    .map((name) => `<li><code>${escapeHtml(name)}</code></li>`)
    .join('');

  return `
    <div class="coverage-gap">
      <p class="coverage-gap-heading">
        ${renderBadge({ icon: '⚠', label: 'Gaps found', className: 'badge-warning' })}
        ${coverage.unmeasuredComponents.length} component(s) were never rendered by any scenario:
      </p>
      <ul class="unmeasured-list">${items}</ul>
    </div>`;
};

/** The Overview view: coverage stat, and the unmeasured-components panel. */
const renderOverviewSection = (coverage: ICoverage): string => {
  const pct =
    coverage.totalComponents > 0
      ? Math.round((coverage.measuredComponents / coverage.totalComponents) * 100)
      : 100;

  return `
    <section aria-labelledby="overview-heading">
      <h2 id="overview-heading">Overview — Scenario Coverage</h2>
      <div class="stat-grid">
        ${renderStatTile('Components measured', `${coverage.measuredComponents} / ${coverage.totalComponents}`, `${pct}%`)}
      </div>
      ${renderUnmeasuredBlock(coverage)}
    </section>`;
};

/* ── Header — provenance and headline verdict ────────────────────────────────── */

/**
 * The page header: title, `meta` provenance (runs, aggregate, generatedAt), and a
 * headline verdict — how many scenarios were flagged and how many failed. Wording
 * mirrors `format.ts`'s summary line exactly (`"N scenario(s) flagged[, M
 * failed]."`) so the two views never disagree.
 */
const renderHeader = (report: IReport): string => {
  const flaggedCount = report.scenarios.filter((scenario) => scenario.flagged).length;
  const failedCount = report.scenarios.filter((scenario) => scenario.error !== undefined).length;
  // Mirrors IProfileResult.passed's definition exactly: no scenario flagged, none failed.
  const passed = flaggedCount === 0 && failedCount === 0;
  const counts = [`${flaggedCount} scenario(s) flagged`];

  if (failedCount > 0) {
    counts.push(`${failedCount} failed`);
  }

  const summary = `${counts.join(', ')}.`;
  const verdictBadge = passed
    ? { icon: '✔', label: 'Passed', className: 'badge-good' }
    : { icon: '✖', label: 'Attention needed', className: 'badge-critical' };

  return `
    <header>
      <h1>React Compiler Profiler Report</h1>
      <p class="provenance">Generated ${escapeHtml(report.meta.generatedAt)} · ${report.meta.runs} run(s), ${escapeHtml(report.meta.aggregate)} aggregate.</p>
      <p class="verdict">${renderBadge(verdictBadge)}<span class="verdict-summary">${escapeHtml(summary)}</span></p>
    </header>`;
};

/* ── Results — charts ─────────────────────────────────────────────────────────── */

/**
 * Builds chart rows from the scenarios that have a comparable delta — a failed
 * scenario has none and is excluded here (it still gets its own table row with
 * its `error`, built separately by {@link renderDrillDownTable}).
 */
const scenarioChartRows = (
  scenarios: IScenarioResult[],
  pick: (delta: IDelta) => number,
  formatValue: (value: number) => string
): IChartRow[] =>
  scenarios
    .filter(
      (scenario): scenario is IScenarioResult & { delta: IDelta } => scenario.delta !== undefined
    )
    .map((scenario) => {
      const value = pick(scenario.delta);

      return { label: scenario.name, value, display: formatValue(value) };
    });

/** The two charts: render-count change and paint-time change, side by side. */
const renderChartsSection = (scenarios: IScenarioResult[]): string => {
  const renderCountRows = scenarioChartRows(
    scenarios,
    (delta) => delta.renderCountPct,
    formatPercent
  );
  const paintRows = scenarioChartRows(scenarios, (delta) => delta.paintTimeMs, formatMs);

  const renderCountSvg = renderBarChart(renderCountRows, {
    title: 'Render count change',
    positiveLabel: 'more renders',
    negativeLabel: 'fewer renders',
  });
  const paintSvg = renderBarChart(paintRows, {
    title: 'Paint time change',
    positiveLabel: 'slower paint',
    negativeLabel: 'faster paint',
  });

  return `
    <div class="chart-grid">
      <figure class="chart-card">
        <figcaption>Render count change</figcaption>
        ${renderCountSvg}
      </figure>
      <figure class="chart-card">
        <figcaption>Paint time change</figcaption>
        ${paintSvg}
      </figure>
    </div>`;
};

/* ── Results — drill-down table ───────────────────────────────────────────────── */

/** Placeholder cell for a metric that has no comparable data. */
const MUTED_CELL = '<span class="cell-muted">—</span>';

/** `off → on (Δ, Δ%)` for render count, or the muted placeholder when incomparable. */
const renderRenderCountCell = (scenario: IScenarioResult): string => {
  const { compilerOff, compilerOn, delta } = scenario;

  if (!compilerOff || !compilerOn || !delta) {
    return MUTED_CELL;
  }

  return `${compilerOff.renderCount} → ${compilerOn.renderCount} <span class="cell-delta">(${formatSigned(delta.renderCount, 0)}, ${formatPercent(delta.renderCountPct)})</span>`;
};

/** `off → on (Δ)` for one millisecond-valued metric, or the muted placeholder. */
const renderMsCell = (
  compilerOff: IMetrics | undefined,
  compilerOn: IMetrics | undefined,
  deltaMs: number | undefined,
  pick: (metrics: IMetrics) => number
): string => {
  if (!compilerOff || !compilerOn || deltaMs === undefined) {
    return MUTED_CELL;
  }

  return `${pick(compilerOff)}ms → ${pick(compilerOn)}ms <span class="cell-delta">(${formatMs(deltaMs)})</span>`;
};

/** One drill-down row: scenario name, status badge, both builds' metrics, and any error. */
const renderTableRow = (scenario: IScenarioResult): string => {
  const badge = ROW_STATE_BADGES[rowState(scenario)];
  const errorCell = scenario.error !== undefined ? escapeHtml(scenario.error) : MUTED_CELL;

  return `
    <tr>
      <th scope="row">${escapeHtml(scenario.name)}</th>
      <td>${renderBadge(badge)}</td>
      <td>${renderRenderCountCell(scenario)}</td>
      <td>${renderMsCell(scenario.compilerOff, scenario.compilerOn, scenario.delta?.paintTimeMs, (metrics) => metrics.paintTimeMs)}</td>
      <td>${renderMsCell(scenario.compilerOff, scenario.compilerOn, scenario.delta?.loadTimeMs, (metrics) => metrics.loadTimeMs)}</td>
      <td>${errorCell}</td>
    </tr>`;
};

/**
 * The per-scenario drill-down table. Every scenario gets a row — including failed
 * ones, whose `error` lands in the last column instead of the metric cells they
 * cannot have. Wrapped in its own scrolling container so a long table never forces
 * the whole page to scroll horizontally.
 */
const renderDrillDownTable = (scenarios: IScenarioResult[]): string => `
  <div class="table-wrap">
    <table>
      <caption>Per-scenario results: both builds' metrics, deltas, and status.</caption>
      <thead>
        <tr>
          <th scope="col">Scenario</th>
          <th scope="col">Status</th>
          <th scope="col">Renders (off → on)</th>
          <th scope="col">Paint (off → on)</th>
          <th scope="col">Load (off → on)</th>
          <th scope="col">Error</th>
        </tr>
      </thead>
      <tbody>
        ${scenarios.map(renderTableRow).join('')}
      </tbody>
    </table>
  </div>`;

/** The Results view: the two charts plus the drill-down table. */
const renderResultsSection = (scenarios: IScenarioResult[]): string => `
  <section aria-labelledby="results-heading">
    <h2 id="results-heading">Results</h2>
    ${renderChartsSection(scenarios)}
    <h3>Per-scenario drill-down</h3>
    ${renderDrillDownTable(scenarios)}
  </section>`;

/* ── Embedded report JSON ─────────────────────────────────────────────────────── */

/**
 * Serializes `report` into the `<script type="application/json">` block. `<` is
 * escaped to its `<` unicode escape — otherwise a scenario name or error
 * message containing a literal `</script>` would close the block early. `JSON.parse`
 * decodes `<` back to `<` automatically, so the round trip is exact.
 */
const embedReportJson = (report: IReport): string => {
  const json = JSON.stringify(report, null, 2).replace(/</g, '\\u003c');

  return `<script type="application/json" id="${REPORT_DATA_SCRIPT_ID}">${json}</script>`;
};

/* ── Styles ───────────────────────────────────────────────────────────────────── */

/**
 * Inline stylesheet. Custom properties are declared once for light, overridden
 * under `prefers-color-scheme: dark` — including `--chart-negative` /
 * `--chart-positive`, which `svg.ts` reads directly, so bars stay legible in both
 * modes without editing that module. Colors follow the dataviz skill: the
 * diverging pair (blue negative / red positive) for the charts, the reserved
 * status palette for badges — carried by an icon + spelled-out label, never by
 * hue alone — and chart chrome/ink roles for everything else.
 */
const STYLES = `
:root {
  color-scheme: light dark;
  --page-plane: #f9f9f7;
  --surface-1: #fcfcfb;
  --text-primary: #0b0b0b;
  --text-secondary: #52514e;
  --text-muted: #898781;
  --gridline: #e1e0d9;
  --border: rgba(11, 11, 11, 0.10);
  --chart-negative: #2a78d6;
  --chart-positive: #e34948;
  --status-good: #0ca30c;
  --status-warning: #fab219;
  --status-critical: #d03b3b;
  --success-text: #006300;
}

@media (prefers-color-scheme: dark) {
  :root {
    --page-plane: #0d0d0d;
    --surface-1: #1a1a19;
    --text-primary: #ffffff;
    --text-secondary: #c3c2b7;
    --text-muted: #898781;
    --gridline: #2c2c2a;
    --border: rgba(255, 255, 255, 0.10);
    --chart-negative: #3987e5;
    --chart-positive: #e66767;
    --success-text: #0ca30c;
  }
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: ${FONT_STACK};
  background: var(--page-plane);
  color: var(--text-primary);
  line-height: 1.5;
}

header,
main {
  max-width: 1080px;
  margin: 0 auto;
  padding: 24px 20px;
}

h1 {
  font-size: 1.5rem;
  margin: 0 0 8px;
}

h2 {
  font-size: 1.2rem;
  margin: 32px 0 12px;
  border-bottom: 1px solid var(--gridline);
  padding-bottom: 8px;
}

h3 {
  font-size: 1rem;
  margin: 24px 0 8px;
  color: var(--text-secondary);
}

.provenance {
  color: var(--text-secondary);
  font-size: 0.9rem;
  margin: 0 0 8px;
}

.verdict {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 1rem;
  margin: 0;
}

.badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 0.85rem;
  font-weight: 600;
  border: 1px solid var(--border);
  color: var(--text-primary);
  white-space: nowrap;
}

.badge-icon {
  font-weight: 700;
}

.badge-good .badge-icon {
  color: var(--success-text);
}

.badge-warning .badge-icon {
  color: var(--status-warning);
}

.badge-critical .badge-icon {
  color: var(--status-critical);
}

.badge-muted {
  color: var(--text-secondary);
}

.badge-muted .badge-icon {
  color: var(--text-muted);
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
  margin: 16px 0;
}

.stat-tile {
  background: var(--surface-1);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px 16px;
}

.stat-label {
  font-size: 0.8rem;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.02em;
}

.stat-value {
  font-size: 1.6rem;
  font-weight: 600;
  margin-top: 4px;
  font-variant-numeric: tabular-nums;
}

.stat-sublabel {
  font-size: 0.85rem;
  color: var(--text-muted);
  margin-top: 2px;
}

.coverage-gap,
.coverage-all-measured {
  background: var(--surface-1);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px 16px;
  margin: 16px 0;
}

.coverage-gap {
  border-left: 4px solid var(--status-warning);
}

.coverage-all-measured {
  border-left: 4px solid var(--status-good);
  display: flex;
  align-items: center;
  gap: 8px;
}

.coverage-gap-heading {
  margin: 0 0 8px;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.unmeasured-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  list-style: none;
  margin: 0;
  padding: 0;
}

.unmeasured-list li {
  background: var(--page-plane);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 2px 8px;
  font-size: 0.85rem;
}

.unmeasured-list code {
  font-family: inherit;
}

/*
 * One chart per row. The charts carry their own 720-unit-wide viewBox, so a
 * two-up layout scales them down and takes every label with it — the axis and
 * value text end up unreadably small. Full width keeps them at their intended
 * size; a second column is only worth it well past the point a report is read.
 */
.chart-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  margin: 16px 0;
}

@media (min-width: 1600px) {
  .chart-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.chart-card {
  background: var(--surface-1);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
  margin: 0;
  overflow-x: auto;
}

.chart-card figcaption {
  font-weight: 600;
  margin-bottom: 8px;
}

/*
 * Fills the card rather than sitting at its intrinsic 720 units with dead space
 * beside it. The viewBox scales everything together, so the bars stay in
 * proportion and the labels stay readable at any card width.
 */
.chart-card svg {
  width: 100%;
  max-width: 100%;
  height: auto;
  display: block;
}

.table-wrap {
  overflow-x: auto;
  margin: 16px 0;
  border: 1px solid var(--border);
  border-radius: 8px;
}

table {
  border-collapse: collapse;
  width: 100%;
  min-width: 720px;
  font-size: 0.9rem;
}

caption {
  text-align: left;
  padding: 8px 12px;
  color: var(--text-secondary);
  font-size: 0.85rem;
  background: var(--surface-1);
}

th,
td {
  text-align: left;
  padding: 8px 12px;
  border-bottom: 1px solid var(--gridline);
  vertical-align: top;
}

thead th {
  background: var(--surface-1);
  color: var(--text-secondary);
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.02em;
}

tbody tr:hover {
  background: var(--page-plane);
}

.cell-muted {
  color: var(--text-muted);
}

.cell-delta {
  color: var(--text-secondary);
  font-size: 0.85rem;
}

@media print {
  body {
    background: #fff;
    color: #000;
  }

  .table-wrap {
    overflow: visible;
  }
}
`;

/* ── Public API ───────────────────────────────────────────────────────────────── */

/**
 * Renders the whole report as one self-contained HTML document: inline `<style>`,
 * inline SVG charts, and the raw `report` embedded as JSON for tooling/agents to
 * read back out. Deterministic — the only timestamp is `report.meta.generatedAt`,
 * already fixed by the time this runs.
 */
export const renderHtml = (report: IReport): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>React Compiler Profiler Report</title>
<style>${STYLES}</style>
</head>
<body>
${renderHeader(report)}
<main>
${renderOverviewSection(report.coverage)}
${renderResultsSection(report.scenarios)}
</main>
${embedReportJson(report)}
</body>
</html>
`;

/**
 * Writes `report.html` into `outDir` and resolves with the absolute path it was
 * written to. Mirrors `writeReport` in `json.ts`: creates `outDir` recursively,
 * overwrites an existing file, resolves a relative `outDir` to absolute.
 */
export const writeHtmlReport = async (report: IReport, outDir: string): Promise<string> => {
  const absoluteOutDir = resolve(outDir);

  await mkdir(absoluteOutDir, { recursive: true });

  const reportPath = resolve(absoluteOutDir, HTML_FILE_NAME);

  await writeFile(reportPath, renderHtml(report), 'utf8');

  return reportPath;
};
