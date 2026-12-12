# link_deletion_logs

만료 배치가 영구 삭제한 링크마다 한 행을 기록한다. 링크를 처음 저장한 시각과 사용자가 마지막으로 삭제한 시각을 보존한다.

## ERD

```mermaid
erDiagram
  LINK_DELETION_LOGS {
    bigint link_id PK
    bigint user_id
    timestamptz saved_at
    timestamptz deleted_at
  }
```

## 필드

| 필드 | 타입 | 원본 | 설명 |
| --- | --- | --- | --- |
| `link_id` | bigint | `links.id` | 저장한 링크의 ID. 기본 키 |
| `user_id` | bigint | `links.user_id` | 저장한 사용자 ID |
| `saved_at` | timestamptz | `links.created_at` | 최초 저장 시각 |
| `deleted_at` | timestamptz | `links.deleted_at` | 최근 삭제로 이동한 시각 |

네 필드는 모두 필수이며 외래 키는 없다. URL, 제목, 메모, 본문은 이 테이블에 기록하지 않는다.

## 저장 건수 집계

최근 삭제 상태의 링크는 영구 삭제 전까지 `links`에 남는다. 배치는 원본 삭제와 이력 저장을 한 SQL 문으로 처리한다. 아래 쿼리는 활성 링크, 최근 삭제 링크, 영구 삭제된 링크를 각각 한 번씩 센다.

```sql
SELECT (SELECT count(*) FROM links)
     + (SELECT count(*) FROM link_deletion_logs) AS total_saved_links;
```

한국 시간 기준 일별 저장 건수와 저장 사용자 수는 두 테이블의 저장 시각을 합쳐 계산한다.

```sql
WITH saves AS (
    SELECT user_id, created_at AS saved_at FROM links
    UNION ALL
    SELECT user_id, saved_at FROM link_deletion_logs
)
SELECT (saved_at AT TIME ZONE 'Asia/Seoul')::date AS saved_date,
       count(*) AS saved_links,
       count(DISTINCT user_id) AS saving_users
FROM saves
GROUP BY saved_date
ORDER BY saved_date;
```

한 링크에 [AI 호출 이력](./ai_metrics.md)이 여러 건 있을 수 있다. `link_id`와 `ai_metrics.user_link_id`를 조인해 저장 건수를 집계할 때는 링크 ID 기준으로 중복을 제거한다.
