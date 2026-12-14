# WriteWise — API_SPEC.md

**FastAPI HTTP API — Build Guide**

- **Document type:** Internal engineering build guide (companion to PRD.md, ARCHITECTURE.md, DESIGN.md, CV_PIPELINE.md, ML_PIPELINE.md, DATABASE.md, TECH_STACK.md, SECURITY.md, TESTING.md, DEPLOYMENT.md)
- **Scope:** every HTTP endpoint FastAPI exposes to the frontend — request/response shapes, auth rules, error codes, and the conventions shared across all of them. Picks up from ARCHITECTURE.md §4's hybrid access-pattern decision and goes all the way to literal, implementable request/response contracts, the way DATABASE.md goes from ARCHITECTURE §6's entity summary to runnable DDL.
- **Status:** Production (Post-Defense, December 2026) — matches all 31 OpenAPI paths / 34 HTTP operations in `frontend/types/api.ts`.

---

## 1. Scope & Boundary

ARCHITECTURE §4 splits data access into two paths: **direct reads** (`supabase-js` from the frontend, RLS-gated, no FastAPI involved) and **writes and business logic** (FastAPI, service-role key, Python-side authorization). DATABASE §1 explicitly notes that most tables have no `insert`/`update`/`delete` RLS policies — "writes... go through FastAPI... they're intentionally not here."

**This document is the other half of that split.** It documents the FastAPI HTTP surface *only* — every endpoint the frontend calls that isn't a direct Supabase table read. It deliberately does **not** re-list which tables/columns are readable directly; that contract already lives in DATABASE §10 (RLS policies), and duplicating it here would just be a second place for it to drift out of sync.

**Consequence:** there is no `GET /students`, `GET /activities`, or `GET /submissions` list/detail endpoint anywhere in this document. Dashboard tables, roster lists, trend charts, and submission history (DESIGN §6, screens 11–14) are all served by direct Supabase reads, protected by DATABASE §10's RLS policies. If a screen needs data and it's not listed here, it's a direct read — not a missing endpoint.

---

## 2. Conventions

Established once here so individual endpoint sections below don't repeat them.

### 2.1 Base Path & Versioning

Every endpoint is under `/api` — e.g. `/api/students`, `/api/submissions`. **No version prefix** (`/api/v1/...`). This is a single-frontend, single-backend pilot where Vercel and Railway auto-deploy in lockstep from the same monorepo on every merge to `main` (ARCHITECTURE §2/§14) — frontend and backend are always in sync by construction, so a version number would promise a backward-compatibility guarantee this project doesn't need. Add versioning later if the project ever outgrows "single pilot" status.

### 2.2 Authentication & Authorization

- The frontend sends the Supabase-issued session JWT as `Authorization: Bearer <token>` on every request.
- A shared dependency, `get_current_user` (`backend/app/api/deps.py`), verifies the bearer token via `supabase_client.auth.get_user(token)` (live Supabase Auth verification) and extracts `user.id` (`teacher.id`/`parent.id`), `user.email`, and `(user.user_metadata or {}).get("role", "authenticated")`. *(Note: Gradebook and comment endpoints verify actual database relationships rather than trusting role metadata alone.)*
- Role-specific dependencies (`get_current_teacher`, `get_current_parent`) layer a role check on top. Individual endpoints below also perform **ownership checks** in Python (e.g. "is this student on this teacher's roster") — the same logic DATABASE §10.1's RLS helper functions express in SQL, re-expressed here because FastAPI's service-role key bypasses RLS by design (ARCHITECTURE §4).
- **Status codes:** `401` — missing/invalid/expired token. `403` — valid token, wrong role for this route entirely (e.g. a parent hitting a teacher-only endpoint). `404` — valid token, correct role, but no relationship to the referenced resource (e.g. a teacher referencing a real `student_id` that isn't on their roster).

> **Why `404`, not `403`, for ownership gaps:** returning `403` on an ID a caller has no relationship to confirms that ID exists, which is an unnecessary information leak. `404` is indistinguishable from "this ID doesn't exist at all" — the same principle RLS itself follows (a query simply returns no rows, not a permission error). `403` stays reserved for role-level mismatches, not per-resource ownership gaps.

### 2.3 Success Response Shape

Success responses are returned **bare** — the resource itself, no `{ "data": ... }` wrapper. ARCHITECTURE §12 only standardizes the *error* shape (§2.4 below), because that's the one place a generic, code-driven branch is needed across every screen. A success wrapper would add an unwrapping step at every call site for no behavioral benefit — TanStack Query (ARCHITECTURE §11) already normalizes loading/success/error state on the frontend.

### 2.4 Error Response Shape & Code Catalog

Every error response uses ARCHITECTURE §12's envelope exactly:

```json
{
  "error": {
    "code": "QUALITY_GATE_BLUR",
    "message": "Image is too blurry — please retake the photo.",
    "details": {}
  }
}
```

The frontend branches on `error.code`, never on parsing `message` text (ARCHITECTURE §12). The full catalog of codes this API can return:

| Code | HTTP status | Source |
|---|---|---|
| `VALIDATION_ERROR` | 400 / 422 | Pydantic validation failure or invalid payload format, normalized into envelope |
| `BAD_REQUEST` | 400 | Request violates business precondition (e.g. resend-invite on student without parent email) |
| `INVALID_SUBMISSION_STATUS` | 400 | Action attempted on invalid submission status (e.g. grading rejected submission) |
| `INVITE_FAILED` | 400 | Parent email invitation delivery failed via Supabase Auth admin API |
| `UNSUPPORTED_FILE_TYPE` | 400 | Submission upload — file isn't `image/jpeg` or `image/png` (§3.4) |
| `FILE_TOO_LARGE` | 400 | Submission upload — file exceeds 15 MB (§3.4) |
| `ACTIVITY_NOT_ASSIGNED` | 404 | Authorized work relationship exists, but the activity does not target this student for an upload or new comment |
| `SUBMISSIONS_CLOSED` | 409 | Assigned parent take-home upload after a closed due date |
| `INVALID_ASSIGNMENT_TARGET` | 422 | Empty assignment replacement or section/student outside the teacher's ownership |
| `INVALID_AVATAR` | 400 | Avatar selection is neither `auto` nor a slug from the avatar catalog |
| `ACTIVITY_HAS_SUBMISSIONS` | 400 | `DELETE /api/activities/{id}` — refused because student submissions already exist |
| `UNAUTHORIZED` | 401 | Missing, invalid, or expired JWT |
| `FORBIDDEN` | 403 | Authenticated, but wrong role for this route |
| `MANUAL_SCORING_DISABLED` | 403 | `PATCH /submissions/{id}/manual-score` called while `SCORING_ENGINE=calibrated` (§3.4) |
| `NOT_ROSTER_TEACHER` | 403 | Action refused — caller is a teacher, but the student is not on their roster (§3.4) |
| `NOT_SUBMISSION_UPLOADER` | 403 | Attempt deletion — caller is a parent, but was not the original uploader (§3.4) |
| `NOT_CHILD_PARENT` | 403 | Action refused — caller is a parent, but has no linked relationship to the student (§3.4) |
| `NOT_FOUND` | 404 | Referenced `student_id` / `activity_id` / `section_id` / `submission_id` doesn't exist or caller has no access |
| `SECTION_NAME_EXISTS` | 409 | Section creation/rename — teacher already has a section with that case-insensitive name |
| `SECTION_NOT_EMPTY` | 409 | Section deletion refused — students are currently assigned to the section |
| `MANUAL_SCORE_ALREADY_EXISTS` | 409 | Reserved legacy conflict code; current authorized manual rubric writes upsert the rubric |
| `SUBMISSION_ALREADY_GRADED` | 409 | Attempt deletion — parent attempted to delete an already graded submission (§3.4) |
| `SUBMISSION_NOT_RETURNABLE` | 409 | Return requested for a processing, rejected, or already returned attempt |
| `SUBMISSION_NOT_RELEASABLE` | 409 | Release requested for an inactive, ungraded, rejected, or returned attempt |
| `INVALID_WORK_SELECTION` | 422 | Pin does not reference a completed attempt for this student and activity |
| `GRADE_NOT_RELEASABLE` | 409 | Work is excused, points are disabled, or no numeric grade is available |
| `GRADE_REVISION_CONFLICT` | 409 | Work changed since the teacher reviewed its grade revision |
| `POINTS_OVERRIDE_CONFLICT` | 409 | A new activity maximum would be lower than an existing override |
| `POINTS_REMOVAL_CONFIRMATION_REQUIRED` | 409 | Removing points with retained grades needs explicit confirmation |
| `COMMENTS_LOCKED` | 409 | New comment requested while the teacher has locked the thread |
| `ACTIVITY_ARCHIVED` | 409 | New comment requested for an archived activity |
| `COMMENT_READ_CONFLICT` | 409 | A newer comment version exists than the recipient acknowledged; refresh without clearing it |
| `QUALITY_GATE_BLUR` | 422 | CV_PIPELINE §2 |
| `QUALITY_GATE_BRIGHTNESS` | 422 | CV_PIPELINE §2 |
| `QUALITY_GATE_CONTRAST` | 422 | CV_PIPELINE §2 |
| `QUALITY_GATE_RESOLUTION` | 422 | CV_PIPELINE §2 |
| `QUALITY_GATE_NO_GUIDELINES` | 422 | CV_PIPELINE §5.0 (unruled / blank paper with cursive writing but missing 3-line rulings) |
| `QUALITY_GATE_OFF_GUIDELINES` | 422 | CV_PIPELINE §5.2b (handwriting detected outside ruled penmanship guideline bands) |
| `QUALITY_GATE_SCRIPT_NOT_CURSIVE` | 422 | CV_PIPELINE §5.4 (post-segmentation cursive connectivity check: printed handwriting rejected) |
| `SEGMENTATION_COUNT_MISMATCH` | 422 | CV_PIPELINE §5.3 (post-segmentation gate) |
| `TARGET_TEXT_MISMATCH` | 422 | Reserved legacy HTR rejection code — current `submissions.py` records `detected_text` / `transcription_similarity` as non-rejecting annotations rather than raising `422` (`CV_PIPELINE.md` §7b) |
| `RATE_LIMIT_EXCEEDED` | 429 | Upstream Supabase Auth email rate limit exceeded during parent invitation dispatch |
| `MODEL_INFERENCE_ERROR` | 500 | ML_PIPELINE §9's `ModelInferenceError` |
| `INTERNAL_ERROR` | 500 | Unhandled failures, or an incomplete submission deletion (Storage/database failure; retry the deletion) |
| `EMAIL_DISPATCH_UNAVAILABLE` | 503 | Authenticated internal email dispatch is disabled; no queue claims or sends occur |

### 2.5 Actor-Derived Fields

Any field describing *who did something* — `created_by` (activity), `uploader_id`/`uploader_role` (submission), `graded_by` (manual score) — is **derived entirely from the authenticated caller's JWT** (§2.2), never accepted as client input, even if a client happened to send it. This is a blanket rule stated once here rather than repeated in every endpoint section below.

### 2.6 CORS

- Origins are configured via `CORS_ALLOWED_ORIGINS` (local `http://localhost:3000`, Vercel previews, and `https://writewise.tech` in prod).
- Actual middleware configuration (`backend/app/main.py`): `allow_credentials=True`, `allow_methods=["*"]` (covers `GET, POST, PUT, PATCH, DELETE, OPTIONS`), and `allow_headers=["*"]` (covers `Authorization`, `Content-Type`, `X-Dispatch-Secret`).

---

## 3. Endpoints

### 3.1 Students

#### `POST /api/students`

**Caller:** Teacher only.

Creates a roster entry, and optionally invites a parent (ARCHITECTURE §5) in the same request. Either `section` (string) or `section_id` (UUID) may be passed; if `section_id` is supplied, `section` is populated from the linked record, or if a raw `section` string is given, the matching `public.section` is looked up or automatically provisioned (ADR 0004). The invite failing does **not** fail the whole request — a typo'd parent email shouldn't cost a teacher a correctly-entered student while moving through a class of 30.

Request:
```json
{
  "full_name": "Juan Dela Cruz",
  "section": "Sampaguita",
  "section_id": "55555555-5555-5555-5555-555555555555",
  "parent_email": "parent@example.com",
  "avatar_id": "pencil-pal"
}
```
`parent_email`, `section_id`, and `avatar_id` are optional. An omitted `avatar_id` defaults to `auto`.

Response (`200 OK`):
```json
{
  "id": "22222222-2222-2222-2222-222222222222",
  "full_name": "Juan Dela Cruz",
  "section": "Sampaguita",
  "parent_email": "parent@example.com",
  "parent_status": "active",
  "parent_invited": true,
  "parent_invite_error": null,
  "avatar_id": "pencil-pal",
  "created_at": "2026-08-08T09:00:00Z"
}
```

If `parent_email` was supplied, it is saved directly to the `student` record. If the invite call failed (malformed email, Supabase Auth error), the student is still created: `parent_invited: false`, `parent_invite_error` holds a short human-readable reason.

> **Invite & parent-linking mechanism (`0021_harden_auth_metadata.sql`):** For security hardening, migration `0021` strips `student_id` from `raw_user_meta_data` and removes metadata-driven `student_parent` inserts from `handle_new_user()`. Instead, `_invite_parent()` in `backend/app/api/students.py` invokes Supabase Auth's admin API (or finds an existing parent user) and explicitly upserts `public.parent`, `public.student_parent`, and `student.parent_status` in Python under service-role authorization.

#### `PATCH /api/students/{id}`

**Caller:** Teacher only, and only for a student on their own roster (§2.2 ownership check → `404` otherwise).

Partial update. Accepts `full_name`, `section`, `section_id`, `parent_email`, and `avatar_id`. When updating sections, passing `section_id` synchronizes `student.section` from `public.section.name`, and passing `section` links or creates the teacher's section (ADR 0004). Updating the parent email can trigger an invitation. An avatar-only request can set a catalog slug or reset the selection to `auto`. The API validates the avatar before it changes the roster, section, or parent link.

Request (all fields optional):
```json
{
  "full_name": "Juan D. Cruz",
  "section": "Rosal",
  "section_id": "66666666-6666-6666-6666-666666666666",
  "parent_email": "parent@example.com"
}
```

Response (`200 OK`): same shape as `POST /students`'s response, reflecting the updated record.

#### `GET /api/avatars`

Any authenticated user can read the ordered catalog. The response is a JSON array of entries such as `{"slug":"pencil-pal","label":"Pencil Pal","path":"/avatars/pencil-pal.svg"}`. Clients use the fixed order to resolve `auto` from the saved student UUID.

#### `PATCH /api/students/{student_id}/avatar`

A parent can change the avatar for a currently linked child. The request body contains only `{"avatar_id":"pencil-pal"}`, and the response contains `id` and the saved `avatar_id`. Send `auto` to restore automatic selection. An absent link returns `404 NOT_FOUND`, and extra fields return `422 VALIDATION_ERROR`.

#### `POST /api/students/{id}/resend-invite`

**Caller:** Teacher only, and only for a student on their own roster with an existing `parent_email`.

Re-triggers the parent invitation email via Supabase Auth admin API without modifying roster data. If upstream rate-limits occur on Supabase Auth, returns `429 RATE_LIMIT_EXCEEDED`. If the student has no linked email, returns `400 BAD_REQUEST`.

Response (`200 OK`):
```json
{
  "success": true,
  "student_id": "22222222-2222-2222-2222-222222222222",
  "parent_email": "parent@example.com",
  "parent_status": "pending",
  "message": "Parent invitation sent successfully"
}
```

#### `DELETE /api/students/{id}/teacher-link`

**Caller:** Teacher only, and only for their own `teacher_student` link — a teacher can never remove another teacher's link to a co-taught student.

Unenrolls a student from the calling teacher's roster. This is a hard delete of the `teacher_student` row only — matching DATABASE §5's framing of a roster change as "a row delete + insert." It touches **nothing else**: the `student` row, its `student_parent` link(s), and all historical `submission`/`measurement`/`manual_score` rows are untouched, both by design here and by DATABASE §1's `RESTRICT` policy on research data.

No request body — the link removed is implicitly `(caller's teacher_id, id)`.

Response (`200 OK`):
```json
{
  "student_id": "22222222-2222-2222-2222-222222222222",
  "teacher_id": "11111111-1111-1111-1111-111111111111",
  "unenrolled": true
}
```

If the link doesn't exist (already removed, or never existed), return `404` rather than a silent no-op — a double-click shouldn't quietly mask "this teacher never actually had this student."

> **Does not cascade to `student_parent`.** A parent stays linked to their child's historical progress even after a teacher unenrolls that child — parent access is independent of any specific teacher relationship. Worth stating explicitly since it's a non-obvious consequence of DATABASE §5's join-table design.

---

### 3.2 Sections

Manages relational classroom sections (`public.section`, migration `0020_class_sections.sql`, ADR 0004). Teacher-owned; section names must be unique per teacher.

#### `GET /api/sections`

**Caller:** Teacher only.

Lists all sections created by the authenticated teacher, ordered alphabetically by name, including the current count of enrolled students from the teacher's active roster.

Response (`200 OK`):
```json
[
  {
    "id": "55555555-5555-5555-5555-555555555555",
    "name": "Sampaguita",
    "student_count": 28,
    "created_at": "2026-08-08T09:00:00Z",
    "updated_at": "2026-08-08T09:00:00Z"
  }
]
```

#### `POST /api/sections`

**Caller:** Teacher only.

Creates a new class section. If the teacher already has a section with that case-insensitive name, returns `409 SECTION_NAME_EXISTS`.

Request:
```json
{
  "name": "Rosal"
}
```

Response (`200 OK`):
```json
{
  "id": "66666666-6666-6666-6666-666666666666",
  "name": "Rosal",
  "student_count": 0,
  "created_at": "2026-08-08T09:00:00Z",
  "updated_at": "2026-08-08T09:00:00Z"
}
```

#### `PATCH /api/sections/{id}`

**Caller:** Teacher only (ownership verified).

Renames a section. Updates `section.name` and automatically synchronizes the denormalized string column `student.section` for all students referencing this `section_id` (ADR 0004). If the new name collides with another of the teacher's sections, returns `409 SECTION_NAME_EXISTS`.

Request:
```json
{
  "name": "Rosal - Morning"
}
```

Response (`200 OK`): updated `SectionResponse` object.

#### `DELETE /api/sections/{id}`

**Caller:** Teacher only (ownership verified).

Permanently deletes a section. If students are currently assigned to this section (`student_count > 0`), deletion is refused with `409 SECTION_NOT_EMPTY` (referential safety).

Response (`200 OK`):
```json
{
  "success": true,
  "deleted_id": "66666666-6666-6666-6666-666666666666"
}
```

---

### 3.3 Activities

#### `POST /api/activities`

**Caller:** Teacher only.

Request example:

```json
{
  "title": "Loop and join practice",
  "target_text": "the quick brown fox jumps over the lazy dog",
  "instructions": "Copy each word carefully on ruled paper.",
  "is_take_home": true,
  "assignments": [{ "section_id": "55555555-5555-5555-5555-555555555555" }],
  "due_at": "2026-11-02T17:00:00+08:00",
  "close_after_due": false,
  "points_possible": "100.00"
}
```

Required fields: trimmed nonblank `title`, nonblank `target_text`, and a nonempty `assignments` array. Each target contains exactly one non-null UUID: `section_id` or `student_id`; unknown target keys and malformed UUIDs return `VALIDATION_ERROR` (422). Sections must belong to the caller; individual students must be on their roster. Empty/non-owned targets return `INVALID_ASSIGNMENT_TARGET` (422). Repeated exact targets are deduplicated; overlapping section/student targets are permitted.

`instructions`, `due_at`, and `points_possible` default to null; `is_take_home` and `close_after_due` default to false. Due timestamps require an explicit offset. Closure with no due date returns `VALIDATION_ERROR` (422). `points_possible` accepts a positive decimal up to `9999.99` (at most 2 decimal places; see §3.8 for `confirm_remove_points` on `PATCH`).

Response (201) is `ActivityResponse`: `id`, `title`, `target_text`, `instructions`, `is_take_home`, `is_archived`, `assignments` (section/student UUID pairs), `due_at`, `close_after_due`, `points_possible` (two-place string or null), `created_by`, and `created_at`. Dates are ISO timestamps. `created_by` comes from the authenticated actor. Both fields and targets are saved in one database transaction through a service-only RPC, after Python ownership checks.

Expected word count remains computed at processing time as `len(target_text.split())`.

#### `PATCH /api/activities/{activity_id}`

**Caller:** Owning teacher; otherwise `404 NOT_FOUND`. Accepts the same editable fields as creation. Omitted fields are preserved. `instructions: null` and `due_at: null` clear those values. Explicit null for title/target text/assignments/mode/closure is invalid. Present assignments replace the entire set atomically and cannot be empty. A legacy activity with zero targets can still receive unrelated edits with assignments omitted. To clear a due date with closure enabled, also send `close_after_due: false`.

Response (200) is the same `ActivityResponse` contract. Failed validation/replacement preserves the previous fields and targets. Archive/bulk archive/delete routes are unchanged.

---

#### `PATCH /api/activities/{activity_id}/archive`

**Caller:** Teacher only.

Toggles the archive state of an activity owned by the caller. No request body — the response carries the new state.

Response (`200 OK`):
```json
{
  "id": "33333333-3333-3333-3333-333333333333",
  "is_archived": true
}
```

If the activity doesn't exist or isn't owned by the caller → `404 NOT_FOUND`.

> **Archive is soft, delete is hard.** Archiving hides an activity from the active list but keeps its submissions and measurements queryable; `DELETE /api/activities/{activity_id}` remains the only destructive path (and is refused while submissions exist). The archive flag lives in the DB (`activity.is_archived`, migration `0012_activity_archive.sql`), not in client storage — it syncs across devices and sessions.

---

#### `POST /api/activities/bulk-archive`

**Caller:** Teacher only.

Sets `is_archived` for multiple activities in one call. IDs the caller doesn't own (or that don't exist) are skipped, not errored on — partial success is the contract, and the response reports exactly what happened.

Request:
```json
{
  "ids": ["33333333-3333-3333-3333-333333333333"],
  "archived": true
}
```

Response (`200 OK`):
```json
{
  "updated": ["33333333-3333-3333-3333-333333333333"],
  "skipped": []
}
```

An empty `ids` array is a valid no-op (`updated: [], skipped: []`).

---

#### `DELETE /api/activities/{activity_id}`

**Caller:** Teacher only (ownership verified).

Permanently deletes an activity. If any student submissions exist for this activity, deletion is strictly refused with `400 ACTIVITY_HAS_SUBMISSIONS` to safeguard research data integrity.

Response (`200 OK`):
```json
{
  "id": "33333333-3333-3333-3333-333333333333",
  "deleted": true
}
```

---

### 3.4 Submissions

**Slice 2 result visibility:** New uploads are drafts. Teacher upload responses include measurements for review; parent upload responses contain `measurement: null` and `released_at: null`. Both roles still receive the submission ID and completed status. Existing rows are backfilled as released. Parent reads of measurements, manual rubrics, raw output and diagnostics require release, including embedded and view-backed reads.

#### `POST /api/submissions`

**Caller:** Teacher or Parent (parent only for assigned take-home work for their own child). Both roles require a current roster relationship and section/direct assignment. Parent uploads are additionally blocked when `close_after_due` is true and server UTC time is strictly greater than `due_at`; exactly at due is accepted. Teachers bypass closure only. Relationship denial stays `NOT_FOUND`; assignment denial is `ACTIVITY_NOT_ASSIGNED` and closure denial is `SUBMISSIONS_CLOSED`. These checks occur before image decoding/processing or Storage writes and create no photo-rejection record. Existing photo-quality/segmentation rejections remain persisted as before.

`multipart/form-data`:
```
image: <binary file>
activity_id: "33333333-..."
student_id: "22222222-..."
bypass_text_check: false (optional)
```

- **Accepted MIME types:** `image/jpeg`, `image/png` only. Anything else → `400 UNSUPPORTED_FILE_TYPE`, checked before the quality gate even runs (this is a format check, not a quality check — it doesn't share the quality-gate's error codes).
- **Max file size:** 15 MB. Over this → `400 FILE_TOO_LARGE`. Chosen as generous headroom above a typical phone photo (2–8 MB) without inviting a pathological upload that stalls the synchronous request past CV_PIPELINE §10 / ML_PIPELINE §8's combined ~8s processing budget.
- `bypass_text_check` (optional, boolean, default `false`): Retained in the multipart form signature for backwards compatibility; current `submissions.py` records HTR transcription (`detected_text`, `transcription_similarity`, casing notes, CTC letter zones) as non-rejecting annotations rather than raising `TARGET_TEXT_MISMATCH`.
- `uploader_id` / `uploader_role` are derived from the caller's JWT (§2.5), never accepted from the request body.

This request runs the full synchronous pipeline: upload hardening (magic-byte check, decompression-bomb cap, EXIF strip — `SECURITY.md` §4) → quality gate → preprocessing + scale normalization + deskew → target-aware segmentation (with optional HTR tie-breaker) + off-guideline/word-count/cursive gates → CV feature extraction + stroke tracing → SimpleHTR transcription + word alignment + CTC letter zoning → CNN inference → score computation → diagnostic overlay generation (`ARCHITECTURE.md` §8).

**Rejection (quality gate, post-segmentation gate, or cursive script failure) — `422 Unprocessable Entity`:**

The request was well-formed, but the photo's *content* couldn't be processed. Per `ARCHITECTURE.md` §8, the submission is still persisted (`status = 'rejected'`) even though the HTTP call fails — `error.details.submission_id` gives the frontend a reference to that record.

```json
{
  "error": {
    "code": "QUALITY_GATE_BLUR",
    "message": "This photo is too blurry to analyze. Hold the camera steady and try again.",
    "details": {
      "submission_id": "44444444-4444-4444-4444-444444444444",
      "measured_value": 10.4,
      "threshold": 15.0
    }
  }
}
```

**Success — `201 Created`.** `SubmissionCreateResponse` returns `submission_id`, `status`, `released_at` (`null` for new draft uploads), and `measurement` (`null` for parent uploaders until teacher release; populated for teachers):

```json
{
  "submission_id": "44444444-4444-4444-4444-444444444444",
  "status": "completed",
  "released_at": null,
  "measurement": {
    "aggregate": {
      "slant": { "mean": 12.4, "std": 3.1 },
      "word_spacing": { "mean": 1.72, "std": 0.15 },
      "letter_spacing": { "mean": 0.33, "std": 0.06 },
      "baseline_deviation": { "mean": 0.05, "std": 0.02 },
      "size_consistency": { "mean": 0.94, "std": 0.05 },
      "letter_formation": { "mean": 74.2, "std": 9.6 }
    },
    "scores": {
      "letter_formation_score": 74.2,
      "size_consistency_score": 92.8,
      "spacing_score": 96.4,
      "slant_score": 94.1,
      "baseline_alignment_score": 98.5,
      "composite_score": 91.2
    },
    "raw_output": {
      "guide_lines": { "...": "full CV_PIPELINE §8 output" },
      "slant_analysis": { "method": "lsd_stems_shear_v5", "measured_words": 8, "total_words": 9, "within_word_std_deg": 4.2 },
      "detected_text": "the quick brown fox ...",
      "transcription_similarity": 0.89,
      "casing_mismatches": [],
      "lines": [ "...per-word CV, CNN, HTR, stroke_paths, letter_zones, saliency_polygons" ]
    },
    "overlay": { "...": "interactive diagnostic overlay JSON (generated in both manual and calibrated modes)" }
  }
}
```

In Phase 1 (`SCORING_ENGINE=manual`), `scores.*` are `null`, while **`overlay` is still generated unconditionally** by `generate_diagnostic_overlay(raw_output)`. In production (`SCORING_ENGINE=calibrated`), `scores.*` are populated by `CalibratedScoreProvider`.

`manual_score` never appears in this response — manual grading is a separate step via `PATCH /api/submissions/{id}/manual-score` when `SCORING_ENGINE=manual`.

For `lsd_stems_shear_v5` slant measurements (`backend/app/cv/features/slant.py`), `aggregate.slant.mean`, `aggregate.slant.std`, and `scores.slant_score` are `null` if fewer than `max(min(2, total_words), ceil(total_words * 0.25))` words (**25% of words**, at least 2 on multi-word samples) yield a supported slant estimate (from Tier 1 paired LSD centerlines or Tier 2 vertical-projection shear fallback). Unsupported words have `slant_deg: null`. The raw output records method, word counts, and RMS within-word spread under `slant_analysis`, and per-word `slant_std_deg` and `slant_segment_count`. See `CV_PIPELINE.md` §6.1.

Worksheets with no inter-word gaps can likewise have null spacing measurements and a null `scores.spacing_score`. The composite averages the available scores when the three required criteria (letter formation, size consistency, and baseline alignment) have scores. The existing measurement columns store these nullable values.

#### `PATCH /api/submissions/{id}/manual-score`

**Caller:** Teacher only, and only the teacher who owns the student on this submission.

Enters the teacher's independent rubric grade (PRD §5/§6) — Phase 1's calibration input. Core bands (`letter_formation_band`, `size_consistency_band`, `slant_band`, `baseline_alignment_band`) are required; `spacing_band` may be `null` (`N/A`) when evaluating a single-word worksheet with no inter-word gaps (migration `20261125000000`).

Request:
```json
{
  "letter_formation_band": "satisfactory",
  "size_consistency_band": "developing",
  "spacing_band": "satisfactory",
  "slant_band": "excellent",
  "baseline_alignment_band": "needs_improvement"
}
```
Each value is one of `needs_improvement` | `developing` | `satisfactory` | `excellent` (DATABASE §3's `score_band` enum), or `null` for `spacing_band` on single-word samples.

Response (`200 OK`):
```json
{
  "submission_id": "44444444-4444-4444-4444-444444444444",
  "manual_score": {
    "letter_formation_band": "satisfactory",
    "letter_formation_score": 62.5,
    "size_consistency_band": "developing",
    "size_consistency_score": 37.5,
    "spacing_band": "satisfactory",
    "spacing_score": 62.5,
    "slant_band": "excellent",
    "slant_score": 87.5,
    "baseline_alignment_band": "needs_improvement",
    "baseline_alignment_score": 12.5
  },
  "graded_by": "11111111-1111-1111-1111-111111111111",
  "created_at": "2026-08-08T09:05:00Z"
}
```
Numeric `*_score` fields are DATABASE §9's generated columns (12.5 / 37.5 / 62.5 / 87.5 band anchors) — read back, never sent by the client.

**Behavior on existing score:**
- **Called for a previously scored submission** → Idempotent update: updates the teacher's rubric bands in the existing `manual_score` row, automatically recalculating generated numeric scores, and returns `200 OK`.

**Failure modes specific to this endpoint:**
- **Called while `SCORING_ENGINE=calibrated`** → `403 MANUAL_SCORING_DISABLED`. PRD §5 states the manual-entry step is *removed* from the live product once calibration ships, not merely optional. The route stays in the codebase (useful for debugging/backfill) but is unreachable in Phase 2.

---

#### `DELETE /api/submissions/{id}`

**Caller:**
- **Teacher:** Can delete any submission attempt for students currently on their roster.
- **Parent:** Can delete **only** take-home submissions they personally uploaded (`uploader_id == caller_id`) for their linked child, provided the submission has **not yet been graded** with a `manual_score` (otherwise `409 SUBMISSION_ALREADY_GRADED`).

**Behavior:**
Performs a permanent hard-deletion of the submission attempt and all associated artifacts:
1. Validates caller authorization and role-based deletion constraints.
2. Removes the image file from Supabase Storage (`submission-images` bucket).
3. Deletes the `submission` row in Postgres. Dependent child rows (`measurement`, `manual_score`) cascade automatically via `ON DELETE CASCADE` (DATABASE §8/§9, migration `0019_submission_cascade_delete.sql`).

The database deletion and its cascades are atomic. Storage and Postgres **do not share a transaction**. Any Storage error (including a timeout after possible partial progress) returns `500 INTERNAL_ERROR` without attempting database deletion. If photo removal succeeds but the database statement is rejected, the records remain and the photo may already be absent. Retry the same deletion: an already-absent photo is a successful no-op. If a database response is lost after commit, the request may return an error even though deletion completed; a single retry then returns `404 NOT_FOUND`. Success is returned only after both stages acknowledge completion. Errors contain a fixed retry message and empty `details`; provider errors and image paths are not returned or logged.

Response (`200 OK`):
```json
{
  "id": "44444444-4444-4444-4444-444444444444",
  "deleted": true
}
```

**Failure modes specific to this endpoint:**
- **Submission not found** → `404 NOT_FOUND`.
- **Teacher not linked to student** → `403 NOT_ROSTER_TEACHER`.
- **Parent not linked to student** → `403 NOT_CHILD_PARENT`.
- **Parent was not the uploader** → `403 NOT_SUBMISSION_UPLOADER`.
- **Parent attempts to delete an already graded submission** → `409 SUBMISSION_ALREADY_GRADED`.
- **Storage or database deletion fails** → `500 INTERNAL_ERROR`; retry as described above.

---

#### `POST /api/submissions/batch-delete`

**Caller:** Teacher or Parent (applies individual deletion authorization rules to each submission).

Deletes up to 100 submission attempts. Validates IDs and checks role permissions for the entire batch before deleting anything (refuses parent deletions on already-graded items). Removes the Storage images first, then deletes the matching `submission` rows in **one Postgres statement**, cascading to `measurement` and `manual_score` atomically. Migration `0019_submission_cascade_delete.sql` must be applied.

Storage and Postgres are separate operations, with the same failure/retry contract as single deletion above. A Storage failure does not attempt database deletion, even if some photos were removed before the error. A rejected database statement preserves all database records, although photos may already be gone. Either failure returns `500 INTERNAL_ERROR`; retry the batch. A lost database response can also return an error after a successful commit; the retry then ignores already-deleted rows. There is no background retry job.

Duplicate IDs are collapsed; IDs already absent are ignored. `deleted_ids` and `deleted_count` describe rows actually deleted by the database statement, not the number requested or fetched beforehand. An entirely absent batch succeeds with an empty list and count `0`.

Request:
```json
{
  "submission_ids": [
    "44444444-4444-4444-4444-444444444444",
    "44444444-4444-4444-4444-444444444445"
  ]
}
```

Response (`200 OK`):
```json
{
  "deleted_count": 2,
  "deleted_ids": [
    "44444444-4444-4444-4444-444444444444",
    "44444444-4444-4444-4444-444444444445"
  ]
}
```

---

#### `POST /api/submissions/{submission_id}/return`

Teacher only: the activity owner must still teach the student. A historical attempt can be returned after its current assignment changes. Body:

```json
{ "reason": "incomplete", "note": "Please finish the last line.", "resubmit_due_at": "2026-11-05T16:00:00+08:00" }
```

`reason` is `wrong_worksheet`, `blurry_or_cropped`, `wrong_target_text`, `incomplete`, or `other`. Optional notes are trimmed plain text, blank becomes null, maximum 2,000 characters. Omitting `resubmit_due_at` preserves the override; explicit null restores the activity deadline. Dates require a UTC offset. Only completed attempts are returnable (`409 SUBMISSION_NOT_RETURNABLE` otherwise).

The transaction retains the image, measurements, rubric and existing release timestamp, clears a matching pin, and applies the supplied deadline change. Success (`200`) contains `submission_id`, `status: returned`, `returned_at`, `returned_by`, `return_reason`, `return_note`, `released_at`, and `effective_due_at`. Return does not automatically count an older attempt: a newer completed upload or an explicit valid pin is required.

#### `POST /api/submissions/{submission_id}/release`

Teacher only, owning the activity and roster relationship. No body. The active completed attempt must have either a `manual_score` row or a non-null `measurement.composite_score` (requiring the **three core criteria**: `letter_formation_score`, `size_consistency_score`, and `baseline_alignment_score`; optional `spacing_score` and `slant_score` may be `null`). Excused work returns `409 GRADE_NOT_RELEASABLE`; ineligible attempts return `409 SUBMISSION_NOT_RELEASABLE`; repeated release preserves the original timestamp. Release also evaluates Growth badges and emits in-app `score_released` / `badge_earned` notifications (no email). Success: `{ "submission_id": "<uuid>", "released_at": "<timestamp>" }`.

#### `POST /api/activities/{activity_id}/release`

Teacher owner only. No body. Atomically releases active graded drafts and eligible coursework grades for roster students, skipping inactive, ungraded, excused, returned, and already-released attempts, and emits in-app `score_released` / `badge_earned` notifications. Success: `{ "released_count": 1, "submission_ids": ["<uuid>"], "released_grade_count": 1, "grade_student_ids": ["<uuid>"] }` (see §3.8).

#### `PUT /api/activities/{activity_id}/students/{student_id}/work`

Teacher owner/roster only; the pair must be currently assigned or have submission or `student_work_grade` history. Accepts a partial update containing `due_at_override`, `pinned_submission_id`, `points_override`, and/or `excused` (see §3.8). Omitted properties are preserved; null clears an override or pin. Empty requests, unknown properties, malformed UUIDs, and naive dates return `VALIDATION_ERROR`. A pin must reference a completed attempt for this exact activity/student (`422 INVALID_WORK_SELECTION`).

Success contains `activity_id`, `student_id`, `due_at_override`, `pinned_submission_id`, `effective_due_at`, `excused`, `grade`, and `updated_at`. Effective due is the student override or the activity deadline. Parent close-after-due uses this same deadline; the exact due instant remains open. Teachers may upload after due.

Lifecycle operations recheck eligibility inside short transactions using activity-then-work locks. Manual rubric writes use the same lock protocol; changed bands clear `released_at`, while saving unchanged bands preserves it. Returned rubrics remain historical evidence. Score formulas and the manual/calibrated configuration gate are unchanged.

### 3.5 Health & Config

#### `GET /api/health`

**Caller:** Unauthenticated — reachable by Railway's infrastructure prober and the frontend at app load. Defined directly in `backend/app/main.py`.

Response (`200 OK`):
```json
{
  "status": "ok",
  "environment": "prod",
  "model_loaded": true,
  "model_stub": false,
  "htr_stub": false,
  "htr_loaded": true,
  "scoring_engine": "calibrated"
}
```

- `environment` reflects `settings.ENVIRONMENT` (`dev` | `prod` | `test`).
- `model_loaded` is `true` once FastAPI startup succeeds (startup crashes loudly if a configured `MODEL_ARTIFACT_PATH` fails to load); `model_stub` reports whether CNN inference is running in stub mode (`true` when `ENVIRONMENT=test` or `MODEL_ARTIFACT_PATH` is empty).
- `htr_loaded` / `htr_stub` report whether the optional SimpleHTR model loaded from `HTR_MODEL_ARTIFACT_PATH` or fell back to stub mode.
- `scoring_engine` mirrors `SCORING_ENGINE` (`"manual"` or `"calibrated"`), controlling frontend manual-rubric gating.

---

### 3.6 Notifications

Notifications are read directly from `public.notification` through the authenticated recipient's Supabase client and RLS. The feed is account-wide across linked children, newest first by `(created_at DESC, id DESC)`, with 20-row keyset pages and a separate exact unread count. Labels are hydrated through current RLS-protected child/activity reads. No notification-list API or browser writes are added.

#### `POST /api/notifications/{notification_id}/read`

Both roles use a verified access-token identity; no recipient body/query parameter is accepted as authority. FastAPI checks `id` and `recipient_id` before invoking `mark_notification_read`, which repeats the ownership predicate transactionally. For `comment_posted` notices, pass optional body `{ "expected_comment_version": <int> }` (see §3.9; returns `409 COMMENT_READ_CONFLICT` if a newer version arrived). Success: `200 { "id": "<uuid>", "read_at": "<offset-aware timestamp>" }`. Preserve the first read timestamp on repeated calls. Foreign/missing/deleted rows all return `404 NOT_FOUND`; invalid UUIDs use `422 VALIDATION_ERROR`.

#### `POST /api/notifications/read-all`

Success: `200 { "updated_count": 3, "read_at": "<offset-aware timestamp>" }`. Marks only the caller's unread rows visible to the statement with `created_at` no later than its database cutoff. Existing read timestamps are preserved; rows arriving during the operation stay unread. Empty/repeated calls return count zero. Body/query recipient IDs never select another account.

Both endpoints use `401 UNAUTHORIZED` for missing/invalid authentication and generic `500 INTERNAL_ERROR` for unexpected database failures. Bearer authentication errors preserve the standard envelope and `WWW-Authenticate: Bearer` challenge. Browser read mutations verify their exact submitted token against the expected account and abort on account changes.

Event types (9 values in `public.notification_type`): `activity_assigned`, `due_soon`, `submission_returned`, `submission_rejected`, `score_released`, `activity_missing`, `resubmitted_after_return`, `comment_posted`, and `badge_earned`. Rejections go only to the parent uploader; successful parent retries resolving Return go to the activity owner; `comment_posted` coalesces per `(recipient_id, submission_id)`; `badge_earned` notifies linked parents (excluding the parent uploader on First Steps). Release retries are silent; genuine redraft/re-release can notify again. Event inserts share the coursework RPC transaction. Module: `backend/app/api/notifications.py`; response contracts: `notification_contracts.py`.

### 3.7 Internal classroom email dispatch

`POST /api/internal/dispatch-emails` uses `X-Dispatch-Secret`, not a teacher/parent bearer token. Authenticate a nonblank configured secret before queue access. Missing/wrong authentication gives `401 UNAUTHORIZED`; valid authentication with delivery disabled gives `503 EMAIL_DISPATCH_UNAVAILABLE`. Both use fixed messages and empty details.

The server selects at most ten rows and runs at most twenty seconds. Request bodies/query parameters cannot choose a recipient, outbox ID, provider URL, or limit. Success is `200 { claimed, sent, retried, failed, skipped }`, with nonnegative integer counts for this invocation's acknowledged outcomes. An empty queue returns all zeros. A released unused or lost claim can make claimed exceed the four outcome counters. Sent means provider acceptance, not inbox delivery.

Each send follows committed claim, current eligibility, and single-use authorization RPCs. Provider HTTP occurs outside database transactions. Transient failures use the same payload/idempotency key and bounded retries; quota/credential-wide failures stop this invocation after persisting the outcome. Unexpected infrastructure failure yields sanitized `500 INTERNAL_ERROR`; earlier committed outcomes remain durable, and uncertain reservations recover through their leases. No portal calls this endpoint. Operational activation/scheduling remains separate from the API contract.

---

### 3.8 Gradebook reads and class-record CSV

Activity POST/PATCH accepts optional `points_possible` (decimal string or number, greater than zero through 9999.99, at most two decimal places). PATCH preserves omitted points; explicit null removes them. If grades exist, removal requires `confirm_remove_points: true` and clears overrides/publication. A maximum below an override rolls the entire edit back. Unchanged numeric values preserve publication.

Work PUT additionally accepts `points_override` (zero through the activity maximum; omitted preserves, null clears) and `excused` (boolean). Responses add `excused` and a safe `grade` record without its private source signature. These edits preserve rubric values and attempt/deadline selection unless those existing fields are explicitly supplied.

Teacher-owned writes, all with `Cache-Control: no-store`:

| Route | Body | Success |
|---|---|---|
| `POST /api/activities/{id}/students/{student_id}/release-grade` | `{expected_revision: positive integer}` | Grade revision, release timestamp, optional source submission, and separate `grade_released`/`rubric_released` flags |
| `POST /api/activities/{id}/assign-zero-missing` | `{student_ids?: nonempty UUID[]}`; omit for all assigned candidates | `changed_student_ids` / `skipped_student_ids`; zeros remain draft |
| `POST /api/activities/{id}/excuse-students` | `{student_ids: nonempty UUID[], excused: boolean}` | `changed_student_ids` / `skipped_student_ids` |

The release route checks the reviewed revision after synchronizing live work. A conflict requires refreshing and reviewing; clients must not silently retry with a newer revision. Points-only release may have no submission, and never creates a worksheet or rubric. Bulk activity release retains submission-only `released_count`/`submission_ids` and adds `released_grade_count`/`grade_student_ids`.

`GET /api/sections/{section_id}/gradebook` and `GET /api/sections/{section_id}/gradebook.csv` require the owning teacher. `GET /api/students/{student_id}/gradebook` requires a linked parent and groups only the selected child's work by activity owner. All three use the exact verified Bearer token with the public `SUPABASE_ANON_KEY` to read one coherent snapshot from security-invoker database RPCs. No service-role client participates in this read path. Missing/inaccessible scopes return `404 NOT_FOUND`; wrong portal role is `403 FORBIDDEN`; missing/invalid identity is `401 UNAUTHORIZED`. Transport, missing-key and malformed-snapshot failures return sanitized `500 INTERNAL_ERROR`, never an empty successful book.

Teacher JSON contains section metadata, ordered relevant activities, ordered student rows, cells and totals. Parent JSON contains the selected student ID and teacher groups with one child row each. Decimal points/percentages serialize as two-place strings. Parent grades require a current released publication record; hidden/draft/stale points remain null and excluded, with no fallback to an older or automatically derived grade. Parent coursework Draft is presented as Turned in. A separately released assessment can still supply its original composite/band without publishing draft coursework points.

Teacher totals include eligible draft grades, while parent totals include only released grades. Bands-only, excused and ungraded work do not contribute. Missing work contributes only after an explicit override; zero possible included points yields percentage null. Archived activities retain their academic contribution. Source selection and point/percentage arithmetic live behind ScoreProvider, using existing recorded composites without manual-band normalization.

CSV uses the same teacher snapshot and assembler as JSON, returns UTF-8 with BOM directly in memory, and is never written to Storage. Its columns are `student_name,student_id,activity_title,activity_id,points_possible,final_points,coursework_status,publication,included,overall_percentage`. User-controlled text with spreadsheet formula prefixes is neutralized; original names/titles otherwise use CSV quoting. The attachment filename contains the section UUID only. All gradebook responses use `Cache-Control: no-store`. Request bodies/query fields cannot supply a role, teacher or alternate source score. This class-record export remains separate from the offline research exporter.

Verified and merged on `main` (Phase 3 Slice 5).

---

### 3.9 Private submission comments

Verified and merged on `main` (Phase 3 Slice 6).

| Method/path | Request | Success |
|---|---|---|
| `POST /api/submissions/{submission_id}/comments` | `{ "body": "plain text" }` | 201 `{id,submission_id,activity_id,student_id,author_role,created_at,comment_version}`; no echoed body |
| `DELETE /api/comments/{comment_id}` | No body | 204, including repeated authorized deletion |
| `PUT /api/submissions/{submission_id}/comments/lock` | `{ "locked": true }`, strict boolean | 200 `{submission_id,comments_locked}` |

Identity and author role derive from verified Auth identity plus current activity ownership/parent links, never user-editable role metadata or request fields. FastAPI checks the relationship and actual submission before a service-only transaction repeats authorization. Only the activity owner may lock; only a currently authorized author may delete their comment. A different teacher teaching the child does not inherit access. Foreign/unavailable submission or comment IDs use `404 NOT_FOUND`.

Old pair-only write URLs return safe NOT_FOUND and are excluded from generated OpenAPI; they never select an upload. Authorized source deletion cascades its conversation/public notices using existing eligibility and Storage-first behavior.

Text is trimmed Unicode plain text, 1–1000 code points, with internal line breaks preserved. Blank, NUL, invalid Unicode, non-text input, and extra posting/locking fields are rejected. Deletion scrubs the body rather than editing it. Comment-only lock changes must preserve grade publication. Comment input and SDK failures use fixed safe envelopes; private values and even user-supplied extra-field names are absent from validation responses/logs.

For `POST /api/notifications/{notification_id}/read`, a `comment_posted` row requires `{ "expected_comment_version": 2 }` with a positive strict 32-bit integer. The verified recipient and expected version are rechecked transactionally. A newer coalesced version returns `409 COMMENT_READ_CONFLICT` without clearing unread state. Ordinary notices retain their no-body request and `{id,read_at}` response. Missing/invalid comment versions return `422 VALIDATION_ERROR`. Notification request fields cannot select a different recipient.

Thread reads stay under caller RLS; no service-role conversation GET route is added. `read_submission_comment_thread(target_submission_id,before_cursor?,page_size=50)` returns source/pair IDs, upload time (`submitted_at`), source status (`submission_status`), title, actual actor role, assigned/archive/lock flags, `can_post`, `can_lock`, ordered `read_only_reasons`, entries, `next_cursor`, `seen_comment_version` and recipient-only `unread_notice:{id,comment_version}|null`. Reasons are ordered unassigned, archived, locked. An existing source empty read creates no thread, work or grade. A missing source is denied; no before-upload conversation is possible.

Comment entries contain `kind,id,event_at,author_role,is_mine,body,deleted_at,comment_version`; deleted text is null. Return entries contain only `kind,id,event_at,return_reason,return_note`, with ID equal to this source and visibility under existing submission RLS. SQL pages are newest-first by `(event_at,kind,id)` (`comment < return`), with Return time taken from `returned_at`. The complete cursor uses those three fields; timestamps retain microseconds. Pages accept 1–100 entries. The watermark covers only returned comments, and automatic acknowledgment additionally requires the exact alerted version to be present in the loaded window.

`list_submission_comment_threads(target_activity_id?,target_student_id?,before_cursor?,page_size=50)` requires exactly one scope: the owning teacher's activity or a currently linked parent's child. It returns `rows` with submission ID/upload time/status, pair IDs, activity title, caller-visible student label (fallback `Student`), last comment time and assignment/archive/lock flags. Its complete cursor is `(last_comment_at,submission_id)`. Retained tombstones count as history; another child's history never follows from visible activity metadata alone.

`list_submission_comment_attempts(target_activity_id,target_student_id,before_cursor?,page_size=50)` enumerates safe submission ID, pair IDs, upload time/status and lock state, including older uploads/empty threads. It exposes no image, score or hidden Return detail. Its cursor is `(submitted_at,submission_id)`; an authorized assigned pair without uploads returns an empty page.

Comment notices require a non-null source and coalesce per `(recipient_id,submission_id)`; reading A never clears B.

Posting checks actual source participant first, then assignment, archive and lock. Unassignment/archive retain readable history; unarchive/reassignment preserve an explicit teacher lock. Both roles are blocked by a lock; upload closure, due dates, in-class mode, draft results and excused work do not block comments. Authorized authors can delete while posting is disabled. All-read materializes notice IDs/versions before updating; a coalesced successor stays unread. Comment notices contain no text and never enqueue email. See the [approved design](superpowers/specs/2026-11-10-submission-private-comments-design.md) and [execution record](superpowers/plans/2026-11-10-submission-private-comments.md).

---

## 4. Complete Endpoint Cross-Reference (31 OpenAPI Paths / 34 Operations)

| Endpoint | Role / Domain |
|---|---|
| `GET /api/avatars` | Authenticated — ordered 16-avatar stationery catalog (Phase 4) |
| `POST /api/students` | Teacher — roster creation & optional parent invite |
| `PATCH /api/students/{student_id}` | Teacher — roster/section/email/avatar update |
| `PATCH /api/students/{student_id}/avatar` | Parent — linked child avatar selection (Phase 4) |
| `POST /api/students/{student_id}/resend-invite` | Teacher — parent invitation resend |
| `DELETE /api/students/{student_id}/teacher-link` | Teacher — roster unenrollment |
| `GET /api/sections` | Teacher — list sections with student counts |
| `POST /api/sections` | Teacher — create class section |
| `PATCH /api/sections/{section_id}` | Teacher — rename section & sync denormalized `student.section` |
| `DELETE /api/sections/{section_id}` | Teacher — delete empty section |
| `POST /api/activities` | Teacher — create targeted activity (title, instructions, due date, points) |
| `PATCH /api/activities/{activity_id}` | Teacher — edit activity metadata, targets, or points |
| `PATCH /api/activities/{activity_id}/archive` | Teacher — toggle soft archive state |
| `POST /api/activities/bulk-archive` | Teacher — bulk archive/unarchive |
| `DELETE /api/activities/{activity_id}` | Teacher — hard-delete activity with zero submissions |
| `POST /api/submissions` | Teacher & Parent — synchronous worksheet upload, CV/HTR/CNN & diagnostic overlay |
| `PATCH /api/submissions/{submission_id}/manual-score` | Teacher — Phase 1 manual rubric entry (`403` when calibrated) |
| `DELETE /api/submissions/{submission_id}` | Teacher & Parent (ungraded own take-home) — Storage-first attempt delete |
| `POST /api/submissions/batch-delete` | Teacher & Parent — bulk attempt delete (up to 100) |
| `POST /api/submissions/{submission_id}/return` | Teacher — return completed attempt with reason/note/resubmit deadline |
| `POST /api/submissions/{submission_id}/release` | Teacher — release active graded submission & evaluate Growth badges |
| `POST /api/activities/{activity_id}/release` | Teacher — bulk release active graded submissions & coursework grades |
| `PUT /api/activities/{activity_id}/students/{student_id}/work` | Teacher — per-student due override, pinned attempt, points override, excused flag |
| `POST /api/activities/{activity_id}/students/{student_id}/release-grade` | Teacher — revision-checked coursework grade release |
| `POST /api/activities/{activity_id}/assign-zero-missing` | Teacher — assign draft `0.00` to missing work |
| `POST /api/activities/{activity_id}/excuse-students` | Teacher — excuse/unexcuse students on an activity |
| `GET /api/sections/{section_id}/gradebook` | Teacher — caller-JWT RLS section gradebook JSON |
| `GET /api/sections/{section_id}/gradebook.csv` | Teacher — caller-JWT RLS formula-safe class-record CSV |
| `GET /api/students/{student_id}/gradebook` | Parent — caller-JWT RLS released-only child gradebook JSON |
| `POST /api/notifications/{notification_id}/read` | Teacher & Parent — mark single notification read (version-checked for comments) |
| `POST /api/notifications/read-all` | Teacher & Parent — mark all visible notifications read |
| `POST /api/submissions/{submission_id}/comments` | Teacher & Parent — post plain-text private submission comment |
| `DELETE /api/comments/{comment_id}` | Teacher & Parent (author) — scrub own comment body |
| `PUT /api/submissions/{submission_id}/comments/lock` | Teacher (owner) — lock/unlock submission comment thread |
| `POST /api/internal/dispatch-emails` | Internal (`X-Dispatch-Secret`) — bounded email outbox dispatch for `ops/email-dispatch` |
| `GET /api/health` | Unauthenticated — health, model/HTR stub status, and active scoring engine |

*(Two retired pair-only comment write URLs return safe `404 NOT_FOUND` and are excluded from OpenAPI.)*

---

## 5. Idempotency & Retry Behavior

`POST /api/submissions` is often invoked over mobile networks (`docs/DESIGN.md` §7.1). Because `DATABASE.md` §7 allows multiple attempts per `(activity_id, student_id)`, duplicate-tap prevention is enforced client-side by disabling the Submit button immediately on tap until a response arrives.

---

## 6. Module Structure

```
backend/app/
├── main.py                       # FastAPI app, CORS, global error handlers, GET /api/health, router mounts
├── api/
│   ├── deps.py                   # get_current_user, get_current_teacher, get_current_parent
│   ├── students.py               # students CRUD, parent invite/resend, parent avatar update
│   ├── avatars.py                # GET /api/avatars catalog & validation helpers
│   ├── sections.py               # /api/sections CRUD
│   ├── activities.py             # /api/activities CRUD, archive, bulk-archive
│   ├── activity_contracts.py     # Pydantic request/response contracts for activities
│   ├── assignment_access.py      # Assignment & deadline enforcement helpers
│   ├── submissions.py            # upload pipeline, manual rubric, delete & batch-delete
│   ├── submission_contracts.py   # Pydantic request/response contracts for submissions/lifecycle
│   ├── submission_lifecycle.py   # return, single/bulk release, PUT .../work
│   ├── notifications.py          # read & read-all endpoints
│   ├── notification_contracts.py # notification read contracts
│   ├── gradebook.py              # gradebook JSON, CSV, release-grade, assign-zero, excuse
│   ├── comments.py               # post/delete/lock submission comments
│   └── internal_emails.py        # POST /api/internal/dispatch-emails
├── comments/                     # comment contracts, access checks, errors, repository
├── email/                        # outbox queue, dispatcher, Resend provider, retry, templates
└── gradebook/                    # gradebook contracts, repository, service, CSV export, errors
```

---

## 7. Notes & Resolved Items

- **Parent linking (`0021_harden_auth_metadata.sql`):** Handled explicitly in Python (`backend/app/api/students.py`) rather than via untrusted `raw_user_meta_data` in `handle_new_user()`.
- **`MANUAL_SCORING_DISABLED` & deletion/lifecycle/RLS coverage:** Fully covered by automated integration and RLS tests in CI (`TESTING.md` §§5–6, 13–16).
- **Rate limiting:** Auth forms rely on Cloudflare Turnstile + Supabase Auth limits; FastAPI application-level rate limiting remains intentionally omitted (`AGENTS.md` §6 Rule 12).
- **File limits (§3.4 — 15 MB, JPEG/PNG):** Enforced alongside magic-byte verification, pixel-dimension caps, and unconditional EXIF stripping (`backend/app/core/image_hardening.py`).
