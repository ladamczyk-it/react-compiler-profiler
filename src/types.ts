/* ── Scenario steps ──────────────────────────────────────────────────────── */

/** The five supported step actions. Each maps to a single literal Playwright call. */
export type TStepAction = 'goto' | 'click' | 'fill' | 'select' | 'wait';

/** Navigates to `url`, resolved against the served build's base URL. */
export interface IGotoStep {
  action: 'goto';
  /** Path or absolute URL; relative paths resolve against the served base URL. */
  url: string;
}

/** Maps to `page.click(selector)`. */
export interface IClickStep {
  action: 'click';
  selector: string;
}

/** Maps to `page.fill(selector, value)`. */
export interface IFillStep {
  action: 'fill';
  selector: string;
  value: string;
}

/** Maps to `page.selectOption(selector, value)`. */
export interface ISelectStep {
  action: 'select';
  selector: string;
  value: string;
}

/**
 * Maps to `page.waitForSelector(selector)`, or to `page.waitForLoadState()` when
 * `selector` is omitted.
 */
export interface IWaitStep {
  action: 'wait';
  selector?: string;
}

/** A single scenario step — discriminated on {@link TStepAction}. */
export type TStep = IGotoStep | IClickStep | IFillStep | ISelectStep | IWaitStep;

/* ── User-authored config ────────────────────────────────────────────────── */

/** One user flow, replayed identically against both builds. */
export interface IScenario {
  /** Unique, human-readable identifier; used as the report key. */
  name: string;
  /** Route the scenario starts at, relative to the served build's base URL. */
  route: string;
  /** Steps executed in order after the initial navigation to `route`. */
  steps: TStep[];
  /** Settle time after the last step, before metrics are captured. */
  delayAfterMs?: number;
}

/** Deltas at or beyond these values flag a scenario as a meaningful change. */
export interface IThresholds {
  /** Render-count change, as a percentage of the compiler-off baseline. */
  renderCountDeltaPct: number;
  /** Paint-timing change, in milliseconds. */
  paintTimeDeltaMs: number;
}

/** Pauses that let the machine settle, so the two builds face comparable conditions. */
export interface ICooldown {
  /** Pause between scenarios within a single run. */
  betweenScenariosMs: number;
  /** Pause between the compiler-off and compiler-on comparison runs. */
  betweenComparisonRunsMs: number;
}

/** How per-run metrics are collapsed into one number per scenario. */
export type TAggregate = 'mean' | 'median' | 'trimmed';

/** Supported app bundlers the profiler can build and serve. */
export type TBundler = 'vite' | 'docusaurus' | 'react-router';

/**
 * The shape a `profiler.config.{ts,js,mjs,cjs}` file default-exports. Everything
 * except `scenarios` is optional and falls back to the documented defaults; the
 * resolved form is {@link IResolvedConfig}.
 */
export interface IProfilerConfig {
  /** The flows to profile. At least one is required. */
  scenarios: IScenario[];
  /** Flagging thresholds; merged over the defaults. */
  thresholds?: Partial<IThresholds>;
  /** Settle times; merged over the defaults. */
  cooldown?: Partial<ICooldown>;
  /** Repetitions per build, averaged per `aggregate`. Overridden by `--runs`. */
  runs?: number;
  /** How repetitions are collapsed. Overridden by `--aggregate`. */
  aggregate?: TAggregate;
  /** Where `report.json` and `report.html` are written. Overridden by `--out`. */
  outDir?: string;
  /** App bundler to drive (`'vite'` or `'docusaurus'`). Defaults to `'vite'`. */
  bundler?: TBundler;
  /** App root directory, if not the cwd. */
  root?: string;
  /**
   * Consent for anonymous usage stats. `undefined` means "not asked yet" — the
   * CLI asks once on an interactive run and records the answer here; the API
   * never asks, so an unset value there means no.
   */
  stats?: boolean;
}

/** A discovered config file: where it lives, and what it default-exported. */
export interface IConfigFile {
  filepath: string;
  config: IProfilerConfig;
}

/**
 * Which entry point a run came from. Only used to label anonymous usage stats,
 * so CLI runs and programmatic {@link IProfileOptions} calls are counted apart.
 */
export type TStatsSource = 'cli' | 'api';

/** A {@link IProfilerConfig} with every default applied and CLI overrides merged in. */
export interface IResolvedConfig {
  scenarios: IScenario[];
  thresholds: IThresholds;
  cooldown: ICooldown;
  runs: number;
  aggregate: TAggregate;
  outDir: string;
  root: string;
  bundler: TBundler;
}

/** A single problem found while validating a user config. */
export interface IValidationError {
  /** Dotted path to the offending value, e.g. `scenarios[1].steps[0].selector`. */
  path: string;
  /** Human-readable explanation of what was expected. */
  message: string;
}

/* ── Measurement ─────────────────────────────────────────────────────────── */

/** Which of the two builds a measurement came from. */
export type TBuildVariant = 'compilerOff' | 'compilerOn';

/** Page-level metrics captured for one scenario, in one run, against one build. */
export interface IMetrics {
  /** Total React renders observed across the scenario. */
  renderCount: number;
  /** Paint timing (first contentful paint), in milliseconds. */
  paintTimeMs: number;
  /** Load timing (load event end), in milliseconds. */
  loadTimeMs: number;
}

/**
 * Raw, unaggregated output for one scenario against one build. A scenario that
 * failed carries `error` and an empty (or short) `runs` array — one broken
 * selector must not sink the whole profiling run.
 */
export interface IScenarioMeasurement {
  /** Matches {@link IScenario.name}. */
  name: string;
  /** One entry per repetition; length is `runs` unless the scenario failed. */
  runs: IMetrics[];
  /**
   * Names of the components this scenario rendered, unioned across its runs.
   * Feeds scenario coverage — not per-component timing, which stays out of v1
   * per D4.
   */
  components: string[];
  /** Present when the scenario could not be completed. */
  error?: string;
}

/** Everything measured against one build variant. */
export interface IBuildMeasurement {
  variant: TBuildVariant;
  /** Base URL the build was served on; recorded for debugging. */
  baseUrl: string;
  scenarios: IScenarioMeasurement[];
}

/* ── Building & serving ──────────────────────────────────────────────────── */

/** One completed build pass and where it landed on disk. */
export interface IBuildOutput {
  variant: TBuildVariant;
  /** Absolute path to the directory this pass was built into. */
  outDir: string;
}

/** Both halves of the comparison, built and ready to serve. */
export interface IBuildOutputs {
  compilerOff: IBuildOutput;
  compilerOn: IBuildOutput;
}

/** A running static server over one built directory. */
export interface IStaticServer {
  /** Origin the build is reachable at, no trailing slash — e.g. `http://127.0.0.1:41283`. */
  baseUrl: string;
  /** Stops the server and frees the port. Safe to call more than once. */
  close: () => Promise<void>;
}

/* ── Diffing & reporting ─────────────────────────────────────────────────── */

/**
 * Compiler-on minus compiler-off. **Negative values are improvements** — fewer
 * renders, less time.
 */
export interface IDelta {
  /** Absolute change in render count. */
  renderCount: number;
  /** Render-count change as a percentage of the compiler-off baseline. */
  renderCountPct: number;
  /** Change in paint timing, in milliseconds. */
  paintTimeMs: number;
  /** Change in load timing, in milliseconds. */
  loadTimeMs: number;
}

/** The aggregated verdict for one scenario. */
export interface IScenarioResult {
  name: string;
  /** Aggregated baseline metrics; absent when the scenario failed on that build. */
  compilerOff?: IMetrics;
  /** Aggregated compiler-enabled metrics; absent when the scenario failed. */
  compilerOn?: IMetrics;
  /** Absent when either side is missing. */
  delta?: IDelta;
  /** Whether any delta met or exceeded its threshold. */
  flagged: boolean;
  /** Present when the scenario failed on either build; `delta` is then absent. */
  error?: string;
}

/** Which components the scenarios actually exercised — a scenario-coverage gap report. */
export interface ICoverage {
  totalComponents: number;
  measuredComponents: number;
  /** Components present in the app that no scenario ever rendered. */
  unmeasuredComponents: string[];
}

/** Provenance for a report — what produced these numbers. */
export interface IReportMeta {
  /** Repetitions per build. */
  runs: number;
  /** How those repetitions were collapsed. */
  aggregate: TAggregate;
  /** ISO-8601 timestamp. */
  generatedAt: string;
}

/** The `report.json` document — the source of truth, consumed by tooling and the HTML report. */
export interface IReport {
  meta: IReportMeta;
  scenarios: IScenarioResult[];
  coverage: ICoverage;
}

/* ── Entry points ────────────────────────────────────────────────────────── */

/** Options accepted by `profile()`, mirrored one-to-one by the CLI flags. */
export interface IProfileOptions {
  /** Repetitions per build; overrides the config. */
  runs?: number;
  /** Aggregation strategy; overrides the config. */
  aggregate?: TAggregate;
  /** Report output directory; overrides the config. */
  out?: string;
  /** Presentation-only flag consumed by the CLI and `format`; ignored by `profile`. */
  json?: boolean;
}

/**
 * Structured result returned by `profile()` — no printing, no `process.exit`.
 * Rendering is {@link format}'s job; exiting is the CLI's.
 */
export interface IProfileResult {
  /** True when no scenario was flagged and none failed. */
  passed: boolean;
  /** The report that was written to disk. */
  report: IReport;
  /** Directory the reports were written to. */
  outDir: string;
  /**
   * Advisory notes about measurement quality — e.g. scenarios whose run-to-run
   * variance makes their verdict unreliable. **Never affects `passed` or the exit
   * code**, and deliberately kept off `report.json`: a noisy machine is a fact
   * about the run, not a finding about the compiler. Empty when nothing is amiss.
   */
  warnings: string[];
}
