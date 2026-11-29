ALTER TABLE "reply_decisions" DROP CONSTRAINT "reply_decisions_email_template_id_email_templates_id_fk";
--> statement-breakpoint
CREATE INDEX "playbooks_email_template_id_idx" ON "playbooks" USING btree ("email_template_id");--> statement-breakpoint
ALTER TABLE "reply_decisions" DROP COLUMN "email_template_id";