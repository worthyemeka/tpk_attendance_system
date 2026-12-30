# Petra Node and Supabase transition

The live site still uses the existing backend. The Node service is being ported and must remain off live routing until the full checklist and campus tests pass.

## Implemented in Node

- Teacher login, sessions, logout, email-code password reset, registration and admin invitations.
- Public campus list, service lookup, parent registration, returning-family lookup, check-in request submission, request status and pickup ticket reads.
- Directory import with a transactional preview, guardian linking and duplicate/conflict checks.
- Campus lists, class lists, directory summaries, global overview and Admin Control.
- Transfer requests, source and destination decisions, archival and record moves.

Sunday session preparation, the check-in approval queue, and pickup lookup and completion are implemented in Node. The optional teacher registration photo still needs storage integration. Pickup notification delivery and the remaining check-in and pickup endpoints are pending.

## Verification

Run `npm run test:node` for offline tests, including an isolated Postgres test database. Run `npm run typecheck` and `npm run build` for the frontend. These tests use synthetic records and do not prove live data parity or email delivery.

Regenerate the route inventory with `node scripts/inspect-node-cutover.mjs --write`. See [the inventory](node-port-inventory.md) and [the cutover checklist](node-supabase-cutover-checklist.md).

## Database and email

Use the Petra Supabase project, `jxrlraznobohpqjldfwq`. The signed-in Tribe Petra dashboard has access to this project. The separate Supabase connector accounts did not list it.

The migration requires a secure server-side Postgres connection and a read-only export or tunnel to the current database. The rehearsal script `scripts/migrate-petra.mjs` requires `TPK_POSTGRES_URL` and `TPK_MYSQL_URL` in a secure environment. It creates a new private schema inside a transaction and rolls back unless explicitly run with `--commit`. Do not run the commit step against an unverified project. The script is not a replacement for a backup and restore test.

Configure a verified sender in Supabase Auth using the Petra email service. Set `TPK_SUPABASE_PUBLISHABLE_KEY` on the Node server and set `TPK_AUTH_MAIL_READY=1` only after an external delivery test. Use email templates that contain the one-time code. Never put database passwords or privileged keys in source or chat.

The Node server listens on loopback port 8100. A production deployment still needs a secure hosting connection, private media storage, shared rate limiting, scheduled workers and verified routing. Keep the current backend authoritative until the final controlled switch.

## Source verification

On 30 December 2026, a read-only export of the confirmed TPK server was checked. A local rehearsal against the source copied and validated 129 tables, then rolled back. One invalid nullable date was converted to null. Staff sessions, recovery codes and admin invites are intentionally excluded. The `--rehearse-local` option uses an isolated local Postgres instance and a secure source tunnel. Live Petra Supabase access is still required.

## Supabase snapshot verification

The source snapshot was imported into the private `tpk` schema through the signed-in project dashboard. All 129 table counts matched the prepared snapshot, covering 9,635 records. Row security was enabled on all 129 tables. Staff sessions, recovery codes and admin invites were excluded. One invalid nullable date was converted to null. The live application is still on the old backend. Before cutover, configure a secure server database connection, finish the remaining Node endpoints and jobs, reconcile changes since the snapshot, and run the live checks.
