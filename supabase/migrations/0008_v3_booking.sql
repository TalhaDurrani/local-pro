-- Booking V3: schedules, quote agreement, support cases and replacement. No payment mutation.
begin;

-- Existing bookings retain their legacy reporting path; all new bookings adopt V3.
alter table public.service_requests add column if not exists booking_v3 boolean not null default false;
alter table public.service_requests alter column booking_v3 set default true;

create table if not exists public.provider_booking_hours(
 provider_id uuid not null references public.profiles(id) on delete cascade,
 weekday integer not null check(weekday between 0 and 6),
 starts time not null, ends time not null, primary key(provider_id,weekday), check(starts<ends)
);
create table if not exists public.booking_time_proposals(
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references public.service_requests(id) on delete cascade,
 proposed_by uuid not null references public.profiles(id) on delete cascade,
 starts_at timestamptz not null, ends_at timestamptz not null,
 state text not null default 'pending' check(state in('pending','agreed','rejected','superseded','released')),
 created_at timestamptz not null default now(), responded_at timestamptz,
 check(ends_at>starts_at)
);
create unique index if not exists booking_one_agreed_time on public.booking_time_proposals(request_id) where state='agreed';
create unique index if not exists booking_one_pending_time on public.booking_time_proposals(request_id) where state='pending';
create index if not exists booking_times_slot_idx on public.booking_time_proposals(starts_at,ends_at) where state='agreed';

create table if not exists public.booking_quotes(
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references public.service_requests(id) on delete cascade,
 proposed_by uuid not null references public.profiles(id) on delete cascade,
 items jsonb not null, total_pkr numeric(12,2) not null check(total_pkr>=0),
 note text check(char_length(note)<=1000),
 state text not null default 'pending' check(state in('pending','approved','rejected','superseded')),
 created_at timestamptz not null default now(), responded_at timestamptz
);
create unique index if not exists booking_one_current_quote on public.booking_quotes(request_id) where state in('pending','approved');
create index if not exists booking_quotes_request_idx on public.booking_quotes(request_id,created_at desc);

create table if not exists public.booking_cases(
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references public.service_requests(id) on delete cascade,
 opened_by uuid not null references public.profiles(id) on delete cascade,
 kind text not null check(kind in('no_show','dispute','parts_unavailable','replacement','safety','other')),
 note text not null check(char_length(btrim(note)) between 3 and 1000),
 state text not null default 'open' check(state in('open','in_review','resolved')),
 created_at timestamptz not null default now(),
 reviewed_by uuid references public.profiles(id) on delete set null,
 resolution text, updated_at timestamptz not null default now()
);
create index if not exists booking_cases_state_idx on public.booking_cases(state,created_at desc);
create unique index if not exists booking_one_open_case_kind on public.booking_cases(request_id,opened_by,kind) where state in('open','in_review');

create table if not exists public.booking_replacements(
 old_request_id uuid primary key references public.service_requests(id) on delete cascade,
 new_request_id uuid unique not null references public.service_requests(id) on delete cascade,
 created_at timestamptz not null default now()
);

alter table public.provider_booking_hours enable row level security;
alter table public.booking_time_proposals enable row level security;
alter table public.booking_quotes enable row level security;
alter table public.booking_cases enable row level security;
alter table public.booking_replacements enable row level security;
-- All writes are by definer functions; RLS remains deny-by-default on raw tables.
revoke all on public.provider_booking_hours,public.booking_time_proposals,public.booking_quotes,public.booking_cases,public.booking_replacements from public,anon,authenticated;
grant select on public.booking_cases to service_role;

-- Internal helper: every participant mutation locks its booking first. Provider capacity
-- then serializes on the durable provider_details row across distinct requests.
create or replace function public.booking_v3_lock(p_request_id uuid)
returns public.service_requests language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; v_role text:=public.active_account_role();
begin
 if v_role is null then raise exception 'Active account required'; end if;
 select * into r from public.service_requests where id=p_request_id for update;
 if not found or not ((v_role='user' and auth.uid()=r.seeker_id) or (v_role='provider' and auth.uid()=r.provider_id)) then raise exception 'Booking unavailable'; end if;
 return r;
end $$;

create or replace function public.booking_v3_notify(p_request_id uuid,p_title text,p_body text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; partner uuid;
begin
 select * into r from public.service_requests where id=p_request_id;
 partner:=case when auth.uid()=r.provider_id then r.seeker_id else r.provider_id end;
 update public.service_requests set updated_at=now() where id=r.id;
 insert into public.notifications(user_id,kind,title,body,ref_id) values(partner,'request_update',p_title,p_body,r.id);
end $$;

create or replace function public.booking_v3_init()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.booking_v3 and new.preferred_at is not null then
  insert into public.booking_time_proposals(request_id,proposed_by,starts_at,ends_at)
   values(new.id,new.seeker_id,new.preferred_at,new.preferred_at+interval '1 hour');
 end if;
 return new;
end $$;
drop trigger if exists trg_booking_v3_init on public.service_requests;
create trigger trg_booking_v3_init after insert on public.service_requests for each row execute function public.booking_v3_init();

create or replace function public.booking_v3_guard()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if old.started_at is null and new.started_at is not null then
  perform 1 from public.provider_details where provider_id=new.provider_id for update;
  if not found then raise exception 'Provider unavailable'; end if;
  if exists(select 1 from public.service_requests q where q.provider_id=new.provider_id and q.id<>new.id and q.status='accepted' and q.started_at is not null) then
   raise exception 'Complete your current active job before starting another';
  end if;
  if new.booking_v3 then
   if not exists(select 1 from public.booking_time_proposals t where t.request_id=new.id and t.state='agreed' and t.starts_at<=now()+interval '30 minutes') then
    raise exception 'Agree a visit time and wait until the appointment window';
   end if;
   if not exists(select 1 from public.booking_quotes q where q.request_id=new.id and q.state='approved') then raise exception 'Customer quote approval required before starting'; end if;
   if exists(select 1 from public.booking_time_proposals t where t.request_id=new.id and t.state='pending') then raise exception 'Resolve pending time change first'; end if;
  end if;
 end if;
 if old.status='accepted' and new.status='completed' and exists(select 1 from public.booking_cases c where c.request_id=new.id and c.state in('open','in_review') and c.kind in('dispute','safety','parts_unavailable')) then
   raise exception 'Resolve the open support case before completion';
 end if;
 if old.status<>new.status and new.status in('cancelled','declined','completed') then
  update public.booking_time_proposals set state='released',responded_at=now() where request_id=new.id and state in('agreed','pending');
 end if;
 return new;
end $$;
drop trigger if exists trg_booking_v3_guard on public.service_requests;
create trigger trg_booking_v3_guard before update on public.service_requests for each row execute function public.booking_v3_guard();

-- Report cost must match approved version for V3. Existing/legacy reports are retained.
create or replace function public.booking_v3_report_guard()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare required boolean;
begin
 select booking_v3 into required from public.service_requests where id=new.request_id;
 if required and new.state in('submitted','confirmed') then
  if not exists(select 1 from public.booking_quotes q where q.request_id=new.request_id and q.state='approved' and q.total_pkr=new.cost_pkr) then
   raise exception 'Report total must match customer-approved quote; submit revised quote for approval';
  end if;
 end if;
 return new;
end $$;
drop trigger if exists trg_booking_v3_report_guard on public.service_reports;
create trigger trg_booking_v3_report_guard before insert or update on public.service_reports for each row execute function public.booking_v3_report_guard();

create or replace function public.set_provider_booking_hours(p_day integer,p_start time,p_end time)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if public.active_account_role() is distinct from 'provider' then raise exception 'Provider account required'; end if;
 if p_day is null or p_day not between 0 and 6 or (p_start is null)<>(p_end is null) or p_start>=p_end then raise exception 'Choose valid working hours'; end if;
 perform 1 from public.provider_details where provider_id=auth.uid() for update;
 if p_start is null then delete from public.provider_booking_hours where provider_id=auth.uid() and weekday=p_day;
 else insert into public.provider_booking_hours(provider_id,weekday,starts,ends) values(auth.uid(),p_day,p_start,p_end)
 on conflict(provider_id,weekday) do update set starts=excluded.starts,ends=excluded.ends; end if;
end $$;

create or replace function public.my_booking_calendar()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_role text:=public.active_account_role();
begin
 if v_role not in('provider','user') or v_role is null then raise exception 'Active account required'; end if;
 return jsonb_build_object('hours',coalesce((select jsonb_agg(to_jsonb(h) order by weekday) from public.provider_booking_hours h where h.provider_id=auth.uid()),'[]'::jsonb),
 'appointments',coalesce((select jsonb_agg(to_jsonb(q)) from (select t.id,t.request_id,t.starts_at,t.ends_at,t.state,r.status,r.problem_description from public.booking_time_proposals t join public.service_requests r on r.id=t.request_id where (v_role='provider' and r.provider_id=auth.uid() or v_role='user' and r.seeker_id=auth.uid()) and t.state in('agreed','pending') and r.status in('pending','accepted') order by t.starts_at limit 100) q),'[]'::jsonb));
end $$;

create or replace function public.available_booking_slots(p_provider_id uuid,p_date date,p_minutes integer default 60)
returns table(starts_at timestamptz,ends_at timestamptz)
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_day integer; v_start time; v_end time;
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer required'; end if;
 if p_date is null or p_date<(now() at time zone 'Asia/Karachi')::date or p_date>(now() at time zone 'Asia/Karachi')::date+90 or p_minutes is null or p_minutes not between 30 and 480 then raise exception 'Choose valid slot date and duration'; end if;
 if not exists(select 1 from public.profiles p join public.provider_details d on d.provider_id=p.id where p.id=p_provider_id and p.role='provider' and not coalesce(p.is_banned,false)) then raise exception 'Provider unavailable'; end if;
 v_day:=extract(dow from p_date)::integer;
 select h.starts,h.ends into v_start,v_end from public.provider_booking_hours h where h.provider_id=p_provider_id and h.weekday=v_day;
 if not found then return; end if;
 return query
 select s,s+make_interval(mins=>p_minutes)
 from generate_series((p_date+v_start) at time zone 'Asia/Karachi',((p_date+v_end) at time zone 'Asia/Karachi')-make_interval(mins=>p_minutes),interval '30 minutes') gs(s)
 where s>now() and not exists(select 1 from public.booking_time_proposals t join public.service_requests r on r.id=t.request_id where r.provider_id=p_provider_id and r.status='accepted' and t.state='agreed' and t.starts_at<s+make_interval(mins=>p_minutes) and t.ends_at>s)
 order by s limit 48;
end $$;

create or replace function public.propose_booking_time(p_request_id uuid,p_start timestamptz,p_minutes integer)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; v_id uuid;
begin
 r:=public.booking_v3_lock(p_request_id);
 if r.status not in('pending','accepted') or r.started_at is not null or p_start is null or p_start<now() or p_start>now()+interval '90 days' or p_minutes is null or p_minutes not between 30 and 480 then raise exception 'Choose a valid future visit time'; end if;
 perform 1 from public.provider_details where provider_id=r.provider_id for update;
 if exists(select 1 from public.booking_time_proposals t join public.service_requests q on q.id=t.request_id where q.provider_id=r.provider_id and q.id<>r.id and q.status='accepted' and t.state='agreed' and t.starts_at<p_start+make_interval(mins=>p_minutes) and t.ends_at>p_start) then raise exception 'Provider has a conflicting appointment'; end if;
 update public.booking_time_proposals set state='superseded',responded_at=now() where request_id=r.id and state='pending';
 insert into public.booking_time_proposals(request_id,proposed_by,starts_at,ends_at) values(r.id,auth.uid(),p_start,p_start+make_interval(mins=>p_minutes)) returning id into v_id;
 perform public.booking_v3_notify(r.id,'Visit time proposed','Review the proposed service appointment.');
 return v_id;
end $$;

create or replace function public.respond_booking_time(p_request_id uuid,p_proposal_id uuid,p_accept boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; t public.booking_time_proposals%rowtype;
begin
 r:=public.booking_v3_lock(p_request_id);
 if r.status<>'accepted' or r.started_at is not null or p_accept is null then raise exception 'Accept the booking before confirming or changing time'; end if;
 select * into t from public.booking_time_proposals where id=p_proposal_id and request_id=r.id and state='pending' for update;
 if not found or t.proposed_by=auth.uid() then raise exception 'Only the other participant may respond to this proposal'; end if;
 if p_accept then
  if t.starts_at<now() then raise exception 'Time proposal expired; choose a new time'; end if;
  perform 1 from public.provider_details where provider_id=r.provider_id for update;
  if exists(select 1 from public.booking_time_proposals x join public.service_requests q on q.id=x.request_id where q.provider_id=r.provider_id and q.id<>r.id and q.status='accepted' and x.state='agreed' and x.starts_at<t.ends_at and x.ends_at>t.starts_at) then raise exception 'Provider has a conflicting appointment'; end if;
  update public.booking_time_proposals set state='superseded',responded_at=now() where request_id=r.id and state='agreed';
  update public.booking_time_proposals set state='agreed',responded_at=now() where id=t.id;
  update public.service_requests set preferred_at=t.starts_at,updated_at=now() where id=r.id;
 else update public.booking_time_proposals set state='rejected',responded_at=now() where id=t.id; end if;
 perform public.booking_v3_notify(r.id,case when p_accept then 'Visit time confirmed' else 'Visit time declined' end,'Review the booking schedule.');
end $$;

create or replace function public.send_booking_quote(p_request_id uuid,p_items jsonb,p_note text default null)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; item jsonb; amount numeric; total numeric:=0; cleaned jsonb:='[]'::jsonb; v_id uuid;
begin
 r:=public.booking_v3_lock(p_request_id);
 if auth.uid()<>r.provider_id or r.status<>'accepted' or char_length(p_note)>1000 or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 15 then raise exception 'Provider must supply valid quote items'; end if;
 if exists(select 1 from public.service_reports f where f.request_id=r.id and f.state<>'revision_requested') then raise exception 'Request report revision before changing quote'; end if;
 for item in select value from jsonb_array_elements(p_items) loop
  if jsonb_typeof(item) is distinct from 'object' or char_length(btrim(coalesce(item->>'label',''))) not between 1 and 100 or coalesce(item->>'kind','') not in('visit','labour','parts','other') or coalesce(item->>'amount','') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then raise exception 'Invalid quote item'; end if;
  amount:=(item->>'amount')::numeric;total:=total+amount;
  if total>9999999999.99 then raise exception 'Quote amount too large'; end if;
  cleaned:=cleaned||jsonb_build_array(jsonb_build_object('label',btrim(item->>'label'),'kind',item->>'kind','amount',amount));
 end loop;
 update public.booking_quotes set state='superseded',responded_at=now() where request_id=r.id and state in('pending','approved');
 insert into public.booking_quotes(request_id,proposed_by,items,total_pkr,note) values(r.id,auth.uid(),cleaned,total,nullif(btrim(p_note),'')) returning id into v_id;
 perform public.booking_v3_notify(r.id,'Price quote ready','Review the itemized price and approve or reject it.');
 return v_id;
end $$;

create or replace function public.respond_booking_quote(p_request_id uuid,p_quote_id uuid,p_accept boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype;
begin
 r:=public.booking_v3_lock(p_request_id);
 if auth.uid()<>r.seeker_id or r.status<>'accepted' or p_accept is null then raise exception 'Only the customer can respond to the quote'; end if;
 update public.booking_quotes set state=case when p_accept then 'approved' else 'rejected' end,responded_at=now() where id=p_quote_id and request_id=r.id and state='pending';
 if not found then raise exception 'Quote is no longer current'; end if;
 perform public.booking_v3_notify(r.id,case when p_accept then 'Price approved' else 'Price declined' end,'Customer responded to the itemized quote.');
end $$;

create or replace function public.file_booking_case(p_request_id uuid,p_kind text,p_note text)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; v_id uuid;
begin
 r:=public.booking_v3_lock(p_request_id);
 if p_kind not in('no_show','dispute','parts_unavailable','replacement','safety','other') or p_kind is null or char_length(btrim(coalesce(p_note,''))) not between 3 and 1000 then raise exception 'Choose a valid issue and describe it'; end if;
 if p_kind='no_show' and (r.started_at is not null or r.status<>'accepted' or not exists(select 1 from public.booking_time_proposals t where t.request_id=r.id and t.state='agreed' and t.starts_at<now()-interval '15 minutes')) then raise exception 'No-show can be reported only after 15 minutes from agreed visit time'; end if;
 if p_kind='parts_unavailable' and (r.status<>'accepted' or r.started_at is null or auth.uid()<>r.provider_id) then raise exception 'Only active provider may report unavailable parts'; end if;
 if p_kind='replacement' and (auth.uid()<>r.seeker_id or r.started_at is not null) then raise exception 'Only customer may request replacement before work starts'; end if;
 insert into public.booking_cases(request_id,opened_by,kind,note) values(r.id,auth.uid(),p_kind,btrim(p_note)) returning id into v_id;
 perform public.booking_v3_notify(r.id,'Support case opened','A booking issue was reported to support.');
 return v_id;
end $$;

create or replace function public.resolve_booking_case(p_case_id uuid,p_decision text,p_note text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare c public.booking_cases%rowtype; r public.service_requests%rowtype;
begin
 if not public.is_superadmin() then raise exception 'Administrator required'; end if;
 if p_decision not in('in_review','resolved','cancel_unstarted') or p_decision is null or char_length(btrim(coalesce(p_note,''))) not between 3 and 1000 then raise exception 'Resolution note required'; end if;
 select * into c from public.booking_cases where id=p_case_id;
 if not found then raise exception 'Case unavailable'; end if;
 select * into r from public.service_requests where id=c.request_id for update;
 select * into c from public.booking_cases where id=p_case_id and state<>'resolved' for update;
 if not found then raise exception 'Case already resolved'; end if;
 if p_decision='cancel_unstarted' then
  if r.started_at is not null or r.status not in('pending','accepted') then raise exception 'Cannot cancel a started or closed booking'; end if;
  update public.service_requests set status='cancelled',updated_at=now() where id=r.id;
 end if;
 update public.booking_cases set state=case when p_decision='in_review' then 'in_review' else 'resolved' end, reviewed_by=auth.uid(),resolution=btrim(p_note),updated_at=now() where id=c.id;
 insert into public.audit_log(actor_id,action,target_type,target_id,payload) values(auth.uid(),'booking.case_review','booking_case',c.id,jsonb_build_object('decision',p_decision,'note',btrim(p_note)));
 update public.service_requests set updated_at=now() where id=r.id;
 insert into public.notifications(user_id,kind,title,body,ref_id) values(r.seeker_id,'request_update','Support case updated','Review the decision on your booking.',r.id),(r.provider_id,'request_update','Support case updated','Review the decision on your booking.',r.id);
end $$;

create or replace function public.admin_booking_cases(p_state text default 'open',p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if not public.is_superadmin() then raise exception 'Administrator required'; end if;
 return coalesce((select jsonb_agg(to_jsonb(c)) from (select * from public.booking_cases where p_state='all' or state=p_state order by created_at desc offset greatest(0,least(coalesce(p_offset,0),100000)) limit 25) c),'[]'::jsonb);
end $$;

create or replace function public.booking_v3_details(p_request_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; v_role text:=public.active_account_role();
begin
 select * into r from public.service_requests where id=p_request_id;
 if not found or v_role is null or not ((v_role='provider' and r.provider_id=auth.uid()) or (v_role='user' and r.seeker_id=auth.uid()) or v_role='superadmin') then raise exception 'Booking unavailable'; end if;
 return jsonb_build_object('v3',r.booking_v3,
 'times',coalesce((select jsonb_agg(to_jsonb(t)) from (select * from public.booking_time_proposals where request_id=r.id order by created_at desc limit 30) t),'[]'::jsonb),
 'quotes',coalesce((select jsonb_agg(to_jsonb(q)) from (select * from public.booking_quotes where request_id=r.id order by created_at desc limit 20) q),'[]'::jsonb),
 'cases',coalesce((select jsonb_agg(to_jsonb(c)) from (select * from public.booking_cases where request_id=r.id order by created_at desc limit 30) c),'[]'::jsonb),
 'replacement',(select new_request_id from public.booking_replacements where old_request_id=r.id));
end $$;

create or replace function public.replacement_booking_candidates(p_request_id uuid)
returns table(id uuid,full_name text,category text,city text)
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; category0 text;
begin
 select * into r from public.service_requests where service_requests.id=p_request_id;
 if not found or public.active_account_role() is distinct from 'user' or r.seeker_id<>auth.uid() then raise exception 'Booking unavailable'; end if;
 select d.category into category0 from public.provider_details d where d.provider_id=r.provider_id;
 return query select p.id,p.full_name::text,d.category::text,p.city::text from public.profiles p join public.provider_details d on d.provider_id=p.id
  where p.id<>r.provider_id and p.role='provider' and not coalesce(p.is_banned,false) and d.category=category0 and not exists(select 1 from public.service_requests q where q.seeker_id=r.seeker_id and q.provider_id=p.id and q.status in('pending','accepted'))
 order by coalesce(d.is_online,false) desc,d.average_rating desc nulls last,p.id limit 50;
end $$;

create or replace function public.replace_booking_provider(p_request_id uuid,p_provider_id uuid)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; v_id uuid; v_equipment uuid;
begin
 r:=public.booking_v3_lock(p_request_id);
 if auth.uid()<>r.seeker_id or r.started_at is not null or r.status='completed' or p_provider_id=r.provider_id or p_provider_id is null then raise exception 'Replacement only allowed by customer before work starts'; end if;
 if exists(select 1 from public.booking_replacements where old_request_id=r.id) then raise exception 'Booking already replaced'; end if;
 if not exists(select 1 from public.replacement_booking_candidates(r.id) q where q.id=p_provider_id) then raise exception 'Choose a matching replacement provider'; end if;
 select equipment_id into v_equipment from public.home_equipment_requests where request_id=r.id;
 if r.status in('accepted','pending') then update public.service_requests set status='cancelled',updated_at=now() where id=r.id; end if;
 v_id:=public.request_service(p_provider_id,v_equipment,r.seeker_lat,r.seeker_lng,r.problem_description,null,r.service_address);
 insert into public.booking_replacements(old_request_id,new_request_id) values(r.id,v_id);
 return v_id;
end $$;

-- Expose only checked entry points, not internal helpers.
revoke all on function public.booking_v3_lock(uuid),public.booking_v3_notify(uuid,text,text),public.booking_v3_init(),public.booking_v3_guard(),public.booking_v3_report_guard() from public,anon,authenticated;
revoke all on function public.set_provider_booking_hours(integer,time,time),public.my_booking_calendar(),public.available_booking_slots(uuid,date,integer),public.propose_booking_time(uuid,timestamptz,integer),public.respond_booking_time(uuid,uuid,boolean),public.send_booking_quote(uuid,jsonb,text),public.respond_booking_quote(uuid,uuid,boolean),public.file_booking_case(uuid,text,text),public.resolve_booking_case(uuid,text,text),public.admin_booking_cases(text,integer),public.booking_v3_details(uuid),public.replacement_booking_candidates(uuid),public.replace_booking_provider(uuid,uuid) from public,anon;
grant execute on function public.set_provider_booking_hours(integer,time,time),public.my_booking_calendar(),public.available_booking_slots(uuid,date,integer),public.propose_booking_time(uuid,timestamptz,integer),public.respond_booking_time(uuid,uuid,boolean),public.send_booking_quote(uuid,jsonb,text),public.respond_booking_quote(uuid,uuid,boolean),public.file_booking_case(uuid,text,text),public.resolve_booking_case(uuid,text,text),public.admin_booking_cases(text,integer),public.booking_v3_details(uuid),public.replacement_booking_candidates(uuid),public.replace_booking_provider(uuid,uuid) to authenticated;

commit;
