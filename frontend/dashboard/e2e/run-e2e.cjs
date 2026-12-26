'use strict'

/**
 * Reproducible Playwright E2E regression runner for Ambition Chemistry Classes
 * staff dashboard.
 *
 * Security & isolation:
 * - Zero repo manifest edits: loads `playwright-core` from PLAYWRIGHT_CORE_PATH
 *   (or temp fallback outside the repo) and Chromium from CHROME_PATH / cache.
 * - Creates and drops a disposable PostgreSQL DB matching /^ambition_auth_test_[0-9a-f]{16}$/.
 * - Never touches or resets `ambition_dev`.
 * - Ephemeral random AUTH_SECRET / STUDENT_CONTACT_KEY per run; never logs OTPs,
 *   cookies, tokens, or secrets.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { randomBytes, randomUUID } = require('node:crypto')
const { spawn } = require('node:child_process')
const fixtures = require('./fixtures.cjs')

const DASHBOARD_DIR = path.resolve(__dirname, '..')
const REPO_ROOT = path.resolve(DASHBOARD_DIR, '../..')
const BACKEND_DIR = path.join(REPO_ROOT, 'backend')

const API_PORT = Number(process.env.E2E_API_PORT || 4000)
const WEB_PORT = Number(process.env.E2E_WEB_PORT || 3000)
const INBOX_PORT = Number(process.env.E2E_INBOX_PORT || 14025)
const API_BASE = `http://127.0.0.1:${API_PORT}/v1`
const WEB_BASE = `http://127.0.0.1:${WEB_PORT}`
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR ? path.resolve(process.env.E2E_SCREENSHOT_DIR) : null

function resolvePlaywrightCore() {
  const candidates = [
    process.env.PLAYWRIGHT_CORE_PATH,
    'playwright-core',
    process.env.TEMP ? path.join(process.env.TEMP, 'ambition-qa-pw/node_modules/playwright-core') : null,
  ].filter(Boolean)
  for (const candidate of candidates) {
    try {
      return require(candidate)
    } catch {}
  }
  throw new Error(
    'playwright-core not found. Set PLAYWRIGHT_CORE_PATH or install in a temp dir: npm --prefix "$env:TEMP\\ambition-qa-pw" install --no-save playwright-core',
  )
}

function resolveChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1255/chrome-win64/chrome.exe')
      : null,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
  ].filter(Boolean)
  return candidates.find(p => fs.existsSync(p))
}

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL
  const envPath = path.join(BACKEND_DIR, '.env')
  if (!fs.existsSync(envPath)) throw new Error('DATABASE_URL missing and backend/.env not found')
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const t = line.trim()
    if (!t.startsWith('DATABASE_URL=')) continue
    return t.slice('DATABASE_URL='.length).trim().replace(/^["']|["']$/g, '')
  }
  throw new Error('DATABASE_URL not found in backend/.env')
}

async function waitForHttp(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url)
      if (r.ok) return
    } catch {}
    await new Promise(r => setTimeout(r, 300))
  }
  throw new Error(`Timed out waiting for ${url}`)
}

function localDateOffsetIso(daysOffset, timeZone = 'Asia/Kolkata') {
  const d = new Date(Date.now() + daysOffset * 86_400_000)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d)
  const get = t => parts.find(p => p.type === t)?.value
  return new Date(`${get('year')}-${get('month')}-${get('day')}T00:00:00.000Z`)
}

function samplePdfBuffer() {
  return Buffer.from(
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n190\n%%EOF\n',
    'utf8',
  )
}

async function apiGet(page, suffix) {
  return page.evaluate(async url => {
    const r = await fetch(url, { credentials: 'include' })
    const text = await r.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch {}
    return { status: r.status, json, cacheControl: r.headers.get('cache-control') }
  }, `/api/v1${suffix}`)
}

async function loginViaUi(page, role, phone, expectedBadge) {
  await page.goto(`${WEB_BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: role === 'ADMIN' ? 'Admin' : 'Teacher', exact: true }).click()
  await page.getByLabel('Mobile number').fill(phone)
  await page.getByRole('button', { name: 'Send verification code' }).click()
  await page.getByLabel('6-digit verification code').waitFor({ state: 'visible', timeout: 10000 })
  await new Promise(r => setTimeout(r, 250))
  const code = await fixtures.fetchLocalOtp(INBOX_PORT, phone)
  await page.getByLabel('6-digit verification code').fill(code)
  await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await page.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 15000 })
  await page.waitForLoadState('networkidle')
  await page.getByText(expectedBadge, { exact: true }).first().waitFor({ state: 'visible', timeout: 10000 })
}

async function run() {
  const { chromium } = resolvePlaywrightCore()
  const executablePath = resolveChromeExecutable()
  if (SCREENSHOT_DIR) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })

  let dbHandle = null
  let app = null
  let nextProc = null
  let browser = null
  let storageDir = null

  const results = []
  const pageErrors = []
  const overflows = []
  const record = (id, pass, type, detail) => {
    results.push({ id, status: pass ? 'PASS' : 'FAIL', type, detail })
    console.log(`[${pass ? 'PASS' : 'FAIL'}] ${id} (${type}): ${detail}`)
  }
  const checkOverflow = async (page, label) => {
    const d = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }))
    if (d.sw > d.iw + 1) overflows.push({ label, ...d })
    return d.sw <= d.iw + 1
  }
  const maybeShot = async (page, name) => {
    if (SCREENSHOT_DIR) await page.screenshot({ path: path.join(SCREENSHOT_DIR, name), fullPage: false })
  }

  try {
    process.env.DATABASE_URL = loadDatabaseUrl()
    dbHandle = await fixtures.createDisposableDatabase(BACKEND_DIR)
    storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ambition-e2e-files-'))
    const authSecret = randomBytes(32).toString('hex')

    Object.assign(process.env, {
      DATABASE_URL: dbHandle.databaseUrl,
      NODE_ENV: 'test',
      OTP_PROVIDER: 'local',
      OTP_INBOX_PORT: String(INBOX_PORT),
      AUTH_SECRET: authSecret,
      STUDENT_CONTACT_KEY: randomBytes(32).toString('hex'),
      OTP_RESEND_SECONDS: '2',
      OTP_MAX_ATTEMPTS: '5',
      OTP_EXPIRY_SECONDS: '300',
      FILE_STORAGE_PROVIDER: 'local',
      LOCAL_STORAGE_DIR: storageDir,
    })

    const { createApp } = require(path.join(BACKEND_DIR, 'dist/app'))
    const { PrismaService } = require(path.join(BACKEND_DIR, 'dist/database/prisma.service'))
    const { FilePurpose, Level, Medium, Result, Role, Weekday } = require(
      path.join(BACKEND_DIR, 'dist/generated/prisma/client'),
    )

    app = await createApp()
    await app.listen(API_PORT, '127.0.0.1')
    const db = app.get(PrismaService)
    await waitForHttp(`${API_BASE}/health`)

    const seeded = await fixtures.seedQaFixtures(db, authSecret)
    const assignmentMorningId = seeded.assignmentsMap.morning

    // Extra active-batch KPI fixtures: archived-only student, future batch, expired batch
    const makeBatchStudent = async (name, batchId) => {
      const acc = await db.account.create({
        data: {
          name,
          email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.test`,
          phoneLookup: randomBytes(16).toString('hex'),
          verifiedAt: new Date(),
          grants: { create: { role: Role.STUDENT, grantedAt: new Date() } },
        },
      })
      const st = await db.student.create({
        data: { accountId: acc.id, fatherName: 'Fictional Parent', level: Level.DROPPER },
      })
      await db.enrollment.create({
        data: { studentId: st.id, batchId, startsAt: new Date('2026-12-01T00:00:00Z') },
      })
      return st
    }
    const batchFuture = await db.batch.create({
      data: {
        name: 'Future Start Batch',
        level: Level.CLASS_11,
        medium: Medium.ENGLISH,
        defaultStartTime: new Date(Date.UTC(1970, 0, 1, 9, 0)),
        defaultEndTime: new Date(Date.UTC(1970, 0, 1, 10, 0)),
        defaultWeekdays: [Weekday.MON],
        startsOn: localDateOffsetIso(3),
        timeZone: 'Asia/Kolkata',
      },
    })
    const batchExpired = await db.batch.create({
      data: {
        name: 'Expired Past Batch',
        level: Level.CLASS_12,
        medium: Medium.ENGLISH,
        defaultStartTime: new Date(Date.UTC(1970, 0, 1, 11, 0)),
        defaultEndTime: new Date(Date.UTC(1970, 0, 1, 12, 0)),
        defaultWeekdays: [Weekday.TUE],
        startsOn: localDateOffsetIso(-30),
        endsOn: localDateOffsetIso(-2),
        timeZone: 'Asia/Kolkata',
      },
    })
    await makeBatchStudent('Arch Only', seeded.batches.archived)
    await makeBatchStudent('Future Only', batchFuture.id)
    await makeBatchStudent('Expired Only', batchExpired.id)

    // Today's upcoming session so Overview Manage -> Timetable modal works
    const nowMs = Date.now()
    const upStart = new Date(nowMs + 45 * 60_000)
    const upEnd = new Date(nowMs + 105 * 60_000)
    await db.classSession.create({
      data: {
        batchId: seeded.batches.morning,
        teacherId: seeded.accounts.teacherA,
        teachingAssignmentId: assignmentMorningId,
        startsAt: upStart,
        endsAt: upEnd,
        closesAt: upEnd,
        locationPolicyVersion: 'v1',
      },
    })
    await db.announcement.create({
      data: {
        authorId: seeded.accounts.admin,
        title: 'Weekend doubt clinic',
        body: 'Fictional revision session notice.',
        batchTargets: { create: [{ batchId: seeded.batches.morning }] },
      },
    })

    // Start Next.js production server
    const nextBin = path.join(DASHBOARD_DIR, 'node_modules/next/dist/bin/next')
    nextProc = spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', String(WEB_PORT)], {
      cwd: DASHBOARD_DIR,
      env: { ...process.env, NODE_ENV: 'production', API_INTERNAL_URL: API_BASE, NEXT_PUBLIC_API_URL: API_BASE },
      stdio: 'ignore',
    })
    await waitForHttp(`${WEB_BASE}/health`)

    browser = await chromium.launch({ executablePath, headless: true })

    // Cold start must reach login even if staff verification never responds.
    {
      const cold = await browser.newContext({ javaScriptEnabled: false })
      const page = await cold.newPage()
      await page.goto(WEB_BASE)
      await page.waitForURL('**/login', { timeout: 5000 })
      record('AUTH-COLD', true, 'real-integration', 'signed-out root redirects before hydration')
      await cold.close()
    }

    // 1. AUTH-01: Signed-out redirect & open-redirect rejection
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } })
      const page = await ctx.newPage()
      page.on('pageerror', e => pageErrors.push('anon: ' + e.message))
      let ok = true
      for (const route of ['/', '/batches', '/students', '/attendance', '/progress', '/announcements']) {
        await page.goto(`${WEB_BASE}${route}`, { waitUntil: 'networkidle' })
        if (!page.url().includes('/login')) ok = false
      }
      await page.goto(`${WEB_BASE}/login?next=//example.invalid`, { waitUntil: 'networkidle' })
      const body = await page.textContent('body')
      record('AUTH-01', ok && !body.includes('Morning Alpha'), 'real-integration', `redirects=${ok}`)
      await ctx.close()
    }

    // 2. ADMIN CONTEXT: AUTH-02, ACTIVE-BATCH-01, OVR-01, DIR-PRIV-01, BAT-01..03, ATT-01, PRG-01, ANN-01, CWK-01, RESP-01
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 960 } })
    const adminPage = await adminCtx.newPage()
    adminPage.on('pageerror', e => pageErrors.push('admin: ' + e.message))

    await loginViaUi(adminPage, 'ADMIN', fixtures.PERSONAS.admin.phone, 'Admin')
    const cookies = await adminCtx.cookies(WEB_BASE)
    const sessionCookie = cookies.find(c => c.name === '__Host-ambition')
    const storageEmpty = await adminPage.evaluate(() => localStorage.length === 0 && sessionStorage.length === 0)
    await adminPage.reload({ waitUntil: 'networkidle' })
    record(
      'AUTH-02',
      Boolean(sessionCookie?.httpOnly && sessionCookie?.secure && storageEmpty),
      'real-integration',
      `cookieFound=${Boolean(sessionCookie)}, httpOnly=${sessionCookie?.httpOnly}, secure=${sessionCookie?.secure}, storageEmpty=${storageEmpty}`,
    )

    // A server restart can leave an existing browser with a cookie and a stalled session read.
    const stalledPage = await adminCtx.newPage()
    let stalledRequest
    await stalledPage.route('**/api/v1/me/session', route => { stalledRequest = route }, { times: 1 })
    await stalledPage.goto(WEB_BASE, { waitUntil: 'domcontentloaded' })
    await stalledPage.getByText('Unable to verify session').waitFor({ timeout: 15000 })
    await stalledRequest.abort().catch(() => {})
    await stalledPage.getByRole('button', { name: 'Retry', exact: true }).click()
    await stalledPage.getByRole('button', { name: 'View table' }).waitFor({ timeout: 5000 })
    record('AUTH-RESTART', true, 'mocked-fault-injection', 'stalled verification times out and retry restores dashboard')
    await stalledPage.close()

    // ACTIVE-BATCH-01 (Finding #3): future, expired, and archived batches excluded!
    await adminPage.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' })
    await adminPage.waitForTimeout(600)
    const ov = await apiGet(adminPage, '/staff/overview')
    // Running unarchived batches: Morning Alpha + Evening Unavailable = 2
    // Active students in running batches: sFifty, sAbsent, sZero, sUnavail = 4 (excludes Arch Only, Future Only, Expired Only)
    const activeBatchOk = ov.json?.counts?.activeBatchCount === 2 && ov.json?.counts?.activeStudentCount === 4
    record(
      'ACTIVE-BATCH-01',
      activeBatchOk,
      'real-integration',
      `activeBatchCount=${ov.json?.counts?.activeBatchCount} (expected 2), activeStudentCount=${ov.json?.counts?.activeStudentCount} (expected 4)`,
    )

    // OVR-01: View table toggle + Manage -> Timetable modal + responsive overflow
    await adminPage.getByRole('button', { name: 'View table' }).click()
    await adminPage.getByRole('button', { name: 'Show chart' }).waitFor({ state: 'visible', timeout: 5000 })
    await adminPage.getByRole('button', { name: 'Show chart' }).click()
    for (const vp of fixtures.VIEWPORTS) {
      await adminPage.setViewportSize({ width: vp.width, height: vp.height })
      await adminPage.waitForTimeout(150)
      await checkOverflow(adminPage, `overview-${vp.name}`)
    }
    await adminPage.setViewportSize({ width: 1440, height: 960 })
    await maybeShot(adminPage, 'overview-admin-1440x960.png')
    const manageLink = adminPage.getByRole('link', { name: /manage/i }).first()
    let manageOpened = false
    if (await manageLink.isVisible().catch(() => false)) {
      await manageLink.click()
      await adminPage.waitForLoadState('networkidle')
      await adminPage.waitForTimeout(500)
      manageOpened = await adminPage.getByRole('dialog').isVisible().catch(() => false)
      if (manageOpened) await adminPage.keyboard.press('Escape')
    }
    record('OVR-01', manageOpened, 'real-integration', `chartToggle=true, manageAutoModal=${manageOpened}`)

    // DIR-PRIV-01 (Finding #1): Student search privacy — NO email/phone/search= in URL or query keys!
    await adminPage.goto(`${WEB_BASE}/students`, { waitUntil: 'networkidle' })
    await adminPage.waitForTimeout(400)
    const searchInput = adminPage.getByRole('searchbox').or(adminPage.getByPlaceholder(/search/i)).first()
    await searchInput.fill(fixtures.PERSONAS.studentFifty.email)
    await adminPage.waitForTimeout(600)
    const emailUrlClean = await adminPage.evaluate(
      email => !window.location.search.includes('search=') && !window.location.href.includes(email),
      fixtures.PERSONAS.studentFifty.email,
    )
    const emailMatched = (await adminPage.textContent('main')).includes('Aarav Fifty')
    await searchInput.fill(fixtures.PERSONAS.studentFifty.phone)
    await adminPage.waitForTimeout(600)
    const phoneUrlClean = await adminPage.evaluate(
      phone => !window.location.search.includes('search=') && !window.location.href.includes(encodeURIComponent(phone)),
      fixtures.PERSONAS.studentFifty.phone,
    )
    const phoneMatched = (await adminPage.textContent('main')).includes('Aarav Fifty')
    fixtures.assertNoForbiddenKeys((await apiGet(adminPage, '/staff/students')).json, '/staff/students')
    record(
      'DIR-PRIV-01',
      emailUrlClean && emailMatched && phoneUrlClean && phoneMatched,
      'real-integration',
      `emailUrlClean=${emailUrlClean}, emailMatched=${emailMatched}, phoneUrlClean=${phoneUrlClean}, phoneMatched=${phoneMatched}`,
    )

    // Exercise the real admin form and a fresh calendar read, independently of the API tests.
    await adminPage.goto(`${WEB_BASE}/batches`)
    await adminPage.getByRole('button', { name: 'New batch' }).click()
    const dialog = adminPage.getByRole('dialog')
    await dialog.getByLabel('Batch name').fill('Class 11 Hindi Morning')
    await dialog.getByLabel('Medium').selectOption('HINDI')
    await dialog.getByLabel('Default class start time').fill('07:00')
    await dialog.getByLabel('Default class end time').fill('08:00')
    await dialog.getByLabel('Starts on').fill('2027-01-04')
    await dialog.getByLabel('Ends on').fill('2027-03-31')
    const until = dialog.getByLabel('Generate classes until')
    const defaultEnd = await until.inputValue()
    const defaultFrom = await dialog.getByLabel('Generate classes from').inputValue()
    await until.fill('2027-01-08')
    const everyDay = dialog.getByRole('button', { name: 'Every day' })
    await everyDay.click()
    await dialog.getByText('5 classes', { exact: true }).waitFor()
    await dialog.getByText('Tue', { exact: true }).click()
    await dialog.getByText('Thu', { exact: true }).click()
    await dialog.getByText('Sat', { exact: true }).click()
    await dialog.getByText('Sun', { exact: true }).click()
    await dialog.getByLabel('Search teachers').fill('tarun')
    await dialog.getByRole('button', { name: fixtures.PERSONAS.teacherA.name }).click()
    const holiday = dialog.getByRole('group', { name: 'Exclude holidays' }).getByRole('button').nth(1)
    await holiday.click()
    await holiday.click()
    await dialog.getByText('3 classes', { exact: true }).waitFor()
    await holiday.click()
    await dialog.getByText('2 classes', { exact: true }).waitFor()
    await maybeShot(adminPage, 'batch-create-initial-schedule.png')
    await dialog.getByRole('button', { name: 'Create batch', exact: true }).click()
    await adminPage.waitForURL(/\/batches\/[^/]+\?tab=timetable&month=2027-01/, { timeout: 10000 })
    await adminPage.reload({ waitUntil: 'networkidle' })
    const slots = adminPage.locator('.amb-cal-slot-time')
    await slots.first().waitFor({ timeout: 5000 })
    const times = await slots.allTextContents()
    const createdId = new URL(adminPage.url()).pathname.split('/').pop()
    const detail = await apiGet(adminPage, `/staff/batches/${createdId}`)
    const teachers = detail.json?.teachers ?? []
    record('BAT-CREATE-UI',
      defaultFrom === '2027-01-04' && defaultEnd === '2027-03-31' && times.length === 2 &&
      times.every(time => /0?7:00.*0?8:00/i.test(time)) &&
      detail.json?.medium === 'HINDI' && teachers.length === 1 && teachers[0].id === seeded.accounts.teacherA,
      'real-integration', `defaultUntil=${defaultEnd}, classes=${times.length}, teachers=${teachers.length}`)
    await maybeShot(adminPage, 'batch-created-timetable.png')

    await slots.last().click()
    await dialog.getByRole('button', { name: 'Reschedule', exact: true }).click()
    await dialog.getByRole('button', { name: 'Repeat over dates' }).click()
    await dialog.getByLabel('From date').fill('2027-01-08')
    await dialog.getByLabel('To date (inclusive)').fill('2027-01-13')
    await dialog.getByRole('button', { name: 'Generate 2 classes' }).click()
    await dialog.waitFor({ state: 'hidden', timeout: 10000 })
    await adminPage.reload({ waitUntil: 'networkidle' })
    await slots.nth(3).waitFor({ timeout: 5000 })
    record('BAT-REPEAT-UI', (await slots.count()) === 4, 'real-integration', 'original preserved, two new classes')

    // BAT-01..03: direct API create -> bulk -> holiday -> extra -> conflict -> reschedule -> cancel
    const batchRes = await adminPage.evaluate(async body => {
      const r = await fetch('/api/v1/staff/batches', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'e2e-bat-01' },
        body: JSON.stringify(body),
      })
      return { status: r.status, json: await r.json() }
    }, fixtures.BATCH_PAYLOADS.createMorningSample)
    const bid = batchRes.json?.id
    const bulkRes = await adminPage.evaluate(async ({ id, body }) => {
      const r = await fetch(`/api/v1/staff/batches/${id}/sessions/bulk`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'e2e-bulk-01' },
        body: JSON.stringify(body),
      })
      return { status: r.status, json: await r.json() }
    }, { id: bid, body: fixtures.BATCH_PAYLOADS.bulkJanuarySample })
    const s0 = bulkRes.json?.sessions?.[0]
    const extraRes = await adminPage.evaluate(async ({ id, startsAt, endsAt }) => {
      const r = await fetch(`/api/v1/staff/batches/${id}/sessions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ startsAt, endsAt }),
      })
      return { status: r.status }
    }, { id: bid, startsAt: s0.endsAt, endsAt: new Date(Date.parse(s0.endsAt) + 3600_000).toISOString() })
    const conflictRes = await adminPage.evaluate(async ({ id, startsAt, endsAt }) => {
      const r = await fetch(`/api/v1/staff/batches/${id}/sessions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ startsAt: new Date(Date.parse(startsAt) + 1800_000).toISOString(), endsAt: new Date(Date.parse(endsAt) + 1800_000).toISOString() }),
      })
      return { status: r.status, json: await r.json() }
    }, { id: bid, startsAt: s0.startsAt, endsAt: s0.endsAt })
    const reschRes = await adminPage.evaluate(async ({ sid, startsAt, endsAt }) => {
      const r = await fetch(`/api/v1/staff/sessions/${sid}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ startsAt: new Date(Date.parse(startsAt) + 7200_000).toISOString(), endsAt: new Date(Date.parse(endsAt) + 7200_000).toISOString() }),
      })
      return { status: r.status, json: await r.json() }
    }, { sid: s0.id, startsAt: s0.startsAt, endsAt: s0.endsAt })
    const cancelRes = await adminPage.evaluate(async sid => {
      const r = await fetch(`/api/v1/staff/sessions/${sid}/cancel`, { method: 'POST' })
      return { status: r.status, json: await r.json() }
    }, s0.id)
    record(
      'BAT-01..03',
      batchRes.status === 201 &&
        bulkRes.json?.createdCount === 11 &&
        extraRes.status === 201 &&
        conflictRes.status === 409 &&
        reschRes.status === 200 &&
        Boolean(cancelRes.json?.cancelledAt),
      'real-integration',
      `bulk=${bulkRes.json?.createdCount}, extra=${extraRes.status}, conflict=${conflictRes.status}, resch=${reschRes.status}, cancel=${cancelRes.status}`,
    )

    // ATT-01 & PRG-01
    const dec10 = await apiGet(adminPage, `/staff/batches/${seeded.batches.morning}/attendance?date=2026-12-10`)
    const dec11 = await apiGet(adminPage, `/staff/batches/${seeded.batches.morning}/attendance?date=2026-12-11`)
    fixtures.assertNoForbiddenKeys(dec10.json, 'attendance dec10')
    const pUrl = id =>
      `/students/${id}/progress?from=${encodeURIComponent(fixtures.PROGRESS_WINDOW.from)}&until=${encodeURIComponent(fixtures.PROGRESS_WINDOW.until)}`
    const pFifty = await apiGet(adminPage, pUrl(seeded.students.fifty))
    const pZero = await apiGet(adminPage, pUrl(seeded.students.zero))
    const pUnavail = await apiGet(adminPage, pUrl(seeded.students.unavail))
    record(
      'ATT-01 & PRG-01',
      dec10.json?.sessions?.length === 3 &&
        dec11.json?.sessions?.length === 1 &&
        pFifty.json?.attendance?.percentage === 50 &&
        pFifty.json?.homework?.percentage === 50 &&
        pZero.json?.attendance?.percentage === 0 &&
        pUnavail.json?.attendance?.percentage === null,
      'real-integration',
      `dec10=${dec10.json?.sessions?.length}, dec11=${dec11.json?.sessions?.length}, fifty=50/50, zero=0, unavail=null`,
    )

    // ANN-01 & CWK-01
    const annBody = { title: 'E2E Holiday', body: 'Closed Sunday.', batchIds: [seeded.batches.morning], studentIds: [seeded.students.fifty, seeded.students.fifty] }
    const a1 = await adminPage.evaluate(async b => ({ status: (await fetch('/api/v1/staff/announcements', { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'e2e-ann-1' }, body: JSON.stringify(b) })).status }), annBody)
    const a2 = await adminPage.evaluate(async b => ({ status: (await fetch('/api/v1/staff/announcements', { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'e2e-ann-1' }, body: JSON.stringify(b) })).status }), annBody)
    const pdf = samplePdfBuffer()
    const up = await adminPage.evaluate(async arr => {
      const r = await fetch('/api/v1/assets?purpose=MATERIAL', { method: 'POST', headers: { 'content-type': 'application/pdf', 'idempotency-key': 'e2e-pdf-1' }, body: new Uint8Array(arr) })
      return { status: r.status, json: await r.json() }
    }, Array.from(pdf))
    const dlOk = up.status === 201
      ? await adminPage.evaluate(async id => {
          const r = await fetch(`/api/v1/assets/${id}/content`)
          return r.status === 200 && r.headers.get('x-content-type-options') === 'nosniff'
        }, up.json.id)
      : false
    record('ANN-01 & CWK-01', [200, 201].includes(a1.status) && [200, 201].includes(a2.status) && dlOk, 'real-integration', `ann=[${a1.status},${a2.status}], pdf=${up.status}, nosniff=${dlOk}`)

    // LOGOUT-FAIL-01 (Finding #2): Mock 503 on logout -> alert + Retry sign-out -> recover!
    await adminPage.goto(`${WEB_BASE}/students`, { waitUntil: 'networkidle' })
    let failLogout = true
    await adminPage.route('**/api/v1/auth/logout', route => {
      if (failLogout) {
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'AUTH_UNAVAILABLE', message: 'Simulated outage.' } }),
        })
      }
      return route.continue()
    })
    await adminPage.getByRole('button', { name: /sign out/i }).click()
    await adminPage.locator('main[role="alert"]').waitFor({ state: 'visible', timeout: 5000 })
    const stayedOnError = !adminPage.url().includes('/login')
    const privateHidden = !(await adminPage.textContent('body')).includes('Aarav Fifty')
    const retryBtn = adminPage.getByRole('button', { name: /retry sign-out/i })
    const hasRetry = await retryBtn.isVisible()
    failLogout = false
    if (hasRetry) {
      await retryBtn.click()
      await adminPage.waitForURL(u => u.pathname.startsWith('/login'), { timeout: 10000 })
    }
    await adminPage.unroute('**/api/v1/auth/logout')
    const sessionAfterRetry = (await apiGet(adminPage, '/me/session')).status
    record(
      'LOGOUT-FAIL-01',
      stayedOnError && privateHidden && hasRetry && sessionAfterRetry === 401,
      'mocked-fault-injection',
      `stayedOnAlert=${stayedOnError}, privateHidden=${privateHidden}, retryShown=${hasRetry}, sessionAfterRetry=${sessionAfterRetry}`,
    )

    // 401 already-expired logout redirects cleanly to /login
    await loginViaUi(adminPage, 'ADMIN', fixtures.PERSONAS.admin.phone, 'Admin')
    await adminPage.route('**/api/v1/auth/logout', route =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'INVALID_SESSION', message: 'Expired.' } }) }),
    )
    await adminPage.getByRole('button', { name: /sign out/i }).click()
    await adminPage.waitForURL(u => u.pathname.startsWith('/login'), { timeout: 10000 })
    await adminPage.unroute('**/api/v1/auth/logout')
    record('LOGOUT-401-01', adminPage.url().includes('/login'), 'mocked-fault-injection', `redirectedTo=${adminPage.url()}`)

    await adminCtx.close()

    // 3. TEACHER-01 & REV-01 + TEACHER-02
    {
      const tCtx = await browser.newContext({ viewport: { width: 1440, height: 960 } })
      const tPage = await tCtx.newPage()
      tPage.on('pageerror', e => pageErrors.push('teacherA: ' + e.message))
      await loginViaUi(tPage, 'TEACHER', fixtures.PERSONAS.teacherA.phone, 'Teacher')
      const noAnnNav = !(await tPage.locator('nav').getByRole('link', { name: 'Announcements' }).count())
      const annDenied = (await apiGet(tPage, '/staff/announcements')).status === 403
      await db.teachingAssignment.updateMany({ where: { teacherId: seeded.accounts.teacherA, batchId: seeded.batches.morning }, data: { revokedAt: new Date() } })
      const revoked = (await apiGet(tPage, `/staff/batches/${seeded.batches.morning}`)).status === 403
      record('TEACHER-01 & REV-01', noAnnNav && annDenied && revoked, 'real-integration', `noAnnNav=${noAnnNav}, ann403=${annDenied}, revoked403=${revoked}`)
      await tCtx.close()
    }
    {
      const uCtx = await browser.newContext({ viewport: { width: 1440, height: 960 } })
      const uPage = await uCtx.newPage()
      uPage.on('pageerror', e => pageErrors.push('teacherB: ' + e.message))
      await loginViaUi(uPage, 'TEACHER', fixtures.PERSONAS.teacherB.phone, 'Teacher')
      const b = (await apiGet(uPage, `/staff/batches/${seeded.batches.morning}`)).status
      const r = (await apiGet(uPage, `/staff/batches/${seeded.batches.morning}/roster`)).status
      const s = (await apiGet(uPage, `/staff/students/${seeded.students.fifty}`)).status
      record('TEACHER-02', b === 403 && r === 403 && s === 404, 'real-integration', `batch=${b}, roster=${r}, profile=${s}`)
      await uCtx.close()
    }

    // 4. RESP-01 summary
    record('RESP-01', pageErrors.length === 0 && overflows.length === 0, 'real-integration', `pageErrors=${pageErrors.length}, overflows=${overflows.length}`)

    const failed = results.filter(r => r.status !== 'PASS')
    console.log(`\n=== E2E SUMMARY: ${results.length - failed.length}/${results.length} PASS ===`)
    if (failed.length > 0) process.exitCode = 1
  } finally {
    await browser?.close().catch(() => {})
    if (nextProc && !nextProc.killed) nextProc.kill('SIGTERM')
    await app?.close().catch(() => {})
    if (storageDir && fs.existsSync(storageDir)) fs.rmSync(storageDir, { recursive: true, force: true })
    if (dbHandle) await dbHandle.drop().catch(() => {})
  }
}

run().catch(err => {
  console.error('E2E RUNNER ERROR:', err)
  process.exit(1)
})
