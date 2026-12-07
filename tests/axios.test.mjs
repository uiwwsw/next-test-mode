import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import axios, { AxiosError } from "axios";
import { createTestMode, defineMock, definePatch } from "../dist/core.js";
import { installAxiosTestMode } from "../dist/axios.js";
import { getServerTestMode, withTestMode } from "../dist/node.js";

const definitions = [
  defineMock("/api/cart", () => ({ total: 0, source: "mock" }), {
    caseKey: "empty",
  }),
  defineMock(
    "/api/echo",
    ({ body, params, headers, method }) => ({
      body,
      params,
      method,
      token: headers.get("x-token"),
    }),
    { caseKey: "echo", method: "POST" },
  ),
];
const patchDefinitions = [
  definePatch("/api/user", (user) => ({ ...user, visits: user.visits + 1 }), {
    caseKey: "visit",
  }),
];

const listen = (handler) =>
  new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, "127.0.0.1", () =>
      resolve({
        server,
        origin: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(done)),
      }),
    );
  });

const upstream = () => {
  const seen = [];
  return listen((request, response) => {
    seen.push(`${request.method} ${request.url}`);
    const status = request.url.startsWith("/api/missing") ? 404 : 200;
    response.writeHead(status, {
      "content-type": "application/json",
      "x-upstream": "yes",
    });
    response.end(
      JSON.stringify({ source: "real", visits: 1, path: request.url }),
    );
  }).then((item) => ({ ...item, seen }));
};

test("an explicit runtime mocks and patches real axios requests over node:http", async () => {
  const api = await upstream();
  const runtime = createTestMode({ enabled: true, definitions, patchDefinitions });
  const client = axios.create({ baseURL: api.origin, adapter: "http" });
  const stop = installAxiosTestMode(client, { runtime });
  try {
    assert.equal((await client.get("/api/cart")).data.source, "real");
    runtime.set(["/api/cart:empty", "/api/echo:echo", "/api/user:visit"]);

    const mocked = await client.get("/api/cart");
    assert.deepEqual(mocked.data, { total: 0, source: "mock" });
    assert.equal(mocked.status, 200);
    assert.match(String(mocked.headers["content-type"]), /application\/json/);

    const echoed = await client.post(
      "/api/echo",
      { name: "kim" },
      { params: { page: 2 }, headers: { "x-token": "abc" } },
    );
    assert.deepEqual(echoed.data, {
      body: { name: "kim" },
      params: { page: "2" },
      method: "POST",
      token: "abc",
    });

    // The patch runs once on the real response.
    const patched = await client.get("/api/user");
    assert.equal(patched.data.source, "real");
    assert.equal(patched.data.visits, 2);
    assert.equal(patched.headers["x-upstream"], "yes");

    assert.deepEqual(api.seen, ["GET /api/cart", "GET /api/user"]);

    stop();
    stop();
    assert.equal((await client.get("/api/cart")).data.source, "real");
  } finally {
    await api.close();
  }
});

test("mocked error statuses reject like axios and honour validateStatus", async () => {
  const runtime = createTestMode({ enabled: true });
  runtime.setMock("/api/login", { message: "Locked" }, { method: "POST", status: 403 });
  const client = axios.create({ baseURL: "http://127.0.0.1:9", adapter: "http" });
  installAxiosTestMode(client, { runtime, AxiosError });
  const error = await client.post("/api/login", {}).catch((caught) => caught);
  assert.ok(error instanceof AxiosError);
  assert.ok(axios.isAxiosError(error));
  assert.equal(error.response.status, 403);
  assert.equal(error.code, "ERR_BAD_REQUEST");
  assert.deepEqual(error.response.data, { message: "Locked" });
  const accepted = await client.post("/api/login", {}, { validateStatus: () => true });
  assert.equal(accepted.status, 403);

  const plain = axios.create({ baseURL: "http://127.0.0.1:9", adapter: "http" });
  installAxiosTestMode(plain, { runtime });
  const fallback = await plain.post("/api/login", {}).catch((caught) => caught);
  assert.ok(axios.isAxiosError(fallback));
  assert.equal(fallback.response.status, 403);
});

test("console patches also apply to upstream error responses", async () => {
  const api = await upstream();
  const runtime = createTestMode({ enabled: true });
  runtime.setPatch("/api/missing", { source: "patched" });
  const client = axios.create({ baseURL: api.origin, adapter: "http" });
  installAxiosTestMode(client, { runtime });
  try {
    const error = await client.get("/api/missing").catch((caught) => caught);
    assert.equal(error.response.status, 404);
    assert.equal(error.response.data.source, "patched");
    assert.equal(error.response.data.visits, 1);
  } finally {
    await api.close();
  }
});

test("without a runtime, axios follows the server request and stays isolated per visitor", async () => {
  const api = await upstream();
  const client = axios.create({ baseURL: api.origin, adapter: "http" });
  const stop = installAxiosTestMode(client);
  const outside = await client.get("/api/cart");
  assert.equal(outside.data.source, "real");

  const handler = withTestMode(
    async (_request, response) => {
      const runtime = await getServerTestMode();
      const [cart, user] = await Promise.all([
        client.get("/api/cart"),
        client.get("/api/user"),
      ]);
      response.end(
        JSON.stringify({
          cart: cart.data.source,
          visits: user.data.visits,
          selected: runtime?.active() ?? null,
        }),
      );
    },
    { enabled: true, definitions, patchDefinitions },
  );
  const app = await listen(handler);
  try {
    const cookie = `test-mode.entries=${encodeURIComponent(
      JSON.stringify(["/api/cart:empty", "/api/user:visit"]),
    )}`;
    const [selected, visitor] = await Promise.all([
      fetch(app.origin, { headers: { cookie } }).then((r) => r.json()),
      fetch(app.origin).then((r) => r.json()),
    ]);
    assert.deepEqual(selected, {
      cart: "mock",
      visits: 2,
      selected: ["/api/cart:empty", "/api/user:visit"],
    });
    assert.deepEqual(visitor, { cart: "real", visits: 1, selected: [] });
  } finally {
    handler.dispose();
    stop();
    await app.close();
    await api.close();
  }
  assert.equal(await getServerTestMode(), null);
});

test("the fetch adapter is left to the server fetch integration, so a patch runs once", async () => {
  const api = await upstream();
  const client = axios.create({ baseURL: api.origin, adapter: "fetch" });
  const stop = installAxiosTestMode(client);
  const handler = withTestMode(
    async (_request, response) => {
      const user = await client.get("/api/user");
      response.end(JSON.stringify({ visits: user.data.visits }));
    },
    { enabled: true, definitions, patchDefinitions },
  );
  const app = await listen(handler);
  try {
    const cookie = `test-mode.entries=${encodeURIComponent(
      JSON.stringify(["/api/user:visit"]),
    )}`;
    const result = await fetch(app.origin, { headers: { cookie } }).then((r) =>
      r.json(),
    );
    assert.deepEqual(result, { visits: 2 });
  } finally {
    handler.dispose();
    stop();
    await app.close();
    await api.close();
  }
});
