UPDATE "reply_conditions"
SET "settings" = "settings" - 'replyWhenTo'
WHERE "settings" ? 'replyWhenTo';
