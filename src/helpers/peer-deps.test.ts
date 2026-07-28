import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createFakeProject, installFake as installFakeInto } from '../test-support/fake-project.ts';

import {
  assertPeerDeps,
  COMPILER_PEER_DEPS,
  COMPILER_PEER_DEPS_V5,
  findMissingPeerDeps,
  findUnsupportedPeerDeps,
  PEER_DEP_RANGES,
  readPeerDepMajor,
  REQUIRED_PEER_DEPS,
} from './peer-deps.ts';

let root: string;

beforeEach(() => {
  root = createFakeProject();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Installs a resolvable stand-in for `name` into the fixture's node_modules. */
const installFake = (name: string, version?: string): void => {
  installFakeInto(root, name, version);
};

/** This package's own manifest — the source both peer declarations are pinned to. */
const readManifest = (): {
  peerDependencies: Record<string, string>;
  peerDependenciesMeta: Record<string, { optional?: boolean }>;
} =>
  JSON.parse(readFileSync(join(import.meta.dirname, '../../package.json'), 'utf8')) as {
    peerDependencies: Record<string, string>;
    peerDependenciesMeta: Record<string, { optional?: boolean }>;
  };

/** Installs every package in `names` at a version its range accepts. */
const installAll = (names: readonly string[]): void => {
  names.forEach((name) => {
    installFake(name);
  });
};

describe('findMissingPeerDeps', () => {
  it('requires vite, playwright and babel-plugin-react-compiler', () => {
    // `build.ts` imports vite at module scope, so leaving it out of the preflight
    // traded this check's message for a bare ERR_MODULE_NOT_FOUND mid-build.
    expect([...REQUIRED_PEER_DEPS]).toStrictEqual([
      'vite',
      'playwright',
      'babel-plugin-react-compiler',
    ]);
  });

  it('reports every package as missing when node_modules is empty', () => {
    expect(findMissingPeerDeps(root)).toStrictEqual([...REQUIRED_PEER_DEPS]);
  });

  it('reports nothing when every package resolves from the target project', () => {
    installAll(REQUIRED_PEER_DEPS);

    expect(findMissingPeerDeps(root)).toStrictEqual([]);
  });

  it.each([...REQUIRED_PEER_DEPS])('reports only %s when it alone is absent', (absent) => {
    installAll(REQUIRED_PEER_DEPS.filter((name) => name !== absent));

    expect(findMissingPeerDeps(root)).toStrictEqual([absent]);
  });

  it('preserves the declared order regardless of install order', () => {
    installFake('babel-plugin-react-compiler');

    expect(findMissingPeerDeps(root)).toStrictEqual(['vite', 'playwright']);
  });

  it('checks an explicit package list instead of the default', () => {
    installFake('playwright');

    expect(findMissingPeerDeps(root, ['playwright'])).toStrictEqual([]);
    expect(findMissingPeerDeps(root, ['nope'])).toStrictEqual(['nope']);
  });

  it('lists the Vite plugin chain the compiler build needs', () => {
    // No `@babel/core`: `@rolldown/plugin-babel` peers it non-optionally, so any
    // installer that resolves peers supplies it at a version that package accepts.
    expect([...COMPILER_PEER_DEPS]).toStrictEqual([
      '@vitejs/plugin-react',
      '@rolldown/plugin-babel',
      'babel-plugin-react-compiler',
    ]);
    expect(findMissingPeerDeps(root, COMPILER_PEER_DEPS)).toStrictEqual([...COMPILER_PEER_DEPS]);
  });

  it('asks a plugin-react v5 project for two packages, not four', () => {
    // v5 has its own Babel pipeline, so nothing bolts one on; and it depends on
    // @babel/core itself, so requiring that from the root would reject a working
    // pnpm install where v5's own copy is not hoisted.
    expect(COMPILER_PEER_DEPS_V5).toStrictEqual([
      '@vitejs/plugin-react',
      'babel-plugin-react-compiler',
    ]);
  });
});

describe('readPeerDepMajor', () => {
  it('reads the installed major', () => {
    installFake('@vitejs/plugin-react', '5.2.0');

    expect(readPeerDepMajor(root, '@vitejs/plugin-react')).toBe(5);
  });

  it('is undefined when the package does not resolve', () => {
    expect(readPeerDepMajor(root, '@vitejs/plugin-react')).toBeUndefined();
  });

  it('is undefined when the version cannot be read as a number', () => {
    installFake('@vitejs/plugin-react', 'workspace:*');

    expect(readPeerDepMajor(root, '@vitejs/plugin-react')).toBeUndefined();
  });
});

describe('findUnsupportedPeerDeps', () => {
  it('accepts a version inside the declared range', () => {
    installAll(REQUIRED_PEER_DEPS);

    expect(findUnsupportedPeerDeps(root)).toStrictEqual([]);
  });

  it('reports a major below the range', () => {
    installAll(REQUIRED_PEER_DEPS);
    installFake('vite', '6.3.5');

    expect(findUnsupportedPeerDeps(root)).toStrictEqual([
      { installed: '6.3.5', name: 'vite', range: '^7 || ^8' },
    ]);
  });

  it('reports a major above the range', () => {
    installFake('playwright', '2.0.0');

    expect(findUnsupportedPeerDeps(root, ['playwright'])).toStrictEqual([
      { installed: '2.0.0', name: 'playwright', range: '^1' },
    ]);
  });

  it('honours the floor of a fully spelled-out range', () => {
    installFake('@rolldown/plugin-babel', '0.1.9');

    expect(findUnsupportedPeerDeps(root, ['@rolldown/plugin-babel'])).toStrictEqual([
      { installed: '0.1.9', name: '@rolldown/plugin-babel', range: '^0.2.0' },
    ]);

    installFake('@rolldown/plugin-babel', '0.2.0');

    expect(findUnsupportedPeerDeps(root, ['@rolldown/plugin-babel'])).toStrictEqual([]);
  });

  it('accepts either alternative of a two-comparator range', () => {
    installFake('vite', '7.1.2');

    expect(findUnsupportedPeerDeps(root, ['vite'])).toStrictEqual([]);

    installFake('vite', '8.4.1');

    expect(findUnsupportedPeerDeps(root, ['vite'])).toStrictEqual([]);
  });

  it('holds the minor fixed on a 0.x range, as npm does', () => {
    installFake('@rolldown/plugin-babel', '0.2.9');

    expect(findUnsupportedPeerDeps(root, ['@rolldown/plugin-babel'])).toStrictEqual([]);

    installFake('@rolldown/plugin-babel', '0.3.0');

    expect(findUnsupportedPeerDeps(root, ['@rolldown/plugin-babel'])).toStrictEqual([
      { installed: '0.3.0', name: '@rolldown/plugin-babel', range: '^0.2.0' },
    ]);
  });

  it('compares a prerelease by its release components', () => {
    installFake('vite', '8.0.0-beta.3');

    expect(findUnsupportedPeerDeps(root, ['vite'])).toStrictEqual([]);
  });

  it('stays silent about a package that is missing entirely', () => {
    expect(findUnsupportedPeerDeps(root)).toStrictEqual([]);
  });

  it('stays silent about a package with no declared range', () => {
    installFake('nope', '99.0.0');

    expect(findUnsupportedPeerDeps(root, ['nope'])).toStrictEqual([]);
  });

  it('stays silent about a version it cannot parse', () => {
    installFake('vite', 'workspace:*');

    expect(findUnsupportedPeerDeps(root, ['vite'])).toStrictEqual([]);
  });

  it('covers every package both preflight lists check', () => {
    [...REQUIRED_PEER_DEPS, ...COMPILER_PEER_DEPS].forEach((name) => {
      expect(PEER_DEP_RANGES[name]).toBeDefined();
    });
  });

  it('declares the same ranges as package.json, so the two cannot drift', () => {
    expect(PEER_DEP_RANGES).toStrictEqual(readManifest().peerDependencies);
  });

  it('marks every peer optional, so npm installs none of them behind the user', () => {
    // 1.0.0 shipped with no `peerDependenciesMeta` at all while three files claimed
    // otherwise, which made npm 7+ auto-install all six — the exact thing the
    // preflight exists to replace with a fail-fast message.
    const { peerDependencies, peerDependenciesMeta } = readManifest();

    Object.keys(peerDependencies).forEach((name) => {
      expect(peerDependenciesMeta[name]).toStrictEqual({ optional: true });
    });
  });
});

describe('assertPeerDeps', () => {
  it('returns without throwing when everything resolves at a supported version', () => {
    installAll(REQUIRED_PEER_DEPS);

    expect(() => {
      assertPeerDeps(root);
    }).not.toThrow();
  });

  it('names every missing package and the exact install command', () => {
    expect(() => {
      assertPeerDeps(root);
    }).toThrow('npm i -D vite playwright babel-plugin-react-compiler');
  });

  it('names only the package that is actually missing', () => {
    installAll(['vite', 'playwright']);

    expect(() => {
      assertPeerDeps(root);
    }).toThrow('npm i -D babel-plugin-react-compiler');
  });

  it('names the unsupported version and the range it has to satisfy', () => {
    installAll(REQUIRED_PEER_DEPS);
    installFake('vite', '6.3.5');

    expect(() => {
      assertPeerDeps(root);
    }).toThrow('Unsupported peer dependency versions: vite 6.3.5 (needs ^7 || ^8).');
    expect(() => {
      assertPeerDeps(root);
    }).toThrow('npm i -D vite@"^7 || ^8"');
  });

  it('reports a missing package and an unsupported one in the same throw', () => {
    installFake('vite', '6.3.5');
    installFake('playwright');

    const message = (): string => {
      try {
        assertPeerDeps(root);
      } catch (error) {
        return (error as Error).message;
      }

      return '';
    };

    expect(message()).toContain('Missing required peer dependencies: babel-plugin-react-compiler');
    expect(message()).toContain('Unsupported peer dependency versions: vite 6.3.5');
  });

  it('checks only the package list it is given', () => {
    installFake('playwright');

    expect(() => {
      assertPeerDeps(root, ['playwright']);
    }).not.toThrow();
  });

  it('never installs anything on the way out', () => {
    expect(() => {
      assertPeerDeps(root);
    }).toThrow('Missing required peer dependencies');
    expect(existsSync(join(root, 'node_modules'))).toBe(false);
  });
});
