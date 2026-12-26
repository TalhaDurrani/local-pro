# Supabase owner action: protect map reference metadata

The production audit found `public.spatial_ref_sys` owned by `supabase_admin`, with RLS disabled and write grants to `anon`/`authenticated`. This is PostGIS reference metadata, not customer profiles, but public mutation can damage spatial behavior. The connected `postgres` project role has neither ownership nor the required grant options.

The application changes do not impersonate the managed owner. Ask the authorized Supabase owner/support to review the finding and apply a supported read-only configuration. No support message was sent by this work.

Suggested owner-level remedy for review, **not for the application's current connection**:

```sql
begin;
revoke all on table public.spatial_ref_sys from anon, authenticated;
grant select on table public.spatial_ref_sys to anon, authenticated;
alter table public.spatial_ref_sys enable row level security;
drop policy if exists spatial_reference_read_only on public.spatial_ref_sys;
create policy spatial_reference_read_only on public.spatial_ref_sys
  for select to public using (true);
commit;
```

The owner must confirm extension-maintenance compatibility and the supported method for this installation. Do not relocate PostGIS or change role memberships as an unreviewed shortcut.

Read-only verification afterward:

```sql
select public.platform_readiness_checks();
select
  has_table_privilege('anon','public.spatial_ref_sys','INSERT,UPDATE,DELETE,TRUNCATE') as anonymous_can_write,
  has_table_privilege('authenticated','public.spatial_ref_sys','INSERT,UPDATE,DELETE,TRUNCATE') as signed_in_can_write;
```

Both write checks should be false and `map_reference_read_only` true. Test real PostGIS discovery with approved staging accounts. Recheck after platform/extension maintenance in case managed grants are recreated.

Reference: [Supabase RLS advisory](https://supabase.com/docs/guides/database/database-linter?lint=0013_rls_disabled_in_public).
