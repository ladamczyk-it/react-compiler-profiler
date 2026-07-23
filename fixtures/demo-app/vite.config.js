import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { reactCompilerToggle } from '../../src/vite.ts';

// The profiler builds this fixture twice with REACT_COMPILER_ENABLED flipped, so
// the config itself stays identical across both passes — that is the whole point
// of the toggle. `root` is pinned to the repo so the peer-dependency check resolves
// against the profiler's own node_modules rather than this fixture directory.
export default defineConfig({
  plugins: [react(), reactCompilerToggle({ root: new URL('../..', import.meta.url).pathname })],
  build: {
    // Keeps bundle diffing between the two passes readable.
    minify: false,
  },
});
