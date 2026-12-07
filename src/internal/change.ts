import type { TestMode } from "../core.js";
import type { TestModeSnapshot } from "../types.js";

/** API pathnames whose response differs between two snapshots. */
export const changedPaths = (
  runtime: TestMode,
  before: TestModeSnapshot,
  after: TestModeSnapshot,
): string[] => {
  const paths = new Set<string>();
  const overrides = (snapshot: TestModeSnapshot) =>
    new Map(
      snapshot.overrides.map((item) => [
        `${item.method} ${item.path}`,
        { path: item.path, value: JSON.stringify(item) },
      ]),
    );
  const [previous, current] = [overrides(before), overrides(after)];
  for (const [key, item] of [...previous, ...current])
    if (previous.get(key)?.value !== current.get(key)?.value)
      paths.add(item.path);

  const catalog = runtime.list();
  const pathOf = new Map(
    [...catalog.active, ...catalog.inactive].map((item) => [
      item.key,
      item.path,
    ]),
  );
  const [selected, deselected] = [
    new Set(after.entries),
    new Set(before.entries),
  ];
  for (const key of [...selected, ...deselected])
    if (selected.has(key) !== deselected.has(key))
      paths.add(pathOf.get(key) ?? key);
  return [...paths].sort();
};
