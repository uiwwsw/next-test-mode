"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { TestMode } from "./core.js";
import type {
  ResponseOverride,
  TestModeChange,
  TestModeSearchInput,
  TestModeSearchResult,
  TestModeSnapshot,
} from "./types.js";

// The server cannot see browser storage. Rendering "nothing selected" there
// and during hydration keeps the server HTML and the first client render equal;
// React switches to the real selection right after hydration.
const SERVER_SNAPSHOT: TestModeSnapshot = Object.freeze({
  enabled: false,
  entries: Object.freeze([]) as readonly string[],
  overrides: Object.freeze([]) as readonly ResponseOverride[],
  revision: 0,
});
const EMPTY_SEARCH: TestModeSearchResult = Object.freeze({
  features: Object.freeze([]) as TestModeSearchResult["features"],
  stories: Object.freeze([]) as TestModeSearchResult["stories"],
});
const serverSnapshot = () => SERVER_SNAPSHOT;
const subscribeToNothing = () => () => {};

/**
 * Subscribe a component to the runtime. Returns the same frozen object until
 * the selection, the overrides or the catalog change. A missing runtime (test
 * mode not loaded in this build) reads as disabled and empty.
 */
export const useTestMode = (
  runtime: TestMode | null | undefined,
): TestModeSnapshot =>
  useSyncExternalStore(
    runtime ? runtime.subscribe : subscribeToNothing,
    runtime ? runtime.getSnapshot : serverSnapshot,
    serverSnapshot,
  );

/** Selected feature keys, the React form of runtime.active(). */
export const useTestModeActive = (
  runtime: TestMode | null | undefined,
): readonly string[] =>
  useTestMode(runtime).entries;

/** Console values set with test.mock() / test.patch(), the React form of runtime.overrides(). */
export const useTestModeOverrides = (
  runtime: TestMode | null | undefined,
): readonly ResponseOverride[] => useTestMode(runtime).overrides;

/**
 * The React form of runtime.search(). The result keeps its identity until the
 * runtime changes or the search input changes by value, so an inline object
 * such as { page: '/cart', query } does not cause extra work.
 */
export const useTestModeSearch = (
  runtime: TestMode | null | undefined,
  input: TestModeSearchInput = {},
): TestModeSearchResult => {
  const snapshot = useTestMode(runtime);
  const key = JSON.stringify(input);
  return useMemo(
    () =>
      !runtime || snapshot === SERVER_SNAPSHOT
        ? EMPTY_SEARCH
        : runtime.search(input),
    // `input` is represented by `key`, its value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runtime, snapshot, key],
  );
};

/**
 * Use this refresh function while the component is mounted. For functions
 * that need React state, such as a query client or the router. Keep the
 * function's identity stable (useMemo / useCallback).
 */
export const useTestModeRefresh = (
  controller:
    | {
        setRefresh: (
          refresh: (change: TestModeChange) => void | Promise<void>,
        ) => () => void;
      }
    | null
    | undefined,
  refresh: (change: TestModeChange) => void | Promise<void>,
) => {
  useEffect(() => controller?.setRefresh(refresh), [controller, refresh]);
};
