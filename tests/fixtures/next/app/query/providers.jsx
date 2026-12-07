"use client";
import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { createQueryRefresh } from "@uiwwsw/next-test-mode/react-query";
import { useTestModeRefresh } from "@uiwwsw/next-test-mode/react";

const controller =
  (process.env.NODE_ENV === "development" ||
    process.env.NEXT_PUBLIC_NEXT_TEST_MODE === "1") &&
  typeof window !== "undefined"
    ? require("../../test-mode/client").controller
    : null;

// Replaces the default full page reload while this page is shown.
function TestModeQueryRefresh() {
  const queryClient = useQueryClient();
  const router = useRouter();
  // ?mode=router proves the server path alone: no client query is refetched.
  const routerOnly = useSearchParams().get("mode") === "router";
  const refresh = useMemo(
    () =>
      createQueryRefresh(queryClient, {
        router,
        ...(routerOnly ? { match: () => false } : {}),
      }),
    [queryClient, router, routerOnly],
  );
  useTestModeRefresh(controller, refresh);
  return null;
}

export default function Providers({ children }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 60000 } },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <TestModeQueryRefresh />
      {children}
    </QueryClientProvider>
  );
}
