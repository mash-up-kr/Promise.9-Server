# API 명세서 — 폴더 (Folder)

> [API 명세 인덱스](./api-spec.md) · [공통 응답과 페이지네이션](./common.md) · [링크 목록](./link.md#링크-목록-조회)

## 용어 구분

- 사용자 폴더: 사용자가 생성한 실제 `folders` row다. `folderId`가 있으며 생성·수정·삭제할 수 있다.
- 전체·미분류·즐겨찾기·최근 삭제: 화면에서는 폴더처럼 표시되지만 실제 `folders` row가 아닌 링크 목록 조회 조건이다. `folderId`가 없으며 폴더 CRUD 대상이 아니다.
- `systemFolders.recentlyDeleted.linkCount`는 [최근 삭제 목록](./link.md#링크-목록-조회)과 같은 기준으로 삭제 후 720시간이 지나지 않은 링크만 센다.

## 폴더 목록 및 링크 상태별 카운트 조회

```http
GET /folders
```

전체·미분류·즐겨찾기·최근 삭제 링크 수와 사용자 폴더 목록을 반환한다. 응답의 `systemFolders`는 실제 폴더 목록이 아니라 `GET /links` 조회 조건별 통계이고, `folders`만 실제 사용자 폴더 목록이다.

| Query         | 타입    | 기본값  | 설명                                                                           |
| ------------- | ------- | ------- | ------------------------------------------------------------------------------ |
| `lastSavedAt` | boolean | `false` | `true`면 마지막 저장 시각(`lastSavedAt`) 최신순 정렬. 홈 화면 최근 저장 폴더용 |
| `limit`       | number  | -       | 선택적 결과 개수 제한. 생략하면 전체 반환, 최대 `30`                           |

폴더는 사용자가 편집한 순서(`PUT /folders/order`)대로 반환한다. 순서를 편집한 적이 없으면 생성순이다. 별도의 정렬 기준(`sortBy`/`order`) 파라미터는 없으며, 정의되지 않은 query를 넘기면 `400`으로 거부한다.

홈 화면의 최근 저장 폴더 3개는 다음과 같이 요청한다.

```http
GET /folders?lastSavedAt=true&limit=3
```

`lastSavedAt=true`면 `lastSavedAt`(해당 폴더에 마지막으로 링크가 저장된 시각, 폴더 수정 시각이 아님) 최신순으로 정렬하며, 저장 이력이 없는 폴더는 항상 뒤로 간다. `viewCount`는 폴더 내 링크를 5초 이상 조회한 누적 횟수다.

폴더 목록에는 cursor 페이지네이션을 적용하지 않는다. 따라서 응답에 `pagination`과 `totalCount`가 없으며, `limit`은 다음 페이지 조회를 위한 값이 아니라 홈 화면처럼 필요한 개수만 제한하는 용도다.

**Response `200`**

```json
{
    "success": true,
    "data": {
        "systemFolders": {
            "all": { "linkCount": 42 },
            "uncategorized": { "linkCount": 5 },
            "favorite": { "linkCount": 7 },
            "recentlyDeleted": { "linkCount": 3 }
        },
        "folders": [
            {
                "folderId": 3,
                "folderName": "디자인",
                "linkCount": 12,
                "viewCount": 24,
                "lastSavedAt": "2026-07-13T00:00:00.000Z",
                "isShared": true,
                "sharedAt": "2026-11-06T00:00:00.000Z"
            }
        ]
    }
}
```

`isShared`는 지금 공유 중인지, `sharedAt`은 공유를 처음 켠 시각(공유 중이 아니면 `null`)이다. 보관함 목록의 공유 아이콘용이며, 공유 토큰은 목록에 싣지 않는다. 링크를 다시 복사할 때는 `GET /folders/{folderId}`의 `shareToken`을 쓴다.

전체·미분류·즐겨찾기·최근 삭제 항목을 선택하면 별도의 폴더 상세 API가 아니라 다음 링크 목록 요청으로 이동한다.

| 화면의 링크 목록 항목 | 링크 목록 요청               |
| --------------------- | ---------------------------- |
| 전체                  | `GET /links`                 |
| 미분류                | `GET /links?unassigned=true` |
| 즐겨찾기              | `GET /links?favorite=true`   |
| 최근 삭제된 링크      | `GET /links?deleted=true`    |

## 폴더 생성

```http
POST /folders
```

사용자가 소유할 실제 폴더 row를 생성한다. 전체·미분류·즐겨찾기·최근 삭제 링크 목록 항목을 생성하는 API가 아니다.

같은 이름의 폴더를 여러 개 만들 수 있다. 폴더는 사용자당 30개까지이며, 이미 30개면 `409`(`920005`)로 거부한다. 같은 사용자가 동시에 만들어도 한도를 넘지 않는다.

**Request Body**

```json
{
    "folderName": "개발"
}
```

**Response `201`**

```json
{
    "success": true,
    "data": {
        "folderId": 3,
        "folderName": "개발",
        "createdAt": "2026-07-13T00:00:00.000Z"
    }
}
```

## 폴더 수정

```http
PATCH /folders/{folderId}
```

사용자가 생성한 실제 폴더 row를 수정한다. 다른 폴더와 이름이 같아도 된다. 현재 지원하는 수정 필드는 `folderName`뿐이다. 전체·미분류·즐겨찾기·최근 삭제 링크 목록 항목은 `folderId`가 없으므로 이 API의 대상이 아니다.

**Request Body**

```json
{
    "folderName": "읽을거리"
}
```

**Response `200`**

```json
{
    "success": true,
    "data": {
        "folderId": 3,
        "folderName": "읽을거리",
        "updatedAt": "2026-07-13T00:00:00.000Z"
    }
}
```

## 폴더 순서 편집

```http
PUT /folders/order
```

사용자가 편집한 폴더 순서를 저장한다. 원하는 최종 순서대로 나열한 `folderIds` 전체 배열을 받아 그 순서대로 확정한다. `folderIds`는 사용자의 현재 폴더 **전체**(중복 없이)와 정확히 일치해야 하며, 누락·미소유·중복 id가 있으면 `400`으로 거부한다. 저장된 순서는 `GET /folders`의 `folders` 정렬에 반영된다.

**Request Body**

```json
{
    "folderIds": [4, 2, 3, 1]
}
```

**Response `204`** No Content

## 폴더 삭제

```http
DELETE /folders/{folderId}
```

사용자가 생성한 실제 폴더 row만 삭제할 수 있다. 전체·미분류·즐겨찾기·최근 삭제 링크 목록 항목은 삭제할 폴더 row가 아니므로 이 API의 대상이 아니다.

**Response `204`** No Content

폴더에 포함된 활성 링크는 최근 삭제로 이동하며, 삭제 시각부터 30일 동안 조회·복구할 수 있다. 복구하면 미분류로 이동한다. 이미 삭제된 링크의 삭제 시각과 복구 기한은 유지한다.

## 폴더 공유 켜기

```http
PUT /folders/{folderId}/share
```

본인 폴더의 공유를 켜고 공유 토큰을 돌려준다. 이미 공유 중이면 원래 토큰을 그대로 돌려줘 링크가 바뀌지 않는다. `GET /folders/{folderId}` 응답에도 `shareToken`, `sharedAt`이 들어 있어 공유 링크를 다시 복사할 수 있다.

**Response `200`**

```json
{
    "data": {
        "shareToken": "Zm9sZGVyLXNoYXJlLXRva2VuLWV4YW1wbGU",
        "sharedAt": "2026-11-06T00:00:00.000Z"
    }
}
```

## 폴더 공유 끄기

```http
DELETE /folders/{folderId}/share
```

토큰을 지워서 예전 공유 링크를 바로 막는다. 다시 켜면 새 토큰이 만들어진다.

**Response `204`** No Content

## 공유 폴더 읽기

```http
GET /shared-folders/{shareToken}?cursor=&limit=
```

로그인 없이 열린다. 공유 토큰으로 폴더 이름과 그 폴더의 활성 링크를 저장 최신순으로 돌려준다. 읽기만 되며 메모, 알림 시각, AI 요약은 포함하지 않는다. 없거나 꺼진 토큰은 `404`(`920004`)다.

## 공유 폴더 저장 전 상태

```http
GET /shared-folders/{shareToken}/save-status
Authorization: Bearer <accessToken>
```

[폴더 저장하기]를 누르기 전에 어떤 안내를 띄울지 고르는 값이다. 저장 응답이 오기 전에 다이얼로그를 띄워야 하므로 따로 둔다.

**Response `200`**

```json
{
    "success": true,
    "data": {
        "isOwner": false,
        "folderId": null,
        "savedFolderId": null,
        "linkCount": 10,
        "duplicateLinkCount": 2,
        "folderLimitReached": false
    }
}
```

| 필드                 | 설명                                                                  |
| -------------------- | --------------------------------------------------------------------- |
| `isOwner`            | 공유한 본인이 자기 링크로 들어왔는지                                  |
| `folderId`           | 본인이면 원본 폴더 ID([내 폴더에서 보기]), 아니면 `null`              |
| `savedFolderId`      | 이미 저장한 복사본 폴더 ID("이미 저장한 폴더예요"), 없으면 `null`     |
| `linkCount`          | 공유 폴더의 링크 수(링크 0개면 앱이 버튼을 막는다)                    |
| `duplicateLinkCount` | 그중 이미 내 보관함에 저장한 링크 수("이미 저장된 링크가 N개 있어요") |
| `folderLimitReached` | 폴더가 이미 30개인지                                                  |

**오류**: `401` 인증 실패, `404 / 920004` 없거나 꺼진 토큰.

## 공유 폴더 저장

```http
POST /shared-folders/{shareToken}/save
Authorization: Bearer <accessToken>
```

공유 폴더를 내 보관함에 복사한다. 폴더 이름과 색, 링크의 URL, 제목(원래 제목과 공유한 사람이 바꾼 제목 모두), 썸네일과 색, AI 요약, AI 태그를 복사한다. 메모, 리마인드, 즐겨찾기, 사용자가 직접 단 태그는 공유한 사람의 개인 정보라 복사하지 않는다. 복사본은 원본과 따로 움직여 원본이 바뀌어도 그대로다.

**Request Body** (생략 가능)

```json
{
    "duplicateLinks": "skip"
}
```

`duplicateLinks`는 이미 저장한 링크 처리 방식이다. `skip`(기본값)은 원래 폴더에 그대로 두고, `move`는 새 폴더로 옮긴다. 링크는 폴더 하나에만 들어간다.

아래 순서로 확인하고 처음 맞는 곳에서 끝난다.

| 순서 | 경우               | 결과                                                                                                                                   |
| ---- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | 토큰이 없거나 꺼짐 | `404`(`920004`). 이미 만든 복사본은 그대로 둔다                                                                                        |
| 2    | 공유한 본인        | 저장하지 않고 원본 `folderId`, `isOwner: true`                                                                                         |
| 3    | 이미 저장한 폴더   | 새로 만들지 않고 기존 복사본 `folderId`, `alreadySaved: true`                                                                          |
| 4    | 폴더가 이미 30개   | 폴더 없이 링크만 미분류에 저장(`folderId: null`, `savedToUnclassified: true`). 이미 저장한 링크는 `duplicateLinks`와 상관없이 건너뛴다 |
| 5    | 그 밖              | 새 폴더를 만들고 링크를 복사한다                                                                                                       |

**Response `200`**

```json
{
    "success": true,
    "data": {
        "folderId": 123,
        "isOwner": false,
        "alreadySaved": false,
        "savedToUnclassified": false,
        "savedLinkCount": 8,
        "skippedLinkCount": 2,
        "movedLinkCount": 0
    }
}
```

- 같은 사용자의 연속 탭이나 재시도는 한 번만 처리된다. 나머지 요청은 3번(`alreadySaved: true`) 응답을 받는다. 판별은 복사본의 `source_folder_id`(원본 폴더 ID)와 사용자 ID다.
- 링크가 없는 폴더도 빈 복사본을 만든다.
- 링크 수와 상관없이 한 번에 모두 복사한다.
- 원본에서 분석이 끝난 링크는 요약과 태그를 그대로 쓰고, 분석 중이거나 실패한 링크만 복사본에서 다시 분석한다.
- 복사본을 지운 뒤 다시 저장하면 새 복사본을 만든다.

**오류**: `400 / 910001` 잘못된 `duplicateLinks`, `401` 인증 실패, `404 / 920004` 없거나 꺼진 토큰.

## 신고된 공유 내리기 (운영)

공유 페이지로 신고가 들어오면 운영자가 그 공유를 끈다. 관리 API는 따로 두지 않고 운영 DB에서 처리한다([운영 DB 접속](../database/operations.md#lightsail-운영-db-접속)).

```sql
-- 1. 신고된 공유 링크의 토큰으로 폴더를 찾는다
SELECT id, user_id, name, shared_at FROM folders WHERE share_token = '<토큰>';
-- 2. 공유를 끈다. 예전 링크는 바로 404(920004)가 된다
UPDATE folders SET share_token = NULL, shared_at = NULL, updated_at = now() WHERE id = <폴더 ID>;
```

공유를 꺼도 소유자의 폴더와 링크, 이미 다른 사람이 저장한 복사본은 남는다. 복사본까지 내려야 하면 `source_folder_id = <폴더 ID>`인 폴더를 찾아 함께 처리한다. 콘텐츠 삭제가 필요하면 해당 링크를 soft delete(`deleted_at = now()`)한다.

## 후속 정책 결정

| 항목             | 내용                                                |
| ---------------- | --------------------------------------------------- |
| 홈 폴더 미리보기 | 폴더별 `GET /links` 호출 또는 홈 전용 집계 API 여부 |
