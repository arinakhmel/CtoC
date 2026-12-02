-- Optional task photo (api.md §4.4a): a new file kind and `tasks.photo_file_id`.
-- SQLite cannot change a CHECK in place, so `files` is rebuilt (the same steps Prisma takes for a redefined table).
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_files" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "owner_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "original_name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" DATETIME,
    CONSTRAINT "files_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "files_kind_check" CHECK ("kind" IN ('student_document', 'result', 'task_photo')),
    CONSTRAINT "files_size_check" CHECK ("size_bytes" > 0)
);
INSERT INTO "new_files" ("id", "owner_id", "kind", "storage_key", "original_name", "mime", "size_bytes", "sha256", "created_at", "deleted_at")
  SELECT "id", "owner_id", "kind", "storage_key", "original_name", "mime", "size_bytes", "sha256", "created_at", "deleted_at" FROM "files";
DROP TABLE "files";
ALTER TABLE "new_files" RENAME TO "files";
CREATE UNIQUE INDEX "files_storage_key_key" ON "files"("storage_key");
CREATE INDEX "files_owner_id_idx" ON "files"("owner_id");

PRAGMA foreign_keys=ON;

-- A task has at most one photo and a photo belongs to at most one task (the unique index).
ALTER TABLE "tasks" ADD COLUMN "photo_file_id" TEXT REFERENCES "files" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "tasks_photo_file_id_key" ON "tasks"("photo_file_id");
