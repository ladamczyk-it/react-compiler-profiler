import { rmSync } from 'node:fs';

import { afterEach, describe, expect, it } from 'vitest';

import { COMPILER_PEER_DEPS, COMPILER_PEER_DEPS_V5 } from './helpers/peer-deps.ts';
import { createFakeProject, installFake } from './test-support/fake-project.ts';
import { PLUGIN_NAME, reactCompilerToggle } from './vite.ts';

/** The `api` shape the v5 branch returns, which Vite itself types as `any`. */
interface IReactBabelPlugin {
  api: { reactBabel: (babelConfig: { plugins: unknown[] }) => void };
  name: string;
}

let root: string;

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/**
 * A project root carrying the whole peer chain for the given
 * `@vitejs/plugin-react` major — which is the only thing the branch is chosen on.
 */
const createRootFor = (major: 5 | 6): string => {
  const project = createFakeProject();

  (major === 5 ? COMPILER_PEER_DEPS_V5 : COMPILER_PEER_DEPS).forEach((name) => {
    installFake(project, name);
  });
  installFake(project, '@vitejs/plugin-react', `${major}.0.0`);

  return project;
};

describe('reactCompilerToggle', () => {
  it('returns a named no-op when the compiler is off', async () => {
    root = createFakeProject();

    await expect(reactCompilerToggle({ enabled: false, root })).resolves.toStrictEqual({
      name: `${PLUGIN_NAME}:disabled`,
    });
  });

  it('runs the compiler through @rolldown/plugin-babel on plugin-react v6', async () => {
    root = createRootFor(6);

    // The chain resolves from this package, so v6's real preset runs here — only
    // the peer check reads the fake root.
    await expect(reactCompilerToggle({ enabled: true, root })).resolves.toMatchObject({
      name: '@rolldown/plugin-babel',
    });
  });

  it("feeds the compiler into plugin-react v5's own Babel pipeline", async () => {
    root = createRootFor(5);

    const plugin = (await reactCompilerToggle({
      compilationMode: 'annotation',
      enabled: true,
      root,
      target: '18',
    })) as IReactBabelPlugin;
    const babelConfig = { plugins: [] as unknown[] };

    plugin.api.reactBabel(babelConfig);

    expect(plugin.name).toBe(PLUGIN_NAME);
    expect(babelConfig.plugins).toStrictEqual([
      ['babel-plugin-react-compiler', { compilationMode: 'annotation', target: '18' }],
    ]);
  });

  it('asks a v5 root for the v5 chain, without @rolldown/plugin-babel', async () => {
    root = createFakeProject();
    installFake(root, '@vitejs/plugin-react', '5.2.0');

    await expect(reactCompilerToggle({ enabled: true, root })).rejects.toThrow(
      'npm i -D @babel/core babel-plugin-react-compiler'
    );
  });

  it('falls back to the v6 chain when plugin-react is absent, so the error names it', async () => {
    root = createFakeProject();

    await expect(reactCompilerToggle({ enabled: true, root })).rejects.toThrow(
      'npm i -D @vitejs/plugin-react @rolldown/plugin-babel @babel/core babel-plugin-react-compiler'
    );
  });
});
