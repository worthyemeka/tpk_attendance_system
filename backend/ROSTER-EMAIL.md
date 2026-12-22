# Monthly teacher emails

The website can stay at [tribepetra-kids.vercel.app](https://tribepetra-kids.vercel.app). Gmail can send from a dedicated TPK Gmail account without buying a domain. [Resend requires a verified sending domain](https://resend.com/docs/dashboard/domains/introduction). Its [test sender](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain) is limited to the account owner's address.

## Set up Gmail

1. Use a dedicated Gmail account for TPK. Enable [2-Step Verification and create an app password](https://support.google.com/accounts/answer/185833?hl=en) named TPK roster. Some managed accounts and accounts with advanced protection do not allow app passwords.
2. Deploy the PHP release on the attendance server. The relevant files are `backend/public/v1.php`, `backend/public/notification-delivery.php`, `backend/public/roster-email.php` and `backend/roster-class-slots.php`. Preserve the current server configuration. This uses the existing notifications and roster tables.
3. On that server, set the following values privately for **both the API and the delivery worker**. Use the environment file selected by `TPK_ENV_FILE` or your server's secret settings. Keep the file outside the public directory. Replace both placeholders. Keep passwords out of chat, Git and browser settings.

```dotenv
TPK_FRONTEND_URL=https://tribepetra-kids.vercel.app
TPK_EMAIL_PROVIDER=GMAIL
TPK_EMAIL_FROM=<dedicated Gmail address>
TPK_GMAIL_APP_PASSWORD=<Google app password>
TPK_EMAIL_NOTIFICATIONS_ENABLED=true
```

4. Check that PHP has mbstring and cURL with SMTPS support and that the host allows outbound traffic to smtp.gmail.com on port 465. Ensure the delivery job in `backend/ops/tpk-notifications.cron` runs once a minute under the correct server account. Keep only one scheduled copy. It also handles other enabled notification types.
5. Teachers can turn on **Email** and **Roster updates** in their notification settings and save. Verify the recipient address on the teacher profile.

## Check before announcing a roster

Run `php backend/scripts/test_roster_email.php` locally with SQLite for a simulated publication. This sends nothing. On the server, `php backend/scripts/process_notification_deliveries.php` without flags reports the queue size without sending. The `--deliver` flag sends pending messages.

Use a test campus with a consenting test account for a real delivery check. Publish a test month with two services and a weekday duty. Check the queue count and the inbox. A queued message still needs the worker and sender to succeed. Turning on email does not backfill old publications.

Each eligible teacher receives their own duties for the month. Saving a draft sends nothing. An unchanged publication is deduplicated. The worker skips a withdrawn or changed schedule, a changed address or a withdrawn opt-in. In-app notices remain available when email is off.

## Switch to Resend later

Verify a domain you control with Resend. Set `TPK_EMAIL_PROVIDER=RESEND`, set `TPK_EMAIL_FROM` to a mailbox on that verified domain, and store `RESEND_API_KEY` privately in both server environments. Keep the existing website URL and worker. Revoke the Gmail app password when it is no longer needed.
