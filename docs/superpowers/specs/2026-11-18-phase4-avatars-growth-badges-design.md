# Phase 4 — Student Avatars and Growth Badges design

**Date:** 2026-11-18 (Asia/Manila)
**Status:** Approved for implementation planning on 2026-11-18 and revised after review on 2026-11-29. Application implementation and rollout are pending.

**Scope source:** Defense panel feedback requesting a simple reward/progress system for students. Post-defense enhancement with no timeline pressure.

## 1. Product decisions

1. The feature is a **post-defense Phase 4** enhancement. No external deadline constrains it.
2. The purpose is **parent motivation** — giving parents a visible, feel-good signal when their child improves. The defense panel's feedback was that parents will be happy to see children improving or reaching a certain status.
3. The reward appears on **both portals** — teacher and parent.
4. Growth badges reward improvement over time. First Steps recognizes participation, and consistency badges recognize sustained results. The existing band indicator continues to show the current assessment.
5. Once earned, a badge is **permanent** (high-water mark). A student whose composite band drops on a later submission does not lose the badge. The badge is a reward system; the existing band indicator shows current status.
6. The visual form is **cartoon avatars with decorative borders** (Reddit-inspired). Avatars are handwriting/stationery-themed SVG illustrations committed to the repo. The border around the avatar evolves as the student earns badges.
7. The student's highest-tier earned badge determines their avatar border.
8. Cartoon avatars appear in teacher roster rows and mobile cards, the class dashboard, submission cards, the student drill-down header, and the parent progress header.
9. The teacher picks the avatar when creating/editing a student; the parent can change it later. Both use the same popover picker component.
10. If the teacher skips avatar selection, the system assigns a stable avatar based on the student ID and the ordered launch pool.
11. The student's first qualifying release after Phase 4 activation earns **First Steps**. Earlier released, counted worksheets can supply comparison history. Badge awards begin with qualifying releases after activation, and the highest earned tier is derived at read time.
12. Only **released, counted** submissions drive badge comparisons — consistent with how trends, progress charts and all other progress surfaces work per Phase 3 Slice 2.
13. New badge awards produce both an **inline celebration** on the submission result screen and a **bell notification** for parents who were not the uploader. Notifications use the existing Phase 3 Slice 3 bell infrastructure.
14. Users discover earned and unearned badges by **tapping the avatar** anywhere it appears (popover detail) and by viewing a **persistent badge card** on the parent progress view and teacher per-student drill-down.

Build this in three checkpoints on the feature branch. Complete avatar selection and display first. Then prove First Steps through release, the parent bell, and both progress surfaces. Finish the remaining badges, art, and celebration before the coordinated Phase 4 rollout.

## 2. Avatar system

### 2.1 Pool and assets

Fifteen to twenty handwriting/stationery-themed SVG illustrations: pen characters, notebook creatures, ink-drop mascots, eraser buddies, pencil pals. Thematically tied to WriteWise's domain rather than generic animals or abstract shapes.

- Format: SVG, committed to the repo (e.g. `frontend/public/avatars/`). Not stored in Supabase Storage.
- Scalable and themeable: SVGs can be color-tinted to match border tiers if desired.
- Production path: AI-generated drafts cleaned up in Figma or Illustrator.

### 2.2 Selection UX

A shadcn Popover presents a grid of avatar choices. Both portals use the same picker. A selection closes the picker after it is applied to the teacher's form or successfully saved for the parent.

- **Teacher entry point:** the "Add Student" and "Edit Student" forms. Avatar selection is optional.
- **Parent entry point:** open badge details from the child's avatar in the `/progress` header, then choose **Change avatar**. The parent can change the avatar for a linked child.

### 2.3 Fallback

When a teacher leaves the avatar on Automatic, resolve the student UUID against the ordered launch pool with a deterministic hash. Freeze that ordered set after rollout so adding selectable artwork does not reshuffle existing automatic avatars. Teacher and parent can choose a specific avatar or switch back to Automatic at any time.

## 3. Badge catalog

Ten badges in five categories. Evaluate each condition at the worksheet being released, using the eligible history up to that worksheet.

### 3.1 Participation

| Badge | Trigger |
|---|---|
| **First Steps** | First qualifying release per student after Phase 4 activation, including students who have earlier released worksheets. |

### 3.2 Improvement

| Badge | Trigger |
|---|---|
| **First Improvement** | First qualifying release after activation with a higher composite than the previous eligible worksheet. |
| **On a Roll** | Composite increased on three consecutive comparisons ending at the triggering worksheet. This takes four eligible worksheets. A tie or drop breaks the streak. |

### 3.3 Criterion breadth

| Badge | Trigger |
|---|---|
| **Well-Rounded** | Improved in three or more of five criteria in a single submission compared to the previous counted submission. |
| **Clean Sweep** | Improved in all five criteria in a single submission compared to the previous counted submission. |

### 3.4 Band milestones

| Badge | Trigger |
|---|---|
| **Reached Developing** | Composite moves up from Needs Improvement to Developing. |
| **Reached Satisfactory** | Composite moves up into Satisfactory. |
| **Reached Excellent** | Composite moves up into Excellent. |

Award the destination band once. A jump from Developing to Excellent qualifies for Reached Excellent. An initial score, a tie in bands, or a drop does not earn a band milestone. Use the existing composite thresholds of 25, 50, and 75.

### 3.5 Consistency

| Badge | Trigger |
|---|---|
| **Steady Hand** | Maintained Satisfactory or above for three consecutive counted submissions. |
| **Master Penman** | Maintained Excellent for three consecutive counted submissions. |

### 3.6 Comparison semantics

"Previous" means the preceding eligible worksheet for that student across activities in ascending `(created_at, id)` order. An eligible worksheet is completed, released, selected by `active_submission`, and has a usable recorded rubric. Returned, rejected, superseded, and unreleased attempts are outside the comparison history.

Resolve scores using the recorded-score rules used by the gradebook. Prefer a complete calibrated record, with a complete manual rubric as fallback. Preserve optional missing scores as missing. Compare a criterion only when both worksheets have a value for it. Well-Rounded requires at least three comparable increases and Clean Sweep requires five. Composite comparisons use the recorded composite or the normal recorded-score fallback.

Evaluate windows ending at the triggering worksheet. For an older worksheet released out of order, later-uploaded worksheets cannot complete its window. A three-worksheet consistency window may include earlier eligible worksheets from before activation. Record the award date and the qualifying submission that completed the condition. Later returns, replacements, score edits, and drops leave earned badges intact.

## 4. Border tier system

### 4.1 Tier mapping

The ten badges map to six visual border tiers. The student's highest-tier badge determines their current border. Multiple badges within the same tier are collected achievements that do not change the border appearance.

| Tier | Name | Border color | Border complexity | Unlocking badges |
|---|---|---|---|---|
| 0 | Default | Thin `border` gray (`#E3E6E4`) | Simple circle | No badges earned |
| 1 | Starter | `brand-600` teal (`#1B6B63`) ring | Clean circle, slightly thicker | First Steps |
| 2 | Growing | `band-2` gold (`#C9A227`) ring | Circle with subtle pen-stroke flourish | First Improvement, On a Roll, Well-Rounded |
| 3 | Strong | `band-3` sage (`#7C9B6E`) ring | Circle with ornamental frame elements | Reached Developing, Reached Satisfactory, Clean Sweep |
| 4 | Outstanding | `band-4` forest (`#4A8B5C`) ring with glow | Full ornate frame with flourishes | Reached Excellent, Steady Hand |
| 5 | Mastery | `band-4` forest with `band-2` gold accent | Elaborate frame with animated shimmer | Master Penman |

### 4.2 Color source

Border colors reuse the existing band color tokens from DESIGN.md §2.1. No new palette entries are introduced. The progression (gray → teal → gold → sage → forest → forest-gold) avoids alarm-coded red, consistent with the band color system's design intent.

### 4.3 Motion

The Tier 5 animated shimmer respects `prefers-reduced-motion` and falls back to a static glow. All other border tiers are static. Consistent with DESIGN.md §2.6's scoped motion policy.

### 4.4 Border asset format

Tier 1 is a CSS ring (no asset). Tiers 2 through 5 require decorative SVG frame assets committed alongside the avatar pool. These are reusable across all avatar characters.

## 5. Badge discoverability

### 5.1 New badge celebration

When a teacher releases a qualifying worksheet and it earns one or more new badges:

- **Inline celebration** on the teacher submission result and parent released worksheet detail. Read the award from its persisted triggering submission. Show the badge name, icon, description, and updated avatar border. Play the reveal once per award per viewing account in a tab, with a static reveal for reduced motion.
- **Bell notification** for parents who were not the uploader: a notification in the existing Phase 3 Slice 3 bell system. Event type: `badge_earned`. Copy: "[Student] earned the '[Badge Name]' badge!" No score, image, or measurement data appears in the notification body.

### 5.2 Avatar tap popover

Tapping or clicking the avatar and border on the student surfaces in §1 opens a popover or bottom sheet showing:

- Student name and current avatar with its border.
- Current border tier name.
- Earned badges: listed with name, icon, and earned date.
- Unearned badges: grayed out, with descriptions of how to unlock them.
- On the parent progress header, a **Change avatar** action opens the avatar picker (§2.2). Teachers customize avatars in the student forms.

The badge popover and the avatar picker are **separate popovers** — the badge popover shows achievement details and includes a link/button to open the avatar picker. They do not share a trigger.

### 5.3 Persistent badge section

The parent `/progress` view and the teacher student drill-down show a persistent earned-badge card with a distinct empty state. During the First Steps checkpoint, show First Steps as the available badge. Release the remaining catalog together with the corresponding rules and art.

## 6. Data model

### 6.1 New enum

```sql
CREATE TYPE public.badge_type AS ENUM (
  'first_steps',
  'first_improvement',
  'on_a_roll',
  'well_rounded',
  'clean_sweep',
  'reached_developing',
  'reached_satisfactory',
  'reached_excellent',
  'steady_hand',
  'master_penman'
);
```

### 6.2 Student avatar column

```sql
ALTER TABLE public.student
  ADD COLUMN avatar_id text NOT NULL DEFAULT 'auto';
```

A value of `'auto'` means system-assigned via deterministic hash. Any other value is a chosen avatar slug matching a filename in the committed SVG pool. Validation: the backend rejects avatar IDs not present in the known pool.

### 6.3 Earned badges table

```sql
CREATE TABLE public.student_badge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.student(id) ON DELETE CASCADE,
  badge_type public.badge_type NOT NULL,
  earned_at timestamptz NOT NULL DEFAULT now(),
  triggered_by_submission_id uuid REFERENCES public.submission(id) ON DELETE SET NULL,
  UNIQUE (student_id, badge_type)
);
```

- `ON DELETE CASCADE` on `student_id`: deleting a student removes their badges.
- `ON DELETE SET NULL` on `triggered_by_submission_id`: deleting the triggering submission nullifies the reference but preserves the badge (badges are permanent).
- `UNIQUE (student_id, badge_type)`: each badge is earned at most once per student.
- Badge awards are write-once. Foreign-key actions cover student and triggering worksheet deletion.

### 6.4 Border tier derivation

The border tier is **derived at read time** from the student's earned badges. No stored tier column. Query: select all `badge_type` values for the student, map each to its tier per §4.1, return the maximum. At most ten rows per student, negligible cost.

### 6.5 RLS

- Teachers see badges for students in their roster (via `teacher_student` join, consistent with existing student RLS patterns).
- Parents see badges for their linked children (via `student_parent` join, consistent with existing parent RLS patterns).
- Badge rows are read-only from the client. The service-role release RPCs write badges through internal SQL. Authenticated clients use the existing roster or child relationship for scoped reads.
- `avatar_id` follows the existing student row's read policies. Teacher writes use the authorized student create and update paths. Parent writes accept only `avatar_id` through a linked-child endpoint. The backend validates the slug before any write and checks the active relationship when saving.

## 7. Badge computation

### 7.1 Trigger point

Evaluate badge rules inside the existing release RPC transaction for single worksheet release, bulk activity release, and individual grade release when it first publishes a rubric. Grade-only points releases, uploads, score edits, and repeat calls on an already published rubric do not trigger evaluation.

Persist the first observed rubric publication in `submission.first_rubric_released_at`, independently of the mutable `released_at`. Seed the marker from rows with a release timestamp at activation, without writing badges or notifications. A row with no retained release timestamp and no marker is first observed when it is published under Phase 4. Retain the marker through return and re-release.

### 7.2 Evaluation procedure

For the student whose submission was just released:

1. Serialize first publications per student, preserving the existing activity and work lock order. Bulk release acquires student locks in student-ID order.
2. Confirm that the submission is the counted attempt and record the immutable publication marker in the same transaction as rubric release.
3. Resolve the recorded rubric. If it is usable, evaluate the active catalog using the history prefix through the triggering worksheet.
4. Insert awards with `ON CONFLICT (student_id, badge_type) DO NOTHING RETURNING`. Set `triggered_by_submission_id` to the worksheet that completes the condition.
5. Create a `badge_earned` event per eligible parent for each award returned by the insert. Exclude the triggering worksheet's `uploader_id`.

Release, the first-publication marker, awards, and notification delivery records commit together. A write failure rolls the transaction back so a retry can complete it.

### 7.3 Idempotency

Repeat requests and re-publication after return or score correction preserve existing awards and notification counts. The first-publication marker gates evaluation, and the unique award key and notification delivery key protect concurrent retries.

## 8. API surface

| Endpoint | Method | Description |
|---|---|---|
| `POST /api/students` | POST | Teacher creates a student and can supply `avatar_id`. Omission uses Automatic. |
| `PATCH /api/students/{id}` | PATCH | Teacher updates a roster student. Omission leaves the existing avatar selection in place. |
| `PATCH /api/students/{id}/avatar` | PATCH | Linked parent sends `{ "avatar_id": "pen" }` and receives `{ "id": "<student UUID>", "avatar_id": "pen" }`. The body accepts only `avatar_id`. |
| `GET /api/avatars` | GET | Returns the ordered static pool to a signed-in user as entries with `slug`, accessible `label`, and SVG `path`. |

All avatar writes accept `auto` or a known slug and report `400 INVALID_AVATAR` for unknown slugs using the standard error envelope. Unlinked parent access returns `404 NOT_FOUND`. Award reads use `student_badge` through caller RLS and are batched for list surfaces. Badge awards run inside the existing release operations.

## 9. Notification event

A new `badge_earned` event type is added to the Phase 3 Slice 3 notification system.

- **Recipients:** linked parents whose ID differs from the triggering worksheet's `uploader_id`. A teacher upload therefore allows notification of all linked parents.
- **Teacher recipient:** none. Teachers see badges directly on their portal surfaces.
- **Copy:** "[Student] earned the '[Badge Name]' badge!"
- **Destination:** `/progress?child={student_id}#growth-badges`. Validate the child link and select that child without opening a worksheet dialog.
- **Payload:** set `notification.badge_type` to the awarded enum value. Keep the existing activity and student IDs, and set `submission_id` to null. Derive the badge name from the enum for display. The bell copy contains no score, image, measurement, or diagnostic data. Delivery is in-app.
- **Deduplication:** one notification per badge earned per parent. A bulk release that triggers multiple badges for the same student sends one notification per badge.

## 10. Voice and copy

Badge names and descriptions follow DESIGN.md §8.1 copy register: short, plain, jargon-free, active voice. Badge descriptions use encouraging growth framing consistent with §8.2 diagnostic note voice. No judgment-coded language ("poor," "bad," "fails to"). The unearned badge descriptions explain how to unlock them in terms of what the student can do next, not what they have failed to do.

## 11. Accessibility

- **Color is never the sole signal.** Each border tier is paired with the tier name in the avatar tap popover. Border color alone does not communicate tier — the popover text does.
- **Badge icons** pair their visual with text labels (badge name). No icon-only display.
- **Popover** follows existing shadcn Popover keyboard and screen reader patterns.
- **Celebration animation** respects `prefers-reduced-motion`, falling back to a static badge reveal.
- **Avatar picker** popover grid supports keyboard navigation (arrow keys) and has descriptive labels for each option.

## 12. Art and acceptance

- Finish the 15–20 SVG avatar illustrations, ten badge icons, and four decorative border frames for Tiers 2–5 before rollout.
- Verify the release-triggered celebration and Tier 5 shimmer with reduced motion, and review badge unlock copy against DESIGN.md.
- Verify retries, cross-activity concurrent release, transaction rollback, linked and unlinked callers, the child-only bell destination, and avatar persistence across teacher and parent views.
- Keep email integration outside Phase 4.
