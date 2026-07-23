import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  assertPeerDeps,
  COMPILER_PEER_DEPS,
  findMissingPeerDeps,
  REQUIRED_PEER_DEPS,
} from './peer-deps.ts';

let root: string;

beforeEach(() => {
  // A temp dir has no node_modules above it, so nothing resolves unless this
  // test puts it there — the real repo's own dependencies stay out of reach.
  root = mkdtempSync(join(tmpdir(), 'profiler-peer-deps-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Installs a resolvable stand-in for `name` into the fixture's node_modules. */
const installFake = (name: string): void => {
  const dir = join(root, 'node_modules', name);

  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name, version: '1.0.0', main: 'index.js' })
  );
  writeFileSync(join(dir, 'index.js'), 'module.exports = {};');
};

describe('findMissingPeerDeps', () => {
  it('requires playwright and babel-plugin-react-compiler', () => {
    expect([...REQUIRED_PEER_DEPS]).toStrictEqual(['playwright', 'babel-plugin-react-compiler']);
  });

  it('reports every package as missing when node_modules is empty', () => {
    expect(findMissingPeerDeps(root)).toStrictEqual([...REQUIRED_PEER_DEPS]);
  });

  it('reports nothing when both packages resolve from the target project', () => {
    REQUIRED_PEER_DEPS.forEach(installFake);

    expect(findMissingPeerDeps(root)).toStrictEqual([]);
  });

  it.each([...REQUIRED_PEER_DEPS])('reports only %s when it alone is absent', (absent) => {
    REQUIRED_PEER_DEPS.filter((name) => name !== absent).forEach(installFake);

    expect(findMissingPeerDeps(root)).toStrictEqual([absent]);
  });

  it('preserves the declared order regardless of install order', () => {
    installFake('babel-plugin-react-compiler');

    expect(findMissingPeerDeps(root)).toStrictEqual(['playwright']);
  });

  it('checks an explicit package list instead of the default', () => {
    installFake('playwright');

    expect(findMissingPeerDeps(root, ['playwright'])).toStrictEqual([]);
    expect(findMissingPeerDeps(root, ['nope'])).toStrictEqual(['nope']);
  });

  it('lists the Vite plugin chain the compiler build needs', () => {
    expect([...COMPILER_PEER_DEPS]).toStrictEqual([
      '@vitejs/plugin-react',
      '@rolldown/plugin-babel',
      '@babel/core',
      'babel-plugin-react-compiler',
    ]);
    expect(findMissingPeerDeps(root, COMPILER_PEER_DEPS)).toStrictEqual([...COMPILER_PEER_DEPS]);
  });
});

describe('assertPeerDeps', () => {
  it('returns without throwing when everything resolves', () => {
    REQUIRED_PEER_DEPS.forEach(installFake);

    expect(() => {
      assertPeerDeps(root);
    }).not.toThrow();
  });

  it('names every missing package and the exact install command', () => {
    expect(() => {
      assertPeerDeps(root);
    }).toThrow('npm i -D playwright babel-plugin-react-compiler');
  });

  it('names only the package that is actually missing', () => {
    installFake('playwright');

    expect(() => {
      assertPeerDeps(root);
    }).toThrow('npm i -D babel-plugin-react-compiler');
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
