-- ProLocal background push: opt-in per browser, private delivery queue.
-- No existing notifications are backfilled; no message is sent by this migration.
begin;
create table if not exists public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) between 15 and 2048),
  p256dh text not null check (char_length(p256dh) between 80 and 100),
  auth text not null check (char_length(auth) between 20 and 30),
  language text not null check (language in ('en','ur')),
  updated_at timestamptz not null default now()
);
create index if not exists web_push_subscriptions_user_idx on public.web_push_subscriptions(user_id);
create table if not exists public.web_push_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications(id) on delete cascade,
  subscription_id uuid not null references public.web_push_subscriptions(id) on delete cascade,
  state text not null default 'pending' check (state in ('pending','sending','sent','dropped')),
  attempts smallint not null default 0 check (attempts between 0 and 5),
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  unique(notification_id,subscription_id)
);
create index if not exists web_push_deliveries_ready_idx on public.web_push_deliveries(next_attempt_at,created_at) where state in ('pending','sending');
alter table public.web_push_subscriptions enable row level security;
alter table public.web_push_deliveries enable row level security;
revoke all on public.web_push_subscriptions,public.web_push_deliveries from public,anon,authenticated;
grant select,insert,update,delete on public.web_push_subscriptions,public.web_push_deliveries to service_role;
-- No client policies: service role only; no endpoint or cryptographic key exposed via RLS.

-- Register only via authenticated server route. Limit each account to ten browsers and require
-- both browser subscription secrets to transfer an existing endpoint between accounts.
create or replace function public.register_web_push_subscription(p_user_id uuid,p_endpoint text,p_p256dh text,p_auth text,p_language text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if not exists(select 1 from public.profiles p where p.id=p_user_id and not coalesce(p.is_banned,false)) then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('web-push-user:'||p_user_id::text,0));
  if (select count(*) from public.web_push_subscriptions s where s.user_id=p_user_id and s.endpoint<>p_endpoint)>=10 then return false; end if;
  insert into public.web_push_subscriptions(user_id,endpoint,p256dh,auth,language)
  values(p_user_id,p_endpoint,p_p256dh,p_auth,p_language)
  on conflict(endpoint) do update set user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,
    language=excluded.language,updated_at=now()
    where web_push_subscriptions.user_id=excluded.user_id or
      (web_push_subscriptions.p256dh=excluded.p256dh and web_push_subscriptions.auth=excluded.auth);
  return found;
end
$$;
revoke all on function public.register_web_push_subscription(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.register_web_push_subscription(uuid,text,text,text,text) to service_role;

create or replace function public.enqueue_web_push() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  insert into public.web_push_deliveries(notification_id,subscription_id)
  select new.id,s.id from public.web_push_subscriptions s
  where s.user_id=new.user_id and exists(select 1 from public.profiles p where p.id=s.user_id and not coalesce(p.is_banned,false))
  on conflict(notification_id,subscription_id) do nothing;
  return new;
end
$$;
revoke all on function public.enqueue_web_push() from public,anon,authenticated;
drop trigger if exists enqueue_web_push_on_notification on public.notifications;
create trigger enqueue_web_push_on_notification after insert on public.notifications
  for each row execute function public.enqueue_web_push();

-- Atomic lease. Old unread notices are dropped after 24 hours to avoid stale retries.
-- Expired leases are reclaimable; a stable notification tag deduplicates displayed alerts.
create or replace function public.claim_web_push_deliveries(p_limit integer default 20)
returns table(delivery_id uuid,notification_id uuid,subscription_id uuid,endpoint text,p256dh text,auth text,language text,attempts smallint,lease_token uuid)
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update public.web_push_deliveries d set state='dropped',lease_token=null,lease_until=null
  where d.state in ('pending','sending') and (d.state='pending' or d.lease_until<=now())
  and (d.attempts>=5 or d.created_at <= now()-interval '1 day' or not exists(
    select 1 from public.notifications n join public.web_push_subscriptions s on s.id=d.subscription_id and s.user_id=n.user_id
    join public.profiles p on p.id=s.user_id where n.id=d.notification_id and n.read_at is null and not coalesce(p.is_banned,false)
  ));
  return query
  with ready as (
    select d.id from public.web_push_deliveries d
    join public.notifications n on n.id=d.notification_id and n.read_at is null
    join public.web_push_subscriptions s on s.id=d.subscription_id and s.user_id=n.user_id
    join public.profiles p on p.id=s.user_id and not coalesce(p.is_banned,false)
    where (d.state='pending' or (d.state='sending' and d.lease_until<=now()))
      and d.next_attempt_at<=now() and d.created_at>now()-interval '1 day' and d.attempts<5
    order by d.created_at,d.id limit least(greatest(coalesce(p_limit,20),1),50)
    for update of d skip locked
  ), claimed as (
    update public.web_push_deliveries d set state='sending',attempts=d.attempts+1,lease_token=gen_random_uuid(),lease_until=now()+interval '10 minutes'
      from ready r where d.id=r.id returning d.*
  )
  select d.id,d.notification_id,s.id,s.endpoint,s.p256dh,s.auth,s.language,d.attempts,d.lease_token
  from claimed d join public.web_push_subscriptions s on s.id=d.subscription_id;
end
$$;
revoke all on function public.claim_web_push_deliveries(integer) from public,anon,authenticated;
grant execute on function public.claim_web_push_deliveries(integer) to service_role;

create or replace function public.finish_web_push_delivery(p_delivery_id uuid,p_lease_token uuid,p_result text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare v_sub uuid;
begin
  if p_result not in ('sent','expired','retry','dropped') then raise exception 'Invalid delivery outcome'; end if;
  if p_result='expired' then
    select d.subscription_id into v_sub from public.web_push_deliveries d
      where d.id=p_delivery_id and d.lease_token=p_lease_token and d.state='sending' for update;
    if not found then return false; end if;
    delete from public.web_push_subscriptions s where s.id=v_sub;
    return true;
  end if;
  update public.web_push_deliveries d set
    state=case when p_result='sent' then 'sent' when p_result='retry' and d.attempts<5 then 'pending' else 'dropped' end,
    next_attempt_at=now()+(least(60,cast(power(2,d.attempts) as integer))*interval '1 minute'),
    lease_token=null,lease_until=null
    where d.id=p_delivery_id and d.lease_token=p_lease_token and d.state='sending';
  return found;
end
$$;
revoke all on function public.finish_web_push_delivery(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.finish_web_push_delivery(uuid,uuid,text) to service_role;
commit;
