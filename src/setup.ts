import { createTestMode } from "./core.js";
import { installMockFetch } from "./fetch.js";
import { installMockXHR } from "./xhr.js";
import { installTestModeOverlay } from "./browser.js";
import { readSSRState, ssrCookieKey, writeSSRState } from "./internal/ssr-state.js";
import { createCleanup } from "./internal/lifecycle.js";
import type { TestModeChange, TestModeOptions, TestModeOverlayOptions } from "./types.js";
import { changedPaths } from "./internal/change.js";

export type TestModeRefresh = (change: TestModeChange) => void;

export type SetupTestModeOptions = TestModeOptions & Readonly<{
  /** Opt in to sharing JSON with the server and restoring it after navigation. */
  ssr?: boolean;
  /**
   * SSR defaults to reloading the page after a change. Override for router
   * refresh/refetch; the argument names the API paths that changed.
   */
  refresh?: TestModeRefresh;
  /** Also intercept XMLHttpRequest (axios in the browser, jQuery). Default true. */
  xhr?: boolean;
  overlay?: TestModeOverlayOptions;
}>;

/** Install once in the browser entry. Existing fetch calls and Console commands stay the same. */
export const setupTestMode = ({
  ssr = false,
  refresh,
  xhr = true,
  overlay,
  beforeChange,
  ...options
}: SetupTestModeOptions = {}) => {
  let syncing = false;
  let stopped = false;
  let cookieKey = "";
  const runtime = createTestMode({
    ...options,
    beforeChange: state => {
      beforeChange?.(state);
      if (syncing) writeSSRState(cookieKey, state);
    },
  });
  const cleanups: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    syncing = false;
    clearTimeout(timer);
    createCleanup(cleanups)();
  };
  let update: TestModeRefresh | undefined = refresh;
  /** Replace the refresh function later, e.g. once React has a query client. Returns an undo. */
  const setRefresh = (next: TestModeRefresh) => {
    const previous = update;
    update = next;
    return () => {
      if (update === next) update = previous;
    };
  };
  if (!runtime.isAvailable()) return { runtime, stop, setRefresh };
  if (typeof window === "undefined") throw new TypeError("setupTestMode runs in the browser. Use withTestMode on the server.");
  cookieKey = ssrCookieKey(runtime.cookieKey);
  if (ssr) {
    const state = readSSRState(document.cookie, cookieKey);
    if (state) {
      runtime.set(state.entries);
      for (const item of state.overrides) {
        if (item.mode === "mock") runtime.setMock(item.path, item.data, item);
        else runtime.setPatch(item.path, item.data as Record<string, unknown>, item);
      }
    }
    // Test cookie availability during setup, before installing globals.
    writeSSRState(cookieKey, { entries: runtime.active(), overrides: runtime.overrides() });
    syncing = true;
  }
  try {
    cleanups.push(installMockFetch(runtime));
    if (xhr) cleanups.push(installMockXHR(runtime));
    cleanups.push(installTestModeOverlay(runtime, { datasetName: false, ...overlay }));
    update ??= ssr ? () => location.reload() : undefined;
    let last = runtime.getSnapshot();
    const pending = new Set<string>();
    cleanups.push(runtime.subscribe(() => {
      const current = runtime.getSnapshot();
      for (const path of changedPaths(runtime, last, current)) pending.add(path);
      last = current;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const paths = [...pending].sort();
        pending.clear();
        if (!stopped) update?.({ paths });
      }, 50);
    }));
  } catch (error) { stop(); throw error; }
  return { runtime, stop, setRefresh };
};
