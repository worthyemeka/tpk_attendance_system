# Secure Petra database connection

The production switch is still pending. The Node route is available behind
`TPK_BACKEND_MODE=node`. Use `shadow` to test the database readiness endpoint
without changing existing API routing. The endpoint is `/api/node-readiness`.

1. Create the `tpk_node_app` login in the Petra Supabase dashboard with a
   strong password and all elevated permissions off. Keep the password private.
2. Run `backend/database/supabase/001-node-role.sql` as the database
   administrator. It verifies the role before granting access to the listed TPK
   tables. It does not expose tables through the public API.
3. In the Vercel project, add a **Sensitive** environment variable named
   `TPK_POSTGRES_PASSWORD` for Preview and Production. Enter the password for
   `tpk_node_app` directly into Vercel. Node uses the Petra transaction pooler
   address and dedicated role configured in `backend/node-connection.mjs`.
   TLS certificate verification is enforced. Never use a NEXT_PUBLIC variable.
   Alternatively, `TPK_POSTGRES_URL` supports a URL-encoded connection string
   for the same dedicated role and project.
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
