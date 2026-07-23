import { readFileSync } from 'fs';
import { builtinModules } from 'module';
import typescript from '@rollup/plugin-typescript';

const pkg = JSON.parse(readFileSync('./package.json'));

const sourceDir = './src';
const outputDir = './lib';
const input = {
  index: `${sourceDir}/index.ts`,
  vite: `${sourceDir}/vite.ts`,
};
const plugins = [
  typescript({
    exclude: ['**/*.test.{js,ts}', '**/cli.ts'],
  }),
];

// Peer dependencies belong to the target project — `src/vite.ts` imports `vite`
// and pulls the compiler packages in dynamically, and none of them may be bundled.
const external = [
  ...builtinModules,
  ...Object.keys(pkg.dependencies),
  ...Object.keys(pkg.peerDependencies),
];

export default {
  input,
  plugins,
  external,
  output: [
    {
      dir: outputDir,
      format: 'esm',
      entryFileNames: '[name].mjs',
    },
    {
      dir: outputDir,
      format: 'cjs',
      entryFileNames: '[name].cjs',
    },
  ],
};
