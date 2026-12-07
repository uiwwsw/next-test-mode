# 사용 가이드

> **Next.js App Router:** 먼저 `npm install @uiwwsw/next-test-mode`와 `npx @uiwwsw/next-test-mode init`을 실행하세요. 생성된 `test-mode/` 폴더가 Console·Draft Mode·자동 새로고침을 처리합니다. 테스트 정의는 이 폴더의 catalog에서 수정합니다. 아래 범용 설치 예제를 중복 설치하지 마세요. SSR·SSG·ISR 지원 범위는 [Next 연결 가이드](./server-rendering.md), 기존 패키지 이전은 [migration](./migration.md)을 확인하세요.

설치와 첫 실행은 [README](https://github.com/uiwwsw/next-test-mode#readme)를 참고하세요.

Next Test Mode는 **API 응답을 바꾸는 UI 디버깅 도구**입니다. `setupTestMode()`로 브라우저에 한 번 연결합니다. Next.js는 `npx @uiwwsw/next-test-mode init`, Node는 `withTestMode()`로 서버도 연결하면 직접 입력한 JSON을 SSR에 전달하고 자동 새로고침합니다. [CSR / SSR 지원 범위와 연결 예제](./server-rendering.md).

## 직접 응답 값 넣기

콘솔의 `test.mock(path, data, options?)`는 등록 없이 즉시 응답을 교체하고, `test.patch(path, fields, options?)`는 실제 응답의 필드를 변경합니다.

```js
test.mock('/api/cart', { items: [], total: 0 });
test.patch('/api/cart', { total: 9.99 });
test.mock('/api/login', { message: 'Locked' }, { method: 'POST', status: 403 });
test.mock('/api/cart', { items: [], total: 0 }, { delay: 2000 });
test.delay('/api/cart', 'never');
test.fail('/api/cart');
test.overrides(); // [{ path, method, mode, data, ... }]
test.reset('/api/cart', { method: 'GET' });
test.reset(); // 모든 임시 값 제거. 선택된 feature/story는 유지
test.clear(); // 임시 값, feature/story, extension 모두 끄기
```

- 기본 method는 GET이며 대소문자를 정규화합니다. 경로는 `/`로 시작하는 정확한 pathname입니다. query/hash는 제외하고 origin은 구분하지 않습니다. feature의 `/api` 별칭·패턴 매칭은 임시 값에 적용하지 않습니다.
- 같은 경로·method에 다시 입력하면 이전 임시 값을 교체합니다. 임시 값이 선택된 feature/story보다 우선합니다. Patch는 기존 Mock도 우회하고 실제 HTTP 응답에 적용합니다. `reset()`하면 아래에 있던 feature/story가 다시 적용되므로 완전히 실제 API로 돌아가려면 `clear()`를 사용하세요.
- Mock은 JSON 객체·배열·문자열·숫자·boolean·null을 지원합니다. HTTP 상태는 200–599이며 HEAD/204/205/304의 본문은 생략합니다. 함수·순환 참조·undefined·NaN 등은 거부합니다. 입력 실패 시 기존 값은 유지합니다.
- Patch는 객체의 최상위 필드를 덮어씁니다. 중첩 객체나 배열은 통째로 교체합니다. 원래 응답이 객체가 아니면 오류를 내므로 전체 교체가 필요할 때는 Mock을 쓰세요.
- 입력과 조회 결과는 복사됩니다. 기본값은 runtime 메모리 전용입니다. `setupTestMode({ ssr: true })`는 쿠키에 저장해 같은 브라우저의 서버 요청과 공유하고 새로고침 후 복원합니다. 전체 상태는 인코딩 후 3,500바이트까지이며 초과하면 기존 값을 유지합니다. 수동 core API의 명시적인 `cookieHeader` 선택은 기존대로 동작합니다.
- `test.isEnabled()`와 오버레이는 임시 값도 반영합니다. `runtime.active()`는 등록된 feature 선택만 반환하며, 임시 값은 `runtime.overrides()`로 확인합니다.
- `setupTestMode({ refresh })`에 앱의 재요청 함수를 연결할 수 있습니다. SSR 동기화 모드의 기본 refresh는 페이지 새로고침입니다. fetch 밖에 있는 앱 캐시의 무효화는 앱에서 수행합니다. refresh 함수에는 변경된 API 경로 배열 `{ paths }`가 전달되며, `setRefresh(fn)`으로 나중에 교체할 수 있습니다. 자세한 내용은 [새로고침 없이 반영하기 (React Query)](#새로고침-없이-반영하기-react-query)를 참고하세요.
- 지연 응답: `test.mock` 또는 `test.patch`에 `{ delay: 2000 }`을 넣거나 `test.delay('/api/cart', 2000)`로 실제 응답을 늦출 수 있습니다. `delay: 'never'`(또는 `Infinity`)는 요청을 무한 대기시켜 로딩 상태를 확인합니다. 서버에서는 30초 후 응답합니다. `test.patch`에도 `delay` 옵션이 적용됩니다.
- 네트워크 실패 재현: `test.fail('/api/cart')`는 응답 없이 요청 자체를 실패시킵니다. fetch는 `TypeError('Failed to fetch')`로 reject하고, XMLHttpRequest는 `error` 이벤트를 발생시키며, axios는 `ERR_NETWORK` 코드로 reject합니다. `test.active()`에는 `FAIL GET /api/cart`로 표시되고 `test.reset('/api/cart')`로 제거합니다.

TypeScript나 서버 어댑터에서는 같은 기능을 `runtime.setMock()`, `runtime.setPatch()`, `runtime.overrides()`, `runtime.resetOverrides()`로 사용합니다. `runtime.patch()`는 기존 응답 처리 API이므로 그대로 유지합니다.

## Mock, Patch, 요청 데이터

```ts
import { defineMock, definePatch, httpResult, passThrough } from '@uiwwsw/next-test-mode';

// HTTP 오류 응답. 오류를 throw하는 것과 달리 fetch 자체는 resolve됩니다.
const locked = defineMock('/api/login', () => httpResult({
  data: { message: 'Account locked' },
  status: 403,
  statusText: 'Forbidden',
}), { caseKey: 'locked', method: 'POST', pages: ['/login'] });

// 타입이 있는 요청과 응답을 정의할 수 있습니다.
const greeting = defineMock<{ name: string }, { greeting: string }>(
  '/api/hello',
  ({ body }) => ({ greeting: `Hello ${body?.name ?? 'world'}` }),
  { method: 'POST' },
);

// 실제 API를 호출한 다음 payload만 변경합니다.
const outOfStock = definePatch<unknown, { stock: number }>(
  '/api/products/:id',
  (response) => ({ ...response, stock: 0 }),
  { pages: ['/products'] },
);

// 특정 요청만 mock, 나머지는 실제 API로 전달합니다.
const search = defineMock('/api/search', ({ params }) =>
  (params as { q?: string }).q === 'empty' ? { results: [] } : passThrough(),
);
```

mock은 `definitions`, patch는 `patchDefinitions`에 등록해야 합니다. 정의는 등록만으로 활성화되지 않으며 story 또는 feature 선택이 필요합니다.

- `body` / `request`: GET·HEAD는 query params, POST·PUT·PATCH·DELETE는 요청 본문입니다.
- `params`: query string을 객체로 변환한 값입니다. 같은 키가 여러 번 있으면 마지막 값이 남습니다. 경로의 `:id`를 추출하는 기능은 아닙니다.
- `headers`, `method`, `path`, `url`: 요청을 검사할 수 있습니다. fetch 어댑터의 `headers`는 `Headers`입니다.
- `requestCount`: 해당 런타임 인스턴스와 feature key의 호출 횟수입니다. 서버의 사용자별 카운터는 아닙니다.
- 반환값은 JSON으로 직렬화합니다. 문자열, Blob, FormData, URLSearchParams, ArrayBuffer, typed array, ReadableStream은 원래 body 형식으로 처리합니다.
- HEAD와 204·205·304에는 본문을 넣지 않습니다. 해당 실제 응답은 patch도 건너뜁니다.
- 취소된 fetch는 reject됩니다. 이미 시작된 사용자 작성 비동기 handler 자체를 강제로 중지하지는 않습니다.

## 경로 매칭

```ts
defineMock('/api/orders/:id', () => ({ id: 1 }));
defineMock('/api/orders/*', () => []);
// 정규식은 첫 인자가 아니라 match 옵션으로 전달합니다.
defineMock('/order-by-id', () => ({ id: 1 }), { match: /^\/api\/orders\/\d+$/ });
defineMock('/api/orders', () => [], {
  match: ({ url, method }) => new URL(url).origin === 'https://api.example.com' && method === 'GET',
});
```

기본 매칭은 origin, query, hash를 제외한 pathname 기준이며 `/api/orders`와 `/orders`를 같은 경로로 취급합니다. 여러 API 호스트를 구분해야 하면 `match`에서 URL도 검사하세요. 정규식·함수 matcher도 등록 key를 활성화해야 동작합니다.

`mapRequest`는 프록시 경로를 매칭용 경로로 바꿀 때 사용합니다. 실제 네트워크 요청 인자는 변경하지 않습니다.

```ts
installMockFetch(runtime, {
  mapRequest: request => ({
    ...request,
    path: request.path.replace(/^\/proxy/, '/api'),
  }),
});
```

## 콘솔 API와 시나리오 규칙

```js
test.search();                  // feature와 story 전체 검색
test.search({ page: '/cart', query: 'empty', active: true });
test.feat.list();
test.feat.add('/api/cart:empty');
test.feat.remove('/api/cart:empty');
test.feat.toggle('/api/cart:empty');
test.feat.set(['/api/cart:empty']);
test.story.list();
test.story.add('cart.empty');
test.story.remove('cart.empty');
test.story.toggle('cart.empty');
test.story.set(['cart.empty']);
test('cart.empty');              // story key이면 선택, 아니면 feature 토글
test.active();
test.clear();
```

story는 고유한 `key`, `title`, `description`, 등록된 `entries`가 필요합니다. 화면 경로 `pages`는 feature에서 상속하거나 story에 명시해야 합니다. 같은 경로·HTTP 메서드의 상충하는 case를 한 story에 넣으면 등록 시 오류가 납니다. feature 선택 시에는 나중에 선택한 case가 기존의 상충하는 case를 교체합니다. 동일 entry의 중복 정의는 메서드 범위가 겹치지 않을 때만 허용합니다.

선택 상태는 localStorage와 cookie에 보관합니다. 저장소가 차단되거나 용량이 부족하면 인스턴스 메모리를 사용합니다. 기본 키는 `test-mode.entries`, 변경 이벤트는 `test-mode:change`입니다. 여러 앱을 한 origin에서 운영한다면 `storageKey`, `cookieKey`, `eventName`을 각각 지정하세요.

## 앱에 적용하기

**기존 호출 코드는 그대로 두고, 테스트 데이터와 시나리오는 앱 소유의 폴더에 모으세요.** 브라우저 fetch와 XHR을 앱 시작 시 한 번 연결하면 호출부마다 테스트 전용 분기를 넣을 필요가 없습니다. 한 번 확인할 값은 콘솔의 `test.mock()` / `test.patch()`로만 사용하고, 반복할 동작만 파일로 남길 수 있습니다.

스타터를 복사한 뒤 `config.ts`의 `enabled`를 앱 환경에 맞게 설정하세요. 이 폴더는 패키지 내부가 아니라 여러분의 앱 코드이므로 필요한 데이터와 시나리오를 직접 수정하고 코드 리뷰할 수 있습니다.

```bash
cp -R node_modules/@uiwwsw/next-test-mode/templates/test-mode src/test-mode
```

```text
src/test-mode/
  config.ts              # 환경 조건, 저장소 키, 표시 설정
  index.ts               # runtime 생성
  install.ts             # 설치 및 cleanup
  features/auth.ts       # API 동작
  stories/auth.stories.ts # QA 시나리오
```

React/Next.js의 effect에서는 `return installAppTestMode()`로 정리 함수를 반환하세요. Vite의 HMR에서는 `import.meta.hot?.dispose(cleanup)`을 사용하세요. Vue/일반 앱은 클라이언트 bootstrap에서 한 번 설치하고 앱을 해제할 때 cleanup을 호출합니다.

기존 API 모듈은 계속 `fetch('/api/cart')`를 호출합니다. 별도 폴더의 동작을 등록하고 콘솔에서 `test.story('cart.empty')`처럼 선택하면 다음 API 응답부터 바뀝니다. 앱의 재요청 방식은 그대로 사용하거나 `runtime.subscribe()`에 연결하세요. React 컴포넌트에서는 아래 [React에서 쓰기](#react에서-쓰기)의 hook을 사용하세요. SSR 자동 연결은 서버 시작 지점에 한 번 설치합니다.

## axios와 XHR

### 브라우저 XHR 자동 연결

`setupTestMode()`와 `setupNextTestModeClient()`는 기본적으로 `XMLHttpRequest`도 감쌉니다. 브라우저에서 axios(기본 어댑터), jQuery, superagent 등 XHR 기반 클라이언트는 앱 코드 변경 없이 fetch와 같은 mock·patch를 적용받습니다. 끌려면 `setupTestMode({ xhr: false })`를 전달하세요.

저수준 API: `@uiwwsw/next-test-mode/xhr`(패키지 루트에서도 내보냄)의 `installMockXHR(runtime, { mapRequest?, cookieHeader?, target? })`가 cleanup 함수를 반환합니다. 제한 사항: 동기 XHR은 가로채지 않고 그대로 보냅니다. patch는 responseType이 `''`, `'text'`, `'json'`일 때만 적용하고 바이너리 타입은 실제 응답을 그대로 돌려줍니다. mock 응답에는 `responseXML`을 만들지 않습니다.

### 서버 axios 연결

Node에서 axios는 `node:http`를 쓰므로 fetch 연결이 닿지 않습니다. 인스턴스 한 번만 연결하세요.

```ts
import axios from 'axios';
import { installAxiosTestMode } from '@uiwwsw/next-test-mode/axios';

export const api = axios.create({ baseURL: process.env.API_URL });
installAxiosTestMode(api);
```

옵션을 주지 않으면 Next.js `setupNextTestMode` 또는 Node `withTestMode`의 현재 요청 런타임을 자동 사용하므로 방문자별 격리가 유지됩니다. 브라우저에서는 아무 동작도 하지 않습니다. 브라우저 요청은 `setupTestMode`가 XHR과 fetch에서 처리하기 때문입니다. axios가 fetch 어댑터를 쓰는 경우도 기존 fetch 연결이 처리하므로 건너뜁니다. `node:http` 전체를 가로채는 전역 연결은 두지 않습니다.

옵션: `{ runtime?: TestMode | (() => TestMode | null), mapRequest?, AxiosError? }`. 앱 코드가 `error instanceof AxiosError`로 4xx/5xx mock을 검사한다면 `AxiosError`를 전달하세요(axios.isAxiosError는 그대로 동작). mock의 오류 상태 코드는 요청의 `validateStatus`에 따라 reject됩니다. 반환값은 cleanup 함수입니다.

### 그 밖의 클라이언트 직접 연결

Next.js는 `init`, 일반 Node는 `withTestMode(handler)`로 시작 지점에 한 번 연결하면 fetch 호출부를 유지합니다. 필요한 조회만 수동 연결할 때는 요청마다 `createServerTestMode({ cookieHeader, ssr: true, ...options })`를 생성하세요. 반환된 `runtime`과 `fetch`는 그 요청 전용입니다. [서버 렌더링 가이드](./server-rendering.md)에서 공유 시나리오·Next.js·캐시 조건을 확인하세요.

서버나 fetch를 사용하지 않는 API 클라이언트는 `runtime.resolve(request)`와 `runtime.applyPatch({ ...request, data })`로 연결할 수 있습니다.

```ts
const request = {
  method: 'GET',
  path: '/api/cart',
  cookieHeader: incomingRequest.headers.get('cookie') ?? '',
};
const mock = await runtime.resolve(request);
if (mock) {
  // 어댑터가 mock.data, status, statusText, headers를 실제 응답으로 변환
} else {
  const upstreamData = await callUpstream();
  const patched = await runtime.applyPatch({ ...request, data: upstreamData });
  const data = patched === null ? upstreamData : patched.data;
}
```

서버에서는 모든 요청에 `cookieHeader`를 명시해야 사용자별 선택 상태가 섞이지 않습니다. 활성화 cookie는 인증 수단이 아닙니다. 앱의 환경·접근 조건으로 test mode 사용 범위를 결정하세요. 기존 `patch()`도 유지하지만 `null` payload와 매칭 실패를 구분하려면 `applyPatch()`를 사용하세요. 현재 요청의 런타임을 얻으려면 `@uiwwsw/next-test-mode/node`의 `getServerTestMode()`를 쓰세요. `Promise<TestMode | null>`을 반환하며 `runtime.resolve()` / `runtime.applyPatch()`와 함께 사용합니다.

상세 동작과 한계: [설계 및 보장 범위](./architecture.md), [Story 설계](./story-test-design.md).

## 테스트 응답 구분하기

모든 mock 또는 patch 응답에는 헤더 `x-test-mode`가 `mock` 또는 `patch` 값으로 포함됩니다. `isTestModeResponse(value)` 함수는 패키지 루트와 `@uiwwsw/next-test-mode/core`에서 내보내지며, 다음 경우에 true를 반환합니다: mock 또는 patch된 fetch Response, axios response 또는 axios error, `response` 또는 `cause`에 test mode 응답을 가진 error 객체, `test.fail()`이 만든 네트워크 실패 error.

Console에서 503 같은 오류 상태를 켜면 TanStack Query가 기본으로 세 번 재시도해서 오류 화면이 늦게 나옵니다. `retry` 설정에서 `isTestModeResponse`로 테스트 응답만 재시도를 끄면 오류 화면이 바로 나옵니다.

```ts
import { isTestModeResponse } from '@uiwwsw/next-test-mode/core';

new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) =>
        !isTestModeResponse(error) && failureCount < 3,
    },
  },
});
```

fetch를 쓰는 앱은 던지는 error에 response를 담아야 구분할 수 있습니다. 예: `if (!response.ok) throw Object.assign(new Error('Request failed'), { response });` axios error는 이미 response를 포함합니다.

## React에서 쓰기

`@uiwwsw/next-test-mode/react`에서 hook을 제공합니다. React 18 이상이 필요하며 선택적 peer dependency입니다. `runtime` 자리에 `null`이나 `undefined`를 넘기면 비활성·빈 상태로 읽습니다. 서버 렌더링과 hydration 중에는 빈 상태를 반환해 서버 HTML과 첫 렌더가 어긋나지 않고, hydration 직후 실제 선택이 나타납니다.

| hook | 반환 |
| --- | --- |
| `useTestMode(runtime)` | `{ enabled, entries, overrides, revision }`. 선택, overrides, 카탈로그가 바뀔 때까지 같은 객체를 유지 |
| `useTestModeActive(runtime)` | `readonly string[]`. `runtime.active()`의 React 형태 |
| `useTestModeOverrides(runtime)` | `readonly ResponseOverride[]`. `runtime.overrides()`의 React 형태 |
| `useTestModeSearch(runtime, input?)` | `{ features, stories }`. `runtime.search()`의 React 형태. `input`에는 인라인 객체나 문자열을 넘길 수 있음 |

hook 없이 직접 연결할 때: `runtime.getSnapshot()`은 선택, overrides, 카탈로그 변경 전까지 동일 객체를 반환하므로 `useSyncExternalStore(runtime.subscribe, runtime.getSnapshot)`이 안전합니다. `runtime.active()` / `runtime.search()`를 직접 스냅샷으로 쓰면 매 호출마다 새 배열을 반환해 안전하지 않습니다. 또한 `runtime.subscribe()`는 이제 모든 구독자가 윈도우 리스너 한 쌍을 공유하고, 한 리스너가 실패해도 나머지는 계속 동작합니다. `runtime.search()`는 test mode 비활성 시 빈 목록을 반환합니다(기존에는 features를 나열했음).

예시 컴포넌트입니다.

```tsx
'use client';
import { useTestModeSearch } from '@uiwwsw/next-test-mode/react';

export function StoryPicker({ runtime }) {
  const { stories } = useTestModeSearch(runtime, { page: '/cart' });
  return stories.map(story => (
    <button key={story.key} aria-pressed={story.active} onClick={() => runtime.story(story.key)}>
      {story.title}
    </button>
  ));
}
```

Next.js에서는 `init`이 만든 `test-mode/client`의 `controller.runtime`을 넘깁니다. 이 파일은 브라우저 전용이고 테스트 카탈로그를 포함하므로, 생성된 `instrumentation-client`와 같은 조건으로 불러옵니다. 조건이 맞지 않는 빌드에서는 `null`이 되어 hook이 빈 상태를 반환합니다.

```ts
const runtime =
  (process.env.NODE_ENV === 'development' || process.env.NEXT_PUBLIC_NEXT_TEST_MODE === '1') &&
  typeof window !== 'undefined'
    ? require('./test-mode/client').controller.runtime
    : null;
```

React 컴포넌트에서 현재 상태를 읽거나 변경을 감지하려면 `runtime.subscribe()`를 직접 쓰지 말고 위 hook을 사용하세요.

## 새로고침 없이 반영하기 (React Query)

`setupTestMode`와 `setupNextTestModeClient`의 `refresh` 함수는 변경 시 `{ paths }` 인자를 받습니다. `paths`는 응답이 바뀐 API 경로 배열이며, 전체 새로고침이 필요할 때는 비어 있습니다. 두 설정 함수 모두 `setRefresh(fn)`을 반환하는데, 나중에 refresh 함수를 바꾸고, 되돌리는 함수를 돌려줍니다. query client나 router처럼 React 안에서만 얻는 값이 필요한 refresh 함수에 씁니다.

`@uiwwsw/next-test-mode/react-query` 엔트리는 `createQueryRefresh(queryClient, { match?, router? })`를 제공합니다. 바뀐 API에 해당하는 쿼리만 `invalidateQueries`로 다시 불러오므로 입력하던 폼이나 열려 있던 모달이 그대로 남습니다. SSR 동기화 모드의 기본 refresh는 여전히 `location.reload()`입니다.

기본 매칭: 쿼리 키에 변경된 경로나 그 단어 중 하나가 포함되면 해당 쿼리를 다시 불러옵니다(`['cart']`는 `/api/cart`와 매칭). `api`, `v1` 스타일 버전, `:params`, `*`는 무시합니다. 매칭되는 쿼리가 없으면 모든 쿼리를 무효화합니다. `match(query, change)`로 기본 동작을 바꿀 수 있습니다. `router`에 Next.js router를 넘기면 `router.refresh()`를 먼저 호출해 서버 prefetch를 다시 렌더링합니다.

Next.js에서 서버 prefetch를 `HydrationBoundary`로 넘기는 구조의 예시입니다.

```tsx
'use client';
import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { createQueryRefresh } from '@uiwwsw/next-test-mode/react-query';
import { useTestModeRefresh } from '@uiwwsw/next-test-mode/react';

const controller =
  (process.env.NODE_ENV === 'development' || process.env.NEXT_PUBLIC_NEXT_TEST_MODE === '1') &&
  typeof window !== 'undefined'
    ? require('./test-mode/client').controller
    : null;

export function TestModeQueryRefresh() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const refresh = useMemo(() => createQueryRefresh(queryClient, { router }), [queryClient, router]);
  useTestModeRefresh(controller, refresh);
  return null;
}
```

`<TestModeQueryRefresh />`를 `QueryClientProvider` 안에 한 번 렌더링하세요. 보장하는 동작은 다음과 같고, Next.js 16.4.2와 TanStack Query 5로 만든 테스트 fixture에서 확인합니다. Console에서 값을 바꾸면 Draft 세션을 먼저 연결합니다. 그다음 `router.refresh()`가 서버 prefetch를 새 값으로 다시 렌더링하고, `HydrationBoundary`가 더 새로운 데이터를 기존 쿼리에 넣습니다. 클라이언트 쿼리는 무효화되어 다시 불러옵니다. 페이지를 새로고침하지 않으므로 입력값과 컴포넌트 상태가 남습니다. `router`를 넘기지 않으면 클라이언트 쿼리만 다시 불러옵니다.

## Next 전용 캐시 콘솔

`test.cache.status()`는 연결 단계·Draft 상태·미반영 변경·오류를 반환합니다. `test.cache.bypass()`는 데이터 조작 없이 내 Next 세션의 캐시를 우회하고, `test.cache.refresh()`는 현재 미리보기를 다시 요청합니다. `test.cache.restore()`와 `test.clear()`는 입력·시나리오·수동 우회를 해제합니다. 공용 캐시 삭제가 아니며, 상세 범위는 [개념과 캐시 경계](./concept.md)에 설명합니다.
