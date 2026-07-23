/**
 * The config `profile()`'s own end-to-end test discovers when it runs with this
 * directory as the cwd. `runs` is 1 and both cooldowns are 0 on purpose: the test
 * exercises the orchestration wiring, not measurement stability, and the defaults
 * (3 runs, a 5s cooldown between comparison runs) would only make it slower.
 *
 * `dashboard-tick` is the scenario that carries the product thesis — the tick
 * button changes state `ExpensiveList` does not read, so the compiler-off build
 * re-renders the list and the compiler-on build should not.
 */
export default {
  scenarios: [
    {
      name: 'dashboard-tick',
      route: '#/dashboard',
      steps: [{ action: 'click', selector: '[data-testid="tick-button"]' }],
    },
    {
      name: 'settings',
      route: '#/settings',
      steps: [{ action: 'wait', selector: '[data-testid="theme-select"]' }],
    },
  ],
  runs: 1,
  cooldown: { betweenScenariosMs: 0, betweenComparisonRunsMs: 0 },
};
