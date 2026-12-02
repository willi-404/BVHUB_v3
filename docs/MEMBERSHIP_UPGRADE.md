# Membership upgrade, payments, and recovery

The implementation uses the existing React/Vite/PocketBase stack. PocketBase is pinned to v0.40.1 on the server; the browser SDK is v0.28.0. The release workflow in `docs/RELEASE_WORKFLOW.md` still governs PRs and publishing. This change does not alter that policy.

## Rules and call path

An administrator previews `GET /api/bvhub/admin/users/{id}/role-change-preview?role=MEMBER`, then confirms `PATCH /api/bvhub/admin/users/{id}/role` with the returned `month`, `previewFingerprint`, and a fresh `idempotencyKey`. The client only displays the server result. The server rereads the actor, target, event, registration, and payment inside one PocketBase transaction; it rejects a changed preview with HTTP 409. The month is the Europe/Berlin calendar month when the role change commits, and an event belongs to that month by `event.start` in the half-open interval `[monthStart, monthEnd)`.

Only active, registered, unpaid, Guest-origin payments for the standard 380-cent fee are waived. A waiver keeps the payment and registration IDs, sets `status=PAID`, `paymentRequired=false`, and `amountCents=0`, and records `settlementReason=MEMBER_WAIVER`, `waiverOperationId`, and `waivedAt`. It leaves `paidAt` and `paidBy` empty. Already collected payments retain their amount, status, `paidAt`, and `paidBy`. Other amounts, months, inactive payments, waiting registrations without payment, and other role transitions are outside this adjustment. A cancelled and then renewed registration begins a new billing cycle using the current role unless the prior payment was actually collected.

The same transaction saves the role, refreshed token key, waiver, audit metadata containing the original payment rows, and one board outbox task when at least one payment is waived. The outbox recipient is fixed in the server service to `vorstand@bv-erlangen2025.de`. The task is sent after commit. A cron consumer retries only this new notice kind, with a conditional SQL lease, up to five attempts and delays of 1, 5, 15, and 60 minutes. A crashed worker's lease becomes reclaimable after ten minutes. `FAILED`, attempts, and the last error are visible to an administrator through `/api/bvhub/admin/role-upgrade-notifications/{operationId}`. SMTP and the database cannot provide absolute exactly-once delivery; the operation ID and outbox dedupe key prevent duplicate tasks, while a crash after SMTP acceptance may still produce a second email.

| Operation | Guest/Member | Admin | Super Admin | Storage boundary |
| --- | --- | --- | --- | --- |
| Read own profile/payments/registration | Own records | Own records | Own records | Dedicated routes; generic collection rules remain restrictive |
| Edit own profile | Allowed fields only | Allowed fields only | Allowed fields only | Profile service validation and audit |
| Create user/change role or status | Denied | Managed Guest/Member | Managed roles, except protected self/target rules | Dedicated admin routes; generic users writes locked |
| Preview/confirm Guest to Member | Denied | Managed Guest | Managed Guest | Rechecked inside transaction; preview fingerprint |
| Confirm a collectible payment | Denied | Allowed | Allowed | Dedicated route; inactive or waived payment rejected |
| Write payments/registrations/outbox directly | Denied | Denied | Denied through ordinary auth | Collection API rules; only trusted server and PocketBase superuser bypass |

The `users` collection migration locks ordinary collection create, update, and delete. Registration, login, OTP, profile updates, and admin account creation continue through their dedicated endpoints. PocketBase superuser access is a privileged maintenance capability, not a normal application role. Registration and event mutation transactions reread decision inputs and promote existing waiting users before filling newly available capacity. Event list/detail/participant queries refresh every 15 seconds; this does not widen collection subscription access.

## Requirement trace

| Requirement | Change | Automated evidence | Operator acceptance |
| --- | --- | --- | --- |
| Preview before Guest to Member | `membership-upgrade-service.js`, `admin.pb.js`, members API/Hook/popup | Integration stale preview, unauthorized preview, same-key retry; real PocketBase Playwright cancel/confirm | Review the month, activity dates, signup dates, amounts, and total in each language |
| Waive only eligible 380-cent debt | Payment migration, upgrade service, payment service | Integration current/next month, nonstandard, paid receipt, zero fees, downgrade/re-upgrade, concurrent signup and double admin | Compare a sample operation audit with the bank statement and payment detail |
| Protect old links and collection writes | Users migration, payment route, payment detail | Integration direct collection denial, inactive detail/status, waived status denial; Playwright cancelled and waived link | Open a pre-change link after cancellation and after upgrade |
| Board summary and recovery | Outbox migration, notification service/worker | Captured SMTP address/content, one task per operation, forced SMTP failure and cron retry | Inspect an operation's outbox status and captured template before enabling production mail |
| Capacity and waiting priority | Registration and event transaction hooks, event hooks | Integration expansion order, waiting promotion and payment; Playwright cross-user capacity/waitlist refresh | Confirm a waiting user precedes a new applicant when capacity grows |
| Frontend boundaries and regression | `features/`, `app/layout`, boundary check | TypeScript, Vitest, Playwright route/mobile flows | Spot-check profile, preview, theme, language, navigation, card/scan and export |

The integration suite uses a temporary database, local news feed, and captured SMTP. The Playwright real-PocketBase payment suite uses a separate temporary database and port. Neither suite sends a real board email. CI runs the same checks. The 15-second activity refresh is a deliberate short polling interval because the ordinary registration collection remains restricted to each user's records; a server broadcast event can replace it if event traffic or scale makes polling costly.

## Read-only historical debt inventory

On a **copy** of the database, first compute the Berlin UTC month boundaries, then run a read-only query like this with the two bound timestamps. This produces candidates for review; it changes no payment:

```sql
SELECT p.id AS payment_id, p.user AS user_id, p.registration AS registration_id,
       e.title AS event_title, e.start AS event_start,
       p.amountCents, p.status, p.active, p.roleSnapshot,
       r.status AS registration_status, r.registeredAt
FROM payments p
JOIN users u ON u.id = p.user
JOIN event_registrations r ON r.id = p.registration
JOIN events e ON e.id = p.event
WHERE u.role = 'MEMBER' AND p.roleSnapshot = 'GUEST'
  AND p.active = 1 AND p.paymentRequired = 1
  AND p.status = 'UNPAID' AND p.amountCents = 380
  AND r.status = 'REGISTERED'
  AND e.start >= :monthStartUtc AND e.start < :monthEndUtc
ORDER BY e.start, p.id;
```

Review each fee's source, actual bank receipt, and membership effective date before any historical repair. An approved repair should use an explicit payment-ID list and unique operation ID, reread every record in one transaction, save original values to an audit entry, and be idempotent on the operation ID. No migration silently rewrites historical receivables.

## Deployment and recovery

1. Record the approved Git commit, PocketBase binary version, current migration table, and a payment/outbox inventory. Stop PocketBase writes and the service, then archive the complete `pb_data` directory and record the archive checksum. Keep the prior hooks and frontend artifacts. Do a restore rehearsal on an isolated host and port.
2. On an isolated copy, run all migrations against an empty database and against a restored old database. Run `PB_TEST_PORT=18101 ./scripts/test-pocketbase-integration.sh`; it seeds a pre-payment schema, upgrades it, and also exercises the new schema. Run `corepack pnpm check` and Playwright against isolated PocketBase and captured mail.
3. For release, install the tested hooks and additive migrations with the pinned PocketBase binary, verify schema and a harmless auth/profile read, then serve the matching frontend. Watch the board outbox for `FAILED` tasks and the application log. Production deployment is a separate approved action.
4. Code rollback uses the previous artifacts, but the new migrations deliberately have no destructive down step. The new optional fields can remain for old hooks. Restoring a full pre-change database snapshot loses all writes since that snapshot; decide that explicitly with the operator. Reverting frontend/hooks does not undo a waiver or recall an email. Correct a financial mistake with a reviewed compensating transaction tied to the original audit operation and bank evidence, never by deleting the original payment or bulk clearing amounts.

The existing `README.md` describes `build_deploy.sh` as the regular full deploy while `docs/RELEASE_WORKFLOW.md` requires release metadata through PRs. Resolve release procedure ownership separately; this implementation does not change either policy.
