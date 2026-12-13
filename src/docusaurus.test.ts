import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { PLUGIN_NAME, reactCompilerToggle } from './docusaurus.ts';

let siteDir: string;

afterEach(() => {
  if (siteDir) {
    rmSync(siteDir, { recursive: true, force: true });
  }
});

/** Installs minimal resolvable stub files so `createRequire` locates each Babel/Docusaurus dep. */
const createFakeSite = (packages: readonly string[]): string => {
  const dir = mkdtempSync(join(tmpdir(), 'profiler-docusaurus-'));

  for (const pkg of packages) {
    const pkgDir = join(dir, 'node_modules', pkg);

    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: pkg, main: 'index.js' }));
    writeFileSync(join(pkgDir, 'index.js'), 'module.exports = {};');
  }

  return dir;
};

describe('reactCompilerToggle (Docusaurus)', () => {
  it('returns a named no-op plugin when the compiler is off', () => {
    const plugin = reactCompilerToggle({ enabled: false })({ siteDir: '/unused' });

    expect(plugin).toStrictEqual({ name: `${PLUGIN_NAME}:disabled` });
  });

  it('registers pre-loaders for JS, TS and TSX when enabled', () => {
    siteDir = createFakeSite([
      'babel-loader',
      '@babel/plugin-syntax-jsx',
      '@babel/plugin-syntax-typescript',
      'babel-plugin-react-compiler',
    ]);

    const plugin = reactCompilerToggle({
      compilationMode: 'annotation',
      enabled: true,
      target: '18',
    })({ siteDir });

    expect(plugin.name).toBe(PLUGIN_NAME);

    const webpackPatch = plugin.configureWebpack?.();

    expect(webpackPatch?.module.rules).toHaveLength(3);
    expect(webpackPatch?.module.rules.map((rule) => rule.enforce)).toStrictEqual([
      'pre',
      'pre',
      'pre',
    ]);

    const tsxRule = webpackPatch?.module.rules[2];

    expect(tsxRule?.use.loader).toBe(join(siteDir, 'node_modules/babel-loader/index.js'));
    expect(tsxRule?.use.options.plugins).toStrictEqual([
      [join(siteDir, 'node_modules/@babel/plugin-syntax-typescript/index.js'), { isTSX: true }],
      [
        join(siteDir, 'node_modules/babel-plugin-react-compiler/index.js'),
        { compilationMode: 'annotation', target: '18' },
      ],
    ]);
  });

  it('forwards custom include and exclude patterns', () => {
    siteDir = createFakeSite([
      'babel-loader',
      '@babel/plugin-syntax-jsx',
      '@babel/plugin-syntax-typescript',
      'babel-plugin-react-compiler',
    ]);

    const include = /src|theme/;
    const exclude = /vendor/;
    const plugin = reactCompilerToggle({ enabled: true, include, exclude })({ siteDir });
    const rules = plugin.configureWebpack?.().module.rules ?? [];

    expect(rules[0]?.include).toBe(include);
    expect(rules[0]?.exclude).toBe(exclude);
  });

  it('throws an actionable error when Docusaurus Babel packages are absent', () => {
    siteDir = createFakeSite([]);

    const plugin = reactCompilerToggle({ enabled: true })({ siteDir });

    expect(() => plugin.configureWebpack?.()).toThrow(
      'Ensure Docusaurus and "babel-plugin-react-compiler" are installed.'
    );
  });
});
