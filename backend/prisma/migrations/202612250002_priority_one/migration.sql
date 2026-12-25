BEGIN;

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('STUDENT', 'GUARDIAN', 'TEACHER', 'ADMIN');

-- CreateEnum
CREATE TYPE "Level" AS ENUM ('CLASS_11', 'CLASS_12', 'DROPPER');

-- CreateEnum
CREATE TYPE "PlanKind" AS ENUM ('ONE_TIME', 'INSTALLMENT');

-- CreateEnum
CREATE TYPE "FilePurpose" AS ENUM ('ATTENDANCE', 'MATERIAL', 'ASSIGNMENT', 'SUBMISSION');

-- CreateEnum
CREATE TYPE "Result" AS ENUM ('PRESENT', 'ABSENT');

-- CreateTable
CREATE TABLE "Account" (
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "id" UUID NOT NULL,
    "phoneLookup" TEXT,
    "phoneProtected" BYTEA,
    "verifiedAt" TIMESTAMPTZ(3),
    "disabledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoleGrant" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "grantedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "RoleGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Challenge" (
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invalidatedAt" TIMESTAMPTZ(3),
    "id" UUID NOT NULL,
    "destinationLookup" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "verifier" BYTEA NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Challenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grantId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "tokenDigest" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Student" (
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "fatherName" TEXT NOT NULL,
    "level" "Level" NOT NULL,
    "proposedGuardianContact" BYTEA,
    "registeredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Student_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuardianLink" (
    "id" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "guardianId" UUID NOT NULL,
    "verifiedAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "GuardianLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Batch" (
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "level" "Level" NOT NULL,
    "timing" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "timeZone" TEXT NOT NULL,
    "archivedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeachingAssignment" (
    "id" UUID NOT NULL,
    "teacherId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "grantedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "TeachingAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeePlan" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "kind" "PlanKind" NOT NULL,
    "version" INTEGER NOT NULL,
    "totalPaise" BIGINT NOT NULL,
    "retiredAt" TIMESTAMPTZ(3),

    CONSTRAINT "FeePlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanPart" (
    "planId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "amountPaise" BIGINT NOT NULL,
    "dueOn" DATE NOT NULL,

    CONSTRAINT "PlanPart_pkey" PRIMARY KEY ("planId","sequence")
);

-- CreateTable
CREATE TABLE "Selection" (
    "id" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "planId" UUID,
    "selectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Selection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Enrollment" (
    "id" UUID NOT NULL,
    "selectionId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3),

    CONSTRAINT "Enrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "captureId" UUID,
    "captureIssuedAt" TIMESTAMPTZ(3),
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "purpose" "FilePurpose" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "bytes" BIGINT NOT NULL,
    "validatedAt" TIMESTAMPTZ(3),
    "purgeAfter" TIMESTAMPTZ(3),
    "purgedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassSession" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "closesAt" TIMESTAMPTZ(3) NOT NULL,
    "locationPolicyVersion" TEXT NOT NULL,
    "closedAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),

    CONSTRAINT "ClassSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attendance" (
    "sessionId" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "result" "Result" NOT NULL,
    "evidenceId" UUID,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("sessionId","enrollmentId")
);

-- CreateTable
CREATE TABLE "Material" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "assetId" UUID NOT NULL,
    "publishedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Assignment" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "assetId" UUID,
    "publishedAt" TIMESTAMPTZ(3),
    "dueAt" TIMESTAMPTZ(3) NOT NULL,
    "cancelledAt" TIMESTAMPTZ(3),

    CONSTRAINT "Assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Submission" (
    "assignmentId" UUID NOT NULL,
    "enrollmentId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMPTZ(3),
    "reviewerId" UUID,

    CONSTRAINT "Submission_pkey" PRIMARY KEY ("assignmentId","enrollmentId")
);

-- CreateTable
CREATE TABLE "Announcement" (
    "id" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentTarget" (
    "announcementId" UUID NOT NULL,
    "studentId" UUID NOT NULL,

    CONSTRAINT "StudentTarget_pkey" PRIMARY KEY ("announcementId","studentId")
);

-- CreateTable
CREATE TABLE "BatchTarget" (
    "announcementId" UUID NOT NULL,
    "batchId" UUID NOT NULL,

    CONSTRAINT "BatchTarget_pkey" PRIMARY KEY ("announcementId","batchId")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" UUID NOT NULL,
    "eventKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sourceRef" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notice" (
    "grantId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "recipientId" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(3),

    CONSTRAINT "Notice_pkey" PRIMARY KEY ("eventId","recipientId","role")
);

-- CreateTable
CREATE TABLE "AuditEntry" (
    "actorRole" "Role" NOT NULL,
    "id" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "subjectRef" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequestKey" (
    "grantId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "operation" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "resourceRef" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RequestKey_pkey" PRIMARY KEY ("accountId","role","operation","key")
);

-- CreateIndex
CREATE UNIQUE INDEX "Account_phoneLookup_key" ON "Account"("phoneLookup");

-- CreateIndex
CREATE UNIQUE INDEX "RoleGrant_id_accountId_role_key" ON "RoleGrant"("id", "accountId", "role");

-- CreateIndex
CREATE INDEX "Challenge_destinationLookup_purpose_expiresAt_idx" ON "Challenge"("destinationLookup", "purpose", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AuthSession_tokenDigest_key" ON "AuthSession"("tokenDigest");

-- CreateIndex
CREATE INDEX "AuthSession_accountId_role_expiresAt_idx" ON "AuthSession"("accountId", "role", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Student_accountId_key" ON "Student"("accountId");

-- CreateIndex
CREATE INDEX "GuardianLink_guardianId_revokedAt_idx" ON "GuardianLink"("guardianId", "revokedAt");

-- CreateIndex
CREATE INDEX "GuardianLink_studentId_revokedAt_idx" ON "GuardianLink"("studentId", "revokedAt");

-- CreateIndex
CREATE INDEX "Batch_level_archivedAt_startsOn_id_idx" ON "Batch"("level", "archivedAt", "startsOn", "id");

-- CreateIndex
CREATE INDEX "TeachingAssignment_teacherId_batchId_grantedAt_idx" ON "TeachingAssignment"("teacherId", "batchId", "grantedAt");

-- CreateIndex
CREATE INDEX "TeachingAssignment_batchId_revokedAt_idx" ON "TeachingAssignment"("batchId", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "FeePlan_batchId_kind_version_key" ON "FeePlan"("batchId", "kind", "version");

-- CreateIndex
CREATE UNIQUE INDEX "FeePlan_id_batchId_key" ON "FeePlan"("id", "batchId");

-- CreateIndex
CREATE INDEX "Selection_studentId_closedAt_idx" ON "Selection"("studentId", "closedAt");

-- CreateIndex
CREATE INDEX "Selection_batchId_closedAt_idx" ON "Selection"("batchId", "closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Selection_id_studentId_batchId_key" ON "Selection"("id", "studentId", "batchId");

-- CreateIndex
CREATE UNIQUE INDEX "Enrollment_selectionId_key" ON "Enrollment"("selectionId");

-- CreateIndex
CREATE INDEX "Enrollment_studentId_batchId_startsAt_idx" ON "Enrollment"("studentId", "batchId", "startsAt");

-- CreateIndex
CREATE INDEX "Enrollment_batchId_endsAt_id_idx" ON "Enrollment"("batchId", "endsAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Enrollment_selectionId_studentId_batchId_key" ON "Enrollment"("selectionId", "studentId", "batchId");

-- CreateIndex
CREATE UNIQUE INDEX "Enrollment_id_batchId_key" ON "Enrollment"("id", "batchId");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_captureId_key" ON "Asset"("captureId");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_storageKey_key" ON "Asset"("storageKey");

-- CreateIndex
CREATE INDEX "Asset_purgedAt_purgeAfter_idx" ON "Asset"("purgedAt", "purgeAfter");

-- CreateIndex
CREATE INDEX "ClassSession_batchId_startsAt_idx" ON "ClassSession"("batchId", "startsAt");

-- CreateIndex
CREATE INDEX "ClassSession_closedAt_closesAt_idx" ON "ClassSession"("closedAt", "closesAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClassSession_id_batchId_key" ON "ClassSession"("id", "batchId");

-- CreateIndex
CREATE UNIQUE INDEX "Attendance_evidenceId_key" ON "Attendance"("evidenceId");

-- CreateIndex
CREATE INDEX "Attendance_enrollmentId_sessionId_idx" ON "Attendance"("enrollmentId", "sessionId");

-- CreateIndex
CREATE INDEX "Material_batchId_publishedAt_id_idx" ON "Material"("batchId", "publishedAt", "id");

-- CreateIndex
CREATE INDEX "Assignment_batchId_dueAt_id_idx" ON "Assignment"("batchId", "dueAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Assignment_id_batchId_key" ON "Assignment"("id", "batchId");

-- CreateIndex
CREATE INDEX "Submission_enrollmentId_assignmentId_idx" ON "Submission"("enrollmentId", "assignmentId");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_eventKey_key" ON "OutboxEvent"("eventKey");

-- CreateIndex
CREATE INDEX "OutboxEvent_processedAt_availableAt_idx" ON "OutboxEvent"("processedAt", "availableAt");

-- CreateIndex
CREATE INDEX "Notice_recipientId_role_createdAt_eventId_idx" ON "Notice"("recipientId", "role", "createdAt", "eventId");

-- CreateIndex
CREATE INDEX "AuditEntry_subjectRef_occurredAt_idx" ON "AuditEntry"("subjectRef", "occurredAt");

-- CreateIndex
CREATE INDEX "RequestKey_expiresAt_idx" ON "RequestKey"("expiresAt");

-- AddForeignKey
ALTER TABLE "RoleGrant" ADD CONSTRAINT "RoleGrant_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_grantId_accountId_role_fkey" FOREIGN KEY ("grantId", "accountId", "role") REFERENCES "RoleGrant"("id", "accountId", "role") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuardianLink" ADD CONSTRAINT "GuardianLink_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuardianLink" ADD CONSTRAINT "GuardianLink_guardianId_fkey" FOREIGN KEY ("guardianId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeachingAssignment" ADD CONSTRAINT "TeachingAssignment_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeachingAssignment" ADD CONSTRAINT "TeachingAssignment_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeePlan" ADD CONSTRAINT "FeePlan_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanPart" ADD CONSTRAINT "PlanPart_planId_fkey" FOREIGN KEY ("planId") REFERENCES "FeePlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Selection" ADD CONSTRAINT "Selection_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Selection" ADD CONSTRAINT "Selection_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Selection" ADD CONSTRAINT "Selection_planId_batchId_fkey" FOREIGN KEY ("planId", "batchId") REFERENCES "FeePlan"("id", "batchId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_selectionId_studentId_batchId_fkey" FOREIGN KEY ("selectionId", "studentId", "batchId") REFERENCES "Selection"("id", "studentId", "batchId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_sessionId_batchId_fkey" FOREIGN KEY ("sessionId", "batchId") REFERENCES "ClassSession"("id", "batchId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_enrollmentId_batchId_fkey" FOREIGN KEY ("enrollmentId", "batchId") REFERENCES "Enrollment"("id", "batchId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_evidenceId_fkey" FOREIGN KEY ("evidenceId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Material" ADD CONSTRAINT "Material_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Material" ADD CONSTRAINT "Material_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Material" ADD CONSTRAINT "Material_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_assignmentId_batchId_fkey" FOREIGN KEY ("assignmentId", "batchId") REFERENCES "Assignment"("id", "batchId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_enrollmentId_batchId_fkey" FOREIGN KEY ("enrollmentId", "batchId") REFERENCES "Enrollment"("id", "batchId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentTarget" ADD CONSTRAINT "StudentTarget_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "Announcement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentTarget" ADD CONSTRAINT "StudentTarget_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchTarget" ADD CONSTRAINT "BatchTarget_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "Announcement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchTarget" ADD CONSTRAINT "BatchTarget_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "OutboxEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_grantId_recipientId_role_fkey" FOREIGN KEY ("grantId", "recipientId", "role") REFERENCES "RoleGrant"("id", "accountId", "role") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEntry" ADD CONSTRAINT "AuditEntry_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequestKey" ADD CONSTRAINT "RequestKey_grantId_accountId_role_fkey" FOREIGN KEY ("grantId", "accountId", "role") REFERENCES "RoleGrant"("id", "accountId", "role") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preserve prior grants and links while permitting only one current row.
CREATE UNIQUE INDEX "RoleGrant_active" ON "RoleGrant" ("accountId", role) WHERE "revokedAt" IS NULL;
CREATE UNIQUE INDEX "GuardianLink_active" ON "GuardianLink" ("studentId", "guardianId") WHERE "revokedAt" IS NULL;
CREATE UNIQUE INDEX "TeachingAssignment_active" ON "TeachingAssignment" ("teacherId", "batchId") WHERE "revokedAt" IS NULL;
CREATE UNIQUE INDEX "Selection_open" ON "Selection" ("studentId", "batchId") WHERE "closedAt" IS NULL;
CREATE UNIQUE INDEX "FeePlan_current" ON "FeePlan" ("batchId", kind) WHERE "retiredAt" IS NULL;

ALTER TABLE "RoleGrant" ADD CHECK ("revokedAt" >= "grantedAt");
ALTER TABLE "TeachingAssignment" ADD CHECK ("revokedAt" >= "grantedAt");
ALTER TABLE "GuardianLink" ADD CHECK ("revokedAt" >= "verifiedAt");
ALTER TABLE "Challenge" ADD CHECK (
  attempts >= 0 AND "expiresAt" > "createdAt"
  AND ("consumedAt" IS NULL OR ("consumedAt" >= "createdAt" AND "consumedAt" < "expiresAt" AND "invalidatedAt" IS NULL))
  AND ("invalidatedAt" IS NULL OR "invalidatedAt" >= "createdAt")
);
ALTER TABLE "AuthSession" ADD CHECK ("expiresAt" > "createdAt" AND ("revokedAt" IS NULL OR "revokedAt" >= "createdAt"));
ALTER TABLE "Selection" ADD CHECK ("closedAt" >= "selectedAt");
ALTER TABLE "FeePlan" ADD CHECK ("totalPaise" > 0 AND version > 0);
ALTER TABLE "PlanPart" ADD CHECK ("amountPaise" > 0 AND sequence > 0);

-- Adjacent periods are valid. A null end represents an open-ended membership.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "Enrollment" ADD CHECK ("endsAt" > "startsAt"),
  ADD CONSTRAINT "Enrollment_no_overlap" EXCLUDE USING gist (
    "studentId" WITH =, "batchId" WITH =, tstzrange("startsAt", "endsAt", '[)') WITH &&
  );

ALTER TABLE "Asset" ADD CHECK (bytes > 0),
  ADD CHECK (("captureId" IS NOT NULL) = (purpose = 'ATTENDANCE')
    AND ("captureIssuedAt" IS NOT NULL) = (purpose = 'ATTENDANCE'));
ALTER TABLE "ClassSession" ADD CHECK ("closesAt" > "startsAt"),
  ADD CHECK ("closedAt" IS NULL OR ("cancelledAt" IS NULL AND "closedAt" >= "startsAt"));
ALTER TABLE "Attendance" ADD CHECK ((result = 'PRESENT') = ("evidenceId" IS NOT NULL));
ALTER TABLE "Assignment" ADD CHECK ("dueAt" > "publishedAt");
ALTER TABLE "Submission" ADD CHECK (("completedAt" IS NULL) = ("reviewerId" IS NULL)
  AND ("completedAt" IS NULL OR "completedAt" >= "submittedAt"));

COMMIT;
