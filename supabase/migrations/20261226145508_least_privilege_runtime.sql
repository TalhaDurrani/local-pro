-- No extension-owned objects are changed here. This project role does not own
-- spatial_ref_sys; its grants require the Supabase-managed owner to remediate.
begin;

revoke create on schema public from public, anon, authenticated;

do $$
declare f record;
begin
  -- Trigger execution does not require callers to have EXECUTE on its function.
  -- These helpers must not be exposed as direct client RPCs.
  for f in
    select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and (
      p.prorettype='pg_catalog.trigger'::regtype
      or p.proname in ('recompute_provider_rating','is_request_counterparty')
    )
  loop
    execute format('revoke all on function %I.%I(%s) from public, anon, authenticated',f.nspname,f.proname,f.args);
  end loop;

  -- Policy helpers stay available to authenticated callers, not anonymous RPCs.
  for f in
    select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('is_superadmin','can_delete_staging_media','can_read_request_media_object')
  loop
    execute format('revoke all on function %I.%I(%s) from public, anon',f.nspname,f.proname,f.args);
    execute format('grant execute on function %I.%I(%s) to authenticated',f.nspname,f.proname,f.args);
  end loop;

  for f in
    select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in (
      'guard_profile_updates','guard_provider_details_updates','guard_review_updates',
      'guard_service_request_updates','upsert_provider_location'
    )
  loop
    execute format('alter function %I.%I(%s) set search_path = pg_catalog, public, pg_temp',f.nspname,f.proname,f.args);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
