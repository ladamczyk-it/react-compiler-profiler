import { readFileSync } from 'fs';
import { builtinModules } from 'module';
import nodeResolve from '@rollup/plugin-node-resolve';
import esbuild from 'rollup-plugin-esbuild';
import json from '@rollup/plugin-json';
import commonjs from '@rollup/plugin-commonjs';
import terser from '@rollup/plugin-terser';

const pkg = JSON.parse(readFileSync('./package.json'));

const sourceDir = './src';
const outputDir = './bin';
const input = {
  cli: `${sourceDir}/cli.ts`,
};
const plugins = [
  nodeResolve({
    preferBuiltins: true,
  }),
  json(),
  commonjs(),
  esbuild({
    target: 'node22',
  }),
  terser(),
];

// Peer dependencies belong to the target project and must resolve from *its*
// node_modules at runtime — `playwright` drives its browser and `vite` builds its
// app. Bundling them would both break the bundle (their internals are not
// statically resolvable) and silently profile with this package's copies instead
// of the ones the project under test actually ships.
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
      entryFileNames: '[name].js',
    },
  ],
};
