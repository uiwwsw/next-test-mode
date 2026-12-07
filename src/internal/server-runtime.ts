import type { TestMode } from "../core.js";

/** Finds the runtime that belongs to the server request running right now. */
export type ServerRuntimeLookup = (
  path?: string,
) => TestMode | null | Promise<TestMode | null>;

// Bundlers can load this package more than once in a single server process
// (instrumentation and page code). A global registry lets them meet.
const KEY = Symbol.for("@uiwwsw/next-test-mode.server-runtimes");
const lookups = (): Set<ServerRuntimeLookup> => {
  const scope = globalThis as { [KEY]?: Set<ServerRuntimeLookup> };
  return (scope[KEY] ??= new Set());
};

export const registerServerRuntime = (lookup: ServerRuntimeLookup) => {
  lookups().add(lookup);
  return () => {
    lookups().delete(lookup);
  };
};

export const currentServerRuntime = async (path?: string) => {
  for (const lookup of [...lookups()]) {
    const runtime = await lookup(path);
    if (runtime) return runtime;
  }
  return null;
};
