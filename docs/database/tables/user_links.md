# user_links

사용자가 저장한 링크의 URL, 수집 메타데이터, AI 요약, 사용자별 상태를 함께 저장하는 테이블이다. 같은 URL을 여러 사용자가 저장해도 사용자 저장 링크 행은 독립적으로 생성한다.

## ERD

```mermaid
erDiagram
  USER_LINKS {
    bigint id PK
    bigint user_id
    bigint folder_id
    text original_url
    text normalized_url
    text final_url
    varchar domain
    varchar custom_title
    varchar title
    jsonb metadata
    text ai_summary
    varchar ai_summary_status
    text memo
    timestamptz reminder_at
    uuid reminder_occurrence_id
    boolean is_favorite
    timestamptz viewed_at
    timestamptz deleted_at
    timestamptz created_at
    timestamptz updated_at
  }
```

## 필드

| 필드              | 타입        | 필수 | 설명                                                                                                          |
| ----------------- | ----------- | ---- | ------------------------------------------------------------------------------------------------------------- |
| id                | bigint      | Y    | 사용자 저장 링크 식별자                                                                                       |
| user_id           | bigint      | Y    | 링크를 저장한 회원 ID                                                                                         |
| folder_id         | bigint      | N    | 저장된 커스텀 폴더 ID. `NULL`이면 미분류                                                                      |
| original_url      | text        | Y    | 사용자가 저장을 요청한 원본 URL                                                                               |
| normalized_url    | text        | Y    | 사용자별 중복 저장 판단 키. `original_url`을 정규화(호스트 소문자, fragment·추적 파라미터·끝 슬래시 제거)      |
| final_url         | text        | N    | redirect 이후 최종 도착 URL. 추적 실패 시 `NULL` 가능                                                         |
| domain            | varchar     | N    | 출처 표시와 검색에 사용하는 도메인. `final_url` 우선, 없으면 `original_url` 기준                              |
| title             | varchar     | N    | 수집된 제목. 수집 실패 시 `NULL` 가능                                                                         |
| custom_title | varchar(512) | N | 사용자 지정 제목. 표시 제목은 `custom_title ?? title`, 재수집은 이 값을 변경하지 않음 |
| metadata          | jsonb       | N    | Open Graph, favicon, description, 이미지 정보, 색상 등 확장 메타데이터. 최상위에 `version` 포함               |
| ai_summary        | text        | N    | AI 요약 결과                                                                                                  |
| ai_summary_status | varchar     | Y    | 비동기 분석 대표 상태. 요약, 태그, 임베딩이 모두 성공해야 `SUCCESS`, AI가 검토 대상으로 판정하면 `NEEDS_REVIEW` |
| memo              | text        | N    | 사용자 메모. 최대 500자                                                                                       |
| reminder_at       | timestamptz | N    | 리마인드를 받을 절대 시각. `NULL`이면 리마인드를 설정하지 않음                                                |
| reminder_occurrence_id | uuid | N | 이메일·푸시 발송 이력이 공유하는 리마인드 회차 식별자 |
| is_favorite       | boolean     | Y    | 즐겨찾기 여부. 기본값은 `false`                                                                               |
| viewed_at         | timestamptz | N    | 링크 상세 화면을 마지막으로 조회한 시각. 조회 전에는 `NULL`                                                   |
| deleted_at        | timestamptz | N    | 최근 삭제된 항목으로 이동한 일시                                                                              |
| created_at        | timestamptz | Y    | 링크 저장 일시이자 레코드 생성 일시                                                                           |
| updated_at        | timestamptz | Y    | 레코드 수정 일시                                                                                              |

## 제약

- 동일 URL 중복 저장 방지는 사용자 단위로 처리한다.
- 활성 링크는 `user_id + normalized_url` 기준으로 중복 저장을 막는다.
- `id + user_id` 유니크 제약을 둔다. `tags`의 `(link_id, user_id)` 복합 FK가 참조하는 대상으로, 태그·링크의 소유자 정합성을 보장하기 위함이다.
- `normalized_url`은 `original_url`을 정규화해 저장한다. 규칙은 [링크 저장 정책](../../policy/link.md)의 중복 URL 정책을 따르며, 규칙이 바뀌면 `bun run db:backfill:normalized-urls`로 기존 키를 다시 계산한다. redirect 기반 `final_url` 정규화는 아직 구현하지 않았다.
- 폴더 미선택 상태와 복원 후 미분류 상태는 `folder_id IS NULL`로 표현한다.
- 링크 저장 최신순 정렬은 `created_at`을 기준으로 한다.
- 즐겨찾기 설정·해제는 `is_favorite`을 갱신한다.
- 리마인드 시각은 타임존이 포함된 ISO 8601 미래 시각으로 받아 `reminder_at`에 저장하며, `NULL`로 설정하면 해제한다.
- 상세 화면을 5초 이상 본 뒤 `POST /links/{linkId}/view`를 호출하면 `viewed_at`을 서버 현재 시각으로 갱신한다.
- 링크별 조회 횟수나 이력은 저장하지 않고, 폴더별 누적 조회수는 `folders.view_count`에 저장한다.
- 기본 목록과 검색은 `deleted_at IS NULL`인 활성 링크를, 최근 삭제 목록과 검색은 `deleted_at > statement_timestamp() - interval '720 hours'`인 링크를 조회한다.
- 복구 시 `deleted_at`과 `folder_id`를 `NULL`로 되돌린다.
- [만료 배치](../../deploy/daily-batch.md)는 예약 시각 기준으로 삭제 후 720시간이 지난 행을 삭제하고 [link_deletion_logs](./link_deletion_logs.md)에 기록한다.
- `ai_summary_status`는 목록/상세 화면에서 사용하는 사용자 저장 링크 단위 대표 상태다.
- `NEEDS_REVIEW`는 요약, 태그 생성은 성공했지만 AI가 링크 내용의 이상(로그인, 오류 페이지, URL 불일치, 유해, 스팸 의심, 내용 부족)을 감지한 상태다. 개발자만 확인하며 재시도 대상이 아니다. 사유는 같은 링크의 `ai_metrics.generated_result.reviewReason`에서 조회한다.
- AI 요약·태그 LLM 호출의 모델, 프롬프트, 토큰, TTLB, 에러, 생성 결과는 `ai_metrics`에 저장한다.
- `ai_metrics.status`는 개별 LLM 호출 결과이며, `links.ai_summary_status`는 링크 분석 전체 상태다.
- `metadata`는 확장 정보 보관용이며, 목록/검색/정렬에 자주 쓰는 값은 별도 컬럼으로 둔다.
- 이미지 URL, 이미지 후보 목록, 이미지 색상 정보는 별도 컬럼 없이 `metadata`에 저장한다.
- `metadata.version`은 JSON 구조 버전이며, 구조가 바뀌면 애플리케이션의 버전별 처리기가 해석한다.

## metadata 구조

`metadata`는 최상위에 `version`을 포함한다. 버전별 JSON 구조는 달라질 수 있으며, 애플리케이션은 `version`에 맞는 처리기로 파싱한다.

```json
{
    "version": 1,
    "description": "페이지 설명",
    "faviconUrl": "https://example.com/favicon.ico",
    "images": [
        {
            "url": "https://example.com/og.png",
            "source": "og:image",
            "width": 1200,
            "height": 630,
            "dominantColor": "#1F2937"
        }
    ]
}
```

- `version`: `metadata` JSON 구조 버전.
- `description`: 수집된 페이지 설명.
- `faviconUrl`: 수집된 favicon URL.
- `images`: 수집된 이미지 후보 목록.
- `images[].source`: 이미지 출처. 예: `og:image`, `twitter:image`.
- `images[].dominantColor`: 이미지 대표 색상.
- 링크 분석은 `og:image` → `twitter:image` 순으로 대표 이미지 하나를 선택해 `images[0]`에 저장한다.
- 색상 추출에 실패하면 `url`과 `source`는 보존하고 `dominantColor`만 생략한다. 이 실패는 `ai_summary_status`를 `FAILED`로 변경하지 않는다.

## 인덱스 설계

```sql
ALTER TABLE user_links
  ADD CONSTRAINT user_links_id_user_id_unique UNIQUE (id, user_id);

CREATE UNIQUE INDEX user_links_user_id_normalized_url_active_idx
  ON user_links (user_id, normalized_url)
  WHERE deleted_at IS NULL;

CREATE INDEX user_links_user_id_created_at_idx
  ON user_links (user_id, created_at DESC);

CREATE INDEX user_links_user_id_folder_id_created_at_idx
  ON user_links (user_id, folder_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX user_links_user_id_deleted_at_idx
  ON user_links (user_id, deleted_at);

CREATE INDEX user_links_deleted_at_idx
  ON user_links (deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE INDEX links_reminder_at_active_idx
  ON links (reminder_at)
  WHERE deleted_at IS NULL AND reminder_at IS NOT NULL;
```

- `id + user_id` (유니크 제약): `tags`의 `(link_id, user_id)` 복합 FK 참조 대상. 태그·링크 소유자 정합성 보장용.
- `user_id + normalized_url`: 사용자별 활성 링크 중복 저장 방지.
- `user_id + created_at`: 내 링크 목록 최신순 조회용.
- `user_id + folder_id + created_at`: 폴더별 링크 목록 조회용.
- `user_id + deleted_at`: 사용자별 최근 삭제된 항목 조회용.
- `deleted_at`: 전체 영구 삭제 배치 대상 조회용.
- `reminder_at`: 삭제되지 않은 링크 중 발송 시각이 지난 리마인드 조회용.

## 향후 확장

- 사용자가 AI 요약을 직접 수정할 수 있게 되면 원본 AI 요약과 사용자 수정 요약을 분리할지 결정한다.
