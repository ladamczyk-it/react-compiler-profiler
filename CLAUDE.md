# CLAUDE.md

Development guidance for Claude Code in this repository. Keep this file **short** —
it loads into every session. Detail lives in the files it points at.

## Orientation — read in this order

1. **`DETAILED_PLAN.md`** — the execution tracker. **Always read the "Resume here"
   line first.** It says what is done, what is next, and who does it.
2. **`PRODUCT.md`** — what the tool does and why. Read when a design question needs
   product context.
3. This file — commands and conventions.

`AGENTS.md` is the **consumer-facing** context file (shipped in `files`), for agents
_using_ the tool. `CLAUDE.md` is for _developing_ it. Don't mix them up.

## Commands

```bash
npm run build          # src/ → bin/ + lib/ (rimraf + rolldown + tsc d.ts + chmod)
npm run dev            # build then run the CLI
npm test               # vitest run
npm run qoq:check      # ESLint + Prettier + knip + jscpd
npm run qoq:fix        # auto-fix
npm run playwright:install  # one-off: the only browser the suite needs
```

`playwright:install` fetches **`chromium-headless-shell` only**. Plain
`npx playwright install` pulls five packages (headed Chromium, Firefox, WebKit,
ffmpeg) that nothing here launches — `runner.ts` calls a bare `chromium.launch()`,
which is headless, which is the shell build. Without it the `runner`, `metrics` and
`profile` suites fail at `chromium.launch()`.

## Package shape

Four entry points, one `rolldown.config.js` (two configs: lib + bin), one package.
All `dependencies` and `peerDependencies` stay external. Declarations come from
`tsc --emitDeclarationOnly` (rolldown emits no d.ts); `rootDir: "."` is what puts
them under `lib/src/`, where `exports.types` points. Same setup as
`../structurelint` and `../skillslint`.

| Source              | Output                                 | Config entry                          |
| ------------------- | -------------------------------------- | ------------------------------------- |
| `src/cli.ts`        | `bin/cli.js` (shebang, minified)       | second config in `rolldown.config.js` |
| `src/docusaurus.ts` | `lib/docusaurus.js` + `lib/src/*.d.ts` | first config in `rolldown.config.js`  |
| `src/index.ts`      | `lib/index.js` + `lib/src/*.d.ts`      | first config in `rolldown.config.js`  |
| `src/vite.ts`       | `lib/vite.js` + `lib/src/*.d.ts`       | first config in `rolldown.config.js`  |

## Layer rules

`profile()` in `src/profile.ts` is the core flow: **returns a result, never prints,
never calls `process.exit`**. Only `src/cli.ts` writes to stdout/stderr and sets exit
codes; only `src/format.ts` turns a result into a string.

```
cli.ts ──▶ profile.ts ──▶ config · build ×2 · serve+run ×2 · report
   └─────▶ format.ts (pure: result in, string out)
```

`profile()` returns `{ passed, report, outDir, warnings }`. `report` is the
`report.json` document (source of truth); `warnings` is **advisory only** — high
run-to-run variance notes that never touch `passed` or the exit code. `report/`
holds the pure back half: `diff` (aggregate + flag), `coverage`, `variance`, and the
two emitters `json` and `html` (the latter via hand-rolled `svg`).

Exit codes come from `EExitCode` (`@ladamczyk/qoq-utils`): `0` pass, `1` findings,
`2` usage error. A scenario flags on a threshold crossing in **either** direction, so
a large improvement also exits `1` — see `DETAILED_PLAN.md` § Awaiting review.

## Conventions

- ESM-only (`"type": "module"`); import TS files **with** `.ts` extensions.
- `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` are on — handle
  array/object access and optional props accordingly.
- Console output via `picocolors`, CLI parsing via `cac`, config discovery via
  `cosmiconfig` — same stack as the sibling `../structurelint` project. Match its
  idiom when in doubt.
- Interfaces are `I`-prefixed, enums `E`-prefixed, type aliases `T`-prefixed.
- `vite`, `@vitejs/plugin-react`, `@rolldown/plugin-babel`, `babel-plugin-react-compiler`,
  and `playwright` are declared `peerDependencies`, externalized by `rolldown.config.js`
  and managed by npm. Never auto-install anything at runtime.
- Config validation is **hand-rolled** (no zod). Charts are **hand-rolled inline
  SVG** (no chart.js). Both deliberate — see `DETAILED_PLAN.md` § Locked decisions.

## Workflow

- Every milestone ends with a quality gate — `qoq` skill (`gate`) plus the
  `testing-gate` skill for anything with logic. Don't declare a milestone done
  before its gate passes.
- After finishing an item, **update `DETAILED_PLAN.md`** (status + "Resume here" +
  session log) before ending the session. That file is the only thing carrying
  state between sessions.
- Delegate implementation to subagents per the plan's owner column; the default
  session model orchestrates and reviews rather than types out code.
