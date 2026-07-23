import { getNoRestrictedImportsPaths } from '@ladamczyk/qoq-eslint-v9-js';

const rules = {
  'no-restricted-imports': [
    1,
    {
      paths: getNoRestrictedImportsPaths(),
    },
  ],
};

export default {
  prettier: {
    sources: ['.'],
  },
  knip: {
    entry: [
      './src/index.{js,ts}',
      './src/cli.{js,ts}',
      './src/vite.{js,ts}',
      './fixtures/demo-app/vite.config.js',
      './fixtures/demo-app/src/main.jsx',
      // Discovered by cosmiconfig at runtime, never imported — the end-to-end
      // `profile()` test runs with the fixture as its cwd and loads this.
      './fixtures/demo-app/profiler.config.js',
    ],
    project: ['./src/**/*.{js,ts}', './fixtures/**/*.{js,jsx}'],
    ignore: ['**/rollup.*.js', '**/vitest.config.js', 'eslint.config.js', 'qoq.config.js'],
    ignoreDependencies: [
      // build specific
      '@rollup/*',
      'rollup-*',
      'esbuild',
      'dotenv',
      // package specific
      '@commitlint/cli',
      // Named only as strings in COMPILER_PEER_DEPS and resolved from the target
      // project at runtime — installed here purely so the fixture can build.
      '@babel/core',
      'babel-plugin-react-compiler',
      '@types/babel__core',
    ],
  },
  eslint: [
    {
      template: 'qoq-eslint-v9-ts',
      files: ['src/**/*.ts'],
      rules,
    },
  ],
};
