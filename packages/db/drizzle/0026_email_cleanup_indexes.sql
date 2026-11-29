CREATE INDEX "messages_created_idx" ON "messages" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "messages_status_changed_idx" ON "messages" USING btree ("status","status_changed_at");--> statement-breakpoint
DELETE FROM "messages" WHERE "status" = 'not_applicable' AND "status_reason" IN ('no_active_playbook', 'account_unavailable', 'bulk_mail', 'sender_not_allowed', 'thread_mode', 'recipient_role', 'not_sole_recipient') AND NOT EXISTS (SELECT 1 FROM "reply_decisions" WHERE "reply_decisions"."message_id" = "messages"."id");
