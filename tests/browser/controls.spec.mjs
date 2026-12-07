import { test, expect } from "@playwright/test";
import { readFile, readdir } from "node:fs/promises";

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
  "/vendor-axios.js",
  await readFile(
    new URL("../../node_modules/axios/dist/esm/axios.js", import.meta.url),
    "utf8",
  ),
);

test.beforeEach(async ({ page }) => {
  await page.route("http://test-mode.local/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (sources.has(path))
      return route.fulfill({
        contentType: "text/javascript",
        body: sources.get(path),
      });
    if (path.startsWith("/api/"))
      return route.fulfill({
        contentType: "application/json",
        body: '{"source":"real"}',
      });
    return route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><html><head><title>Controls fixture</title></head><body><main>App</main></body></html>",
    });
  });
  await page.goto("http://test-mode.local/cart");
  await page.evaluate(async () => {
    window.api = await import("/index.js");
    window.axios = (await import("/vendor-axios.js")).default;
    window.xhr = (url, { timeout = 0 } = {}) =>
      new Promise((resolve) => {
        const request = new XMLHttpRequest();
        const events = [];
        const started = performance.now();
        for (const name of ["load", "error", "timeout", "abort"])
          request.addEventListener(name, () => events.push(name));
        request.onloadend = () =>
          resolve({
            events,
            status: request.status,
            marker: request.getResponseHeader("x-test-mode"),
            text: request.responseText,
            ms: performance.now() - started,
          });
        request.open("GET", url);
        request.timeout = timeout;
        request.send();
      });
  });
});

test("Console delay, never and fail reach fetch, XMLHttpRequest and axios", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const installation = api.setupTestMode({ enabled: true });
    const output = {};
    try {
      test.mock("/api/cart", { total: 0 }, { delay: 150 });
      const started = performance.now();
      const response = await fetch("/api/cart");
      output.fetch = {
        slow: performance.now() - started >= 140,
        marker: response.headers.get("x-test-mode"),
        marked: api.isTestModeResponse(response),
      };
      const delayed = await xhr("/api/cart");
      output.xhr = {
        slow: delayed.ms >= 140,
        marker: delayed.marker,
        events: delayed.events,
      };

      test.delay("/api/cart", "never");
      output.active = test.active();
      const stuck = await xhr("/api/cart", { timeout: 120 });
      output.xhrTimeout = { events: stuck.events, status: stuck.status };
      const timeout = await axios
        .get("/api/cart", { timeout: 120 })
        .catch((caught) => caught);
      output.axiosTimeout = timeout.code;
      const controller = new AbortController();
      const aborted = fetch("/api/cart", { signal: controller.signal }).catch(
        (caught) => caught.name,
      );
      setTimeout(() => controller.abort(), 80);
      output.fetchAbort = await aborted;

      test.fail("/api/cart");
      output.failLabel = test.active();
      const failure = await fetch("/api/cart").catch((caught) => caught);
      output.fetchFail = {
        type: failure instanceof TypeError,
        message: failure.message,
        marked: api.isTestModeResponse(failure),
      };
      const down = await xhr("/api/cart");
      output.xhrFail = { events: down.events, status: down.status };
      const network = await axios.get("/api/cart").catch((caught) => caught);
      output.axiosFail = { code: network.code, response: network.response };

      test.mock("/api/cart", { message: "Try again" }, { status: 503 });
      const unavailable = await axios
        .get("/api/cart")
        .catch((caught) => caught);
      output.axiosMarked = {
        status: unavailable.response.status,
        marked: api.isTestModeResponse(unavailable),
      };
      test.reset("/api/cart");
      output.real = api.isTestModeResponse(await axios.get("/api/cart"));
    } finally {
      installation.stop();
    }
    return output;
  });
  expect(result).toEqual({
    fetch: { slow: true, marker: "mock", marked: true },
    xhr: { slow: true, marker: "mock", events: ["load"] },
    active: ["PATCH GET /api/cart"],
    xhrTimeout: { events: ["timeout"], status: 0 },
    axiosTimeout: "ECONNABORTED",
    fetchAbort: "AbortError",
    failLabel: ["FAIL GET /api/cart"],
    fetchFail: { type: true, message: "Failed to fetch", marked: true },
    xhrFail: { events: ["error"], status: 0 },
    axiosFail: { code: "ERR_NETWORK" },
    axiosMarked: { status: 503, marked: true },
    real: false,
  });
});

test("refresh is told which API paths changed and can be replaced later", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const wait = () => new Promise((resolve) => setTimeout(resolve, 120));
    const first = [];
    const second = [];
    const installation = api.setupTestMode({
      enabled: true,
      definitions: [
        api.defineMock("/api/orders/:id", () => ({}), { caseKey: "one" }),
      ],
      refresh: (change) => first.push(change.paths),
    });
    try {
      // Rapid changes arrive as one refresh that names both paths.
      test.mock("/api/cart", { total: 0 });
      test.patch("/api/user", { name: "kim" });
      await wait();
      test.feat.add("/api/orders/:id:one");
      await wait();
      const undo = installation.setRefresh((change) =>
        second.push(change.paths),
      );
      test.reset("/api/cart");
      await wait();
      undo();
      test.clear();
      await wait();
    } finally {
      installation.stop();
    }
    return { first, second };
  });
  expect(result).toEqual({
    first: [
      ["/api/cart", "/api/user"],
      ["/api/orders/:id"],
      ["/api/orders/:id", "/api/user"],
    ],
    second: [["/api/cart"]],
  });
});
