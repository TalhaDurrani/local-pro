-- Account contact validation, honest phone verification, and retained histories.
-- Legacy malformed numbers are not altered; validate only inserted/changed values.
begin;

alter table public.profiles add column if not exists deactivated_at timestamptz;
alter table public.profiles add column if not exists deactivated_by uuid;
revoke update (deactivated_at,deactivated_by) on public.profiles from authenticated,anon;

create or replace function public.validate_service_profile_phone()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare n text;
begin
 if tg_op='UPDATE' and old.phone is not distinct from new.phone then return new; end if;
 if new.phone is null or new.phone !~ '^[+0-9 ()-]+$' then
  raise exception 'Enter a valid Pakistani mobile number';
 end if;
 n:=public.normalize_service_phone(new.phone);
 if n is null or n !~ '^03[0-9]{9}$' then raise exception 'Enter a valid Pakistani mobile number (03XXXXXXXXX)'; end if;
 new.phone:=n;
 return new;
end $$;
drop trigger if exists service_profile_phone_validation on public.profiles;
create trigger service_profile_phone_validation before insert or update of phone on public.profiles
 for each row execute function public.validate_service_profile_phone();
revoke all on function public.validate_service_profile_phone() from public,anon,authenticated;

-- Email signup trigger 0006 canonicalizes input. Check the original metadata before
-- that trigger can strip arbitrary non-phone characters. Actual SMS is a separate flow.
create or replace function public.validate_service_signup_phone()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare v text:=new.raw_user_meta_data->>'phone';
begin
 if v is null or v !~ '^[+0-9 ()-]+$' or coalesce(public.normalize_service_phone(v),'') !~ '^03[0-9]{9}$' then
  raise exception 'Enter a valid Pakistani mobile number';
 end if;
 return new;
end $$;
drop trigger if exists prolocal_validate_signup_phone on auth.users;
create trigger prolocal_validate_signup_phone before insert on auth.users
 for each row execute function public.validate_service_signup_phone();
revoke all on function public.validate_service_signup_phone() from public,anon,authenticated;

-- Receipt is recorded only by the trusted route *after* successful Supabase OTP
-- verification. In particular Auth's phone autoconfirm setting alone must not
-- generate a verified badge. Existing profile/contact values are not proof.
create table if not exists public.service_phone_verifications(
  user_id uuid primary key references public.profiles(id) on delete restrict,
  phone text not null check(phone ~ '^03[0-9]{9}$'),
  auth_confirmed_at timestamptz not null,
  verified_at timestamptz not null default now()
);
alter table public.service_phone_verifications enable row level security;
revoke all on public.service_phone_verifications from public,anon,authenticated;
grant select on public.service_phone_verifications to service_role;

create or replace function public.record_service_phone_verification(p_actor uuid,p_phone text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.profiles%rowtype; a_phone text; a_confirmed timestamptz; n text:=public.normalize_service_phone(p_phone);
begin
 select * into p from public.profiles where id=p_actor for update;
 if p.id is null or coalesce(p.is_banned,false) or p.deactivated_at is not null or n is null or n !~ '^03[0-9]{9}$'
   or n is distinct from public.normalize_service_phone(p.phone) then raise exception 'Phone cannot be verified'; end if;
 select public.normalize_service_phone(to_jsonb(u)->>'phone'),(nullif(to_jsonb(u)->>'phone_confirmed_at',''))::timestamptz
 into a_phone,a_confirmed from auth.users u where u.id=p_actor;
 if a_phone is distinct from n or a_confirmed is null then raise exception 'Auth has not confirmed the submitted phone'; end if;
 insert into public.service_phone_verifications(user_id,phone,auth_confirmed_at) values(p_actor,n,a_confirmed)
 on conflict(user_id) do update set phone=excluded.phone,auth_confirmed_at=excluded.auth_confirmed_at,verified_at=now();
end $$;
revoke all on function public.record_service_phone_verification(uuid,text) from public,anon,authenticated;
grant execute on function public.record_service_phone_verification(uuid,text) to service_role;

-- The account's *current* profile contact must match the latest phone independently
-- confirmed by Supabase Auth and the trusted OTP-verification receipt.
create or replace function public.get_my_phone_verification()
returns jsonb language SQL stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object(
  'phone',p.phone,
  'verified',coalesce(
    public.normalize_service_phone(p.phone) ~ '^03[0-9]{9}$'
    and public.normalize_service_phone(p.phone)=public.normalize_service_phone(to_jsonb(u)->>'phone')
    and public.normalize_service_phone(p.phone)=v.phone
    and (nullif(to_jsonb(u)->>'phone_confirmed_at',''))::timestamptz=v.auth_confirmed_at,false
  )
 )
 from public.profiles p left join auth.users u on u.id=p.id
 left join public.service_phone_verifications v on v.user_id=p.id
 where p.id=auth.uid() and public.active_account_role() is not null
$$;
revoke all on function public.get_my_phone_verification() from public,anon;
grant execute on function public.get_my_phone_verification() to authenticated;

-- A deleted auth account used to cascade through bookings, reviews and transactions.
-- Do not allow application/admin hard deletion. Historical accounts remain retained.
-- For controlled privacy erasure, use a separately reviewed anonymization migration.
create or replace function public.protect_service_profile_history()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 raise exception 'Use account deactivation; booking and payment history must be retained';
end $$;
drop trigger if exists protect_service_profile_history on public.profiles;
create trigger protect_service_profile_history before delete on public.profiles
 for each row execute function public.protect_service_profile_history();
revoke all on function public.protect_service_profile_history() from public,anon,authenticated;

-- Serialize deactivation with new requests. No new booking can be opened after either
-- participant is closed; no active obligations can be hidden by closing a profile.
create or replace function public.protect_closed_booking_participants()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare n integer;
begin
 perform 1 from public.profiles p where p.id in(new.seeker_id,new.provider_id)
 order by p.id for share;
 select count(*) into n from public.profiles p where p.id in(new.seeker_id,new.provider_id)
 and p.deactivated_at is null and not coalesce(p.is_banned,false);
 if n<>2 then raise exception 'Booking participant unavailable'; end if;
 return new;
end $$;
drop trigger if exists protect_closed_booking_participants on public.service_requests;
create trigger protect_closed_booking_participants before insert on public.service_requests
 for each row execute function public.protect_closed_booking_participants();
revoke all on function public.protect_closed_booking_participants() from public,anon,authenticated;

-- Only the authenticated/re-authenticated server can invoke this function. The
-- actor ID is selected by the trusted route from auth.getUser(), never request JSON.
create or replace function public.deactivate_service_account(p_actor uuid,p_target uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.profiles%rowtype; t public.profiles%rowtype;
begin
 perform 1 from public.profiles p where p.id in (p_actor,p_target) order by p.id for update;
 select * into a from public.profiles where id=p_actor;
 select * into t from public.profiles where id=p_target;
 if a.id is null or t.id is null or coalesce(a.is_banned,false) or a.deactivated_at is not null then
   raise exception 'Account unavailable';
 end if;
 if p_actor<>p_target and a.role::text<>'superadmin' then raise exception 'Administrator required'; end if;
 if t.role::text='superadmin' then raise exception 'Administrator account closure requires a reviewed operational procedure'; end if;
 if t.deactivated_at is not null then return; end if;
 if exists(select 1 from public.service_requests r where (r.seeker_id=p_target or r.provider_id=p_target) and r.status in ('pending','accepted')) then
  raise exception 'Resolve all active bookings before closing the account';
 end if;
 if exists(select 1 from public.transactions x where (x.sender_id=p_target or x.receiver_id=p_target)
   and lower(coalesce(x.status::text,'')) in ('pending','processing','disputed','authorized','requires_action','refund_pending')) then
  raise exception 'Resolve pending or disputed payments before closing the account';
 end if;
 update public.profiles set is_banned=true,deactivated_at=now(),deactivated_by=p_actor where id=p_target;
 update public.provider_details set is_online=false where provider_id=p_target;
 insert into public.audit_log(actor_id,action,target_type,target_id,payload)
 values(p_actor,'user.deactivate','user',p_target,jsonb_build_object('retained_history',true));
end $$;
revoke all on function public.deactivate_service_account(uuid,uuid) from public,anon,authenticated;
grant execute on function public.deactivate_service_account(uuid,uuid) to service_role;

-- Atomic, audited admin profile mutation. Closed accounts require a separately
-- reviewed reactivation procedure; ordinary "Unban" cannot restore them.
create or replace function public.update_service_admin_profile(p_actor uuid,p_target uuid,p_ban boolean,p_subscription date,p_set_subscription boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.profiles%rowtype; t public.profiles%rowtype;
begin
 perform 1 from public.profiles p where p.id in (p_actor,p_target) order by p.id for update;
 select * into a from public.profiles where id=p_actor;
 select * into t from public.profiles where id=p_target;
 if a.id is null or a.role::text<>'superadmin' or coalesce(a.is_banned,false) or a.deactivated_at is not null then raise exception 'Administrator required'; end if;
 if t.id is null then raise exception 'Account unavailable'; end if;
 if p_actor=p_target and p_ban=true then raise exception 'Cannot ban your own admin account'; end if;
 if t.deactivated_at is not null then raise exception 'Closed account cannot be edited or unbanned here'; end if;
 if p_ban is null and not coalesce(p_set_subscription,false) then raise exception 'Nothing to update'; end if;
 update public.profiles
 set is_banned=coalesce(p_ban,is_banned),
 subscription_end_date=case when p_set_subscription then p_subscription else subscription_end_date end
 where id=p_target;
 if p_ban=true then update public.provider_details set is_online=false where provider_id=p_target; end if;
 insert into public.audit_log(actor_id,action,target_type,target_id,payload)
 values(p_actor,case when p_ban is true then 'user.ban' when p_ban is false then 'user.unban' else 'user.update' end,
 'user',p_target,jsonb_build_object('is_banned',p_ban,'set_subscription',p_set_subscription,'subscription_end_date',p_subscription));
end $$;
revoke all on function public.update_service_admin_profile(uuid,uuid,boolean,date,boolean) from public,anon,authenticated;
grant execute on function public.update_service_admin_profile(uuid,uuid,boolean,date,boolean) to service_role;

commit;
