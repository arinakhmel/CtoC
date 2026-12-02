-- New notification type `message_received` (api.md §4.3b): a new chat message tells the other participant.
-- SQLite cannot change a CHECK in place, so `notifications` is rebuilt (the same steps Prisma takes for a redefined table).
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_notifications" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload_json" TEXT NOT NULL,
    "read_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "notifications_type_check" CHECK ("type" IN ('executor_selected', 'result_accepted', 'verification_rejected', 'verification_approved', 'application_received', 'result_submitted', 'result_returned', 'task_published', 'task_rejected', 'message_received', 'withdrawal_processed'))
);
INSERT INTO "new_notifications" ("id", "user_id", "type", "payload_json", "read_at", "created_at")
  SELECT "id", "user_id", "type", "payload_json", "read_at", "created_at" FROM "notifications";
DROP TABLE "notifications";
ALTER TABLE "new_notifications" RENAME TO "notifications";
CREATE INDEX "notifications_user_id_id_idx" ON "notifications"("user_id", "id");
-- Fast lookup of unread notifications.
CREATE INDEX "notifications_unread_idx" ON "notifications"("user_id") WHERE "read_at" IS NULL;

PRAGMA foreign_keys=ON;
