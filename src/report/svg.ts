/**
 * Hand-rolled inline SVG bar charts for the HTML report — no chart library, per
 * decision D3. {@link renderBarChart} draws a diverging horizontal bar chart:
 * negative values (improvements, per {@link IDelta}'s "negative means
 * improvement" convention) extend left of a centre zero-axis, positive values
 * (regressions) extend right. The output is a self-contained, inert `<svg>`
 * fragment — no `<script>`, no external references, no `xmlns` URI (it is meant
 * to be embedded inline in an HTML document, which namespaces it automatically;
 * emitting one would put a literal `http://` in the output) — safe for a report
 * that opens from `file://` and makes zero network requests.
 */

/** One plotted row: a label and the signed value it plots. */
export interface IChartRow {
  label: string;
  value: number;
  /** Rendered into the bar's accessible description, e.g. "-28.5%". */
  display: string;
}

/** Presentation options for {@link renderBarChart}. */
export interface IChartOptions {
  /** Accessible name for the whole chart. */
  title: string;
  /** What a positive value means, for the axis legend, e.g. "more renders". */
  positiveLabel: string;
  /** What a negative value means, e.g. "fewer renders". */
  negativeLabel: string;
}

/** Which side of the zero-axis a row's bar is drawn on. */
type TBarSide = 'negative' | 'positive';

/* ── Layout constants (all in SVG user units) ────────────────────────────── */

/** Total chart width; fixed so output is deterministic and scales via `viewBox`. */
const WIDTH = 720;
/** Outer horizontal padding. */
const MARGIN_X = 16;
/** Width reserved on the left for row labels. */
const LABEL_WIDTH = 160;
/** Space reserved beyond the longest bar for its value label, on each side. */
const VALUE_GUTTER = 64;
/** Vertical space each row occupies, bar plus air. */
const ROW_HEIGHT = 28;
/** Bar thickness — capped well under the 24px mark-spec ceiling. */
const BAR_HEIGHT = 18;
/** Corner radius applied to every bar. */
const BAR_CORNER_RADIUS = 4;
/** Y position where the first row starts, below the legend line. */
const CHART_TOP = 44;
/** Bottom padding below the last row. */
const CHART_BOTTOM_PADDING = 16;
/** Y position of the legend text line. */
const LEGEND_Y = 20;
/** Height used for the empty-state chart. */
const EMPTY_STATE_HEIGHT = 96;
/** Generic sans stack — no external/embedded fonts, per the self-contained requirement. */
const FONT_STACK = `system-ui, -apple-system, 'Segoe UI', sans-serif`;

/** XML entities that must be escaped wherever user-authored text lands in markup. */
const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escapes `&`, `<`, `>`, `"` and `'`. Mandatory for every user-authored string
 * interpolated into the SVG — row labels come straight from `profiler.config`
 * scenario names and land in an HTML document.
 */
const escapeXml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => XML_ESCAPES[char] ?? char);

/** Rounds to 2 decimal places, keeping emitted coordinates short and deterministic. */
const round = (value: number): number => Math.round(value * 100) / 100;

/**
 * Longest label drawn in the label column. Scenario names are user-authored and
 * can be far longer than {@link LABEL_WIDTH} fits; left alone they overflow the
 * viewBox and get clipped mid-word. The bar's `<title>` always carries the full,
 * untruncated name, so nothing is actually lost.
 */
const MAX_LABEL_CHARS = 24;

/** Shortens an over-long label, keeping the ellipsis inside the budget. */
const truncateLabel = (label: string): string =>
  label.length > MAX_LABEL_CHARS ? `${label.slice(0, MAX_LABEL_CHARS - 1)}…` : label;

/**
 * Renders one row: its label, its bar (an SVG `<rect>` so bar side is a plain
 * `x` comparison against the axis), and its value at the tip. The bar carries
 * its own `<title>` naming the row and its value.
 */
const renderRow = (
  row: IChartRow,
  index: number,
  axisX: number,
  halfBarMax: number,
  maxAbs: number,
  plotLeft: number
): string => {
  const rowTop = CHART_TOP + index * ROW_HEIGHT;
  const barY = round(rowTop + (ROW_HEIGHT - BAR_HEIGHT) / 2);
  const textY = round(rowTop + ROW_HEIGHT / 2);
  const side: TBarSide = row.value < 0 ? 'negative' : 'positive';
  // maxAbs is 0 only when every row is 0 — guarded here so the ratio is never 0/0.
  const length = maxAbs > 0 ? (Math.abs(row.value) / maxAbs) * halfBarMax : 0;
  const barX = round(side === 'negative' ? axisX - length : axisX);
  const barWidth = round(length);
  const cornerRadius = round(Math.min(BAR_CORNER_RADIUS, length / 2, BAR_HEIGHT / 2));
  const fill =
    side === 'negative' ? 'var(--chart-negative, #2a6bab)' : 'var(--chart-positive, #b4342c)';
  // Truncated before escaping — slicing escaped text could cut an entity in half.
  const visibleLabel = escapeXml(truncateLabel(row.label));
  const label = escapeXml(row.label);
  const display = escapeXml(row.display);
  const labelX = round(plotLeft - 8);
  const valueX = round(side === 'negative' ? barX - 6 : barX + barWidth + 6);
  const valueAnchor = side === 'negative' ? 'end' : 'start';

  return [
    `<text x="${labelX}" y="${textY}" text-anchor="end" dominant-baseline="middle" font-size="12" fill="currentColor">${visibleLabel}</text>`,
    `<rect x="${barX}" y="${barY}" width="${barWidth}" height="${BAR_HEIGHT}" rx="${cornerRadius}" fill="${fill}"><title>${label}: ${display}</title></rect>`,
    `<text x="${valueX}" y="${textY}" text-anchor="${valueAnchor}" dominant-baseline="middle" font-size="12" fill="currentColor">${display}</text>`,
  ].join('');
};

/**
 * Renders a diverging horizontal bar chart as a standalone `<svg>` string, for
 * embedding directly into a report page. Rows are sorted inside this function
 * (most-improved, i.e. most negative, first) — callers may pass them in any
 * order. Bar fills come from `--chart-negative` / `--chart-positive` custom
 * properties (with fallbacks), so the embedding page can theme light and dark
 * without editing this module; text and the axis use `currentColor`. An empty
 * `rows` array still renders a valid, accessible `<svg>` with an empty-state
 * message.
 */
export const renderBarChart = (rows: IChartRow[], options: IChartOptions): string => {
  const title = escapeXml(options.title);
  const negativeLabel = escapeXml(options.negativeLabel);
  const positiveLabel = escapeXml(options.positiveLabel);
  const legend = `<text x="${MARGIN_X}" y="${LEGEND_Y}" font-size="12" fill="currentColor">${negativeLabel} (left) · ${positiveLabel} (right)</text>`;

  if (rows.length === 0) {
    const desc = `Diverging bar chart with no rows to plot. Left would mean ${negativeLabel}; right would mean ${positiveLabel}.`;

    return [
      `<svg role="img" viewBox="0 0 ${WIDTH} ${EMPTY_STATE_HEIGHT}" width="${WIDTH}" height="${EMPTY_STATE_HEIGHT}" font-family="${FONT_STACK}">`,
      `<title>${title}</title>`,
      `<desc>${desc}</desc>`,
      legend,
      `<text x="${WIDTH / 2}" y="${EMPTY_STATE_HEIGHT / 2 + 10}" font-size="13" fill="currentColor" text-anchor="middle">No scenario data to display.</text>`,
      `</svg>`,
    ].join('');
  }

  const sortedRows = [...rows].sort((a, b) => a.value - b.value);
  const plotLeft = MARGIN_X + LABEL_WIDTH;
  const plotRight = WIDTH - MARGIN_X;
  const plotWidth = plotRight - plotLeft;
  const axisX = round(plotLeft + plotWidth / 2);
  const halfBarMax = Math.max(plotWidth / 2 - VALUE_GUTTER, 0);
  const maxAbs = Math.max(...sortedRows.map((row) => Math.abs(row.value)), 0);
  const chartHeight = CHART_TOP + sortedRows.length * ROW_HEIGHT + CHART_BOTTOM_PADDING;
  const axisBottom = round(CHART_TOP + sortedRows.length * ROW_HEIGHT);
  const desc = `Diverging bar chart. Bars extending left mean ${negativeLabel}; bars extending right mean ${positiveLabel}. ${sortedRows.length} row(s), sorted by most improved first.`;
  const rowMarkup = sortedRows
    .map((row, index) => renderRow(row, index, axisX, halfBarMax, maxAbs, plotLeft))
    .join('');

  return [
    `<svg role="img" viewBox="0 0 ${WIDTH} ${chartHeight}" width="${WIDTH}" height="${chartHeight}" font-family="${FONT_STACK}">`,
    `<title>${title}</title>`,
    `<desc>${desc}</desc>`,
    legend,
    `<line x1="${axisX}" y1="${round(CHART_TOP)}" x2="${axisX}" y2="${axisBottom}" stroke="currentColor" stroke-width="1" stroke-opacity="0.35" />`,
    rowMarkup,
    `</svg>`,
  ].join('');
};
