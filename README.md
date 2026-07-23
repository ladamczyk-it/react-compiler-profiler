# @ladamczyk/react-compiler-profiler

Placeholder scaffold — implementation pending. The build, lint, test, and release tooling is wired up; the actual feature (profiling React Compiler optimizations) has not been written yet.

## Commands

```bash
npm run build          # compile src/ → bin/ + lib/
npm run dev            # build then run the CLI directly
npm test               # run the vitest suite
npm run qoq:check      # lint + format check (ESLint, Prettier, knip, jscpd)
npm run qoq:fix        # auto-fix lint and formatting issues
```

## Package shape

- `src/cli.ts` → `bin/cli.js` — CLI entry point.
- `src/index.ts` → `lib/index.mjs` + `lib/index.cjs` + `lib/src/*.d.ts` — JavaScript API entry point.

See `CLAUDE.md` for development guidance.
