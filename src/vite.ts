import { assertPeerDeps, COMPILER_PEER_DEPS } from './helpers/peer-deps.ts';

import type { PluginOption } from 'vite';

/**
 * Environment variable the profiler sets per build pass, so one unchanged
 * `vite.config` serves both halves of the comparison.
 */
export const COMPILER_ENV_VAR = 'REACT_COMPILER_ENABLED';

/** Plugin name reported by Vite, and the marker the disabled pass still contributes. */
export const PLUGIN_NAME = 'react-compiler-toggle';

/** Options for {@link reactCompilerToggle}. */
export interface IReactCompilerToggleOptions {
  /**
   * Whether React Compiler runs. Defaults to `REACT_COMPILER_ENABLED === 'true'`,
   * which is what the profiler sets — pass it explicitly only to pin one side.
   */
  enabled?: boolean;
  /** `'annotation'` compiles only components marked `"use memo"`. */
  compilationMode?: 'annotation' | 'infer' | 'all';
  /** Target an older React; `'17'`/`'18'` switch to `react-compiler-runtime`. */
  target?: '17' | '18' | '19';
  /** Directory the peer-dependency check resolves from. Defaults to the cwd. */
  root?: string;
}

/** The subset of `reactCompilerPreset`'s options this plugin forwards. */
interface IPresetOptions {
  compilationMode?: 'annotation' | 'infer' | 'all';
  target?: '17' | '18' | '19';
}

/** Shape of the two peer modules this plugin pulls from the target project. */
interface IBabelModule {
  default: (options: { presets: unknown[] }) => PluginOption;
}

interface IReactModule {
  reactCompilerPreset: (options?: IPresetOptions) => unknown;
}

/** Builds the preset options object, omitting keys the caller didn't set. */
const toPresetOptions = (options: IReactCompilerToggleOptions): IPresetOptions => {
  const preset: IPresetOptions = {};

  if (options.compilationMode !== undefined) {
    preset.compilationMode = options.compilationMode;
  }

  if (options.target !== undefined) {
    preset.target = options.target;
  }

  return preset;
};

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
 * compiler runs as a Babel preset through `@rolldown/plugin-babel` (D7). Add this
 * *after* `react()` in the `plugins` array; it resolves both packages from the
 * target project, and throws naming the exact `npm i -D` command if any is absent.
 *
 * @example
 * ```ts
 * export default defineConfig({
 *   plugins: [react(), reactCompilerToggle()],
 * });
 * ```
 */
export const reactCompilerToggle = async (
  options: IReactCompilerToggleOptions = {}
): Promise<PluginOption> => {
  const enabled = options.enabled ?? process.env[COMPILER_ENV_VAR] === 'true';

  if (!enabled) {
    return disabledMarker;
  }

  // Checked before the imports below so a missing package reports the install
  // command rather than a bare module-resolution stack trace.
  assertPeerDeps(options.root ?? process.cwd(), COMPILER_PEER_DEPS);

  const [babel, react] = await Promise.all([
    import('@rolldown/plugin-babel') as Promise<IBabelModule>,
    import('@vitejs/plugin-react') as Promise<IReactModule>,
  ]);

  return babel.default({ presets: [react.reactCompilerPreset(toPresetOptions(options))] });
};
