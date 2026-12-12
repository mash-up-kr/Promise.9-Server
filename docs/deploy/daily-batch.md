# 링크 만료 배치

매일 한국 시간 자정에 EventBridge Scheduler가 전용 SQS 큐로 예약 시각을 보낸다. API 서버의 `DailyBatchConsumer`는 예약 시각 기준으로 [복구 기한](../policy/delete.md)이 끝난 링크를 처리한다.

## 배포

1. 운영 DB에 [0024_daily_batch](../../drizzle/0024_daily_batch.sql)까지 마이그레이션을 적용한다. API 배포 워크플로는 마이그레이션을 실행하지 않는다.
2. 저장소 루트에서 아래 명령으로 `Promise9QueueStack`의 변경 사항을 확인하고 배포한다.

   ```bash
   bun run infra:diff Promise9QueueStack --profile promise9
   bun run infra:deploy Promise9QueueStack --profile promise9
   ```

3. 스택 출력 `DailyBatchQueueUrl`을 GitHub Actions의 `SQS_DAILY_BATCH_QUEUE_URL` 시크릿에 등록하고 [API 서버를 배포](./lightsail-docker.md)한다. 링크 분석 큐와 서로 다른 URL을 사용한다.

> **첫 실행 시 주의**
> 서버가 큐를 읽기 시작하면 대기 중인 메시지도 처리한다. 배포 전에 이미 기한이 지난 링크도 영구 삭제 대상이다.

운영 배포는 `SQS_CONSUMER_ENABLED=true`를 설정한다. 배치 큐 URL이 없으면 서버는 경고를 남기고 만료 배치를 시작하지 않는다. 개발 환경에서 소비자를 켤 때는 `SQS_ENDPOINT`와 두 큐의 URL을 LocalStack 주소로 설정한다.

## 처리 기준

- Scheduler와 큐 이름은 각각 `promise9-daily-batch`다. 메시지에는 `jobType`과 UTC 예약 시각만 담는다.
- 예약 시각(`scheduledAt`)에 삭제 후 720시간이 지난 링크를 삭제 시각이 오래된 순서로 최대 500건씩 처리한다. 메시지가 늦게 도착해도 원래 예약 시각을 사용한다.
- 각 묶음에서 링크와 연결된 태그를 삭제하고 [삭제 이력](../database/tables/link_deletion_logs.md)을 기록한다. 이메일·푸시 발송 이력은 사용자 ID와 발송 결과를 보존하고 원본 링크 참조만 비운다. 이력 기록이 실패하면 해당 묶음 전체가 롤백된다.
- 모든 묶음을 처리한 뒤 SQS 메시지를 삭제한다. 재전달 시 남은 대상만 처리한다.

예를 들어 한국 시간 5월 2일 자정에 예약된 메시지는 다음과 같다.

```json
{
    "jobType": "DAILY_BATCH",
    "scheduledAt": "2026-05-01T15:00:00Z"
}
```

## 실행 확인과 재처리

서버의 `일일 배치 완료` 로그에서 `scheduledAt`과 `deletedCount`를 확인한다. 건수는 해당 실행에서 삭제한 링크 수다. 이전 시도에서 커밋한 묶음은 포함하지 않는다.

| 실패 로그의 `stage` | 확인할 내용 |
| --- | --- |
| `receive` | 큐 URL과 [런타임 IAM 권한](../infrastructure/access.md#현재-정의한-권한) |
| `validate` | 메시지 형식, `jobType`, `scheduledAt` |
| `run` | 예약 시각이 미래인지, DB 연결과 마이그레이션 상태, 오류 코드 |
| `acknowledge` | 삭제 처리는 완료됐으므로 SQS 메시지 삭제 권한과 연결 상태 |

메시지의 가시성 제한 시간은 15분이다. 세 번 수신한 뒤에도 처리하지 못한 메시지와 Scheduler가 전송에 실패한 메시지는 `promise9-daily-batch-dlq`에서 확인한다. 원인을 해결한 뒤 원래 `scheduledAt`을 유지한 배치 메시지를 전용 큐로 다시 보낸다. 기본 큐의 보존 기간은 4일, DLQ는 14일이다.
