# API 구현 현황

API 명세, Swagger, controller endpoint, 실제 비즈니스 로직의 진행 상태를 분리해서 관리한다.

| 기호 | 의미                                            |
| ---- | ----------------------------------------------- |
| O    | 현재 계약대로 동작함                            |
| △    | 껍데기 또는 일부 로직만 있으며 TODO가 남아 있음 |
| X    | 아직 없음                                       |

## 인증

| API                 | 명세 | Swagger | Endpoint | 로직 | 남은 작업                        |
| ------------------- | :--: | :-----: | :------: | :--: | -------------------------------- |
| `POST /auth/social` |  O   |    O    |    O     |  △   | Google 동작, Kakao provider TODO |

## 링크

| API                                   | 명세 | Swagger | Endpoint | 로직 | 남은 작업                                                     |
| ------------------------------------- | :--: | :-----: | :------: | :--: | ------------------------------------------------------------- |
| `GET /links`                          |  O   |    O    |    O     |  △   | 대표 태그 선정·조회 TODO                                      |
| `GET /links/preview`                  |  O   |    X    |    X     |  X   | URL 메타데이터 미리보기 구현                                  |
| `POST /links`                         |  O   |    O    |    O     |  O   | 큐·재시도 정책은 후속 적용                                    |
| `GET /links/{linkId}`                 |  O   |    O    |    O     |  △   | 발행일 수집 TODO                                              |
| `PATCH /links/{linkId}`               |  O   |    O    |    O     |  O   | -                                                             |
| `PATCH /links/folder`                 |  O   |    O    |    O     |  O   | 1~100개 양의 정수 ID, 중복 제거, transaction 기반 일괄 이동   |
| `DELETE /links/{linkId}`              |  O   |    O    |    O     |  O   | -                                                             |
| `POST /links/{linkId}/restore`        |  O   |    O    |    O     |  O   | -                                                             |
| `POST /links/{linkId}/view`           |  O   |    O    |    O     |  O   | -                                                             |
| `POST /links/{linkId}/tags`           |  O   |    O    |    O     |  △   | 현재 501, 소유권·정규화·중복 검사·DB 저장 TODO                |
| `DELETE /links/{linkId}/tags/{tagId}` |  O   |    O    |    O     |  △   | 현재 501, 링크·태그 소유권 확인·DB 삭제 TODO                  |

제거한 API:

- `GET /links/search` → `GET /links?q={keyword}`로 통합
- `GET /folders/{folderId}/links` → `GET /links?folderId={folderId}`로 통합

## 폴더

| API                          | 명세 | Swagger | Endpoint | 로직 | 남은 작업                                 |
| ---------------------------- | :--: | :-----: | :------: | :--: | ----------------------------------------- |
| `GET /folders`               |  O   |    O    |    O     |  △   | 즐겨찾기 카운트, `lastSavedAt`, 정렬 연결 |
| `POST /folders`              |  O   |    O    |    O     |  O   | -                                         |
| `PATCH /folders/{folderId}`  |  O   |    O    |    O     |  O   | -                                         |
| `DELETE /folders/{folderId}` |  O   |    O    |    O     |  O   | -                                         |
| `GET /shared-folders/{shareToken}/save-status` | O | O | O | O | - |
| `POST /shared-folders/{shareToken}/save` | O | O | O | O | - |

## 추천

| API                    | 명세 | Swagger | Endpoint | 로직 | 남은 작업 |
| ---------------------- | :--: | :-----: | :------: | :--: | --------- |
| `GET /recommendations` |  O   |    O    |    O     |  O   | -         |

## 푸시 토큰

| API | 명세 | Swagger | Endpoint | 로직 | 남은 작업 |
| --- | :--: | :-----: | :------: | :--: | --- |
| `PUT /users/me/push-tokens` | O | O | O | O | - |

## 알림 수신 설정

| API | 명세 | Swagger | Endpoint | 로직 | 남은 작업 |
| --- | :--: | :-----: | :------: | :--: | --- |
| `GET /users/me/notification-settings` | O | O | O | O | - |
| `PATCH /users/me/notification-settings` | O | O | O | O | 푸시 설정은 푸시 발송(#153) 연결 후 적용 |

## 화면 단위 후속 작업

| 화면 기능                    | 상태 | 남은 작업                                      |
| ---------------------------- | :--: | ---------------------------------------------- |
| 홈 최근 저장 링크            |  △   | `GET /links` 정렬·limit 실제 적용              |
| 홈 자주 저장한 키워드        |  O   | `GET /recommendations`, `data=null`이면 미노출 |
| 홈 최근 저장 폴더            |  △   | `lastSavedAt` 집계 및 정렬 연결                |
| 보관함 링크 상태·사용자 폴더 |  △   | 즐겨찾기 카운트와 폴더 정렬 연결               |
| 링크 상세                    |  △   | 발행일 수집 TODO                               |
| 검색 결과                    |  O   | -                                              |
| 검색 기본 화면 최근 본 링크  |  △   | `viewedAt` 기준 정렬·페이지네이션 연결 필요    |
| 최근 검색어                  |  X   | 로컬 또는 서버 저장 정책 결정 필요             |
