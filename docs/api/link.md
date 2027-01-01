# API 명세서 — 링크 (Link)

> [API 명세 인덱스](./api-spec.md) · [공통 응답과 페이지네이션](./common.md) · [화면별 API 조합](./screen-mapping.md)

## 링크 목록 조회

```http
GET /links
```

화면별 별도 목록 엔드포인트를 만들지 않는다. 최근 저장, 다시 볼 링크, 전체, 미분류, 즐겨찾기, 최근 삭제, 사용자 폴더, 최근 본 링크, 검색 결과를 모두 `GET /links`의 독립적인 Query 조합으로 조회한다.

| Query        | 타입    | 기본값  | 설명                                                                                                                   |
| ------------ | ------- | ------- | ---------------------------------------------------------------------------------------------------------------------- |
| `folderId`   | number  | -       | 특정 사용자 폴더의 링크만 조회                                                                                         |
| `unassigned` | boolean | `false` | `true`이면 미분류 링크만 조회                                                                                          |
| `favorite`   | boolean | `false` | `true`이면 즐겨찾기 링크만 조회                                                                                        |
| `reminder`   | boolean | `false` | `true`이면 리마인드 설정 링크만 조회                                                                                   |
| `deleted`    | boolean | `false` | `true`이면 삭제 후 30일(720시간)이 지나지 않은 링크만 조회·검색 |
| `q`          | string  | -       | 적용된 필터 범위 안에서 검색                                                                                           |
| `sortBy`     | enum    | 조건별  | 일반 목록은 `savedAt`, `deleted=true`면 `deletedAt`. 명시 가능한 값은 `savedAt`, `viewedAt`, `reminderAt`, `deletedAt` |
| `order`      | enum    | `desc`  | `asc`, `desc`                                                                                                          |
| `cursor`     | string  | -       | 직전 응답의 `nextCursor`                                                                                               |
| `limit`      | number  | `9`     | 최대 `30`                                                                                                              |

서로 다른 축의 조건은 함께 사용할 수 있다.

```http
GET /links?folderId=3&favorite=true&q=피그마&limit=9
```

다음처럼 동시에 성립할 수 없는 조건은 `400 Bad Request`로 처리한다.

- `folderId`와 `unassigned=true`
- `deleted=false`와 `sortBy=deletedAt`
- `q`와 `reminder=true`
- `q`와 `sortBy=reminderAt`

`sortBy=viewedAt`을 사용하면 조회 이력이 없는 `viewedAt=null` 링크는 결과에서 제외한다.
`reminder=true` 또는 `sortBy=reminderAt`을 사용하면 `reminderAt=null` 링크는 결과에서 제외한다. 지난 리마인드 시각도 포함하며, `order=asc`이면 만료·임박 링크부터 정렬한다.

### 화면별 링크 목록 요청 예시

전체·미분류·즐겨찾기·최근 삭제는 `GET /links`의 조회 조건이다. 특정 사용자 폴더는 `folderId`, 검색은 `q`를 사용한다.

| 화면         | 요청                                                           |
| ------------ | -------------------------------------------------------------- |
| 전체         | `GET /links`                                                   |
| 미분류       | `GET /links?unassigned=true`                                   |
| 즐겨찾기     | `GET /links?favorite=true`                                     |
| 최근 삭제    | `GET /links?deleted=true`                                      |
| 최근 삭제 내 검색 | `GET /links?deleted=true&q=피그마` |
| 특정 폴더    | `GET /links?folderId=3`                                        |
| 검색 결과    | `GET /links?q=피그마`                                          |
| 최근 저장    | `GET /links?sortBy=savedAt&order=desc&limit=9`                 |
| 다시 볼 링크 | `GET /links?reminder=true&sortBy=reminderAt&order=asc&limit=9` |
| 최근 본 링크 | `GET /links?sortBy=viewedAt&order=desc&limit=9`                |

**Response `200`**

```json
{
    "success": true,
    "data": {
        "links": [
            {
                "linkId": 42,
                "title": "신입 디자이너가 알아야 할 실험 설계 팁",
                "source": "toss.tech",
                "representativeTag": null,
                "thumbnailUrl": "https://static.example.com/thumbnail.png",
                "savedAt": "2026-07-13T00:00:00.000Z",
                "reminderAt": "2026-08-20T12:00:00.000Z",
                "processingStatus": "SUCCESS",
                "score": null
            }
        ],
        "pagination": {
            "nextCursor": null,
            "hasNext": false,
            "limit": 9
        },
        "totalCount": 1
    }
}
```

`processingStatus`는 상세 응답과 같은 요약·태그·임베딩 처리 상태(`PENDING`, `SUCCESS`, `FAILED`)다. 저장 직후 목록을 다시 조회하는 polling은 제목이 비어 있는지가 아니라 `PENDING` 여부로 판단한다. 제목만 먼저 채워져도 요약·태그가 끝나기 전이면 `PENDING`이고, 처리에 실패해 제목이 비어 있으면 `FAILED`로 끝난다.

`representativeTag`는 목록 카드에 표시할 대표 태그다. 현재는 대표 태그 선정 정책과 조회 로직이 구현되지 않아 항상 `null`을 반환하며, 추후 `LinkTagResponseDto` 형식의 태그 객체를 반환한다.

### 검색(`q`) 응답의 차이

`q`를 넘기면 벡터(의미)+키워드 하이브리드 검색으로 동작한다. 점수 공식과 후보 수집 방식은 [검색 점수 산정](../search/link-search-scoring.md)에 있다.

- `score`: 0~1 사이 검색 점수(소수점 5자리). `q` 없는 일반 목록에서는 항상 `null`이다.
- **정렬**: `score` 내림차순으로 고정되며 `sortBy`·`order`는 적용되지 않는다.
- **`nextCursor`**: 검색 커서는 `(score, id)` 기준이라 일반 목록 커서와 **호환되지 않는다.** 검색 요청에 일반 목록의 커서를 넘기면(또는 반대) `400 Bad Request`(`INVALID_CURSOR`)다. `q`를 바꾸면 커서도 버리고 첫 페이지부터 다시 요청한다.
- **`totalCount`**: 현재 필터 범위에서 검색된 전체 링크 수다. 제목·AI 요약·메모·태그·폴더명에 검색어 중 한 단어라도 부분일치하면 포함한다. 한 페이지에 최대 30개씩 조회할 수 있다.

## 링크 미리보기

```http
GET /links/preview?url=https%3A%2F%2Ftoss.tech%2Farticle%2F50893
```

저장 전에 원문의 OG 메타데이터를 조회한다. 아무것도 저장하지 않는다.

| Query | 타입        | 필수 | 설명                |
| ----- | ----------- | ---- | ------------------- |
| `url` | string(URL) | O    | 미리보기할 원문 URL |

**Response `200`**

```json
{
    "success": true,
    "data": {
        "title": "누군가는 토스를 테스트하는 동안, 우리는 테스트하는 법을 만듭니다.",
        "source": "toss.tech",
        "thumbnailUrl": "https://static.toss.im/assets/tech-blog/og-image/techblog-og.png"
    }
}
```

- `title`: `og:title` → `<title>` 순으로 찾고, 없으면 `null`
- `thumbnailUrl`: `og:image` → `twitter:image` 순으로 찾아 절대 URL로 반환하며, 없으면 `null`
- `source`: 리다이렉트를 모두 따라간 최종 URL의 호스트에서 선행 `www.`를 제거한 값
- 내부망·비 http(s)·잘못된 형식의 URL은 `400`(`910001`)으로 응답한다.
- 원문 요청 실패는 원인별로 구분해 응답한다.
    - `930004` (`502`): 네트워크·연결 오류로 요청 자체가 실패
    - `930005` (`504`): 제한 시간 안에 응답을 받지 못함
    - `930006` (`502`): 원문 서버가 2xx가 아닌 상태로 응답 (message에 실제 상태 코드 포함, 예: `... 404 상태로 응답했습니다.`)
    - `930007` (`502`): 리다이렉트가 너무 많거나 Location 헤더가 없어 최종 페이지에 도달 실패

## 링크 저장

```http
POST /links
```

URL을 먼저 저장하고 링크 정보·대표 이미지 수집, 이미지 색상 추출, AI 요약·태그, 임베딩 생성을 현재 프로세스에서 비동기로 처리한다. 저장 응답은 이 분석 작업을 기다리지 않는다.

**Request Body**

```json
{
    "url": "https://toss.tech/article/example",
    "customTitle": "다시 읽을 개발 가이드",
    "folderId": null,
    "memo": null
}
```

- `customTitle`은 선택 입력이며, 앞뒤 공백을 제거한 1~512자 문자열이다. 빈 문자열·공백만 있는 값은 `400`으로 거부한다.
- `customTitle`을 생략하거나 `null`로 보내면 수집된 제목을 사용한다.

**Response `201`**

```json
{
    "success": true,
    "data": {
        "linkId": 42,
        "url": "https://toss.tech/article/example",
        "title": "다시 읽을 개발 가이드",
        "customTitle": "다시 읽을 개발 가이드",
        "savedAt": "2026-07-13T00:00:00.000Z"
    }
}
```

- 같은 사용자가 이미 저장한(삭제되지 않은) 동일 URL(정규화 기준)을 다시 저장하면 `409`(`930003`)로 거부한다.
    - 이때 `error.linkId`에 기존 링크 ID가 포함되므로, 새로 만들지 않고 그 링크로 이동시키는 등의 처리에 쓸 수 있다.

```json
{
    "success": false,
    "error": {
        "code": 409,
        "errorCode": 930003,
        "message": "이미 저장한 링크입니다.",
        "timestamp": "2026-07-13T09:41:00.000Z",
        "linkId": 42
    }
}
```

## 링크 상세 조회

```http
GET /links/{linkId}
```

링크 상세 화면에 필요한 정보를 한 번에 반환한다.

**Response `200`**

```json
{
    "success": true,
    "data": {
        "linkId": 42,
        "url": "https://toss.tech/article/example",
        "folder": {
            "folderId": 3,
            "folderName": "디자인",
            "color": "#d5d76a"
        },
        "thumbnailUrl": "https://static.example.com/thumbnail.png",
        "title": "신입 디자이너가 알아야 할 실험 설계 팁",
        "customTitle": null,
        "collectedTitle": "신입 디자이너가 알아야 할 실험 설계 팁",
        "source": "toss.tech",
        "publishedAt": "2026-06-19T00:00:00.000Z",
        "savedAt": "2026-07-13T00:00:00.000Z",
        "isFavorite": true,
        "viewedAt": "2026-07-13T01:00:00.000Z",
        "processingStatus": "SUCCESS",
        "aiSummary": "실험 설계와 가설 검증의 중요성을 설명하는 글입니다.",
        "tags": [
            {
                "tagId": 7,
                "name": "디자인",
                "sourceType": "ai",
                "sortOrder": 1
            }
        ],
        "memo": "다음 회의 전에 다시 보기",
        "relatedLinks": [
            {
                "linkId": 41,
                "title": "Figma Variables 정리",
                "thumbnailUrl": null
            }
        ]
    }
}
```

- `title`은 최종 표시 제목이며, 제목이 없으면 `null`이다. 제목 선택 규칙은 [사용자 지정 제목 정책](../policy/link.md#6-사용자-지정-제목-정책)을 따른다.
- `customTitle`은 사용자 지정 제목이며, 설정하지 않았거나 해제했으면 `null`이다.
- `collectedTitle`은 링크에서 수집한 제목(`links.title`)이며, 수집 전이거나 수집하지 못했으면 `null`이다. 상세 응답에만 포함한다.
- 앱은 제목 입력칸을 비웠을 때 `collectedTitle`을 흐린 글씨로 보여 주고, `processingStatus`가 `PENDING`일 때 `collectedTitle`이 `null`인지로 제목 수집 전후를 판단한다. 제목이 없는 페이지는 수집한 뒤에도 `null`이므로 이 값만으로 수집 완료를 확정할 수는 없다.

### 비동기 처리 중 응답

`processingStatus`는 `aiSummaryStatus`를 반환하며 `PENDING`, `SUCCESS`, `FAILED` 중 하나다. 요약에 필요한 크롤링 또는 AI 요약이 오류나 타임아웃으로 실패하면 `FAILED`가 된다. 재시도 중에도 `FAILED`를 유지하며 요약 저장에 성공하면 `SUCCESS`로 바뀐다. 태그나 임베딩만 실패하거나 이미지 다운로드나 색상 추출이 실패한 경우에는 성공한 요약 상태를 변경하지 않는다.

DB의 `ai_summary_status`에는 개발자 검토용 `NEEDS_REVIEW` 값이 추가로 존재하지만, 내부 운영 상태이므로 API에서는 `SUCCESS`로 변환해 내려준다. 클라이언트는 이 값을 볼 수 없다.

```json
{
    "processingStatus": "PENDING",
    "aiSummary": null,
    "tags": [],
    "relatedLinks": []
}
```

- 처리 중에는 `aiSummary=null`일 수 있다.
- 대표 이미지 URL은 `metadata.images[0].url`에, 추출한 대표 색상은 `metadata.images[0].dominantColor`에 저장한다. 색상 추출이 실패하면 이미지 URL만 보존한다.
- `tags`, `relatedLinks`는 현재 저장된 결과가 없으면 `[]`로 반환한다.
- 관련 링크 후보 조회가 실패해도 상세 조회는 성공하며 `relatedLinks: []`로 반환한다.
- 일부 분석 단계가 실패해도 성공한 단계의 `aiSummary`, `tags`는 부분 결과로 반환될 수 있다.
- 폴더가 없으면 `folder=null`, 발행일을 수집하지 못하면 `publishedAt=null`이다.

## 링크 수정

```http
PATCH /links/{linkId}
```

사용자 지정 제목, 폴더, 메모, 리마인더, 즐겨찾기 중 전달된 필드만 변경한다.

**Request Body**

```json
{
    "customTitle": "다시 읽을 개발 가이드",
    "folderId": 3,
    "memo": "나중에 다시 보기",
    "isFavorite": true
}
```

- `customTitle`을 생략하면 기존 값을 유지하고, `null`로 보내면 사용자 지정 제목을 해제한다.
- `folderId=null`은 미분류로 이동한다는 의미다.

**Response `200`**

```json
{
    "success": true,
    "data": {
        "linkId": 42,
        "folderId": 3,
        "title": "다시 읽을 개발 가이드",
        "customTitle": "다시 읽을 개발 가이드",
        "memo": "나중에 다시 보기",
        "isFavorite": true,
        "updatedAt": "2026-07-13T00:00:00.000Z"
    }
}
```

## 링크 일괄 폴더 이동

```http
PATCH /links/folder
```

선택 출처와 관계없이 사용자가 소유한 활성 링크를 한 사용자 폴더 또는 미분류로 이동한다.

**Request Body**

```json
{
    "linkIds": [42, 43, 44],
    "folderId": 7
}
```

`folderId=null`이면 미분류로 이동한다. 전체, 즐겨찾기, 최근 삭제는 실제 폴더가 아니므로 목적지로 지정할 수 없다.

- `linkIds`는 필수이며 1개 이상 100개 이하의 양의 정수 ID 배열이어야 한다.
- 중복된 `linkIds`는 서버에서 제거하고 한 번만 처리한다.
- `folderId`는 필수이며 양의 정수 또는 `null`이어야 한다.
- 빈 `linkIds`, 100개 초과, 양수가 아닌 ID, 누락된 `folderId`는 `400 Bad Request`로 처리한다.

**Response `200`**

```json
{
    "success": true,
    "data": {
        "requestedCount": 3,
        "movedCount": 2,
        "unchangedCount": 1,
        "folderId": 7
    }
}
```

- `requestedCount`: 중복 제거 후 요청된 링크 수
- `movedCount`: 목적지 폴더가 달라 실제로 이동한 링크 수
- `unchangedCount`: 이미 목적지에 있어 변경하지 않은 링크 수
- 같은 목적지인 링크는 `updatedAt`을 변경하지 않는다.
- 링크 하나라도 없거나, 삭제됐거나, 다른 사용자 소유이면 `404`로 전체 요청을 실패시킨다.
- 목적지 폴더가 없거나 다른 사용자 소유여도 `404`로 전체 요청을 실패시킨다.
- 검증과 이동은 하나의 DB transaction으로 실행하며 부분 성공하지 않는다.

## 링크 삭제

```http
DELETE /links/{linkId}
```

**Response `204`** No Content

링크를 최근 삭제로 이동한다. 이미 삭제한 링크, 다른 사용자의 링크, 존재하지 않는 링크에는 `404`(`930001`)를 반환한다. 다시 삭제해도 [복구 기한](../policy/delete.md)은 연장되지 않는다.

## 링크 복구

```http
POST /links/{linkId}/restore
```

삭제 후 30일(720시간)이 지나기 전에 요청하면 미분류(`folderId=null`)로 복구한다.

- 기한이 지났거나 다른 사용자 소유이거나 존재하지 않는 링크는 `404`(`930001`)를 반환한다.
- 이미 활성 상태인 링크는 `409`(`930002`)를 반환한다.
- 같은 사용자가 동일한 URL(정규화 기준)을 다시 저장한 경우 `409`(`930003`)를 반환한다. 두 링크 모두 변경하지 않으며 `error.linkId`는 현재 활성 링크의 ID다.

**Response `201`**

```json
{
    "success": true,
    "data": {
        "linkId": 42,
        "folderId": null,
        "restoredAt": "2026-07-13T00:00:00.000Z"
    }
}
```

## 링크 조회 기록

```http
POST /links/{linkId}/view
```

상세 화면을 5초 이상 본 시점에 프론트가 한 번 호출한다. 상세 조회 GET 요청 자체는 조회 시각과 조회수를 변경하지 않는다. 서버는 마지막 조회 시각을 `viewedAt`으로 기록하고, 링크에 폴더가 있으면 해당 폴더의 `viewCount`를 1 증가시킨다. Request Body는 없다.

**Response `204`** No Content
