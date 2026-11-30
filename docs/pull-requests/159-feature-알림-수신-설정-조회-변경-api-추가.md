# PR #159: [feature] 알림 수신 설정 조회·변경 API 추가

- URL: https://github.com/mash-up-kr/Promise.9-Server/pull/159
- Author: @bokeeeey
- Base: main
- Head: feature/notification-settings
- Merged: 2026-11-30T09:15:58Z

## PR Body

## 📌 개요
로그인한 사용자가 리마인드 알림의 이메일·푸시 수신 여부를 채널별로 조회·변경하는 API를 추가합니다. 리마인드 이메일 배치는 발송 시점에 이메일 수신이 꺼진 사용자에게 보내지 않고, 그 일정을 보낸 경우와 같이 마칩니다.

## ✅ 작업 내용 및 변경 사항
- [x] `GET /users/me/notification-settings`, `PATCH /users/me/notification-settings` 추가 (Swagger 포함)
- [x] 설정한 적 없는 채널은 켜짐으로 응답 (#150의 `notification_settings` 테이블 사용, 마이그레이션 없음)
- [x] 리마인드 배치가 이메일 수신을 끈 사용자를 건너뛰고 일정을 마침 (`skippedCount` 로그 추가)
- [x] API·테이블·구현 현황·통합 테스트 문서 갱신

## 💬 리뷰어에게
- #150 설계 문서는 미설정 푸시를 꺼짐으로 제안했지만, 기획에 맞춰 미설정은 이메일·푸시 모두 켜짐으로 봅니다. 기기 알림을 허용하지 않은 기기는 토큰이 없어 발송되지 않습니다.
- 푸시 발송(#153) 전까지는 이메일만 보낼 채널로 봅니다. 이메일이 꺼지면 받을 채널이 없으므로 보내지 않고 `reminder_at`을 비웁니다. #153에서 "이메일·푸시 중 켜진 채널이 하나라도 있으면 보낸다"로 확장합니다(후속 PR 예정).
- 변경 API는 사용자 행을 잠근 트랜잭션에서 처리해 탈퇴와 겹친 저장, 동시 변경 시 응답이 섞이는 문제를 막습니다.
- 통합 테스트는 로컬에 docker가 없어 PGlite(PostgreSQL 17 WASM)로만 돌렸습니다. CI의 PostgreSQL 18 결과를 확인해 주세요.

## 🔗 관련 이슈
close #151

## 🔍 상세 내용
- 조회 응답: `{ "email": boolean, "push": boolean }`
- 변경 요청: `email`·`push` 중 하나 이상(boolean). 보낸 채널만 upsert하고 변경 후 전체 값을 반환합니다.
- 오류: 400/910001 검증 실패, 401/950001 인증 실패, 404/960001 존재하지 않거나 탈퇴한 사용자
- 설정 변경은 `links.reminder_at`을 건드리지 않으므로 이미 잡힌 일정은 그대로 유지됩니다.
- 자세한 내용: `docs/api/notification-setting.md`
