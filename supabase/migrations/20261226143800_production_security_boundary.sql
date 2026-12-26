-- Close legacy cross-profile access without changing booking records or the
-- purpose-limited contact projection used after booking acceptance.
begin;

alter table public.profiles enable row level security;
drop policy if exists profiles_select_scoped on public.profiles;
drop policy if exists profiles_select_authed on public.profiles;
create policy profiles_select_authed on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_superadmin());

-- Restrictive policies intersect with every permissive policy. An overlooked
-- historical policy must never reopen another customer's private profile.
drop policy if exists profiles_private_boundary on public.profiles;
create policy profiles_private_boundary on public.profiles
  as restrictive for select to authenticated
  using (id = auth.uid() or public.is_superadmin());

create or replace function public.active_account_role()
returns text language sql stable security definer
set search_path = pg_catalog, pg_temp as $$
  select p.role::text from public.profiles p
  where p.id = auth.uid() and not coalesce(p.is_banned, false)
    and p.deactivated_at is null
$$;
revoke all on function public.active_account_role() from public, anon;
grant execute on function public.active_account_role() to authenticated;

-- Catalog-only readiness contract. No credentials, identities or row data.
-- Only the server's service role may inspect it during deployment/health checks.
create or replace function public.release_security_checks()
returns jsonb language sql stable security invoker
set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object(
    'contract_version', 1,
    'profiles_rls', coalesce((select relrowsecurity from pg_class where oid = 'public.profiles'::regclass), false),
    'profiles_private_boundary', exists (
      select 1 from pg_policy p where p.polrelid = 'public.profiles'::regclass
        and p.polname = 'profiles_private_boundary' and not p.polpermissive
        and p.polcmd = 'r'
        and p.polroles = array[(select oid from pg_roles where rolname = 'authenticated')]
        and pg_get_expr(p.polqual,p.polrelid) = '((id = auth.uid()) OR public.is_superadmin())'
    ),
    'legacy_profile_access_removed', not exists (
      select 1 from pg_policy where polrelid = 'public.profiles'::regclass and polname = 'profiles_select_scoped'
    ),
    'protected_profile_fields', not (
      has_column_privilege('authenticated','public.profiles','role','UPDATE') or
      has_column_privilege('authenticated','public.profiles','is_banned','UPDATE') or
      has_column_privilege('authenticated','public.profiles','deactivated_at','UPDATE') or
      has_column_privilege('authenticated','public.profiles','deactivated_by','UPDATE')
    ),
    'protected_provider_fields', not (
      has_column_privilege('authenticated','public.provider_details','is_verified','UPDATE') or
      has_column_privilege('authenticated','public.provider_details','average_rating','UPDATE') or
      has_column_privilege('authenticated','public.provider_details','services_delivered','UPDATE')
    ),
    'application_rls', not exists (
      select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and not c.relrowsecurity
        and not exists (select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e')
    )
  )
$$;
revoke all on function public.release_security_checks() from public, anon, authenticated;
grant execute on function public.release_security_checks() to service_role;

notify pgrst, 'reload schema';
commit;
