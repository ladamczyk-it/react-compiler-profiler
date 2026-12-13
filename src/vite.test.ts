import { describe, expect, it } from 'vitest';

import { PLUGIN_NAME, reactCompilerToggle } from './vite.ts';

describe('reactCompilerToggle', () => {
  it('returns a named no-op when the compiler is off', async () => {
    await expect(reactCompilerToggle({ enabled: false })).resolves.toStrictEqual({
      name: `${PLUGIN_NAME}:disabled`,
    });
  });

  it('runs the compiler through @rolldown/plugin-babel on plugin-react v6', async () => {
    await expect(reactCompilerToggle({ enabled: true })).resolves.toMatchObject({
      name: '@rolldown/plugin-babel',
    });
  });

  it('forwards compiler options without throwing', async () => {
    await expect(
      reactCompilerToggle({
        compilationMode: 'annotation',
        enabled: true,
        target: '18',
      })
    ).resolves.toMatchObject({
      name: '@rolldown/plugin-babel',
    });
  });
});
