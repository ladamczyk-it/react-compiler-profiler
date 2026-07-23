// A render counter on `window`, incremented during render on purpose: it is the
// signal the profiler's page-level render-count metric reads back over CDP.
// Deliberately not React state — writing state here would itself cause renders.
const KEY = '__RENDER_COUNT__';

globalThis[KEY] = 0;

/** Records one render of `name`. Called from component bodies, not effects. */
export const countRender = (name) => {
  globalThis[KEY] += 1;
  globalThis.__RENDER_LOG__ ??= {};
  globalThis.__RENDER_LOG__[name] = (globalThis.__RENDER_LOG__[name] ?? 0) + 1;
};
