# DETAILED_PLAN.md — execution tracker

The single source of truth for progress across sessions. **Update it before ending
any session.**

---

## ▶ Resume here

> **v1.0.0 is published.** M0–M11 done, gates G1–G8 green, and the release shipped
> on 2026-07-25: `@ladamczyk/react-compiler-profiler@1.0.0` on npm, tag `v1.0.0`
> and a GitHub release on `master`. The pre-push gate ran clean on the release
> commit (`qoq --check`, 293/293 tests, build, `npm run smoke`).
>
> **Two preflight fixes landed after G8** (see M3 § Post-v1 amendment): `vite` is now
> in `REQUIRED_PEER_DEPS`, and the preflight version-checks every peer against
> `PEER_DEP_RANGES`. The `@rolldown/plugin-babel` lockfile drift noted last session
> is **resolved** — `package.json` and `package-lock.json` both pin `0.2.3`.
>
> **Browsers: `npm run playwright:install`** — `chromium-headless-shell` only, since
> `runner.ts` calls a bare `chromium.launch()`. Plain `npx playwright install` pulls
> four more packages nothing launches. Without the shell, the `runner`, `metrics` and
> `profile` suites fail at launch.
>
> **Releasing (for the next one).** `npm run publish:full` runs `husky:pre-push`
> (`qoq:check` → `test` → `build` → `smoke`) then semantic-release. Never hand-bump
> the version — semantic-release derives it from the conventional-commit history and
> commits the bump itself. Confirm with the user before running it: it publishes to
> npm, pushes tags and cuts a GitHub release. Three things the 1.0.0 run turned up:
>
> - `release.config.js` is now `branches: ['master']`. It said `main`, which no
>   branch here has ever been named, so semantic-release refused to run.
> - It needs `GITHUB_TOKEN` in `.env.local` (gitignored, template in
>   `.env.local.dist`); `release.config.js` loads it via dotenv. Without it
>   `@semantic-release/github` fails verifyConditions and aborts **before** npm
>   publish. The npm token lives in `.npmrc`.
> - **Run `--dry-run` first.** It prints the resolved version and the release notes.
>   Watch the notes for bogus issue links: conventional-changelog reads `GH-` as an
>   issue prefix anywhere in the body, so a word like `high-variance` parses as
>   `hi` + `gh-variance` and renders as `closes hi#variance`. Caught and reworded
>   before 1.0.0; avoid hyphenated words ending in `gh-` in commit bodies.
> - After publishing, npm's per-version endpoint serves immediately while the
>   aggregated packument can 404 for a while — `npm view` failing right after a
>   successful publish is CDN lag, not a failed release.
>
> **Review status.** The user reviewed the tool live this session against the demo
> fixture and **approved the `flagged` = either-direction exit-code semantics** (they
> saw a −20% improvement exit `1` and accepted it). **Three items in § Awaiting
> review remain unverified** — D8 (render counting), D9 (coverage denominator), and
> the `ports.ts` deletion / `components` field. None blocks release, but none has had
> an independent read; the suggested reading order is still below the table.
>
> **M13 shipped 2026-07-28** (unreleased — it is in `master`, not in 1.0.0).
> `reactCompilerToggle()` now branches on the installed `@vitejs/plugin-react`
> major: v6 keeps D7's `@rolldown/plugin-babel` route, v5 goes through that
> version's own `api.reactBabel` hook, which also buys **Vite 7** (D10). Peer ranges
> widened to `vite: ^7 || ^8` and `@vitejs/plugin-react: ^5 || ^6` in **both**
> `PEER_DEP_RANGES` and `package.json` — a test pins those two together, so they
> move as a pair or the suite fails. Read M13's "built differently" note before
> touching it: **no committed test drives the v5 path against a real
> plugin-react**, only against the branch.
>
> **Peer policy changed the same day — D11, read it before touching
> `peerDependencies`.** Four packages are ordinary **required** peers npm installs
> (`vite`, `playwright`, `babel-plugin-react-compiler`, `@vitejs/plugin-react`);
> there is no `peerDependenciesMeta`; `@babel/core` is gone entirely; and
> `@rolldown/plugin-babel` is **deliberately not declared** while still being
> checked by the preflight. Declaring it ERESOLVE-fails every Vite 7 install —
> measured three ways, table in D11. `PEER_DEP_RANGES` is therefore a **superset**
> of `peerDependencies`, and the pin test checks that direction only.
>
> **M12 (per-component metrics) is the only milestone still open** — a stretch
> goal, spike first, do not open as an implementation task.
>
> **The tool works end to end.** `profile()` runs config → preflight → build ×2 →
> serve+run ×2 → diff → coverage → variance → `report.json` **and** `report.html`,
> and returns `{ passed, report, outDir, warnings }`. `src/profile.test.ts` drives
> the real thing against `fixtures/demo-app` (which carries its own
> `profiler.config.js`), asserts the product thesis holds — the compiled build
> renders strictly less on the tick scenario — asserts a single run emits no variance
> warnings, and opens the generated HTML in a browser to prove it is self-contained.
>
> Things to keep in mind:
>
> - **Variance warnings are advisory only.** `report/variance.ts` +
>   `IProfileResult.warnings` flag high run-to-run CV (> 20%); they are **never** part
>   of `passed`, the exit code, or `report.json`. If you find them influencing a
>   verdict, that's a bug.
> - **`.react-compiler-profiler/` is now gitignored.** A manual CLI run in the fixture
>   writes its report there; the gate scans the tree, so an un-ignored artifact would
>   break knip + prettier. The test suite itself writes to a temp dir, not the fixture.
>
> - **Coverage's denominator is an estimate, by decision — see D9.** If a report
>   ever looks wrong about "components never rendered", suspect the discovery
>   heuristic in `report/coverage.ts` before suspecting the runtime tally, which
>   React reports exactly.
>
> - **Knip reachability.** Every file must be reachable from an entry
>   (`src/index.ts`, `src/cli.ts`, `src/vite.ts`, or a fixture entry in
>   `qoq.config.js`) or knip fails the gate — a test-only import counts. The
>   fixture's `profiler.config.js` is listed there because cosmiconfig loads it at
>   runtime and no import ever points at it.
> - **`src/test-support/fixture.ts`** now owns `FIXTURE_ROOT` for every suite that
>   touches the demo app; don't recompute it per file. **`fake-project.ts`** next to
>   it owns the other half — a temp root with fake `node_modules`, shared by
>   `peer-deps.test.ts` and `vite.test.ts`.
> - **Run the built binary, not just the tests.** `npm run smoke` exists because a
>   packaging bug made `bin/cli.js` unrunnable for three milestones without a
>   single test noticing — see § Packaging defect.

---

## Awaiting review

Decisions taken without user verification, newest first. The user asked for
autonomous progress and will review afterwards; each of these is cheap to reverse
and none is settled by their being shipped.

| Decision                                                                                                                                                                                                                                                    | Where                            | If reversed                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| ~~**`flagged` = meaningful change in _either_ direction**, so a large improvement exits `1`~~ — **APPROVED by user 2026-07-25**, live against the demo (they saw −20% renders exit `1` and accepted it). Now documented in README/AGENTS exit-code sections | `report/diff.ts`, § M7 semantics | — (settled)                                                                                                                       |
| **D9 — coverage denominator by source scan**                                                                                                                                                                                                                | `report/coverage.ts`             | Self-contained; nothing else reads how the set was derived                                                                        |
| **D8 — render counting via a stub DevTools hook**                                                                                                                                                                                                           | `run/metrics.ts`                 | Deep. Cross-checked against the fixture's own counters, which agree exactly, but it is the most React-version-sensitive code here |
| **`helpers/ports.ts` deleted**, and `components: string[]` added as a **required** field on the exported `IScenarioMeasurement`                                                                                                                             | `types.ts`, `run/runner.ts`      | Restore from git — but the field shipped in 1.0.0, so removing it is now a breaking change on a public type                       |

Suggested reading order, by risk: `run/metrics.ts` → `report/coverage.ts` →
`report/diff.ts` flagging + the `passed` line in `profile.ts` → `report/html.ts`
(biggest file, but mostly CSS and markup).

---

## How to run a session

1. Read the **Resume here** line above. That is the whole handoff.
2. Read the milestone's detail section below for acceptance criteria.
3. Delegate per the **Owner** column (see § Delegation policy). Orchestrate — brief
   the agent with the interfaces and acceptance criteria, review what comes back.
4. When every item in a **gate group** is done, run the gate (§ Gate policy).
5. Update this file: item statuses, the **Resume here** line, the **Session log**.
   Commit.

**Status legend:** `todo` · `wip` · `done` · `blocked` · `skipped`

---

## Locked decisions

Settled at planning time — don't relitigate without a reason.

| #   | Decision                  | Choice                                                                                                        | Why                                                                                                                               |
| --- | ------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Vite plugin packaging     | Subpath export `/vite` in this package                                                                        | One repo, one release, no version skew between CLI and plugin                                                                     |
| D2  | Config validation         | Hand-rolled validator, no `zod`                                                                               | Zero added runtime deps, precise error messages, matches `../structurelint`                                                       |
| D3  | HTML report charts        | Hand-rolled inline SVG, no `chart.js`/`uPlot`                                                                 | Genuinely self-contained report; bar charts don't need a library                                                                  |
| D4  | v1 metric scope           | Page-level only (paint, load, render count)                                                                   | Per-component attribution is an unsolved spike — stretch goal M12, not a blocker                                                  |
| D5  | Port allocation           | Ephemeral / dynamically allocated free ports                                                                  | Safe for parallel runs; resolves plan open question §10                                                                           |
| D6  | Multi-run aggregation     | Median by default, `--aggregate=mean\|median\|trimmed`                                                        | Robust to outliers without discarding data silently; resolves §10                                                                 |
| D7  | Compiler toggle mechanism | `@rolldown/plugin-babel` + `reactCompilerPreset()`, Vite 8 / plugin-react 6 only                              | plugin-react v6 transforms with oxc and has **no** Babel pipeline to add to — see below                                           |
| D8  | Render-count mechanism    | Stub DevTools hook injected pre-navigation; tally fibers flagged `PerformedWork`                              | The only mechanism that works on an **unmodified** production React app — see below                                               |
| D9  | Component discovery       | Text scan of the app's `.jsx`/`.tsx` for exported PascalCase bindings                                         | Coverage needs a denominator; a precise one needs a parser this package refuses to add — see below                                |
| D10 | Toggle pipeline selection | Branch on the installed `@vitejs/plugin-react` major — v5 via `api.reactBabel`, v6 per D7                     | Supersedes D7's "v6 only": v5 keeps its own Babel pipeline **and** accepts Vite 7, so one branch buys both — see below            |
| D11 | Peer declaration policy   | Four **required** peers npm installs; `@rolldown/plugin-babel` not declared at all; no `peerDependenciesMeta` | Reverses D7's "every peer optional". Declaring `@rolldown/plugin-babel` ERESOLVE-fails every Vite 7 install — measured, see below |

---

## Target source layout

```
src/
  cli.ts                 CLI: cac wiring, printing, exit codes          [entry]
  index.ts               JS API barrel                                  [entry]
  vite.ts                reactCompilerToggle plugin                     [entry]
  profile.ts             orchestrator — the core flow, no I/O
  format.ts              result → console string (pure)
  types.ts               the whole type surface
  config.ts              cosmiconfig discovery + defaults
  helpers/
    validate.ts          hand-rolled config schema validation
    peer-deps.ts         playwright / compiler-chain resolution checks
    stats.ts             mean / median / trimmed aggregation
  build/
    build.ts             programmatic vite build ×2
    serve.ts             static server for a built dir
  run/
    steps.ts             5 actions → playwright calls
    metrics.ts           CDP page-level metric capture
    runner.ts            scenario loop, cooldowns, N runs
  report/
    diff.ts              threshold comparison + flagging
    json.ts              report.json emit
    html.ts              report.html emit
    svg.ts               inline SVG bar charts
fixtures/
  demo-app/              tiny React+Vite app for integration tests
```

---

## Milestone overview

| ID  | Milestone                        | Size | Owner          | Gate | Status   |
| --- | -------------------------------- | ---- | -------------- | ---- | -------- |
| M0  | Docs & baseline                  | S    | Opus           | —    | **done** |
| M1  | Types, format, CLI shell         | M    | Opus + Sonnet  | G1   | **done** |
| M2  | Config load & validate           | M    | Sonnet         | G2   | **done** |
| M3  | Preflight: peer deps & ports     | S    | Haiku          | G2   | **done** |
| M4  | Vite plugin + build wiring       | M    | Sonnet + Haiku | G3   | **done** |
| M5  | Build ×2 & serve                 | M    | Sonnet         | G4   | **done** |
| M6  | Playwright runner & metrics      | L    | Opus + Sonnet  | G5   | **done** |
| M7  | Stats, diff & JSON report        | M    | Sonnet + Haiku | G6   | **done** |
| M8  | Orchestrator wiring              | M    | Opus           | G6   | **done** |
| M9  | HTML report                      | L    | Sonnet + Opus  | G7   | **done** |
| M10 | Determinism hardening            | S    | Sonnet         | G8   | **done** |
| M11 | Docs & release readiness         | M    | Haiku + Opus   | G8   | **done** |
| M12 | _Stretch:_ per-component metrics | XL   | Opus           | G9   | todo     |
| M13 | Vite 7 / plugin-react v5 support | M    | Opus           | G10  | **done** |

**Sizes:** S ≈ one short session · M ≈ one session · L ≈ one full session or two ·
XL ≈ multi-session, spike first.

**First shippable release is after M11.** M12 is post-v1.

---

## Delegation policy

The default session model **orchestrates**: it decides interfaces, briefs agents,
reviews returned code, and runs gates. It writes code itself only where the item is
explicitly owned by Opus.

| Owner                   | Model    | Gets these items                                                                                                                                       |
| ----------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Opus** (this session) | `opus`   | Type/interface design, integration wiring, anything with an unresolved mechanism (CDP metrics, coverage attribution), all gate reviews and plan upkeep |
| **Sonnet**              | `sonnet` | Implementation against an interface that already exists — most feature items                                                                           |
| **Haiku**               | `haiku`  | Mechanical work: boilerplate, config plumbing, fixtures, docs prose, pure one-function helpers                                                         |

**Briefing contract** — every delegated task must carry: the exact file paths to
write, the interfaces/types it must conform to (paste them, don't make the agent
hunt), the acceptance criteria from this file, and "match the idiom of
`../structurelint`". Agents return code; the orchestrator reviews before gating.

Cost note: no `general-purpose` fan-out for exploration in this repo — it's small
enough to read directly.

---

## Gate policy

A gate runs after a **logically connected group** of items, not after every file —
gating a half-wired module wastes tokens on churn.

| Gate | Runs after | What runs                                                                                                                                            |
| ---- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1   | M1         | `testing-gate` on `format.ts`, `cli.ts` → then `qoq gate`                                                                                            |
| G2   | M2 + M3    | `testing-gate` on `config.ts`, `helpers/*` → then `qoq gate`                                                                                         |
| G3   | M4         | `qoq gate` on `vite.ts` + build config (plugin behaviour is covered by M5's integration tests)                                                       |
| G4   | M5         | `testing-gate` on `build/*` → then `qoq gate`                                                                                                        |
| G5   | M6         | `testing-gate` on `run/*` (integration, against `fixtures/demo-app`) → then `qoq gate`                                                               |
| G6   | M7 + M8    | `testing-gate` on `helpers/stats.ts`, `report/diff.ts`, `report/json.ts`, `profile.ts` → then `qoq gate`                                             |
| G7   | M9         | `testing-gate` on `report/svg.ts`, `report/html.ts` → then `qoq gate`                                                                                |
| G8   | M10 + M11  | full `npm run qoq:check && npm test && npm run build`                                                                                                |
| G9   | M12        | `testing-gate` → `qoq gate`                                                                                                                          |
| G10  | M13        | `testing-gate` on `vite.ts` + `helpers/peer-deps.ts` (no M4-style follow-on milestone to defer to this time) → then `qoq gate` — **PASS 2026-07-28** |

**Rule:** a milestone is not `done` until its gate is green. If a gate fails, fix
before moving on — never carry a red gate into the next milestone.

---

## Milestones in detail

### M0 — Docs & baseline · S · Opus · done

| #   | Item                                                                                         | Size | Owner | Status |
| --- | -------------------------------------------------------------------------------------------- | ---- | ----- | ------ |
| 0.1 | `PRODUCT.md` — what the tool does, scope, non-goals                                          | S    | Opus  | done   |
| 0.2 | `CLAUDE.md` — slim dev context, pointers not prose                                           | S    | Opus  | done   |
| 0.3 | `DETAILED_PLAN.md` — this file                                                               | S    | Opus  | done   |
| 0.4 | Delete source `react-compiler-profiler-implementation-plan.md` (and stray empty `prompt.md`) | XS   | Opus  | done   |

---

### M1 — Types, format, CLI shell · M · G1

The contract everything else builds against. Types first, deliberately Opus-owned.

| #   | Item                                                                                                                                                                                                                                                                                                                                 | Size | Owner  | Status |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- | ------ | ------ |
| 1.0 | Runtime deps installed: `@ladamczyk/qoq-utils`, `cac`, `cosmiconfig`, `picocolors` (scaffold had none)                                                                                                                                                                                                                               | XS   | Opus   | done   |
| 1.1 | `src/types.ts` — full surface: `IProfilerConfig`/`IResolvedConfig`, `IScenario`, `TStep` (discriminated union over the 5 actions), `IThresholds`, `ICooldown`, `IMetrics`, `IScenarioMeasurement`, `IBuildMeasurement`, `IScenarioResult`, `IDelta`, `ICoverage`, `IReport`, `IProfileOptions`, `IProfileResult`, `IValidationError` | M    | Opus   | done   |
| 1.2 | `src/format.ts` — `format(result, json = false)`: colorized summary or JSON. Pure.                                                                                                                                                                                                                                                   | S    | Sonnet | done   |
| 1.3 | `src/cli.ts` — `cac('react-compiler-profiler')`, no `--config` (root discovery), `--runs`, `--aggregate`, `--out`, `--json`; try/catch → `EExitCode`. Plus `src/profile.ts` stub throwing "not implemented" so the CLI compiles and its error path is real.                                                                          | S    | Sonnet | done   |
| 1.4 | `src/index.ts` — barrel, exports what exists so far                                                                                                                                                                                                                                                                                  | XS   | Sonnet | done   |

**Acceptance:** `npm run build` produces all three outputs; `npm run dev -- --help`
prints usage; `format()` has tests for pass / findings / json paths.

---

### M2 — Config load & validate · M · G2

| #   | Item                                                                                                                                                                                                                                                                                               | Size | Owner  | Status |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------ | ------ |
| 2.1 | `src/config.ts` — **reinstall `cosmiconfig` first** (removed in M1: knip fails the gate on a dependency nothing imports yet). Discovery of `profiler.config.{ts,js,mjs,cjs}` at project root, `searchStrategy: 'project'`, returns default export. No `--config` override (mirrors structurelint). | S    | Sonnet | done   |
| 2.2 | `src/helpers/validate.ts` — hand-rolled validation of the whole config tree. Path-precise messages (`scenarios[1].steps[0].selector is required for action "click"`). Collect **all** errors, don't bail on the first.                                                                             | M    | Sonnet | done   |
| 2.3 | Defaults + merge — `DEFAULT_RUNS`, `DEFAULT_THRESHOLDS`, `DEFAULT_COOLDOWN`, `DEFAULT_OUT_DIR`; CLI flags override config, config overrides defaults                                                                                                                                               | S    | Haiku  | done   |

**Acceptance:** valid fixture config loads and normalizes; each invalid-config case
produces a specific message; missing config file gives a usage-level error naming
the expected filenames.

---

### M3 — Preflight: peer deps & ports · S · G2

| #   | Item                                                                                                                                                                                                      | Size | Owner | Status  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ----- | ------- |
| 3.1 | `src/helpers/peer-deps.ts` — resolve `playwright` and `babel-plugin-react-compiler` **from the target project cwd**. Missing → error naming the package and the exact `npm i -D` command. Never installs. | S    | Haiku | done    |
| 3.2 | ~~`src/helpers/ports.ts` — allocate a free ephemeral port (bind `:0`, read back, release). Per D5.~~ Built, then **deleted in M6**: M5.2 binds `:0` directly, so it never had a production caller.        | XS   | Haiku | dropped |

**Acceptance:** peer-dep check is unit-tested against a temp dir with/without the
packages; port helper never returns the same port twice in a tight loop.

#### Post-v1 amendment — `vite` is required, versions are checked

Two gaps in 3.1, both closing the same hole (2026-07-25):

- **`vite` joined `REQUIRED_PEER_DEPS`.** `build/build.ts` imports it at module
  scope, so a project without Vite got a bare `ERR_MODULE_NOT_FOUND` mid-build
  instead of the preflight's install command.
- **The preflight now checks versions, not just resolvability.** Optional peers are
  invisible to npm's range enforcement, so a project on `vite@7` or
  `@vitejs/plugin-react@4` installed clean and failed deep in the build. The ranges
  live in `PEER_DEP_RANGES`, string-for-string the same as `package.json`
  (a test asserts the two are equal, so they cannot drift), with a hand-rolled
  caret comparator — same "no dependency for a small, knowable problem" call as
  hand-rolled config validation. It reports a mismatch **only when certain**: a
  package that is missing, carries no declared range, or whose version can't be
  parsed is skipped rather than blocking a run.

---

### M4 — Vite plugin + build wiring · M · G3

| #   | Item                                                                                                                                                                                                                                                                           | Size | Owner | Status |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- | ----- | ------ |
| 4.1 | `src/vite.ts` — `async reactCompilerToggle(options)`. Returns `@rolldown/plugin-babel` carrying `reactCompilerPreset()` when enabled, a named no-op marker when not; asserts the peer chain **before** importing it, so a missing package reports the install command. Per D7. | M    | Opus  | done   |
| 4.2 | `rollup.config.js` third output + `package.json` `exports['./vite']` + optional `peerDependencies`; knip entry updated in `qoq.config.js`                                                                                                                                      | S    | Opus  | done   |
| 4.3 | `fixtures/demo-app/` — minimal React + Vite app with two routes and a component that re-renders more than it needs to (so the compiler has something to fix)                                                                                                                   | M    | Opus  | done   |

**Acceptance — both met, verified by hand (M5's integration tests automate them):**
building the fixture with the toggle off vs. on gives 19 vs. 21 modules and
492.85 kB vs. 496.43 kB, with `react/compiler-runtime` and the compiler's rewritten
`ExpensiveList = (t0) => {` signature present only in the on-build; `enabled: true`
against a root without the chain throws
`npm i -D @vitejs/plugin-react @rolldown/plugin-babel @babel/core babel-plugin-react-compiler`.

#### D7 — why the plan's original mechanism could not be built

4.1 was specified as "adds/omits `babel-plugin-react-compiler` in the React
plugin's babel pipeline". **That pipeline no longer exists.** `@vitejs/plugin-react`
v6 transforms with oxc; its options are only `include` / `exclude` /
`jsxImportSource` / `jsxRuntime` / `reactRefreshHost` — there is no `babel` option
and no `api.reactBabel` hook to extend. The supported route is now its exported
`reactCompilerPreset()` helper fed into `@rolldown/plugin-babel`.

Consequences, all already applied:

- The plugin is **async** — it dynamically imports two packages that belong to the
  target project. Vite accepts a `Promise<PluginOption>` in `plugins`, so this
  costs the consumer nothing.
- The peer chain grew from one package to four, so `helpers/peer-deps.ts` gained
  `COMPILER_PEER_DEPS` and both its functions take an explicit package list
  (defaulting to the CLI's own `REQUIRED_PEER_DEPS` — existing callers unchanged).
- The check runs at config time rather than in `buildStart` as the plan said:
  it has to precede the dynamic import that would otherwise fail first with a bare
  module-resolution error. Same message, sooner.
- Every `peerDependencies` entry is marked **optional**, because npm 7+ auto-installs
  non-optional peers — which would break the "never auto-install, fail fast with the
  command" rule in `CLAUDE.md`.
  → **Never true, and now deliberately not the policy — see D11.** `package.json`
  never carried a `peerDependenciesMeta` block, so 1.0.0 shipped required peers
  while this note, `README.md` and the `PEER_DEP_RANGES` doc comment all asserted
  the opposite. The docs were corrected to match the manifest rather than the
  reverse.
- **Supported stack is Vite 8 + `@vitejs/plugin-react` 6 only.** Supporting the v4
  Babel pipeline as well would roughly double the plugin's surface; nobody asked for
  it, so it is not built. Revisit only if a real consumer is on v4.
  → **Superseded by D10** (M13, 2026-07-28): v5 is supported too. The "double the
  surface" estimate was wrong by an order of magnitude — the v5 branch is one
  `readPeerDepMajor` call and a nine-line plugin object, because `api.reactBabel`
  does the work `@rolldown/plugin-babel` has to be wired up to do. The rest of this
  section still describes the v6 path exactly.

---

### M5 — Build ×2 & serve · M · G4

| #   | Item                                                                                                                                                                                                             | Size | Owner  | Status |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------ | ------ |
| 5.1 | `src/build/build.ts` — invoke Vite programmatically twice, `REACT_COMPILER_ENABLED` + `outDir` per pass, into `<outDir>/builds/compiler-off` and `…/compiler-on`. Surface build failures with which pass failed. | M    | Sonnet | done   |
| 5.2 | `src/build/serve.ts` — static file server over a built dir on an ephemeral port, SPA fallback to `index.html`, returns `{ baseUrl, close() }`                                                                    | M    | Sonnet | done   |

**Acceptance — met.** `src/build/build.test.ts` and `serve.test.ts` build
`fixtures/demo-app` both ways and serve the real output: `fetch(baseUrl)` returns
the app HTML, the hashed entry bundle resolves, and `close()` frees the port
(verified by re-binding it).

#### Deviations from the item text

- **Builds land under `<outDir>/builds/`, not `dist/`.** Writing to the app's own
  `dist/` would clobber the consumer's build output, which contradicts "never
  modifies your app source" in `PRODUCT.md`. Default is therefore
  `.react-compiler-profiler/builds/compiler-{off,on}`, and a test asserts the
  fixture's `dist/` is never created.
- **`serve.ts` binds `:0` directly instead of calling `helpers/ports.ts`.**
  Allocating a port, releasing it, and then binding it is a time-of-check race;
  binding `:0` and reading the port back cannot race. This still satisfies D5
  ("ephemeral / dynamically allocated"), but it left **`helpers/ports.ts` with no
  production caller**, so M6 deleted the file and its test rather than keep a module
  alive only to satisfy knip.

---

### M6 — Playwright runner & metrics · L · G5

The riskiest milestone. 6.2 is Opus-owned because the render-count mechanism is the
plan's main open question.

| #   | Item                                                                                                                                                                                                                               | Size | Owner  | Status |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------ | ------ |
| 6.1 | `src/run/steps.ts` — the 5 actions → literal Playwright calls, one small mapping. Unknown action → validation error (should already be caught in M2).                                                                              | S    | Sonnet | done   |
| 6.2 | `src/run/metrics.ts` — page-level capture: paint timing, load timing, total render count. Mechanism decided and recorded as **D8** (D7 was already taken by the compiler toggle).                                                  | L    | Opus   | done   |
| 6.3 | `src/run/runner.ts` — for a `baseUrl`: launch browser, per scenario `goto(route)` → steps → `delayAfterMs` → capture → `cooldown.betweenScenariosMs`; repeat `runs` times; return raw per-run metrics (no aggregation — that's M7) | M    | Sonnet | done   |

**Acceptance — met.** 27 tests across `run/*`. `runBuild` returns stable-shaped
metrics for the fixture across repeated runs; a broken selector records
`Scenario "<name>" failed: …`, leaves the other scenario's runs clean, and is not
retried on later runs. `runBuild` owns its browser and closes it in a `finally`,
asserted via the launched instance's `isConnected()`.

#### D8 — how renders are counted

`metrics.ts` installs a **stand-in React DevTools global hook** via
`page.addInitScript`, then counts, in `onCommitFiberRoot`, every fiber in the
committed tree that carries React's `PerformedWork` flag (`beginWork` sets it on
each fiber that actually re-ran; `createWorkInProgress` clears it on each fiber it
clones). Host fibers (`div`, text, fragments) are skipped — they are DOM work, not
React renders. A subtree React bailed out of still points at the previous tree's
children, whose flags are two commits stale, so the walk does not descend into it.

Why this one:

- **It needs nothing from the app under test.** No `<Profiler>` wrapper, no source
  edits, no injected build instrumentation — which matters because the thing being
  measured is the consumer's own production build. The fixture's
  `__RENDER_COUNT__` / `__RENDER_LOG__` counters were only ever a bootstrapping
  crutch; they now serve as an **independent oracle** the tests check the fiber walk
  against, and they agree exactly.
- **`addInitScript` runs before `react-dom` initialises.** `react-dom` reads
  `__REACT_DEVTOOLS_GLOBAL_HOOK__` once, at module init — install it any later and
  the hook is simply never called. Playwright re-runs init scripts on every
  navigation, so counters reset per document, which is what a `goto` step should
  mean. (A hash-only navigation is same-document and correctly does _not_ reset.)
- **Per-component attribution falls out for free** (`IPageCapture.byComponent`),
  which is what M9.3 coverage needs. This is _not_ D4's per-component timing — no
  timing is attributed, only render counts, so the stretch goal M12 stands.
- **Capture throws when React never injected** rather than reporting
  `renderCount: 0`. A silent zero on both sides reads as a legitimate "no
  difference" result, which is the worst possible failure mode for this tool.

Rejected: the `<Profiler>` API (needs a root wrapper in the app, and production
`react-dom` strips profiling unless the build aliases `react-dom/profiling`);
React's `performance.measure` marks (development-only); app-side counters (needs
source edits — the crutch above).

**Follow-on for M9.3:** `capturePage` already returns `byComponent`, but
`IScenarioMeasurement` has no field to carry it, so `runner.ts` currently discards
it. 9.3 needs an additive field on that type rather than a new mechanism.

---

### M7 — Stats, diff & JSON report · M · G6

| #   | Item                                                                                                                  | Size | Owner  | Status |
| --- | --------------------------------------------------------------------------------------------------------------------- | ---- | ------ | ------ |
| 7.1 | `src/helpers/stats.ts` — `mean` / `median` / `trimmed` over N runs, per D6                                            | S    | Haiku  | done   |
| 7.2 | `src/report/diff.ts` — aggregate both sides, compute `renderCountPct` / `paintTimeMs` deltas, flag against thresholds | M    | Sonnet | done   |
| 7.3 | `src/report/json.ts` — emit `report.json` in the documented shape (`meta`, `scenarios`, `coverage`)                   | S    | Haiku  | done   |

**Acceptance:** diff is unit-tested with hand-built metric sets, including
zero-delta, improvement, and regression cases; JSON output matches the shape in
`PRODUCT.md`.

#### Semantics settled for 7.2

- **`flagged` means "meaningful change", in _either_ direction** — not "regression".
  `IThresholds` says "at or beyond these values", and `format.ts` already colors a
  flagged scenario by whether it is an improvement, so an improvement large enough
  to cross a threshold is a finding too. Exit code `1` therefore means "there is
  something to look at", the linter reading of `EExitCode`, not "the compiler made
  things worse".
- **A zero baseline gives a percentage of `0` or `±100`.** `renderCountPct` divides
  by the compiler-off render count, so a zero baseline has no honest percentage.
  `Infinity`/`NaN` would serialize to `null` and poison the JSON, so: equal sides →
  `0`, otherwise `±100`, which still crosses any sane threshold. A real page cannot
  hit this — `capturePage` throws when React never rendered — so this is a
  defensive corner, not a supported result.
- **Nothing is rounded.** `report.json` is the source of truth and keeps the raw
  floats; `format.ts` already rounds for display.
- **A failed scenario is never flagged.** It carries `error`, no `delta`, and
  `flagged: false` — `IProfileResult.passed` accounts for failures separately, so
  folding them into `flagged` would double-count them.

---

### M8 — Orchestrator wiring · M · G6 · Opus

| #   | Item                                                                                                                                                                                        | Size | Owner | Status |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ----- | ------ |
| 8.1 | `src/profile.ts` — `profile(options): Promise<IProfileResult>`: load config → preflight → build ×2 → serve+run off → cooldown → serve+run on → diff → emit. No printing, no `process.exit`. | M    | Opus  | done   |
| 8.2 | `src/index.ts` — final public API barrel + type re-exports                                                                                                                                  | XS   | Opus  | done   |
| 8.3 | `src/cli.ts` — wire to the real `profile()`, exit `1` when any scenario is flagged                                                                                                          | S    | Opus  | done   |

**Acceptance:** end-to-end run against `fixtures/demo-app` produces a real
`report.json`; teardown is guaranteed (servers/browsers closed) even on failure.

---

### M9 — HTML report · L · G7

| #   | Item                                                                                                                                                               | Size | Owner  | Status |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- | ------ | ------ |
| 9.1 | `src/report/svg.ts` — inline SVG horizontal bar charts, sorted by gain, accessible labels. Per D3.                                                                 | M    | Sonnet | done   |
| 9.2 | `src/report/html.ts` — single self-contained file: inline CSS, inline SVG, embedded JSON. Overview (coverage) + Results (charts, drill-down). No network requests. | L    | Sonnet | done   |
| 9.3 | Coverage collection — which components the scenarios actually exercised vs. never touched. Discovery mechanism recorded as **D9**.                                 | M    | Opus   | done   |

**Acceptance — met.** `src/profile.test.ts` opens the _real_ generated
`report.html` in Chromium over `file://` and asserts zero console errors and zero
non-`file://` requests; `html.test.ts` covers 1 and 20 scenarios, an all-failed
report, and the escaping cases. Verified by eye in both light and dark themes.

#### D9 — how "total components" is decided

Coverage needs two sets. The **measured** set is exact: React tells us which
components rendered (D8's fiber walk), and `runner.ts` now unions those names per
scenario onto `IScenarioMeasurement.components`. The **contained** set cannot come
from the runtime at all — a component nothing rendered leaves no trace — so it is
read from the source.

`report/coverage.ts` scans the app's `.jsx`/`.tsx` files for exported bindings that
_look like_ components: an initial capital plus at least one lower-case letter and
no underscore, which admits `Dashboard` and rejects `MAX_ROWS` and `formatLabel`.
It handles `export function`, `export const`, and `export { X as Y }` (the published
name is what a render tally would show). `node_modules`, `dist`, `build`,
`coverage`, and dot-directories — including the profiler's own output — are never
walked.

**This is an estimate and is documented as one.** Proving a function returns JSX
needs a real parser, and adding one contradicts the hand-rolled posture D2 and D3
already set for this package. The failure modes are bounded and in the safe
direction: a PascalCase non-component export inflates the denominator (coverage
looks worse than it is), and a dynamically-created component is missed. A
component that rendered but was never discovered is still counted in
`totalComponents`, so the report can never claim to have measured more components
than exist.

**Consequence for M12:** `IScenarioMeasurement.components` carries names only, not
per-component render counts. `capturePage` has the counts (`IPageCapture.byComponent`)
if the stretch goal ever wants them; nothing is lost, it just is not plumbed.

---

### M10 — Determinism hardening · S · G8

| #    | Item                                                                                  | Size | Owner | Status   |
| ---- | ------------------------------------------------------------------------------------- | ---- | ----- | -------- |
| 10.1 | `--runs=N` (default 3) and `--aggregate` wired end to end                             | S    | Opus  | **done** |
| 10.2 | Warn in output when run-to-run variance is high enough to make the verdict unreliable | S    | Opus  | **done** |
| 10.3 | Document recommended local-run conditions; state plainly it is not a CI gate          | XS   | Opus  | **done** |

**10.1** was mostly already wired; added a comparative `diffScenarios` test proving
`--aggregate` (mean vs median on the same multi-run input) changes the _numbers_, not
just `report.meta`. **10.2** added `coefficientOfVariation` to `helpers/stats.ts`,
a new pure `report/variance.ts` (`collectVarianceWarnings`, CV > 20% on `renderCount`
or `paintTimeMs`, per scenario+build), `warnings: string[]` on `IProfileResult`
(top-level — `report.json` untouched), printed by `format.ts` in yellow. **Advisory
only**: never touches `passed` or the exit code. **10.3** folded into the README's
"Interpreting results — not a CI gate" section (recommended conditions + the caveat
that default `runs: 3` makes the variance estimate itself coarse).

---

### M11 — Docs & release readiness · M · G8

| #    | Item                                                                                                | Size | Owner | Status   |
| ---- | --------------------------------------------------------------------------------------------------- | ---- | ----- | -------- |
| 11.1 | `README.md` — install, quickstart, config reference, CLI options, exit codes                        | M    | Opus  | **done** |
| 11.2 | `AGENTS.md` — consumer-facing agent context, structurelint's as the template                        | M    | Opus  | **done** |
| 11.3 | `CLAUDE.md` — refresh Architecture to match what actually shipped                                   | S    | Opus  | **done** |
| 11.4 | `package.json` — description, keywords, `files`; drop the "placeholder scaffold" wording everywhere | XS   | Opus  | **done** |

**Process deviation from the owner column:** M11 (and M10) were authored directly by
Opus rather than delegated to Haiku/Sonnet. The user was present and approved
proceeding; the full repo context was already loaded, so cold-briefing a subagent to
re-derive it for docs would have cost more than it saved. Docs are accurate to the
shipped surface. README also carries a user-requested note that the project was "vibe
coded" with Claude Code. `package.json` `files` was left as-is (`bin`, `lib`,
`AGENTS.md`) — correct; npm includes `README`/`LICENSE`/`package.json` automatically.

**Acceptance:** G8 green — `qoq:check`, `test`, and `build` all pass from clean.
**Met:** `qoq:check` clean, 278/278 tests, `tsc --noEmit` clean, build + smoke pass.

---

### M12 — Stretch: per-component metrics · XL · G9 · post-v1

Not started until v1 ships. **Spike first, then plan** — do not open this as an
implementation task.

| #    | Item                                                                                                      | Size | Owner  | Status |
| ---- | --------------------------------------------------------------------------------------------------------- | ---- | ------ | ------ |
| 12.1 | Spike: React DevTools profiling hook vs. injected build instrumentation — write up the tradeoff, pick one | L    | Opus   | todo   |
| 12.2 | Implement per-component render attribution behind the chosen mechanism                                    | XL   | Opus   | todo   |
| 12.3 | Extend report JSON + HTML with per-component drill-down                                                   | L    | Sonnet | todo   |

---

### M13 — Vite 7 / plugin-react v5 support · M · G10 · post-v1 · **done**

D7 chose "Vite 8 / plugin-react 6 only" and explicitly flagged the alternative:
"revisit only if a real consumer is on v4." No consumer had asked; this milestone
was scoped ahead of one, on the strength of "broad support" as a stated product
goal, and built on 2026-07-28 on the user's "proceed with plan" — the caveat
stands recorded: **nothing here was pulled by a real user's need.**

`@vitejs/plugin-react` v5 still carries the old Babel pipeline `@vitejs/plugin-react`
v6 dropped: a `babel` option and an `api.reactBabel` hook other plugins can use to
mutate the babel config react() will run. v6 has neither — hence D7's
`@rolldown/plugin-babel` + `reactCompilerPreset()` detour. Confirmed against the
published `@vitejs/plugin-react@5.2.0` type defs and npm's peer metadata: v5's own
`peerDependencies` are `"vite": "^4.2.0 || ^5.0.0 || ^6.0.0 || ^7.0.0"`, so pinning
`@vitejs/plugin-react` back to v5 is what actually buys Vite 7 support — widening
this package's own `vite` peer range alone would not, since v6 rejects Vite 7.

| #    | Item                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Size | Owner  | Status                    |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------ | ------------------------- |
| 13.1 | `src/vite.ts` — sniff the installed `@vitejs/plugin-react` major (read its `package.json` from the target root, already resolvable the way `peer-deps.ts` resolves others); branch `reactCompilerToggle`. v6 path unchanged. v5 path imports `babel-plugin-react-compiler` directly (no `@rolldown/plugin-babel`, no `reactCompilerPreset`) and returns a plugin whose `api.reactBabel(babelConfig)` hook pushes `['babel-plugin-react-compiler', presetOptions]` into `babelConfig.plugins`. | M    | Opus   | **done**                  |
| 13.2 | `src/helpers/peer-deps.ts` — split `COMPILER_PEER_DEPS` into two range sets keyed by the v13.1 branch (v6 set unchanged; v5 set drops `@rolldown/plugin-babel`, widens `vite` to include `^7`, keeps `@babel/core`/`babel-plugin-react-compiler`). `assertPeerDeps`'s signature already takes an explicit list — no interface change.                                                                                                                                                         | S    | Sonnet | **done**, narrower        |
| 13.3 | `package.json` — widen `peerDependencies`: `vite` to `^7 \|\| ^8`, `@vitejs/plugin-react` to `^5 \|\| ^6`; `@rolldown/plugin-babel` stays optional, v6-path-only.                                                                                                                                                                                                                                                                                                                             | XS   | Haiku  | **done**                  |
| 13.4 | Tests — new `src/vite.test.ts` (none exists today; D7's acceptance was verified by hand) covering both branches against mocked modules, plus `peer-deps.test.ts` cases for the v5 range set.                                                                                                                                                                                                                                                                                                  | S    | Sonnet | **done**                  |
| 13.5 | Fixture check — by-hand verification against a `vite@7` + `@vitejs/plugin-react@5` install, same evidence shape as D7's acceptance note (module count / bundle size / rewritten signature present only in the on-build). Default to reusing `fixtures/demo-app` with swapped lockfile versions rather than a second fixture tree — open only if the shared fixture can't express both pipelines at once.                                                                                      | S    | Haiku  | **done**, scratch project |
| 13.6 | Docs — record the outcome as **D10** in § Locked decisions (supersedes D7's "only" framing without deleting the historical reasoning); update Resume-here.                                                                                                                                                                                                                                                                                                                                    | XS   | Opus   | **done**                  |

**What was built differently from the scope above.** Three deviations, all
narrowing:

- **13.2 is one range map, not two.** `PEER_DEP_RANGES` stayed flat and widened to
  the union (`vite: ^7 || ^8`, `@vitejs/plugin-react: ^5 || ^6`); only the
  **package list** forks, as `COMPILER_PEER_DEPS_V5`. Two maps would have meant
  duplicating four unchanged ranges and breaking the character-for-character
  package.json pin test to catch one case — a v6 user on Vite 7 — that
  `@vitejs/plugin-react` v6's own `vite: ^8` peer already reports. Documented in
  the `PEER_DEP_RANGES` doc comment.
- **`@babel/core` is gone from both lists and from `peerDependencies`.** Nothing
  here ever imports it, and both pipelines supply it: `@rolldown/plugin-babel`
  declares it a **non-optional peer** (so npm installs it — measured: a bare
  `npm i @rolldown/plugin-babel` pulls `@babel/core@8.0.0-rc.4` and `rolldown`),
  and `@vitejs/plugin-react@5` declares it a plain **dependency**. Measured both
  ways: a v5 project that never installs it builds byte-identically (same
  `index-DBQ1AHNk.js`, 563.48 kB), and so does a v6 one. The old `^7.29.0` floor
  was `@rolldown/plugin-babel`'s number, unlowerable and not ours to restate.
  Keeping it would also have rejected a working pnpm v5 install, where v5's own
  copy isn't hoisted into view. **Note for whoever swaps the hand-rolled
  `satisfiesRange` for real `semver`:** npm resolves that peer to `8.0.0-rc.4`,
  which strict semver rejects against `^8.0.0` — the current parser passes it only
  because it discards prerelease tags.
- **Contrast — `@rolldown/plugin-babel` is still checked, just not declared.**
  `@vitejs/plugin-react@6` peers it `{ optional: true }`, so no installer brings it
  along; measured (`npm i vite@8 @vitejs/plugin-react@6` leaves it absent). The
  "someone else installs it" argument does **not** transfer — it stays in
  `COMPILER_PEER_DEPS` and in `PEER_DEP_RANGES` so the preflight names it. See D11
  for why it is nonetheless absent from `peerDependencies`.

#### D11 — peer declaration policy, measured

Three configurations were installed into a real `vite@7` + `@vitejs/plugin-react@5`
project, using a tarball of this package with the manifest edited each time:

| `peerDependencies` contains     | `peerDependenciesMeta` | Result                                                                                                                                  |
| ------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| all five, incl. `@rolldown/…`   | all optional           | installs, nothing added — the user installs every peer by hand                                                                          |
| all five, incl. `@rolldown/…`   | **absent**             | **hard ERESOLVE, nothing written at all** — see below                                                                                   |
| four, `@rolldown/…` **omitted** | absent                 | installs; npm adds `playwright@1.62.0` + `babel-plugin-react-compiler@1.0.0`, keeps their `vite@7.3.6` and `@vitejs/plugin-react@5.2.0` |

The failure in row 2:

```
npm error Conflicting peer dependency: vite@8.1.5
npm error   peerOptional vite@"^8.0.0" from @rolldown/plugin-babel@0.2.3
npm error     peer @rolldown/plugin-babel@"^0.2.0" from @ladamczyk/react-compiler-profiler
```

A required peer pulls in that peer's _own_ preferences. `@rolldown/plugin-babel`
wants Vite 8, so declaring it makes this package **uninstallable next to Vite 7** —
it would undo M13 at the manifest level. Row 3 is what shipped: the four packages
every consumer needs are ordinary required peers, and the one conditional package is
not declared at all, only checked.

**Consequence to know.** With peers required, a consumer on an unsupported version
now fails at `npm install` with npm's ERESOLVE text instead of at preflight with
this tool's message. That is earlier but uglier, and it is the trade accepted here.
`assertPeerDeps` still runs and is still the only thing that reports
`@rolldown/plugin-babel`, workspace layouts that hide a package from this one, and
anything installed with `--legacy-peer-deps`.

- **13.1 pushes the plugin name, not an imported module.** Babel resolves
  `'babel-plugin-react-compiler'` from the build's cwd, i.e. the target project —
  the same place an import would have found it, minus the CJS interop.
- **13.5 used a throwaway project, not `fixtures/demo-app`.** The fixture pins
  `root` at the repo so it resolves the repo's own v6 chain; expressing v5 there
  meant a second lockfile in a directory that deliberately has no `package.json`.
  A scratch install of `vite@7` + `@vitejs/plugin-react@5.2.0` consuming the built
  `lib/vite.mjs` proved the same thing and left no fixture to maintain. **The
  committed suite therefore never exercises the v5 path against a real
  plugin-react** — `vite.test.ts` covers the branch, not v5's hook contract. If v5
  support ever needs to be regression-proof, that scratch project is the thing to
  promote into a fixture.

Delegation: none. Everything ran in the orchestrating session — the surface was
four files and the session's tool policy has agent spawning off. The cost note
below stands for milestones that do fan out.

**Acceptance — met 2026-07-28.** Against `vite@7.3.6` + `@vitejs/plugin-react@5.2.0`
with the fixture's own app: **32 → 37 modules**, **559.71 → 563.48 kB**, and
`const ExpensiveList = ({ items, onSelect }) =>` in the off-build vs
`const ExpensiveList = (t0) => { const $ = compilerRuntimeExports.c(7);` in the
on-build — same evidence shape as D7. `enabled: true` against a v5 root missing the
chain throws `npm i -D @babel/core babel-plugin-react-compiler`, with no
`@rolldown/plugin-babel` in it.

---

## Session log

Newest first. One line per session: what shipped, what gate ran, where it stopped.

| Date       | Shipped                                                                                                                                                                                                                                                                                                                                                                                                                                       | Gate                                                                                                                       | Stopped at    |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 2026-07-28 | **D11 — peer declaration policy.** `@babel/core` dropped from `peerDependencies` and both chains (every pipeline supplies it); `peerDependenciesMeta` removed, so the four common peers install with the package; `@rolldown/plugin-babel` undeclared but still preflight-checked, because declaring it ERESOLVE-fails Vite 7. Verified by installing a real tarball into `vite@7`+`plugin-react@5` and `vite@8`+`plugin-react@6` projects    | `qoq --check`, 303/303, build, smoke                                                                                       | M12 (stretch) |
| 2026-07-28 | **M13 + D10** — `reactCompilerToggle()` branches on the installed `@vitejs/plugin-react` major (v5 → its own `api.reactBabel` hook, v6 → D7's route), `COMPILER_PEER_DEPS_V5` + `readPeerDepMajor`, peer ranges widened to `vite ^7 \|\| ^8` / `plugin-react ^5 \|\| ^6`, `test-support/fake-project.ts` extracted, new `src/vite.test.ts`; 9 new tests, 302 total. Verified by hand against a real `vite@7.3.6` + `plugin-react@5.2.0` build | G10 **PASS** (`qoq --check`, 302/302, build, smoke)                                                                        | M12 (stretch) |
| 2026-07-25 | **v1.0.0 released** — committed the variance + preflight work, pointed `release.config.js` at `master` (it named `main`), reworded a commit body whose `high-variance` parsed as a `GH-` issue ref, dry-ran, then `publish:full`: npm, tag `v1.0.0`, GitHub release                                                                                                                                                                           | pre-push **PASS** (`qoq --check`, 293/293, build, smoke)                                                                   | Post-v1       |
| 2026-07-25 | Preflight hardening — `vite` added to `REQUIRED_PEER_DEPS` (`build.ts` imports it at module scope), plus `PEER_DEP_RANGES` + `findUnsupportedPeerDeps` so optional peers get a version check npm never runs; README/AGENTS updated; 15 new tests, 293 total                                                                                                                                                                                   | `qoq --check` + `tsc` clean; Playwright browsers not installed locally, so `runner`/`metrics`/`profile` suites did not run | v1 release    |
| 2026-07-25 | **M10 + M11** — variance warnings (`stats.coefficientOfVariation`, `report/variance.ts`, `warnings` on the result), aggregate-changes-numbers test, README/AGENTS/CLAUDE/package docs; 20 new tests, 278 total. User approved flagged-semantics live. `.react-compiler-profiler` gitignored                                                                                                                                                   | G8 **PASS**                                                                                                                | v1 release    |
| 2026-07-23 | Packaging fix — `rollup.bin.js` bundled peer deps, so `bin/cli.js` had never run; `npm run smoke` added to `husky:pre-push`                                                                                                                                                                                                                                                                                                                   | build **PASS**                                                                                                             | M10.1         |
| 2026-07-23 | M9 — coverage collection + D9 (Opus), `report/svg.ts` and `report/html.ts` (Sonnet); both reports now written; 45 new tests, 258 total                                                                                                                                                                                                                                                                                                        | G7 **PASS**                                                                                                                | M10.1         |
| 2026-07-23 | M7 + M8 — `helpers/stats.ts` + `report/json.ts` (Haiku), `report/diff.ts` (Sonnet), `profile.ts` wired end to end (Opus); 57 new tests, 213 total                                                                                                                                                                                                                                                                                             | G6 **PASS**                                                                                                                | M9.3          |
| 2026-07-23 | M6 — `run/metrics.ts` + D8 (Opus), `run/runner.ts` (Sonnet), `run/steps.ts` carried over; 23 new tests, 156 total; `ports.ts` deleted                                                                                                                                                                                                                                                                                                         | G5 **PASS**                                                                                                                | M7.1          |
| 2026-07-23 | M5 — `build/build.ts` + `build/serve.ts` (Sonnet), 27 integration tests against the fixture; 133 total                                                                                                                                                                                                                                                                                                                                        | G4 **PASS**                                                                                                                | M6.1          |
| 2026-07-23 | M4 — `vite.ts`, fixture demo-app, `/vite` subpath export; plan's 4.1 mechanism was obsolete → replaced, recorded as D7 (Opus)                                                                                                                                                                                                                                                                                                                 | G3 **PASS**                                                                                                                | M5.1          |
| 2026-07-23 | M2 + M3 — `config.ts` + `helpers/validate.ts` (Sonnet), `helpers/peer-deps.ts` + `ports.ts` (Haiku); 73 new tests, 103 total                                                                                                                                                                                                                                                                                                                  | G2 **PASS**                                                                                                                | M4.1          |
| 2026-07-23 | M1 — `types.ts` (Opus), `format.ts`/`cli.ts`/`profile.ts` stub/`index.ts` (Sonnet), 30 tests; 2 CLI defects fixed (see below)                                                                                                                                                                                                                                                                                                                 | G1 **PASS**                                                                                                                | M2.1          |
| 2026-07-23 | M0 — `PRODUCT.md`, `CLAUDE.md`, `DETAILED_PLAN.md`; source plan deleted                                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                          | M1.1          |

### Packaging defect found by running the built CLI (post-G7)

**`bin/cli.js` did not run at all.** `rollup.bin.js` externalized only
`dependencies`, so `vite` and `playwright` — both **peer** dependencies belonging
to the target project — were bundled in. The result was a 4.5 MB binary across six
chunks that died on startup with
`ERR_MODULE_NOT_FOUND: chromium-bidi`. `rollup.config.js` had externalized
`peerDependencies` since M0, with a comment explaining why; the bin config never
got the same treatment. Fixed; the bundle is now a single 30 KB file.

Nothing caught this because **nothing had ever executed the built binary** — the
unit tests mock `profile()` and the end-to-end test imports the TypeScript source.
There is now an `npm run smoke` (`node ./bin/cli.js --help`, which is enough to
force module resolution of the whole import graph) wired into `husky:pre-push`
after `build`.

Verified by hand afterwards, against `fixtures/demo-app`:

- a real run prints the per-scenario summary and coverage, and exits `1` because a
  scenario was flagged;
- from a directory with no peer dependencies installed, the preflight still wins
  the race and prints `npm i -D playwright babel-plugin-react-compiler`, exit `2`.
  (The static `import 'playwright'` in `runner.ts` does not pre-empt it: it
  resolves from the profiler's own `node_modules`, which is where a peer dep lands
  in a normal install.)

### Notes from G7

- **Two ESLint errors came from M9's own code, both mine.** `coverage.ts` split
  export clauses on `/\s+as\s+/`, whose backtracking is super-linear
  (`sonarjs/super-linear-regex`) — it now splits on plain whitespace and takes the
  last token, which is the published name either way. Threading component names
  through `runner.ts` pushed `runBuild` over the cognitive-complexity limit; the
  per-attempt body is now its own `attemptScenario`.
- **The report was reviewed by eye, not just asserted on.** Rendering a synthetic
  report (six scenarios, one failed, five unmeasured components) and screenshotting
  it light and dark caught two layout faults no test would have: the charts sat in
  a two-column grid that squeezed a 720-unit SVG to ~500px and shrank every label
  with it, and each `<svg>` then rendered at its intrinsic width inside a wider
  card, leaving dead space. Charts are now one per row and fill their card.
- **`svg.ts` gained label truncation in review.** A long scenario name overflowed
  the 160-unit label column and got clipped mid-word; the visible label is now
  truncated and the bar's `<title>` keeps the full name.
- **Advisory left standing:** JSCPD reports an 11-line clone between
  `html.test.ts` and `json.test.ts` — two independently written scenario fixtures
  that happen to share the same numbers. It is under threshold and `qoq --check`
  passes; extracting a shared fixture would couple two suites for no real gain.

### Notes from G6

- **Two defects caught in review, not by the tests.** `report/diff.ts` re-wrapped
  `measurement.error` in the same `Scenario "<name>" failed:` prefix the runner had
  already applied, so a real report would have said it twice; the message is now
  passed through verbatim and only the side label is added. `report/json.ts`
  returned `Promise.resolve()` around synchronous `writeFileSync`/`mkdirSync` — a
  promise-shaped API that still blocks — and now uses `node:fs/promises`.
- **A test was polluting the repo.** `json.test.ts` exercised a relative `outDir`
  from the default cwd, leaving a stray `relative-out-dir/report.json` in the
  project root on every run. It now chdirs into its temp dir first.
- **JSCPD found the one duplication worth removing.** Four suites each recomputed
  the fixture path with the same `import.meta.url` dance; that now lives in
  `src/test-support/fixture.ts`. The remaining clone it reports between test import
  blocks is a false positive — there is nothing to extract from an import list.
- **A timing test flaked at 697ms against a 700ms floor.** The pause tests are
  differential, and the margin was too tight for ~300ms of browser-launch variance.
  The pause is now 1000ms per scenario with the assertion at 60% of expected, so
  the floor sits clear of the noise rather than a hair above it.
- **M8's teardown-on-failure path is covered by inspection, not a test.** Forcing
  `runBuild` to throw from inside `profile()` needs the browser mocked, and
  observing that the server closed needs a handle the caller never sees. What is
  tested is the consequence that matters: a scenario that cannot run leaves the
  rest of the run intact and still produces a report.

### Notes from G5

- **6.1 arrived ungated.** `steps.ts` / `steps.test.ts` were written in a previous
  session but never linted: two `require-await` errors, a `_never` naming
  violation, and an `eslint-disable` for `no-await-in-loop` — a rule this project
  does not even enable. All fixed. Nothing was wrong with the logic.
- **The timing knobs are tested differentially.** `cooldown.betweenScenariosMs`
  and `delayAfterMs` are asserted as _elapsed minus a no-pause baseline_, not as an
  absolute lower bound: page loads dominate the wall clock, so a bare
  `elapsed >= pause` assertion would pass even if the pause were dropped entirely.
- **The short-`runs` case needed a purpose-built server.** A scenario can only fail
  _after_ succeeding if the app changes underneath it, which a static fixture never
  does. `runner.test.ts` therefore fronts the static server with one that passes
  assets through but serves a React-free document from the second load onward —
  the failure then lands in `capturePage`, so run 1 is recorded and run 2 fails.

### Defects found and fixed during G4

Both in the returned `src/build/serve.ts`, caught in review rather than by tests:

1. **The 500 handler could not respond.** `sendFile` wrote the `200` head _before_
   `await readFile(...)`, so a read that failed mid-response hit the catch with
   headers already sent — `writeHead(500)` would then throw `ERR_HTTP_HEADERS_SENT`
   and the socket would hang. Reads now complete before any header is written, and
   the handler checks `res.headersSent`.
2. **A malformed percent-encoding crashed the handler.** `decodeURIComponent('%ZZ')`
   throws; that surfaced as a 500 rather than a refusal. It now resolves to `null`
   and gets the same `403` as any other unusable path.

Also removed a `PASS_NAMES` map in `build.ts` that duplicated `BUILD_DIR_NAMES`
value-for-value.

### Deviations during M4

- **All three items went to Opus, not Sonnet/Haiku.** 4.1's mechanism turned out to
  be unresolved (D7), which the delegation policy puts in Opus's column; 4.2 and 4.3
  then depended directly on that decision — the `external` list, the optional
  `peerDependencies`, and the fixture's plugin wiring all follow from it — so
  briefing them out would have cost more than writing them.
- **No `testing-gate` run**, per the gate policy: G3 is `qoq gate` only, because
  plugin behaviour is covered by M5's integration tests. The peer-dep helper did
  change, so its existing suite was extended by hand (3 new tests).

### Deviations during M2 + M3

- **2.3 went to Sonnet, not Haiku.** The defaults and the merge function are four
  constants and one `resolveConfig` inside `config.ts` — splitting one file across
  two agents would have cost more in coordination than the item is worth.
- **Two orchestrator-side corrections after the agents returned.** `resolveConfig`
  left a relative `config.root` relative, so `outDir` resolved against a path that
  itself depended on the cwd; `root` is now absolutized first. `getFreePort`
  carried a redundant `AddressInfo` cast after its own type guard.

### Defects found and fixed during G1

Both in `src/cli.ts`, both caught by writing the tests rather than by review:

1. **Usage errors bypassed the error contract.** cac throws synchronously from
   `cli.parse()`, outside the action's `try`/`catch`, so `--runs` with no value
   printed a raw stack trace and exited `1` instead of the documented `2`.
   Fixed by extracting a `fail()` helper and wrapping `cli.parse()`.
2. **Failed scenarios were invisible in the summary** (`src/format.ts`). `passed`
   is false when a scenario errors, but the summary counted only _flagged_
   scenarios — an all-errors run printed a red "0 scenario(s) flagged", which
   reads as a pass. Now reports the failure count alongside.
