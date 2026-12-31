# Node email notifications

The notification worker is implemented and tested against an isolated Postgres
schema with a simulated email provider. It is disabled until Node cutover and
mail configuration are complete. No production emails are sent by the tests.

## Delivery and timing

- Publishing a roster queues each assigned teacher's monthly duties. Repeated
  runs deduplicate identical rosters and skip superseded messages.
- Teachers on duty receive a Friday reminder from 8 am, Saturday's from 8 pm,
  and Sunday's from 6 am to noon, in the campus timezone. Saturday and Sunday
  include the other people serving that day.
- The worker plans account creation, probation and overdue weekly records,
  follow-up assignments and three-day escalations, published events, weekly
  transfer summaries, and missing service discussions. Door and attendance
  use the existing Door & Attendance discussion.
- Weekly transfer summaries run from 11 pm Sunday with Monday catch-up. Service
  reminders start two hours after the scheduled end. Events are announced when
  published. A start date prevents a flood of historical messages.
- Deliveries have a database lease, retry limits, and provider idempotency keys.
  The worker only processes its own queue. Provider acceptance is not proof of
  inbox delivery.

## Before enabling

1. Complete the Node route and data reconciliation checks in
   `node-supabase-cutover-checklist.md`. Production currently remains on the
   existing backend in shadow mode. Do not enable the worker during shadow mode.
2. Apply `backend/database/supabase/002-node-notifications.sql` to the Petra
   project as its database administrator after reviewing the restricted role
   grants. It does not grant access to public roles.
3. Create a sending-only Resend key restricted to the verified
   `mail.faithconf.org` domain. Store it as the sensitive Vercel variable
   `RESEND_API_KEY`. Set `TPK_EMAIL_FROM` to `tpk@mail.faithconf.org` and
   `TPK_FRONTEND_URL` to the production HTTPS origin.
4. In Supabase Auth, configure custom SMTP with `smtp.resend.com`, port 465,
   username `resend`, the sending key as password, and the same sender address.
   Check the email OTP template and test recovery and invitations with an
   authorized test account. Keep secrets in the provider dashboards.
5. Set a random secret of at least 32 characters as the sensitive Vercel
   `TPK_NOTIFICATION_CRON_SECRET`. Set `TPK_EMAIL_START_AT` to the planned
   cutover ISO timestamp. Once Auth mail is verified, set
   `TPK_AUTH_MAIL_READY=1`. After the full cutover checks, set
   `TPK_BACKEND_MODE=node` and `TPK_EMAIL_NOTIFICATIONS_ENABLED=true`, then
   redeploy. Avoid running the legacy mail worker at the same time.
6. Schedule an authenticated GET to `/api/notification-worker` every five
   minutes with `Authorization: Bearer <cron secret>`. Store the secret in the
   scheduler's secret store. A Supabase Cron job with a Vault secret and
   `pg_net` is one option. Vercel cron frequency depends on the plan. Monitor
   failed deliveries and test all three reminder windows with test data.

   The reviewed installation script is
   `backend/ops/install-node-notification-schedule.sql`. It uses a named
   Supabase Vault secret and never embeds the secret in the job definition.
   Install it only after the cutover and mail gates have been verified.
   Check both `cron.job_run_details` and `net._http_response` for successful
   HTTP responses, since a successful cron invocation only queues the request.

The worker returns counts only. A successful connection readiness check does
not verify SMTP, delivery, or full application parity.
