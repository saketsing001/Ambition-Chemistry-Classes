# Ambition Chemistry Classes — UI Design System

**Status:** Approved visual direction, v1.0 design handoff (25 December 2026)  
**Design language:** Vibrant Academic Elegance  
**Scope:** Student and guardian Android app; reusable frontend visual system.  
**Canonical design:** [Ambition UI in Figma](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=0-1)

This document is the visual contract for any developer, designer or coding agent creating or modifying Ambition screens. Read it before writing UI code. New screens must look like extensions of the finalized application, not a new theme. Keep one canonical version of each screen. The archive and Adobe concept explorations are not implementation references.

## Figma Design Reference

The finalized [ambition ui.fig](ambition%20ui.fig) file located in this directory (`docs/designs/ambition ui.fig`) is the primary visual reference for this application. When designing, implementing, or modifying frontend screens, refer to its finalized screens, layouts, components, typography, spacing, colors, assets, and interaction patterns.

Follow the design specifications in this document alongside the Figma reference. Ignore archived screens and experimental designs. Any new screen must look like a natural extension of the finalized application.

If direct Figma inspection is unavailable, follow the documented design specifications without inventing new visual styles.

> **Source of truth:** The final Figma frames, their local semantic variables, components and actual exported assets take precedence for exact appearance. This document records the established system from the handoff, Phase 4.1–7 plugin code and audit exports; it is not a fresh live extraction of every Figma layer. Values marked **implementation guidance** are explicit engineering defaults for new screens or accessibility fixes, not claims that all existing frames use them.

## 1. Non-negotiable design direction

- Premium, bright, approachable, academically serious and modern. Warm white, deep ink, expressive royal blue, selective amber and semantic pastel surfaces.
- The overall experience is light, not dark. Strong saturated color belongs to the main action or feature card, not every container.
- Favor editorial typography, clear numeric hierarchy, breathing room and purposeful bento layouts. Avoid a repetitive wall of identical white cards.
- Build for students in Classes 11, 12 and Dropper batches, and their guardians. This is an offline chemistry coaching companion, not a generic online-course marketplace.
- Keep visual richness through contrast, meaningful icons and a few editable chemistry motifs, not through large stock illustrations or complicated effects.
- Use the approved logo; do not generate a substitute. Use consistent line icons and the existing subject artwork. No AI-generated text or images of entire UI screens in production.
- Do not introduce glassmorphism, neumorphism, neon, heavy shadows, excessive pill shapes, random gradients, floating decorative objects, stock photography, ornamental fonts or new brand colors.
- Do not copy the alternate Adobe teal or plum visual experiments into the approved product.
- Prioritize clarity and accessible interaction over literal pixel reproduction when the two conflict. Document any necessary difference and preserve the rest of the visual language.

## 2. Color system

### 2.1 Approved palette and semantic roles

Use token names rather than hex values scattered through components. Keep existing Figma semantic variables when available; hex values below are the authored baseline/fallback values from the design handoff and generator code.

| Token / role | Hex | Use |
|---|---|---|
| `brand.primary` | `#3457D5` | Primary CTAs, active nav, selection, links, main series |
| `brand.pressed` | `#2946B6` | Pressed primary actions, deep blue edge |
| `brand.deep` | `#203BA5` | Rich feature gradient start; not a second action color |
| `bg.canvas` | `#FAF9F6` | Main warm-white screen canvas |
| `bg.surface` | `#FFFFFF` | Cards, fields, bottom navigation |
| `text.primary` | `#19243D` | Headings, body, key numbers |
| `text.secondary` | `#667085` | Baseline secondary text on light backgrounds; check contrast on pastels |
| `text.onBrand` | `#FFFFFF` | Primary content on deep royal feature cards |
| `bg.blue` | `#E8EEFF` | Blue/lavender tinted surfaces, selected items, info |
| `accent.amber` | `#F4C76B` | Small warm highlights, important upcoming item, contrast on blue |
| `bg.amber` | `#FFF2D6` | Pending, due soon, Organic Chemistry, caution |
| `text.amber` | `#805512` | Readable text and icons on amber |
| `bg.sage` | `#DDEFE4` | Success, attendance, graded work, Inorganic Chemistry |
| `status.success` | `#237452` | Baseline green for success text/icon; darken on sage as needed |
| `bg.peach` | `#FBE9DD` | Occasional warm secondary accent |
| `bg.violet` | `#EFE9FA` | Occasional supporting category, test or announcement |
| `text.violet` | `#6943A0` | Violet semantic text and icons |
| `border.default` | `#E4E7EC` | 1 dp neutral divider or card outline; not a universal focus border |
| `status.error` | `#B54747` | Error/absence baseline foreground |
| `bg.error` | `#FBE8E8` | Absence, incorrect answer, failure background |
| `bg.disabled` | `#F0F2F5` | Disabled buttons and fields |
| `bg.neutral` | `#F2F3F6` | Unmarked/inactive calendar dates and neutral soft surfaces |

Existing Figma variables follow names such as `primitive/royal`, `color/brand/primary`, `color/brand/pressed`, `color/bg/canvas`, `color/bg/surface`, `color/bg/blue`, `color/bg/amber`, `color/bg/sage`, `color/bg/violet`, `color/bg/peach`, `color/bg/error`, `color/bg/disabled`, `color/text/primary`, `color/text/secondary`, `color/text/on-brand`, `color/text/violet`, `color/text/disabled`, `color/accent/amber`, `color/status/success`, `color/status/warning`, `color/status/error`, `color/border/default`. Resolve these from the actual file rather than inventing a duplicate collection.

### 2.2 Color pairing and contrast

| Purpose | Background | Foreground |
|---|---|---|
| Main action | Royal | White |
| Inverse CTA on a blue hero | White | Royal |
| Normal content | Warm white / white | Ink; secondary for descriptions |
| Physical Chemistry | Lavender blue | Royal |
| Organic Chemistry | Soft amber | Amber ink |
| Inorganic Chemistry | Sage | Dark success green |
| Positive attendance/payment/grade | Sage | Dark success green |
| Upcoming payment or assignment | Soft amber | Amber ink |
| Error / absent / incorrect | Soft red | Dark error red |
| Selected radio, answer, filter | Blue tint + royal outline OR solid royal | Ink/royal on tint; white on royal |
| Disabled | Disabled surface | Muted disabled foreground; no active behavior |
| Unmarked day | Neutral gray | Secondary ink |

**Accessibility implementation defaults:** When the existing secondary foreground does not pass contrast, use `#475467` on light tinted surfaces. Use `#185B42` (dark success) on sage, `#963737` (dark error) on soft red and `#805512` on soft amber for ordinary text. These darker variants were used in the guardian/calendar refinement code or are conservative defaults drawn from it; they do not replace the brand palette globally. Do not tint normal body copy with pale accent colors. Do not use white text on amber or sage. On a dark feature gradient, check the actual background behind text; use white, a suitably contrasting pale blue or a tested amber accent. If amber fails, use white or put dark ink inside an amber chip.

### 2.3 Gradients and visual treatment

Feature fills used by the enhancement scripts (start → middle → end; intermediate stop at approximately 56% for three-stop fills):

| Gradient | Stops | Typical use |
|---|---|---|
| Rich royal | `#1E38A1` → `#3457D5` → `#4D61CB` | Main class/test/payment feature |
| Deep focus | `#172B69` → `#2949AA` → `#3457D5` | Exam status or prominent result feature |
| Enrollment/guardian hero | `#203BA5` → `#3457D5` | Batch, payment or identity summary |
| Soft blue | `#E3EAFF` → `#F3F5FF` | Select resource / summary tint |
| Soft amber | `#FFF0CF` → `#FFF8E9` | Due action or warm resource card |
| Soft sage | `#D9EFE3` → `#F1F8F2` | Success or attendance summary |
| Soft peach | `#FBE7D7` → `#FFF5EC` | Occasional warm accent |
| Soft violet | `#E9E5FF` → `#F5F2FF` | Occasional learning accent |

Use subtle linear fills, normally horizontal as authored in the generators. Inspect actual frame fill transforms when matching an existing screen. Use one strong feature surface per viewport as a default; additional prominent surfaces only when necessary for distinct actions. Keep most text and list surfaces flat. Card borders are usually 1 dp; flat or very low elevation is preferred. Use no heavy drop shadows. Small molecular watermark may be 12–13% white opacity, behind content in a feature card, never behind dense text if it reduces readability.

## 3. Typography

**Family:** Manrope, with Medium (500), SemiBold (600), Bold (700). Load actual font assets in the app; do not depend on a remote font request at runtime. System sans or Inter is a fallback only, not a new visual direction. Preserve the brand wordmark as an asset when available.

| Figma style (`Ambition/…`) | Size | Line height | Weight | Use |
|---|---:|---:|---:|---|
| Display | 30 | 38 | 700 | Greeting, onboarding headline |
| Title | 24 | 32 | 700 | Screen title |
| Section | 18 | 25 | 700 | Section headings, important card titles |
| Metric | 32 | 40 | 700 | Attendance, marks, balance |
| Body large | 16 | 24 | 500 | Longer important explanatory copy |
| Body | 14 | 21 | 500 | Main content, form input |
| Label | 14 | 20 | 600 | Buttons, row titles, field labels |
| Caption | 12 | 17 | 500 | Metadata, helper text |
| Micro | 11 | 15 | 600 | Short status labels, navigation labels |

Sizes are reference Figma pixels; implement Android typography in sp and allow font scaling. In web-based frontends use scalable text units and consistent line heights. Avoid shrinking copy to fit. Use wrapping, reflow, adequate padding and accessible descriptions. Reserve uppercase for short eyebrows, small metadata and status labels; use sentence case for actions, titles and normal prose. Tabular numerals (where supported) help scores, money and timers align. Avoid excessive tracking; do not impose arbitrary letter spacing. Left-align most content; center welcome headlines, confirmation/empty states and small labels where appropriate. Dates and amounts must have readable spacing, and money should use Indian grouping and ₹.

## 4. Layout, spacing and shape

| Token / property | Value | Application |
|---|---|---|
| Reference width | 390 | Figma design reference, not a fixed device width |
| Screen side padding | 20 | 350-wide content at the 390 reference |
| Spacing scale | 4, 8, 12, 16, 20, 24, 32, 48 | Use multiples from this scale for gaps and padding |
| Card inner padding | 12–16 | Standard list and feature cards; larger for welcome when appropriate |
| Card radius | 16 | Standard card |
| Feature radius | 20 | Rich hero |
| Button / input radius | 12 | Action and control shape baseline |
| Small tile radius | 8–12 | Icon or calendar tile; 10 is used in the final calendar |
| Soft metric radius | 14–16 | Compact metric cards (14 used in enhancement) |
| Chip radius | 14 or fully rounded | 28 high passive status chip; not necessarily a control |
| Round shape | 999 | Avatar, circular progress indicator, pill |
| Standard CTA height | 52 | 48 minimum; 56 acceptable when content needs it |
| Input height baseline | 54 | Grow with text or errors |
| Standard icon | 24 | Outlined vector, usually 1.7 dp stroke |
| Icon tile | 40–44 | 24 dp icon centered on a semantic tinted background |
| Minimum interactive area | 48 × 48 | Including invisible hit area where needed |
| Bottom navigation | 76 reference height | Plus actual device inset, five equal-width tabs (78 at 390) |
| Functional app bar | 64 reference height | Brand, back as appropriate, profile indicator |
| Authentication app bar | 80 reference height | Brand lockup and optional back |

Figma metric variables include `space/4`, `/8`, `/12`, `/16`, `/20`, `/24`, `/32`, `/48`; `radius/8`, `/12`, `/16`, `/20`, `/24`, `/999`; and `size/1`, `/48`, `/52`, `/56`.

### Responsive rules

- Use native safe-area insets, system status/navigation bars and keyboard insets. Do not reproduce artificial phone bezels or fixed status-bar text from inspiration images.
- Full-content Figma artboards range from roughly 820 to 1402 px high; **these are not fixed phone viewport heights**. Implement scroll containers with content-driven heights.
- At 390 dp, a 20 dp side margin leaves 350 dp. Two equal cards with a 12 dp gap are 169 dp each; three cards with 10 dp gaps are 110 dp each. Treat these as reference compositions, not immutable widths. Let labels wrap or stack at narrow widths and large font scales.
- Keep five root tabs stable and fixed where appropriate. Do not show student tabs on authentication, enrollment, exam focus, checkout/receipt, or guardian-only views unless the approved reference calls for it.
- Keep cards aligned to a common left/right grid. Use approximately 12 dp internal gaps, 16–24 dp separation between sections and 24–32 dp for major breaks. These are layout defaults; match the canonical screen for exact reproduction.
- Use auto-layout / Flex / Column / Row / adaptive grid patterns. Do not absolutely position whole screen content by copying Figma coordinates.
- If seven 48 dp calendar hit columns (336 dp total) do not fit inside the usual content width, allow an accessible near-edge-to-edge calendar layout, responsive alternate list, or another nonoverlapping solution. Do not reduce hit targets or overlay them. Test real viewport and font scaling.

## 5. Logo, iconography and artwork

### Brand lockup

Use the existing Ambition mark (royal rounded square, white geometric hexagonal/circular mark), lowercase `ambition.` wordmark and uppercase `CHEMISTRY CLASSES` descriptor. In app headers the mark is typically 40 × 40 with a 12 radius and a 24 vector glyph. Keep the mark/wordmark proportions from the asset; do not recreate it with a generic atom icon. If an official higher-resolution logo is supplied, use the official file rather than an AI-generated approximation.

The final Welcome screen has the existing brand lockup centered on a soft backdrop, with a mark approximately 96 dp wide, headline **Chemistry. With ambition.**, supporting copy, student CTA and guardian secondary action. The earlier beaker/lab illustration is retained as a reusable asset but **not** the main Welcome visual.

### Functional icons

Use consistent rounded-cap, rounded-join 24-unit line SVG/vector icons (the generators use about 1.7 stroke width; some artwork uses 1.5). Prefer the original exported vectors. Use an equivalent icon library only if necessary and keep optical weight consistent. Icons should describe the action, not merely fill space. Do not mix filled 3D icons with outlined glyphs; selected nav icons may use their approved active variant. Use text labels or accessible names for icon-only controls.

### Existing chemistry assets

| Asset | Figma reference | Guidance |
|---|---|---|
| Chemistry artwork library | `26:206` | Reuse, do not regenerate |
| Hero flask | `26:209` component | Amber liquid/white line art on blue class feature |
| Welcome laboratory | `26:232` component | Archived reusable artwork, not Welcome hero |
| Physical kinetics | `22:244` component | 24 × 24 instance on blue subject tile |
| Organic benzene | `22:249` component | 24 × 24 instance on amber subject tile |
| Inorganic lattice | `22:263` component | 24 × 24 instance on sage subject tile |

Use vectors for marks, icons, charts and decorations wherever possible. Keep scientific visual details small and relevant. Avoid large raster hero illustrations, generic stock students or photos of personal profiles unless actual approved data calls for it.

## 6. Reusable components and variants

Build once and reuse. Existing Figma component definitions are the reference, even if their containing design-system board has moved. Component IDs below are from the project design history; verify in the final file before exporting.

| Component family | Figma ID | Implementation intent |
|---|---|---|
| Button set | `4:77` | Primary / Secondary / Tertiary / Inverse × Default / Pressed / Disabled / Loading |
| Activity tile set | `4:99` | Materials, Assignments, Tests, Attendance |
| Metric set | `4:116` | Attendance and score |
| Row set | `4:142` | Assignment, Test, Fee, Announcement |
| Bottom nav set | `4:248` | Home, Academics, Progress, Fees, Profile active variants |
| Class hero | `4:269` | Next class, time, instructor, artwork, CTA |

### 6.1 Button

- Primary: solid royal, white 14/20 semibold label, 52 dp baseline, 12 dp corners, optional 24 dp leading/trailing icon if meaningful.
- Pressed: pressed royal or appropriate native pressed overlay. Preserve legibility.
- Secondary: white surface, royal label, light border; use visible royal outline when emphasis or control contrast needs it.
- Tertiary: text action in royal on a transparent surface; do not let a short label reduce its tap target below 48 dp.
- Inverse: white surface, royal label on dark feature cards (see Academics active-test CTA).
- Disabled: gray surface, muted label; no request or navigation should execute. Disabled controls in the prototype may have demo-only hotspots, which must not carry into production.
- Loading: stable button width and height, progress indicator plus readable label or accessible busy state; prevent duplicate submissions.
- Provide visible keyboard/focus state and safe press feedback; avoid layout shift. A 2 dp royal focus outline with adequate contrast is implementation guidance.
- Keep one dominant CTA in each task region. Put alternative/back actions in secondary style.

### 6.2 Cards, tiles and list rows

- `SurfaceCard`: white surface, 16 radius, 1 dp neutral outline, 12–16 dp padding. Use only where grouping helps.
- `FeatureCard`: 20 radius, selective rich royal gradient, bold title or metric, short eyebrow, optional chemistry watermark and inverse CTA. Leave room for text; avoid text/art collision.
- `ActivityTile`: compact bento grid, visible line icon on soft colored tile or card, label, short supporting count. Entire tile tappable. Use blue for materials, amber for assignments, violet/blue for tests, sage for attendance where consistent with reference.
- `SubjectTile`: three semantic branch colors, existing 24 dp glyph, label and chapter count. Preserve recognizable Physical/Organic/Inorganic order.
- `MetricCard`: 14–16 radius, semantic surface, caption label, prominent number, unit/context. Use attendance/score ring only when it adds information.
- `ListRow`: icon tile (typically 40–44), title and secondary line, trailing status/amount/chevron. At least 48 dp high when interactive; allow 72–96 dp for two-line content. Use thin separators inside a group rather than nesting many cards.
- `StatusChip`: typically 28 dp high, rounded, 11/15 semibold text. Add a short explicit status word. A chip used as a button must have a separate 48 dp target.
- `Notice`: pale semantic surface with 20–24 dp info/check/warning icon and wrapped message; do not style explanatory notices like primary buttons.

### 6.3 Forms, inputs and selection

- `TextField`: persistent label, white surface, 12–16 radius, neutral outline, 54 dp baseline, 14/21 value, 12/17 helper/error. Placeholder is not the only label. Focused border royal; error border and message in accessible error color.
- `PhoneField`: show +91 country prefix for the India flow, use correct numeric keyboard, preserve valid formatting. Read actual validation rules from business logic.
- `OTPField`: six boxes in the sample design, individual cells with visible focus and a shared accessible input interaction. Support paste/autofill and server-defined code length; never hardcode a sample OTP. Show resend cooldown clearly.
- `ChoiceCard`: full-row radio interaction, 24 dp indicator with check/radio state, 1.5–2 dp royal selection outline and blue tint. Show cost/schedule if required; unselected white card.
- `FilterTabs`: selected royal with white text; unselected white or neutral with ink/secondary. Equal or content-sized widths as appropriate; wrap or scroll when necessary; hit area at least 48 dp.
- `StepIndicator`: four horizontal short bars in enrollment, 5 dp visual height with 8 dp gaps in sample; active/completed royal, future neutral. Show current step in text, e.g., `STEP 2 OF 4 · CHOOSE A BATCH`. This is progress, not a navigation control unless explicitly designed as one.
- `UploadArea`: blue-tinted or white dashed outline, upload icon and clear supported-file guidance. Include real progress, attached file, remove/retry, size/type errors and success states as required.
- Respect keyboard, focus order, input validation, screen reader labels and autofill. Keep typed values visible. Never use an enabled style for an unavailable production action.

### 6.4 App chrome and navigation

Root student tabs, left to right: **Home · Academics · Progress · Fees · Profile**. Use the same icons/labels and order everywhere. Active tab: royal glyph and label, pale blue rounded background behind icon; inactive: secondary ink. Reference nav has 76 dp height and five equal 78 dp areas at 390. Include safe-area inset on devices. Use proper destination state, not just label color. Attendance is reached from Home and relevant shortcuts, not a sixth tab.

Root headers have the brand lockup on the left, notification bell and initial avatar on the right. Detail screens use a back control where appropriate, consistent mark/wordmark and page heading. Use a 48 dp hit box for bell, avatar and back even when visible icons are smaller. Authentication headers omit irrelevant logged-in controls. Guardian screens use explicit linked-student context and return to Guardian Home; no student action tabs or mutation controls. Preserve navigation history and expected back behavior. Sticky navigation must not obscure content.

### 6.5 Charts and data components

- `ProgressBar`: neutral track, rounded ends, typical 7 dp height; use royal for main progress, green for positive mastery, amber for highlight or caution; use amber on deep blue when contrast is appropriate. Clamp visual fraction to 0–1; show actual value and label.
- `AttendanceRing`: clear percentage and numerator/denominator, minimal ring; avoid using color alone to convey status.
- `PerformanceChart`: light blue/white chart area, fine grid, royal line and small markers; the latest Academic Progress screenshot uses a light chart and light label strip. Preserve readable labels rather than placing a dark strip under a light chart. Do not invent plotted data or add decorative chart series.
- `MasteryRow`: chapter label, percentage aligned right, progress bar and subject caption. Give text room to wrap. Provide an accessible data summary or alternative list.
- `Calendar`: seven weekday columns, real month/day alignment; 48 × 48 hit cells with centered 40 × 40 visible rounded-square tile (10 radius). 4 dp dot for present/absent and text status in accessible labels. Present = sage/dark green, absent = soft red/dark red, unmarked = neutral/muted, today = white with 2 dp royal outline. Month arrows each 48 × 48. Legend: Present, Absent, Unmarked, Today. Selected date and status can coexist; selection must not erase the attendance state. Use localized weekday order consistently and actual attendance records, not hardcoded demo dates.
- `QuestionNavigator`: numbered tiles with distinct answered, current, unanswered and flagged states, readable numeral and 48 dp interaction area. Do not encode state only by color. Timer and answer progress stay easy to scan, with accessible announcements that are not disruptive.
- `PaymentSummary`: clear total, paid, outstanding, next due and currency label; use a prominent CTA only for authorized payable amounts. Receipt success uses sage, success icon and exact transaction amount. Never display success before verified payment.

## 7. Canonical screen patterns

Use these recipes when an additional screen is requested. Do not merely generate a generic template; choose the closest existing reference and reuse its components, hierarchy and relevant states. Node IDs below identify 30 screens verified by Phase 7; two guardian detail screens were supplied by Phase 7.1, but their live IDs/cleanup result were not independently verified at the time of this document.

**Link format:** `https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=4-249` (replace node ID with hyphen-separated reference).

| Screen / node ID | Canonical visual recipe |
|---|---|
| Home `4:249` | Brand header, date/greeting, rich blue next-class hero with flask, two learning metrics, 2×2 activity shortcuts, upcoming rows, announcements, Home tab |
| Academics `12:191` | Heading and class context, rich active-test feature with amber chip and white CTA, three pastel chemistry branch tiles, resource cards, assignment rows, Academics tab |
| Attendance `12:304` | Green attendance summary and ring, mark attendance CTA, three metrics, rounded-square accessible calendar, recent session rows; Home-associated nav |
| Academic Progress `12:498` | Light performance chart and large average, trend/rank, compact metrics, chapter mastery rows, recent test scores, Progress tab |
| Fees & Installments `12:633` | Outstanding amount, paid fraction, paid/next due mini metrics, rich blue next installment card, schedule/receipt row, guardian notice, Fees tab |
| Study materials `34:225` | Back/header, search and subject filters, recent tinted resource rows, chapter list and download affordances |
| Assignments `34:325` | Status metrics, filter, amber due-next card and action, submission history rows |
| Assignment details `34:409` | Warm assignment summary, instructions, attachment, dashed upload area, review note and gated submit CTA |
| Online tests `34:452` | Available/upcoming/completed filters, rich blue active test, upcoming and published result rows |
| Test instructions `34:527` | Deep blue exam overview, readable instructions and marking scheme, caution note, acknowledgment and gated start |
| MCQ examination `34:578` | Deep blue timer/progress, question, outlined selected answer, mark-for-review/next action, question navigator, submit; no distracting root nav |
| Test results `34:690` | Blue results summary, amber progress, correct/incorrect/skipped metrics, chapter breakdown, review actions and back |
| Attendance verification `34:747` | Blue class/session identity, three verification rows (QR, location, selfie), camera preview and gated confirm; clear status and consent copy |
| Installment schedule `34:807` | Blue paid-total summary, ordered installment rows, amber next-due highlight, payment action and history note |
| Payment checkout `34:889` | Deep blue amount, selected payment method card, order summary, confirmation guidance and primary action |
| Payment receipt `34:938` | Sage success panel, receipt key/value details, total paid/remaining metrics, download and return actions |
| Notifications `34:985` | Filters, today's semantic tinted alerts, earlier white rows, guardian notice, appropriate nav |
| Student profile `34:1082` | Blue identity card with initial avatar, student details, guardian panel, settings/support and sign out, Profile tab |
| Welcome `37:1190` | Warm canvas, original centered brand lockup, editorial headline, student and guardian CTAs, existing-account helper |
| Mobile login `37:1238` | Branded header, student/guardian choice cards, +91 mobile input, OTP note, gated CTA and privacy copy |
| OTP verification `37:1275` | Number context, code entry, change number, resend cooldown, gated verification, security note |
| Student registration `37:1312` | Step 1, name/father's name, class selection, guardian phone, privacy/context notice, gated batch action |
| Choose a batch `37:1355` | Step 2, batch choice cards with schedule and fee, selected outline, review action |
| Batch details `37:1397` | Step 2, blue batch feature, schedule/dates/fee key-value list, inclusions, select/back |
| Choose payment plan `37:1452` | Step 3, one-time vs installment choice, schedule table, explanatory notice, continue |
| Enrollment checkout `37:1499` | Step 4, blue payable summary, enrollment details, payment method, verification note, pay |
| Payment processing `37:1548` | Centered pending icon/title, transaction details, caution against duplicate payment, check status/support |
| Enrollment confirmed `37:1581` | Centered success, sage enrolled batch card, paid/remaining, student Home and correct receipt action |
| Guardian Home `37:1613` | Blue linked-student identity, read-only attendance/score, amber fee summary, record rows, permission notice and sign out |
| Guardian access not linked `37:1686` | Centered shield/empty state, help panel, alternate number and coaching centre support |
| `0701 · Guardian attendance history / Refined V1` | Guardian-specific linked-student banner, attendance summary, calendar, recent sessions, read-only note and back to Guardian Home |
| `0702 · Guardian academic progress & test results / Refined V1` | Linked-student banner, performance metrics, published test results and chapter mastery, read-only note and return to Guardian Home |

Guardian attendance, progress and results may reuse student *components* but must be rendered in a role-aware screen. Never navigate a guardian into a student-only mutation screen. A guardian fee/payment/receipt detail flow is still a separate missing role-aware state; the dashboard card alone does not implement it. Use the existing Fees/Checkout/Receipt visual system if asked to add it.

## 8. New screens and state design

For every new feature, identify the role, primary task, data source and nearest canonical screen. Start with a branded app bar, clear title/context, main content, a single primary action if needed, and an appropriate return path. Use one of these existing archetypes:

- Dashboard: one high-priority hero, metrics, shortcuts, actionable rows.
- List/library: search/filter, section titles, readable rows, empty state.
- Detail/task: summary, structured content, action, relevant warning or help.
- Form/enrollment: persistent labels, selection cards, step indication, validation, primary CTA.
- Payment: amount and ledger summary, method, explicit status, correct receipt.
- Confirmation/empty/error: concise icon, title, explanation, next action. No decorative clutter.
- Analytics: metric, chart or ring, comparison, detail rows, accessible alternative.

Build only genuinely required states, but account for loading, refreshing, empty, offline, failure, permission denied, pending, disabled, success and populated cases as applicable. Reuse the same structural screen rather than cloning full screens for every state. Skeletons should follow the eventual layout; avoid giant progress spinners on routine loads. State labels must be human-readable. Show errors next to the affected control and give a recovery action. Confirm any destructive action or financial commitment as appropriate. Do not use temporary mock data as business truth.

## 9. Interaction, accessibility and frontend implementation

### Accessibility contract

- Target WCAG AA text contrast: 4.5:1 for ordinary text, 3:1 for qualifying large text; relevant non-text controls/indicators should meet 3:1 against adjacent colors. Inactive controls have specific exceptions. Measure actual rendered colors, including gradients, transparency and theme modes.
- Minimum 48 × 48 dp interactive area. A 24 dp icon or 40 dp date tile does not imply a smaller tap area. Ensure adjacent hit regions never overlap.
- Provide semantic names, selected/checked/disabled state, focus order, meaningful reading order, appropriate heading structure, alt text for informative images, and accessible status changes. Decorative artwork is excluded from accessibility traversal.
- Support system font scaling, portrait device widths, keyboard and native scrolling. Verify text truncation, horizontal overflow, safe areas, and content in large text modes. Keep important labels readable.
- Never convey present/absent, correctness, success/failure, or active state only through color. Provide label, icon/shape, or accessible status.
- Honor reduced-motion preferences. **Implementation guidance:** modest 150–200 ms press/selection transitions and 200–250 ms navigation fades when appropriate; native transitions are fine. Avoid animated charts that delay reading, bouncing elements, parallax, or decorative looping effects.

### Role and state rules (visual implications)

- Student and guardian are roles of one app. Authenticate and resolve roles/linked student server-side. Visual role choice is not authorization.
- Guardian sees attendance and published progress/results read-only and may pay authorized fees. Hide mutation controls, not just disable them. Use explicit linked-student context; server-side authorization remains mandatory.
- Enrollment and fee confirmation require verified server/payment state. Pending UI is not success. Do not reuse a receipt from a different transaction.
- Attendance steps reflect actual camera/location/QR/session policy. Request permission contextually; show genuine verification status, retry and denial handling. Never simulate verification in production.
- Exam timer, answers, results and publication must use the correct attempt. Do not route a new attempt to another test's published sample result.
- Materials, uploads, test review, notifications, guardian fees and preferences require real state and authorized APIs. Static prototype links are demonstration only.
- Do not hardcode example student names, ranks, scores, dates, batch details, ₹42,000 fee or installment figures. Use separate consistent test fixtures; use localized currency/date formatting. Confirm business rules against requirements.

### Component architecture (stack-neutral)

Recommended logical organization; adapt to the chosen frontend stack rather than mandating a new framework:

```text
ui/
  theme/         # semantic colors, typography, spacing, radii, motion
  assets/        # approved logo, SVG icons, chemistry artwork
  components/    # buttons, fields, app bar, nav, cards, chips, lists, charts
  patterns/      # enrollment stepper, verification, calendar, payment summary
features/
  auth/  enrollment/  home/  academics/  attendance/
  progress/  tests/  fees/  notifications/  profile/  guardian/
```

Use a theme provider, resources or centralized tokens. Compose screens from shared components. Prefer native/vector rendering over exporting screenshots. Use logical units (`dp`, `sp`) on Android; when porting to web, use CSS custom properties and relative units. Match the approved visual hierarchy rather than scaling a static image. Keep data/state separate from rendering and tests. Do not add a framework or dependency just because an example uses it.

### Machine-readable token seed

This JSON is a portable implementation seed, not a full export of all Figma variable modes. Existing variables/styles win for precise matches. The `a11y` values are safer defaults for new tinted text, to be checked in context.

```json
{
  "color": {
    "brand": {"primary": "#3457D5", "pressed": "#2946B6", "deep": "#203BA5"},
    "background": {"canvas": "#FAF9F6", "surface": "#FFFFFF", "blue": "#E8EEFF", "amber": "#FFF2D6", "sage": "#DDEFE4", "peach": "#FBE9DD", "violet": "#EFE9FA", "error": "#FBE8E8", "disabled": "#F0F2F5", "neutral": "#F2F3F6"},
    "text": {"primary": "#19243D", "secondary": "#667085", "onBrand": "#FFFFFF", "amber": "#805512", "violet": "#6943A0"},
    "accent": {"amber": "#F4C76B"},
    "status": {"success": "#237452", "error": "#B54747", "warningText": "#805512"},
    "border": {"default": "#E4E7EC"},
    "a11y": {"secondaryOnTint": "#475467", "successOnSage": "#185B42", "errorOnSoftRed": "#963737"}
  },
  "gradient": {
    "richRoyal": ["#1E38A1", "#3457D5", "#4D61CB"],
    "deepFocus": ["#172B69", "#2949AA", "#3457D5"],
    "hero": ["#203BA5", "#3457D5"],
    "softBlue": ["#E3EAFF", "#F3F5FF"],
    "softAmber": ["#FFF0CF", "#FFF8E9"],
    "softSage": ["#D9EFE3", "#F1F8F2"],
    "softPeach": ["#FBE7D7", "#FFF5EC"],
    "softViolet": ["#E9E5FF", "#F5F2FF"]
  },
  "font": {"family": "Manrope", "weights": {"medium": 500, "semibold": 600, "bold": 700}},
  "type": {
    "display": {"size": 30, "lineHeight": 38, "weight": 700},
    "title": {"size": 24, "lineHeight": 32, "weight": 700},
    "section": {"size": 18, "lineHeight": 25, "weight": 700},
    "metric": {"size": 32, "lineHeight": 40, "weight": 700},
    "bodyLarge": {"size": 16, "lineHeight": 24, "weight": 500},
    "body": {"size": 14, "lineHeight": 21, "weight": 500},
    "label": {"size": 14, "lineHeight": 20, "weight": 600},
    "caption": {"size": 12, "lineHeight": 17, "weight": 500},
    "micro": {"size": 11, "lineHeight": 15, "weight": 600}
  },
  "space": [4, 8, 12, 16, 20, 24, 32, 48],
  "radius": {"small": 8, "control": 12, "card": 16, "hero": 20, "large": 24, "pill": 999},
  "size": {"referenceWidth": 390, "gutter": 20, "minTouch": 48, "button": 52, "field": 54, "icon": 24, "iconTile": 44, "border": 1, "nav": 76, "appBar": 64, "authBar": 80, "calendarTile": 40, "calendarHit": 48}
}
```

## 10. Instructions for coding and design agents

Apply this workflow whenever asked to build a screen or change the frontend:

1. Read this `design.md`, the latest approved Figma screen(s), the developer handoff and relevant feature requirements. Inspect existing code/theme/components before implementing. If Figma access is unavailable, use the supplied final exports; state what cannot be matched exactly.
2. Identify the requested role, task, existing screen or closest archetype. Modify an existing screen in place unless a required distinct screen/state is missing. Ignore original imported drafts, archived comparisons and exploratory Adobe concepts.
3. Reuse existing tokens, typography, assets and component variants. If missing, add a semantic reusable component with a small API rather than per-screen styles. Never introduce a second theme without approval.
4. Build content-driven responsive structure, including realistic loading/error/disabled/empty/selected states. Match the visual reference at 390 width; test narrow and large widths, font scaling, scrolling and safe areas.
5. Verify actual screenshots and compare against the approved Figma references. Do not describe a visual match that was not inspected. Test roles, routes, focus, contrast, hit areas and component states.
6. Report changed files, reused components, assumptions, unresolved states and any deviations from the approved design. Do not imply that mock functionality is production-ready.

### Definition of done for a new frontend screen

- [ ] Reads immediately as Ambition: Manrope, warm white canvas, approved logo, royal actions and meaningful pastel accents.
- [ ] Matches canonical hierarchy, spacing scale, radii, icon family, CTA style and applicable navigation.
- [ ] Reuses existing components and central tokens; no arbitrary color/font overrides or duplicate theme.
- [ ] Looks premium without excess cards, gradients, artwork or decoration.
- [ ] Works at 390 reference and other actual device sizes, with safe areas, scroll and scaled text.
- [ ] Meets contrast and touch-target requirements on actual rendered states; keyboard/screen-reader support is tested.
- [ ] Shows appropriate data, empty/loading/error/retry/disabled states and role-specific permissions; no fake live transactions.
- [ ] Existing screens, routes and shared assets remain intact unless explicitly changed.
- [ ] Visual comparison and implementation limitations documented.

## 11. Reference materials and known limitations

Keep this file beside the frontend source, and keep the final `.fig` or Figma link, approved assets, and visual exports available to the agent. Useful project artifacts:

- `Ambition_Developer_Handoff.md` — functional and engineering context, original 30-screen node inventory, role/data rules.
- `Ambition-Phase4.1-InPlace-Screens.webp` — enriched 18-screen visual overview.
- `Ambition-Phase5-Screens.webp` — auth, enrollment and guardian overview (before final Welcome logo change).
- `Ambition-Phase6-Screens-all.webp` — 30-screen visual overview including the final logo and Academics CTA (before Phase 7 calendar repair and later guardian details).
- `Ambition-Phase7-Report.txt` — verified 30 frames, 127 planned prototype connections, six starting flows, 31/31 48 × 48 calendar day controls. Two ambiguous Home shortcuts were skipped. The audit still flags 111 approximate contrast candidates out of 824 text layers; actual accessibility has not been certified. Some are protected styles or disabled states. Use the contrast guidance above and verify on device.
- Phase 7.1 Guardian Records plugin and Final Screen Organizer plugin — two intended guardian detail screens and archive organization. Obtain the latest live report and final exports before asserting all 32 screens and their routes are verified.
- `Ambition_Chemistry_Classes_Feature_List.pdf` — project functional requirements. UI demo data and suggested implementation patterns do not override business rules.

The current document intentionally does not prescribe an Android framework, backend vendor, payment service, admin dashboard UI, new dark theme or the unapproved Adobe visual experiments. Native/desktop admin extensions may share tokens, but their layouts and operational components need their own design approval. Exact component padding, layer overrides, variable values/modes and logo paths should be exported from the final Figma source when available. Use this as the durable baseline for new UI, not a substitute for the editable design or real functional specification.
