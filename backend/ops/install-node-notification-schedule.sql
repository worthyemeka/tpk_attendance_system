-- Run as the Supabase project administrator after the Node cutover is verified.
-- Store the same random value as TPK_NOTIFICATION_CRON_SECRET in Vercel and
-- as a Vault secret named tpk_notification_cron_secret. Never put it in SQL.
-- This script deliberately refuses to install a job without the Vault secret.
begin;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
do $check$
begin
  if not exists (
    select 1 from vault.decrypted_secrets
    where name='tpk_notification_cron_secret' and length(decrypted_secret)>=32
  ) then
    raise exception 'Configure the TPK notification scheduler secret in Vault first';
  end if;
end
$check$;

-- pg_cron replaces a job with the same name and owner. The HTTP call is
-- authenticated by the application, which also checks the Node/mail gates.
select cron.schedule(
  'tpk-node-notifications',
  '*/5 * * * *',
  $job$
    select net.http_get(
      url := 'https://tribepetra-kids.vercel.app/api/notification-worker',
      headers := jsonb_build_object(
        'Authorization', 'Bearer ' || (
          select decrypted_secret from vault.decrypted_secrets
          where name='tpk_notification_cron_secret' limit 1
        )
      ),
      timeout_milliseconds := 60000
    );
  $job$
);
commit;

-- To stop the schedule, run as the job owner:
-- select cron.unschedule('tpk-node-notifications');
