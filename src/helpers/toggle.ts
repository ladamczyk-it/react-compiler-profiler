/**
 * Environment variable the profiler sets per build pass, so one unchanged
 * bundler config serves both halves of the comparison.
 */
export const COMPILER_ENV_VAR = 'REACT_COMPILER_ENABLED';

/** Plugin name reported by the bundler, and the marker the disabled pass contributes. */
export const PLUGIN_NAME = 'react-compiler-toggle';

/** Common options shared across bundler-specific toggle plugins. */
export interface ICompilerToggleOptions {
  /**
   * Whether React Compiler runs. Defaults to `REACT_COMPILER_ENABLED === 'true'`,
   * which is what the profiler sets — pass it explicitly only to pin one side.
   */
  enabled?: boolean;
  /** `'annotation'` compiles only components marked `"use memo"`. */
  compilationMode?: 'annotation' | 'infer' | 'all';
  /** Target an older React; `'17'`/`'18'` switch to `react-compiler-runtime`. */
  target?: '17' | '18' | '19';
}

/** Compiler options forwarded to `babel-plugin-react-compiler` / `reactCompilerPreset()`. */
export interface ICompilerPresetOptions {
  compilationMode?: 'annotation' | 'infer' | 'all';
  target?: '17' | '18' | '19';
}

/** Builds the compiler options object, omitting keys the caller didn't set. */
export const toPresetOptions = (options: ICompilerToggleOptions): ICompilerPresetOptions => {
  const preset: ICompilerPresetOptions = {};

  if (options.compilationMode !== undefined) {
    preset.compilationMode = options.compilationMode;
  }

  if (options.target !== undefined) {
    preset.target = options.target;
  }

  return preset;
};

/** Whether the compiler pass is active for the given toggle options and env. */
export const isCompilerEnabled = (options: ICompilerToggleOptions): boolean =>
  options.enabled ?? process.env[COMPILER_ENV_VAR] === 'true';
