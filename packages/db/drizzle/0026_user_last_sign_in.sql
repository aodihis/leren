ALTER TABLE "users" ADD COLUMN "last_sign_in_at" timestamp;
--> statement-breakpoint
UPDATE "users" SET "last_sign_in_at" = "latest"."created_at" FROM (SELECT "user_id", max("created_at") AS "created_at" FROM "sessions" GROUP BY "user_id") AS "latest" WHERE "latest"."user_id" = "users"."id";
