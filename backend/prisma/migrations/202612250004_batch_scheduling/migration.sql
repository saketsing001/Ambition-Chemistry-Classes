BEGIN;

-- CreateEnum
CREATE TYPE "Medium" AS ENUM ('HINDI', 'ENGLISH');

-- CreateEnum
CREATE TYPE "Weekday" AS ENUM ('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN');

-- AlterTable: Batch (add structured schedule, medium, and optional endsOn; migrate legacy timing safely)
ALTER TABLE "Batch"
  ADD COLUMN "medium" "Medium" NOT NULL DEFAULT 'ENGLISH',
  ADD COLUMN "defaultStartTime" TIME(0),
  ADD COLUMN "defaultEndTime" TIME(0),
  ADD COLUMN "defaultWeekdays" "Weekday"[] NOT NULL DEFAULT ARRAY['MON','TUE','WED','THU','FRI','SAT']::"Weekday"[],
  ADD COLUMN "endsOn" DATE;

UPDATE "Batch"
SET
  "defaultStartTime" = COALESCE(
    CASE
      WHEN "timing" ~ '([01][0-9]|2[0-3]):[0-5][0-9]\s*-\s*([01][0-9]|2[0-3]):[0-5][0-9]'
      THEN (substring("timing" FROM '([01][0-9]|2[0-3]):[0-5][0-9]'))::time(0)
    END,
    '16:00:00'::time(0)
  ),
  "defaultEndTime" = COALESCE(
    CASE
      WHEN "timing" ~ '([01][0-9]|2[0-3]):[0-5][0-9]\s*-\s*([01][0-9]|2[0-3]):[0-5][0-9]'
      THEN (substring("timing" FROM '-\s*([01][0-9]|2[0-3]):[0-5][0-9]'))::time(0)
    END,
    '17:00:00'::time(0)
  )
WHERE "defaultStartTime" IS NULL OR "defaultEndTime" IS NULL;

UPDATE "Batch"
SET
  "defaultStartTime" = '16:00:00'::time(0),
  "defaultEndTime" = '17:00:00'::time(0)
WHERE "defaultEndTime" <= "defaultStartTime";

ALTER TABLE "Batch"
  ALTER COLUMN "defaultStartTime" SET NOT NULL,
  ALTER COLUMN "defaultEndTime" SET NOT NULL,
  ALTER COLUMN "medium" DROP DEFAULT,
  ALTER COLUMN "defaultWeekdays" DROP DEFAULT,
  DROP COLUMN "timing";

ALTER TABLE "Batch"
  ADD CONSTRAINT "Batch_default_time_range" CHECK ("defaultEndTime" > "defaultStartTime"),
  ADD CONSTRAINT "Batch_date_range" CHECK ("endsOn" IS NULL OR "endsOn" >= "startsOn"),
  ADD CONSTRAINT "Batch_default_weekdays_count" CHECK (cardinality("defaultWeekdays") BETWEEN 1 AND 7);

-- Add composite uniqueness on TeachingAssignment for scoped ClassSession attribution
CREATE UNIQUE INDEX "TeachingAssignment_id_teacherId_batchId_key"
  ON "TeachingAssignment"("id", "teacherId", "batchId");

-- AlterTable: ClassSession (additive, preserving existing rows and attendance FKs)
ALTER TABLE "ClassSession"
  ADD COLUMN "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "endsAt" TIMESTAMPTZ(3),
  ADD COLUMN "teacherId" UUID,
  ADD COLUMN "teachingAssignmentId" UUID,
  ADD COLUMN "rescheduledAt" TIMESTAMPTZ(3);

UPDATE "ClassSession"
SET "endsAt" = "startsAt" + interval '60 minutes'
WHERE "endsAt" IS NULL;

ALTER TABLE "ClassSession"
  ALTER COLUMN "endsAt" SET NOT NULL;

CREATE INDEX "ClassSession_teacherId_startsAt_idx" ON "ClassSession"("teacherId", "startsAt");

ALTER TABLE "ClassSession"
  ADD CONSTRAINT "ClassSession_teacherId_fkey"
    FOREIGN KEY ("teacherId") REFERENCES "Account"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ClassSession_teachingAssignment_fkey"
    FOREIGN KEY ("teachingAssignmentId", "teacherId", "batchId")
    REFERENCES "TeachingAssignment"("id", "teacherId", "batchId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ClassSession"
  ADD CONSTRAINT "ClassSession_ends_after_start" CHECK ("endsAt" > "startsAt"),
  ADD CONSTRAINT "ClassSession_teacher_assignment_pair" CHECK (("teacherId" IS NULL) = ("teachingAssignmentId" IS NULL));

-- Half-open interval [startsAt, endsAt) allows back-to-back sessions and excludes cancelled ones.
-- btree_gist is already enabled by 202612250002_priority_one.
ALTER TABLE "ClassSession"
  ADD CONSTRAINT "ClassSession_batch_no_overlap"
    EXCLUDE USING gist (
      "batchId" WITH =,
      tstzrange("startsAt", "endsAt", '[)') WITH &&
    )
    WHERE ("cancelledAt" IS NULL),
  ADD CONSTRAINT "ClassSession_teacher_no_overlap"
    EXCLUDE USING gist (
      "teacherId" WITH =,
      tstzrange("startsAt", "endsAt", '[)') WITH &&
    )
    WHERE ("cancelledAt" IS NULL AND "teacherId" IS NOT NULL);

COMMIT;
