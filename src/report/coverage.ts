import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

import type { IBuildMeasurement, ICoverage } from '../types.ts';

/** Extensions that can hold JSX, and therefore a component. */
const SOURCE_EXTENSIONS = new Set(['.jsx', '.tsx']);

/** Directories never worth walking: dependencies, build output, VCS, tool state. */
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', 'build', 'coverage', '.git']);

/**
 * Matches an exported name in the three shapes a component is declared in:
 * `export function Foo`, `export const Foo =`, and `export { Foo }`. Deliberately
 * text-based — see the discovery note below.
 */
const EXPORT_PATTERNS = [
  /export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g,
  /export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g,
];

/** Matches the whole `export { … }` clause, whose contents are split separately. */
const EXPORT_CLAUSE = /export\s*\{([^}]*)\}/g;

/**
 * Whether `name` looks like a React component rather than a constant or a helper:
 * an initial capital plus at least one lower-case letter. That excludes
 * `SCREAMING_CASE` constants, which are the common false positive.
 */
const isComponentName = (name: string): boolean =>
  /^[A-Z]/.test(name) && /[a-z]/.test(name) && !name.includes('_');

/** Every source file under `dir` that could declare a component. */
const findSourceFiles = async (dir: string): Promise<string[]> => {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];

  await Promise.all(
    entries.map(async (entry) => {
      const path = join(dir, entry.name);

      if (entry.isDirectory()) {
        // Dot-directories cover the profiler's own `.react-compiler-profiler`
        // output as well as editor and tool state.
        if (SKIPPED_DIRECTORIES.has(entry.name) || entry.name.startsWith('.')) {
          return;
        }

        files.push(...(await findSourceFiles(path)));

        return;
      }

      if (SOURCE_EXTENSIONS.has(extname(entry.name))) {
        files.push(path);
      }
    })
  );

  return files;
};

/** Pulls the component-looking exported names out of one file's source text. */
const componentsInSource = (source: string): string[] => {
  const names: string[] = [];

  for (const pattern of EXPORT_PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      const [, name] = match;

      if (name !== undefined && isComponentName(name)) {
        names.push(name);
      }
    }
  }

  for (const match of source.matchAll(EXPORT_CLAUSE)) {
    const [, clause] = match;

    for (const specifier of clause?.split(',') ?? []) {
      // `export { Foo as Bar }` publishes `Bar`, so the last word is the one
      // that can show up in a render tally. Split on plain whitespace rather
      // than on an `\s+as\s+` pattern, whose backtracking is super-linear.
      const exported = specifier.trim().split(/\s+/).pop();

      if (exported !== undefined && isComponentName(exported)) {
        names.push(exported);
      }
    }
  }

  return names;
};

/**
 * Discovers the components an app **contains**, by scanning `root` for exported
 * component-looking names.
 *
 * This is an estimate, and deliberately so — see D9. Rendered components are known
 * exactly (React tells us), but "never rendered" can only come from reading the
 * source, and doing that precisely would mean parsing every file with a real
 * JS/TS parser to prove a function returns JSX. The cheap version is a text scan
 * for exported PascalCase bindings: it over-counts a non-component export that
 * happens to be PascalCase and misses components created dynamically, but it is
 * dependency-free and good enough for coverage's actual job — surfacing parts of
 * the app no scenario touches.
 */
export const discoverComponents = async (root: string): Promise<string[]> => {
  const files = await findSourceFiles(root);
  const sources = await Promise.all(files.map(async (file) => readFile(file, 'utf8')));
  const names = new Set(sources.flatMap((source) => componentsInSource(source)));

  return [...names].sort((a, b) => a.localeCompare(b));
};

/**
 * Compares what the scenarios actually rendered against what the app contains.
 *
 * `totalComponents` counts the union of the two: a component that rendered but
 * that discovery missed still exists, and leaving it out would produce the
 * nonsense of measuring more components than there are.
 */
export const collectCoverage = (builds: IBuildMeasurement[], discovered: string[]): ICoverage => {
  const measured = new Set(
    builds.flatMap((build) => build.scenarios.flatMap((scenario) => scenario.components))
  );
  const all = new Set([...discovered, ...measured]);
  const unmeasured = [...all].filter((name) => !measured.has(name));

  return {
    totalComponents: all.size,
    measuredComponents: measured.size,
    unmeasuredComponents: unmeasured.sort((a, b) => a.localeCompare(b)),
  };
};
