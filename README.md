# @ladamczyk/react-compiler-profiler

![NPM Downloads](https://img.shields.io/npm/dm/%40ladamczyk%2Freact-compiler-profiler?logo=npm&style=for-the-badge)

![NPM Version](https://img.shields.io/npm/v/%40ladamczyk%2Freact-compiler-profiler?label=NPM%20version)
![NPM Unpacked Size](https://img.shields.io/npm/unpacked-size/%40ladamczyk%2Freact-compiler-profiler?label=Size)
![NPM License](https://img.shields.io/npm/l/%40ladamczyk%2Freact-compiler-profiler?label=License&color=blue)

[![Homepage](https://img.shields.io/github/package-json/homepage/ladamczyk-it/react-compiler-profiler?label=Homepage&color=orange&style=plastic)](https://github.com/ladamczyk-it/react-compiler-profiler#readme)

Empirically measure whether [React Compiler](https://react.dev/learn/react-compiler)
is actually helping your app — instead of enabling it and hoping.

It builds your app **twice** (compiler on, compiler off), replays the **same**
Playwright scenarios against both, and reports the difference in render counts and
paint/load timings per scenario — plus which components your scenarios never touched.

```
✔ dashboard-tick: renders -20.0%, paint -4ms
· settings: renders +0.0%, paint +0ms

Coverage: 4/4 components measured.
1 scenario(s) flagged.
```

## Install

```bash
npm i -D @ladamczyk/react-compiler-profiler
```

The tool resolves its peer packages **from your project** rather than bundling them, so
it always profiles against your app's own versions. `@rolldown/plugin-babel`,
`babel-plugin-react-compiler`, and `playwright` are required peer dependencies; the
remaining framework peers are declared optional so you only need the ones for your
bundler:

```
babel-plugin-react-compiler  ^1.0.0                 playwright                  ^1.62.1
@rolldown/plugin-babel      ^0.2.0 || ^0.3.0        vite                        ^8 (optional)
@vitejs/plugin-react        ^6 (optional)           @docusaurus/core            ^3.10.0 (optional)
@react-router/dev           ^7 || ^8 (optional)     @react-router/serve         ^7 || ^8 (optional)
```

`@vitejs/plugin-react` v6 (Vite 8) transforms with oxc and has no Babel pipeline of
its own, so on Vite and React Router apps the compiler runs as a Babel preset through
`@rolldown/plugin-babel` (also ensure `@vitejs/plugin-react` is installed if not
already in your project). `@babel/core` isn't listed on purpose: `@rolldown/plugin-babel`
requires it as a peer of its own, so it arrives alongside it — npm handles peer
resolution and nothing is ever auto-installed by this tool.

Scenarios replay in **headless Chromium**, so Playwright needs its browser binary
once. Only the headless shell is used — skip the other four downloads:

```bash
npx playwright install chromium-headless-shell
```

## Quickstart

**1. Add the toggle plugin to your Vite config**, after `react()`:

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { reactCompilerToggle } from '@ladamczyk/react-compiler-profiler/vite';

export default defineConfig({
  plugins: [react(), reactCompilerToggle()],
});
```

`reactCompilerToggle()` reads the `REACT_COMPILER_ENABLED` env var the profiler sets
per build pass, so this one unchanged config produces **both** halves of the
comparison. On the compiler-off pass it is a named no-op that still shows up in
Vite's plugin list — so "was the toggle actually wired in?" stays answerable.

**2. Write a `profiler.config.ts`** at your project root (`.ts`, `.js`, `.mjs`, or
`.cjs` — auto-discovered):

```ts
export default {
  scenarios: [
    {
      name: 'dashboard-tick',
      route: '#/dashboard',
      steps: [{ action: 'click', selector: '[data-testid="tick-button"]' }],
    },
  ],
};
```

**3. Run it:**

```bash
npx react-compiler-profiler
```

### React Router SSR

For a React Router v7/v8 SSR app using `@react-router/dev` and `@react-router/serve`, keep `reactCompilerToggle()` from `@ladamczyk/react-compiler-profiler/vite` in `vite.config.ts` and set `bundler: 'react-router'` in `profiler.config.ts`:

```ts
// vite.config.ts
import { reactRouter } from '@react-router/dev/vite';
import { reactCompilerToggle } from '@ladamczyk/react-compiler-profiler/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [reactRouter(), reactCompilerToggle()],
});
```

```ts
// profiler.config.ts
export default {
  bundler: 'react-router',
  scenarios: [
    {
      name: 'home',
      route: '/',
      steps: [{ action: 'wait', selector: 'main' }],
    },
  ],
};
```

### Docusaurus

For a Docusaurus v3 site (classic Babel or Docusaurus Faster / Rspack), wire the Docusaurus plugin in `docusaurus.config.ts` and set `bundler: 'docusaurus'` in `profiler.config.ts`:

```ts
// docusaurus.config.ts
import { reactCompilerToggle } from '@ladamczyk/react-compiler-profiler/docusaurus';

export default {
  // ...
  plugins: [reactCompilerToggle()],
};
```

```ts
// profiler.config.ts
export default {
  bundler: 'docusaurus',
  scenarios: [
    {
      name: 'docs-navigation',
      route: '/',
      steps: [{ action: 'click', selector: 'a[href="/docs/"]' }],
    },
  ],
};
```

## Config reference

| Field        | Type                                       | Default                                                       | Meaning                                                         |
| ------------ | ------------------------------------------ | ------------------------------------------------------------- | --------------------------------------------------------------- |
| `scenarios`  | `IScenario[]` (**required**)               | —                                                             | The flows to profile. At least one.                             |
| `bundler`    | `'vite' \| 'docusaurus' \| 'react-router'` | `'vite'`                                                      | App bundler (`vite` SPA, `docusaurus` SSG, `react-router` SSR). |
| `thresholds` | `Partial<IThresholds>`                     | `{ renderCountDeltaPct: 5, paintTimeDeltaMs: 50 }`            | Deltas at or beyond these **flag** a scenario.                  |
| `cooldown`   | `Partial<ICooldown>`                       | `{ betweenScenariosMs: 1000, betweenComparisonRunsMs: 5000 }` | Settle times so both builds face comparable conditions.         |
| `runs`       | `number`                                   | `3`                                                           | Repetitions per build, collapsed by `aggregate`.                |
| `aggregate`  | `'mean' \| 'median' \| 'trimmed'`          | `'median'`                                                    | How repetitions are collapsed into one number.                  |
| `outDir`     | `string`                                   | `.react-compiler-profiler`                                    | Where `report.json` and `report.html` are written.              |
| `root`       | `string`                                   | cwd                                                           | App root directory, if not the cwd.                             |
| `stats`      | `boolean`                                  | unset (asked once)                                            | Consent for [anonymous usage stats](#anonymous-usage-stats).    |

Each scenario has a `name`, a `route`, ordered `steps`, and an optional
`delayAfterMs` (settle time after the last step before metrics are captured).
There is **no custom DSL** — the five step actions each map to one literal
Playwright call:

| action   | maps to                                                                |
| -------- | ---------------------------------------------------------------------- |
| `goto`   | `page.goto(url)`                                                       |
| `click`  | `page.click(selector)`                                                 |
| `fill`   | `page.fill(selector, value)`                                           |
| `select` | `page.selectOption(sel, value)`                                        |
| `wait`   | `page.waitForSelector(sel)` (or `waitForLoadState()` with no selector) |

## CLI options

```
react-compiler-profiler [options]

  --runs <n>              Repetitions per build (default 3)
  --aggregate <strategy>  How repetitions are collapsed: mean | median | trimmed (default median)
  --out <dir>             Directory to write report.json and report.html to
  --json                  Output the machine-readable report on stdout
  -h, --help              Show help
```

CLI flags override the config file.

## Exit codes

| Code | Meaning                                                                              |
| ---- | ------------------------------------------------------------------------------------ |
| `0`  | No scenario crossed a threshold and none failed.                                     |
| `1`  | At least one scenario **crossed a threshold** — in **either direction** — or failed. |
| `2`  | Usage or config error (bad flag, invalid or missing `profiler.config`).              |

> **A large improvement flags too.** A "flagged" scenario means the compiler made a
> _meaningful_ difference, good or bad — so a big win exits `1`, same as a
> regression. The point is to draw your eye to what moved, not to pass/fail a build.
> The human output colours improvements green (`✔`) and regressions red (`✖`); read
> the direction there, not the exit code alone.

## Browsing the results

Every run writes two files into `outDir` (default `.react-compiler-profiler/`):

- **`report.html`** — a single **self-contained** file: inline CSS, hand-rolled
  inline-SVG charts, the raw report embedded as JSON. No server, no assets, no vendor
  JS, no network. Just open it:

  ```bash
  xdg-open .react-compiler-profiler/report.html   # or double-click it
  ```

  You can move or email that one file and it renders identically from `file://`.

- **`report.json`** — the source of truth, for tooling and LLMs. Per scenario: both
  builds' metrics, the delta, and whether it flagged. Plus a `coverage` block naming
  the components your scenarios exercised and the ones they never rendered:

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
        // failed scenarios instead carry: "error": "<message>", "flagged": false, and no metrics/delta
      },
    ],
    "coverage": { "totalComponents": 4, "measuredComponents": 4, "unmeasuredComponents": [] },
  }
  ```

  `delta` is compiler-on minus compiler-off, so negative values are improvements.
  `coverage.unmeasuredComponents` lists components no scenario rendered — gaps in
  scenario coverage, not performance findings.

## Interpreting results — this is a local tool, not a CI gate

Timing metrics are only as stable as the machine producing them. Treat this as a
**local, on-demand** tool run on a quiet machine — **not** a CI performance gate,
where shared runners violate the determinism this depends on.

For trustworthy numbers:

- Run on an **idle machine** — close other heavy apps; disconnect from power-saving
  throttling if you can.
- Keep the default **cooldowns** (or raise them). They let the machine settle so the
  two builds face comparable conditions.
- **Render counts are deterministic and exact** — the core signal. Paint/load timings
  are inherently noisier; the aggregation (`median` by default) exists to blunt that.
- **More `--runs` means a steadier verdict.** The default of `3` keeps a run quick but
  makes the variance estimate itself coarse — enough to catch a wildly unstable
  scenario, not to certify a stable one. Bump `--runs` when a number looks marginal.

When a scenario's run-to-run spread is high enough to make its verdict unreliable,
the tool prints an **advisory** ⚠ warning naming that scenario. It is advisory only:
it never changes the pass/fail verdict or the exit code — a noisy machine is a fact
about the run, not a finding about the compiler.

## Programmatic API

```ts
import { profile, format } from '@ladamczyk/react-compiler-profiler';

const result = await profile({ runs: 5, aggregate: 'trimmed' });
// result.passed  · result.report  · result.outDir  · result.warnings
console.log(format(result)); // the same string the CLI prints
```

`profile()` returns a structured result and **never prints or exits** — rendering is
`format()`'s job, exit codes are the CLI's.

## Anonymous usage stats

Opt-in, off by default. The first interactive CLI run asks once and records the
answer as `stats: true | false` in your profiler config; edit or delete that key
any time. Non-interactive runs, `--json` runs, and the programmatic API never
ask — and an unrecorded answer means no.

With consent, a run posts exactly two fields to `https://stats.adamczyk.ovh`:

```json
{ "tool": "rtc", "options": ["--runs", "--json"] }
```

- **`tool`** — `"rtc"` for a CLI run, `"rtc-api"` for a `profile()` call. Nothing else.
- **`options`** — the _names_ of the options you used, from a fixed list of four.
  Never their values, so `--out ./secret/path` is reported as `"--out"`.

Where an outbound POST never leaves the network, those same two fields go as a
query string on a plain image GET instead —
`https://adamczyk.ovh/img/stats/pixel.png?tool=rtc&options=--runs` — which counts
the same run and carries nothing more.

Never sent: your code, component names, file names, paths, scenarios,
measurements, report contents, and nothing identifying you or your machine. The
request is fire-and-forget with a 2s timeout — a dead endpoint cannot slow down
or fail a run. The receiving server keeps no access log and never sees your IP.

## Development

> **Note:** this project was "vibe coded" — designed and implemented in
> collaboration with [Claude Code](https://claude.com/claude-code), Anthropic's
> agentic CLI. The whole codebase, tests, and docs were produced that way.

See [`CLAUDE.md`](./CLAUDE.md) for architecture and conventions, and
[`PRODUCT.md`](./PRODUCT.md) for what the tool does and why.

```bash
npm run build          # src/ → bin/ + lib/
npm run dev            # build then run the CLI
npm test               # vitest run
npm run qoq:check      # ESLint + Prettier + knip + jscpd
```
