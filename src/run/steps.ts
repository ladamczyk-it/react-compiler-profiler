import type { TStep } from '../types.ts';
import type { Page } from 'playwright';

/**
 * Resolves a step's `url` against `baseUrl`. An absolute URL (one with a scheme,
 * e.g. `http://...`) is used as-is; anything else — a hash route like `#/settings`,
 * an absolute path like `/settings`, or a bare path — is joined onto `baseUrl`.
 *
 * `URL`'s own resolution already does the right thing for all three relative
 * shapes once `baseUrl` is given a trailing slash: `#/x` and `/x` both resolve
 * against the origin, and a scheme-qualified `url` short-circuits to itself.
 */
const resolveUrl = (url: string, baseUrl: string): string => new URL(url, `${baseUrl}/`).toString();

/**
 * Runs one step against `page`. `baseUrl` resolves a relative `goto` url.
 *
 * Exhaustive over {@link TStep}: a step shape that isn't one of the five known
 * actions fails the build via the `never` check below, rather than failing
 * silently at runtime.
 */
export const runStep = async (page: Page, step: TStep, baseUrl: string): Promise<void> => {
  switch (step.action) {
    case 'goto':
      await page.goto(resolveUrl(step.url, baseUrl));

      return;

    case 'click':
      await page.click(step.selector);

      return;

    case 'fill':
      await page.fill(step.selector, step.value);

      return;

    case 'select':
      await page.selectOption(step.selector, step.value);

      return;

    case 'wait':
      if (step.selector !== undefined) {
        await page.waitForSelector(step.selector);
      } else {
        await page.waitForLoadState();
      }

      return;

    default: {
      // Validation in M2 should already have rejected an unknown action; this
      // branch only exists so a future addition to `TStep` fails to compile here
      // instead of silently doing nothing at runtime.
      const exhaustive: never = step;

      throw new Error(`Unknown step action: ${JSON.stringify(exhaustive)}`);
    }
  }
};

/** Runs `steps` in order, stopping at the first failure. */
export const runSteps = async (page: Page, steps: TStep[], baseUrl: string): Promise<void> => {
  for (const step of steps) {
    // Sequential on purpose: a scenario's steps are a script, not a batch.
    await runStep(page, step, baseUrl);
  }
};
