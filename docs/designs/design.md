# Ambition — UI design system

**Vibrant Academic Elegance · Student & guardian Android app · v1.1 (compact)**

## 1. Agent contract

Read this file before creating or editing UI. Use the existing frontend components and [final Figma designs](https://www.figma.com/design/8iQFbnVTy5DO0Hmi1dGokH/ambition-ui?node-id=0-1) as the visual source of truth. Ignore archived drafts and experimental Adobe concepts. Modify existing screens in place; create a new screen only for a missing workflow. Do not change the approved theme or business rules.

This is the everyday specification. Read only the relevant section of `design-reference.md` for exact variants, complex patterns, Figma node IDs, token JSON or implementation detail; do not routinely load the entire reference. Use `Ambition_Developer_Handoff.md` and the feature requirements for behavior. Exact Figma assets, local variables and styles win over baseline values here; accessibility requirements still apply. If Figma is inaccessible, use approved exports and disclose visual uncertainty.

## Figma Design Reference

The finalized [ambition ui.fig](ambition%20ui.fig) file located in this directory (`docs/designs/ambition ui.fig`) is the primary visual reference for this application. When designing, implementing, or modifying frontend screens, refer to its finalized screens, layouts, components, typography, spacing, colors, assets, and interaction patterns.

Follow the design specifications in this document alongside the Figma reference. Ignore archived screens and experimental designs. Any new screen must look like a natural extension of the finalized application.

If direct Figma inspection is unavailable, follow the documented design specifications without inventing new visual styles.

For mobile and dashboard UI, follow the [frontend server state rules](../../AGENTS.md#frontend-server-state). Use TanStack Query v5 for client-side API data and mutations. Keep purely visual interactions local.

## 2. Visual identity

Premium, bright, restrained, modern academic UI for offline chemistry coaching. Warm-white canvas, deep ink typography, bold royal-blue focal cards and meaningful pastel accents. Use editorial headings, prominent numbers, intentional whitespace, compact bento grids and grouped lists. One dominant feature/action per task region; vary hierarchy rather than repeating identical cards. Keep the interface lightweight. No glassmorphism, neon, heavy shadows, arbitrary gradients, ornamental fonts, giant illustrations, stock photos, or generic AI UI imagery. No second theme without approval.

Use the original Ambition rounded-square geometric mark, lowercase `ambition.` wordmark and `CHEMISTRY CLASSES` descriptor. Welcome uses the centered actual logo, not the beaker. Reuse the existing hero flask and 24-unit Physical kinetics, Organic benzene and Inorganic lattice vectors. Use consistent rounded line icons (24 units, ~1.7 stroke); avoid mixing icon styles. Small chemistry motifs only where relevant, behind content at ~12% opacity.

## 3. Semantic color tokens

Centralize tokens; never scatter arbitrary hex values in screen code. Reuse Figma semantic variables (`color/brand/primary`, `color/bg/*`, `color/text/*`, `color/status/*`, etc.).

| Token | HEX | Purpose |
|---|---|---|
| brand.primary | #3457D5 | Primary CTA, selection, links, active nav |
| brand.pressed | #2946B6 | Pressed actions |
| brand.deep | #203BA5 | Deep hero |
| bg.canvas | #FAF9F6 | Warm white screen |
| bg.surface | #FFFFFF | Cards, fields, nav |
| text.primary | #19243D | Main ink |
| text.secondary | #667085 | Secondary on light surfaces |
| text.onBrand | #FFFFFF | Dark feature text |
| bg.blue | #E8EEFF | Physical, selection, info |
| accent.amber | #F4C76B | Warm feature highlight |
| bg.amber / text.amber | #FFF2D6 / #805512 | Organic, pending, due |
| bg.sage / status.success | #DDEFE4 / #237452 | Inorganic, positive |
| bg.peach | #FBE9DD | Occasional warm accent |
| bg.violet / text.violet | #EFE9FA / #6943A0 | Supporting learning category |
| bg.error / status.error | #FBE8E8 / #B54747 | Error, absence |
| border.default | #E4E7EC | Thin neutral outlines |
| bg.disabled | #F0F2F5 | Disabled |
| bg.neutral | #F2F3F6 | Unmarked / neutral |

Accessible foreground defaults when baseline fails: `#475467` on light tints, `#185B42` on sage, `#963737` on soft red; amber ink `#805512` on amber. Use white on royal; ink or semantic dark foreground on pastels, never white on amber/sage. Verify actual contrast, including gradients. Keep original palette intact; use darker foregrounds selectively.

**Feature gradients** (linear, typically horizontal; middle stop ~56%): rich royal `#1E38A1 → #3457D5 → #4D61CB`; deep focus `#172B69 → #2949AA → #3457D5`; enrollment/guardian `#203BA5 → #3457D5`. Reserve for key hero/test/payment cards. Soft gradients: blue `#E3EAFF → #F3F5FF`, amber `#FFF0CF → #FFF8E9`, sage `#D9EFE3 → #F1F8F2`, peach `#FBE7D7 → #FFF5EC`, violet `#E9E5FF → #F5F2FF`. Most surfaces remain flat; no heavy elevation.

## 4. Typography and layout

Use bundled **Manrope**, weights Medium 500, SemiBold 600, Bold 700. Preserve actual logo asset. Sizes/line heights in sp (Figma px reference):

| Style | Size / line height / weight |
|---|---|
| Display | 30 / 38 / 700 |
| Title | 24 / 32 / 700 |
| Section | 18 / 25 / 700 |
| Metric | 32 / 40 / 700 |
| Body large | 16 / 24 / 500 |
| Body | 14 / 21 / 500 |
| Label | 14 / 20 / 600 |
| Caption | 12 / 17 / 500 |
| Micro | 11 / 15 / 600 |

Sentence case for content/actions; uppercase only short eyebrows/status. Left-align content, center welcome and confirmation. Tabular numbers for money, marks and timers; Indian currency grouping. Allow text scaling and wrapping rather than shrinking.

- Reference width 390 dp; side gutters 20, content 350. Responsive rows/columns, not fixed artboard heights or absolute positions. At 390: two tiles 169 each with 12 gap; three tiles 110 each with 10 gap.
- Spacing: 4, 8, 12, 16, 20, 24, 32, 48. Card padding 12–16, internal gap ~12, section gap 16–24, major break 24–32.
- Radius: small 8–12, controls 12, cards 16, hero 20, large 24, metrics 14–16, pill 999. Border 1 dp. Icon tile 40–44, glyph 24.
- CTA height 52 (48 minimum, 56 if needed); field 54 baseline; all interactive hit areas at least 48×48. Use native safe areas, keyboard insets, scrolling, scalable text; no fake status bar or phone bezel.
- Root nav 76 plus device inset, 5 equal tabs; detail app bar 64, auth bar 80 (reference). Keep navigation clear of content.

## 5. Reusable UI components

Use existing component definitions before making another component. Core Figma sets: Button `4:77`, Activity `4:99`, Metric `4:116`, Row `4:142`, Nav `4:248`, Class hero `4:269`. See reference §5–6 for assets and exact variant guidance.

| Component | Styling and behavior |
|---|---|
| Button | 52 high, radius 12, 14/20 semibold. Primary royal/white; pressed deep blue; secondary white/royal border or light outline; tertiary royal text; inverse white/royal on hero. Disabled muted and inert; loading stable size, spinner, prevent duplicate submit. |
| Surface / feature card | White, 16 radius, 1 border; hero 20 radius, rich blue, short eyebrow, title/metric, inverse action. |
| Activity / subject tile | Tinted icon and label/count; whole tile tappable. Physical blue, Organic amber, Inorganic sage; original glyphs. Materials blue, assignments amber, tests violet/blue, attendance sage. |
| Metric / list row | Big number + context; 14–16 radius tint. Row has icon tile, title, metadata, trailing status/amount/chevron; usually 72–96 high for two-line content. |
| Chip / notice | 28-high passive chip, 11/15 semibold explicit status. Interactive chips need 48 hit area. Notice semantic tint, readable icon/text. |
| Input | Persistent label, white, 12–16 radius, 54 high, 14/21 value, 12/17 helper/error, royal focus, accessible error. Phone +91; OTP server-defined length (6 sample), paste/autofill/resend cooldown. |
| Choice / filters | Full-row radio; selected blue tint + 1.5–2 royal outline; filters royal/white selected. 48 hit area. |
| Stepper / upload | Four enrollment step bars, active royal, future neutral, explicit step label. Upload blue tint/dashed border, supported formats, progress, retry/remove/errors. |
| Charts / mastery | Light chart/grid, royal line, readable labels, amber highlights when appropriate. 7-high rounded progress bars; ring with numerator/denominator. No invented data. |
| Calendar | Seven columns; 48×48 hits, centered 40×40 rounded-square tiles (radius 10). Present sage, absent soft red, unmarked neutral, today white + 2 royal outline; status dots/labels and legend. 48 arrows. On narrow screens use safe wider calendar or list; never overlap hits. |
| Payment / exam | Clear amount/ledger/status, sage confirmed success only. Exam timer, selected outline, 48 question navigator, explicit answer/review states. |

Student root tabs: **Home · Academics · Progress · Fees · Profile** (fixed order). Active royal icon/label with pale blue icon background; inactive secondary. Header brand left, bell/avatar right; 48 hit targets. Attendance is a shortcut, not a sixth tab. Detail screens have back navigation. No student tabs in auth, enrollment, checkout, focused exam or guardian-only views unless the canonical design explicitly uses them.

## 6. Screen composition recipes

Choose the nearest final screen; detailed 32-screen inventory and node links in reference §7. Use real components and data, not screenshot backgrounds.

| Pattern | Composition |
|---|---|
| Home | Brand/greeting → blue class hero + flask → metrics → 2×2 shortcuts → upcoming rows → announcements |
| Academics | Active test feature → 3 subject tiles → resources → assignments |
| Attendance | Summary/ring → student-only verify → metrics → calendar → sessions |
| Progress/results | Average/score → chart/metrics → mastery → published test rows |
| Library/list | Header → search/filter → featured item → grouped rows → empty state |
| Task/exam | Summary → instructions/question → state/choices → action; focus on task |
| Fees | Outstanding/paid → next installment → ledger/checkout → verified receipt |
| Auth/enrollment | Actual logo → phone/OTP → labeled form → batch/plan → checkout → pending/confirmed |
| Guardian | Linked-student identity → attendance/score/fees → read-only history/progress/results → guardian-authorized payment |
| Status/empty | Clear icon + title + explanation + recovery/return action |

## 7. Accessibility, states and delivery

- WCAG AA: ordinary text 4.5:1, qualifying large text 3:1, relevant non-text controls 3:1. Test actual rendered values; disabled exceptions only when truly inactive. Semantic labels, focus order, selected/disabled states, screen readers, non-color-only status, reduced motion. 48×48 nonoverlapping targets; test narrow devices, large text, safe areas and scrolling.
- Design loading, empty, error/retry, offline, pending, permission denied, disabled and success states as applicable; preserve layout across states. Modest 150–200 ms control / 200–250 ms navigation transitions if needed (implementation defaults).
- Student/guardian share components but require server-side role checks. Guardian academics/attendance read-only; hide mutations. Guardian fee payments require authorization. Do not route a new test to another attempt's result or a payment to the wrong receipt. OTP, QR/GPS/selfie and payment success must be server-verified. Prototype taps are not live services. No hardcoded demo names, fees, marks or dates.
- Before delivery: inspect approved Figma/export and existing code; reuse tokens and components; compare actual rendered screen at 390 and other sizes; verify interaction states, routes, roles and accessibility; report assumptions and deviations. Do not claim visual or production verification that was not performed.

## 8. Reference on demand

`design-reference.md` retains the complete original specification: §2 colors/gradients, §3 typography, §4 layout, §5 artwork, §6 components, §7 screen inventory, §8 screen states, §9 accessibility/JSON tokens, §10 agent checklist, §11 evidence and limitations. Load just the needed sections. Phase 7 verified 30 screens and 127 planned routes; the two later guardian detail designs and final archive organization require latest live verification. Prior audit still flagged approximate text contrast candidates. Review real rendered UI before claiming accessibility compliance.
