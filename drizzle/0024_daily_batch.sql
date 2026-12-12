CREATE TABLE "link_deletion_logs" (
	"link_id" bigint PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"saved_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "email_histories" DROP CONSTRAINT "email_histories_link_owner_fk";
--> statement-breakpoint
ALTER TABLE "push_histories" DROP CONSTRAINT "push_histories_link_owner_fk";
--> statement-breakpoint
ALTER TABLE "email_histories" ALTER COLUMN "link_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "push_histories" ALTER COLUMN "link_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "email_histories" ADD CONSTRAINT "email_histories_link_owner_fk" FOREIGN KEY ("link_id","user_id") REFERENCES "public"."links"("id","user_id") ON DELETE set null (link_id) ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_histories" ADD CONSTRAINT "push_histories_link_owner_fk" FOREIGN KEY ("link_id","user_id") REFERENCES "public"."links"("id","user_id") ON DELETE set null (link_id) ON UPDATE no action;