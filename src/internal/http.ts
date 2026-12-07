import type { MockResult } from "../types.js";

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

export const responseFromMock = (result: MockResult, method: string) => {
  const headers = new Headers(result.headers);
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
