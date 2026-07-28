import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/** Packages the CLI's own preflight requires the target project to provide. */
export const REQUIRED_PEER_DEPS = ['vite', 'playwright', 'babel-plugin-react-compiler'] as const;

/**
 * Packages the Vite plugin needs before it can turn React Compiler on. Since
 * `@vitejs/plugin-react` v6 transforms with oxc rather than Babel, the compiler
 * runs as a Babel preset fed through `@rolldown/plugin-babel` — see D7.
 *
 * `@babel/core` is deliberately absent: `@rolldown/plugin-babel` declares it as a
 * **non-optional** peer of its own, so every installer that resolves peers at all
 * brings it along at a version that package accepts. Listing it here would only
 * duplicate a constraint this package neither owns nor can loosen.
 */
export const COMPILER_PEER_DEPS = [
  '@vitejs/plugin-react',
  '@rolldown/plugin-babel',
  'babel-plugin-react-compiler',
] as const;

/**
 * The same chain for `@vitejs/plugin-react` **v5**, which still carries its own
 * Babel pipeline: the compiler plugs straight into it through the `api.reactBabel`
 * hook, so `@rolldown/plugin-babel` is not involved — see D10. `@babel/core` is
 * absent from both lists, for the reason above; on this path v5 supplies it as a
 * plain dependency, so it is not even a peer.
 */
export const COMPILER_PEER_DEPS_V5: readonly string[] = [
  '@vitejs/plugin-react',
  'babel-plugin-react-compiler',
];

/**
 * The range each peer must satisfy, character-for-character the same strings as
 * `peerDependencies` in this package's `package.json` for every package declared
 * there — a test pins the two together.
 *
 * This map is the **larger** set, deliberately. `@rolldown/plugin-babel` is needed
 * only on the v6 path, and declaring it a peer would drag its own `vite: ^8`
 * preference into every install and hard-fail a Vite 7 project with ERESOLVE
 * before anything is written (D11). It stays a manual, v6-only install that the
 * preflight names — and its range is still enforced here, which is the only place
 * left that can.
 *
 * One map, not one per pipeline: `vite` and `@vitejs/plugin-react` are widened to
 * the union of both branches (D10). A v6 user on Vite 7 therefore passes this
 * check — `@vitejs/plugin-react` v6's own `vite: ^8` peer is what reports that,
 * and splitting the map per branch to catch it would buy a duplicate npm already
 * warns about.
 */
export const PEER_DEP_RANGES: Readonly<Record<string, string>> = {
  '@rolldown/plugin-babel': '^0.2.0',
  '@vitejs/plugin-react': '^5 || ^6',
  'babel-plugin-react-compiler': '^1.0.0',
  playwright: '^1',
  vite: '^7 || ^8',
};

/** A peer that resolves but whose installed version is outside its range. */
export interface IUnsupportedPeerDep {
  name: string;
  /** The version found in the target project. */
  installed: string;
  /** The range from {@link PEER_DEP_RANGES}. */
  range: string;
}

/** A `major.minor.patch` triple; prerelease and build metadata are discarded. */
type TVersion = [number, number, number];

/** A version plus how many of its three components the string spelled out. */
interface IParsedVersion {
  version: TVersion;
  specified: number;
}

const VERSION_PATTERN = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/;

/** Parses a leading `major[.minor[.patch]]`; `undefined` when there isn't one. */
const parseVersion = (raw: string): IParsedVersion | undefined => {
  const match = VERSION_PATTERN.exec(raw.trim());

  if (match === null) {
    return undefined;
  }

  const [, major, minor, patch] = match;

  return {
    specified: [major, minor, patch].filter((part) => part !== undefined).length,
    version: [Number(major ?? 0), Number(minor ?? 0), Number(patch ?? 0)],
  };
};

/** Negative when `a` sorts before `b`, positive when after, zero when equal. */
const compareVersions = (a: TVersion, b: TVersion): number => {
  for (let index = 0; index < a.length; index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);

    if (difference !== 0) {
      return difference;
    }
  }

  return 0;
};

/**
 * The exclusive upper bound of a caret comparator, following npm's rule that the
 * leftmost non-zero component is the one held fixed: `^1.2.3` allows `<2.0.0`,
 * `^0.2.3` only `<0.3.0`, and `^0` — no minor spelled out — the whole `0.x` line.
 */
const caretUpperBound = ({ specified, version }: IParsedVersion): TVersion => {
  const [major, minor, patch] = version;

  if (major > 0 || specified === 1) {
    return [major + 1, 0, 0];
  }

  if (minor > 0 || specified === 2) {
    return [0, minor + 1, 0];
  }

  return [0, 0, patch + 1];
};

/**
 * Whether `version` satisfies `range`, which may be several caret comparators
 * joined by `||`. Anything unparseable on either side counts as satisfied: this
 * only ever reports a mismatch it is certain about, since the alternative is
 * blocking a run over a version string it simply failed to read.
 */
const satisfiesRange = (version: string, range: string): boolean => {
  const parsed = parseVersion(version);

  if (parsed === undefined) {
    return true;
  }

  const comparators = range
    .split('||')
    .map((comparator) => comparator.trim())
    .filter((comparator) => comparator.startsWith('^'))
    .map((comparator) => parseVersion(comparator.slice(1)))
    .filter((comparator) => comparator !== undefined);

  if (comparators.length === 0) {
    return true;
  }

  return comparators.some(
    (comparator) =>
      compareVersions(parsed.version, comparator.version) >= 0 &&
      compareVersions(parsed.version, caretUpperBound(comparator)) < 0
  );
};

/** The `version` field of `manifestPath`, but only if it declares `name`. */
const readManifestVersion = (manifestPath: string, name: string): string | undefined => {
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;

    return manifest['name'] === name && typeof manifest['version'] === 'string'
      ? manifest['version']
      : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The version of `pkg` as installed under `root`, or `undefined` when it neither
 * resolves nor declares one.
 *
 * Walks up from the resolved entry point rather than resolving
 * `<pkg>/package.json` directly, which an `exports` map lacking a
 * `./package.json` entry rejects — two of the six peers are packaged that way.
 */
const readPeerDepVersion = (root: string, pkg: string): string | undefined => {
  const require = createRequire(join(root, 'noop.js'));
  let entry: string;

  try {
    entry = require.resolve(pkg);
  } catch {
    return undefined;
  }

  for (let dir = dirname(entry); dir !== dirname(dir); dir = dirname(dir)) {
    const version = readManifestVersion(join(dir, 'package.json'), pkg);

    if (version !== undefined) {
      return version;
    }
  }

  return undefined;
};

/**
 * The installed major of `pkg` under `root` — how the Vite plugin picks its
 * pipeline. `undefined` when `pkg` neither resolves nor spells out a version;
 * callers treat that as "unknown", not as a specific major.
 */
export const readPeerDepMajor = (root: string, pkg: string): number | undefined => {
  const installed = readPeerDepVersion(root, pkg);

  return installed === undefined ? undefined : parseVersion(installed)?.version[0];
};

/**
 * Checks that every package in `packages` resolves from `root` (the target
 * project's directory, not this package's). Returns the names of the missing
 * ones, in the given order; empty when all are present.
 */
export const findMissingPeerDeps = (
  root: string,
  packages: readonly string[] = REQUIRED_PEER_DEPS
): string[] => {
  const require = createRequire(join(root, 'noop.js'));

  return packages.filter((pkg) => {
    try {
      require.resolve(pkg);

      return false;
    } catch {
      return true;
    }
  });
};

/**
 * Checks the installed version of every package in `packages` against
 * {@link PEER_DEP_RANGES}. Packages that are missing, that carry no known range,
 * or whose version can't be read are skipped — {@link findMissingPeerDeps} owns
 * the first case and the rest are not a mismatch this can prove.
 */
export const findUnsupportedPeerDeps = (
  root: string,
  packages: readonly string[] = REQUIRED_PEER_DEPS
): IUnsupportedPeerDep[] =>
  packages.flatMap((name) => {
    const range = PEER_DEP_RANGES[name];
    const installed = range === undefined ? undefined : readPeerDepVersion(root, name);

    return range === undefined || installed === undefined || satisfiesRange(installed, range)
      ? []
      : [{ installed, name, range }];
  });

/** Reports missing packages and the `npm i -D` command that installs them. */
const missingMessage = (missing: readonly string[]): string =>
  `Missing required peer dependencies: ${missing.join(', ')}.\n` +
  `Install them with: npm i -D ${missing.join(' ')}`;

/** Reports version mismatches and the `npm i -D` command that corrects them. */
const unsupportedMessage = (unsupported: readonly IUnsupportedPeerDep[]): string =>
  `Unsupported peer dependency versions: ${unsupported
    .map(({ installed, name, range }) => `${name} ${installed} (needs ${range})`)
    .join(', ')}.\n` +
  `Install supported versions with: npm i -D ${unsupported
    .map(({ name, range }) => `${name}@"${range}"`)
    .join(' ')}`;

/**
 * Throws when any package in `packages` is missing from `root` or is installed
 * at a version outside its supported range, naming every offender and the exact
 * `npm i -D` command that fixes it. Never installs anything.
 */
export const assertPeerDeps = (
  root: string,
  packages: readonly string[] = REQUIRED_PEER_DEPS
): void => {
  const missing = findMissingPeerDeps(root, packages);
  const unsupported = findUnsupportedPeerDeps(root, packages);
  const problems = [
    ...(missing.length > 0 ? [missingMessage(missing)] : []),
    ...(unsupported.length > 0 ? [unsupportedMessage(unsupported)] : []),
  ];

  if (problems.length === 0) {
    return;
  }

  throw new Error(problems.join('\n\n'));
};
