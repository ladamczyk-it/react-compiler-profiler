# @ladamczyk/react-compiler-profiler — Agent Context

Context for AI agents **using** this tool inside a target React project. (For
developing the tool itself, see `CLAUDE.md`.)

## What it does

Builds a Vite React app, React Router SSR app, or Docusaurus site twice — React Compiler on and off — replays the same
Playwright scenarios against both, and reports the per-scenario difference in render
counts and paint/load timings, plus which components no scenario exercised. It answers
one question: **is React Compiler actually helping this app, and where?**

It is a **local, on-demand** tool, not a CI gate — timing determinism does not hold on
shared runners.

## Setup you must ensure before it runs

1. **Toggle plugin wired in**:
   - **Vite:** `reactCompilerToggle()` from `@ladamczyk/react-compiler-profiler/vite`,
     added **after** `react()` in `vite.config`'s `plugins` array.
   - **React Router SSR:** `reactCompilerToggle()` from `@ladamczyk/react-compiler-profiler/vite`
     added to `vite.config`'s `plugins` array, with `bundler: 'react-router'` in `profiler.config`.
     Requires `@react-router/dev` and `@react-router/serve` (optional peers).
   - **Docusaurus:** `reactCompilerToggle()` from `@ladamczyk/react-compiler-profiler/docusaurus`
     added to `docusaurus.config`'s `plugins` array, with `bundler: 'docusaurus'` in `profiler.config`.
     Both read `REACT_COMPILER_ENABLED` (set by the profiler per pass), so one unchanged config yields both builds.
2. **A `profiler.config.{ts,js,mjs,cjs}`** at the project root (auto-discovered).
3. **Peer deps present in the target project** at a supported version (`npm`
   resolves and enforces them at install time; this tool never installs anything
   itself).
   - **Shared peers:** `babel-plugin-react-compiler@^1.0.0`, `playwright@^1.62.1`.
   - **Vite peers (optional):** `vite@^8`, `@vitejs/plugin-react@^6`,
     `@rolldown/plugin-babel@^0.2.0 || ^0.3.0`.
   - **Docusaurus peer (optional):** `@docusaurus/core@^3.10.0`.
   - **Never `@babel/core`** — `@rolldown/plugin-babel` (Vite) and `@docusaurus/core`
     (Docusaurus) provide it directly.
4. **Playwright's browser binary**, installed once with
   `npx playwright install chromium-headless-shell`. Scenarios run in headless
   Chromium and nothing else, so the four extra packages the bare
   `npx playwright install` fetches are unused. Missing → the run fails at
   `chromium.launch()`.

## Config schema

```ts
{
  scenarios: [                          // required, ≥1
    {
      name: string,                     // unique; used as the report key
      route: string,                    // start route, relative to the served base URL
      steps: [                          // ordered; five actions, each one Playwright call
        { action: 'goto',   url: string },
        { action: 'click',  selector: string },
        { action: 'fill',   selector: string, value: string },
        { action: 'select', selector: string, value: string },
        { action: 'wait',   selector?: string },   // no selector → waitForLoadState()
      ],
      delayAfterMs?: number,            // settle time before metrics are captured
    },
  ],
  thresholds?: { renderCountDeltaPct?: number, paintTimeDeltaMs?: number }, // default 5 / 50
  cooldown?:   { betweenScenariosMs?: number, betweenComparisonRunsMs?: number }, // default 1000 / 5000
  runs?: number,                        // default 3
  aggregate?: 'mean' | 'median' | 'trimmed', // default 'median'
  outDir?: string,                      // default '.react-compiler-profiler'
  root?: string,                        // App root, if not cwd
  bundler?: 'vite' | 'docusaurus' | 'react-router', // default 'vite'
  stats?: boolean,                      // anonymous usage stats; unset = the CLI asks once
}
```

`stats` is opt-in and off unless the user said yes. Do **not** set it on a user's
behalf: an interactive CLI run asks once and records the answer here, and the
programmatic API never asks, so unset means no. When true, each run posts
`{ tool: "rtc" | "rtc-api", options: ["--runs", ...] }` — option _names_ only —
to `https://stats.adamczyk.ovh` — or, where an outbound POST never leaves the
network, as a query string on a GET to
`https://adamczyk.ovh/img/stats/pixel.png` — and nothing else ever leaves the
machine.

There is **no custom DSL**: each step maps to exactly one Playwright call, so the
config predicts precisely what executes. Do not invent step actions beyond the five.

## Invoking

```bash
npx react-compiler-profiler [--runs <n>] [--aggregate mean|median|trimmed] [--out <dir>] [--json]
```

Prefer **`--json`** for machine consumption: it writes the report to stdout as JSON
(same shape as `report.json`). Flags override the config file.

## Reading the result

Both a `report.json` (source of truth) and a self-contained `report.html` land in
`outDir`. The JSON shape:

```jsonc
{
  "meta": { "runs": 3, "aggregate": "median", "generatedAt": "<ISO-8601>" },
  "scenarios": [
    {
      "name": "dashboard-tick",
      "compilerOff": { "renderCount": 10, "paintTimeMs": 120, "loadTimeMs": 300 },
      "compilerOn": { "renderCount": 8, "paintTimeMs": 118, "loadTimeMs": 299 },
      "delta": { "renderCount": -2, "renderCountPct": -20, "paintTimeMs": -2, "loadTimeMs": -1 },
      "flagged": true,
      // failed scenarios instead carry: "error": "<message>", and no metrics/delta
    },
  ],
  "coverage": { "totalComponents": 4, "measuredComponents": 4, "unmeasuredComponents": [] },
}
```

Interpreting it:

- **`delta` is compiler-on minus compiler-off. Negative is an improvement** (fewer
  renders, less time).
- **`flagged: true` means a threshold was crossed in _either_ direction** — a large
  improvement flags just like a regression. Read `delta` signs for direction; do not
  infer good/bad from `flagged` alone.
- **`renderCount` is deterministic and exact** — the strongest signal. Timings are
  noisier.
- **`coverage.unmeasuredComponents`** are components no scenario rendered — gaps in
  scenario coverage, not performance findings.

## Exit codes

- `0` — nothing flagged, nothing failed.
- `1` — at least one scenario flagged (either direction) or failed.
- `2` — usage/config error.

Because a beneficial change still exits `1`, **do not wire this into a build's
pass/fail** without accounting for direction. It is a report, not a gate.

## Variance warnings

Non-JSON output may include advisory `⚠` lines when a scenario's run-to-run variance
is high enough to make its verdict unreliable (also on `result.warnings` from the
programmatic API). **Advisory only** — they never change the verdict or exit code.
When you see one, re-run with more `--runs` on an idle machine before trusting that
scenario's numbers.
