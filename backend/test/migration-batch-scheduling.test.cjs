const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
require('../prisma/local.cjs')

const REPO_ROOT = join(__dirname, '..', '..')
const MIGRATIONS_DIR = join(__dirname, '..', 'prisma', 'migrations')
const BASE_MIGRATIONS = [
  '202612250001_demo',
  '202612250002_priority_one',
  '202612250003_p1_v3',
].map(name => readFileSync(join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8'))
const SCHEDULING_MIGRATION = readFileSync(
  join(MIGRATIONS_DIR, '202612250004_batch_scheduling', 'migration.sql'),
  'utf8',
)

function psql(dbName, sql) {
  return execFileSync(
    'docker',
    ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'ambition', '-d', dbName, '-v', 'ON_ERROR_STOP=1', '-t', '-A'],
    { cwd: REPO_ROOT, input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] },
  )
}

function withV3Database(fn) {
  const dbName = 'ambition_mig_test_' + randomBytes(8).toString('hex')
  psql('ambition_dev', `CREATE DATABASE "${dbName}";`)
  try {
    for (const sql of BASE_MIGRATIONS) {
      psql(dbName, sql)
    }
    fn(dbName)
  } finally {
    psql('ambition_dev', `DROP DATABASE IF EXISTS "${dbName}";`)
  }
}

test('202612250004_batch_scheduling migrates empty v3 database automatically', () => {
  withV3Database(dbName => {
    psql(dbName, SCHEDULING_MIGRATION)
    const cols = psql(
      dbName,
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'Batch' AND column_name IN ('medium','defaultStartTime','defaultEndTime','defaultWeekdays','endsOn','timing')
       ORDER BY column_name;`,
    ).trim().split(/\r?\n/)
    assert.deepEqual(cols, ['defaultEndTime', 'defaultStartTime', 'defaultWeekdays', 'endsOn', 'medium'])
  })
})

test('202612250004_batch_scheduling preserves explicit medium/weekdays and exact minutes for populated v3 batches', () => {
  withV3Database(dbName => {
    const b1 = '00000000-0000-4000-8000-000000000101'
    const b2 = '00000000-0000-4000-8000-000000000102'
    const b3 = '00000000-0000-4000-8000-000000000103'
    const s1 = '00000000-0000-4000-8000-000000000201'

    psql(
      dbName,
      `INSERT INTO "Batch" (id, name, level, timing, "startsOn", "timeZone") VALUES
        ('${b1}', 'Morning Exact', 'CLASS_11', '07:30-08:45', DATE '2027-01-04', 'Asia/Kolkata'),
        ('${b2}', 'Evening Prefixed', 'CLASS_12', 'Sample 16:15 - 17:30', DATE '2027-01-04', 'Asia/Kolkata'),
        ('${b3}', 'Single Digit Minute', 'DROPPER', '09:05-10:05', DATE '2027-01-04', 'Asia/Kolkata');
       INSERT INTO "ClassSession" (id, "batchId", "startsAt", "closesAt", "locationPolicyVersion")
       VALUES ('${s1}', '${b1}', TIMESTAMPTZ '2027-01-04T02:00:00Z', TIMESTAMPTZ '2027-01-04T03:00:00Z', 'v1');
       CREATE TYPE "Medium" AS ENUM ('HINDI', 'ENGLISH');
       CREATE TYPE "Weekday" AS ENUM ('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN');
       ALTER TABLE "Batch" ADD COLUMN "medium" "Medium", ADD COLUMN "defaultWeekdays" "Weekday"[];
       UPDATE "Batch" SET "medium" = 'HINDI', "defaultWeekdays" = ARRAY['MON','WED','FRI']::"Weekday"[] WHERE id = '${b1}';
       UPDATE "Batch" SET "medium" = 'ENGLISH', "defaultWeekdays" = ARRAY['TUE','THU','SAT']::"Weekday"[] WHERE id = '${b2}';
       UPDATE "Batch" SET "medium" = 'HINDI', "defaultWeekdays" = ARRAY['MON','TUE','WED','THU','FRI']::"Weekday"[] WHERE id = '${b3}';`,
    )

    psql(dbName, SCHEDULING_MIGRATION)

    const batchesOut = psql(
      dbName,
      `SELECT id || '|' || "defaultStartTime"::text || '|' || "defaultEndTime"::text || '|' || medium::text || '|' || "defaultWeekdays"::text
       FROM "Batch" ORDER BY id;`,
    ).trim().split(/\r?\n/)
    assert.deepEqual(batchesOut, [
      `${b1}|07:30:00|08:45:00|HINDI|{MON,WED,FRI}`,
      `${b2}|16:15:00|17:30:00|ENGLISH|{TUE,THU,SAT}`,
      `${b3}|09:05:00|10:05:00|HINDI|{MON,TUE,WED,THU,FRI}`,
    ])

    const sessionOut = psql(
      dbName,
      `SELECT id || '|' || to_char("startsAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '|' ||
              to_char("endsAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '|' ||
              to_char("closesAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '|' ||
              COALESCE("teacherId"::text, 'NULL') || '|' || COALESCE("teachingAssignmentId"::text, 'NULL')
       FROM "ClassSession" WHERE id = '${s1}';`,
    ).trim()
    assert.equal(sessionOut, `${s1}|2027-01-04T02:00:00Z|2027-01-04T03:00:00Z|2027-01-04T03:00:00Z|NULL|NULL`)

    const timingCol = psql(
      dbName,
      `SELECT count(*) FROM information_schema.columns WHERE table_name = 'Batch' AND column_name = 'timing';`,
    ).trim()
    assert.equal(timingCol, '0')
  })
})

test('202612250004_batch_scheduling aborts when populated rows lack explicit medium/defaultWeekdays backfill', () => {
  withV3Database(dbName => {
    const id = '00000000-0000-4000-8000-000000000401'
    psql(
      dbName,
      `INSERT INTO "Batch" (id, name, level, timing, "startsOn", "timeZone")
       VALUES ('${id}', 'No Backfill', 'CLASS_11', '07:30-08:30', DATE '2027-01-04', 'Asia/Kolkata');`,
    )

    assert.throws(
      () => psql(dbName, SCHEDULING_MIGRATION),
      err => {
        const stderr = String(err.stderr || err.message || '')
        assert.match(stderr, /explicit backfill for medium and defaultWeekdays/)
        return true
      },
    )

    // Still untouched.
    assert.equal(psql(dbName, `SELECT timing FROM "Batch" WHERE id = '${id}';`).trim(), '07:30-08:30')

    // Also aborts if columns exist with NULL / empty values.
    psql(
      dbName,
      `CREATE TYPE "Medium" AS ENUM ('HINDI', 'ENGLISH');
       CREATE TYPE "Weekday" AS ENUM ('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN');
       ALTER TABLE "Batch" ADD COLUMN "medium" "Medium", ADD COLUMN "defaultWeekdays" "Weekday"[];`,
    )
    assert.throws(
      () => psql(dbName, SCHEDULING_MIGRATION),
      err => {
        const stderr = String(err.stderr || err.message || '')
        assert.match(stderr, /missing valid medium or defaultWeekdays backfill/)
        assert.match(stderr, new RegExp(id))
        return true
      },
    )
  })
})

test('202612250004_batch_scheduling aborts cleanly on unsupported or ambiguous legacy timing strings', () => {
  const unsupportedTimings = [
    'Morning',
    '4 PM - 5 PM',
    '08:30-09:30 PM',
    '08:30-09:30PM',
    '08:30am-09:30am',
    '08:30-09:30 a.m.',
    '08:30-09:30,16:00-17:00',
    '08:30-09:30/16:00-17:00',
    '07:30-08:30 / 16:00-17:00',
    '07:30-08:45, 09:00',
    '07:30-07:30',
    '23:30-00:30',
    '8:30-09:30',
    '107:30-08:45',
    '07:30-08:459',
  ]

  for (const timing of unsupportedTimings) {
    withV3Database(dbName => {
      const id = '00000000-0000-4000-8000-000000000301'
      const escaped = timing.replace(/'/g, "''")
      psql(
        dbName,
        `INSERT INTO "Batch" (id, name, level, timing, "startsOn", "timeZone")
         VALUES ('${id}', 'Legacy Bad', 'CLASS_11', '${escaped}', DATE '2027-01-04', 'Asia/Kolkata');`,
      )

      assert.throws(
        () => psql(dbName, SCHEDULING_MIGRATION),
        err => {
          const stderr = String(err.stderr || err.message || '')
          assert.match(stderr, /Cannot migrate Batch\.timing/)
          assert.match(stderr, new RegExp(id))
          return true
        },
        `Expected migration failure for legacy timing "${timing}"`,
      )

      const row = psql(dbName, `SELECT timing FROM "Batch" WHERE id = '${id}';`).trim()
      assert.equal(row, timing)
    })
  }
})
