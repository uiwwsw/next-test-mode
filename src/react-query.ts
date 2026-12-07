import type { TestModeChange } from "./types.js";

type QueryLike = Readonly<{ queryKey: readonly unknown[] }>;

/** The part of a TanStack Query client that is used. */
export type QueryClientLike = {
  invalidateQueries: (filters?: {
    // TanStack types its own Query; only queryKey is read here.
    predicate?: (query: any) => boolean;
  }) => unknown;
};

export type QueryRefreshOptions = Readonly<{
  /**
   * Decide which queries to refetch for a change. Without it, a query is
   * refetched when its key mentions a changed path or one of its words
   * (`['cart']` for `/api/cart`); when no query matches, all are refetched.
   */
  match?: (query: QueryLike, change: TestModeChange) => boolean;
  /** The Next.js router. Its refresh() re-renders server prefetches (HydrationBoundary). */
  router?: { refresh: () => void };
}>;

const IGNORED = /^(api|v\d+|:.*|\*)$/i;

const strings = (value: unknown, output: string[] = []): string[] => {
  if (typeof value === "string") output.push(value.toLowerCase());
  else if (typeof value === "number") output.push(String(value));
  else if (Array.isArray(value))
    for (const item of value) strings(item, output);
  else if (value && typeof value === "object")
    for (const item of Object.values(value)) strings(item, output);
  return output;
};

/**
 * A refresh function for setupTestMode / setupNextTestModeClient that
 * refetches the affected queries in place of reloading the page, so forms
 * and open dialogs keep their state.
 */
export const createQueryRefresh =
  (client: QueryClientLike, { match, router }: QueryRefreshOptions = {}) =>
  async (change: TestModeChange = { paths: [] }): Promise<void> => {
    router?.refresh();
    if (match) {
      await client.invalidateQueries({
        predicate: (query: QueryLike) => match(query, change),
      });
      return;
    }
    const paths = change.paths.map((path) => path.toLowerCase());
    const words = new Set(
      paths.flatMap((path) =>
        path.split("/").filter((part) => part && !IGNORED.test(part)),
      ),
    );
    let matched = false;
    if (paths.length)
      await client.invalidateQueries({
        predicate: (query: QueryLike) => {
          const hit = strings(query.queryKey).some(
            (text) =>
              words.has(text) || paths.some((path) => text.includes(path)),
          );
          matched ||= hit;
          return hit;
        },
      });
    // An unknown key shape must still show the new data.
    if (!matched) await client.invalidateQueries();
  };
