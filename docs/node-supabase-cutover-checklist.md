# TPK Node and Supabase cutover checklist

The finish line is **zero PHP or MySQL requests, jobs, or writes**. Oracle is the current source only until a verified data cutover. Keep production on its working backend while each item is proven, then switch all traffic in one controlled release.

- [ ] Inventory every HTTP route, PHP include, scheduled job, upload path, PDF/CSV export, webhook, and database table. Assign each a Node owner and a verification case. Include public registration, staff signup, sign-in/recovery, check-in, pickup, roster, transfers, directory imports, events, discussions, settings, reports, notifications, and admin control.
- [ ] Record the current Oracle MySQL schema and row counts. Identify private media and generated files. Back up database and uploads and test restoring them before migration.
- [ ] Set up the Supabase project with a private `tpk` schema, least-privilege server connection, RLS, verified Resend sender, email templates, rate limits, and project backups. Keep privileged keys server-only.
- [ ] Rehearse the MySQL-to-Postgres conversion. Check every type, default, enum, generated column, key, foreign key, index, trigger, view, timezone and case-insensitive match. Copy media to protected storage and verify checksums. Compare counts and representative records by campus.
- [ ] Port all PHP endpoints to Node against Postgres, preserving request and response shapes until the frontend is updated. Move permission checks to the server and verify campus isolation, global admin authority, child privacy and pickup safeguards.
- [ ] Port every scheduled worker to Node: Sunday preparation, attendance finalization, roster email delivery, follow-ups, and notification retries. Ensure jobs are idempotent and only one scheduler runs.
- [ ] Complete Supabase email flows for verified invitations, password reset and monthly roster assignments. Test delivery to an authorised address and confirm failures/retries are visible to admins.
- [ ] Add server-side import preview and confirmation for CSV, Excel, text PDF and DOCX. Show valid, incomplete, duplicate/conflicting and skipped counts before any write; keep row-level review and edits. Never guess missing guardian links or pickup permission.
- [ ] Test the full journeys on both campuses: registration → approval → service check-in → pickup QR → safe release; staff invitation → sign-in → assigned roster; campus transfer → two approvals → archived source record. Test mobile layouts and exports.
- [ ] Freeze Oracle writes briefly, run a final incremental copy, recheck counts and relationships, switch every API/media rewrite and worker to Node/Supabase, then run live smoke checks. Keep a timed rollback path until verification passes.
- [ ] Remove PHP routing, Oracle secrets, MySQL access and PHP cron only after the live checks pass. Confirm no requests or jobs reach the old stack and document ownership, backups and recovery for the new one.

Current status: a verified source snapshot is in the private Supabase schema. The live app still relies on Oracle PHP. No cutover should be claimed until the remaining routes, connection, data reconciliation and checks above are verified.

## Progress on this pass

- [x] Implement Node source for imports, public registration and check-in requests, teacher registration and invitations, global admin controls and transfers.
- [x] Add isolated Postgres tests for import preview/commit, duplicate handling, public registration idempotency, admin invitations and two-campus transfers.
- [x] Implement Sunday session preparation, the check-in approval queue, and pickup lookup and completion in Node, with synthetic Postgres tests.
- [x] Build and type-check the frontend.
- [ ] Verify these routes against a copy of the actual Petra schema and data. The local tests use a synthetic schema.
- [x] Obtain a protected source export and rehearse conversion of 129 tables locally. One invalid nullable date was normalized.
- [x] Import the prepared snapshot into the private Petra Supabase schema. Verify all 129 table counts and row security.
- [ ] Configure the secure Node database connection and reconcile changes since the snapshot before cutover.
- [ ] Finish remaining routes, workers and private media storage. The registration photo upload is pending.
- [ ] Configure production Node hosting, email delivery and shared rate limits, then perform the controlled cutover.

See [the route inventory](node-port-inventory.md) for literal routes. Dynamic paths and method variants require additional review.
