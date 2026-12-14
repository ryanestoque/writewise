# WriteWise — Database Schema

**A Computer Vision and CNN-Based Diagnostic Cursive Handwriting Assessment and Progress Monitoring System**

- **Document type:** Internal engineering build guide (companion to `PRD.md`, `ARCHITECTURE.md`, `DESIGN.md`, `CV_PIPELINE.md`, `ML_PIPELINE.md`, `API_SPEC.md`, `TECH_STACK.md`, `SECURITY.md`, `TESTING.md`, `DEPLOYMENT.md`)
- **Scope:** the full Postgres schema across 56 versioned migrations (`supabase/migrations/*.sql`) — 18 public tables (+ `writewise_internal.notification_delivery`), 2 security-invoker views (`active_submission`, `activity_work_state`), 6 enums, 30 public RPC functions, RLS policies, Storage policies, and indexes.
- **Status:** Production (Post-Defense, December 2026)

---

## 1. Conventions

Established once here so individual table sections below don't repeat them.

- **Primary keys:** `uuid`, `default gen_random_uuid()`, on every entity table (composite keys on join/work/grade tables).
- **Identity tables:** `teacher.id` and `parent.id` **are** `auth.users.id` directly (`primary key references auth.users(id)`).
- **Naming:** `snake_case`, singular table names (`teacher`, not `teachers`).
- **Timestamps:** `timestamptz`, never bare `timestamp`. `created_at default now()` on entity tables. `updated_at` with shared `public.set_updated_at()` trigger on `student`, `submission`, `section` (`0020`), and `student_work` (`20261102112156`).
- **Enums:** native Postgres `enum` types for closed sets (`user_role`, `submission_status`, `score_band`, `return_reason`, `notification_type`, `badge_type`), generated straight into TypeScript literal unions by `supabase gen types typescript` (`frontend/types/database.ts`).
- **`ON DELETE` behavior:**
  - **Identity/roster cleanup** (`auth.users` → `teacher`/`parent`; `teacher`/`student`/`parent` → join-table rows): `CASCADE`.
  - **Account deletion vs. research data** (`teacher`/`student` → `activity`/`submission`): `RESTRICT`.
  - **Submission attempt deletion** (`submission` → `measurement`/`manual_score`/comment thread/public notices): `CASCADE` (`0019_submission_cascade_delete.sql` and Phase 3 migrations).
- **Access pattern (`ARCHITECTURE.md` §4):** Most browser RLS policies are `SELECT`-only; writes flow through FastAPI service-role RPCs. Three narrow browser `UPDATE` policies exist for self-profile settings (`teacher` `0016`, `parent` `0017`) and `activity.is_archived` (`0012`).
- **Migrations:** SQL-first via Supabase CLI (`supabase/migrations/*.sql`), verified in CI with 8 legacy upgrade proofs and generated-type drift checks.

---

## 2. Entity Overview

```
auth.users ──1:1──► teacher ──┐
                               ├──M:N──► teacher_student ◄──M:N──┐
auth.users ──1:1──► parent ────┼──M:N──► student_parent ◄────────┤
                               │                                 │
                               ├──1:N──► section ──1:N──────► student ──1:N──► student_badge
                               │                                 │
                         activity ──1:N──► activity_assignment   │
                               │                                 │
                               ├──1:N──► student_work ◄──────────┤
                               │             └──1:1──► student_work_grade
                               │                                 │
                               └───────────► submission ◄────────┘
                                               ├──1:1──► measurement
                                               ├──1:1──► manual_score (retained history)
                                               └──1:1──► submission_comment_thread ──1:N──► private_comment

notification ──1:0..1──► email_outbox   (backed by writewise_internal.notification_delivery)
```

**Public tables (18):** `teacher`, `parent`, `section`, `student`, `teacher_student`, `student_parent`, `activity`, `activity_assignment`, `submission`, `measurement`, `manual_score`, `student_work`, `student_work_grade`, `notification`, `email_outbox`, `submission_comment_thread`, `private_comment`, `student_badge` (+ internal `writewise_internal.notification_delivery`). **Public views (2):** `active_submission`, `activity_work_state`.

---

## 3. Enum Types

```sql
-- migration: 0001_enums.sql
create type public.user_role as enum ('teacher', 'parent');
create type public.submission_status as enum ('processing', 'completed', 'rejected'); -- + 'returned' in 20261102112153
create type public.score_band as enum ('needs_improvement', 'developing', 'satisfactory', 'excellent');

-- Phase 3 & Phase 4 enums:
-- 20261102112156_phase3_return_release.sql
create type public.return_reason as enum (
  'wrong_worksheet', 'blurry_or_cropped', 'wrong_target_text', 'incomplete', 'other'
);

-- 20261103010000 (+ 'comment_posted' in 20261109122558, + 'badge_earned' in 20261201105709)
create type public.notification_type as enum (
  'activity_assigned', 'due_soon', 'submission_returned', 'submission_rejected',
  'score_released', 'activity_missing', 'resubmitted_after_return',
  'comment_posted', 'badge_earned'
);

-- 20261201105711_phase4_badge_store.sql
create type public.badge_type as enum (
  'first_steps', 'first_improvement', 'on_a_roll', 'well_rounded', 'clean_sweep',
  'reached_developing', 'reached_satisfactory', 'reached_excellent',
  'steady_hand', 'master_penman'
);
```

`score_band` encodes the four qualitative bands (`Needs Improvement`, `Developing`, `Satisfactory`, `Excellent`) used across manual rubrics and diagnostic feedback.

---

## 4. Identity — `teacher`, `parent`

```sql
-- migrations: 0002_identity.sql, 0016_teacher_settings.sql, 20261103120102_phase3_email_store.sql
create table public.teacher (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  school_name text,                                  -- 0016_teacher_settings.sql
  email_notifications boolean not null default true, -- 20261103120102
  created_at timestamptz not null default now()
);

-- migrations: 0002_identity.sql, 20261103120102_phase3_email_store.sql
create table public.parent (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  email_notifications boolean not null default true, -- 20261103120102
  created_at timestamptz not null default now()
);
```

`full_name` and `email` are denormalized off `auth.users` for safe client-side RLS queries.

### 4.1 Hardened Auto-Provisioning & Role-Lock Triggers (`0014`, `0015`, `0016`, `0021`)

Migration `0021_harden_auth_metadata.sql` hardened auth provisioning against metadata spoofing:

- **`before_auth_user_created` (`ensure_user_role_metadata()`):** Whitelists `raw_user_meta_data ->> 'role'` to `('teacher', 'parent')` (defaulting to `'teacher'`) and **strips `student_id`** from metadata.
- **`before_auth_user_updated` (`lock_user_role_metadata()`):** Locks `role` against client modification and **strips `student_id`**.
- **`on_auth_user_created_or_updated` (`handle_new_user()` on `after insert or update of raw_user_meta_data, email, confirmed_at, email_confirmed_at`):** Upserts `public.teacher` (including `school_name`) or `public.parent`, marks `student.parent_status = 'active'` once confirmed, and **never** creates `student_parent` links from untrusted metadata. Parent-to-student linking is performed explicitly in FastAPI (`backend/app/api/students.py`) under teacher roster authorization.

---

## 5. Roster — `section`, `student`, `teacher_student`, `student_parent`

```sql
-- migration: 0020_class_sections.sql (ADR 0004)
create table public.section (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teacher(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_teacher_section_name unique (teacher_id, name)
);

create trigger set_section_updated_at
  before update on public.section
  for each row execute function public.set_updated_at();

-- migrations: 0003_roster.sql, 0011_add_parent_email_to_student.sql, 0015_parent_invite_status.sql, 0020_class_sections.sql, 20261128164739_phase4_student_avatars.sql
create table public.student (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  section text not null, -- denormalized string kept in sync with section.name (ADR 0004)
  section_id uuid references public.section(id) on delete restrict, -- relational FK
  parent_email text, -- optional parent contact/invite email
  parent_status text check (parent_status in ('pending', 'active')), -- 0015_parent_invite_status.sql
  avatar_id text not null default 'auto', -- 20261128164739_phase4_student_avatars.sql
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger set_student_updated_at
  before update on public.student
  for each row execute function public.set_updated_at();
```

Stores the core roster entity (`full_name` + `section` / `section_id`, plus optional `parent_email` for immediate contact tracking and portal invitations). Per ADR 0004, `section_id` establishes referential integrity to `public.section`, while `student.section` is preserved as a synchronized denormalized string to prevent breaking client queries and exports. No LRN/external ID: the PRD never scopes one, the paper consent forms don't collect one, and disambiguating duplicate names within a class is a roster-UI concern the teacher already handles by construction (they added the student), not a schema one.

```sql
create table public.teacher_student (
  teacher_id uuid not null references public.teacher(id) on delete cascade,
  student_id uuid not null references public.student(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (teacher_id, student_id)
);

create table public.student_parent (
  student_id uuid not null references public.student(id) on delete cascade,
  parent_id uuid not null references public.parent(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (student_id, parent_id)
);
```

Plain many-to-many join tables, no `active`/`removed_at` soft-delete columns. A mid-year roster change (ARCHITECTURE §6's "supports co-taught sections, mid-year class changes") is just a row delete + insert — this is a single 9-week pilot, not a system that needs "who taught whom, when" history, and `submission` rows keep their own `student_id` independently of current roster state either way, so Phase 1 data integrity was never at risk from keeping this simple.

### Student avatars

Existing students and new students without an explicit choice use `auto`. The frontend resolves it against the fixed launch catalog. Teachers and parents read `student.avatar_id` under the existing roster and linked-child SELECT policies. FastAPI validates the catalog selection before writing it.

For parent changes, FastAPI checks `student_parent` using the verified caller ID, then calls `public.update_linked_student_avatar`. The security-invoker function grants execution to `service_role` only. It locks the student first and takes a key-share lock on the current parent link before updating `avatar_id`. If the link disappeared before that check, the function returns no row.

---

## 6. `activity`

```sql
-- migrations: 0004_activity.sql, 0012_activity_archive.sql, 20261101132822_phase3_assignments.sql, 20261108045526_phase3_gradebook_store.sql

create table public.activity (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  target_text text not null,
  instructions text,
  is_take_home boolean not null default false,
  is_archived boolean not null default false,       -- 0012_activity_archive.sql
  due_at timestamptz,                               -- 20261101132822
  close_after_due boolean not null default false,   -- 20261101132822
  points_possible numeric,                          -- 20261108045526 (Phase 3 Slice 5)
  points_revision bigint not null default 0,        -- 20261108045526 (Phase 3 Slice 5)
  created_by uuid not null references public.teacher(id) on delete restrict,
  created_at timestamptz not null default now()
);
```

**Slice 1 schema (migration `20261101132822_phase3_assignments.sql`):** adds nonblank required `title`, nullable `instructions`/`due_at timestamptz`, and `close_after_due boolean default false`. Closure requires a due date. Existing titles use the first 60 trimmed target-text characters (blank legacy text falls back to Handwriting practice). Browser displays use Asia/Manila; storage uses timestamptz.

`activity_assignment` has UUID primary key, cascading activity/section/student foreign keys, a timestamp, and exactly one section/student target per row. Partial unique indexes prevent repeated targets, and target-first indexes support child lookups. Section membership remains live: a student must still belong to the activity owner's roster, and a section target applies to that child's current owned section. A direct target does not survive roster removal as upload authorization.

Backfill targets all of the owning teacher's sections and adds direct targets for legacy roster students not covered by those sections (null/foreign section included). Empty-roster teachers keep zero targets. No submission history is rewritten. New creation/replacement requires nonempty targets; unrelated legacy edits may omit them.

`is_assigned(activity_id, student_id)` is a scoped SECURITY DEFINER lookup with an empty search path, fully qualified references, and no PUBLIC/anon execution. It checks caller ownership/parent link/service-role claims and current roster membership before returning a result, avoiding recursive activity/assignment RLS. Authenticated callers receive SELECT-only target access under RLS: teachers see their activity targets; parents see only target rows matching their own children. Parent activity metadata now includes assigned in-class work; uploads remain take-home only. UI queries must additionally filter for the selected child because parent RLS covers all linked siblings.

Service-only SECURITY INVOKER `create_assigned_activity` and `update_assigned_activity` RPCs accept the authenticated teacher ID supplied by FastAPI, independently validate ownership, lock updates, and persist fields/target replacement in one transaction. SQLSTATE `22023` maps to INVALID_ASSIGNMENT_TARGET; `P0002` maps to NOT_FOUND. All other database failures remain INTERNAL_ERROR without exposing provider details.

---

## 7. `submission`

```sql
-- migration: 0005_submission.sql

create table public.submission (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activity(id) on delete restrict,
  student_id uuid not null references public.student(id) on delete restrict,
  image_path text not null,
  status public.submission_status not null default 'processing',
  uploader_id uuid not null references auth.users(id) on delete restrict,
  uploader_role public.user_role not null,
  rejection_code text,
  rejection_details jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger set_submission_updated_at
  before update on public.submission
  for each row execute function public.set_updated_at();
```

**`uploader_id` + `uploader_role`, not two nullable FKs.** A teacher or a parent can both upload (PRD §6's take-home flow). `uploader_id` FKs to `auth.users` directly — since §4.1's identity convention means `teacher.id`/`parent.id` *are* `auth.users.id`, this one column correctly points at "whichever profile row has this ID" without needing a polymorphic-FK workaround. This does mean the DB alone doesn't guarantee `uploader_role` matches a real row in that role's table (app/RLS write-checks cover that gap) — an acceptable trade given every other RLS policy in this schema is already doing exactly this kind of role-aware access-control work, per ARCHITECTURE §4's whole hybrid-access rationale.

**`rejection_code` + `rejection_details`:** `rejection_code` holds the error code string (e.g., `QUALITY_GATE_BLUR`, `SEGMENTATION_COUNT_MISMATCH`). `rejection_details` is `jsonb` (in current `backend/app/api/submissions.py`, stores the rejection message string as JSON). Later migrations add `returned_at`, `returned_by`, `return_reason`, `return_note`, `released_at` (§15), and `first_rubric_released_at` (§20).

**`image_path`** follows the convention `{student_id}/{submission_id}.jpg` — see §9 for why.

No `unique` constraint on `(activity_id, student_id)` — nothing in the PRD rules out a re-upload/retry against the same activity, and multiple submissions per activity per student is a reasonable thing to allow rather than block.

---

## 8. `measurement`

```sql
-- migration: 0006_measurement.sql

create table public.measurement (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references public.submission(id) on delete cascade,

  -- Raw CV/CNN aggregates — 6 pairs, matching CV_PIPELINE.md §8 / ML_PIPELINE.md §11's
  -- `aggregate` block shape exactly (not collapsed to the PRD's 5 criteria — see note below).
  slant_mean numeric,
  slant_std numeric,
  word_spacing_mean numeric,
  word_spacing_std numeric,
  letter_spacing_mean numeric,
  letter_spacing_std numeric,
  baseline_deviation_mean numeric,
  baseline_deviation_std numeric,
  size_consistency_mean numeric,
  size_consistency_std numeric,
  letter_formation_mean numeric,
  letter_formation_std numeric,

  -- Computed scores — 5 columns, matching the PRD's 5 scored criteria exactly.
  -- Nullable: NULL for every Phase 1 submission (see note below), populated
  -- by CalibratedScoreProvider once Phase 2 is the active scoring engine.
  letter_formation_score numeric(5,2) check (letter_formation_score between 0 and 100),
  size_consistency_score numeric(5,2) check (size_consistency_score between 0 and 100),
  spacing_score numeric(5,2) check (spacing_score between 0 and 100),
  slant_score numeric(5,2) check (slant_score between 0 and 100),
  baseline_alignment_score numeric(5,2) check (baseline_alignment_score between 0 and 100),

  -- Nullable per-criterion scores: NULL for Phase 1 submissions, and individual
  -- unmeasurable optional criteria (spacing on single-word samples, slant with no stems) remain NULL.
  -- composite_score requires all three core criteria (letter_formation, size_consistency,
  -- baseline_alignment) and averages all non-null criteria (3, 4, or 5); NULL otherwise.
  composite_score numeric(5,2) generated always as (
    case
      when letter_formation_score is null
        or size_consistency_score is null
        or baseline_alignment_score is null
      then null
      else round(
        (
          letter_formation_score
          + size_consistency_score
          + coalesce(spacing_score, 0)
          + coalesce(slant_score, 0)
          + baseline_alignment_score
        ) / (
          3
          + (case when spacing_score is not null then 1 else 0 end)
          + (case when slant_score is not null then 1 else 0 end)
        ),
        2
      )
    end
  ) stored,

  -- Full CV_PIPELINE.md §8 output verbatim (guide_lines, per-line/per-word arrays,
  -- aggregate block) — needed for anything that doesn't reduce to a single number,
  -- e.g. the diagnostic overlay renderer's per-word bbox data.
  raw_output jsonb not null,

  -- Diagnostic Engine output (PRD §7.4): interactive SVG overlay geometry & notes,
  -- populated unconditionally on every completed submission (both manual and calibrated modes).
  overlay jsonb,

  created_at timestamptz not null default now()
);
```

**Why 6 raw column pairs but only 5 score columns:** the CV pipeline's own output isn't a clean 1:1 with the PRD's criteria — `spacing` is one PRD criterion but two raw aggregates (`word_spacing`, `letter_spacing`). Keeping the raw columns in the CV pipeline's actual 6-group shape, and the score columns in the PRD's actual 5-criterion shape, is more honest than forcing a lossy merge at the raw-data layer — `spacing_score` is simply whatever the `ScoreProvider` derives from *both* raw aggregates together.

**Why score columns are nullable and stay `NULL` for Phase 1 forever:** ARCHITECTURE §10 describes `compute_score()` running synchronously as step 7 of the upload pipeline. But PRD §6's Phase 1 flow is two separate steps — upload (raw measurements computed), then *later*, the teacher manually types in a rubric score. That score doesn't exist yet at pipeline-processing time in Phase 1, so it can't be written then. It turns out this doesn't matter: Phase 1 has no dashboard, no parent portal, no diagnostic feedback UI (PRD §5) — nothing reads `measurement`'s score columns during Phase 1. The offline calibration script (PRD's "Between Phases" step) reads raw values here joined against `manual_score` directly instead. Once `CalibratedScoreProvider` becomes the active provider, scores start getting written at processing time exactly as ARCHITECTURE §10 describes — this is a Phase 2 behavior in practice, not a Phase 1 one, even though the columns exist from day one.

**Why `composite_score` is a generated column:** no weighting scheme exists anywhere in the docs — it's a plain average — so a stored generated column keeps it always in sync with the 5 scores it's built from, with zero drift risk and zero app-code duplication. It's naturally `NULL` during Phase 1, exactly like the columns it depends on.

**Lifecycle note:** a `measurement` row only ever gets created once the CV/CNN pipeline actually completes (submission processing step 8, alongside setting `submission.status = 'completed'`) — a rejected submission never reaches feature extraction (the quality gate is step 2, well before it), so rejected submissions have no `measurement` row at all. This invariant is enforced by application logic within the same request/transaction, not a DB constraint — adding one would mean cross-table trigger machinery for a guarantee the single synchronous write path already provides by construction.

---

## 9. `manual_score` (Phase 1 only)

```sql
-- migration: 0007_manual_score.sql

create table public.manual_score (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references public.submission(id) on delete cascade,

  letter_formation_band public.score_band not null,
  letter_formation_score numeric(5,2) generated always as (
    case letter_formation_band
      when 'needs_improvement' then 12.5
      when 'developing' then 37.5
      when 'satisfactory' then 62.5
      when 'excellent' then 87.5
    end
  ) stored,

  size_consistency_band public.score_band not null,
  size_consistency_score numeric(5,2) generated always as (
    case size_consistency_band
      when 'needs_improvement' then 12.5
      when 'developing' then 37.5
      when 'satisfactory' then 62.5
      when 'excellent' then 87.5
    end
  ) stored,

  -- Nullable (migration 20261125000000): NULL when teacher marks Spacing N/A on single-word samples.
  spacing_band public.score_band,
  spacing_score numeric(5,2) generated always as (
    case spacing_band
      when 'needs_improvement' then 12.5
      when 'developing' then 37.5
      when 'satisfactory' then 62.5
      when 'excellent' then 87.5
    end
  ) stored,

  slant_band public.score_band not null,
  slant_score numeric(5,2) generated always as (
    case slant_band
      when 'needs_improvement' then 12.5
      when 'developing' then 37.5
      when 'satisfactory' then 62.5
      when 'excellent' then 87.5
    end
  ) stored,

  baseline_alignment_band public.score_band not null,
  baseline_alignment_score numeric(5,2) generated always as (
    case baseline_alignment_band
      when 'needs_improvement' then 12.5
      when 'developing' then 37.5
      when 'satisfactory' then 62.5
      when 'excellent' then 87.5
    end
  ) stored,

  graded_by uuid not null references public.teacher(id) on delete restrict,
  created_at timestamptz not null default now()
);
```

Wide, mirroring `measurement`'s shape exactly (band-enum + generated-numeric column pair per criterion) — deliberate, since the whole point of this table is to sit side-by-side with `measurement` for the calibration join, and structural symmetry makes that join trivial to write and reason about.

The band, not a raw number, is the thing of record — ML_PIPELINE.md §6.4 confirms the Phase 1 UI is a segmented-button-group over 4 qualitative bands, not a free numeric input. The generated numeric column (12.5 / 37.5 / 62.5 / 87.5, same anchors ML_PIPELINE.md §6.4 defines) is what the Spearman's Rho calibration script and Stage 2's regression-head training actually consume — same "generated column, single source of truth" pattern as `composite_score` above, so the mapping can never drift between what's stored and what's computed from it.

### 9.1 Retained rubric history

Independent rubric rows remain in `manual_score` across scoring-engine changes. The approved Slice 2 contract supersedes the earlier illustrative archive/rename proposal: historical rubric evidence supports calibration export and returned-attempt history. Calibrated mode disables manual rubric writes through the existing backend configuration gate; it does not rename or discard old scores.

Return preserves the rubric. Completed-only manual scoring prevents editing returned evidence, and changing a released completed rubric resets its release timestamp in the same transaction. Parents may read it only after release. Offline dataset export remains exclusively through `research/export_dataset.py`; gradebook values and return notes are excluded.

---

## 10. Row-Level Security

### 10.1 Helper functions

The same "is this user a teacher/parent linked to this student" check is needed across `student`, `activity`, `submission`, `measurement`, `manual_score`, and the Storage policy in §11 — five-plus places. Shared `stable` SQL functions instead of repeating the same `exists (...)` subquery in every policy, so the roster-check logic has exactly one place to update if it's ever revisited:

```sql
-- migration: 0008_rls_helpers.sql

create or replace function public.is_teacher_of_student(target_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.teacher_student
    where teacher_id = auth.uid() and student_id = target_student_id
  );
$$;

create or replace function public.is_parent_of_student(target_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.student_parent
    where parent_id = auth.uid() and student_id = target_student_id
  );
$$;
```

### 10.2 Core Policies (Effective Across Migrations `0009`–`20261201`)

Key RLS rules enforced in the live schema (see exact SQL in `supabase/migrations/*.sql`):

- **`teacher` / `parent`:** `SELECT` own profile (`id = auth.uid()`) plus `UPDATE` own profile (`0016_teacher_settings.sql`, `0017_parent_settings.sql`, covering name/school/email preference).
- **`student`:** `SELECT` for roster teachers (`is_teacher_of_student(id)`) and linked parents (`is_parent_of_student(id)`).
- **`teacher_student`:** Teachers `SELECT` own roster links (`teacher_id = auth.uid()`); parents `SELECT` teacher links for own child (`0018_parent_access_policies.sql`).
- **`student_parent`:** Parents `SELECT` own links (`parent_id = auth.uid()`).
- **`section`:** Teachers `SELECT` own sections (`teacher_id = auth.uid()`, `0020`).
- **`activity`:** Teachers `SELECT` own activities + `UPDATE` own archive flag (`0012`); parents `"parent reads assigned or historical child activities"` (`20261102112156`, `20261108045526`, `20261110122835` — covers `is_assigned(...)`, submission history, or `writewise_internal.has_grade_activity_history(activity.id)`).
- **`activity_assignment`:** `SELECT`-only for owning teacher and linked parents for matching child targets (`20261101132822`).
- **`submission`:** `SELECT` for roster teacher or linked parent (`0009`).
- **`measurement`:** Teachers `SELECT` for own roster; parents `"parent reads released child measurements"` requiring `s.released_at is not null` (`20261102112156`).
- **`manual_score`:** Three `SELECT` policies (`0009`, `0018`, `20261102112156`): `"teacher can view own submitted manual scores"`, `"activity owner reads retained rubric"`, and `"parent reads released child rubric"` (requiring `s.released_at is not null`).
- **`student_work`:** `SELECT` for owning roster teacher or linked parent (`20261102112156`).
- **`student_work_grade`:** `grade_owner_select` and `grade_parent_select` (released only), with column-level `SELECT` grants omitting `source_signature` (§18, `20261108045526`).
- **`notification`:** Recipient-only `SELECT` (`recipient_id = (select auth.uid())`, §16).
- **`email_outbox` & `writewise_internal.notification_delivery`:** Service-only; zero browser policies or grants (§16–§17).
- **`submission_comment_thread` & `private_comment`:** `SELECT`-only for activity owner or currently linked parent via `SECURITY INVOKER` read RPCs (§19).
- **`student_badge`:** `SELECT`-only for roster teacher or linked parent; service-only inserts (§20).

---

## 11. File Storage

Two private buckets, per ARCHITECTURE §7/§9: `submission-images` and a separate one for the CNN model artifact. Only `submission-images` needs user-facing RLS — the model artifact is only ever touched by FastAPI's service-role key at container startup.

**Path convention:** `{student_id}/{submission_id}.jpg`. This is what makes the RLS policy below self-contained — `storage.foldername(name)` parses the first path segment straight into the same `student_id` the §10.1 helper functions already key off, with no extra join back through `submission` needed inside a security-critical policy. (A flat `{submission_id}.jpg` path was the alternative; it would need `storage.objects` → `submission` → roster as an extra join per check. Since a submission's `student_id` never changes after creation, there's no real "two sources of truth" risk to the path-based approach either.)

```sql
-- migration: 0010_storage.sql

insert into storage.buckets (id, name, public)
values ('submission-images', 'submission-images', false);

insert into storage.buckets (id, name, public)
values ('model-artifacts', 'model-artifacts', false);

create policy "teacher can read submission images for own roster"
  on storage.objects for select
  using (
    bucket_id = 'submission-images'
    and public.is_teacher_of_student((storage.foldername(name))[1]::uuid)
  );

create policy "parent can read own child's submission images"
  on storage.objects for select
  using (
    bucket_id = 'submission-images'
    and public.is_parent_of_student((storage.foldername(name))[1]::uuid)
  );

-- No insert/update/delete policies: FastAPI writes the original photo to
-- Storage using the service-role key as part of the synchronous upload
-- request (ARCHITECTURE §8 step 1), bypassing RLS entirely — same hybrid
-- access pattern as every write path in this schema.
```

No signed URLs, no public bucket — ARCHITECTURE §7's explicit RA 10173 call: these are real children's names and handwriting, and an unguessable URL is not access control.

---

## 12. Indexing

In addition to automatic primary-key and `unique` indexes, migrations define targeted indexes for active query paths:

- **Activities & targeting:** `activity_teacher_active_idx` (`0012`); partial unique + target-first indexes on `activity_assignment` (`20261101132822`).
- **Submissions & student work:** `student_work_student_lookup`, `student_work_pin_lookup`, and `submission_work_order` on `submission(activity_id, student_id, created_at desc, id desc)` (`20261102112156`).
- **Notifications & email outbox:** feed, unread, and FK indexes on `notification` (`20261103010000`); pending-ready and processing-expired partial indexes on `email_outbox` (`20261103120102`).
- **Gradebook & private comments:** `student_work_grade_student` and `student_work_grade_source` (`20261108045526`); `private_comment` source/time/ID feed indexes (`20261110122835`).
- **Growth badges:** `student_badge_triggering_submission` (`20261201105711`) and partial `submission_student_badge_history` on `submission(student_id, activity_id, created_at desc, id desc) where status = 'completed'` (`20261201160341`).

---

## 13. Local Development — Seed Data

PRD §5 explicitly calls for Phase 2 UI (dashboard, diagnostic feedback panel) to be built *now*, in parallel with Phase 1, "against placeholder/manual scores as stand-in data so the UI doesn't block on calibration finishing." `supabase/seed.sql` (Supabase's standard convention — runs automatically on `supabase db reset`) is what supplies that data locally.

It should include a handful of fake teachers, students, activities, and `submission`/`measurement` rows — with `measurement` scores spread across the full 0–100 range per criterion (some weak, some strong, not uniform placeholder numbers), specifically so dashboard trend charts and the class-wide "sortable by weakest criterion" roster view have visually meaningful variation to build against from day one.

```sql
-- supabase/seed.sql (illustrative excerpt — full version has a few teachers,
-- ~10-15 students, several activities, and a spread of submissions/measurements)

insert into auth.users (id, email, raw_user_meta_data)
values ('11111111-1111-1111-1111-111111111111', 'teacher.santos@example.com',
        '{"role": "teacher", "full_name": "Ms. Santos"}');
-- handle_new_user() trigger fires automatically, creating the matching
-- public.teacher row.

insert into public.student (id, full_name, section)
values ('22222222-2222-2222-2222-222222222222', 'Juan Dela Cruz', 'Sampaguita');

insert into public.teacher_student (teacher_id, student_id)
values ('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');

-- ...activities, submissions, and measurement rows with varied scores follow.
```

---

## 14. Known Risks & Open Items

- **`uploader_role` isn't DB-enforced against the matching profile table** (§7) — a deliberate trade for RLS simplicity. If this ever proves too loose in practice (e.g. a bug lets a teacher-flagged upload actually come from a parent), the fallback is the two-nullable-FK-with-`check` pattern considered and set aside during design.
- **Reactive indexing (§12) is unvalidated** — the "small cohort, don't bother" call is based on the pilot's stated scale, not a benchmark. If Phase 2's dashboard queries come in slow once real data is flowing, `submission(student_id)`/`submission(activity_id)` are the first candidates, not a deeper redesign.
- **Retained `manual_score` evidence (§9.1) has no defined long-term retirement date** — the live table supports calibration export and returned-attempt history; any later retention change needs an explicit project decision.
- **This document assumes CV_PIPELINE.md §8's output schema is stable enough to hardcode into `measurement`'s raw columns.** CV_PIPELINE §12 flags several of its own constants (word-gap multiplier, quality-gate thresholds) as unvalidated starting defaults — if the *shape* of the aggregate output changes (not just its threshold values), `measurement`'s 6 raw column pairs would need a migration to match. The values, not the shape, are what's expected to move during calibration.

## 15. Phase 3 Slice 2 — Return, active work, and release

Migrations `20261102112153_phase3_returned_status.sql` and `20261102112156_phase3_return_release.sql` introduce the returned enum value separately, followed by return/release columns, `student_work`, views, policies, and service-only transactions. Migrations remain the executable source of truth.

`submission` gains `returned_at`, `returned_by` (teacher FK), `return_reason`, `return_note` (at most 2,000 characters), and `released_at`. Returned rows require complete return metadata; other states cannot carry return metadata. Existing submissions receive their old `updated_at` as release time. New uploads default to unreleased; a Return preserves old release timestamps and independent rubric/measurement history.

`student_work` has primary key `(activity_id, student_id)`, nullable `due_at_override`, nullable `pinned_submission_id`, and `updated_at`. Activity/student deletion cascades; deleting the pinned submission clears the pin. A trigger rejects pins outside the exact pair or to non-completed attempts. Rows are created on demand. Effective due is the override or activity deadline. Student and pin lookup indexes complement the primary key; submissions are indexed by activity/student/upload order.

`active_submission` is a security-invoker view: a valid completed pin wins; otherwise select the newest completed upload after the newest returned upload, ordered by `(created_at, id)`. No older attempt automatically returns to the totals after Return. Rejected/processing attempts remain history/feedback. `activity_work_state` computes effective due, active/latest IDs, return metadata, role-appropriate status, and Late. Parents see Turned in for drafts because score rows remain hidden. Historical work and activity metadata survive section/target changes for the child's linked parents.

Parent SELECT on both `measurement` and `manual_score` requires the child's submission to have `released_at`. Submission metadata and Storage image access retain their existing family boundaries. Teacher rubric reads also allow the owning roster teacher to inspect retained rubric evidence. `student_work` is readable by the owning roster teacher or linked parent; browser mutations are denied.

FastAPI invokes only service-granted RPCs: `mutate_student_work`, `release_activity_results`, `record_student_submission`, `complete_student_submission`, and `save_manual_submission_score`. Private security-invoker helpers use an empty search path and are not exposed through PostgREST. All operations lock activity before work and recheck actor/eligibility. Bulk release skips ineligible work. A changed rubric atomically clears release; identical band saves preserve it. No points, excused flags, notifications, email, or comment columns are introduced in this slice.

The backend captures `accepted_at` before image processing and passes it only through the service-only upload record payload. The record transaction compares that time with effective due and persists it as `created_at`; accepted uploads, including quality rejections, survive processing past the deadline and retain their correct lateness. Existing internal callers without this payload field default to transaction time. Current authorization and assignment are rechecked inside the transaction.

## 16. Phase 3 Slice 3 — Notification records and scheduling

Migrations `20261103010000`–`20261103010004` introduced `notification_type` (originally 7 values; extended to **9 values** with `comment_posted` in `20261109122558` and `badge_earned` in `20261201105709`), `public.notification`, `writewise_internal.notification_delivery`, transactional emitters, the 15-minute `writewise-deadline-notifications` pg_cron sweep, and service-only read RPCs.

`notification` has UUID `id`, required `recipient_id`/`activity_id`/`student_id`, event `type`, nullable `submission_id`, nullable `comment_version`, nullable `badge_type`, unique `dedupe_key`, nullable `read_at`, and `created_at`. Event reference rules:
- `submission_returned`, `submission_rejected`, `resubmitted_after_return`: require non-null `submission_id`.
- `score_released`: allows non-null `submission_id` (rubric release) or null `submission_id` (points-only grade release without a worksheet, `20261108060218`).
- `comment_posted`: requires non-null `submission_id` and positive `comment_version` (`20261110123214`).
- `badge_earned`: requires `submission_id is null` and non-null `badge_type` (`20261201105711`).
- `activity_assigned`, `due_soon`, `activity_missing`: require `submission_id is null`.

Authenticated clients receive `SELECT` only (`recipient_id = (SELECT auth.uid())`). Private deadline sweeps (`enqueue_time_based_notifications`) exclude archived, null-deadline, unassigned, **excused** (`20261108060220`), and active-attempt work. See [ADR 0005](adr/0005-transactional-notifications-and-scheduling.md).

## 17. Phase 3 Slice 4 — Optional email delivery

The `phase3_email_store`, `phase3_email_context` and `phase3_email_queue` migrations add teacher/parent `email_notifications` (non-null boolean, default true) and service-only `email_outbox`. Existing owner profile RLS governs preferences. In-app notifications always remain on.

The unique `notification_id` cascades with its notification. `put_notification` enqueues only `submission_returned` and `due_soon`; an off preference inserts a terminal skipped row. Outbox rows store identifiers, state (`pending`, `processing`, `sent`, `failed`, `skipped`), attempt count, lease/token, SHA-256 fingerprint, provider message ID, and finite error code — never email addresses or message bodies.

Service-only public RPCs: `claim_email_delivery()`, `prepare_email_delivery(uuid,uuid)`, `authorize_email_delivery(uuid,uuid,text,text)`, `finish_email_delivery(uuid,uuid,text,text,text,timestamptz)`. Eligibility rechecks current link/roster, archive state, **`work_excused`** (`20261108060220`), parent preference, confirmed/non-deleted/non-banned canonical Auth address, and event relevance.

Migration `20261112094548_retire_database_email_dispatch.sql` unschedules `writewise-email-dispatch` and drops `writewise_internal.request_email_dispatch()` without `CASCADE`, leaving `writewise-deadline-notifications` and all outbox/preference data intact; dispatch now triggers from the external Node 24 timer (`ops/email-dispatch/`).

## 18. Phase 3 Slice 5 — Points & gradebook storage

Migrations `20261108045526`–`20261108062937` add optional activity points (`activity.points_possible`, `activity.points_revision`), `student_work.excused`, and `public.student_work_grade` (keyed on `(activity_id, student_id)` with `points_override`, `released_at`, `released_points`, `source_submission_id`, `grade_revision`, and private `source_signature`).

- **RLS & grants:** `grade_owner_select` (owning teacher) and `grade_parent_select` (linked parent, released grades only), with explicit column-level `SELECT` grants omitting `source_signature`.
- **Caller-RLS read RPCs:** `read_section_gradebook` and `read_child_gradebook` (invoked by FastAPI using a request-scoped `httpx` client with the caller's verified JWT and `SUPABASE_ANON_KEY`).
- **Service-only mutation RPCs:** `release_student_work_grade`, `assign_zero_missing`, `excuse_activity_students`, and `delete_student_submissions`, coordinated with internal `writewise_internal.publish_work_grade` / `sync_work_grade` helpers and activity-first locking.

## 19. Phase 3 Slice 6 — Private submission comments

Forward migrations `20261110122835` (store/cutover), `20261110123032` (reads), and `20261110123214` (writes/notices) anchor threads directly to individual uploads (replacing the earlier pair-level schema with a fail-closed empty-legacy cutover check):

- **`submission_comment_thread`:** Primary key `submission_id` (cascading FK to `submission`), holding `comments_locked` (default `false`) and `comment_version` (default `0`), created lazily on first mutation.
- **`private_comment`:** References `submission_comment_thread(submission_id)` on delete cascade, unique `(submission_id, comment_version)`, with source/time/ID feed indexes. Author deletion scrubs `body` to `null` and stamps `deleted_at` without altering version/order.
- **Caller-RLS read RPCs (`SECURITY INVOKER`):** `read_submission_comment_thread`, `list_submission_comment_threads`, and `list_submission_comment_attempts` (backed by private empty-search-path `submission_comment_context`).
- **Service-only mutations & notices:** Mutations lock `activity -> work -> source`, recheck participants/assignment/archive/lock, increment `comment_version`, and emit coalesced `comment_posted` alerts per `(recipient_id, submission_id)` with version-checked single/all-read acknowledgments.

## 20. Phase 4 — Growth badge storage

Migrations `20261201105709`, `20261201105711`, `20261201111020`, and `20261201160341` add `public.student_badge`, `badge_type` (10 values: `first_steps`, `first_improvement`, `on_a_roll`, `well_rounded`, `clean_sweep`, `reached_developing`, `reached_satisfactory`, `reached_excellent`, `steady_hand`, `master_penman`), `submission.first_rubric_released_at`, `student_badge_triggering_submission`, and the partial `submission_student_badge_history` index.

`student_badge` enforces unique `(student_id, badge_type)`. Deleting a triggering submission clears its reference (`ON DELETE SET NULL`) while preserving the award; deleting a student cascades their awards. Authenticated teachers (roster) and parents (linked children) have `SELECT`-only RLS; service-role release transactions insert awards and emit `badge_earned` in-app notifications atomically.

The full catalog evaluates the latest four eligible released counted worksheets through the triggering submission in `(created_at, id)` order, preferring complete calibrated measurements (`composite_score` non-null) and falling back to complete manual rubrics while preserving optional null spacing/slant scores.
