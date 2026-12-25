BEGIN;

-- Serialize the backfill against registration and activation writes.
LOCK TABLE "Account", "Student", "Selection", "Enrollment" IN ACCESS EXCLUSIVE MODE;

ALTER TABLE "Account" ADD COLUMN "name" TEXT, ADD COLUMN "email" TEXT;
UPDATE "Account" a SET "name" = s."name"
FROM "Student" s WHERE a.id = s."accountId";

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Student" s LEFT JOIN "Account" a ON a.id = s."accountId"
    WHERE a."name" IS DISTINCT FROM s."name"
  ) THEN
    RAISE EXCEPTION 'Profile name transfer failed';
  END IF;
END $$;

ALTER TABLE "Student"
  DROP COLUMN "name",
  ADD COLUMN "dateOfBirth" DATE,
  ADD COLUMN "schoolName" TEXT,
  ADD COLUMN "addressProtected" BYTEA,
  ADD COLUMN "proposedGuardianName" TEXT;

CREATE TYPE "GuardianRelation" AS ENUM ('FATHER', 'MOTHER', 'OTHER', 'UNSPECIFIED');
ALTER TABLE "GuardianLink" ADD COLUMN "relation" "GuardianRelation" NOT NULL DEFAULT 'UNSPECIFIED';
ALTER TABLE "GuardianLink" ALTER COLUMN "relation" DROP DEFAULT;

-- Keep existing enrollment IDs so attendance and submissions retain their parents.
ALTER TABLE "Enrollment"
  DROP CONSTRAINT "Enrollment_no_overlap",
  ALTER COLUMN "startsAt" DROP NOT NULL,
  ALTER COLUMN "selectionId" DROP NOT NULL,
  ADD COLUMN "planId" UUID,
  ADD COLUMN "selectedAt" TIMESTAMPTZ(3),
  ADD COLUMN "closedAt" TIMESTAMPTZ(3);

UPDATE "Enrollment" e
SET "planId" = s."planId", "selectedAt" = s."selectedAt", "closedAt" = s."closedAt"
FROM "Selection" s WHERE e."selectionId" = s.id;

-- A pending or withdrawn choice keeps its own ID. Any ID collision aborts the transaction.
INSERT INTO "Enrollment" (id, "studentId", "batchId", "planId", "selectedAt", "closedAt")
SELECT s.id, s."studentId", s."batchId", s."planId", s."selectedAt", s."closedAt"
FROM "Selection" s
WHERE NOT EXISTS (SELECT 1 FROM "Enrollment" e WHERE e."selectionId" = s.id);

DO $$
BEGIN
  IF (SELECT count(*) FROM "Selection") <> (SELECT count(*) FROM "Enrollment")
     OR EXISTS (
       SELECT 1 FROM "Selection" s
       LEFT JOIN "Enrollment" e ON COALESCE(e."selectionId", e.id) = s.id
       WHERE e.id IS NULL OR
         (s."studentId", s."batchId", s."planId", s."selectedAt", s."closedAt")
         IS DISTINCT FROM
         (e."studentId", e."batchId", e."planId", e."selectedAt", e."closedAt")
     ) THEN
    RAISE EXCEPTION 'Selection transfer failed';
  END IF;
END $$;

ALTER TABLE "Enrollment"
  DROP COLUMN "selectionId",
  ALTER COLUMN "selectedAt" SET NOT NULL,
  ALTER COLUMN "selectedAt" SET DEFAULT CURRENT_TIMESTAMP,
  ADD CONSTRAINT "Enrollment_studentId_fkey" FOREIGN KEY ("studentId")
    REFERENCES "Student"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Enrollment_batchId_fkey" FOREIGN KEY ("batchId")
    REFERENCES "Batch"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Enrollment_planId_batchId_fkey" FOREIGN KEY ("planId", "batchId")
    REFERENCES "FeePlan"(id, "batchId") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CHECK ("closedAt" >= "selectedAt"),
  ADD CHECK ("startsAt" IS NOT NULL OR "endsAt" IS NULL),
  ADD CONSTRAINT "Enrollment_no_overlap" EXCLUDE USING gist (
    "studentId" WITH =, "batchId" WITH =, tstzrange("startsAt", "endsAt", '[)') WITH &&
  ) WHERE ("startsAt" IS NOT NULL);

CREATE UNIQUE INDEX "Enrollment_pending" ON "Enrollment" ("studentId", "batchId")
  WHERE "startsAt" IS NULL AND "closedAt" IS NULL;
CREATE INDEX "Enrollment_studentId_closedAt_idx" ON "Enrollment" ("studentId", "closedAt");
CREATE INDEX "Enrollment_batchId_closedAt_idx" ON "Enrollment" ("batchId", "closedAt");
DROP TABLE "Selection";

-- The old foreign keys could only point at activated memberships. Preserve that guarantee.
CREATE FUNCTION require_activated_enrollment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Enrollment" WHERE id = NEW."enrollmentId" AND "startsAt" IS NOT NULL) THEN
    RAISE EXCEPTION 'A selection cannot own attendance or submissions' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER attendance_membership BEFORE INSERT OR UPDATE OF "enrollmentId" ON "Attendance"
  FOR EACH ROW EXECUTE FUNCTION require_activated_enrollment();
CREATE TRIGGER submission_membership BEFORE INSERT OR UPDATE OF "enrollmentId" ON "Submission"
  FOR EACH ROW EXECUTE FUNCTION require_activated_enrollment();

CREATE FUNCTION keep_enrollment_activation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."startsAt" IS NOT NULL AND NEW."startsAt" IS NULL THEN
    RAISE EXCEPTION 'End a membership with endsAt instead of clearing startsAt' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER preserve_activation BEFORE UPDATE OF "startsAt" ON "Enrollment"
  FOR EACH ROW EXECUTE FUNCTION keep_enrollment_activation();

COMMIT;
