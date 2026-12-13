import { resolve } from 'node:path';

import { cosmiconfig } from 'cosmiconfig';

import { validateConfig } from './helpers/validate.ts';

import type {
  IConfigFile,
  ICooldown,
  IProfileOptions,
  IProfilerConfig,
  IResolvedConfig,
  IThresholds,
  IValidationError,
  TAggregate,
  TBundler,
} from './types.ts';

const MODULE_NAME = 'profiler';

/** Config file names looked up (in order) at the project root. */
export const DEFAULT_CONFIG_FILES = [
  'profiler.config.ts',
  'profiler.config.js',
  'profiler.config.mjs',
  'profiler.config.cjs',
];

/** Repetitions per build when the config and CLI don't say otherwise. */
export const DEFAULT_RUNS = 3;

/** Aggregation strategy when the config and CLI don't say otherwise. */
export const DEFAULT_AGGREGATE: TAggregate = 'median';

/** Flagging thresholds applied when the config doesn't override them. */
export const DEFAULT_THRESHOLDS: IThresholds = {
  renderCountDeltaPct: 5,
  paintTimeDeltaMs: 50,
};

/** Settle times applied when the config doesn't override them. */
export const DEFAULT_COOLDOWN: ICooldown = {
  betweenScenariosMs: 1000,
  betweenComparisonRunsMs: 5000,
};

/** Report output directory when the config and CLI don't say otherwise. */
export const DEFAULT_OUT_DIR = '.react-compiler-profiler';

/** Bundler used when the config doesn't say otherwise. */
export const DEFAULT_BUNDLER: TBundler = 'vite';

const createExplorer = () =>
  cosmiconfig(MODULE_NAME, {
    searchStrategy: 'project',
    searchPlaces: DEFAULT_CONFIG_FILES,
  });

/**
 * Formats every {@link IValidationError} as one path-prefixed line, e.g.
 * `scenarios[1].steps[0].selector is required for action "click"`.
 */
const formatErrors = (errors: IValidationError[]): string =>
  errors.map(({ path, message }) => (path ? `${path} ${message}` : message)).join('\n');

/**
 * Discovers `profiler.config.*` from the project root via cosmiconfig
 * (`searchStrategy: 'project'`, cosmiconfig name `'profiler'`) **without
 * validating it**. Separate from {@link loadConfig} because the stats-consent
 * prompt runs before a config is known to be good and must not fail a run over
 * an unrelated schema error — it only needs the path and the `stats` key.
 */
export const findConfig = async (): Promise<IConfigFile | undefined> => {
  const result = await createExplorer().search();

  return result
    ? { filepath: result.filepath, config: (result.config ?? {}) as IProfilerConfig }
    : undefined;
};

/**
 * Discovers and loads `profiler.config.*` from the project root, validates it,
 * and returns the default export. Throws when no config is found, or when
 * validation produced errors (message lists every error, one per line,
 * path-prefixed).
 */
export const loadConfig = async (): Promise<IProfilerConfig> => {
  const found = await findConfig();

  if (!found) {
    throw new Error(
      `No profiler config found. Create one of: ${DEFAULT_CONFIG_FILES.join(', ')} in ` +
        `${process.cwd()}.`
    );
  }

  const errors = validateConfig(found.config);

  if (errors.length > 0) {
    throw new Error(`Invalid profiler config "${found.filepath}":\n${formatErrors(errors)}`);
  }

  return found.config;
};

/** Merges the optional `thresholds` field over {@link DEFAULT_THRESHOLDS}, field by field. */
const resolveThresholds = (thresholds: IProfilerConfig['thresholds']): IThresholds => ({
  ...DEFAULT_THRESHOLDS,
  ...thresholds,
});

/** Merges the optional `cooldown` field over {@link DEFAULT_COOLDOWN}, field by field. */
const resolveCooldown = (cooldown: IProfilerConfig['cooldown']): ICooldown => ({
  ...DEFAULT_COOLDOWN,
  ...cooldown,
});

/**
 * Applies defaults, then CLI overrides. Precedence: CLI options > config > defaults.
 * `root` and `outDir` come back absolute — `outDir` resolved against `root`, so a
 * relative report path means "next to the app under test", not "next to the shell".
 */
export const resolveConfig = (
  config: IProfilerConfig,
  options: IProfileOptions = {}
): IResolvedConfig => {
  const root = resolve(config.root ?? process.cwd());

  return {
    scenarios: config.scenarios,
    thresholds: resolveThresholds(config.thresholds),
    cooldown: resolveCooldown(config.cooldown),
    runs: options.runs ?? config.runs ?? DEFAULT_RUNS,
    aggregate: options.aggregate ?? config.aggregate ?? DEFAULT_AGGREGATE,
    outDir: resolve(root, options.out ?? config.outDir ?? DEFAULT_OUT_DIR),
    root,
    bundler: config.bundler ?? DEFAULT_BUNDLER,
  };
};
