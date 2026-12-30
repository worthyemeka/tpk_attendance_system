-- Review and apply only after the notification cutover is approved.
-- This extends the existing restricted application role with the columns used
-- by the Node notification worker. No public roles receive access.
begin;
do $$ declare tab text; seq text; begin
 if not exists(select 1 from pg_roles where rolname='tpk_node_app' and not rolbypassrls and not rolsuper) then
  raise exception 'Restricted application role required';
 end if;
 foreach tab in array array['roster_month_states','notifications','notification_deliveries',
  'staff_team_status_audits','staff_onboarding_profiles','staff_probation_weekly_logs',
  'follow_up_cases','teacher_welfare_cases','teacher_welfare_events','teacher_services',
  'ministry_events','classroom_notes','assembly_notes','service_reviews'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='tpk' and c.relname=tab and c.relrowsecurity) then
   raise exception 'RLS required on %',tab;
  end if;
  if not exists(select 1 from pg_policies where schemaname='tpk' and tablename=tab and policyname='node_notification_read') then
   execute format('create policy node_notification_read on tpk.%I for select to tpk_node_app using (true)',tab);
  end if;
 end loop;
 foreach tab in array array['roster_month_states','notifications','notification_deliveries'] loop
  if not exists(select 1 from pg_policies where schemaname='tpk' and tablename=tab and policyname='node_notification_insert') then
   execute format('create policy node_notification_insert on tpk.%I for insert to tpk_node_app with check (true)',tab);
  end if;
 end loop;
 foreach tab in array array['roster_month_states','notification_deliveries'] loop
  if not exists(select 1 from pg_policies where schemaname='tpk' and tablename=tab and policyname='node_notification_update') then
   execute format('create policy node_notification_update on tpk.%I for update to tpk_node_app using (true) with check (true)',tab);
  end if;
 end loop;
 foreach tab in array array['notifications','notification_deliveries'] loop
  seq:=pg_get_serial_sequence('tpk.'||tab,'id');
  if seq is not null then execute format('grant usage on sequence %s to tpk_node_app',seq); end if;
 end loop;
end $$;
grant select(campus_id,roster_month,status,published_at,published_by,updated_at),
 insert(campus_id,roster_month,status,published_at,published_by),
 update(status,published_at,published_by,updated_at) on tpk.roster_month_states to tpk_node_app;
grant select(id,campus_id,staff_user_id,type,title,body,target_path,dedupe_key),
 insert(campus_id,staff_user_id,type,category,importance,title,body,target_path,dedupe_key,metadata_json)
 on tpk.notifications to tpk_node_app;
grant select(id,notification_id,staff_user_id,channel,recipient,status,attempts,next_attempt_at,locked_at),
 insert(notification_id,staff_user_id,channel,recipient,provider,status),
 update(status,provider_message_id,sent_at,locked_at,failure_reason,failed_at,next_attempt_at,attempts,attempted_at)
 on tpk.notification_deliveries to tpk_node_app;
grant select(id,staff_user_id,next_team_status,created_at) on tpk.staff_team_status_audits to tpk_node_app;
grant select(staff_user_id,probation_started_at,probation_target_weeks,onboarding_status) on tpk.staff_onboarding_profiles to tpk_node_app;
grant select(staff_user_id,week_number,teacher_reflection) on tpk.staff_probation_weekly_logs to tpk_node_app;
grant select(id,campus_id,owner_staff_user_id,status) on tpk.follow_up_cases to tpk_node_app;
grant select(id,service_id,assigned_to,status) on tpk.teacher_welfare_cases to tpk_node_app;
grant select(id,case_id,actor_id,action,created_at) on tpk.teacher_welfare_events to tpk_node_app;
grant select(id,campus_id) on tpk.teacher_services to tpk_node_app;
grant select(id,campus_id,name,status,created_at) on tpk.ministry_events to tpk_node_app;
grant select(service_session_id,class_id,created_by_staff_user_id) on tpk.classroom_notes to tpk_node_app;
grant select(service_session_id,created_by_staff_user_id) on tpk.assembly_notes to tpk_node_app;
grant select(service_session_id,review_role,created_by_staff_user_id) on tpk.service_reviews to tpk_node_app;
commit;
