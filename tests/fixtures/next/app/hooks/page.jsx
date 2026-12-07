"use client";
import { useRef } from "react";
import {
  useTestMode,
  useTestModeActive,
  useTestModeSearch,
} from "@uiwwsw/next-test-mode/react";

// Same condition as the generated instrumentation-client: the catalog stays
// out of builds that do not opt in, and the hooks then read as disabled.
// Client components are also evaluated on the server, where there is no runtime.
const runtime =
  (process.env.NODE_ENV === "development" ||
    process.env.NEXT_PUBLIC_NEXT_TEST_MODE === "1") &&
  typeof window !== "undefined"
    ? require("../../test-mode/client").controller.runtime
    : null;

export default function Page() {
  const renders = useRef(0);
  renders.current++;
  const { enabled, overrides } = useTestMode(runtime);
  const active = useTestModeActive(runtime);
  const { features } = useTestModeSearch(runtime, { query: "cart" });
  return (
    <main>
      <p data-hook-enabled>{String(enabled)}</p>
      <p data-hook-active>{active.join(",") || "none"}</p>
      <p data-hook-overrides>{overrides.length}</p>
      {/* The count differs between server and browser by design. */}
      <p data-hook-renders suppressHydrationWarning>
        {renders.current}
      </p>
      {features.map((feature) => (
        <button
          key={feature.key}
          data-hook-feature={feature.key}
          aria-pressed={feature.active}
          onClick={() => runtime.toggle(feature.key)}
        >
          {feature.key}
        </button>
      ))}
    </main>
  );
}
