# Petra transition

Production currently uses Oracle for every write. Keep it authoritative during rehearsal.
The Node service covers the teacher login, session and logout routes and the public campus list only.
Do not switch live traffic until registration, attendance, exports, transfers, file storage and all other consumers share the same database and session store.

## Email

Use the Tribe Petra Kids project jxrlraznobohpqjldfwq. Configure a verified custom SMTP sender in Supabase Auth. Use code templates for both Confirm signup and Magic link, with {{ .Token }} in the body. Include the TPK forgot-password and teacher sign-up links, tell invited users to select their assigned campus and enter their code under Security, and tell recipients to ignore unsolicited codes. Set a short expiry and apply rate limits. Disable unrelated sign-in providers. TPK checks the returned verified email and the inviter’s current authority independently.

Set TPK_SUPABASE_PUBLISHABLE_KEY on the PHP host. Only set TPK_AUTH_MAIL_READY=1 after confirming the sender can deliver to external recipients. Never expose database credentials or service keys. Existing manual recovery codes still work. A recovery code and invitation code use the same Supabase email verification mechanism. The app authorises account creation only against a pending invitation when a code is entered. No automatic emails are sent in bulk.

## Database

Use Node 24, a local read-only tunnel to MySQL and a direct or session pooler connection to Petra's Postgres database with a trusted CA. Inject TPK_MYSQL_URL and TPK_POSTGRES_URL through a secure environment. Run node scripts/migrate-petra.mjs to rehearse inside a transaction. Review errors and verify indexes, enums, time zones, foreign keys, row counts, and case-insensitive uniqueness before any cutover. The script excludes live sessions, invitations and reset codes and rejects an existing tpk schema. It does not copy media, triggers, views, grants or scheduled tasks. With a final write freeze, the --commit option retains the new private schema. A rehearsal does not commit changes.

The standalone Node server starts with node backend/petra-node.mjs and listens on loopback port 8100. Use a restricted server role and the same Postgres configuration. Keep it off production routing during the port.
