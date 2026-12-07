import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import axios, { AxiosError } from "axios";
import {
  createMockFetch,
  createServerTestMode,
  createTestMode,
  defineMock,
  httpResult,
  isTestModeResponse,
  TEST_MODE_HEADER,
} from "../dist/index.js";
import { installAxiosTestMode } from "../dist/axios.js";
import { createQueryRefresh } from "../dist/react-query.js";

const upstream = async () =>
  new Response(JSON.stringify({ source: "real", total: 42 }), {
    headers: { "content-type": "application/json", "x-upstream": "yes" },
  });
const setup = (options = {}) => {
  const runtime = createTestMode({ enabled: true, ...options });
  return { runtime, fetch: createMockFetch(runtime, { originalFetch: upstream }) };
};
const elapsed = async (run) => {
  const started = performance.now();
  const value = await run();
  return { value, ms: performance.now() - started };
};

test("mocked and patched responses carry the marker header; real ones do not", async () => {
  const { runtime, fetch } = setup();
  const real = await fetch("http://api.test/api/cart");
  assert.equal(real.headers.get(TEST_MODE_HEADER), null);
  assert.equal(isTestModeResponse(real), false);

  runtime.setMock("/api/cart", { message: "Try again" }, { status: 503 });
  const mocked = await fetch("http://api.test/api/cart");
  assert.equal(mocked.status, 503);
  assert.equal(mocked.headers.get("x-test-mode"), "mock");
  assert.equal(isTestModeResponse(mocked), true);
  // The usual application error keeps the response, directly or as its cause.
  assert.equal(isTestModeResponse(Object.assign(new Error("x"), { response: mocked })), true);
  assert.equal(isTestModeResponse(new Error("x", { cause: mocked })), true);
  assert.equal(isTestModeResponse(new Error("x")), false);
  assert.equal(isTestModeResponse(null), false);

  runtime.setPatch("/api/cart", { total: 1 });
  const patched = await fetch("http://api.test/api/cart");
  assert.equal(patched.headers.get("x-test-mode"), "patch");
  assert.equal(patched.headers.get("x-upstream"), "yes");
  assert.deepEqual(await patched.json(), { source: "real", total: 1 });
});

test("delays hold mocks and real responses; never stays pending until aborted", async () => {
  const { runtime, fetch } = setup();
  runtime.setMock("/api/cart", { total: 0 }, { delay: 120 });
  const mocked = await elapsed(() => fetch("http://api.test/api/cart"));
  assert.ok(mocked.ms >= 110, `mock answered after ${mocked.ms}ms`);
  assert.deepEqual(await mocked.value.json(), { total: 0 });

  runtime.setDelay("/api/cart", 120);
  assert.deepEqual(runtime.overrides(), [
    { path: "/api/cart", method: "GET", mode: "patch", data: {}, delay: 120 },
  ]);
  const slowed = await elapsed(() => fetch("http://api.test/api/cart"));
  assert.ok(slowed.ms >= 110, `real response answered after ${slowed.ms}ms`);
  assert.deepEqual(await slowed.value.json(), { source: "real", total: 42 });

  // A delay-only patch leaves non-object responses alone.
  const text = createMockFetch(runtime, {
    originalFetch: async () => new Response("plain", { headers: { "content-type": "text/plain" } }),
  });
  assert.equal(await (await text("http://api.test/api/cart")).text(), "plain");

  runtime.setMock("/api/cart", {}, { delay: Infinity });
  assert.equal(runtime.overrides()[0].delay, "never");
  const controller = new AbortController();
  const pending = fetch("http://api.test/api/cart", { signal: controller.signal });
  const state = await Promise.race([
    pending.then(() => "settled", () => "settled"),
    new Promise((resolve) => setTimeout(() => resolve("pending"), 150)),
  ]);
  assert.equal(state, "pending");
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });

  assert.throws(() => runtime.setMock("/api/cart", {}, { delay: -1 }), RangeError);
  assert.throws(() => runtime.setMock("/api/cart", {}, { delay: 600001 }), RangeError);
  assert.throws(() => runtime.setDelay("/api/cart", "soon"), RangeError);
});

test("test.fail makes fetch reject like a network failure, optionally after a delay", async () => {
  const { runtime, fetch } = setup();
  runtime.setFailure("/api/cart", { delay: 60 });
  assert.deepEqual(runtime.overrides(), [
    { path: "/api/cart", method: "GET", mode: "mock", data: null, status: 200, statusText: "OK", delay: 60, error: "network" },
  ]);
  const started = performance.now();
  const error = await fetch("http://api.test/api/cart").catch((caught) => caught);
  assert.ok(performance.now() - started >= 50);
  assert.ok(error instanceof TypeError);
  assert.equal(error.message, "Failed to fetch");
  assert.equal(isTestModeResponse(error), true);
  // Other methods and paths are untouched.
  assert.equal((await fetch("http://api.test/api/cart", { method: "POST" })).status, 200);
  runtime.resetOverrides("/api/cart");
  assert.equal((await (await fetch("http://api.test/api/cart")).json()).source, "real");
});

test("registered features can delay and fail through httpResult", async () => {
  const { runtime, fetch } = setup({
    definitions: [
      defineMock("/api/slow", () => httpResult({ data: { ok: true }, status: 200, statusText: "OK", delay: 80 }), { caseKey: "slow" }),
      defineMock("/api/down", () => httpResult({ data: null, status: 200, statusText: "", error: "network" }), { caseKey: "down" }),
    ],
  });
  runtime.set(["/api/slow:slow", "/api/down:down"]);
  const slow = await elapsed(() => fetch("http://api.test/api/slow"));
  assert.ok(slow.ms >= 70);
  await assert.rejects(fetch("http://api.test/api/down"), TypeError);
});

test("delay and failure cross the SSR cookie to the server runtime", async () => {
  const state = { v: 1, entries: [], overrides: [
    { path: "/api/cart", method: "GET", mode: "mock", data: { total: 0 }, status: 200, statusText: "OK", delay: 70 },
    { path: "/api/user", method: "GET", mode: "mock", data: null, status: 200, statusText: "OK", error: "network" },
  ] };
  const { runtime, fetch } = createServerTestMode({
    enabled: true,
    ssr: true,
    cookieHeader: `test-mode.entries.ssr=${encodeURIComponent(JSON.stringify(state))}`,
    originalFetch: upstream,
  });
  assert.equal(runtime.overrides().length, 2);
  const slow = await elapsed(() => fetch("http://api.test/api/cart"));
  assert.ok(slow.ms >= 60);
  assert.deepEqual(await slow.value.json(), { total: 0 });
  await assert.rejects(fetch("http://api.test/api/user"), TypeError);
});

test("axios sees delays as a slow server: timeout, cancellation, network error and marker", async () => {
  const api = await new Promise((resolve) => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end('{"source":"real"}');
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
  const runtime = createTestMode({ enabled: true });
  const client = axios.create({ baseURL: `http://127.0.0.1:${api.address().port}`, adapter: "http" });
  installAxiosTestMode(client, { runtime, AxiosError });
  try {
    runtime.setMock("/api/cart", { total: 0 }, { delay: 80 });
    const mocked = await elapsed(() => client.get("/api/cart"));
    assert.ok(mocked.ms >= 70);
    assert.equal(mocked.value.headers["x-test-mode"], "mock");
    assert.equal(isTestModeResponse(mocked.value), true);

    runtime.setMock("/api/cart", {}, { delay: "never" });
    const timeout = await client.get("/api/cart", { timeout: 60 }).catch((caught) => caught);
    assert.equal(timeout.code, "ECONNABORTED");
    assert.match(timeout.message, /timeout of 60ms exceeded/);

    const controller = new AbortController();
    const canceled = client.get("/api/cart", { signal: controller.signal }).catch((caught) => caught);
    setTimeout(() => controller.abort(), 30);
    assert.equal(axios.isCancel(await canceled), true);

    runtime.setFailure("/api/cart");
    const down = await client.get("/api/cart").catch((caught) => caught);
    assert.ok(down instanceof AxiosError);
    assert.equal(down.code, "ERR_NETWORK");
    assert.equal(down.response, undefined);
    assert.equal(isTestModeResponse(down), true);

    runtime.setMock("/api/cart", { message: "Try again" }, { status: 503 });
    const unavailable = await client.get("/api/cart").catch((caught) => caught);
    assert.equal(unavailable.response.status, 503);
    assert.equal(isTestModeResponse(unavailable), true);

    runtime.setPatch("/api/cart", { extra: 1 }, { delay: 60 });
    const patched = await elapsed(() => client.get("/api/cart"));
    assert.ok(patched.ms >= 50);
    assert.deepEqual(patched.value.data, { source: "real", extra: 1 });
    assert.equal(patched.value.headers["x-test-mode"], "patch");

    runtime.clear();
    const real = await client.get("/api/cart");
    assert.equal(isTestModeResponse(real), false);
  } finally {
    await new Promise((done) => api.close(done));
  }
});

test("createQueryRefresh invalidates the affected queries and falls back to all", async () => {
  const queries = [["cart"], ["products", 3], ["user", { scope: "/api/profile" }], ["settings"]].map((queryKey) => ({ queryKey }));
  const calls = [];
  const client = {
    invalidateQueries: async (filters) => {
      calls.push(filters?.predicate ? queries.filter(filters.predicate).map((query) => query.queryKey[0]) : "all");
    },
  };
  let refreshed = 0;
  const router = { refresh: () => refreshed++ };
  const refresh = createQueryRefresh(client, { router });

  await refresh({ paths: ["/api/cart"] });
  assert.deepEqual(calls, [["cart"]]);
  await refresh({ paths: ["/api/v1/products/:id", "/api/profile"] });
  assert.deepEqual(calls[1], ["products", "user"]);
  await refresh({ paths: ["/api/unknown"] });
  assert.deepEqual(calls.slice(2), [[], "all"]);
  await refresh({ paths: [] });
  assert.equal(calls[4], "all");
  await refresh();
  assert.equal(calls[5], "all");
  assert.equal(refreshed, 5);

  calls.length = 0;
  const custom = createQueryRefresh(client, {
    match: (query, change) => change.paths.includes("/api/cart") && query.queryKey[0] === "settings",
  });
  await custom({ paths: ["/api/cart"] });
  assert.deepEqual(calls, [["settings"]]);
});
