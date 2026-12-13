import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { reactCompilerToggle } from '../../src/vite.ts';

// The profiler builds this fixture twice with REACT_COMPILER_ENABLED flipped, so
// the config itself stays identical across both passes — that is the whole point
// of the toggle.
export default defineConfig({
  plugins: [react(), reactCompilerToggle()],
  build: {
    // Keeps bundle diffing between the two passes readable.
    minify: false,
  },
});
