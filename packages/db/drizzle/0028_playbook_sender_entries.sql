CREATE TABLE "playbook_sender_entries" (
	"playbook_id" uuid NOT NULL,
	"entry" text NOT NULL,
	CONSTRAINT "playbook_sender_entries_playbook_id_entry_pk" PRIMARY KEY("playbook_id","entry")
);
--> statement-breakpoint
ALTER TABLE "playbook_sender_entries" ADD CONSTRAINT "playbook_sender_entries_playbook_id_playbooks_id_fk" FOREIGN KEY ("playbook_id") REFERENCES "public"."playbooks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "playbook_sender_entries_entry_idx" ON "playbook_sender_entries" USING btree ("entry");
--> statement-breakpoint
INSERT INTO "playbook_sender_entries" ("playbook_id", "entry")
SELECT DISTINCT "playbook_id", lower(trim(entry))
FROM "reply_conditions", jsonb_array_elements_text(
  CASE WHEN jsonb_typeof("settings"->'senderAllowlist') = 'array' THEN "settings"->'senderAllowlist' ELSE '[]'::jsonb END
) AS entry
WHERE "channel" = 'email' AND "settings"->>'senderMode' = 'allowlist' AND trim(entry) <> '';
