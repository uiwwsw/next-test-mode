"use client";
import { useQuery } from "@tanstack/react-query";

export default function Cart() {
  // Prefetched on the server; the browser refetches through the app's own API.
  const cart = useQuery({
    queryKey: ["cart"],
    queryFn: async () => {
      window.__clientFetches = (window.__clientFetches ?? 0) + 1;
      return (await fetch("/api/cart")).json();
    },
  });
  return (
    <>
      <strong data-query-total>{cart.data?.total ?? "Loading"}</strong>
      <input data-query-note defaultValue="" aria-label="Note" />
    </>
  );
}
