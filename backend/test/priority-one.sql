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
  other_batch uuid := gen_random_uuid();
  plan uuid := gen_random_uuid();
  homework uuid := gen_random_uuid();
  file_id uuid := gen_random_uuid();
  e uuid := gen_random_uuid();
  lesson uuid := gen_random_uuid();
  t timestamptz := now();
BEGIN
  INSERT INTO "Account" (id, name) VALUES (a,'Fixture'), (g,NULL);
  INSERT INTO "Student" (id,"accountId","fatherName",level,"schoolName","dateOfBirth")
    VALUES (s,a,'Fixture','CLASS_11','Test school',DATE '2008-01-01');
  INSERT INTO "GuardianLink" (id,"studentId","guardianId","verifiedAt",relation)
    VALUES (gen_random_uuid(),s,g,t,'MOTHER');
  BEGIN
    INSERT INTO "GuardianLink" (id,"studentId","guardianId","verifiedAt",relation)
      VALUES (gen_random_uuid(),s,g,t,'OTHER');
    RAISE EXCEPTION 'duplicate guardian link accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  INSERT INTO "Batch" (id,name,level,medium,"defaultStartTime","defaultEndTime","defaultWeekdays","startsOn","timeZone","updatedAt")
    VALUES (b,'Fixture','CLASS_11','ENGLISH',TIME '07:00:00',TIME '08:00:00',ARRAY['MON','WED','FRI']::"Weekday"[],current_date,'Asia/Kolkata',t);
  INSERT INTO "Batch" (id,name,level,medium,"defaultStartTime","defaultEndTime","defaultWeekdays","startsOn","timeZone")
    VALUES (other_batch,'Fixture','CLASS_11','HINDI',TIME '17:00:00',TIME '18:00:00',ARRAY['TUE','THU','SAT']::"Weekday"[],current_date,'Asia/Kolkata');
  INSERT INTO "FeePlan" (id,"batchId",kind,version,"totalPaise")
    VALUES (plan,other_batch,'ONE_TIME',1,100);
  BEGIN
    INSERT INTO "Enrollment" (id,"studentId","batchId","planId") VALUES (first_choice,s,b,plan);
    RAISE EXCEPTION 'cross-batch fee plan accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  INSERT INTO "Enrollment" (id,"studentId","batchId") VALUES (first_choice,s,b);
  BEGIN
    INSERT INTO "Enrollment" (id,"studentId","batchId") VALUES (next_choice,s,b);
    RAISE EXCEPTION 'duplicate selection accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  UPDATE "Enrollment" SET "closedAt" = t WHERE id = first_choice;
  INSERT INTO "Enrollment" (id,"studentId","batchId") VALUES (next_choice,s,b);
  BEGIN
    UPDATE "Enrollment" SET "endsAt" = t WHERE id = next_choice;
    RAISE EXCEPTION 'pending choice accepted an end time';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  UPDATE "Enrollment" SET "startsAt" = t, "endsAt" = t + interval '1 day' WHERE id = next_choice;
  BEGIN
    INSERT INTO "Enrollment" (id,"studentId","batchId","startsAt") VALUES (e,s,b,t);
    RAISE EXCEPTION 'overlap accepted';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  INSERT INTO "Enrollment" (id,"studentId","batchId","startsAt")
    VALUES (e,s,b,t + interval '1 day');
  BEGIN
    INSERT INTO "ClassSession" (id,"batchId","startsAt","endsAt","closesAt","locationPolicyVersion")
      VALUES (lesson,b,t,t + interval '1 hour',t,'fixture');
    RAISE EXCEPTION 'empty class window accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "ClassSession" (id,"batchId","startsAt","endsAt","closesAt","locationPolicyVersion")
      VALUES (lesson,b,t,t,t + interval '1 hour','fixture');
    RAISE EXCEPTION 'invalid endsAt accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO "ClassSession" (id,"batchId","startsAt","endsAt","closesAt","locationPolicyVersion")
    VALUES (lesson,b,t,t + interval '1 hour',t + interval '1 hour','fixture');
  BEGIN
    INSERT INTO "ClassSession" (id,"batchId","startsAt","endsAt","closesAt","locationPolicyVersion")
      VALUES (gen_random_uuid(),b,t + interval '30 minutes',t + interval '90 minutes',t + interval '90 minutes','fixture');
    RAISE EXCEPTION 'overlapping batch session accepted';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO "Attendance" ("sessionId","enrollmentId","batchId",result)
      VALUES (lesson,next_choice,b,'PRESENT');
    RAISE EXCEPTION 'missing evidence accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO "Enrollment" (id,"studentId","batchId") VALUES (gen_random_uuid(),s,b) RETURNING id INTO first_choice;
  BEGIN
    INSERT INTO "Attendance" ("sessionId","enrollmentId","batchId",result)
      VALUES (lesson,first_choice,b,'ABSENT');
    RAISE EXCEPTION 'attendance accepted for pending selection';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO "Attendance" ("sessionId","enrollmentId","batchId",result)
    VALUES (lesson,next_choice,b,'ABSENT');
  INSERT INTO "Assignment" (id,"batchId","authorId",title,instructions,"dueAt")
    VALUES (homework,b,g,'Fixture','Fixture',t + interval '1 hour');
  INSERT INTO "Asset" (id,"ownerId",purpose,"storageKey","mediaType",bytes)
    VALUES (file_id,a,'SUBMISSION',file_id::text,'application/pdf',1);
  BEGIN
    INSERT INTO "Submission" ("assignmentId","enrollmentId","batchId","assetId")
      VALUES (homework,first_choice,b,file_id);
    RAISE EXCEPTION 'submission accepted for pending selection';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO "Submission" ("assignmentId","enrollmentId","batchId","assetId")
    VALUES (homework,next_choice,b,file_id);
  BEGIN
    UPDATE "Enrollment" SET "startsAt" = NULL WHERE id = e;
    RAISE EXCEPTION 'membership reverted to pending';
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
