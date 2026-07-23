import { chromium } from 'playwright';

import { capturePage, installRenderInstrumentation } from './metrics.ts';
import { runStep, runSteps } from './steps.ts';

import type {
  IBuildMeasurement,
  IMetrics,
  IResolvedConfig,
  IScenario,
  IScenarioMeasurement,
  TBuildVariant,
} from '../types.ts';
import type { Browser } from 'playwright';

/** Waits `ms` milliseconds; a no-op when `ms` is absent. */
const delay = (ms: number | undefined): Promise<void> =>
  ms === undefined
    ? Promise.resolve()
    : new Promise((resolvePromise) => {
        setTimeout(resolvePromise, ms);
      });

/**
 * Runs one scenario once — a fresh page, instrumentation installed before
 * navigation (so it is live for React's very first render), the scenario's
 * own steps, an optional settle delay, then a capture. The page is always
 * closed, even when the scenario throws.
 */
const runScenarioOnce = async (
  browser: Browser,
  scenario: IScenario,
  baseUrl: string
): Promise<IMetrics> => {
  const page = await browser.newPage();

  try {
    await installRenderInstrumentation(page);
    await runStep(page, { action: 'goto', url: scenario.route }, baseUrl);
    await runSteps(page, scenario.steps, baseUrl);
    await delay(scenario.delayAfterMs);

    return (await capturePage(page)).metrics;
  } finally {
    await page.close();
  }
};

/** One configured scenario paired with the measurement it accumulates across runs. */
interface IScenarioState {
  scenario: IScenario;
  measurement: IScenarioMeasurement;
  /** Set once the scenario has thrown; later runs skip it instead of retrying. */
  broken: boolean;
}

/**
 * Runs `config.runs` repetitions of every configured scenario, in order,
 * sequentially, against one already-built-and-served variant. Launches one
 * headless browser for the whole call and guarantees it is closed, however
 * the loop below exits.
 *
 * A scenario that throws is recorded with an `error` and skipped for every
 * remaining run — it is not retried, so one broken selector cannot burn a
 * Playwright timeout on every repetition. Other scenarios, and the remaining
 * runs, are unaffected.
 */
export const runBuild = async (
  baseUrl: string,
  variant: TBuildVariant,
  config: IResolvedConfig
): Promise<IBuildMeasurement> => {
  const browser = await chromium.launch();

  try {
    const states: IScenarioState[] = config.scenarios.map((scenario) => ({
      scenario,
      measurement: { name: scenario.name, runs: [] },
      broken: false,
    }));

    for (let run = 0; run < config.runs; run += 1) {
      for (const state of states) {
        if (state.broken) {
          continue;
        }

        try {
          const metrics = await runScenarioOnce(browser, state.scenario, baseUrl);

          state.measurement.runs.push(metrics);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);

          state.measurement.error = `Scenario "${state.scenario.name}" failed: ${message}`;
          state.broken = true;
        }

        await delay(config.cooldown.betweenScenariosMs);
      }
    }

    return {
      variant,
      baseUrl,
      scenarios: states.map((state) => state.measurement),
    };
  } finally {
    await browser.close();
  }
};
