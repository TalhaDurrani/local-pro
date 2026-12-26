-- Add genuine payment-workflow records without claiming a gateway settlement.
-- Existing transactions and manual reconciliation remain untouched. A real gateway
-- adapter must verify native provider evidence before calling the service-only RPC.
begin;
create table if not exists public.service_payment_orders(
 id uuid primary key default gen_random_uuid(),
 request_id uuid unique not null references public.service_requests(id) on delete restrict,
 payer_id uuid not null references public.profiles(id) on delete restrict,
 payee_id uuid not null references public.profiles(id) on delete restrict,
 amount_pkr numeric(12,2) not null check(amount_pkr>0),
 currency text not null default 'PKR' check(currency='PKR'),
 method text not null check(method in('cash','gateway')),
 status text not null check(status in('awaiting_cash','cash_reported','cash_acknowledged','awaiting_gateway','gateway_confirmed','gateway_failed','gateway_refunded')),
 gateway_provider text,
 gateway_reference text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check((method='cash' and status in('awaiting_cash','cash_reported','cash_acknowledged') and gateway_provider is null and gateway_reference is null)
    or (method='gateway' and status in('awaiting_gateway','gateway_confirmed','gateway_failed','gateway_refunded') and gateway_provider is not null))
);
create index if not exists service_payment_orders_payer_idx on public.service_payment_orders(payer_id,created_at desc);
create index if not exists service_payment_orders_payee_idx on public.service_payment_orders(payee_id,created_at desc);
create unique index if not exists service_payment_orders_gateway_ref on public.service_payment_orders(gateway_provider,gateway_reference) where gateway_reference is not null;
create table if not exists public.service_payment_events(
 id uuid primary key default gen_random_uuid(),
 payment_id uuid not null references public.service_payment_orders(id) on delete restrict,
 event_type text not null,
 actor_id uuid references public.profiles(id) on delete restrict,
 provider text,
 provider_event_id text,
 provider_reference text,
 verified_at timestamptz,
 amount_pkr numeric(12,2) not null,
 created_at timestamptz not null default now()
);
create unique index if not exists service_payment_events_provider_event_unique on public.service_payment_events(provider,provider_event_id) where provider_event_id is not null;
create index if not exists service_payment_events_by_order on public.service_payment_events(payment_id,created_at desc);
create table if not exists public.service_payment_cases(
 id uuid primary key default gen_random_uuid(),
 payment_id uuid not null references public.service_payment_orders(id) on delete restrict,
 requested_by uuid not null references public.profiles(id) on delete restrict,
 kind text not null check(kind in('payment_issue','refund_review')),
 reason text not null check(char_length(btrim(reason)) between 4 and 1000),
 status text not null default 'open' check(status in('open','in_review','resolved','declined')),
 reviewer_id uuid references public.profiles(id) on delete restrict,
 reviewer_note text check(char_length(reviewer_note)<=1000),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index if not exists service_payment_cases_open_once on public.service_payment_cases(payment_id,requested_by,kind) where status in('open','in_review');
alter table public.service_payment_orders enable row level security;
alter table public.service_payment_events enable row level security;
alter table public.service_payment_cases enable row level security;
revoke all on public.service_payment_orders,public.service_payment_events,public.service_payment_cases from public,anon,authenticated;
grant select on public.service_payment_orders,public.service_payment_events,public.service_payment_cases to service_role;
revoke insert,update,delete on public.transactions from public,anon,authenticated;

-- Preserve V3 obligations and unresolved support when a profile is closed.
create or replace function public.guard_v3_payment_account_closure() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if old.deactivated_at is null and new.deactivated_at is not null then
   if exists(select 1 from public.service_payment_orders p where new.id in(p.payer_id,p.payee_id) and p.status in('awaiting_cash','cash_reported','awaiting_gateway','gateway_failed'))
      or exists(select 1 from public.service_payment_cases c join public.service_payment_orders p on p.id=c.payment_id where new.id in(p.payer_id,p.payee_id) and c.status in('open','in_review'))
      or exists(select 1 from public.service_requests r join public.service_reports f on f.request_id=r.id where new.id in(r.seeker_id,r.provider_id) and r.booking_v3 and r.status='completed' and f.state='confirmed' and f.cost_pkr>0 and not exists(select 1 from public.service_payment_orders p where p.request_id=r.id)) then
    raise exception 'Resolve outstanding V3 service payments or payment cases before closing';
   end if;
 end if;
 return new;
end $$;
revoke all on function public.guard_v3_payment_account_closure() from public,anon,authenticated;
drop trigger if exists guard_v3_payment_account_closure on public.profiles;
create trigger guard_v3_payment_account_closure before update of deactivated_at on public.profiles for each row execute function public.guard_v3_payment_account_closure();

-- Cash initiation after a confirmed service. Idempotent, amount derived server-side.
create or replace function public.begin_cash_payment(p_request_id uuid) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; f public.service_reports%rowtype; existing public.service_payment_orders%rowtype; v_id uuid;
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer required';end if;
 select * into r from public.service_requests where id=p_request_id for update;
 if not found or r.seeker_id<>auth.uid() or r.status<>'completed' then raise exception 'Completed booking required';end if;
 select * into f from public.service_reports where request_id=r.id and state='confirmed';
 if not found or f.cost_pkr<=0 then raise exception 'No payable confirmed service';end if;
 select * into existing from public.service_payment_orders where request_id=r.id;
 if found then
  if existing.method<>'cash' then raise exception 'Payment method already selected';end if;
  return existing.id;
 end if;
 insert into public.service_payment_orders(request_id,payer_id,payee_id,amount_pkr,method,status)
 values(r.id,r.seeker_id,r.provider_id,f.cost_pkr,'cash','awaiting_cash') returning id into v_id;
 insert into public.service_payment_events(payment_id,event_type,actor_id,amount_pkr) values(v_id,'cash_selected',auth.uid(),f.cost_pkr);
 return v_id;
end $$;

create or replace function public.record_cash_payment_action(p_payment_id uuid,p_action text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.service_payment_orders%rowtype; role text:=public.active_account_role();new_state text;
begin
 select * into p from public.service_payment_orders where id=p_payment_id for update;
 if not found or role is null or auth.uid() not in(p.payer_id,p.payee_id) or p.method<>'cash' then raise exception 'Cash payment unavailable';end if;
 if p_action='report_paid' and role='user' and auth.uid()=p.payer_id then
   if p.status in('cash_reported','cash_acknowledged') then return;end if;
   if p.status<>'awaiting_cash' then raise exception 'Invalid state';end if;
   new_state:='cash_reported';
 elsif p_action='acknowledge_received' and role='provider' and auth.uid()=p.payee_id then
   if p.status='cash_acknowledged' then return;end if;
   if p.status<>'cash_reported' then raise exception 'Customer has not reported payment';end if;
   new_state:='cash_acknowledged';
 else raise exception 'Invalid cash action';end if;
 update public.service_payment_orders set status=new_state,updated_at=now() where id=p.id;
 insert into public.service_payment_events(payment_id,event_type,actor_id,amount_pkr) values(p.id,new_state,auth.uid(),p.amount_pkr);
end $$;

create or replace function public.my_service_payments() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if public.active_account_role() not in('user','provider') or public.active_account_role() is null then raise exception 'Active account required';end if;
 return coalesce((select jsonb_agg(to_jsonb(z) order by z.created_at desc) from(
 select p.id,p.request_id,p.payer_id,p.payee_id,p.amount_pkr,p.currency,p.method,p.status,p.created_at,p.updated_at,
 coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'kind',c.kind,'status',c.status,'reason',c.reason,'reviewer_note',c.reviewer_note,'created_at',c.created_at) order by c.created_at desc)
 from public.service_payment_cases c where c.payment_id=p.id and c.requested_by=auth.uid()),'[]'::jsonb) as cases
 from public.service_payment_orders p where auth.uid() in(p.payer_id,p.payee_id)
 order by p.created_at desc limit 200) z),'[]'::jsonb);
end $$;

create or replace function public.open_service_payment_case(p_payment_id uuid,p_kind text,p_reason text) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.service_payment_orders%rowtype; v_id uuid; role text:=public.active_account_role();
begin
 if p_kind not in('payment_issue','refund_review') or p_reason is null or char_length(btrim(p_reason)) not between 4 and 1000 then raise exception 'Enter a valid issue reason';end if;
 select * into p from public.service_payment_orders where id=p_payment_id for update;
 if not found or role not in('user','provider') or role is null or auth.uid() not in(p.payer_id,p.payee_id) then raise exception 'Payment unavailable';end if;
 if p_kind='refund_review' and (auth.uid()<>p.payer_id or role<>'user' or p.status not in('cash_acknowledged','gateway_confirmed')) then raise exception 'Only the payer can request review of an acknowledged payment';end if;
 select id into v_id from public.service_payment_cases where payment_id=p.id and requested_by=auth.uid() and kind=p_kind and status in('open','in_review');
 if found then return v_id;end if;
 insert into public.service_payment_cases(payment_id,requested_by,kind,reason) values(p.id,auth.uid(),p_kind,btrim(p_reason)) returning id into v_id;
 return v_id;
end $$;
create or replace function public.admin_service_payment_orders(p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if not public.is_superadmin() then raise exception 'Administrator required';end if;
 return coalesce((select jsonb_agg(to_jsonb(z) order by z.created_at desc) from(
 select p.*, (select full_name from public.profiles where id=p.payer_id) as customer_name,
 (select full_name from public.profiles where id=p.payee_id) as provider_name
 from public.service_payment_orders p order by p.created_at desc offset greatest(0,least(coalesce(p_offset,0),100000)) limit 25) z),'[]'::jsonb);
end $$;
create or replace function public.admin_service_payment_queue() returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if not public.is_superadmin() then raise exception 'Administrator required';end if;
 return coalesce((select jsonb_agg(to_jsonb(z) order by z.created_at desc) from(
 select c.*,p.amount_pkr,p.currency,p.method,p.status as payment_status,p.request_id,
  (select full_name from public.profiles where id=p.payer_id) as customer_name,
  (select full_name from public.profiles where id=p.payee_id) as provider_name
 from public.service_payment_cases c join public.service_payment_orders p on p.id=c.payment_id order by (c.status in('open','in_review')) desc,c.created_at desc limit 100) z),'[]'::jsonb);
end $$;
create or replace function public.review_service_payment_case(p_case_id uuid,p_status text,p_note text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.service_payment_cases%rowtype;
begin
 if not public.is_superadmin() then raise exception 'Administrator required';end if;
 if p_status not in('in_review','resolved','declined') or p_note is null or char_length(btrim(p_note)) not between 4 and 1000 then raise exception 'Decision note required';end if;
 select * into c from public.service_payment_cases where id=p_case_id for update;
 if not found or c.status in('resolved','declined') then raise exception 'Case unavailable';end if;
 update public.service_payment_cases set status=p_status,reviewer_id=auth.uid(),reviewer_note=btrim(p_note),updated_at=now() where id=c.id;
 insert into public.audit_log(actor_id,action,target_type,target_id,payload)
 values(auth.uid(),'payment.case_review','payment_case',c.id,jsonb_build_object('decision',p_status,'money_moved',false));
end $$;

-- Trusted gateway adapters ONLY. The frontend and ordinary logged-in users cannot
-- create gateway orders or record verified receipts. The external integration
-- must perform HTTPS provider authentication, signature/receipt verification
-- and amount/currency/ref checks. Call with a service-only credential, not a
-- public or authenticated user key. No gateway adapter is claimed by this SQL.
create or replace function public.begin_verified_gateway_order(p_request_id uuid,p_customer_id uuid,p_provider text) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; f public.service_reports%rowtype; p public.service_payment_orders%rowtype;v_id uuid;
begin
 if p_provider is null or char_length(btrim(p_provider)) not between 2 and 80 then raise exception 'Gateway provider required';end if;
 select * into r from public.service_requests where id=p_request_id for update;
 if not found or r.seeker_id<>p_customer_id or r.status<>'completed' then raise exception 'Completed booking required';end if;
 if not exists(select 1 from public.profiles where id=p_customer_id and role='user' and not coalesce(is_banned,false)) then raise exception 'Active customer required';end if;
 select * into f from public.service_reports where request_id=r.id and state='confirmed';
 if not found or f.cost_pkr<=0 then raise exception 'No payable confirmed service';end if;
 select * into p from public.service_payment_orders where request_id=r.id;
 if found then
  if p.method<>'gateway' or p.gateway_provider<>btrim(p_provider) then raise exception 'Payment method already selected';end if;
  return p.id;
 end if;
 insert into public.service_payment_orders(request_id,payer_id,payee_id,amount_pkr,method,status,gateway_provider)
 values(r.id,r.seeker_id,r.provider_id,f.cost_pkr,'gateway','awaiting_gateway',btrim(p_provider)) returning id into v_id;
 insert into public.service_payment_events(payment_id,event_type,actor_id,amount_pkr) values(v_id,'gateway_order_created',p_customer_id,f.cost_pkr);
 return v_id;
end $$;
create or replace function public.record_verified_gateway_event(p_payment_id uuid,p_provider text,p_event_id text,p_reference text,p_amount numeric,p_currency text,p_event_type text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.service_payment_orders%rowtype; e public.service_payment_events%rowtype; v_status text;
begin
 if p_provider is null or p_event_id is null or p_reference is null or char_length(btrim(p_event_id)) not between 1 and 200 or char_length(btrim(p_reference)) not between 1 and 200
 or p_event_type not in('confirmed','failed','refunded') or p_currency is distinct from 'PKR' or p_amount is null then raise exception 'Invalid verified event';end if;
 select * into p from public.service_payment_orders where id=p_payment_id for update;
 if not found or p.method<>'gateway' or p.gateway_provider<>p_provider or p.amount_pkr<>p_amount or (p.gateway_reference is not null and p.gateway_reference<>p_reference) then raise exception 'Gateway order mismatch';end if;
 select * into e from public.service_payment_events where provider=p_provider and provider_event_id=p_event_id;
 if found then
  if e.payment_id<>p.id or e.provider_reference<>p_reference or e.event_type<>('gateway_'||p_event_type) or e.amount_pkr<>p_amount then raise exception 'Conflicting gateway event';end if;
  return;
 end if;
 if p_event_type='confirmed' and p.status in('awaiting_gateway','gateway_failed') then v_status:='gateway_confirmed';
 elsif p_event_type='failed' and p.status='awaiting_gateway' then v_status:='gateway_failed';
 elsif p_event_type='refunded' and p.status='gateway_confirmed' then v_status:='gateway_refunded';
 else raise exception 'Invalid verified event transition';end if;
 insert into public.service_payment_events(payment_id,event_type,provider,provider_event_id,provider_reference,verified_at,amount_pkr)
 values(p.id,'gateway_'||p_event_type,p_provider,p_event_id,p_reference,now(),p_amount);
 update public.service_payment_orders set status=v_status,gateway_reference=p_reference,updated_at=now() where id=p.id;
end $$;

revoke all on function public.begin_cash_payment(uuid),public.record_cash_payment_action(uuid,text),public.my_service_payments(),public.open_service_payment_case(uuid,text,text),public.admin_service_payment_orders(integer),public.admin_service_payment_queue(),public.review_service_payment_case(uuid,text,text) from public,anon;
grant execute on function public.begin_cash_payment(uuid),public.record_cash_payment_action(uuid,text),public.my_service_payments(),public.open_service_payment_case(uuid,text,text),public.admin_service_payment_orders(integer),public.admin_service_payment_queue(),public.review_service_payment_case(uuid,text,text) to authenticated;
revoke all on function public.begin_verified_gateway_order(uuid,uuid,text),public.record_verified_gateway_event(uuid,text,text,text,numeric,text,text) from public,anon,authenticated;
grant execute on function public.begin_verified_gateway_order(uuid,uuid,text),public.record_verified_gateway_event(uuid,text,text,text,numeric,text,text) to service_role;
commit;
