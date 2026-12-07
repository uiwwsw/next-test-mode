import { connection } from "next/server";
import { api } from "../../lib/api";

// Ordinary SSR through axios (node:http); call sites stay unchanged.
export default async function Page() {
  await connection();
  const { data: cart } = await api.get("/api/cart");
  return (
    <main>
      <h1>axios cart</h1>
      <strong data-axios-total>{cart.total}</strong>
    </main>
  );
}
