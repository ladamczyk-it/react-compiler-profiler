import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import {
  COMPILER_ENV_VAR,
  isCompilerEnabled,
  PLUGIN_NAME,
  toPresetOptions,
} from './helpers/toggle.ts';

import type { ICompilerToggleOptions } from './helpers/toggle.ts';

export { COMPILER_ENV_VAR, PLUGIN_NAME };

/** Webpack/Rspack loader `include`/`exclude` condition. */
export type TRuleCondition = RegExp | string | (RegExp | string)[];

/** Options for the Docusaurus {@link reactCompilerToggle} plugin. */
export interface IReactCompilerDocusaurusOptions extends ICompilerToggleOptions {
  /** Override paths included by the React Compiler Babel pre-loader. */
  include?: TRuleCondition;
  /** Override paths excluded from the React Compiler pre-loader (default `/node_modules/`). */
  exclude?: TRuleCondition;
}

/** Minimal Docusaurus context shape needed by the plugin. */
interface IDocusaurusContext {
  siteDir: string;
}

/** Minimal Webpack/Rspack rule emitted by `configureWebpack`. */
interface IWebpackRule {
  test: RegExp;
  enforce: 'pre';
  include?: TRuleCondition;
  exclude: TRuleCondition;
  use: {
    loader: string;
    options: {
      babelrc: false;
      configFile: false;
      sourceType: 'unambiguous';
      plugins: unknown[];
    };
  };
}

/** Minimal Docusaurus plugin shape so `@docusaurus/types` is not required at build time. */
export interface IDocusaurusPlugin {
  name: string;
  configureWebpack?: () => { module: { rules: IWebpackRule[] } };
}

/** Docusaurus plugin factory (`PluginModule`) accepted directly in `docusaurus.config` `plugins`. */
export type TDocusaurusPluginFactory = (context: IDocusaurusContext) => IDocusaurusPlugin;

/**
 * Resolves `specifier` from `searchDirs` in order, falling back to `require.resolve`
 * from this package. Throws with an actionable message if none can resolve it.
 */
const resolveModule = (specifier: string, searchDirs: readonly string[]): string => {
  for (const dir of searchDirs) {
    try {
      const req = createRequire(join(dir, 'noop.js'));

      return req.resolve(specifier);
    } catch {
      // Try next search directory.
    }
  }

  const localReq = createRequire(import.meta.url);

  try {
    return localReq.resolve(specifier);
  } catch (error) {
    throw new Error(
      `Could not resolve "${specifier}" from ${searchDirs[0] ?? process.cwd()}. ` +
        `Ensure Docusaurus and "babel-plugin-react-compiler" are installed.`,
      { cause: error }
    );
  }
};

/**
 * Collects directories where Docusaurus's own Babel toolchain (`babel-loader`,
 * `@babel/plugin-syntax-jsx`, `@babel/plugin-syntax-typescript`) lives — handles
 * both hoisted npm layouts and strict pnpm layouts where they sit under `@docusaurus/core`
 * or `@docusaurus/babel`.
 */
const docusaurusSearchDirs = (siteDir: string): string[] => {
  const dirs = [siteDir];
  const siteReq = createRequire(join(siteDir, 'noop.js'));

  for (const pkg of ['@docusaurus/core/package.json', '@docusaurus/babel/package.json']) {
    try {
      dirs.push(dirname(siteReq.resolve(pkg)));
    } catch {
      // Package may be absent in unit tests or custom layouts.
    }
  }

  try {
    const babelDir = dirs.find((dir) => dir !== siteDir) ?? siteDir;
    const babelReq = createRequire(join(babelDir, 'noop.js'));

    for (const preset of [
      '@babel/preset-react/package.json',
      '@babel/preset-typescript/package.json',
    ]) {
      try {
        dirs.push(dirname(babelReq.resolve(preset)));
      } catch {
        // Optional preset.
      }
    }
  } catch {
    // Ignore.
  }

  return dirs;
};

/** Builds a Babel `enforce: 'pre'` rule that runs React Compiler while preserving TS/JSX syntax. */
const createPreRule = (
  test: RegExp,
  loader: string,
  syntaxPlugin: unknown,
  compilerEntry: unknown,
  options: IReactCompilerDocusaurusOptions
): IWebpackRule => ({
  test,
  enforce: 'pre',
  ...(options.include !== undefined ? { include: options.include } : {}),
  exclude: options.exclude ?? /node_modules/,
  use: {
    loader,
    options: {
      babelrc: false,
      configFile: false,
      sourceType: 'unambiguous',
      plugins: [syntaxPlugin, compilerEntry],
    },
  },
});

/**
 * Turns React Compiler on or off for one Docusaurus build, so the same
 * `docusaurus.config` produces both halves of a profiling comparison.
 *
 * Works with both classic Babel builds and Docusaurus Faster (`swcJsLoader` /
 * Rspack) by running `babel-plugin-react-compiler` as a syntax-preserving `pre`
 * loader before Docusaurus's own JS/TS loader.
 *
 * @example
 * ```ts
 * import { reactCompilerToggle } from '@ladamczyk/react-compiler-profiler/docusaurus';
 *
 * export default {
 *   // ...
 *   plugins: [reactCompilerToggle()],
 * };
 * ```
 */
export const reactCompilerToggle = (
  options: IReactCompilerDocusaurusOptions = {}
): TDocusaurusPluginFactory => {
  if (!isCompilerEnabled(options)) {
    return () => ({ name: `${PLUGIN_NAME}:disabled` });
  }

  const presetOptions = toPresetOptions(options);

  return (context: IDocusaurusContext): IDocusaurusPlugin => ({
    name: PLUGIN_NAME,
    configureWebpack: () => {
      const searchDirs = docusaurusSearchDirs(context.siteDir);
      const loader = resolveModule('babel-loader', searchDirs);
      const syntaxJsx = resolveModule('@babel/plugin-syntax-jsx', searchDirs);
      const syntaxTs = resolveModule('@babel/plugin-syntax-typescript', searchDirs);
      const compiler = resolveModule('babel-plugin-react-compiler', [context.siteDir]);
      const compilerEntry = [compiler, presetOptions];

      return {
        module: {
          rules: [
            createPreRule(/\.(js|jsx|mjs)$/i, loader, syntaxJsx, compilerEntry, options),
            createPreRule(/\.ts$/i, loader, syntaxTs, compilerEntry, options),
            createPreRule(/\.tsx$/i, loader, [syntaxTs, { isTSX: true }], compilerEntry, options),
          ],
        },
      };
    },
  });
};
