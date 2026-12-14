# folders

사용자가 생성한 커스텀 폴더 테이블이다. 화면에서 폴더처럼 표시되는 `전체`, `미분류`, `즐겨찾기`, `최근 삭제`는 이 테이블의 행이 아니며 링크 조회 조건으로 표현한다. `최근 삭제`는 삭제된 폴더가 아니라 soft delete된 링크 목록이다.

## ERD

```mermaid
erDiagram
  USERS ||--o{ FOLDERS : creates
  FOLDERS ||--o{ USER_LINKS : contains

  USERS {
    bigint id PK
  }

  FOLDERS {
    bigint id PK
    bigint user_id FK
    varchar name
    integer sort_order
    varchar share_token
    timestamptz shared_at
    bigint source_folder_id
    integer view_count
    timestamptz created_at
    timestamptz updated_at
    timestamptz deleted_at
  }

  USER_LINKS {
    bigint id PK
    bigint folder_id FK
  }
```

## 필드

| 필드             | 타입        | 필수 | 설명                                                                                                    |
| ---------------- | ----------- | ---- | ------------------------------------------------------------------------------------------------------- |
| id               | bigint      | Y    | 폴더 식별자                                                                                             |
| user_id          | bigint      | Y    | 폴더를 생성한 회원 ID                                                                                   |
| name             | varchar     | Y    | 폴더명. 최대 255자 (`varchar(255)`)                                                                     |
| sort_order       | integer     | N    | 사용자별 폴더 노출 순서                                                                                 |
| share_token      | varchar     | N    | 공유 링크용 토큰(32자). 비어 있으면 공유 중이 아니며 전체에서 유일하다                                  |
| shared_at        | timestamptz | N    | 공유를 처음 켠 일시. 끄면 비운다                                                                        |
| source_folder_id | bigint      | N    | 공유 폴더를 저장해 만든 복사본이면 원본 폴더 ID. 원본이 지워져도 복사본은 남아야 해서 FK 는 걸지 않는다 |
| view_count       | integer     | Y    | 폴더 내 링크를 5초 이상 조회한 누적 횟수. 기본값 `0`                                                    |
| created_at       | timestamptz | Y    | 폴더 생성 일시                                                                                          |
| updated_at       | timestamptz | Y    | 폴더 수정 일시                                                                                          |
| deleted_at       | timestamptz | N    | 폴더 삭제 일시                                                                                          |

## 제약

- 사용자당 커스텀 폴더는 최대 30개까지 생성할 수 있다.
- 같은 이름의 폴더를 여러 개 둘 수 있다. 개수 한도는 생성 트랜잭션에서 회원 row 를 잠그고 센다.
- `user_id + source_folder_id`는 `source_folder_id`가 있을 때 유니크하다. 같은 공유 폴더를 두 번 저장하지 않게 한다.
- 폴더 삭제 시 포함된 활성 링크는 `deleted_at`을 기록해 최근 삭제로 이동한다. 이미 삭제된 링크의 삭제 시각은 유지한다.
- 폴더 삭제 시 연결된 링크의 `folder_id`는 `NULL`로 정리한다.
- 활성 상태인 소유 링크를 5초 이상 조회하면 해당 링크의 현재 폴더 `view_count`를 원자적으로 1 증가시킨다.
- 미분류 링크는 증가시킬 폴더가 없으므로 폴더 조회수에 반영하지 않는다.

## 인덱스 설계

```sql
CREATE INDEX folders_user_id_idx ON folders (user_id);

CREATE UNIQUE INDEX folders_user_id_source_folder_id_idx
  ON folders (user_id, source_folder_id)
  WHERE source_folder_id IS NOT NULL;
```

- `user_id`: 사용자별 폴더 목록과 개수 확인. 같은 이름을 허용하면서 예전 `folders_user_id_name_active_idx`(이름 유일)를 이것으로 바꿨다(`0022`).
- `user_id + source_folder_id`: 같은 공유 폴더의 복사본을 하나만 두게 한다(`0023`).
