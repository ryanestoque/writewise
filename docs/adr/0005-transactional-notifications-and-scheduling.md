# ADR 0005 — Transactional notifications and scheduled deadline checks

**Date:** 2026-11-03 (updated 2026-12-14). **Status:** Accepted / Merged to `main` (Slices 3, 5, 6 & Phase 4 verified; Slice 4 email code merged with dispatch OFF pending hosted timer activation — see `IMPLEMENTATION_STATUS.md`).

## Context

Assignment, Return, rejection, release, and successful resubmission need durable alerts across teacher and parent accounts. Deadline events must run when nobody has a portal open. Repeated requests/jobs must not duplicate alerts, including after a successful retry is deleted. Existing coursework writes already use service-only transactional Postgres functions.

## Decision

Insert event notifications inside those existing functions, after their authorization/state checks. A private insertion helper claims `writewise_internal.notification_delivery.dedupe_key` and inserts the public notification in one transaction. Receipts reference recipient/activity/student and survive submission deletion; both tables cascade when their owners are deleted. Notification rows hold identifiers and timestamps only. Recipient-only RLS permits browser SELECT; FastAPI authorizes read-state mutations and service-only RPCs recheck ownership.

Explicit assignment edits compare targets using one frozen roster ID/section snapshot. Metadata edits, roster changes, and new parent links do not independently emit assignment events. A private assignment helper accepts that snapshot, or uses current roster membership for scheduled checks. It does not depend on a browser JWT, unlike the public caller-scoped assignment helper.

One named pg_cron job calls a private SQL sweep every 15 minutes. It uses current assignments, unarchived activities, effective per-student deadlines, and the existing active-attempt view. Activity-first locks align it with coursework writes. Deadline keys use exact UTC epoch microseconds; changed instants re-arm reminders, while returning to an already-delivered instant does not repeat them.

TanStack Query polls the bell every 60 seconds in foreground. Cursor pagination retains the loaded window and reconciles server state after Load more; pagination and polling are serialized. Read mutations verify the exact access token they submit and are canceled on account changes. Parent URLs identify a child, activity, and optional exact attempt, with current RLS/release checks at the destination.

## Consequences

An insertion failure rolls back its coursework state change. Database-only deadline checks need no new service/worker, and the CV/CNN pipeline keeps its in-process execution contract. Private receipt storage grows with delivered events until recipient/activity/student cleanup; pilot-scale usage does not require an additional retention subsystem. Email/outbox/preferences, points/excused work, and comments remain their later slices. Slice 5 must add excused suppression when its schema arrives.

Rejected alternatives: independent Python inserts after RPC commit would permit partial delivery; generic triggers on assignment rows would confuse target replacement and overlapping targets; Realtime is unnecessary for the initial bell latency requirement. See the [Slice 3 design](../superpowers/specs/2026-11-02-phase3-in-app-notifications-design.md).

## Slice 4 amendment — Optional email

The same notification transaction now inserts a service-only email outbox for Return and due-soon only. Fixed generic messages avoid child/activity names and all educational content. Owner-scoped account preferences default on; skipped events never replay.

The existing FastAPI service performs bounded async dispatch through committed claim/prepare/reserve/finalize RPCs. Activity-first eligibility locks end before provider I/O. A rotated reservation token, payload fingerprint, stable Resend key, two-minute lease and three-attempt/one-hour window support bounded uncertain-send recovery without an exactly-once guarantee. Provider/quota failures stay isolated to email. No extra service, Uvicorn worker, CV/CNN architecture change, rate limiter or spending cap is introduced. Implementation, CI, manual QA and hosted activation remain separate evidence.

The original platform-owner replay assumption was rejected during hosted QA:
Supabase documents per-project pg_net grant customization as unsupported.
The approved 2026-11-12 replacement removes the old email job/helper in a new
migration and uses a separate dependency-free Node 24 Railway timer to call the
same authenticated FastAPI endpoint. No dispatch secret enters the database
network queue. Existing migrations and business authorization/retry semantics
remain. The database deadline job is unchanged.

This process is only an HTTP trigger: it exits after one bounded request and
has no scoring/model, Supabase or Resend access. The backend keeps its single
Uvicorn worker and resident model. The earlier "no extra service" statement
applies to the original design and is superseded solely for this HTTP trigger.
CI now verifies retirement/data preservation, actual browser API schema
exclusion, preserved Vault protections, caller privacy/bounds and real endpoint
behavior using controlled dependencies, without platform-owner replay. Hosted
service creation, configuration, timer execution and inbox evidence remain
separate deployment gates.

## Slices 5–6 & Phase 4 extensions (Nov–Dec 2026)

- **Excused suppression (Slice 5, `20261108060220`):** Both `enqueue_time_based_notifications_at` and `email_eligibility` (`work_excused`) now skip excused student work; `score_released` allows null `submission_id` for points-only grade release.
- **Private comment alerts (Slice 6, `20261109122558`–`20261110123214`):** Added `comment_posted` to `notification_type`, coalescing unread alerts per `(recipient_id, submission_id)` with version-checked single/all-read acknowledgments (`COMMENT_READ_CONFLICT`).
- **Growth badge alerts (Phase 4, `20261201105709`–`20261201160341`):** Added `badge_earned` to `notification_type` and `badge_type` payload column on `notification` (7-argument internal helper), emitted in-app on release alongside badge awards.
