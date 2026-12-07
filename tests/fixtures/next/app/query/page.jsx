import { connection } from "next/server";
import {
  HydrationBoundary,
  QueryClient,
  dehydrate,
} from "@tanstack/react-query";
import Providers from "./providers";
import Cart from "./cart";

// Server prefetch handed to the browser through HydrationBoundary.
export default async function Page() {
  await connection();
  const queryClient = new QueryClient();
  await queryClient.prefetchQuery({
    queryKey: ["cart"],
    queryFn: async () =>
      (
        await fetch("http://127.0.0.1:4181/api/cart", { cache: "no-store" })
      ).json(),
  });
  return (
    <Providers>
      <HydrationBoundary state={dehydrate(queryClient)}>
        <Cart />
      </HydrationBoundary>
    </Providers>
  );
}
