import type { IMetrics } from '../types.ts';
import type { Page } from 'playwright';

/** Global the injected instrumentation publishes its counters on. */
const STATE_KEY = '__REACT_COMPILER_PROFILER__';

/**
 * React's `PerformedWork` fiber flag. `beginWork` sets it on every fiber that
 * actually rendered, and `createWorkInProgress` clears it on every fiber that is
 * cloned — so within one commit it is exactly "this fiber re-ran".
 */
const PERFORMED_WORK = 1;

/** Arguments handed to the in-page instrumentation, which has no closure scope. */
interface IInitArgs {
  stateKey: string;
  performedWork: number;
}

/** The counters the in-page instrumentation accumulates for one document. */
interface IRenderTally {
  /** True once React has called `inject` — proof the instrumentation is live. */
  injected: boolean;
  /** Commits observed; useful for diagnosing a scenario that measured nothing. */
  commits: number;
  /** Component renders summed across all commits. */
  renders: number;
  /** The same total, split by component display name. */
  byComponent: Record<string, number>;
}

/** Page-level metrics plus the per-component split that feeds scenario coverage. */
export interface IPageCapture {
  metrics: IMetrics;
  /** Renders attributed per component name. */
  byComponent: Record<string, number>;
}

/* ── In-page shapes ──────────────────────────────────────────────────────────
   The instrumentation runs in the browser, where this project's `types: ["node"]`
   tsconfig has no DOM globals. These describe only the fields it touches; they
   erase at build time, so nothing crosses into the page. */

/** The subset of a React fiber node the render walk reads. */
interface IFiber {
  alternate: IFiber | null;
  child: IFiber | null;
  sibling: IFiber | null;
  flags: number;
  elementType: unknown;
  type: unknown;
}

/** A `memo(...)` / `forwardRef(...)` wrapper, which is an object rather than a function. */
interface IComponentWrapper {
  displayName?: string;
  render?: unknown;
  type?: unknown;
}

/** What `react-dom` hands to `onCommitFiberRoot` — only `current` is of interest. */
interface IFiberRoot {
  current: IFiber;
}

interface IPerformanceEntry {
  startTime: number;
}

interface INavigationEntry {
  loadEventEnd: number;
}

interface IBrowserGlobals {
  performance: {
    getEntriesByName: (name: string) => IPerformanceEntry[];
    getEntriesByType: (type: string) => INavigationEntry[];
  };
}

/** Frozen so the same object can be handed to every page without aliasing risk. */
const sharedInitArgs: IInitArgs = Object.freeze({
  stateKey: STATE_KEY,
  performedWork: PERFORMED_WORK,
});

/**
 * Installs a minimal stand-in for the React DevTools global hook, which counts
 * renders for the lifetime of every document this page loads.
 *
 * Must run **before** the page navigates: `react-dom` reads
 * `__REACT_DEVTOOLS_GLOBAL_HOOK__` once, as its module initializes. Playwright
 * re-runs init scripts on every navigation, so counters reset per document —
 * which is what a `goto` step should mean.
 */
export const installRenderInstrumentation = async (page: Page): Promise<void> => {
  await page.addInitScript((args: IInitArgs) => {
    const tally: IRenderTally = {
      injected: false,
      commits: 0,
      renders: 0,
      byComponent: {},
    };

    /**
     * The component name for a fiber, or `null` for host fibers (`div`, text,
     * fragments) — those are DOM work, not React renders.
     */
    const nameOf = (fiber: IFiber): string | null => {
      const target = fiber.elementType ?? fiber.type;

      if (typeof target === 'function') {
        const fn = target as { displayName?: string; name?: string };

        return fn.displayName ?? fn.name ?? 'Anonymous';
      }

      if (typeof target === 'object' && target !== null) {
        const wrapper = target as IComponentWrapper;

        if (typeof wrapper.displayName === 'string') {
          return wrapper.displayName;
        }

        // `memo` keeps the component on `.type`, `forwardRef` on `.render`.
        const inner = wrapper.render ?? wrapper.type;

        if (typeof inner === 'function') {
          const fn = inner as { displayName?: string; name?: string };

          return fn.displayName ?? fn.name ?? 'Anonymous';
        }
      }

      return null;
    };

    /** Whether this fiber re-ran in the commit being walked. */
    const didRender = (fiber: IFiber): boolean =>
      fiber.alternate === null || (fiber.flags & args.performedWork) !== 0;

    /**
     * Walks the committed tree, tallying components that rendered. Iterative on
     * purpose — a deep tree would blow the stack on a recursive walk.
     */
    const walk = (root: IFiber): void => {
      const stack: IFiber[] = [root];

      while (stack.length > 0) {
        const fiber = stack.pop();

        if (fiber === undefined) {
          break;
        }

        const name = nameOf(fiber);

        if (name !== null && didRender(fiber)) {
          tally.renders += 1;
          tally.byComponent[name] = (tally.byComponent[name] ?? 0) + 1;
        }

        if (fiber.sibling !== null) {
          stack.push(fiber.sibling);
        }

        // A subtree React skipped wholesale still points at the *previous* tree's
        // children, whose flags are two commits stale. Nothing in it rendered.
        if (fiber.child !== null && fiber.child !== fiber.alternate?.child) {
          stack.push(fiber.child);
        }
      }
    };

    const hook = {
      // Both are read by `react-dom` before it will inject at all.
      isDisabled: false,
      supportsFiber: true,
      inject: (): number => {
        tally.injected = true;

        return 1;
      },
      onCommitFiberRoot: (_rendererId: number, root: IFiberRoot): void => {
        tally.commits += 1;
        walk(root.current);
      },
      onPostCommitFiberRoot: (): void => undefined,
      onCommitFiberUnmount: (): void => undefined,
      setStrictMode: (): void => undefined,
      checkDCE: (): void => undefined,
    };

    Object.defineProperty(globalThis, '__REACT_DEVTOOLS_GLOBAL_HOOK__', {
      value: hook,
      configurable: true,
      writable: true,
    });

    Object.defineProperty(globalThis, args.stateKey, {
      value: tally,
      configurable: true,
      writable: true,
    });
  }, sharedInitArgs);
};

interface ICapturedPageState {
  injected: boolean;
  commits: number;
  renders: number;
  byComponent: Record<string, number>;
  paintTimeMs: number;
  loadTimeMs: number;
}

const readPageState = (page: Page): Promise<ICapturedPageState> =>
  page.evaluate((stateKey: string) => {
    const tally = (globalThis as unknown as Record<string, IRenderTally | undefined>)[stateKey];
    const { performance } = globalThis as unknown as IBrowserGlobals;

    const [paint] = performance.getEntriesByName('first-contentful-paint');
    const [navigation] = performance.getEntriesByType('navigation');

    return {
      injected: tally?.injected ?? false,
      commits: tally?.commits ?? 0,
      renders: tally?.renders ?? 0,
      byComponent: tally?.byComponent ?? {},
      paintTimeMs: paint?.startTime ?? 0,
      loadTimeMs: navigation?.loadEventEnd ?? 0,
    };
  }, STATE_KEY);

const waitForCommit = async (page: Page): Promise<void> => {
  await page.waitForFunction((stateKey: string) => {
    const tally = (globalThis as unknown as Record<string, IRenderTally | undefined>)[stateKey];

    return (tally?.commits ?? 0) > 0;
  }, STATE_KEY);
};

/**
 * Waits for React's first commit when instrumentation is already live on the
 * page (`injected === true`) but hydration/mount has not committed yet
 * (`commits === 0`). On SSR/SSG apps, `goto` and `waitForSelector` on server
 * HTML can otherwise resolve before async `hydrateRoot` runs.
 */
export const waitForCommitIfInjected = async (page: Page): Promise<void> => {
  const captured = await readPageState(page);

  if (captured.injected && captured.commits === 0) {
    await waitForCommit(page);
  }
};

/**
 * Reads page-level metrics back out of the browser.
 *
 * Throws when React never injected into the hook — a silent `renderCount: 0`
 * would make the whole comparison read as "no renders on either side", which is
 * indistinguishable from a real result.
 */
export const capturePage = async (page: Page): Promise<IPageCapture> => {
  let captured = await readPageState(page);

  if (!captured.injected) {
    throw new Error(
      'React never registered with the profiler’s render instrumentation. The page ' +
        'may not be a React app, may render after the capture, or may use a React ' +
        'version that predates the DevTools hook.'
    );
  }

  if (captured.commits === 0) {
    await waitForCommit(page);
    captured = await readPageState(page);
  }

  return {
    metrics: {
      renderCount: captured.renders,
      paintTimeMs: captured.paintTimeMs,
      loadTimeMs: captured.loadTimeMs,
    },
    byComponent: captured.byComponent,
  };
};
