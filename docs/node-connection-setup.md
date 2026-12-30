# Secure Petra database connection

The production switch is still pending. The Node route is available behind
`TPK_BACKEND_MODE=node`. Use `shadow` to test the database readiness endpoint
without changing existing API routing. The endpoint is `/api/node-readiness`.

1. In the Petra Supabase project, review and run
   `backend/database/supabase/001-node-role.sql` as the database administrator.
   It creates a non-login, non-owner role with access only to the listed TPK
   tables. It does not change existing roles or expose tables through the API.
2. Set a strong password and enable LOGIN for `tpk_node_app` using a secure
   administrative Postgres connection. Keep the password out of chat, source
   control and saved SQL editor queries. With psql, use `\\password tpk_node_app`
   followed by `ALTER ROLE tpk_node_app LOGIN;`.
3. In the Vercel project, add a **Sensitive** environment variable named
   `TPK_POSTGRES_URL` for Preview and Production. Use the Supabase shared
   transaction pooler connection string from Connect, with the username
   `tpk_node_app.jxrlraznobohpqjldfwq` and the password URL-encoded. The host must
   be the exact host shown in the dashboard. TLS certificate verification is
   enforced by Node. Do not put this value in a NEXT_PUBLIC variable.
4. Redeploy a preview with `TPK_BACKEND_MODE=shadow`. Verify that
   `/api/node-readiness` returns `{"ready":true}`. It rejects privileged
   database roles. The published Auth key is configured separately as
   `TPK_SUPABASE_PUBLISHABLE_KEY`.
5. Finish the route, job, media and email checks in
   `node-supabase-cutover-checklist.md`. Freeze writes to the old system,
   reconcile the final data changes, and only then set
   `TPK_BACKEND_MODE=node` for production. A deployment is required after
   changing Vercel environment variables. Retain the old deployment for rollback.

The role grants cover the currently ported handlers. Extend the reviewed table
list as more handlers are ported. Node mode has no PHP API fallback. Do not
enable it until the full application passes the cutover checks.
