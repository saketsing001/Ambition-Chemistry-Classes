-- Run with psql -v ON_ERROR_STOP=1 against an isolated development database.
BEGIN;
DO $test$
DECLARE
  a uuid := gen_random_uuid();
  g uuid := gen_random_uuid();
  s uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  first_choice uuid := gen_random_uuid();
  next_choice uuid := gen_random_uuid();
  e uuid := gen_random_uuid();
  lesson uuid := gen_random_uuid();
  t timestamptz := now();
BEGIN
  INSERT INTO "Account" (id, "updatedAt") VALUES (a,t), (g,t);
  INSERT INTO "Student" (id,"accountId",name,"fatherName",level,"updatedAt")
    VALUES (s,a,'Fixture','Fixture','CLASS_11',t);
  INSERT INTO "GuardianLink" VALUES (gen_random_uuid(),s,g,t,NULL);
  BEGIN
    INSERT INTO "GuardianLink" VALUES (gen_random_uuid(),s,g,t,NULL);
    RAISE EXCEPTION 'duplicate guardian link accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  INSERT INTO "Batch" (id,name,level,timing,"startsOn","timeZone","updatedAt")
    VALUES (b,'Fixture','CLASS_11','Morning',current_date,'Asia/Kolkata',t);
  INSERT INTO "Selection" (id,"studentId","batchId") VALUES (first_choice,s,b);
  BEGIN
    INSERT INTO "Selection" (id,"studentId","batchId") VALUES (next_choice,s,b);
    RAISE EXCEPTION 'duplicate selection accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  UPDATE "Selection" SET "closedAt" = t WHERE id = first_choice;
  INSERT INTO "Selection" (id,"studentId","batchId") VALUES (next_choice,s,b);
  INSERT INTO "Enrollment" (id,"selectionId","studentId","batchId","startsAt","endsAt")
    VALUES (e,first_choice,s,b,t,t + interval '1 day');
  BEGIN
    INSERT INTO "Enrollment" (id,"selectionId","studentId","batchId","startsAt")
      VALUES (gen_random_uuid(),next_choice,s,b,t);
    RAISE EXCEPTION 'overlap accepted';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  INSERT INTO "Enrollment" (id,"selectionId","studentId","batchId","startsAt")
    VALUES (gen_random_uuid(),next_choice,s,b,t + interval '1 day');
  BEGIN
    INSERT INTO "ClassSession" (id,"batchId","startsAt","closesAt","locationPolicyVersion")
      VALUES (lesson,b,t,t,'fixture');
    RAISE EXCEPTION 'empty class window accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO "ClassSession" (id,"batchId","startsAt","closesAt","locationPolicyVersion")
    VALUES (lesson,b,t,t + interval '1 hour','fixture');
  BEGIN
    INSERT INTO "Attendance" ("sessionId","enrollmentId","batchId",result)
      VALUES (lesson,e,b,'PRESENT');
    RAISE EXCEPTION 'missing evidence accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "FeePlan" (id,"batchId",kind,version,"totalPaise")
      VALUES (gen_random_uuid(),b,'ONE_TIME',1,0);
    RAISE EXCEPTION 'zero fee accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END
$test$;
ROLLBACK;
