-- Read-only metadata for the operator dashboard. This does not modify or
-- impersonate the owner of any Supabase-managed extension object.
begin;
create or replace function public.platform_readiness_checks()
returns jsonb language sql stable security invoker
set search_path = pg_catalog, pg_temp as $$
 select jsonb_build_object(
  'public_schema_locked', not (has_schema_privilege('anon','public','CREATE') or has_schema_privilege('authenticated','public','CREATE')),
  'trigger_helpers_locked', not exists (
   select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.prorettype='trigger'::regtype
     and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE'))
  ),
  'map_reference_read_only', case when to_regclass('public.spatial_ref_sys') is null then null else not (
   has_table_privilege('anon','public.spatial_ref_sys','INSERT,UPDATE,DELETE,TRUNCATE') or
   has_table_privilege('authenticated','public.spatial_ref_sys','INSERT,UPDATE,DELETE,TRUNCATE')
  ) end
 )
$$;
revoke all on function public.platform_readiness_checks() from public,anon,authenticated;
grant execute on function public.platform_readiness_checks() to service_role;
notify pgrst, 'reload schema';
commit;
