-- Private, opt-in household maintenance sharing. Apply after 0007 (and preceding V3 migrations).
-- Existing home's owner-only policies are NOT relaxed. All sharing uses purpose-limited RPCs.
begin;

create table if not exists public.home_family_invites (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.homes(owner_id) on delete cascade,
 token_hash text not null unique,
 access_level text not null check (access_level in ('viewer','caretaker')),
 label text not null check (char_length(btrim(label)) between 1 and 80),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '24 hours',
 consumed_at timestamptz,
 revoked_at timestamptz
);
create index if not exists home_family_invites_owner_idx on public.home_family_invites(owner_id,created_at desc);
create table if not exists public.home_family_members (
 owner_id uuid not null references public.homes(owner_id) on delete cascade,
 member_id uuid not null references public.profiles(id) on delete cascade,
 access_level text not null check (access_level in ('viewer','caretaker')),
 label text not null check (char_length(btrim(label)) between 1 and 80),
 state text not null check (state in ('pending','active','revoked')),
 requested_at timestamptz not null default now(),
 approved_at timestamptz,
 revoked_at timestamptz,
 primary key(owner_id, member_id),
 check (owner_id<>member_id)
);
create index if not exists home_family_members_member_idx on public.home_family_members(member_id,state);
alter table public.home_family_invites enable row level security;
alter table public.home_family_members enable row level security;
revoke all on public.home_family_invites,public.home_family_members from public,anon,authenticated;
-- Service role is a trusted server identity; only metadata/columns are used in schema readiness checks.
grant select on public.home_family_invites,public.home_family_members to service_role;

-- Owner creates a short-lived one-time invitation. Never store plaintext tokens,
-- expose the code again, send messages, or search other accounts to create invitations.
create or replace function public.create_home_family_invite(p_label text,p_access_level text,p_consent boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_token text; v_invite public.home_family_invites%rowtype;
begin
 if public.active_account_role() is distinct from 'user' or not coalesce(p_consent,false) then raise exception 'Active customer and sharing consent required'; end if;
 if p_label is null or char_length(btrim(p_label)) not between 1 and 80 or p_access_level not in ('viewer','caretaker') or p_access_level is null then raise exception 'Invalid invitation'; end if;
 perform 1 from public.homes h where h.owner_id=auth.uid() for update;
 if not found then raise exception 'Create your home first'; end if;
 if (select count(*) from public.home_family_invites i where i.owner_id=auth.uid() and i.revoked_at is null and i.consumed_at is null and i.expires_at>now())>=10 then raise exception 'Too many active invitations'; end if;
 if (select count(*) from public.home_family_members m where m.owner_id=auth.uid() and m.state in ('pending','active'))>=10 then raise exception 'Household sharing limit reached'; end if;
 if (select count(*) from public.home_family_invites i where i.owner_id=auth.uid() and i.created_at>now()-interval '24 hours')>=30 then raise exception 'Please wait before creating more invitations'; end if;
 v_token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into public.home_family_invites(owner_id,token_hash,access_level,label)
 values(auth.uid(),encode(sha256(convert_to(v_token,'UTF8')),'hex'),p_access_level,btrim(p_label))
 returning * into v_invite;
 return jsonb_build_object('id',v_invite.id,'code',v_token,'expires_at',v_invite.expires_at);
end $$;

-- The recipient explicitly accepts a code. Access stays pending until the owner
-- reviews the recipient's display name and approves. A leaked code alone cannot open a home.
create or replace function public.request_home_family_access(p_code text,p_consent boolean)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_digest text; v_owner uuid; v_invite public.home_family_invites%rowtype;
begin
 if public.active_account_role() is distinct from 'user' or not coalesce(p_consent,false) then raise exception 'Active customer and sharing consent required'; end if;
 if p_code is null or btrim(p_code) !~ '^[A-Fa-f0-9]{64}$' then raise exception 'Invitation is invalid or expired'; end if;
 v_digest:=encode(sha256(convert_to(lower(btrim(p_code)),'UTF8')),'hex');
 select i.owner_id into v_owner from public.home_family_invites i where i.token_hash=v_digest;
 if v_owner is null or v_owner=auth.uid() then raise exception 'Invitation is invalid or expired'; end if;
 perform 1 from public.homes h join public.profiles p on p.id=h.owner_id
 where h.owner_id=v_owner and p.role='user' and not coalesce(p.is_banned,false) for update of h;
 if not found then raise exception 'Invitation is invalid or expired'; end if;
 select i.* into v_invite from public.home_family_invites i where i.token_hash=v_digest and i.owner_id=v_owner
 and i.expires_at>now() and i.consumed_at is null and i.revoked_at is null for update;
 if not found then raise exception 'Invitation is invalid or expired'; end if;
 if exists(select 1 from public.home_family_members m where m.owner_id=v_owner and m.member_id=auth.uid() and m.state in ('pending','active')) then raise exception 'Access already requested or granted'; end if;
 if (select count(*) from public.home_family_members m where m.owner_id=v_owner and m.state in ('pending','active'))>=10 then raise exception 'Household sharing limit reached'; end if;
 if (select count(*) from public.home_family_members m where m.member_id=auth.uid() and m.state in ('pending','active'))>=10 then raise exception 'Shared-home limit reached'; end if;
 insert into public.home_family_members(owner_id,member_id,access_level,label,state)
 values(v_owner,auth.uid(),v_invite.access_level,v_invite.label,'pending')
 on conflict(owner_id,member_id) do update set access_level=excluded.access_level,label=excluded.label,state='pending',requested_at=now(),approved_at=null,revoked_at=null;
 update public.home_family_invites set consumed_at=now() where id=v_invite.id;
 return jsonb_build_object('state','pending','access_level',v_invite.access_level);
end $$;

create or replace function public.revoke_home_family_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer required'; end if;
 update public.home_family_invites set revoked_at=now() where id=p_invite_id and owner_id=auth.uid() and consumed_at is null and revoked_at is null;
 if not found then raise exception 'Active invitation not found'; end if;
end $$;

-- Owner must approve a pending request, or revoke it / any active membership.
create or replace function public.decide_home_family_access(p_member_id uuid,p_approve boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if public.active_account_role() is distinct from 'user' or p_approve is null then raise exception 'Active customer required'; end if;
 if p_approve then
   update public.home_family_members m set state='active',approved_at=now(),revoked_at=null
   where m.owner_id=auth.uid() and m.member_id=p_member_id and m.state='pending'
     and exists(select 1 from public.profiles p where p.id=m.member_id and p.role='user' and not coalesce(p.is_banned,false));
 else
   update public.home_family_members m set state='revoked',revoked_at=now()
   where m.owner_id=auth.uid() and m.member_id=p_member_id and m.state in ('pending','active');
 end if;
 if not found then raise exception 'Household member not found or unavailable'; end if;
end $$;

create or replace function public.leave_shared_home(p_owner_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer required'; end if;
 update public.home_family_members m set state='revoked',revoked_at=now()
 where m.owner_id=p_owner_id and m.member_id=auth.uid() and m.state in ('pending','active');
 if not found then raise exception 'Shared home not found'; end if;
end $$;

-- Only the owner sees invite/member metadata. Recipient consents to exposing
-- display name, never email/phone/profile/address. Pending recipient sees no data.
create or replace function public.my_home_family_sharing()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer required'; end if;
 return jsonb_build_object(
   'invites',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'label',i.label,'access_level',i.access_level,'expires_at',i.expires_at) order by i.created_at desc)
     from public.home_family_invites i where i.owner_id=auth.uid() and i.expires_at>now() and i.consumed_at is null and i.revoked_at is null),'[]'::jsonb),
   'members',coalesce((select jsonb_agg(jsonb_build_object('member_id',m.member_id,'display_name',p.full_name,'label',m.label,'state',m.state,'access_level',m.access_level,'available',p.role='user' and not coalesce(p.is_banned,false)) order by m.requested_at desc)
     from public.home_family_members m join public.profiles p on p.id=m.member_id where m.owner_id=auth.uid() and m.state in ('pending','active')),'[]'::jsonb),
   'shared_homes',coalesce((select jsonb_agg(jsonb_build_object('owner_id',m.owner_id,'name',case when m.state='active' and p.role='user' and not coalesce(p.is_banned,false) then h.name else null end,'state',m.state,'access_level',m.access_level,'available',p.role='user' and not coalesce(p.is_banned,false)) order by m.requested_at desc)
     from public.home_family_members m join public.homes h on h.owner_id=m.owner_id join public.profiles p on p.id=m.owner_id where m.member_id=auth.uid() and m.state in ('pending','active')),'[]'::jsonb));
end $$;

-- Explicit projection excludes booking IDs, provider, price/billing, free-text
-- service notes, model and address. Both roles can read maintenance dates.
create or replace function public.shared_home_maintenance(p_owner_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_access text;
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer required'; end if;
 select m.access_level into v_access from public.home_family_members m join public.profiles p on p.id=m.owner_id
 where m.owner_id=p_owner_id and m.member_id=auth.uid() and m.state='active' and p.role='user' and not coalesce(p.is_banned,false);
 if not found then raise exception 'Shared home access unavailable'; end if;
 return jsonb_build_object('access_level',v_access,
 'equipment',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'name',e.name,'category',e.category,'warranty_until',e.warranty_until,'next_service_date',e.next_service_date,
 'service_dates',coalesce((select jsonb_agg(jsonb_build_object('service_date',r.service_date,'warranty_until',r.warranty_until) order by r.service_date desc)
 from (select s.service_date,s.warranty_until from public.home_service_records s where s.equipment_id=e.id and s.owner_id=e.owner_id order by s.service_date desc limit 50) r),'[]'::jsonb)) order by e.name)
 from public.home_equipment e where e.owner_id=p_owner_id and not e.archived),'[]'::jsonb));
end $$;

-- Caretaker is a narrow maintenance reminder editor only; no billing, bookings,
-- equipment creation/archive, or membership delegation. Membership locked for revocation race.
create or replace function public.update_shared_home_reminder(p_owner_id uuid,p_equipment_id uuid,p_next_service_date date)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer required'; end if;
 perform 1 from public.home_family_members m join public.profiles p on p.id=m.owner_id
 where m.owner_id=p_owner_id and m.member_id=auth.uid() and m.state='active' and m.access_level='caretaker' and p.role='user' and not coalesce(p.is_banned,false) for update of m;
 if not found then raise exception 'Caretaker access required'; end if;
 if p_next_service_date is not null and p_next_service_date > current_date+interval '10 years' then raise exception 'Invalid reminder date'; end if;
 update public.home_equipment e set next_service_date=p_next_service_date where e.id=p_equipment_id and e.owner_id=p_owner_id and not e.archived;
 if not found then raise exception 'Equipment not found'; end if;
end $$;

revoke all on function public.create_home_family_invite(text,text,boolean),
 public.request_home_family_access(text,boolean),public.revoke_home_family_invite(uuid),public.decide_home_family_access(uuid,boolean),
 public.leave_shared_home(uuid),public.my_home_family_sharing(),public.shared_home_maintenance(uuid),
 public.update_shared_home_reminder(uuid,uuid,date) from public,anon;
grant execute on function public.create_home_family_invite(text,text,boolean),
 public.request_home_family_access(text,boolean),public.revoke_home_family_invite(uuid),public.decide_home_family_access(uuid,boolean),
 public.leave_shared_home(uuid),public.my_home_family_sharing(),public.shared_home_maintenance(uuid),
 public.update_shared_home_reminder(uuid,uuid,date) to authenticated;
commit;
