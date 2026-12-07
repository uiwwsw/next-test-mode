import type { MockResult, ResponseDelay } from "../types.js";

/** Present on every mocked ("mock") or patched ("patch") response. */
export const TEST_MODE_HEADER = "x-test-mode";

// A server render that never finishes would hold its connection open for good.
const SERVER_NEVER = 30000;

/** Resolves after the delay. "never" stays pending in the browser. */
export const waitForDelay = (delay: ResponseDelay | undefined) => {
  if (delay === undefined || delay === 0) return Promise.resolve();
  const milliseconds =
    delay === "never"
      ? typeof window === "undefined"
        ? SERVER_NEVER
        : Infinity
      : delay;
  return new Promise<void>((resolve) => {
    if (milliseconds !== Infinity) setTimeout(resolve, milliseconds);
  });
};

/** What fetch rejects with when the network is down, marked as test-made. */
export const networkFailure = () =>
  Object.assign(new TypeError("Failed to fetch"), { testMode: true as const });

const headerOf = (headers: unknown): unknown => {
  if (!headers || typeof headers !== "object") return undefined;
  const get = (headers as { get?: unknown }).get;
  return typeof get === "function"
    ? get.call(headers, TEST_MODE_HEADER)
    : (headers as Record<string, unknown>)[TEST_MODE_HEADER];
};

/**
 * True for a response that test mode mocked or patched, and for the errors
 * made from one: a fetch Response, an axios response or error, an error that
 * carries `response`, or the network failure produced by test.fail().
 */
export const isTestModeResponse = (value: unknown): boolean => {
  if (!value || typeof value !== "object") return false;
  const item = value as {
    testMode?: unknown;
    headers?: unknown;
    response?: unknown;
    cause?: unknown;
  };
  if (item.testMode === true) return true;
  if (typeof headerOf(item.headers) === "string") return true;
  if (item.response && isTestModeResponse(item.response)) return true;
  return item.cause !== undefined && item.cause !== value
    ? isTestModeResponse(item.cause)
    : false;
};

export const BODYLESS_METHODS = new Set(["GET", "HEAD"]);
export const BODYLESS_STATUSES = new Set([204, 205, 304]);
export const parseText = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
};

export const parseBody = async (body: BodyInit | null | undefined) => {
  if (body == null) return undefined;
  if (typeof body === "string") return parseText(body);
  if (body instanceof URLSearchParams)
    return Object.fromEntries(body.entries());
  return body;
};

export const isBodyInit = (data: unknown): data is BodyInit =>
  typeof data === "string" ||
  data instanceof Blob ||
  data instanceof FormData ||
  data instanceof URLSearchParams ||
  data instanceof ArrayBuffer ||
  ArrayBuffer.isView(data) ||
  data instanceof ReadableStream;

export const responseFromMock = (
  result: MockResult,
  method: string,
  marker: "mock" | "patch",
) => {
  const headers = new Headers(result.headers);
  headers.set(TEST_MODE_HEADER, marker);
  let body: BodyInit | null = null;
  if (method !== "HEAD" && !BODYLESS_STATUSES.has(result.status)) {
    if (result.bodyFormat === "json") {
      body = JSON.stringify(result.data);
      if (!headers.has("content-type"))
        headers.set("content-type", "application/json");
    } else if (isBodyInit(result.data)) {
      body = result.data;
    } else if (result.data !== undefined) {
      body = JSON.stringify(result.data);
      if (!headers.has("content-type"))
        headers.set("content-type", "application/json");
    }
  }
  return new Response(body, {
    headers,
    status: result.status,
    statusText: result.statusText,
  });
};
