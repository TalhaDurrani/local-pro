-- Mandatory before-account WhatsApp proof when explicitly activated.
-- Migration is inert by default. No native Auth metadata/phone confirmation is fabricated.
begin;
create table if not exists public.whatsapp_signup_settings(
 singleton boolean primary key default true check(singleton),
 required boolean not null default false,
 waba_id text, business_phone_id text,
 check(not required or (waba_id is not null and waba_id ~ '^[0-9]{1,32}$' and business_phone_id is not null and business_phone_id ~ '^[0-9]{1,32}$'))
);
insert into public.whatsapp_signup_settings(singleton) values(true) on conflict do nothing;
create table if not exists public.whatsapp_signup_challenges(
 challenge_digest text primary key check(challenge_digest ~ '^[0-9a-f]{64}$'),
 capability_digest text unique check(capability_digest is null or capability_digest ~ '^[0-9a-f]{64}$'),
 phone_digest text not null check(phone_digest ~ '^[0-9a-f]{64}$'),
 email_digest text not null check(email_digest ~ '^[0-9a-f]{64}$'),
 signup_role text not null check(signup_role in ('user','provider')),
 waba_id text not null,business_phone_id text not null,
 issued_at timestamptz not null,expires_at timestamptz not null,
 event_digest text unique check(event_digest is null or event_digest ~ '^[0-9a-f]{64}$'),
 verified_at timestamptz,proof_expires_at timestamptz,consumed_at timestamptz
);
create index if not exists whatsapp_signup_phone_rate on public.whatsapp_signup_challenges(phone_digest,issued_at);
create index if not exists whatsapp_signup_email_rate on public.whatsapp_signup_challenges(email_digest,issued_at);
create index if not exists whatsapp_signup_issued on public.whatsapp_signup_challenges(issued_at);
-- Historical signup evidence only; not valid for recovery, native OTP, or technician approval.
create table if not exists public.whatsapp_signup_receipts(
 user_id uuid primary key references auth.users(id) on delete cascade deferrable initially deferred,
 phone_digest text not null, verified_at timestamptz not null, event_digest text not null unique
);
alter table public.whatsapp_signup_settings enable row level security;
alter table public.whatsapp_signup_challenges enable row level security;
alter table public.whatsapp_signup_receipts enable row level security;
revoke all on public.whatsapp_signup_settings,public.whatsapp_signup_challenges,public.whatsapp_signup_receipts from public,anon,authenticated,service_role,supabase_auth_admin;

-- Internal pure helpers; all SHA hashes are computed in trusted code or the DB.
create or replace function public.whatsapp_signup_digest(v text)
returns text language sql immutable strict set search_path=pg_catalog as $$
 select encode(sha256(convert_to(v,'UTF8')),'hex')
$$;
revoke all on function public.whatsapp_signup_digest(text) from public,anon,authenticated,service_role,supabase_auth_admin;
create or replace function public.whatsapp_signup_normalize_email(v text)
returns text language sql immutable strict set search_path=pg_catalog as $$
 select case when length(btrim(v)) between 3 and 254 and btrim(v) ~ '^[!-~]+$'
 and btrim(v) ~ '^[^@]+@[^@]+\.[^@]+$' then lower(btrim(v)) else null end
$$;
revoke all on function public.whatsapp_signup_normalize_email(text) from public,anon,authenticated,service_role,supabase_auth_admin;

-- A private singleton is authoritative. Returned flag cannot be used to toggle enforcement.
create or replace function public.whatsapp_signup_gate_status(p_waba_id text,p_business_phone_id text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select jsonb_build_object('required',s.required,'configured',s.required and s.waba_id=p_waba_id and s.business_phone_id=p_business_phone_id)
 from public.whatsapp_signup_settings s where s.singleton
$$;

create or replace function public.issue_whatsapp_signup_challenge(
 p_phone text,p_email text,p_role text,p_challenge_digest text,p_capability_digest text,p_waba_id text,p_business_phone_id text
) returns text language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare s public.whatsapp_signup_settings%rowtype; ph text; em text; t timestamptz;
begin
 select * into s from public.whatsapp_signup_settings where singleton for share;
 if not coalesce(s.required,false) or s.waba_id is distinct from p_waba_id or s.business_phone_id is distinct from p_business_phone_id then return 'unavailable';end if;
 if p_phone is null or p_phone !~ '^03[0-9]{9}$' or p_role is null or p_role not in ('user','provider')
 or p_challenge_digest is null or p_challenge_digest !~ '^[0-9a-f]{64}$'
 or p_capability_digest is null or p_capability_digest !~ '^[0-9a-f]{64}$'
 or p_challenge_digest=p_capability_digest then return 'unavailable';end if;
 ph:=public.whatsapp_signup_digest(p_phone);
 em:=public.whatsapp_signup_digest(public.whatsapp_signup_normalize_email(p_email));
 if em is null then return 'unavailable';end if;
 -- Serialized low-volume signup admission while unauthenticated. Rate-limit by
 -- normalized phone AND email, plus bounded global limits (no caller IP trust).
 perform pg_advisory_xact_lock(hashtextextended('prolocal.whatsapp-signup.issue',0));
 t:=clock_timestamp();
 delete from public.whatsapp_signup_challenges where issued_at<t-interval '24 hours';
 if exists(select 1 from public.whatsapp_signup_challenges c where (c.phone_digest=ph or c.email_digest=em) and c.issued_at>t-interval '30 seconds')
 or (select count(*) from public.whatsapp_signup_challenges where phone_digest=ph and issued_at>t-interval '15 minutes')>=3
 or (select count(*) from public.whatsapp_signup_challenges where email_digest=em and issued_at>t-interval '15 minutes')>=3
 or (select count(*) from public.whatsapp_signup_challenges where phone_digest=ph)>=10
 or (select count(*) from public.whatsapp_signup_challenges where email_digest=em)>=10
 or (select count(*) from public.whatsapp_signup_challenges where issued_at>t-interval '15 minutes')>=150
 or (select count(*) from public.whatsapp_signup_challenges)>=1000 then return 'rate_limited';end if;
 insert into public.whatsapp_signup_challenges(challenge_digest,capability_digest,phone_digest,email_digest,signup_role,waba_id,business_phone_id,issued_at,expires_at)
 values(p_challenge_digest,p_capability_digest,ph,em,p_role,p_waba_id,p_business_phone_id,t,t+interval '5 minutes');
 return 'issued';
exception when unique_violation then return 'unavailable';
end $$;

-- The server calls this exclusively after validating the original raw signature.
-- An actual Meta-provided sender number, both configured account IDs and a fresh
-- one-time challenge must match. A BSUID or contact-card number is never used.
create or replace function public.consume_whatsapp_contact_challenge(
 p_digest text,p_sender_phone text,p_waba_id text,p_business_phone_id text,p_event_digest text,p_sent_at timestamptz
) returns boolean language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare s public.whatsapp_signup_settings%rowtype; c public.whatsapp_signup_challenges%rowtype;t timestamptz;
begin
 if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' or p_event_digest is null or p_event_digest !~ '^[0-9a-f]{64}$'
 or p_sender_phone is null or p_sender_phone !~ '^923[0-9]{9}$' or p_sent_at is null then return false;end if;
 select * into s from public.whatsapp_signup_settings where singleton for share;
 if not coalesce(s.required,false) or s.waba_id is distinct from p_waba_id or s.business_phone_id is distinct from p_business_phone_id then return false;end if;
 select * into c from public.whatsapp_signup_challenges where challenge_digest=p_digest for update;
 t:=clock_timestamp();
 if c.challenge_digest is null or c.verified_at is not null or c.consumed_at is not null or c.expires_at<=t
  or c.phone_digest is distinct from public.whatsapp_signup_digest('0'||substr(p_sender_phone,3))
  or c.waba_id is distinct from p_waba_id or c.business_phone_id is distinct from p_business_phone_id
  or p_sent_at<date_trunc('second',c.issued_at) or p_sent_at>c.expires_at or p_sent_at>t+interval '60 seconds'
  or exists(select 1 from public.whatsapp_signup_receipts r where r.event_digest=p_event_digest) then return false;end if;
 update public.whatsapp_signup_challenges set event_digest=p_event_digest,verified_at=t,proof_expires_at=t+interval '10 minutes' where challenge_digest=p_digest;
 return true;
exception when unique_violation then return false;
end $$;

-- Polling requires the separate browser-held secret. The WhatsApp message
-- alone reveals neither the status nor authorization to create an account.
create or replace function public.whatsapp_signup_challenge_status(p_capability_digest text,p_waba_id text,p_business_phone_id text)
returns text language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select coalesce((select case when c.consumed_at is not null then 'expired'
  when c.verified_at is not null and c.proof_expires_at>now() then 'verified'
  when c.verified_at is null and c.expires_at>now() then 'pending' else 'expired' end
 from public.whatsapp_signup_challenges c join public.whatsapp_signup_settings s on s.singleton and s.required
 where c.capability_digest=p_capability_digest and c.waba_id=p_waba_id and c.business_phone_id=p_business_phone_id
 and s.waba_id=p_waba_id and s.business_phone_id=p_business_phone_id),'expired')
$$;

-- Hook performs an early user-friendly validation, not consumption. The trigger
-- below is the authoritative transaction boundary for *all* Auth insert paths.
create or replace function public.hook_whatsapp_before_user_created(event jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare s public.whatsapp_signup_settings%rowtype; u jsonb:=event->'user'; m jsonb; cap text;
begin
 select * into s from public.whatsapp_signup_settings where singleton;
 if s.singleton is not null and not s.required then return '{}'::jsonb;end if;
 m:=coalesce(u->'user_metadata',u->'raw_user_meta_data');cap:=m->>'whatsapp_signup_capability';
 if s.singleton is not null and cap ~ '^[A-Za-z0-9_-]{43}$' and m->>'phone' ~ '^03[0-9]{9}$' and
 exists(select 1 from public.whatsapp_signup_challenges c where
 c.capability_digest=public.whatsapp_signup_digest(cap) and c.phone_digest=public.whatsapp_signup_digest(m->>'phone')
 and c.email_digest=public.whatsapp_signup_digest(public.whatsapp_signup_normalize_email(u->>'email'))
 and c.signup_role=m->>'role' and c.waba_id=s.waba_id and c.business_phone_id=s.business_phone_id
 and c.verified_at is not null and c.event_digest is not null and c.proof_expires_at>now() and c.consumed_at is null)
 then return '{}'::jsonb;end if;
 return jsonb_build_object('error',jsonb_build_object('http_code',400,'message','Complete WhatsApp verification before creating an account.'));
end $$;

create or replace function public.enforce_whatsapp_signup_proof()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare s public.whatsapp_signup_settings%rowtype; c public.whatsapp_signup_challenges%rowtype; m jsonb:=new.raw_user_meta_data; cap text:=m->>'whatsapp_signup_capability'; t timestamptz;
begin
 select * into s from public.whatsapp_signup_settings where singleton for share;
 -- Always remove the browser secret before auth metadata/profile storage.
 new.raw_user_meta_data:=coalesce(m,'{}'::jsonb)-'whatsapp_signup_capability';
 if s.singleton is not null and not s.required then return new;end if;
 if s.singleton is null or cap is null or cap !~ '^[A-Za-z0-9_-]{43}$' or m->>'phone' is null or m->>'phone' !~ '^03[0-9]{9}$'
 then raise exception 'Complete WhatsApp verification before creating an account';end if;
 select * into c from public.whatsapp_signup_challenges where capability_digest=public.whatsapp_signup_digest(cap) for update;
 t:=clock_timestamp();
 if c.challenge_digest is null or c.phone_digest is distinct from public.whatsapp_signup_digest(m->>'phone')
 or c.email_digest is distinct from public.whatsapp_signup_digest(public.whatsapp_signup_normalize_email(new.email))
 or c.signup_role is distinct from (m->>'role') or c.waba_id is distinct from s.waba_id or c.business_phone_id is distinct from s.business_phone_id
 or c.verified_at is null or c.event_digest is null or c.proof_expires_at is null or c.proof_expires_at<=t or c.consumed_at is not null
 then raise exception 'Complete WhatsApp verification before creating an account';end if;
 -- Atomic with auth.users and the existing AFTER INSERT profile creation;
 -- failed inserts roll back the receipt, so an otherwise valid retry works.
 insert into public.whatsapp_signup_receipts(user_id,phone_digest,verified_at,event_digest)
 values(new.id,c.phone_digest,c.verified_at,c.event_digest);
 update public.whatsapp_signup_challenges set consumed_at=t,capability_digest=null where challenge_digest=c.challenge_digest;
 return new;
end $$;
drop trigger if exists zz_prolocal_require_whatsapp_signup on auth.users;
create trigger zz_prolocal_require_whatsapp_signup before insert on auth.users
 for each row execute function public.enforce_whatsapp_signup_proof();

revoke all on function public.enforce_whatsapp_signup_proof() from public,anon,authenticated,service_role,supabase_auth_admin;
revoke all on function public.hook_whatsapp_before_user_created(jsonb) from public,anon,authenticated,service_role;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.hook_whatsapp_before_user_created(jsonb) to supabase_auth_admin;
revoke all on function public.whatsapp_signup_gate_status(text,text) from public,anon,authenticated,supabase_auth_admin;
revoke all on function public.issue_whatsapp_signup_challenge(text,text,text,text,text,text,text) from public,anon,authenticated,supabase_auth_admin;
revoke all on function public.consume_whatsapp_contact_challenge(text,text,text,text,text,timestamptz) from public,anon,authenticated,supabase_auth_admin;
revoke all on function public.whatsapp_signup_challenge_status(text,text,text) from public,anon,authenticated,supabase_auth_admin;
grant execute on function public.whatsapp_signup_gate_status(text,text) to service_role;
grant execute on function public.issue_whatsapp_signup_challenge(text,text,text,text,text,text,text) to service_role;
grant execute on function public.consume_whatsapp_contact_challenge(text,text,text,text,text,timestamptz) to service_role;
grant execute on function public.whatsapp_signup_challenge_status(text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
