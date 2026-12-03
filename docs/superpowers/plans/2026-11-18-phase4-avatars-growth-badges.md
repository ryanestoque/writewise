# Phase 4 — Student Avatars and Growth Badges Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add shared student avatars and permanent growth badges to the teacher and parent portals.

**Architecture:** FastAPI validates avatar writes and links. The existing Postgres release RPCs publish the rubric, record first publication, insert earned badges, and write parent bell notifications in one transaction. Portal reads use caller RLS and derive border tiers from earned badges.

**Tech Stack:** Supabase Postgres 17, FastAPI, Next.js, TanStack Query, shadcn Base UI, committed SVG assets.

**Spec:** [Phase 4 design](../specs/2026-11-18-phase4-avatars-growth-badges-design.md)

**Revision:** 2026-11-29. The checkpoints are implementation gates on the feature branch. Roll out Phase 4 together after the final gate. The first-publication migration establishes the activation boundary.

## Global Constraints

- Scope all student reads to the signed-in account's roster or linked children. Keep the service-role key in FastAPI.
- Keep badge inserts, parent notifications, and first rubric publication in the existing release transaction. Preserve single, bulk, and grade release response contracts.
- Use `active_submission` and a usable recorded rubric for badge eligibility. Preserve missing optional criteria.
- Keep awards permanent. Use prior history for comparisons and create awards only at qualifying new publications.
- Keep badge notifications in-app. Exclude the triggering worksheet's uploader and preserve existing notification behavior.
- Use existing shadcn Base UI primitives and support keyboard, touch, and reduced motion.
- Use the local ephemeral Supabase stack and the CI test environment in [TESTING.md §3](../../TESTING.md). Generate DB and OpenAPI types from the matching migrated schema and FastAPI application.

## File map

| Area | Entry points and ownership |
|---|---|
| Avatar catalog and writes | `backend/app/api/avatars.py`, `backend/app/api/students.py`, `backend/app/main.py`, `frontend/public/avatars/`, avatar migration |
| Avatar data and presentation | `frontend/lib/hooks/use-students.ts`, `use-dashboard.ts`, `use-submissions.ts`, `use-parent-data.ts`, `frontend/components/student-avatar.tsx`, `avatar-picker-popover.tsx`, roster, dashboard, submission, and progress components |
| Badge transaction | New migrations building on `20261108060218_phase3_gradebook_lifecycle.sql` and `20261108062937_phase3_gradebook_release_recovery.sql`. The existing FastAPI release handlers remain the public entry points. |
| Badge feed and reads | `frontend/lib/hooks/use-student-badges.ts`, `frontend/lib/badges.ts`, badge UI components, the existing account scope, release hooks, notification presentation, and parent portal selection |
| Test and interface contracts | `backend/tests/api/`, `backend/tests/rls/`, `frontend/types/api.ts`, `frontend/types/database.ts`, `docs/API_SPEC.md`, `docs/DATABASE.md`, `docs/DESIGN.md` |

## Checkpoint A — Avatar selection and display

### Task 1 — Persist avatar selections safely

**Files:** Create `backend/app/api/avatars.py`, `backend/tests/api/test_avatars.py`, `frontend/public/avatars/`, and a migration via `supabase migration new phase4_student_avatars`. Update `backend/app/api/students.py`, `backend/app/main.py`, `backend/tests/api/test_students.py`, and the generated contracts.

**Interfaces:** `GET /api/avatars` returns ordered entries `{ slug, label, path }`. Teacher create and update accept optional `avatar_id`. `PATCH /api/students/{student_id}/avatar` accepts exactly `{ avatar_id }` and returns `{ id, avatar_id }`.

- [x] Add API tests for the catalog, default `auto`, explicit slug on create, avatar-only teacher edit, parent edit of a linked child, unlinked child, unexpected parent fields, and invalid slug combined with a parent-email or section change. Assert the existing link and section survive the invalid request. Assert the wire error under `error.code`.
- [x] Run `uv run pytest tests/api/test_students.py tests/api/test_avatars.py -q` in `backend/` after bootstrapping the local test stack. Confirm the new tests fail for the missing avatar contract.
- [x] Add the DB default and restrict the parent mutation to a service-role-only, security-invoker RPC. Lock the student row before taking a key-share lock on the matching parent link, then update only `avatar_id`. Recheck the relationship in the RPC so a revoked link cannot authorize a later write. Revoke execution from `public`, `anon`, and `authenticated`. Add RLS tests for membership and direct write denial in `backend/tests/rls/test_student_avatars.py`.
- [x] Register the avatar router with the existing authenticated-user dependency. Define the ordered launch catalog with 15–20 fixed, distinct slugs and labels. Commit an SVG file at each listed path. Check that every path exists, slug and label values are unique, and the files are served by the frontend. Early preview artwork can use simple SVGs. Keep the ordered automatic set fixed when replacing those files with final artwork.
- [x] Add a shared slug validator for `auto` and catalog entries. Call it before section creation, invite work, or any roster mutation. Return `400 INVALID_AVATAR` for unknown slugs. Preserve the teacher-only roster handlers and their existing response fields. In the narrow parent handler, use the verified parent identity and an explicit Python relationship check before calling the guarded RPC. Use `404 NOT_FOUND` for an absent link.
- [x] Reset the local DB, rerun the avatar API and RLS tests, and regenerate both contracts in the same change. Document the avatar request and response fields, `INVALID_AVATAR`, and the parent write boundary in `docs/API_SPEC.md` and `docs/DATABASE.md`.

The disposable GitHub CI stack verified the migration, both generated contracts, and all 1,076 backend tests. [Task 1 verification](https://github.com/ryanestoque/writewise/actions/runs/46168688667)

### Task 2 — Render and edit avatars in both portals

**Files:** Create `frontend/components/student-avatar.tsx`, `frontend/components/avatar-picker-popover.tsx`, `frontend/lib/hooks/use-avatars.ts`, and `frontend/lib/avatar-utils.ts`. Update the roster page and student dialog, `frontend/lib/hooks/use-students.ts`, `use-dashboard.ts`, `use-submissions.ts`, `use-parent-data.ts`, the class table, student drill-down, teacher submission card, parent latest submission card, parent progress content, and `docs/DESIGN.md`.

**Interfaces:** `resolveAvatarSlug(avatarId, studentId, orderedLaunchSlugs)` resolves `auto` to a stable slug. `StudentAvatar` takes the selected slug or `auto` and an optional border tier. `AvatarPickerPopover` accepts a trigger and a selection callback that resolves after applying or saving the selection.

- [x] Implement the catalog hook with the same-origin `/api/avatars` rewrite and `getAuthToken(createClient())`. Use the catalog path for rendering. Compute the automatic index with an unsigned deterministic hash of the persisted UUID and a modulo of the fixed ordered set. While loading, use the installed Avatar fallback.
- [x] Build the shared picker with Base UI `PopoverTrigger render={...}`, Button and Avatar primitives, a labeled Automatic option, and arrow-key navigation. Return focus to the trigger on close. Keep the parent picker open with a retryable error if saving fails.
- [x] Include `avatar_id` in the roster, dashboard, submission, and linked-child selects and mappings. Keep a single student identity shape per existing hook. Pass the saved value through desktop and mobile variants, submission cards, drill-down, and parent header.
- [x] Add `avatar_id` to the teacher form's validation, defaults, reset, and dirty-state handling. Send the field on create and on an avatar-only edit. Preserve duplicate-add confirmation and Add Another behavior. Send only changed roster fields on edit so an avatar-only change cannot trigger unrelated section or invite writes.
- [x] Connect the parent picker to the narrow PATCH and refresh the linked-child data after success. Refresh the affected roster, dashboard, and submission reads after teacher saves. Provide a labeled parent header action at this checkpoint and move it into badge details in Task 5.
- [x] Run frontend lint and type checks. Manually verify teacher create, edit, Automatic and Add Another, parent save and error states, reload persistence on both portals, and loading, mobile, and keyboard flows. Stop the checkpoint if a saved avatar differs across surfaces.

Checkpoint A browser checks covered arrow-key selection, retry after a simulated save failure, focus return, touch selection, Automatic reset, and reduced motion at 360 px. The user signed off on Checkpoint A on 2026-12-01. [Checkpoint A CI](https://github.com/ryanestoque/writewise/actions/runs/46170102383)

## Checkpoint B — First Steps from release to parent progress

### Task 3 — Add the award store and notification contract

**Files:** Create migrations via `supabase migration new phase4_badge_events` and `supabase migration new phase4_badge_store`. Add `backend/tests/rls/test_growth_badge_storage.py`. Update `frontend/types/database.ts`, `frontend/lib/notifications/presentation.ts`, `frontend/components/notifications/notification-row.tsx`, and `docs/DATABASE.md`.

**Interfaces:** `student_badge` has a unique `(student_id, badge_type)` award. `notification.badge_type` is non-null for `badge_earned` and null for existing event types. Badge events have a student and activity ID and a null submission ID.

- [x] Add RLS and notifications tests using seeded teachers, parents, and students. Assert roster and linked-child SELECT, outsider filtering, and direct insert, update, and delete denial. Assert valid badge event insert, rejected missing badge type, rejected badge type on other events, and preservation of the existing comment and score-release shapes.
- [x] Run `uv run pytest tests/rls/test_growth_badge_storage.py tests/rls/test_notifications.py tests/rls/test_notification_events.py -q` from `backend/` on the local stack. Confirm the new cases fail for the missing schema.
- [x] Commit the enum addition in an earlier migration than the first constraint or function that uses `badge_earned`. Create the ten-value badge enum and read-only award table in the following migration. Keep submission deletion's `ON DELETE SET NULL`, and keep student deletion's `ON DELETE CASCADE`. Grant authenticated SELECT under the roster/parent policies and grant service-role award writes. Use the unique index that starts with `student_id` for student lookups. [Postgres 17 enum migration behavior](https://www.postgresql.org/docs/17/sql-altertype.html#SQL-ALTERTYPE-NOTES)
- [x] Update the current `notification_submission_kind` check from `20261110123214_phase3_submission_comment_writes.sql`. Preserve all its existing branches. Add the badge event with null `submission_id`, and constrain `badge_type` to badge events. Extend the internal `put_notification` path so it inserts the typed payload with the feed row in one statement. Keep the existing six-argument function callable by old producers, and preserve delivery dedupe and the due-soon and returned-only email branches.
- [x] Reset the local DB, rerun the focused database suites, and regenerate database types. Handle the expanded union in the exhaustive bell copy map and add the badge visual in the same change. Task 5 completes the personalized copy and destination before Task 4 is considered ready to roll out.

The disposable CI stack confirmed the missing-schema baseline and passed the focused badge storage and notification suites after the migrations. Database types were generated from that migrated stack. [Task 3 verification](https://github.com/ryanestoque/writewise/actions/runs/46632496936)

### Task 4 — Award First Steps in the release transaction

**Files:** Create a migration via `supabase migration new phase4_first_steps_release` and `backend/tests/rls/test_growth_badge_release.py`. Use existing fixture patterns in `backend/tests/rls/test_submission_lifecycle.py` and `backend/tests/rls/gradebook_support.py`. Regenerate `frontend/types/database.ts`.

**Interfaces:** `submission.first_rubric_released_at timestamptz` records earliest known publication. Private `writewise_internal.growth_recorded_rubric(target_submission_id uuid)` returns zero or one row with the recorded source, composite, and five nullable criterion scores. Private `writewise_internal.award_growth_badges(target_submission_id uuid)` inserts awards for one newly published, counted worksheet. Existing release RPC response shapes stay the same.

- [x] Add failing tests through `POST /api/submissions/{id}/release`, `POST /api/activities/{id}/release`, and `POST /api/activities/{id}/students/{id}/release-grade`. Cover a calibrated worksheet with missing optional criteria, a valid manual-only rubric, grade-only release, repeat release, re-release after a score edit, already released legacy work, return after award, and an inactive or unreleased attempt. Create fixture rows through the existing builders. Supply `uploader_id`, `uploader_role`, and measurement `raw_output`. Let Postgres generate `composite_score`.
- [x] Add parity cases for `growth_recorded_rubric` against the gradebook resolver for calibrated, manual fallback, optional-null, and unusable records. Run representative cases under both scoring engine settings because these are recorded historical values.
- [x] Add recipient, concurrency, and rollback cases. With two linked parents and a parent-uploaded worksheet, assert only the other parent gets a bell event. With a teacher upload, assert both get one. Race releases for the same student in different activities and assert exactly one First Steps award plus one event per eligible parent. In a disposable DB test, force a badge-notification write failure and assert release, marker, and award all roll back. Remove the test failure and retry to prove recovery.
- [x] Run `uv run pytest tests/rls/test_growth_badge_release.py -q` from `backend/` and confirm the expected red cases.
- [x] Add and seed the first publication marker from existing non-null `released_at` values. In the current non-points branch of `public.mutate_student_work` and the latest `writewise_internal.publish_work_grade` body, take a transaction-scoped advisory lock keyed by student before writing a first publication. Keep the existing activity/work lock order and bulk student-ID order. Set `released_at` and the marker in the same update after the existing release authorization and active-attempt checks. Call the private award helper only for the first-publication transition. Bulk release already delegates to these two paths. Preserve the no-op, conflict recovery, and grade-only behavior.
- [x] Implement `growth_recorded_rubric` using the recorded rules in `backend/app/scoring/gradebook.py`. Select a calibrated row when its core criteria are complete, then try the manual rubric with spacing as its only optional criterion. Use the stored calibrated composite when present, otherwise average the available scores from the chosen source. Keep missing criteria null and return zero rows for an unusable rubric. Require the triggering worksheet to be the released row selected by `active_submission`. Award First Steps once and create notifications from returned award rows only.

```sql
insert into public.student_badge (student_id, badge_type, triggered_by_submission_id)
values (work_student, 'first_steps', target_submission_id)
on conflict (student_id, badge_type) do nothing
returning id, badge_type;
```

- [x] Filter the linked-parent recipients by the persisted worksheet uploader ID. Build dedupe keys from the badge award and recipient IDs. Use the existing internal notification delivery helper inside the same transaction. Keep the new helper private, security invoker, and service-role-only. Propagate failures to the release RPC caller.
- [x] Reset and run the new release suite plus the submission lifecycle, gradebook lifecycle, gradebook race, and notification suites. Regenerate the DB contract and confirm the first-release marker survives correction and re-release.

The focused suites passed on disposable Supabase, including release races and rollback. The legacy upgrade proof confirmed the first-publication backfill generated no awards. [Task 4 verification](https://github.com/ryanestoque/writewise/actions/runs/46634888181)

### Task 5 — Show First Steps and land the bell link

**Files:** Create `frontend/lib/badges.ts`, `frontend/lib/hooks/use-student-badges.ts`, `frontend/components/badge-popover.tsx`, and `frontend/components/badge-section.tsx`. Update avatar call sites, `frontend/lib/supabase/account-scope.ts`, `frontend/lib/hooks/use-activity-work.ts`, `use-gradebook.ts`, notification presentation and parser, parent portal provider, and progress content.

**Interfaces:** `useStudentBadges(accountId, studentIds)` returns earned rows grouped by student. `getBorderTier(badgeTypes)` returns the highest earned tier or zero. A badge bell row with a typed `badge_type` links to `/progress?child={student_id}#growth-badges`.

- [x] Query `student_badge` with caller RLS using the visible student IDs in batches. Key cached data by viewer and sorted student IDs, and clear it through account-scope cleanup. Fetch from page or list boundaries so avatar rows do not each issue a request. Reuse the grouped records for tier, popover, and badge card. Invalidate scoped badge queries on single, batch, bulk and individual grade release success. Refresh the selected child's badge data when landing from a bell link.
- [x] Render Default and Starter borders. On roster, dashboard, submission, drill-down, and parent progress surfaces wrap the avatar in a badge-details trigger. Include student name, tier name, earned date, and the First Steps unlock description. Show a persistent badge card on both progress surfaces with separate loading, empty, and error states. Put the parent's **Change avatar** action in badge details, opening a separate picker with its own trigger and focus return.
- [x] Use the typed `badge_type` and existing RLS-hydrated student label to produce the bell message. Add a child-only progress destination to the parser and parent provider. Accept one valid child UUID and verify the current child link before selecting it. Scroll to the badge card after it renders. Keep comment, worksheet, and grades destinations working and keep badge navigation from opening a worksheet dialog.
- [ ] Run frontend lint and type checks. Verify the First Steps flow through each release entry point. Check one bell event per eligible parent, uploader exclusion, correct child selection in a family with two children, a revoked link, and the persistent card and border in both portals. Include account switching and keyboard/mobile checks.
- [ ] Review Checkpoint B before expanding badge logic. Confirm the award stores the triggering worksheet ID and time, the bell event uses the correct student and badge, and old worksheets serve as comparison history. Verify the notification constraint and existing outbox behavior in the database tests.

Browser checks with synthetic awards confirmed the earned and locked states, Starter and Default borders, and keyboard and touch focus return for the avatar details and nested picker. Route checks covered valid and malformed badge links and preserved comments and grade targets. The signed-in, two-child bell walkthrough remains open.

## Checkpoint C — Complete the badge catalog and presentation

### Task 6 — Evaluate the remaining badges at publication

**Files:** Create a migration via `supabase migration new phase4_growth_badge_rules`. Add `backend/tests/rls/test_growth_badge_rules.py` and extend `backend/tests/rls/test_growth_badge_release.py`. Use `backend/app/scoring/gradebook.py` and `frontend/lib/utils/scoring.ts` as the existing recorded-score and band contracts.

**Interfaces:** Use `writewise_internal.growth_recorded_rubric(target_submission_id uuid)` for each eligible worksheet. The award helper from Task 4 evaluates the ten-value catalog at its triggering worksheet.

- [x] Add table-driven rules tests. Verify one improvement, three consecutive increases across four scores, ties, three comparable criterion increases, five comparable increases, missing-to-present spacing/slant, exact 25/50/75 band boundaries, a skipped band, an initial Excellent score, falling bands, and three-worksheet consistency windows. Assert the exact award set for each case, including absence of lower-band awards on a jump.
- [x] Add fixtures for pinned selection and superseded attempts, equal creation timestamps with UUID tie-breaking, an older worksheet released after a newer upload, pre-activation baseline history, and improvements found only in earlier windows.
- [x] Run `uv run pytest tests/rls/test_growth_badge_rules.py tests/rls/test_growth_badge_release.py -q` and confirm the rule assertions fail before the extension.
- [x] Build the history from the current `active_submission` selection across activities. Join the recorded-rubric projection and require a release timestamp. Filter through `(created_at, id) <= (trigger_created_at, trigger_id)` and order by that pair. Carry the nullable criteria through to the evaluator.
- [x] Expand the existing evaluator to compute only windows ending at the trigger. Count criterion increases where both values exist. Insert all qualifying badges through the existing conflict-safe path and produce one in-app event per newly inserted badge and eligible parent. Return, score correction, replacement, and deletion must preserve earned rows and never reattribute them.
- [ ] Rerun the scoring parity and release suites, including concurrency, rollback, and first-publication cases. Check the history query plan against representative local fixtures and confirm batch release stays within existing request limits.

### Task 7 — Ship the final art, catalog, and celebration

**Files:** Update `frontend/public/avatars/`, `frontend/lib/badges.ts`, the avatar and badge components, the teacher submission result page at `frontend/app/(teacher)/activities/[id]/submissions/[submissionId]/page.tsx`, and `frontend/components/parent/worksheet-view-dialog.tsx`. Update affected screens and tokens in `docs/DESIGN.md` and `DESIGN.md`.

**Interfaces:** Badge metadata covers all ten enum values. The avatar frame follows the tier lookup in spec §4. Result views read awards linked to the displayed submission through caller RLS.

- [x] Replace preview SVGs with the 15–20 launch illustrations using the fixed slugs. Add four reusable decorative frame SVGs and ten labeled badge icons. Keep the Tier 1 CSS ring and a static reduced-motion equivalent for the Tier 5 shimmer.
- [ ] Show all earned and locked badges from the active catalog. Keep unlock copy specific to the actual condition and visually distinguish locked status with text. Check the roster, class table, submission cards, drill-down, and parent header for correct triggers and borders on desktop and mobile.
- [ ] Render the celebration on the teacher result and parent released worksheet detail using awards with the matching `triggered_by_submission_id`. Show the badge names, icons, descriptions, and updated avatar border. Record the animation as seen per viewer and award within the tab. Keep a visible static reveal for reduced motion and on revisits. Verify fresh teacher release updates the open result view and the parent uploader can see the celebration after release.
- [ ] Manually verify the ten-badge catalog, arrow keys and focus return, loading and empty states, notification copy, motion settings, desktop and mobile layout, and an award surviving return or submission deletion.

Browser testing with synthetic data covered all ten badges, earned and locked labels, the all-locked state, popover focus return, desktop and 360px layouts, the first reveal, a static revisit, and the reduced-motion Mastery frame. The signed-in walkthrough covers release in the teacher worksheet and the parent’s result, notification, and Progress views.

## Final verification and handoff

- [ ] Run `supabase start` and `supabase db reset --local` from the repo root, then configure the explicit local test environment described in [TESTING.md §3.1](../../TESTING.md). From `backend/`, run `uv run ruff check .` and `uv run pytest`.
- [ ] Before stopping the stack, generate `frontend/types/database.ts` with `supabase gen types typescript --local` from the migrated schema. Export `app.openapi()` under the test environment and regenerate `frontend/types/api.ts` with the pinned generator, as shown in the [CI contract check](../../../.github/workflows/ci.yml). Confirm the generated diff matches the new API and DB contracts.
- [ ] Run `supabase stop` from the repo root.
- [ ] From `frontend/`, run `npx eslint .` and `npx tsc --noEmit`. Record the manual flows in the PR description and identify which spec sections were checked.
- [ ] Review the schema and UI changes as a coordinated rollout. Confirm badge production begins with the activation migration, the frontend handles the new event and payload when that migration goes live, and rollout creates no historical award or notification backlog.
