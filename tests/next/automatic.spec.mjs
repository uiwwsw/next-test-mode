import { test, expect } from "@playwright/test";

test("Next server fetch call sites stay unchanged while console JSON refreshes actual SSR HTML", async ({
  page,
  browser,
}) => {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("http://127.0.0.1:4180");
  await expect(page.locator("[data-total]")).toHaveText("42");
  await page.waitForFunction(() => typeof window.test === "function");
  await page.evaluate(() => test.patch("/api/cart", { total: 12.34 }));
  await expect(page.locator("[data-total]")).toHaveText("12.34", {
    timeout: 30000,
  });
  const html = await page.request.get("http://127.0.0.1:4180");
  expect(await html.text()).toContain('data-total="true">12.34</strong>');
  // The framework's force-cache must not retain a visitor's patched response.
  const other = await browser.newContext();
  try {
    const visitor = await other.newPage();
    await visitor.goto("http://127.0.0.1:4180");
    await expect(visitor.locator("[data-total]")).toHaveText("42");
  } finally {
    await other.close();
  }
  await page.waitForFunction(() => typeof window.test === "function");
  await page.evaluate(() =>
    test.mock("/api/cart", {
      total: 3.14,
      items: [{ name: "Custom", price: 3.14 }],
    }),
  );
  await expect(page.locator("[data-total]")).toHaveText("3.14");
  await expect(page.locator("[data-cart]")).toContainText("Custom");
  await page.waitForFunction(() => typeof window.test === "function");
  await page.evaluate(() => test.clear());
  await expect(page.locator("[data-total]")).toHaveText("42");
  expect(errors.filter((message) => /hydrat/i.test(message))).toEqual([]);
});

test("server axios (node:http) follows console values with the call site unchanged", async ({
  page,
  browser,
}) => {
  await page.goto("http://127.0.0.1:4180/axios");
  await expect(page.locator("[data-axios-total]")).toHaveText("42");
  await page.waitForFunction(() => typeof window.test === "function");
  await page.evaluate(() => test.patch("/api/cart", { total: 5.5 }));
  await expect(page.locator("[data-axios-total]")).toHaveText("5.5", {
    timeout: 30000,
  });
  const other = await browser.newContext();
  try {
    const visitor = await other.newPage();
    await visitor.goto("http://127.0.0.1:4180/axios");
    await expect(visitor.locator("[data-axios-total]")).toHaveText("42");
  } finally {
    await other.close();
  }
  await page.waitForFunction(() => typeof window.test === "function");
  await page.evaluate(() => test.mock("/api/cart", { total: 1 }));
  await expect(page.locator("[data-axios-total]")).toHaveText("1");
  await page.waitForFunction(() => typeof window.test === "function");
  await page.evaluate(() => test.clear());
  await expect(page.locator("[data-axios-total]")).toHaveText("42");
});

test("React hooks render the selection without hydration errors or render loops", async ({
  page,
}) => {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4180/hooks");
  await expect(page.locator("[data-hook-enabled]")).toHaveText("true");
  await expect(page.locator("[data-hook-active]")).toHaveText("none");
  const feature = page.locator("[data-hook-feature]");
  await expect(feature).toHaveCount(1);
  await expect(feature).toHaveAttribute("aria-pressed", "false");
  await feature.click();
  await expect(feature).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-hook-active]")).toHaveText("/api/cart:folder");
  // A selection made in the Console reaches the component as well.
  await page.waitForFunction(() => typeof window.test === "function");
  await page.evaluate(() => test.mock("/api/other", { ok: true }));
  await expect(page.locator("[data-hook-overrides]")).toHaveText("1");
  await page.waitForFunction(() => typeof window.test === "function");
  await page.evaluate(() => test.clear());
  await expect(page.locator("[data-hook-active]")).toHaveText("none");
  await expect(page.locator("[data-hook-overrides]")).toHaveText("0");
  // A stable snapshot means a handful of renders, never a loop.
  expect(
    Number(await page.locator("[data-hook-renders]").textContent()),
  ).toBeLessThan(40);
  expect(
    errors.filter((message) =>
      /hydrat|getSnapshot|Maximum update depth/i.test(message),
    ),
  ).toEqual([]);
});

for (const mode of ["", "?mode=router"])
  test(`React Query with a server prefetch refreshes in place, without a page reload ${mode}`, async ({
    page,
  }) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:4180/query${mode}`);
    await expect(page.locator("[data-query-total]")).toHaveText("42");
    await page.waitForFunction(() => typeof window.test === "function");
    // State that a reload would destroy.
    await page.locator("[data-query-note]").fill("typing in progress");
    await page.evaluate(() => {
      window.__sameDocument = true;
    });
    await page.evaluate(() => test.patch("/api/cart", { total: 7.5 }));
    await expect(page.locator("[data-query-total]")).toHaveText("7.5", {
      timeout: 30000,
    });
    await page.evaluate(() => test.mock("/api/cart", { total: 3 }));
    await expect(page.locator("[data-query-total]")).toHaveText("3");
    await page.evaluate(() => test.clear());
    await expect(page.locator("[data-query-total]")).toHaveText("42");
    await expect(page.locator("[data-query-note]")).toHaveValue(
      "typing in progress",
    );
    const state = await page.evaluate(() => ({
      sameDocument: window.__sameDocument === true,
      clientFetches: window.__clientFetches ?? 0,
    }));
    expect(state.sameDocument).toBe(true);
    // Router-only mode: every update came from the server prefetch.
    if (mode) expect(state.clientFetches).toBe(0);
    else expect(state.clientFetches).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
