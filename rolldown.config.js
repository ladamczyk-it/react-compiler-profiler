import { readFileSync } from 'fs';
import { defineConfig } from 'rolldown';

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'));

const sourceDir = './src';

// Peer dependencies belong to the target project and must resolve from *its*
// node_modules at runtime — `playwright` drives its browser and `vite` builds its
// app. Bundling them would both break the bundle (their internals are not
// statically resolvable) and silently profile with this package's copies instead
// of the ones the project under test actually ships. Node builtins are handled by
// `platform: 'node'`, which covers the `node:`-prefixed specifiers used throughout.
const external = [
  ...Object.keys(pkg.dependencies),
  ...Object.keys(pkg.peerDependencies),
  // Dynamically imported by `src/vite.ts` on the v6 path. Deliberately not a
  // declared peer (see D11), but a devDependency here — so it *is* resolvable
  // and has to be named, or it would be bundled.
  '@rolldown/plugin-babel',
];

export default defineConfig([
  {
    platform: 'node',
    input: {
      index: `${sourceDir}/index.ts`,
      vite: `${sourceDir}/vite.ts`,
    },
    external,
    output: [
      {
        dir: './lib',
        format: 'esm',
        entryFileNames: '[name].mjs',
        chunkFileNames: '[name]-[hash].mjs',
      },
      {
        dir: './lib',
        format: 'cjs',
        entryFileNames: '[name].cjs',
        chunkFileNames: '[name]-[hash].cjs',
      },
    ],
  },
  {
    platform: 'node',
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
