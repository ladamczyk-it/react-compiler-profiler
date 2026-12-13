import {
  COMPILER_ENV_VAR,
  isCompilerEnabled,
  PLUGIN_NAME,
  toPresetOptions,
} from './helpers/toggle.ts';

import type { ICompilerPresetOptions, ICompilerToggleOptions } from './helpers/toggle.ts';
import type { PluginOption } from 'vite';

export { COMPILER_ENV_VAR, PLUGIN_NAME };
export type { ICompilerToggleOptions as IReactCompilerToggleOptions };

/** Shape of the two peer modules this plugin pulls from the target project. */
interface IBabelModule {
  default: (options: { presets: unknown[] }) => PluginOption;
}

interface IReactModule {
  reactCompilerPreset: (options?: ICompilerPresetOptions) => unknown;
}

/**
 * A named no-op so the compiler-off pass still shows this plugin in Vite's plugin
 * list — which is what makes "was the toggle actually wired in?" answerable.
 */
const disabledMarker: PluginOption = { name: `${PLUGIN_NAME}:disabled` };

/**
 * Turns React Compiler on or off for one Vite build, so the same config can
 * produce both halves of a profiling comparison.
 *
 * `@vitejs/plugin-react` v6 transforms with oxc and has no Babel pipeline, so the
 * compiler runs as a Babel preset through `@rolldown/plugin-babel`.
 *
 * Add this *after* `react()` in the `plugins` array.
 *
 * @example
 * ```ts
 * export default defineConfig({
 *   plugins: [react(), reactCompilerToggle()],
 * });
 * ```
 */
export const reactCompilerToggle = async (
  options: ICompilerToggleOptions = {}
): Promise<PluginOption> => {
  if (!isCompilerEnabled(options)) {
    return disabledMarker;
  }

  const [babel, react] = await Promise.all([
    import('@rolldown/plugin-babel') as Promise<IBabelModule>,
    import('@vitejs/plugin-react') as Promise<IReactModule>,
  ]);

  return babel.default({ presets: [react.reactCompilerPreset(toPresetOptions(options))] });
};
