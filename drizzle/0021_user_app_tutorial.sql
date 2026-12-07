ALTER TABLE "users" ADD COLUMN "app_tutorial_finished_at" timestamp with time zone;--> statement-breakpoint
-- 기존 회원은 튜토리얼 대상이 아니므로 가입 시각으로 채운다.
UPDATE "users" SET "app_tutorial_finished_at" = "created_at" WHERE "app_tutorial_finished_at" IS NULL;
