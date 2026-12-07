import type { TestMode } from "./core.js";
import type { ResponseDelay, TestModeRequest } from "./types.js";
import {
  BODYLESS_STATUSES,
  parseBody,
  parseText,
  responseFromMock,
  waitForDelay,
} from "./internal/http.js";

export type MockXHROptions = Readonly<{
  /** A string fixes selection to that cookie. false uses runtime state. */
  cookieHeader?: string | null | false;
  mapRequest?: (
    request: TestModeRequest,
  ) => Promise<TestModeRequest> | TestModeRequest;
  target?: { XMLHttpRequest?: typeof XMLHttpRequest };
}>;

type Reply = {
  body: ArrayBuffer;
  headers: Headers;
  status: number;
  statusText: string;
  url: string;
  /** Present when the transport already produced the caller's response type. */
  native?: { response: unknown };
};

const FACADE = [
  "readyState",
  "status",
  "statusText",
  "responseURL",
  "response",
  "responseText",
  "responseXML",
  "getResponseHeader",
  "getAllResponseHeaders",
] as const;
const UPLOAD_EVENTS = [
  "loadstart",
  "progress",
  "abort",
  "error",
  "load",
  "timeout",
  "loadend",
] as const;
const STALE_HEADERS = [
  "content-length",
  "content-encoding",
  "etag",
  "content-md5",
  "digest",
];

const parseHeaders = (raw: string) => {
  const headers = new Headers();
  for (const line of raw.split(/\r?\n/)) {
    const index = line.indexOf(":");
    if (index < 1) continue;
    try {
      headers.append(line.slice(0, index).trim(), line.slice(index + 1).trim());
    } catch {
      // Keep the response usable when a header cannot be represented.
    }
  }
  return headers;
};

const charsetOf = (headers: Headers) =>
  /charset=([^;]+)/i.exec(headers.get("content-type") ?? "")?.[1]?.trim();

const decode = (body: ArrayBuffer, headers: Headers) => {
  try {
    return new TextDecoder(charsetOf(headers) ?? "utf-8").decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
};

/**
 * Wrap XMLHttpRequest so that clients built on it (axios in the browser,
 * jQuery, superagent) receive the same mocks and patches as fetch.
 * Unmatched and synchronous requests use the native object untouched.
 * Cleanup is idempotent.
 */
export const installMockXHR = (
  testMode: TestMode,
  {
    cookieHeader,
    mapRequest,
    target = globalThis as { XMLHttpRequest?: typeof XMLHttpRequest },
  }: MockXHROptions = {},
) => {
  const current = target.XMLHttpRequest;
  if (typeof current !== "function") return () => {};
  const Native: typeof XMLHttpRequest = current;
  const installation = { active: true };

  class TestModeXMLHttpRequest extends Native {
    #method = "GET";
    #url = "";
    #async = true;
    #credentials: [string | null | undefined, string | null | undefined] = [
      undefined,
      undefined,
    ];
    #headers: [string, string][] = [];
    /** Identifies one send(); a newer open() or abort() invalidates older work. */
    #run = 0;
    #pending = false;
    #inner: XMLHttpRequest | undefined;
    #state = 1;
    #reply: Reply | undefined;

    override open(
      method: string,
      url: string | URL,
      async = true,
      username?: string | null,
      password?: string | null,
    ) {
      this.#cancel();
      this.#restore();
      this.#method = String(method).toUpperCase();
      this.#url = String(url);
      this.#async = async !== false;
      this.#credentials = [username, password];
      this.#headers = [];
      // Preserve the caller's arity: an explicit undefined means "no credentials".
      if (arguments.length <= 2) super.open(method, url);
      else super.open(method, url, async, username, password);
    }

    override setRequestHeader(name: string, value: string) {
      super.setRequestHeader(name, value);
      this.#headers.push([name, value]);
    }

    override send(body?: Document | XMLHttpRequestBodyInit | null) {
      if (!installation.active || !this.#async || !testMode.isAvailable())
        return super.send(body);
      let request: TestModeRequest;
      try {
        request = this.#describe();
      } catch {
        return super.send(body);
      }
      if (
        !mapRequest &&
        !testMode.hasMock(request) &&
        !testMode.hasPatch(request)
      )
        return super.send(body);

      const run = ++this.#run;
      this.#pending = true;
      void this.#intercept(run, request, body).catch((error: unknown) => {
        if (run !== this.#run) return;
        console.error("[next-test-mode] XMLHttpRequest handler failed.", error);
        this.#fail("error");
      });
    }

    override abort() {
      if (!this.#pending) return super.abort();
      this.#cancel();
      this.#fail("abort");
      // The specification returns to UNSENT without a further event.
      this.#state = 0;
    }

    #describe(): TestModeRequest {
      const base =
        typeof document !== "undefined"
          ? document.baseURI
          : "https://test-mode.invalid";
      const url = new URL(this.#url, base);
      const headers = new Headers();
      for (const [name, value] of this.#headers) headers.append(name, value);
      return {
        cookieHeader:
          cookieHeader === false
            ? undefined
            : (cookieHeader ?? headers.get("cookie")),
        headers,
        method: this.#method,
        params: Object.fromEntries(url.searchParams.entries()),
        path: url.pathname,
        url: url.toString(),
      };
    }

    async #intercept(
      run: number,
      described: TestModeRequest,
      body: Document | XMLHttpRequestBodyInit | null | undefined,
    ) {
      let request: TestModeRequest = {
        ...described,
        body:
          this.#method === "GET" || this.#method === "HEAD"
            ? undefined
            : await parseBody(body as BodyInit | null | undefined),
      };
      if (mapRequest) request = await mapRequest(request);
      const mock = await testMode.resolve(request);
      if (run !== this.#run) return;
      if (mock) {
        const response = responseFromMock(mock, this.#method, "mock");
        const reply: Reply = {
          body: await response.arrayBuffer(),
          headers: response.headers,
          status: response.status,
          statusText: response.statusText,
          url: request.url ?? this.#url,
        };
        if (run !== this.#run) return;
        this.#show();
        this.dispatchEvent(new ProgressEvent("loadstart"));
        if (!(await this.#hold(run, mock.delay))) return;
        return mock.error ? this.#fail("error") : this.#finish(reply);
      }
      if (!testMode.hasPatch(request)) {
        // Nothing to change after all: hand the request back to the browser.
        this.#pending = false;
        return super.send(body);
      }
      this.#transport(run, request, body);
    }

    /** A patch needs the real response first; a private request fetches it. */
    #transport(
      run: number,
      request: TestModeRequest,
      body: Document | XMLHttpRequestBodyInit | null | undefined,
    ) {
      const inner = new Native();
      this.#inner = inner;
      const [username, password] = this.#credentials;
      if (username === undefined && password === undefined)
        inner.open(this.#method, this.#url);
      else inner.open(this.#method, this.#url, true, username, password);
      for (const [name, value] of this.#headers)
        inner.setRequestHeader(name, value);
      inner.withCredentials = this.withCredentials;
      inner.timeout = this.timeout;
      const type = this.responseType;
      const textual = type === "" || type === "text" || type === "json";
      inner.responseType = textual ? "arraybuffer" : type;

      for (const name of UPLOAD_EVENTS)
        inner.upload.addEventListener(name, (event) => {
          if (run !== this.#run) return;
          this.upload.dispatchEvent(
            new ProgressEvent(name, {
              lengthComputable: event.lengthComputable,
              loaded: event.loaded,
              total: event.total,
            }),
          );
        });
      for (const name of ["error", "timeout", "abort"] as const)
        inner.addEventListener(name, () => {
          if (run === this.#run) this.#fail(name);
        });
      inner.addEventListener("load", () => {
        if (run !== this.#run) return;
        void this.#patch(run, request, inner, textual).catch(
          (error: unknown) => {
            if (run !== this.#run) return;
            console.error(
              "[next-test-mode] XMLHttpRequest patch failed.",
              error,
            );
            this.#fail("error");
          },
        );
      });
      this.#show();
      this.dispatchEvent(new ProgressEvent("loadstart"));
      inner.send(body);
    }

    async #patch(
      run: number,
      request: TestModeRequest,
      inner: XMLHttpRequest,
      textual: boolean,
    ) {
      const headers = parseHeaders(inner.getAllResponseHeaders());
      const reply: Reply = {
        body: textual ? (inner.response as ArrayBuffer) : new ArrayBuffer(0),
        headers,
        status: inner.status,
        statusText: inner.statusText,
        url: inner.responseURL,
        ...(textual ? {} : { native: { response: inner.response } }),
      };
      // Binary, opaque and bodyless responses cannot be rebuilt with a payload.
      if (
        !textual ||
        inner.status === 0 ||
        this.#method === "HEAD" ||
        BODYLESS_STATUSES.has(inner.status)
      )
        return this.#finish(reply);
      const text = decode(reply.body, headers);
      const patched = await testMode.applyPatch({
        ...request,
        data: text.trim() ? parseText(text) : null,
      });
      if (run !== this.#run) return;
      if (patched === null) return this.#finish(reply);
      if (!(await this.#hold(run, patched.delay))) return;
      for (const name of STALE_HEADERS) headers.delete(name);
      const response = responseFromMock(
        {
          data: patched.data,
          headers,
          status: inner.status,
          statusText: inner.statusText,
        },
        this.#method,
        "patch",
      );
      const body = await response.arrayBuffer();
      if (run !== this.#run) return;
      this.#finish({ ...reply, body, headers: response.headers });
    }

    /** Wait out a delay. False when this request ended meanwhile, by abort or its own timeout. */
    async #hold(run: number, delay: ResponseDelay | undefined) {
      if (delay === undefined) return true;
      const timeout = this.timeout;
      if (timeout > 0 && (delay === "never" || delay > timeout)) {
        await new Promise((resolve) => setTimeout(resolve, timeout));
        if (run === this.#run) this.#fail("timeout");
        return false;
      }
      await waitForDelay(delay);
      return run === this.#run;
    }

    #finish(reply: Reply) {
      this.#reply = reply;
      const total = reply.body.byteLength;
      this.#advance(2);
      this.#advance(3);
      this.dispatchEvent(
        new ProgressEvent("progress", {
          lengthComputable: true,
          loaded: total,
          total,
        }),
      );
      this.#pending = false;
      this.#inner = undefined;
      this.#advance(4);
      const detail = { lengthComputable: true, loaded: total, total };
      this.dispatchEvent(new ProgressEvent("load", detail));
      this.dispatchEvent(new ProgressEvent("loadend", detail));
    }

    #fail(type: "abort" | "error" | "timeout") {
      this.#show();
      this.#reply = undefined;
      this.#pending = false;
      this.#inner = undefined;
      this.#advance(4);
      this.dispatchEvent(new ProgressEvent(type));
      this.dispatchEvent(new ProgressEvent("loadend"));
    }

    #advance(state: number) {
      this.#state = state;
      this.dispatchEvent(new Event("readystatechange"));
    }

    #cancel() {
      this.#run++;
      const inner = this.#inner;
      this.#inner = undefined;
      inner?.abort();
    }

    /** Answer from this object instead of the unsent native request. */
    #show() {
      this.#state = 1;
      const text = () => {
        const type = this.responseType;
        if (type !== "" && type !== "text")
          throw new DOMException(
            "responseText is only available for the '' and 'text' response types.",
            "InvalidStateError",
          );
        const reply = this.#reply;
        return reply && this.#state >= 3
          ? decode(reply.body, reply.headers)
          : "";
      };
      const response = () => {
        const reply = this.#reply;
        const type = this.responseType;
        if (!reply || this.#state !== 4)
          return type === "" || type === "text" ? "" : null;
        if (reply.native) return reply.native.response;
        if (type === "" || type === "text")
          return decode(reply.body, reply.headers);
        if (type === "arraybuffer") return reply.body.slice(0);
        if (type === "blob")
          return new Blob([reply.body], {
            type: reply.headers.get("content-type") ?? "",
          });
        if (type === "json") {
          try {
            return JSON.parse(decode(reply.body, reply.headers)) as unknown;
          } catch {
            return null;
          }
        }
        return null;
      };
      const visible = () => (this.#state >= 2 ? this.#reply : undefined);
      const properties: Record<(typeof FACADE)[number], PropertyDescriptor> = {
        readyState: { get: () => this.#state },
        status: { get: () => visible()?.status ?? 0 },
        statusText: { get: () => visible()?.statusText ?? "" },
        responseURL: { get: () => visible()?.url ?? "" },
        response: { get: response },
        responseText: { get: text },
        responseXML: { get: () => null },
        getResponseHeader: {
          value: (name: string) => visible()?.headers.get(name) ?? null,
        },
        getAllResponseHeaders: {
          value: () =>
            [...(visible()?.headers ?? [])]
              .map(([name, value]) => `${name}: ${value}\r\n`)
              .join(""),
        },
      };
      for (const name of FACADE)
        Object.defineProperty(this, name, {
          configurable: true,
          ...properties[name],
        });
    }

    /** Remove the facade so a reused object reads from the browser again. */
    #restore() {
      this.#pending = false;
      this.#reply = undefined;
      for (const name of FACADE) Reflect.deleteProperty(this, name);
    }
  }

  target.XMLHttpRequest = TestModeXMLHttpRequest;
  return () => {
    installation.active = false;
    if (target.XMLHttpRequest === TestModeXMLHttpRequest)
      target.XMLHttpRequest = Native;
  };
};
