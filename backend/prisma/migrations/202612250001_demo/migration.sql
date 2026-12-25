-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "DemoUser" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "batchId" TEXT,
    "guardianId" TEXT,

    CONSTRAINT "DemoUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DemoBatch" (
    "id" TEXT NOT NULL,
    "classLevel" TEXT NOT NULL,

    CONSTRAINT "DemoBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DemoAssignment" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,

    CONSTRAINT "DemoAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DemoSubmission" (
    "assignmentId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "status" TEXT NOT NULL,

    CONSTRAINT "DemoSubmission_pkey" PRIMARY KEY ("assignmentId","studentId")
);

-- CreateTable
CREATE TABLE "DemoAttendance" (
    "studentId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "present" BOOLEAN NOT NULL,

    CONSTRAINT "DemoAttendance_pkey" PRIMARY KEY ("studentId","day")
);

-- CreateTable
CREATE TABLE "DemoNotice" (
    "id" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "message" TEXT NOT NULL,

    CONSTRAINT "DemoNotice_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "DemoUser" ADD CONSTRAINT "DemoUser_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "DemoBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoUser" ADD CONSTRAINT "DemoUser_guardianId_fkey" FOREIGN KEY ("guardianId") REFERENCES "DemoUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoAssignment" ADD CONSTRAINT "DemoAssignment_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "DemoBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoSubmission" ADD CONSTRAINT "DemoSubmission_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "DemoAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoSubmission" ADD CONSTRAINT "DemoSubmission_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "DemoUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoAttendance" ADD CONSTRAINT "DemoAttendance_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "DemoUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoNotice" ADD CONSTRAINT "DemoNotice_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "DemoUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
