-- Run once as the Petra project's database administrator after creating
-- the restricted tpk_node_app login in the Supabase dashboard.
-- No password belongs in this file.
begin;
do $$ begin
  if not exists(select 1 from pg_roles where rolname='tpk_node_app' and rolcanlogin
    and not (rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls))
    or exists(select 1 from pg_auth_members where member=(select oid from pg_roles where rolname='tpk_node_app')) then
    raise exception 'Refusing to grant access to an absent or privileged role';
  end if;
end $$;
alter role tpk_node_app noinherit;
grant connect on database postgres to tpk_node_app;
grant usage on schema tpk to tpk_node_app;
alter role tpk_node_app set search_path = pg_catalog, tpk;

do $$
declare
  tab text;
  seq record;
  read_tables text[] := array[
    'admin_invites','attendance','audit_logs','authorized_pickups',
    'campus_transfer_archives','campus_transfers','campuses','check_in_requests',
    'child_care_profiles','child_emergency_profiles','child_guardians',
    'child_ministry_profiles','children','classes','duty_types','families',
    'guardians','public_registration_submissions','roster_assignments',
    'service_pickup_codes','service_sessions','staff_sessions','staff_users',
    'staff_workspace_roles','sunday_service_plans','teacher_profiles','teachers'
  ];
  write_tables text[] := array[
    'admin_invites','attendance','audit_logs','authorized_pickups',
    'campus_transfer_archives','campus_transfers','campuses','check_in_requests',
    'child_care_profiles','child_emergency_profiles','child_guardians',
    'child_ministry_profiles','children','families','guardians',
    'public_registration_submissions','service_pickup_codes','service_sessions',
    'staff_sessions','staff_users','staff_workspace_roles','teacher_profiles','teachers'
  ];
begin
  foreach tab in array read_tables loop
    -- Some historical optional tables may be absent in a new installation.
    if to_regclass(format('tpk.%I',tab)) is null then continue; end if;
    execute format('grant select on table tpk.%I to tpk_node_app',tab);
    if tab=any(write_tables) then
      execute format('grant insert, update on table tpk.%I to tpk_node_app',tab);
    end if;
    execute format('create policy %I on tpk.%I to tpk_node_app using (true) with check (true)',
      'node_app_access',tab);
  end loop;
  -- Only allow the invite cleanup used by the application.
  grant delete on table tpk.admin_invites to tpk_node_app;
  for seq in
    select distinct n.nspname, c.relname
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    join pg_depend d on d.objid=c.oid and d.classid='pg_class'::regclass
    join pg_class t on t.oid=d.refobjid
    where c.relkind='S' and n.nspname='tpk' and t.relname=any(write_tables)
      and d.deptype in ('a','i')
  loop
    execute format('grant usage on sequence %I.%I to tpk_node_app',seq.nspname,seq.relname);
  end loop;
end $$;
commit;
