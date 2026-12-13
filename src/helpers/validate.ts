import type { IValidationError } from '../types.ts';

/** The only step actions {@link validateConfig} accepts. */
const ACTIONS = ['goto', 'click', 'fill', 'select', 'wait'] as const;

/** The only aggregation strategies {@link validateConfig} accepts. */
const AGGREGATES = ['mean', 'median', 'trimmed'] as const;

/** The only bundlers {@link validateConfig} accepts. */
const BUNDLERS = ['vite', 'docusaurus', 'react-router'] as const;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

const isFiniteNonNegativeNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

/** Builds one {@link IValidationError} — kept as a helper purely to cut noise below. */
const issue = (path: string, message: string): IValidationError => ({ path, message });

/**
 * Validates a single scenario step against the shape its `action` requires,
 * pushing every problem found onto `errors`.
 */
const validateStep = (step: unknown, path: string, errors: IValidationError[]): void => {
  if (!isPlainObject(step)) {
    errors.push(issue(path, 'must be an object'));

    return;
  }

  const { action } = step;

  if (!isNonEmptyString(action) || !(ACTIONS as readonly string[]).includes(action)) {
    errors.push(issue(`${path}.action`, `must be one of: ${ACTIONS.join(', ')}`));

    return;
  }

  if (action === 'goto' && !isNonEmptyString(step.url)) {
    errors.push(issue(`${path}.url`, 'is required for action "goto"'));
  }

  if (action === 'click' && !isNonEmptyString(step.selector)) {
    errors.push(issue(`${path}.selector`, 'is required for action "click"'));
  }

  if (action === 'fill' || action === 'select') {
    if (!isNonEmptyString(step.selector)) {
      errors.push(issue(`${path}.selector`, `is required for action "${action}"`));
    }

    if (typeof step.value !== 'string') {
      errors.push(issue(`${path}.value`, `is required for action "${action}"`));
    }
  }

  if (action === 'wait' && step.selector !== undefined && !isNonEmptyString(step.selector)) {
    errors.push(issue(`${path}.selector`, 'must be a non-empty string when present'));
  }
};

/**
 * Validates one scenario — `name` (unique across the config), `route`, `steps`,
 * and the optional `delayAfterMs` — pushing every problem found onto `errors`.
 */
const validateScenario = (
  scenario: unknown,
  path: string,
  errors: IValidationError[],
  seenNames: Set<string>
): void => {
  if (!isPlainObject(scenario)) {
    errors.push(issue(path, 'must be an object'));

    return;
  }

  if (!isNonEmptyString(scenario.name)) {
    errors.push(issue(`${path}.name`, 'is required and must be a non-empty string'));
  } else if (seenNames.has(scenario.name)) {
    errors.push(issue(`${path}.name`, `duplicates another scenario's name "${scenario.name}"`));
  } else {
    seenNames.add(scenario.name);
  }

  if (!isNonEmptyString(scenario.route)) {
    errors.push(issue(`${path}.route`, 'is required and must be a non-empty string'));
  }

  if (!Array.isArray(scenario.steps)) {
    errors.push(issue(`${path}.steps`, 'is required and must be an array'));
  } else {
    scenario.steps.forEach((step, index) => validateStep(step, `${path}.steps[${index}]`, errors));
  }

  if (scenario.delayAfterMs !== undefined && !isFiniteNonNegativeNumber(scenario.delayAfterMs)) {
    errors.push(issue(`${path}.delayAfterMs`, 'must be a non-negative finite number'));
  }
};

/** Validates the required `scenarios` array, pushing every problem found onto `errors`. */
const validateScenarios = (scenarios: unknown, errors: IValidationError[]): void => {
  if (!Array.isArray(scenarios) || scenarios.length === 0) {
    errors.push(issue('scenarios', 'is required and must be a non-empty array'));

    return;
  }

  const seenNames = new Set<string>();

  scenarios.forEach((scenario, index) =>
    validateScenario(scenario, `scenarios[${index}]`, errors, seenNames)
  );
};

/** Validates the optional `thresholds` object, pushing every problem found onto `errors`. */
const validateThresholds = (thresholds: unknown, errors: IValidationError[]): void => {
  if (thresholds === undefined) {
    return;
  }

  if (!isPlainObject(thresholds)) {
    errors.push(issue('thresholds', 'must be an object'));

    return;
  }

  if (
    thresholds.renderCountDeltaPct !== undefined &&
    !isFiniteNonNegativeNumber(thresholds.renderCountDeltaPct)
  ) {
    errors.push(issue('thresholds.renderCountDeltaPct', 'must be a non-negative finite number'));
  }

  if (
    thresholds.paintTimeDeltaMs !== undefined &&
    !isFiniteNonNegativeNumber(thresholds.paintTimeDeltaMs)
  ) {
    errors.push(issue('thresholds.paintTimeDeltaMs', 'must be a non-negative finite number'));
  }
};

/** Validates the optional `cooldown` object, pushing every problem found onto `errors`. */
const validateCooldown = (cooldown: unknown, errors: IValidationError[]): void => {
  if (cooldown === undefined) {
    return;
  }

  if (!isPlainObject(cooldown)) {
    errors.push(issue('cooldown', 'must be an object'));

    return;
  }

  if (
    cooldown.betweenScenariosMs !== undefined &&
    !isFiniteNonNegativeNumber(cooldown.betweenScenariosMs)
  ) {
    errors.push(issue('cooldown.betweenScenariosMs', 'must be a non-negative finite number'));
  }

  if (
    cooldown.betweenComparisonRunsMs !== undefined &&
    !isFiniteNonNegativeNumber(cooldown.betweenComparisonRunsMs)
  ) {
    errors.push(issue('cooldown.betweenComparisonRunsMs', 'must be a non-negative finite number'));
  }
};

/** Validates the optional top-level scalar fields, pushing every problem onto `errors`. */
const validateScalars = (config: Record<string, unknown>, errors: IValidationError[]): void => {
  if (config.runs !== undefined && !isPositiveInteger(config.runs)) {
    errors.push(issue('runs', 'must be a positive integer'));
  }

  if (
    config.aggregate !== undefined &&
    !(AGGREGATES as readonly unknown[]).includes(config.aggregate)
  ) {
    errors.push(issue('aggregate', `must be one of: ${AGGREGATES.join(', ')}`));
  }

  if (config.outDir !== undefined && !isNonEmptyString(config.outDir)) {
    errors.push(issue('outDir', 'must be a non-empty string'));
  }

  if (config.root !== undefined && !isNonEmptyString(config.root)) {
    errors.push(issue('root', 'must be a non-empty string'));
  }

  if (config.bundler !== undefined && !(BUNDLERS as readonly unknown[]).includes(config.bundler)) {
    errors.push(issue('bundler', `must be one of: ${BUNDLERS.join(', ')}`));
  }

  if (config.stats !== undefined && typeof config.stats !== 'boolean') {
    errors.push(issue('stats', 'must be a boolean'));
  }
};

/**
 * Validates an unknown value against the profiler config schema.
 * Collects EVERY error — never bails on the first.
 * Returns an empty array when the config is valid.
 */
export const validateConfig = (config: unknown): IValidationError[] => {
  const errors: IValidationError[] = [];

  if (!isPlainObject(config)) {
    errors.push(issue('', 'must be a non-null object'));

    return errors;
  }

  validateScenarios(config.scenarios, errors);
  validateThresholds(config.thresholds, errors);
  validateCooldown(config.cooldown, errors);
  validateScalars(config, errors);

  return errors;
};
