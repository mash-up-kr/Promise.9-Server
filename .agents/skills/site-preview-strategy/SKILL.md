---
name: site-preview-strategy
description: Promise.9에서 사이트별 링크 미리보기·본문·썸네일 수집 전략을 추가하거나, 캡션 누락과 AI 요약 입력 부족의 원인을 진단할 때 사용한다. 공개 경로와 실제 응답을 비교하고 기존 성공·실패 링크로 파서 변경을 검증한다.
---

# 사이트별 링크 수집 전략

링띵똥에서 사용자가 저장한 링크를 목록에서 알아보고 검색할 수 있는지, AI가 작성자의 글을 바탕으로 요약과 태그를 만들 수 있는지 확인한다. 대상 글에서 확인한 제목·설명·본문·이미지는 각각 살린다. 사이트별 URL·ID·CDN 규칙은 해당 사이트에만 적용한다.

## 먼저 현재 구조 확인

레포 루트에서 `src/modules/link/content/README.md`와 작업 대상 코드를 읽는다. 문서와 코드가 다르면 차이를 명시한다.

- `strategy/site/`, `strategy/link-content-strategy.registry.ts`: 사이트 판별·등록·URL 정리·콘텐츠 정규화·이미지 선택
- `strategy/link-content-strategy.type.ts`: 현재 지원하는 훅과 수집 방식
- `html/`, `robots.parser.ts`, `tinyfish/`: 직접 HTML 수집·robots 판정·TinyFish 공통 요청/응답
- `link-content.service.ts`: preview와 collect의 실행 흐름·최종 URL 검증

기존 훅(`prepareUrl`, `fetchOptions`, `normalizeContent`, `selectImage`)을 우선 사용한다. 사이트 파싱은 전략에, 통신·오류 처리는 공통 클라이언트에 둔다. 공통 확장이 필요하면 이유를 설명한다. 기존 공개 URL·리다이렉트·timeout·응답 크기 제한은 유지한다.

### 누락이 발생한 단계 찾기

기존 링크를 조사할 때는 저장 결과에서 시작해 실제 응답, 파서 출력, `preview`·`collect`, AI 입력을 대조한다. 요약 상태만으로 수집 실패 건수를 세지 않는다.

| 확인한 현상 | 다음에 확인할 곳 |
| --- | --- |
| 요청 오류 또는 로그인·공통 안내 화면만 반환 | 접근 정책, 요청 경로, 렌더링과 수집 범위. 응답만으로 원글에 캡션이 없다고 단정하지 않는다. |
| 원본 응답에는 글이나 이미지가 있으나 파서에서 사라짐 | 필수로 가정한 UI, 본문 경계, 이미지 선택 조건 |
| 파서에서 얻은 값이 미리보기·저장 결과에서 누락 | 최종 URL 검증, 길이 제한, 저장 단계와 이미지 URL 만료 여부 |
| 요약 실패 | `src/modules/link/analysis/link-analysis.service.ts`에서 분석 생략 사유와 실제 AI 호출 오류를 구분한다. |

원인이 파서에 있으면 같은 응답으로 먼저 재현한다. 경로를 추가하거나 외부 요청을 늘리기 전에 현재 경로가 제공하는 데이터를 확인한다.

## 1. 수집 경로 선택

1. 원본 공개 화면과 공유 링크를 확인한다. 공식 문서·페이지의 링크에서 `/embed`, captioned embed, 모바일 상세 페이지, canonical URL, oEmbed 후보를 찾는다. 경로 이름만 추측해 성공으로 간주하지 않는다.
2. 공개·허용된 후보에서 직접 HTML/OG 또는 oEmbed로 필요한 필드를 얻을 수 있는지 본다. embed도 렌더링이 필요할 수 있으므로 URL 선택과 수집 수단 선택을 구분한다.
3. HTML만으로 내용이 부족하거나 렌더링이 필요한 경우 같은 후보를 TinyFish Fetch로 비교한다. 요청마다 모든 경로를 순회하는 폴백 체인 대신, 조사로 가장 적합한 기본 경로를 정한다.
4. 사이트 특성상 공식 API가 유리하면 키·할당량·운영 비용과 필요한 필드를 비교해 사용한다. 모든 사이트에 별도 API를 도입하지 않는다.

경로 선택 예: 네이버 장소는 모바일 상세 페이지, Instagram 게시물·릴스는 `/{kind}/{shortcode}/embed/captioned/`를 TinyFish에 요청한다. 같은 콘텐츠의 원본·embed·모바일 URL을 바꿔 넣고 필요한 내용·이미지와 시간을 비교한다.

YouTube는 preview에 oEmbed, 설명이 필요한 collect에 Data API를 쓰는 사이트별 예외다. [videos.list 공식 문서](https://developers.google.com/youtube/v3/docs/videos/list)와 필요한 필드·할당량을 확인하며, 이 구조를 모든 사이트의 기본값으로 삼지 않는다.

### robots와 접근 범위

- 직접 HTML은 실제 호스트·경로·User-Agent와 리다이렉트 목적지의 robots 정책을 확인한다. 현재 HTML preview/collect는 서버가 검사하고, TinyFish 경로는 제공자에게 수집을 요청한다. 직접 요청의 판정과 제공자의 처리 정책을 구분한다.
- robots 거부, 로그인 필요·비공개, 네트워크 실패, 렌더링 부족을 구분한다. 지원하지 않는 콘텐츠는 수집 불가로 명시한다. 공식 API는 해당 접근·인증 정책을 따른다.
- 키는 기존 환경 설정으로 읽고 `.env`, 인증 헤더, 서명 URL 토큰은 로그·fixture·PR에서 제외한다.

## 2. TinyFish 응답으로 규칙 찾기

작업 시 [Fetch API 공식 문서](https://docs.tinyfish.ai/fetch-api/reference)를 다시 확인한다. Agent API와 혼동하지 말고 기존 `TinyFishFetchClient`를 재사용한다.

- 현재 서버는 `markdown`, `image_links: true`를 사용한다. 조사에 `html`·`json`·`links`가 필요하면 응답 구조와 기존 파서의 호환성을 확인한다.
- HTTP 200만 보지 말고 `results[]`와 `errors[]`를 확인한다. `final_url`, `title`, `description`, `text`, `image_links`를 원본 화면과 대조한다.
- `include_selectors`는 text·links·image_links 범위를 제한하지만 title·description은 전체 문서 기준이다. `exclude_selectors`가 먼저 적용된다. include가 전혀 매칭되지 않으면 `selector_not_matched`이며 전체 페이지로 자동 폴백하지 않는다.

사이트에 존재하는 유형 중 단일/여러 이미지, 영상, 텍스트만 있는 글, 답글·인용, 프로필, 공유·모바일 링크를 골라 비교한다. 운영 표본은 개인 식별 정보와 원문을 제외하고 경로 유형·필드별 확보 여부·이미지 출처를 기록한다. 일회성 표본에서 찾은 특징과 공식 보장 규칙을 구분한다.

## 3. 대상 콘텐츠를 확인하고 얻은 필드를 살리기

- **대상 식별** — 게시물 ID, 작성자 블록, 미디어 링크 등으로 대상 글과 댓글·광고·추천 글을 구분한다. 같은 ID의 쿼리·끝 슬래시·공개 경로 변형은 허용한다. 표본에서 우연히 일치한 보조 ID 길이나 파일명을 필수 조건으로 만들지 않는다.
- **본문 경계** — 시작과 끝을 따로 찾는다. 좋아요 수, 버튼 순서, 프로필 카드가 달라도 다른 단서로 경계를 확인할 수 있으면 글을 남긴다. 화면 문구나 영문 한 단어를 일괄 삭제하면 작성자가 인용한 문구와 실제 첫 줄까지 사라진다. 주변 구조와 위치를 함께 본다.
- **제목과 AI 입력** — 목록용 제목을 다듬어도 설명·본문의 단락과 의미는 유지한다. 글이 짧다는 이유로 버리지 않는다. 메타 설명으로 대체할 때는 해당 사이트의 정책을 확인하고 잘린 설명을 전문으로 간주하지 않는다.
- **이미지** — 원본과 선택 결과를 직접 열어 비교한다. 대상 게시물에 속한 이미지가 없으면 `null`로 둔다. 아바타·아이콘·인용 글 이미지로 채우지 않는다. 프로필과 장소 링크는 그 페이지 자체의 대표 이미지를 찾는다. `image_links` 배열 위치로 사진 순번을 추정하지 않는다.
- **URL 안정성** — 유효한 쿼리와 포맷을 보존한다. 서명 만료 가능성을 확인하고 토큰 제거·재호스팅을 검증 없이 적용하지 않는다.

### TinyFish에서 일부 필드만 얻은 경우

| 확인된 데이터 | 기대 동작 |
| --- | --- |
| 설명 또는 본문만 있음 | 이미지가 없어도 텍스트를 반환하고 AI 입력에 전달되는지 확인한다. |
| 대상 이미지만 있음 | 이미지를 반환한다. 설명과 본문이 모두 없으면 `collect`가 `analysisUnavailableReason`을 설정하고 공통 분석 흐름이 AI 호출을 건너뛴다. |
| UI·댓글만 있고 대상 데이터가 없음 | 안내 문구를 제목이나 AI 입력으로 채우지 않는다. 사이트별 오류 정책에 따라 일시 오류만 기존 한도 내에서 재시도한다. |

### 사이트별 적용 예

- **Instagram 게시물·릴스** — `instagram-caption.parser.ts`에서 댓글 영역을 먼저 분리한다. 작성자 앞의 버튼과 작성자 뒤의 한 줄 캡션 `Save`를 구분한다. 작성자 단서가 약하면 뒤에 문장이 이어지는 `Hello`도 보존한다. 캡션의 첫 줄이 기호·이모지뿐이면 글자나 숫자가 있는 첫 줄을 제목으로 쓰고, 그런 줄이 없으면 첫 줄을 유지한다. 캡션은 `description`에 한 번만 담고 `content`는 `null`로 둔다. 프로필에는 이 규칙을 적용하지 않는다.
- **X 게시물** — 본문 경계나 메타 설명과의 대응이 불분명하면 설명을 사용한다. 정규화한 본문과 자체 이미지가 모두 없을 때 전략의 `normalizeContent`가 재시도 가능한 `TinyFishFetchError`를 던진다. `/photo/N`은 해당 링크의 이미지로 범위를 좁히되, 그 이미지가 없으면 같은 게시물의 남은 미디어가 선택될 수 있다.

## 4. 코드에 전략 추가

아래 경로는 모두 `src/modules/link/content/` 기준이다.

1. **수집 방식 결정:** 일반 OG로 충분하면 기본 HTML 전략을 유지한다. oEmbed는 `LinkContentOEmbedStrategy`의 endpoint·응답 파서를 구현하고, TinyFish는 아래처럼 `LinkContentTinyFishStrategy`를 구현한다. 새 공식 API가 필요하면 전용 client와 전략 타입·서비스 실행 경로·Nest provider 등록을 함께 검토한다. 다른 사이트에 `kind: 'youtube'`를 재사용하지 않는다.
2. **파일 작성:** `strategy/site/{site}-link-content.strategy.ts`를 만든다. 복잡한 URL·본문·이미지 규칙은 같은 폴더의 파서로 분리한다. 다음은 TinyFish 연결 예시이며 `example`과 도메인은 대상 사이트로 바꾸고, import한 함수는 조사한 규칙으로 구현한다.

```ts
// strategy/site/example-link-content.strategy.ts
import { LinkContentTinyFishStrategy } from '../link-content-strategy.type'
import {
    prepareExampleUrl,
    normalizeExampleContent,
    selectExampleImage,
} from './example-content.parser'

export const EXAMPLE_LINK_CONTENT_STRATEGY: LinkContentTinyFishStrategy = {
    kind: 'tinyfish',
    name: 'example',
    supports: (url) =>
        ['example.com', 'www.example.com'].includes(url.hostname) &&
        url.pathname.startsWith('/posts/'),
    prepareUrl: prepareExampleUrl,
    normalizeContent: normalizeExampleContent,
    selectImage: selectExampleImage,
}
```

`supports`는 검증한 콘텐츠 경로만 허용한다. `prepareUrl`은 원본 URL을 수정하지 않고 확인한 embed·모바일 URL 등을 반환한다. `normalizeContent`는 `TinyFishResponseContent`를 반환하고 `selectImage`는 이미지 URL 또는 `null`을 반환한다. 범위 제한이 필요할 때만 `fetchOptions`를 추가하며, `article` 같은 선택자도 실제 DOM을 확인한 뒤 사용한다. 기존 TinyFish client를 쓰는 전략은 별도 Nest provider 등록이 필요 없다.

3. **Registry 등록:** `strategy/link-content-strategy.registry.ts`에서 상수를 import하고 기존 `LINK_CONTENT_STRATEGIES` 배열에 추가한다. 먼저 매칭된 전략이 선택되므로 경로가 겹치면 구체적인 전략을 앞에 둔다. 매칭되지 않은 URL의 기본 HTML 동작은 유지한다.

```ts
import { EXAMPLE_LINK_CONTENT_STRATEGY } from './site/example-link-content.strategy'

const LINK_CONTENT_STRATEGIES: readonly LinkContentStrategy[] = [
    // 기존 전략 항목은 그대로 유지한다.
    EXAMPLE_LINK_CONTENT_STRATEGY,
]
```

4. **테스트·문서 연결** — 실제 응답의 줄바꿈과 블록 순서를 살리고 계정명·본문·식별자는 예시 값으로 바꾼다. 변경 전 실패를 재현하는 최소 사례와 기존에 잘 처리하던 사례를 고른다. 같은 입력을 조금씩 치환한 테스트를 늘리기보다 아래 책임에 맞춰 검증한다.

- 파서 테스트는 추출한 글 전체를 비교한다. 첫 줄이나 단락이 사라지는 경우와 댓글·버튼이 섞이는 경우를 함께 잡는다.
- 전략 테스트는 URL 정규화, 제목·설명과 이미지 선택을 확인한다. 등록 범위가 바뀌면 `link-content-strategy.registry.spec.ts`에서 유사 도메인과 비대상 경로도 확인한다.
- `link-content.service.spec.ts`에서는 실제 전략을 거쳐 `preview`·`collect`의 부분 결과, 분석 불가 사유와 요청 수를 검증한다. 경로를 추가할 때는 TinyFish 키가 없는 환경의 HTML 동작도 확인한다.
- 콘텐츠 README에 지원 경로·선택 기준·미지원 사례를 짧게 기록한다.

```sh
bun run test -- --runInBand --testPathPattern=modules/link/content
bun run build
bun run lint
```

## 5. 기존 성공·실패 링크로 검증

1. 기존 성공, 이전 개선으로 복구한 링크, 아직 실패한 링크를 나눠 표본을 고른다. 프로필·게시물처럼 처리 경로가 다른 유형은 따로 집계한다.
2. 파서 변경은 **동일한 원본 응답**을 변경 전후 코드에 넣어 비교한다. 요청 URL과 옵션이 같으면 응답을 재사용하되 이미지 순번 등 원래 링크별 선택 조건은 유지한다. 경로나 옵션 변경은 같은 게시물에 대한 별도 요청으로 비교한다.
3. `preview`·`collect`의 제목, 설명·본문, 이미지와 AI 입력을 대조한다. 기존 성공 건의 텍스트가 바뀌면 원문과 비교해 누락·댓글 혼입을 확인한다. AI 입력까지만 확인했다면 요약 성공으로 세지 않는다.
4. 검증은 읽기 전용으로 진행한다. 같은 안내 화면만 반복되면 재조회를 멈추고 응답의 한계를 기록한다. 운영 재처리는 요청받은 범위에서 별도로 수행하며 사용자 입력과 기존 정상 결과를 보존한다.

### 수집 경로나 성능을 변경할 때

요청 URL·응답 형식·캐시에 따라 시간과 수집 품질이 달라질 수 있다. [Fetch 개요](https://docs.tinyfish.ai/fetch-api)를 확인하되, 경로 선택은 실측과 필요한 필드의 확보 여부로 판단한다.

- 같은 콘텐츠로 URL·format·scope를 하나씩 바꿔 비교한다. scope는 추출 범위 설정이며 렌더링 생략이나 속도 향상을 보장하지 않는다.
- 정상 수집은 가능한 한 1회로 끝낸다. 필요한 추가 요청은 이미지/본문 회복 효과와 지연·비용을 함께 기록한다. preview와 collect가 필요한 필드가 다르면 목적별 경로를 분리할 수 있다.
- `ttl: 0`은 live fetch, 양수는 해당 시간 내 캐시 허용이다. 캐시 허용 측정과 live 측정을 구분하고 여러 번 재어 범위·중앙값·성공률·요청 수를 기록한다. 캐시 적중을 확인하지 못했다면 warm/cold라고 단정하지 않는다.
- 캐시·대상·환경이 다른 단일 측정으로 속도 개선율을 주장하지 않는다.

## 완료 기준

- 관련 테스트·빌드·린트를 실행한다. 공통 코드를 바꿨다면 영향을 받는 다른 사이트도 확인한다.
- 선택 경로와 핵심 변경, 검증한 링크 수와 고유 요청 대상 수, 실제 호출 수와 캐시 조건을 구분해 보고한다. 기존 성공 유지·회귀, 새로 복구한 필드, 남은 실패 원인과 미검증 범위를 밝힌다. 운영 반영 여부는 검증 결과와 구분한다.
