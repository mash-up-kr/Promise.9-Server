DROP INDEX "folders_user_id_name_active_idx";--> statement-breakpoint
CREATE INDEX "folders_user_id_idx" ON "folders" USING btree ("user_id");