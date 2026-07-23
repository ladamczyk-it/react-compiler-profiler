# PRODUCT.md — @ladamczyk/react-compiler-profiler

## What it is

A CLI that **empirically measures whether React Compiler is actually helping your app**,
instead of asking you to trust it.

It builds your app twice — once with the React Compiler Babel plugin enabled, once
without — runs the **same** Playwright scenarios against both, and reports the
difference in render counts and paint/load timings per scenario.

## The problem it solves

React Compiler promises automatic memoization. Teams enable it and hope. There is
currently no cheap way to answer:

- Did enabling it actually reduce work in _our_ app, or was it already well memoized?
- Which user flows got faster, and by how much?
- Which parts of the app do our performance scenarios not even touch?

Guessing here is expensive: teams either ship a compiler they don't need, or skip one
that would have helped.

## Who it is for

Developers who **already know Playwright**. There is deliberately no custom DSL — the
scenario config maps thinly and predictably onto real Playwright calls. If you can read
the config, you can predict exactly what will execute.

This is a **local, on-demand** tool. It is not built for noisy CI runners; it assumes a
machine that can be left alone with cooldowns between runs.

## How it works

```
profiler.config.ts          your scenarios, thresholds, cooldowns
        │
        ▼
┌───────────────────┐
│  CLI orchestrator │
└───────────────────┘
   │            │
   │ build ×2   │  (via the bundled Vite plugin: compiler on / compiler off)
   ▼            ▼
dist/compiler-off   dist/compiler-on
   │            │
   │ serve + Playwright ×N runs each, with cooldowns
   ▼            ▼
      metrics diffed vs. thresholds
                │
                ▼
      report.json  +  report.html
```

1. **Load & validate** `profiler.config.ts` — fail fast on schema errors.
2. **Preflight** — check `playwright` and `babel-plugin-react-compiler` are installed in
   the target project. Print the exact install command and exit if not. **Nothing is
   ever auto-installed** — no surprise lockfile changes.
3. **Build twice** to isolated output dirs via the bundled Vite plugin.
4. **Serve and profile each build** — run every scenario, N times, on an ephemeral port.
5. **Cool down** between comparison runs so the two builds face comparable conditions.
6. **Diff** the aggregated metrics against your thresholds.
7. **Emit** `report.json` (source of truth) and a self-contained `report.html`.

## Surfaces

Three entry points, one package:

| Surface        | Entry                                     | Purpose                                              |
| -------------- | ----------------------------------------- | ---------------------------------------------------- |
| CLI            | `react-compiler-profiler`                 | The primary interface. Orchestrates the whole run.   |
| JavaScript API | `@ladamczyk/react-compiler-profiler`      | `profile()`, `format()`, `loadConfig()`, types.      |
| Vite plugin    | `@ladamczyk/react-compiler-profiler/vite` | `reactCompilerToggle({ enabled })` — the build fork. |

## Scenario config

User-authored `profiler.config.ts` at the project root, auto-discovered.

```ts
export default {
  scenarios: [
    {
      name: 'dashboard-filter-flow',
      route: '/dashboard',
      steps: [
        { action: 'click', selector: '[data-testid="filter-button"]' },
        { action: 'select', selector: '[data-testid="filter-select"]', value: 'active' },
        { action: 'fill', selector: '[data-testid="search-input"]', value: 'foo' },
        { action: 'wait', selector: '[data-testid="results-list"]' },
      ],
      delayAfterMs: 500,
    },
  ],
  thresholds: { renderCountDeltaPct: 5, paintTimeDeltaMs: 50 },
  cooldown: { betweenScenariosMs: 1000, betweenComparisonRunsMs: 5000 },
};
```

Five actions, each a literal Playwright call — nothing more:

| action   | maps to                       |
| -------- | ----------------------------- |
| `goto`   | `page.goto(url)`              |
| `click`  | `page.click(selector)`        |
| `fill`   | `page.fill(selector, value)`  |
| `select` | `page.selectOption(sel, val)` |
| `wait`   | `page.waitForSelector(sel)`   |

## Output

**`report.json`** — the source of truth. Machine- and LLM-consumable. Per scenario:
metrics for both builds, the delta, and whether it crossed your thresholds. Plus a
`coverage` block listing which components your scenarios actually exercised and which
were never touched.

**`report.html`** — a single self-contained file, Istanbul-coverage-report style. No
server, no assets, no vendor JS. Two views:

- **Overview** — scenario coverage. Which components got exercised vs. never measured.
  This surfaces gaps in your scenarios, not just performance numbers.
- **Results** — inline-SVG bar charts sorted by gain, with per-scenario drill-down.

## Scope

**v1 measures page-level metrics**: paint timing, load timing, and total render count
per scenario. That is enough to answer "did this help, and where".

**Per-component render attribution is explicitly a stretch goal**, not a v1 blocker.
React batches updates, so isolating one component's cost needs either the React DevTools
profiling hook or injected build instrumentation — an open question that gets a spike
after v1 ships.

## Non-goals

- Not a CI performance gate — determinism assumptions don't hold on shared runners.
- Not a general React profiler — it answers one question: compiler on vs. off.
- Not a scaffolder or codemod — it never modifies your app source.
- No custom scenario DSL — if you need more than the five actions, it's out of scope.
- Never auto-installs dependencies.
