[English](./README.md) · **한국어**

<p align="center">
  <img src="https://raw.githubusercontent.com/uiwwsw/next-test-mode/v1.0.2/docs/assets/hero.png" width="100%" alt="Next Test Mode — 콘솔 한 줄로 서버 데이터까지 테스트." />
</p>
<p align="center">
  <strong>어떤 API 응답으로든 실제 Next.js 페이지를 확인하세요.</strong><br />
  데브툴에서 API 데이터를 바꾸고, 서버가 그린 실제 화면을 보고, 앱 코드는 그대로 둡니다.
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/@uiwwsw/next-test-mode"><img src="https://img.shields.io/npm/v/@uiwwsw/next-test-mode?style=flat-square&amp;color=173c36" alt="npm version" /></a>
  <a href="https://github.com/uiwwsw/next-test-mode/actions/workflows/ci.yml"><img src="https://github.com/uiwwsw/next-test-mode/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI on main" /></a>
  <img src="https://img.shields.io/badge/Next.js-App_Router-173c36?style=flat-square" alt="Next.js App Router" />
  <a href="https://github.com/uiwwsw/next-test-mode/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-62796f?style=flat-square" alt="MIT license" /></a>
</p>
<p align="center">
  <a href="https://next-test-mode.vercel.app/">Live demo ↗</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#rendering-support">지원 범위</a> ·
  <a href="https://github.com/uiwwsw/next-test-mode/blob/main/docs/guide.md">API 가이드</a> ·
  <a href="https://github.com/uiwwsw/next-test-mode/blob/main/docs/migration.md">기존 패키지에서 이전</a>
</p>

**개발 중 필요한 데이터와 화면 상태를 콘솔 한 줄로 테스트하세요.** Next Test Mode는 Next.js 앱의 fetch 응답을 바꿔 빈 목록, 다른 가격, 서버 오류까지 실제 화면에서 재현하는 개발·QA 도구입니다. 기존 API 호출 코드는 그대로 사용합니다.

브라우저 콘솔만으로는 서버가 이미 만든 HTML이나 빌드 시점에 고정된 데이터를 바꾸기 어렵습니다. **이 도구는 콘솔의 테스트 값을 서버까지 전달하고, 개발·QA 세션의 렌더 경로를 열어 같은 데이터로 화면을 다시 그립니다.** 평소 데브 모드에서 여러 화면 상태를 흉내 내며 개발하듯, 렌더 방식에 관계없이 같은 명령으로 확인하는 것이 핵심입니다.

CSR·SSR·ISR·SSG 예제는 이 범위를 직접 확인하기 위한 것입니다. 원래 렌더 방식을 서로 변환하거나 production의 정적 파일을 다시 만드는 기능은 아닙니다. 지원하는 fetch 기반 데이터는 콘솔에서 mock·patch할 수 있으며, DB 직접 조회 등은 별도 연결이 필요합니다.

> `@uiwwsw/test-mode`의 새 이름은 **`@uiwwsw/next-test-mode`**입니다. [이전 가이드](https://github.com/uiwwsw/next-test-mode/blob/main/docs/migration.md).

## Why Next Test Mode

| 호출 코드는 그대로 | 테스트 데이터는 따로 | 확인은 콘솔에서 |
| :--- | :--- | :--- |
| 최초 설정 후 기존 `fetch()`를 계속 사용합니다. 각 API 호출부에 테스트 함수나 조건 분기를 추가할 필요가 없습니다. | 한 번 확인할 값은 콘솔에서 끝내고, 반복할 시나리오는 `src/test-mode/` 같은 전용 폴더에서 수정하고 공유합니다. | `test.patch()` 한 줄로 가격을 바꾸고 `test.mock()`으로 빈 목록·오류를 넣습니다. `test.clear()`로 원래 응답에 돌아갑니다. |

```ts
// 앱의 API 호출: 테스트를 켜도 이 코드는 그대로입니다.
const response = await fetch('https://api.example.com/api/cart');
const cart = await response.json();
```

```js
// DevTools → Console: 자신의 API pathname을 사용하세요.
test.patch('/api/cart', { total: 9.99 });
// Draft Mode 연결 → 자동 새로고침 → 바뀐 데이터로 화면 확인
test.clear();
```

## 다른 도구와 다른 점

이미 쓰고 있는 도구를 대체하지 않고 함께 씁니다. 더하는 것은 작업 방식입니다. 콘솔에서 응답을 바꾸고, 서버 HTML까지 포함한 실제 페이지를 내 세션에서 바로 확인합니다.

- **데브툴에서 서버 렌더링 화면까지.** [MSW](https://github.com/mswjs/msw)는 코드로 작성한 핸들러로 브라우저와 Node 요청을 가로챕니다. 이 도구는 핸들러를 먼저 쓰지 않고 콘솔에서 실행 중에 데이터를 바꾸며, 그 값이 서버 fetch까지 전달돼 새 HTML이 그려집니다.
- **SSG·ISR 페이지도, 다른 방문자에게 영향 없이.** 콘솔 변경은 내 세션에만 [Next.js Draft Mode](https://nextjs.org/docs/app/guides/draft-mode) 미리보기를 열어, 정적·재검증 페이지를 테스트 데이터로 그리고 공용 정적 결과는 그대로 둡니다.
- **상태 하나 보려고 테스트 코드를 쓰지 않습니다.** [Playwright](https://playwright.dev/docs/network)는 테스트 스크립트에서 브라우저 네트워크를 바꾸고, [Requestly](https://requestly.com)는 브라우저 트래픽을 고칩니다. 둘 다 브라우저가 보내는 요청에 작용하는데, Next.js의 서버 fetch는 그보다 먼저 렌더링됩니다. 이 도구는 테스트 스크립트도 브라우저 확장도 필요 없습니다.
- **한 번 해 보는 실험에서 재사용 시나리오까지.** `test.mock()`·`test.patch()`로 바로 시험하고, 반복하는 경우는 브라우저와 서버가 함께 쓰는 `test-mode/catalog.ts`에 남기며, 여러 API에 걸친 시나리오를 `test.story()`로 한 번에 켭니다.
- **지금 켜진 것을 볼 수 있습니다.** `test.active()`, `test.overrides()`, `test.search()`가 현재 덮어쓴 응답과 저장된 시나리오를 보여 주고, `test.cache.status()`가 미리보기 상태를 알려 줍니다.
- **운영 빌드는 깨끗합니다.** 생성된 연결 코드는 일반 운영 번들에서 테스트 카탈로그를 빼고, CI가 실제 클라이언트·서버 번들을 검사합니다.

## 이런 팀에 맞습니다

- 서버 렌더링 화면에서 빈 목록, 특이한 가격, 품절, 500 오류를 재현해야 하는 Next.js App Router 팀
- 백엔드가 데이터를 만들어 주기 전에 화면 상태부터 확인해야 하는 프론트엔드 개발자
- 개발·QA 배포에서 화면 상태를 직접 확인하는 QA. 자동 검증은 Playwright·Vitest와 함께 씁니다.

## Quick start

Next.js **16 App Router / Node.js 20.9+** 프로젝트 루트에서:

```bash
npm install @uiwwsw/next-test-mode
npx @uiwwsw/next-test-mode init
npm run dev
```

설치 명령이 `app/` 또는 `src/app/`, JavaScript/TypeScript를 감지해 **얇은 연결 파일 세 개와 테스트 전용 폴더**를 생성합니다.

| 파일 | 하는 일 |
| :--- | :--- |
| `instrumentation.ts` 또는 `.js` | 서버의 기존 fetch에 요청별 테스트 데이터 연결 |
| `instrumentation-client.ts` 또는 `.js` | Console·브라우저 fetch·Draft Mode·자동 새로고침 연결 |
| `app/api/next-test-mode/route.ts` 또는 `.js` | Next.js의 Draft Mode 쿠키를 켜고 끄는 POST 경로 |

```text
src/                         # src 없는 앱은 프로젝트 루트
  app/                       # 실제 페이지와 API: 테스트 폴더를 import하지 않음
  test-mode/
    catalog.ts               # mock · patch · story: 이곳만 편집
    client.ts                # Console와 브라우저 연결
    server.ts                # 서버 fetch와 Draft 연결
```

테스트 정의는 `catalog.ts` 한 곳에 두고 브라우저와 서버가 함께 사용합니다. 일반 production 빌드에서는 조건부 연결이 제거됩니다. CI는 **테스트 카탈로그가 브라우저·서버 번들에서 빠지는지** 실제 빌드 산출물로 확인합니다. QA 빌드에는 의도적으로 포함됩니다.

페이지, API 함수, Next 설정 파일은 수정하지 않습니다. 기존 사용자 파일이 있으면 변경 없이 합칠 코드를 출력합니다. 워커나 별도 서버는 필요하지 않습니다.

기본 설정은 개발 환경에서만 켜집니다. **QA 배포에서도 사용하려면 `NEXT_PUBLIC_NEXT_TEST_MODE=1`을 빌드와 실행 환경에 설정**하세요. [생성 코드와 접근 제어](https://github.com/uiwwsw/next-test-mode/blob/main/docs/server-rendering.md).

## See it in action

**[콘솔 데모 열기](https://next-test-mode.vercel.app/)** — 값을 바꾸고 화면을 확인한 뒤 `test.clear()`로 돌아오세요.

<p align="center">
  <img src="https://raw.githubusercontent.com/uiwwsw/next-test-mode/v1.0.2/docs/assets/scenarios.gif" width="960" alt="실제 Next.js 데모: SSG 원래 가격, 콘솔 patch, SSR에서도 같은 값, HTTP 503, 원래 캐시 응답 복귀." />
</p>

데모의 DevTools Console에 입력하거나, 화면의 JSON 편집기에서 원하는 값을 적용하세요.

```js
test.patch('/api/cart.json', { total: 9.99 });
test.mock('/api/cart.json', { items: [], total: 0 });
test.mock('/api/cart.json', { message: 'Try again' }, { status: 503 });
test.overrides();               // 직접 입력한 값 확인
test.reset('/api/cart.json');   // 이 경로의 직접 입력만 제거
test.clear();                  // 모든 입력과 시나리오 해제
```

서버 렌더 미리보기에서는 **서버가 보낸 HTML 자체에 변경된 값이 들어갑니다.** 다른 브라우저 세션의 원래 응답은 유지됩니다. JSON 상태는 같은 브라우저의 탭이 공유하며 새로고침 후에도 유지됩니다. 테스트가 끝나면 `test.clear()`를 사용하세요.

## Rendering support

브라우저 콘솔만으로는 이미 만들어진 서버 HTML이나 SSG 산출물을 직접 바꿀 수 없습니다. Next Test Mode는 테스트 값을 서버에 전달하고 Draft Mode로 해당 세션의 캐시를 우회해 새 HTML을 렌더합니다. 덕분에 개발자는 렌더 방식을 골라 테스트하지 않고 같은 콘솔 명령으로 지원하는 fetch 데이터와 화면 상태를 재현합니다. CSR은 브라우저 fetch를 가로채고, 서버 페이지는 테스트 쿠키로 값을 전달받습니다. 렌더별 동작과 제한은 아래 표에서 확인하세요.

| 렌더 방식 | Console 변경 후 동작 |
| :--- | :--- |
| **CSR** | 브라우저 fetch 응답 교체 또는 patch, 페이지 자동 새로고침 |
| **SSR / Server Components** | 해당 요청의 서버 fetch에 값 적용 → 새 HTML |
| **SSG / `force-static`** | Draft Mode에서 정적 결과를 우회해 세션별 동적 미리보기 |
| **ISR** | Draft Mode에서 기존 페이지·데이터 캐시를 우회해 미리보기. 공용 ISR 결과는 변경하지 않음 |
| **`unstable_cache` / `use cache`** | Draft Mode의 캐시 우회 경로에서 실행되는 fetch에 적용 |
| **`generateStaticParams`** | 빌드에서 생성한 경로의 페이지 미리보기 지원. 콘솔로 빌드 시 경로 목록을 다시 만들지는 않음 |

`test.clear()`는 이 도구가 연 Draft Mode를 해제해 원래 캐시 경로로 복귀합니다. **SSG 파일을 다시 쓰거나 모든 방문자의 ISR 캐시를 갱신하는 기능은 아닙니다.** 이미 켜진 CMS Draft 세션은 해제하지 않습니다.

실제 production 빌드로 검증한 기준은 **Next.js 16.4.2 / App Router / Node 런타임**입니다. Pages Router, Edge, `output: 'export'`는 자동 연결 대상이 아닙니다. 브라우저의 XHR(axios 포함)은 자동으로 가로챕니다. 서버에서 쓰는 axios는 한 줄(`installAxiosTestMode`)로 연결합니다. 직접 DB 조회, WebSocket, fetch를 거치지 않는 외부 캐시에는 별도 어댑터가 필요합니다. 캐시 내부의 요청 쿠키를 읽는 작은 Next 내부 브리지가 있어, Next 버전 업그레이드 시 production 회귀 테스트가 필요합니다. [동작 원리와 호환성](https://github.com/uiwwsw/next-test-mode/blob/main/docs/server-rendering.md).

## Console controls the server preview

콘솔에서 바꾼 값이 서버에서 렌더한 HTML까지 바뀌는 것이 핵심입니다. **데이터를 조작하지 않고 캐시만 우회해서 실제 응답을 다시 확인할 수도 있습니다.**

```js
test.cache.bypass();  // 내 Next Draft 세션에서 새 서버 렌더. mock 없어도 사용 가능
test.cache.status();  // 연결 상태, Draft 활성 여부, 미반영 변경, 오류 확인
test.cache.refresh(); // 같은 값으로 다시 렌더
test.cache.restore(); // 테스트 입력·시나리오·수동 우회 해제, 기본 캐시 경로 복귀
```

`bypass()`는 기존 mock/patch를 유지합니다. `refresh()`는 Draft가 켜져 있을 때 새 서버 렌더를 요청하며, 꺼져 있으면 기존 캐시 정책을 따릅니다.

일반 mock/patch는 캐시 우회를 자동으로 연결하므로 이 명령들을 따로 호출할 필요가 없습니다. `test.clear()`도 전체 테스트를 해제합니다. 초기화 시 기존 CMS Draft 세션은 유지합니다.

**제어 범위는 내 브라우저 세션의 Next 렌더링·데이터 캐시 경로입니다.** 공용 캐시를 삭제하지 않으며, 브라우저 HTTP 캐시·SWR/React Query·Redis·외부 CDN을 일괄 무효화하지 않습니다. [캐시별 동작과 설계](https://github.com/uiwwsw/next-test-mode/blob/main/docs/concept.md).

## Try once, or keep it in a folder

**잠깐 확인할 테스트는 콘솔에서 끝내세요.** `test.mock()` / `test.patch()` → 화면 확인 → `test.clear()`. 임시 실험 때문에 파일이나 API 호출 코드를 고칠 필요가 없습니다.

**반복할 테스트는 `init`이 생성한 `test-mode/catalog.ts`에서 관리하세요.**

```text
src/
  api/cart.ts                # 기존 API 호출
  test-mode/
    catalog.ts               # 브라우저·서버에서 공유할 등록 목록
    features/cart.ts         # API별 mock / patch와 데이터
    stories/cart.stories.ts  # 여러 API를 묶은 화면 시나리오
```

```ts
// src/test-mode/catalog.ts
import { defineMock } from '@uiwwsw/next-test-mode/core';

export const catalog = {
  cookieKey: 'test-mode.entries',
  definitions: [
    defineMock('/api/cart', () => ({ items: [], total: 0 }), {
      caseKey: 'empty',
      pages: ['/cart'],
    }),
  ],
};
```

생성된 두 설치 파일이 같은 catalog를 자동으로 읽습니다. Console에서 `test.feat.add('/api/cart:empty')`로 선택하세요. 여러 API를 묶은 story도 `test.story('cart.empty')`로 활성화합니다. 서버에서도 쓸 정의에는 브라우저 전용 코드를 넣지 마세요.

`init`을 다시 실행해도 편집한 테스트 폴더를 덮어쓰지 않습니다. 0.5/0.6의 변경하지 않은 자동 생성 설정은 `init --migrate`로 옮길 수 있습니다. 사용자 코드가 섞인 연결 파일은 변경 없이 합칠 내용을 안내합니다.

## Details that matter

- 직접 입력은 **GET + 정확한 pathname**에 매칭합니다. 다른 메서드는 `{ method: 'POST' }` 옵션으로 지정합니다. 여러 호스트의 같은 pathname은 함께 매칭됩니다.
- `patch`는 실제 응답의 최상위 필드를 덮어씁니다. 중첩 객체와 배열은 통째로 교체되며, 실제 네트워크 요청은 실행됩니다. `mock`은 매칭된 요청의 응답을 직접 만듭니다.
- 쿠키로 전달하는 전체 선택·JSON 상태는 URL 인코딩 후 **3,500바이트**까지입니다. 큰 응답은 작은 patch 또는 파일에 정의한 시나리오로 관리하세요. 브라우저 세션 복원 설정에 따라 쿠키도 복원될 수 있습니다.
- Draft 연결 실패는 Console 오류와 `next-test-mode:error` 이벤트로 알리며 자동 새로고침하지 않습니다. `ready` / `sync()`로 성공 여부를 기다릴 수 있습니다. [클라이언트 API](https://github.com/uiwwsw/next-test-mode/blob/main/docs/server-rendering.md#클라이언트-연결-상태).
- 테스트 쿠키는 로그인 자격이 아닙니다. QA 환경의 접근 권한은 앱이 관리합니다. 들어온 인증 쿠키를 외부 API에 자동 전달하지 않습니다.
- 이 패키지는 **화면 상태를 재현하는 도구**입니다. 자동 assertion·합격 판정은 Playwright나 Vitest가 담당합니다.

## 진행 예정

- **Next.js 지원 범위 확대:** Next.js 15 지원을 검토하고, 캐시 범위 안에서 쿠키를 읽는 연결부를 버전별로 확인하는 어댑터 뒤로 옮깁니다.
- **버전별 회귀 테스트:** 지원하는 Next.js 버전마다 운영 빌드 테스트를 자동으로 돌립니다.
- **더 큰 테스트 데이터:** 3,500바이트 쿠키 한도를 넘는 데이터를 파일 시나리오 없이 전달합니다.
- **시나리오 내보내기·가져오기:** 콘솔에서 만든 실험을 팀원과 공유합니다.
- **Playwright·CI 연동:** 자동 테스트에서 저장된 시나리오를 골라 켜고, 그 상태로 페이지를 검사합니다.

## Framework-independent APIs

기존 범용 core·browser·Node API도 새 이름 아래 유지합니다. Next.js는 선택적 peer이며, 범용 API는 Next 없이 설치할 수 있습니다. 외부 런타임 의존성은 없습니다.

```ts
import { setupTestMode } from '@uiwwsw/next-test-mode';
import { createTestMode, defineMock } from '@uiwwsw/next-test-mode/core';
import { createMockFetch } from '@uiwwsw/next-test-mode/fetch';
import { withTestMode } from '@uiwwsw/next-test-mode/node';
import { createServerTestMode } from '@uiwwsw/next-test-mode/server';
```

일반 브라우저 앱은 `setupTestMode({ enabled: true, refresh: () => refetch() })`를 시작 시 한 번 연결합니다. 이 범용 설정의 직접 JSON은 기본적으로 메모리에만 남습니다. Next에서는 Draft Mode를 연결하는 `init` 설정을 사용하세요. [전체 API 가이드](https://github.com/uiwwsw/next-test-mode/blob/main/docs/guide.md).

## axios와 React

브라우저의 axios는 따로 설정할 것이 없습니다. 서버에서 쓰는 axios는 인스턴스를 한 번 연결합니다. React 컴포넌트는 hook으로 현재 선택을 읽습니다. 자세한 내용은 [전체 API 가이드](https://github.com/uiwwsw/next-test-mode/blob/main/docs/guide.md)에 있습니다.

```ts
import { installAxiosTestMode } from '@uiwwsw/next-test-mode/axios';
installAxiosTestMode(api); // api = axios.create(...)
```

```tsx
import { useTestModeSearch } from '@uiwwsw/next-test-mode/react';

function StoryPicker({ runtime }) {
  const { stories } = useTestModeSearch(runtime, { page: '/cart' });
  return stories.map(story => (
    <button key={story.key} onClick={() => runtime.story(story.key)}>{story.title}</button>
  ));
}
```

## 로딩·실패 재현과 새로고침 없는 반영

```js
test.mock('/api/cart', { items: [], total: 0 }, { delay: 2000 });
test.delay('/api/cart', 'never');
test.fail('/api/cart');
// 모든 mock과 patch 응답에는 x-test-mode: mock|patch 헤더가 포함됩니다
```

`createQueryRefresh(queryClient, { router })`는 페이지 새로고침 대신 영향받은 쿼리만 다시 불러오므로, 폼 입력값과 컴포넌트 상태가 유지됩니다. 예시와 보장 사항은 [가이드](https://github.com/uiwwsw/next-test-mode/blob/main/docs/guide.md)를 참고하세요.

## Develop & release

```bash
npm ci
npx playwright install chromium
npm run ci             # 타입, 런타임, tarball 설치와 소비자 타입 검사
npm run test:browser   # 브라우저 Console·fetch·Draft 연결
npm run test:next      # 실제 Next dev/production/Cache Components/비활성 배포
npm run test:demo      # 네 렌더 모드와 모바일 JSON 편집기
npm run dev:demo       # 실제 Next.js 데모
npm run build:demo     # Vercel 배포용 Next 빌드
```

검증된 main의 릴리스 태그를 GitHub Release로 발행하면, CI를 다시 통과한 패키지가 `NPM_TOKEN`을 사용하는 Actions에서 npm provenance와 함께 배포됩니다. [배포 절차](https://github.com/uiwwsw/next-test-mode/blob/main/docs/releasing.md) · [설계](https://github.com/uiwwsw/next-test-mode/blob/main/docs/architecture.md) · [Changelog](https://github.com/uiwwsw/next-test-mode/blob/main/CHANGELOG.md).


## Search discovery / 검색 노출

The Korean and English demo pages have localized titles and descriptions, reciprocal hreflang, canonical URLs, structured data, robots.txt and sitemap.xml. Search content describes actual fetch mocking, response patching and session-scoped Next.js rendering previews. API routes and test responses are not public search documents. See [SEO verification](docs/SEO.md).
