# API 명세서 — 사용자 (User)

> [API 명세 인덱스](./api-spec.md) · [공통 응답](./common.md)

이 문서의 API는 모두 JWT 인증이 필요하며 사용자 ID는 토큰에서 얻는다.

기기별 푸시 토큰 등록·갱신과 로그아웃 시 삭제는 [푸시 토큰 API](./push-token.md)를 참고한다.

리마인드 이메일·푸시 수신 여부 조회·변경은 [알림 수신 설정 API](./notification-setting.md)를 참고한다.

## 내 정보 조회

```http
GET /users/me
Authorization: Bearer <accessToken>
```

**Response `200`**

```json
{
    "success": true,
    "data": {
        "userId": 1,
        "email": "user@example.com",
        "provider": "google",
        "createdAt": "2026-07-13T00:00:00.000Z",
        "appTutorialFinishedAt": null
    }
}
```

설정 화면에서 이메일 등 회원 정보를 조회한다. 응답에는 UTM을 포함하지 않는다.

`appTutorialFinishedAt`은 앱 튜토리얼을 끝내거나 건너뛴 시각이다. `null`이면 아직 보지 않은 사용자다. 이 필드가 생기기 전에 가입한 회원은 마이그레이션(`0021`)에서 가입 시각으로 채워 두었으므로 튜토리얼 대상이 아니다.

**오류**: `401` 인증 실패, `404 / 960001` 존재하지 않거나 탈퇴한 계정.

## 앱 튜토리얼 완료 기록

```http
PUT /users/me/app-tutorial
Authorization: Bearer <accessToken>
```

튜토리얼을 끝냈거나 건너뛰었을 때 부른다. 본문은 없다. 기기가 아니라 서버에 남기므로 앱을 지웠다 깔거나 다른 기기에서 열어도 다시 뜨지 않는다. 여러 번 불러도 처음 기록한 시각을 그대로 돌려준다.

**Response `200`**

```json
{
    "success": true,
    "data": {
        "appTutorialFinishedAt": "2026-12-03T09:41:00.000Z"
    }
}
```

**오류**: `401` 인증 실패, `404 / 960001` 존재하지 않거나 탈퇴한 계정.

## 마케팅 접점 조회

```http
GET /users/me/attribution
Authorization: Bearer <accessToken>
```

분석 초기화·회원 확인 시 호출한다. 소셜 계정 정보 조회나 접점 동기화 없이 계정에 저장된 값을 반환한다.

**Response `200`**

```json
{
    "success": true,
    "data": {
        "userId": 1,
        "utm": null
    }
}
```

`data`는 PATCH 응답과 동일한 `{ userId, utm }` 계약이다.

**오류**: `401` 인증 실패, `404 / 960001` 존재하지 않거나 탈퇴한 계정.

`utm`은 계정에 저장된 최근 접점만 담은 아래 `MarketingTouch` 객체다. 저장된 접점이 없으면 `null`을 반환하며 최초 접점은 응답에 포함하지 않는다.

## 마케팅 접점 동기화

```http
PATCH /users/me/attribution
Authorization: Bearer <accessToken>
Content-Type: application/json
```

비로그인 중 보관한 접점은 로그인 성공 후, 로그인 상태의 새 접점은 수집 직후 동기화한다. UTM 없는 직접 방문에서는 호출하지 않는다.

**Request — `MarketingTouch`**

```json
{
    "touch_id": "a622a8bf-bc12-4782-bd84-c89b01389d5c",
    "captured_at": "2026-10-15T09:00:00.000Z",
    "utm_source": "instagram",
    "utm_medium": "sns_post",
    "utm_campaign": "2026_10_14_friends",
    "utm_content": null,
    "utm_term": null
}
```

| 필드          | 검증                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------- |
| `touch_id`    | 필수. 앞뒤 공백 제거 후 1~128자                                                          |
| `captured_at` | 필수. UTC ISO 8601 시각(`Z`), 밀리초 형식으로 정규화. 서버보다 최대 5분 앞선 값까지 허용 |
| UTM 다섯 필드 | 문자열 또는 `null`. 앞뒤 공백 제거 후 최대 512자. 생략·빈 문자열은 `null`, 대소문자 유지 |

다섯 UTM 중 하나 이상이 필요하며 본문에는 위 필드만 허용한다. 재전송 시 `touch_id`·`captured_at`을 유지한다. 과거 접점은 기간 제한 없이 받는다.

**Response `200`** — 공통 응답의 `data`:

| 필드     | 타입·동작                                                   |
| -------- | ----------------------------------------------------------- |
| `userId` | 회원 ID, number                                             |
| `utm`    | `MarketingTouch \| null`. 동기화 후 계정에 저장된 최근 접점 |

첫 유효 접점은 DB의 최초·최근 접점 양쪽에 저장한다. 이후 최초 접점은 보존하고, 더 최근 `captured_at`의 접점으로만 최근 접점 전체를 교체한다. `GET /users/me/attribution`과 `PATCH /users/me/attribution`은 최근 접점만 `utm`으로 반환한다.

동일·과거 시각의 요청에는 저장된 최근 접점을 반환한다. 생략한 UTM을 과거 값으로 보충하지 않으며 접점이 바뀔 때만 `updated_at`을 갱신한다.

**오류**: `400 / 910001` 잘못된 접점, `401` 인증 실패, `404 / 960001` 존재하지 않거나 탈퇴한 계정.

## 이벤트에서 사용

프론트의 공통 수집 코드가 조회·동기화 응답의 `userId`를 문자열 `user_id`로 사용한다. API의 `utm`은 `touch_id`·`captured_at`을 포함한 일곱 필드이며 클라이언트 내부 접점으로 보관한다. 이벤트 직렬화 시에는 `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`만 선택해 최상위 `utm`에 넣는다. `touch_id`·`captured_at`은 접점 식별·서버 동기화용이며 이벤트나 `custom_data`로 전송하지 않는다.

최근 마케팅 접점 정책을 적용하며 `model`·`scope`는 이벤트에 추가하지 않는다. 계정 접점과 새 로컬 접점이 모두 없으면 `utm=null`이다. 계정 API는 현재 접점을 반환하고 이벤트에는 해당 행동에 적용한 캠페인 값의 스냅샷을 보관한다.

로컬·계정 접점의 출처는 수집기 내부 상태로 유지하며 `user_id`로 추론하지 않는다. 동기화 대기 중에는 더 최근인 로컬 접점을 보존하고, 성공 후에는 요청값 대신 서버 응답의 `utm`을 적용한다. 큐에 이미 들어간 이벤트의 UTM은 바꾸지 않는다. 각 클릭·노출·성공 이벤트마다 계정 API를 호출하지 않는다.

이벤트별 속성은 `custom_data`에 정의하며 사용자·UTM이나 수집 내부 상태를 자동 주입하지 않는다. 전체 필드와 사용자 연결 흐름은 [공통 이벤트 계약](../infrastructure/analytics-event-design.md)을 참고한다.

## 적용 순서

`0014_user_marketing_attribution.sql`로 nullable 컬럼 추가 → 서버 API 배포 → 클라이언트 계정 동기화 활성화. 기존 계정은 접점 없이 시작하며 백필하지 않는다.
