import { describe, expect, it } from 'vitest';

import { renderBarChart } from './svg.ts';

import type { IChartOptions, IChartRow } from './svg.ts';

/** Options shared by most cases — one canonical chart identity to assert against. */
const options: IChartOptions = {
  title: 'Render count delta',
  positiveLabel: 'more renders',
  negativeLabel: 'fewer renders',
};

/** Pulls every numeric `x="…"` attribute value out of `<rect>` tags, in document order. */
const rectXs = (svg: string): number[] =>
  [...svg.matchAll(/<rect\b[^>]*\bx="(-?[\d.]+)"/g)].map((match) => Number(match[1]));

/** Pulls every numeric `width="…"` attribute value out of `<rect>` tags. */
const rectWidths = (svg: string): number[] =>
  [...svg.matchAll(/<rect\b[^>]*\bwidth="([\d.]+)"/g)].map((match) => Number(match[1]));

/**
 * Asserts no arithmetic went wrong on the way into the markup. These three
 * strings are what a division by zero or an undefined coordinate looks like
 * once it has been interpolated into an attribute.
 */
const expectNoBrokenNumbers = (svg: string): void => {
  expect(svg).not.toMatch(/NaN/);
  expect(svg).not.toMatch(/undefined/);
  expect(svg).not.toMatch(/Infinity/);
};

describe('renderBarChart', () => {
  it('sorts rows by gain — most improved (most negative) first', () => {
    const rows: IChartRow[] = [
      { label: 'regressed', value: 40, display: '+40%' },
      { label: 'improved', value: -60, display: '-60%' },
      { label: 'flat', value: 0, display: '0%' },
    ];

    const svg = renderBarChart(rows, options);
    const improvedIndex = svg.indexOf('improved');
    const flatIndex = svg.indexOf('flat');
    const regressedIndex = svg.indexOf('regressed');

    expect(improvedIndex).toBeGreaterThan(-1);
    expect(improvedIndex).toBeLessThan(flatIndex);
    expect(flatIndex).toBeLessThan(regressedIndex);
  });

  it('draws a negative bar left of the axis and a positive bar right of it', () => {
    const rows: IChartRow[] = [
      { label: 'improved', value: -50, display: '-50%' },
      { label: 'regressed', value: 50, display: '+50%' },
    ];

    const svg = renderBarChart(rows, options);
    const axisXStr = /<line[^>]*\bx1="(-?[\d.]+)"/.exec(svg)?.[1];
    const axisX = Number(axisXStr);
    const xs = rectXs(svg);

    expect(axisXStr).toBeDefined();
    expect(xs).toHaveLength(2);

    const [negativeX, positiveX] = xs as [number, number];

    // The negative bar's rect starts to the left of the axis; the positive
    // bar's rect starts exactly at the axis and grows rightward.
    expect(negativeX).toBeLessThan(axisX);
    expect(positiveX).toBe(axisX);
    expect(negativeX).toBeLessThan(positiveX);
  });

  it('scales the widest bar to fill the available width with no NaN/undefined/Infinity', () => {
    const rows: IChartRow[] = [
      { label: 'biggest improvement', value: -100, display: '-100%' },
      { label: 'small regression', value: 5, display: '+5%' },
    ];

    const svg = renderBarChart(rows, options);
    const widths = rectWidths(svg);

    expectNoBrokenNumbers(svg);
    expect(widths.length).toBe(2);
    expect(Math.max(...widths)).toBeGreaterThan(0);
  });

  it('renders all-zero rows sanely, with zero-width bars and no NaN/undefined/Infinity', () => {
    const rows: IChartRow[] = [
      { label: 'a', value: 0, display: '0%' },
      { label: 'b', value: 0, display: '0%' },
    ];

    const svg = renderBarChart(rows, options);

    expectNoBrokenNumbers(svg);
    expect(rectWidths(svg)).toStrictEqual([0, 0]);
  });

  it('renders a single row without NaN/undefined/Infinity', () => {
    const rows: IChartRow[] = [{ label: 'only', value: -12.3, display: '-12.3%' }];

    const svg = renderBarChart(rows, options);

    expectNoBrokenNumbers(svg);
    expect(svg).toContain('only');
  });

  it('renders empty rows as a valid, non-throwing svg with an empty-state message', () => {
    expect(() => renderBarChart([], options)).not.toThrow();

    const svg = renderBarChart([], options);

    expectNoBrokenNumbers(svg);
    expect(svg.length).toBeGreaterThan(0);
    expect(svg).toMatch(/^<svg\b/);
    expect(svg).toContain('No scenario data to display.');
  });

  it('escapes HTML-significant characters in row labels', () => {
    const rows: IChartRow[] = [
      { label: `<script>alert("x")</script> & 'quotes'`, value: -10, display: '-10%' },
    ];

    const svg = renderBarChart(rows, options);

    expect(svg).not.toContain('<script');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).toContain('&amp;');
    expect(svg).toContain('&#39;quotes&#39;');
    expect(svg).toContain('&quot;x&quot;');
  });

  it('escapes HTML-significant characters in title and legend labels', () => {
    const svg = renderBarChart([{ label: 'row', value: -1, display: '-1%' }], {
      title: `<b>title</b> & "quoted"`,
      positiveLabel: `more <renders>`,
      negativeLabel: `fewer & 'renders'`,
    });

    expect(svg).not.toContain('<b>title</b>');
    expect(svg).not.toContain('<renders>');
    expect(svg).toContain('&lt;b&gt;title&lt;/b&gt;');
    expect(svg).toContain('more &lt;renders&gt;');
    expect(svg).toContain('fewer &amp; &#39;renders&#39;');
  });

  it('includes the required accessibility elements', () => {
    const rows: IChartRow[] = [{ label: 'row', value: -1, display: '-1%' }];
    const svg = renderBarChart(rows, options);

    expect(svg).toContain('role="img"');
    expect(svg).toMatch(/<title>[^<]+<\/title>/);
    expect(svg).toMatch(/<desc>[^<]+<\/desc>/);
    // Per-bar title, nested inside the rect.
    expect(svg).toMatch(/<rect[^>]*><title>row: -1%<\/title><\/rect>/);
    // Legend line names both directions.
    expect(svg).toContain('fewer renders (left)');
    expect(svg).toContain('more renders (right)');
  });

  it('never emits a script tag or a remote URL', () => {
    const rows: IChartRow[] = [{ label: 'row', value: -1, display: '-1%' }];
    const svg = renderBarChart(rows, options);

    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('http://');
    expect(svg).not.toContain('https://');
  });

  it('is deterministic — identical input yields an identical string', () => {
    const rows: IChartRow[] = [
      { label: 'a', value: -10, display: '-10%' },
      { label: 'b', value: 20, display: '+20%' },
    ];

    expect(renderBarChart(rows, options)).toBe(renderBarChart(rows, options));
  });

  it('truncates an over-long label but keeps the full name in the bar’s title', () => {
    const label = 'a-really-long-scenario-name-that-would-overflow-the-label-column';
    const svg = renderBarChart([{ label, value: -10, display: '-10%' }], options);

    expect(svg).toContain('…');
    // The visible label is shortened; the accessible one is not.
    expect(svg).toContain(`<title>${label}: -10%</title>`);
    expect(svg).not.toContain(`fill="currentColor">${label}<`);
  });

  it('does not mutate the input row order', () => {
    const rows: IChartRow[] = [
      { label: 'regressed', value: 40, display: '+40%' },
      { label: 'improved', value: -60, display: '-60%' },
    ];
    const copy = [...rows];

    renderBarChart(rows, options);

    expect(rows).toStrictEqual(copy);
  });
});
