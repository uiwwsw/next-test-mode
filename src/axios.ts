import type { TestMode } from "./core.js";
import type { MockResult, TestModeRequest } from "./types.js";
import { BODYLESS_STATUSES, parseText } from "./internal/http.js";
import { currentServerRuntime } from "./internal/server-runtime.js";

type Config = {
  adapter?: unknown;
  data?: unknown;
  headers?: unknown;
  method?: string;
  responseType?: string;
  url?: string;
  validateStatus?: ((status: number) => boolean) | null;
};
type Reply = {
  config?: Config;
  data: unknown;
  headers: unknown;
  status: number;
  statusText: string;
  request?: unknown;
};
type Interceptors<T> = {
  use: (
    onFulfilled: (value: T) => Promise<T> | T,
    onRejected?: (error: unknown) => unknown,
  ) => number;
  eject: (id: number) => void;
};

/** The parts of an axios instance (or the axios default export) that are used. */
export type AxiosLike = {
  interceptors: {
    // axios types its own config and response; only their shape matters here.
    request: Interceptors<any>;
    response: Interceptors<any>;
  };
  getUri?: (config?: any) => string;
};

export type AxiosTestModeOptions = Readonly<{
  /**
   * Omit on a Next.js or withTestMode server: the runtime of the request that
   * is running is used, and the browser is left to setupTestMode.
   * Pass one only when no other test mode transport sees these requests.
   */
  runtime?:
    | TestMode
    | (() => TestMode | null | undefined | Promise<TestMode | null | undefined>);
  mapRequest?: (
    request: TestModeRequest,
  ) => Promise<TestModeRequest> | TestModeRequest;
  /** axios.AxiosError, so mocked 4xx/5xx errors pass `instanceof AxiosError`. */
  AxiosError?: new (
    message?: string,
    code?: string,
    config?: any,
    request?: any,
    response?: any,
  ) => Error;
}>;

const STALE_HEADERS = [
  "content-length",
  "content-encoding",
  "etag",
  "content-md5",
  "digest",
];

const toHeaders = (input: unknown) => {
  const headers = new Headers();
  const source =
    typeof (input as { toJSON?: unknown } | undefined)?.toJSON === "function"
      ? (input as { toJSON: () => unknown }).toJSON()
      : input;
  if (source && typeof source === "object")
    for (const [name, value] of Object.entries(source)) {
      if (value === undefined || value === null || typeof value === "object")
        continue;
      try {
        headers.set(name, String(value));
      } catch {
        // A header that fetch cannot represent is not needed for matching.
      }
    }
  return headers;
};

const describe = (instance: AxiosLike, config: Config): TestModeRequest => {
  const base =
    typeof document !== "undefined"
      ? document.baseURI
      : "https://test-mode.invalid";
  const url = new URL(instance.getUri?.(config) ?? config.url ?? "", base);
  return {
    headers: toHeaders(config.headers),
    method: (config.method ?? "GET").toUpperCase(),
    params: Object.fromEntries(url.searchParams.entries()),
    path: url.pathname,
    url: url.toString(),
  };
};

const requestBody = (data: unknown) => {
  if (data == null) return undefined;
  if (typeof data === "string") return parseText(data);
  if (typeof URLSearchParams !== "undefined" && data instanceof URLSearchParams)
    return Object.fromEntries(data.entries());
  return data;
};

/** On a server, axios picks the first adapter that Node supports. */
const usesFetch = (adapter: unknown) => {
  const names = Array.isArray(adapter) ? adapter : [adapter];
  return names.find((name) => name !== "xhr") === "fetch";
};

const removeStale = (headers: unknown) => {
  if (!headers || typeof headers !== "object") return;
  const remove = (headers as { delete?: unknown }).delete;
  for (const name of STALE_HEADERS) {
    if (typeof remove === "function") remove.call(headers, name);
    else Reflect.deleteProperty(headers, name);
  }
};

/**
 * Connect an axios instance to test mode. axios on a server talks to
 * node:http, which the fetch integration never sees; this fills that gap.
 * Returns an idempotent cleanup.
 */
export const installAxiosTestMode = (
  instance: AxiosLike,
  { runtime, mapRequest, AxiosError }: AxiosTestModeOptions = {},
) => {
  const patches = new WeakMap<
    object,
    { runtime: TestMode; request: TestModeRequest }
  >();
  const ErrorType =
    AxiosError ??
    (instance as { AxiosError?: AxiosTestModeOptions["AxiosError"] })
      .AxiosError;

  const settle = (mock: MockResult, config: Config, method: string): Reply => {
    const headers = Object.fromEntries(new Headers(mock.headers).entries());
    const empty = method === "HEAD" || BODYLESS_STATUSES.has(mock.status);
    if (!empty && mock.data !== undefined && !("content-type" in headers)) {
      const json =
        mock.bodyFormat === "json" ||
        typeof mock.data !== "string" ||
        mock.data === null;
      if (json) headers["content-type"] = "application/json";
    }
    const response: Reply = {
      config,
      data: empty ? "" : mock.data,
      headers,
      status: mock.status,
      statusText: mock.statusText,
    };
    const validate = config.validateStatus;
    if (!validate || validate(mock.status)) return response;
    const message = `Request failed with status code ${mock.status}`;
    const code = mock.status < 500 ? "ERR_BAD_REQUEST" : "ERR_BAD_RESPONSE";
    throw ErrorType
      ? new ErrorType(message, code, config, undefined, response)
      : Object.assign(new Error(message), {
          name: "AxiosError",
          isAxiosError: true,
          code,
          config,
          response,
          status: mock.status,
        });
  };

  const onRequest = async (config: Config) => {
    let request = describe(instance, config);
    const current =
      runtime === undefined
        ? // The fetch adapter already passes through the server fetch integration.
          usesFetch(config.adapter)
          ? null
          : await currentServerRuntime(request.path)
        : typeof runtime === "function"
          ? await runtime()
          : runtime;
    if (!current?.isAvailable()) return config;
    if (!mapRequest && !current.hasMock(request) && !current.hasPatch(request))
      return config;
    request = {
      ...request,
      body: ["GET", "HEAD"].includes(request.method)
        ? undefined
        : requestBody(config.data),
    };
    if (mapRequest) request = await mapRequest(request);
    const mock = await current.resolve(request);
    if (mock) {
      const method = request.method.toUpperCase();
      config.adapter = async (final: Config) => settle(mock, final, method);
    } else if (current.hasPatch(request)) {
      patches.set(config, { runtime: current, request });
    }
    return config;
  };

  const patch = async (response: Reply | undefined) => {
    const pending = response?.config && patches.get(response.config);
    if (!response || !pending) return;
    patches.delete(response.config!);
    const type = response.config?.responseType;
    if (
      (type && type !== "json" && type !== "text") ||
      pending.request.method.toUpperCase() === "HEAD" ||
      BODYLESS_STATUSES.has(response.status)
    )
      return;
    const data =
      typeof response.data === "string"
        ? response.data.trim()
          ? parseText(response.data)
          : null
        : response.data;
    const patched = await pending.runtime.applyPatch({
      ...pending.request,
      data,
    });
    if (patched === null) return;
    response.data = patched.data;
    removeStale(response.headers);
  };

  const requestId = instance.interceptors.request.use(onRequest);
  const responseId = instance.interceptors.response.use(
    async (response: Reply) => {
      await patch(response);
      return response;
    },
    async (error: unknown) => {
      await patch((error as { response?: Reply } | undefined)?.response);
      throw error;
    },
  );
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    instance.interceptors.request.eject(requestId);
    instance.interceptors.response.eject(responseId);
  };
};
