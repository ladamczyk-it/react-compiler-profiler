import c from 'picocolors';

import type { IProfileResult, IScenarioResult } from './types.ts';

/** Cap on how many unmeasured component names are printed before collapsing to a count. */
const MAX_UNMEASURED_LISTED = 10;

/** Renders a numeric delta with an explicit sign, e.g. `-28.5` or `+12`. */
const signed = (value: number, digits: number): string => {
  const magnitude = Math.abs(value).toFixed(digits);

  return value < 0 ? `-${magnitude}` : `+${magnitude}`;
};

/**
 * Renders one {@link IScenarioResult} as a single colorized line: a failure,
 * a delta (colored by whether it flags an improvement or a regression), or —
 * for a scenario with no comparable data — a dim placeholder.
 */
const formatScenarioLine = (scenario: IScenarioResult): string => {
  if (scenario.error) {
    return c.red(`✖ ${scenario.name} — ${scenario.error}`);
  }

  if (!scenario.delta) {
    return c.gray(`· ${scenario.name} — no comparable data`);
  }

  const renderPct = `${signed(scenario.delta.renderCountPct, 1)}%`;
  const paintMs = `${signed(scenario.delta.paintTimeMs, 0)}ms`;
  const line = `${scenario.name}: renders ${renderPct}, paint ${paintMs}`;

  if (!scenario.flagged) {
    return c.gray(`· ${line}`);
  }

  // Both metrics moving the wrong way (or staying flat) is a regression; any
  // mix is treated as a regression too, since a worsened metric still matters.
  const isImprovement = scenario.delta.renderCountPct <= 0 && scenario.delta.paintTimeMs <= 0;

  return isImprovement ? c.green(`✔ ${line}`) : c.red(`✖ ${line}`);
};

/**
 * Renders an {@link IProfileResult} into a console-ready string. With `json`,
 * emits the machine-readable report (for AI/tooling consumption); otherwise a
 * colorized human summary of per-scenario deltas, coverage, and the verdict.
 */
export const format = (result: IProfileResult, json = false): string => {
  if (json) {
    return `${JSON.stringify(result.report, null, 2)}\n`;
  }

  let output = '\n';

  result.report.scenarios.forEach((scenario) => {
    output += `${formatScenarioLine(scenario)}\n`;
  });

  const { coverage } = result.report;

  output += `\nCoverage: ${coverage.measuredComponents}/${coverage.totalComponents} components measured.\n`;

  if (coverage.unmeasuredComponents.length > 0) {
    const listed = coverage.unmeasuredComponents.slice(0, MAX_UNMEASURED_LISTED);
    const remaining = coverage.unmeasuredComponents.length - listed.length;
    const suffix = remaining > 0 ? `, …and ${remaining} more` : '';

    output += c.gray(`  unmeasured: ${listed.join(', ')}${suffix}\n`);
  }

  // Advisory only, and printed between the coverage line and the verdict so it
  // reads as context for the numbers above — never as part of the pass/fail below.
  if (result.warnings.length > 0) {
    output += '\n';
    result.warnings.forEach((warning) => {
      output += c.yellow(`⚠ ${warning}\n`);
    });
  }

  const flaggedCount = result.report.scenarios.filter((scenario) => scenario.flagged).length;
  const failedCount = result.report.scenarios.filter((scenario) => scenario.error).length;
  // A run can fail without flagging anything, so failures get their own count —
  // otherwise an all-errors run reports "0 scenario(s) flagged" and reads as a pass.
  const counts = [`${flaggedCount} scenario(s) flagged`];

  if (failedCount > 0) {
    counts.push(`${failedCount} failed`);
  }

  const summary = `${counts.join(', ')}.\n`;

  output += result.passed ? c.green(`\n${summary}`) : c.red(`\n${summary}`);

  return output;
};
