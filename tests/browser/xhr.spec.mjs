import { test, expect } from "@playwright/test";
import { readFile, readdir } from "node:fs/promises";

// The real ESM build and the real axios browser bundle, in a real browser.
const buildDirectory = new URL("../../dist/", import.meta.url);
const files = [
  ...(await readdir(buildDirectory)).filter((name) => name.endsWith(".js")),
  ...(await readdir(new URL("internal/", buildDirectory)))
    .filter((name) => name.endsWith(".js"))
    .map((name) => `internal/${name}`),
];
const sources = new Map(
  await Promise.all(
    files.map(async (name) => [
      `/${name}`,
      await readFile(new URL(name, buildDirectory), "utf8"),
    ]),
  ),
);
sources.set(
  "/axios.js",
  await readFile(
    new URL("../../node_modules/axios/dist/esm/axios.js", import.meta.url),
    "utf8",
  ),
);
// dist/axios.js is this package's adapter; keep the library under another name.
sources.set("/vendor-axios.js", sources.get("/axios.js"));
sources.set(
  "/axios.js",
  await readFile(new URL("axios.js", buildDirectory), "utf8"),
);

test.beforeEach(async ({ page }) => {
  await page.route("http://test-mode.local/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (sources.has(path))
      return route.fulfill({
        contentType: "text/javascript",
        body: sources.get(path),
      });
    if (path === "/api/slow") {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return route.fulfill({ contentType: "application/json", body: "{}" });
    }
    if (path === "/api/binary")
      return route.fulfill({
        contentType: "application/octet-stream",
        body: Buffer.from([1, 2, 3]),
      });
    if (path.startsWith("/api/"))
      return route.fulfill({
        status: path === "/api/missing" ? 404 : 200,
        contentType: "application/json",
        headers: { "x-upstream": "yes" },
        body: JSON.stringify({
          source: "real",
          visits: 1,
          method: route.request().method(),
          sent: route.request().postData(),
          token: route.request().headers()["x-token"] ?? null,
        }),
      });
    return route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><html><head><title>XHR fixture</title></head><body><main>App</main></body></html>",
    });
  });
  await page.goto("http://test-mode.local/cart");
  await page.evaluate(async () => {
    const api = await import("/index.js");
    window.api = api;
    window.axios = (await import("/vendor-axios.js")).default;
    window.NativeXHR = window.XMLHttpRequest;
    window.runtime = api.createTestMode({
      enabled: true,
      definitions: [
        api.defineMock("/api/items", () => ({ items: [] }), {
          caseKey: "empty",
        }),
        api.defineMock(
          "/api/echo",
          ({ body, params, headers }) => ({
            body,
            params,
            token: headers.get("x-token"),
          }),
          { caseKey: "echo", method: "POST" },
        ),
        api.defineMock("/api/maybe", () => api.passThrough(), {
          caseKey: "pass",
        }),
        api.defineMock(
          "/api/broken",
          () => {
            throw new Error("handler failed");
          },
          { caseKey: "throws" },
        ),
      ],
      patchDefinitions: [
        api.definePatch(
          "/api/user",
          (user) => ({ ...user, visits: user.visits + 1 }),
          { caseKey: "visit" },
        ),
        api.definePatch("/api/binary", () => ({ never: true }), {
          caseKey: "binary",
        }),
        api.definePatch("/api/slow", (value) => value, { caseKey: "slow" }),
      ],
    });
    window.stopXHR = api.installMockXHR(runtime);
    // Record every event the way application code observes it.
    window.send = (method, url, { body, headers = {}, type = "" } = {}) =>
      new Promise((resolve) => {
        const xhr = new XMLHttpRequest();
        const events = [];
        for (const name of [
          "loadstart",
          "progress",
          "load",
          "error",
          "abort",
          "timeout",
          "loadend",
        ])
          xhr.addEventListener(name, () => events.push(name));
        xhr.onreadystatechange = () => events.push(`state${xhr.readyState}`);
        xhr.onloadend = () =>
          resolve({
            events,
            status: xhr.status,
            statusText: xhr.statusText,
            response: xhr.response,
            text: type === "" || type === "text" ? xhr.responseText : null,
            contentType: xhr.getResponseHeader("Content-Type"),
            upstream: xhr.getResponseHeader("x-upstream"),
            all: xhr.getAllResponseHeaders(),
            url: xhr.responseURL,
            readyState: xhr.readyState,
          });
        xhr.open(method, url);
        xhr.responseType = type;
        for (const [name, value] of Object.entries(headers))
          xhr.setRequestHeader(name, value);
        xhr.send(body);
      });
  });
});

test("plain XMLHttpRequest receives mocks with the native event order", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const before = await send("GET", "/api/items");
    runtime.set(["/api/items:empty", "/api/echo:echo"]);
    const mocked = await send("GET", "/api/items?x=1");
    const json = await send("GET", "/api/items", { type: "json" });
    const echoed = await send("POST", "/api/echo?page=2", {
      body: JSON.stringify({ name: "kim" }),
      headers: { "Content-Type": "application/json", "X-Token": "abc" },
      type: "json",
    });
    return { before, mocked, json, echoed };
  });
  expect(JSON.parse(result.before.text).source).toBe("real");
  expect(result.before.upstream).toBe("yes");
  expect(result.mocked.status).toBe(200);
  expect(JSON.parse(result.mocked.text)).toEqual({ items: [] });
  expect(result.mocked.contentType).toContain("application/json");
  expect(result.mocked.all).toContain("content-type: application/json");
  expect(result.mocked.url).toBe("http://test-mode.local/api/items?x=1");
  expect(result.mocked.readyState).toBe(4);
  // state1 is the browser's own open() notification.
  expect(result.mocked.events).toEqual([
    "state1",
    "loadstart",
    "state2",
    "state3",
    "progress",
    "state4",
    "load",
    "loadend",
  ]);
  expect(result.json.response).toEqual({ items: [] });
  expect(result.echoed.response).toEqual({
    body: { name: "kim" },
    params: { page: "2" },
    token: "abc",
  });
});

test("patches change the real response once and keep its status and headers", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    runtime.set(["/api/user:visit", "/api/binary:binary"]);
    const patched = await send("POST", "/api/user", {
      body: "payload",
      headers: { "X-Token": "t" },
      type: "json",
    });
    const binary = await send("GET", "/api/binary", { type: "arraybuffer" });
    runtime.setPatch("/api/missing", { source: "patched" });
    const missing = await send("GET", "/api/missing");
    return {
      patched,
      binary: [...new Uint8Array(binary.response)],
      missing,
    };
  });
  expect(result.patched.response).toMatchObject({
    source: "real",
    visits: 2,
    method: "POST",
    sent: "payload",
    token: "t",
  });
  expect(result.patched.upstream).toBe("yes");
  expect(result.patched.events.at(-1)).toBe("loadend");
  expect(result.binary).toEqual([1, 2, 3]);
  expect(result.missing.status).toBe(404);
  expect(JSON.parse(result.missing.text)).toMatchObject({
    source: "patched",
    visits: 1,
  });
});

test("pass-through, handler failures, abort, reuse and cleanup behave like the browser", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    runtime.set([
      "/api/maybe:pass",
      "/api/broken:throws",
      "/api/items:empty",
      "/api/slow:slow",
    ]);
    const passed = await send("GET", "/api/maybe");
    const broken = await send("GET", "/api/broken");

    const aborted = await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      const events = [];
      for (const name of ["abort", "error", "load", "loadend"])
        xhr.addEventListener(name, () => {
          events.push(name);
          if (name === "loadend")
            setTimeout(
              () => resolve({ events, status: xhr.status, state: xhr.readyState }),
              50,
            );
        });
      xhr.open("GET", "/api/slow");
      xhr.send();
      setTimeout(() => xhr.abort(), 100);
    });

    // One object, first mocked and then reused for a real request.
    const reused = await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      const seen = [];
      xhr.onload = () => {
        seen.push(JSON.parse(xhr.responseText));
        if (seen.length === 1) {
          xhr.open("GET", "/api/other");
          xhr.send();
        } else resolve(seen);
      };
      xhr.open("GET", "/api/items");
      xhr.send();
    });

    const installed = XMLHttpRequest !== NativeXHR;
    const constants = [XMLHttpRequest.DONE, new XMLHttpRequest().DONE];
    stopXHR();
    stopXHR();
    const restored = XMLHttpRequest === NativeXHR;
    const after = await send("GET", "/api/items");
    return { passed, broken, aborted, reused, installed, constants, restored, after };
  });
  expect(JSON.parse(result.passed.text).source).toBe("real");
  expect(result.broken.status).toBe(0);
  expect(result.broken.events).toEqual([
    "state1",
    "state4",
    "error",
    "loadend",
  ]);
  expect(result.aborted.events).toEqual(["abort", "loadend"]);
  expect(result.aborted.status).toBe(0);
  expect(result.aborted.state).toBe(0);
  expect(result.reused[0]).toEqual({ items: [] });
  expect(result.reused[1].source).toBe("real");
  expect(result.installed).toBe(true);
  expect(result.constants).toEqual([4, 4]);
  expect(result.restored).toBe(true);
  expect(JSON.parse(result.after.text).source).toBe("real");
});

test("axios in the browser is mocked and patched through its default adapter", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    runtime.set(["/api/items:empty", "/api/echo:echo", "/api/user:visit"]);
    runtime.setMock(
      "/api/login",
      { message: "Locked" },
      { method: "POST", status: 403 },
    );
    const client = axios.create({ baseURL: "/api" });
    const items = await client.get("/items");
    const echoed = await client.post(
      "/echo",
      { name: "kim" },
      { params: { page: 2 }, headers: { "X-Token": "abc" } },
    );
    const user = await client.get("/user");
    const real = await client.get("/other");
    const error = await client.post("/login", {}).catch((caught) => caught);
    return {
      items: items.data,
      itemsStatus: items.status,
      echoed: echoed.data,
      visits: user.data.visits,
      upstream: user.headers["x-upstream"],
      real: real.data.source,
      error: {
        axios: axios.isAxiosError(error),
        status: error.response?.status,
        data: error.response?.data,
      },
    };
  });
  expect(result).toEqual({
    items: { items: [] },
    itemsStatus: 200,
    echoed: { body: { name: "kim" }, params: { page: "2" }, token: "abc" },
    visits: 2,
    upstream: "yes",
    real: "real",
    error: { axios: true, status: 403, data: { message: "Locked" } },
  });
});

test("setupTestMode connects fetch and XHR together and xhr:false opts out", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    stopXHR();
    const withXHR = api.setupTestMode({ enabled: true });
    const wrapped = XMLHttpRequest !== NativeXHR;
    window.runtime = withXHR.runtime;
    withXHR.runtime.setMock("/api/cart", { total: 0 });
    const viaAxios = (await axios.get("/api/cart")).data;
    const viaFetch = await (await fetch("/api/cart")).json();
    withXHR.stop();
    const restored = XMLHttpRequest === NativeXHR;
    const withoutXHR = api.setupTestMode({ enabled: true, xhr: false });
    const untouched = XMLHttpRequest === NativeXHR;
    withoutXHR.stop();
    return { wrapped, viaAxios, viaFetch, restored, untouched };
  });
  expect(result).toEqual({
    wrapped: true,
    viaAxios: { total: 0 },
    viaFetch: { total: 0 },
    restored: true,
    untouched: true,
  });
});
