import {
  assertPeerDeps,
  COMPILER_PEER_DEPS,
  COMPILER_PEER_DEPS_V5,
  readPeerDepMajor,
} from './helpers/peer-deps.ts';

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

/**
 * The subset of compiler options this plugin forwards — the same keys either way,
 * to `reactCompilerPreset()` on the v6 path and to `babel-plugin-react-compiler`
 * itself on the v5 one.
 */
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

/** The one field of v5's `ReactBabelOptions` the v5 path touches. */
interface IReactBabelConfig {
  plugins: unknown[];
}

/** The Babel plugin the v5 pipeline runs; resolved by Babel from the target root. */
const COMPILER_BABEL_PLUGIN = 'babel-plugin-react-compiler';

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
 * Which pipeline it uses follows the installed `@vitejs/plugin-react` (D10).
 * v6 transforms with oxc and has no Babel pipeline, so the compiler runs as a
 * Babel preset through `@rolldown/plugin-babel` (D7). v5 still has one, so the
 * compiler goes straight in through its `api.reactBabel` hook and
 * `@rolldown/plugin-babel` is not needed at all.
 *
 * Add this *after* `react()` in the `plugins` array; it resolves every package
 * from the target project, and throws naming the exact `npm i -D` command for the
 * pipeline in play if any is absent.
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

  const root = options.root ?? process.cwd();
  // An unreadable major means the package is missing, which the assert below
  // reports far better than a guessed pipeline would — so it takes the v6 branch
  // and lets the fuller install command be the error.
  const hasOwnBabelPipeline = readPeerDepMajor(root, '@vitejs/plugin-react') === 5;

  // Checked before the imports below so a missing package reports the install
  // command rather than a bare module-resolution stack trace.
  assertPeerDeps(root, hasOwnBabelPipeline ? COMPILER_PEER_DEPS_V5 : COMPILER_PEER_DEPS);

  if (hasOwnBabelPipeline) {
    return {
      api: {
        reactBabel: (babelConfig: IReactBabelConfig): void => {
          babelConfig.plugins.push([COMPILER_BABEL_PLUGIN, toPresetOptions(options)]);
        },
      },
      name: PLUGIN_NAME,
    };
  }

  const [babel, react] = await Promise.all([
    import('@rolldown/plugin-babel') as Promise<IBabelModule>,
    import('@vitejs/plugin-react') as Promise<IReactModule>,
  ]);

  return babel.default({ presets: [react.reactCompilerPreset(toPresetOptions(options))] });
};
