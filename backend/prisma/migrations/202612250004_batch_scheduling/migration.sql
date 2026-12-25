BEGIN;

-- CreateEnum idempotently so operators can pre-create and explicitly backfill existing rows before migrating.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'Medium') THEN
    CREATE TYPE "Medium" AS ENUM ('HINDI', 'ENGLISH');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'Weekday') THEN
    CREATE TYPE "Weekday" AS ENUM ('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN');
  END IF;
END $$;

-- Validate populated Batch rows before mutating schema.
-- 1) Reject ambiguous or unsupported legacy timing values (including comma-joined ranges and AM/PM markers).
-- 2) Require explicit medium and defaultWeekdays backfill for pre-existing rows instead of inventing defaults.
DO $$
DECLARE
  batch_count integer;
  bad_count integer;
  bad_ids text;
  has_medium boolean;
  has_weekdays boolean;
  missing_meta_count integer;
  missing_meta_ids text;
BEGIN
  SELECT count(*) INTO batch_count FROM "Batch";

  IF batch_count > 0 THEN
    SELECT
      count(*),
      string_agg(id::text, ', ' ORDER BY id)
    INTO bad_count, bad_ids
    FROM (
      SELECT
        id,
        "timing",
        (SELECT count(*) FROM regexp_matches("timing", '[0-9]+:[0-9]+', 'g')) AS time_token_count,
        regexp_match(
          "timing",
          '((?:[01][0-9]|2[0-3]):[0-5][0-9])\s*-\s*((?:[01][0-9]|2[0-3]):[0-5][0-9])'
        ) AS m
      FROM "Batch"
    ) legacy
    WHERE legacy."timing" ~* '([^a-z]|^)(am|pm)([^a-z]|$)|a\.m\.|p\.m\.'
       OR legacy."timing" ~ '[0-9]{3,}:|:[0-9]{3,}'
       OR legacy.time_token_count <> 2
       OR legacy.m IS NULL
       OR (legacy.m[2])::time(0) <= (legacy.m[1])::time(0);

    IF bad_count > 0 THEN
      RAISE EXCEPTION
        'Cannot migrate Batch.timing for % row(s) without a single unambiguous 24-hour HH:MM-HH:MM range (ids: %). Fix legacy timings before applying this migration.',
        bad_count,
        bad_ids;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'Batch' AND column_name = 'medium'
    ) INTO has_medium;

    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'Batch' AND column_name = 'defaultWeekdays'
    ) INTO has_weekdays;

    IF NOT has_medium OR NOT has_weekdays THEN
      RAISE EXCEPTION
        'Cannot migrate % existing Batch row(s) without explicit backfill for medium and defaultWeekdays. Add and populate both columns before applying this migration.',
        batch_count;
    END IF;

    EXECUTE
      'SELECT count(*), string_agg(id::text, '', '' ORDER BY id)
       FROM "Batch"
       WHERE "medium" IS NULL
          OR "defaultWeekdays" IS NULL
          OR cardinality("defaultWeekdays") < 1
          OR cardinality("defaultWeekdays") > 7'
    INTO missing_meta_count, missing_meta_ids;

    IF missing_meta_count > 0 THEN
      RAISE EXCEPTION
        'Cannot migrate Batch because % row(s) are missing valid medium or defaultWeekdays backfill (ids: %).',
        missing_meta_count,
        missing_meta_ids;
    END IF;
  END IF;
END $$;

-- AlterTable: Batch (preserve explicitly backfilled medium/defaultWeekdays and exact legacy HH:MM times)
ALTER TABLE "Batch"
  ADD COLUMN IF NOT EXISTS "medium" "Medium",
  ADD COLUMN IF NOT EXISTS "defaultStartTime" TIME(0),
  ADD COLUMN IF NOT EXISTS "defaultEndTime" TIME(0),
  ADD COLUMN IF NOT EXISTS "defaultWeekdays" "Weekday"[],
  ADD COLUMN IF NOT EXISTS "endsOn" DATE;

UPDATE "Batch" b
SET
  "defaultStartTime" = (m.parts[1])::time(0),
  "defaultEndTime"   = (m.parts[2])::time(0)
FROM (
  SELECT
    id,
    regexp_match(
      "timing",
      '((?:[01][0-9]|2[0-3]):[0-5][0-9])\s*-\s*((?:[01][0-9]|2[0-3]):[0-5][0-9])'
    ) AS parts
  FROM "Batch"
) m
WHERE b.id = m.id;

ALTER TABLE "Batch"
  ALTER COLUMN "medium" SET NOT NULL,
  ALTER COLUMN "defaultStartTime" SET NOT NULL,
  ALTER COLUMN "defaultEndTime" SET NOT NULL,
  ALTER COLUMN "defaultWeekdays" SET NOT NULL,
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
