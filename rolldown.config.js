import { readFileSync } from 'fs';
import { builtinModules } from 'module';
import { defineConfig } from 'rolldown';

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'));

const sourceDir = './src';

// Peer dependencies belong to the target project and must resolve from *its*
// node_modules at runtime — `playwright` drives its browser and `vite` builds its
// app. Bundling them would both break the bundle (their internals are not
// statically resolvable) and silently profile with this package's copies instead
// of the ones the project under test actually ships.
const external = [
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
  ...Object.keys(pkg.dependencies),
  ...Object.keys(pkg.peerDependencies),
];

export default defineConfig([
  {
    input: {
      docusaurus: `${sourceDir}/docusaurus.ts`,
      index: `${sourceDir}/index.ts`,
      vite: `${sourceDir}/vite.ts`,
    },
    external,
    output: [
      {
        dir: './lib',
        format: 'esm',
        entryFileNames: '[name].js',
        chunkFileNames: '[name]-[hash].js',
      },
    ],
  },
  {
    input: {
      cli: `${sourceDir}/cli.ts`,
    },
    external,
    output: [
      {
        dir: './bin',
        entryFileNames: '[name].js',
        minify: true,
      },
    ],
  },
]);
