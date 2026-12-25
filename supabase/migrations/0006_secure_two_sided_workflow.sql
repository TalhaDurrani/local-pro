-- ProLocal: secure customer/provider booking, matching and confirmed service history.
-- Apply after 0001-0005 in staging. All functions have explicit caller checks.
begin;

alter table public.provider_details add column if not exists is_verified boolean not null default false;
alter table public.provider_details add column if not exists location_updated_at timestamptz;
alter table public.service_requests add column if not exists problem_description text;
alter table public.service_requests add column if not exists preferred_at timestamptz;
alter table public.service_requests add column if not exists service_address text;
alter table public.service_requests add column if not exists started_at timestamptz;
alter table public.service_requests add column if not exists updated_at timestamptz not null default now();
alter table public.service_requests drop constraint if exists service_requests_problem_length;
alter table public.service_requests add constraint service_requests_problem_length check (problem_description is null or char_length(problem_description) between 1 and 1000);

create or replace function public.active_account_role()
returns text language sql stable security definer set search_path=public,pg_temp as $$
 select p.role::text from public.profiles p where p.id=auth.uid() and not coalesce(p.is_banned,false)
$$;
revoke all on function public.active_account_role() from public,anon;
grant execute on function public.active_account_role() to authenticated;
create or replace function public.is_superadmin()
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(public.active_account_role()='superadmin',false)
$$;

-- Never trust a client-supplied privileged role. Admins are provisioned by trusted SQL.
create or replace function public.normalize_service_phone(value text)
returns text language sql immutable set search_path=pg_catalog as $$
 select nullif(case when digits ~ '^923[0-9]{9}$' then '0'||substr(digits,3) else digits end,'')
 from (select regexp_replace(coalesce(value,''),'[^0-9]','','g') as digits) q
$$;
-- If historical phone numbers collide, staging migration fails instead of deleting accounts.
create unique index if not exists profiles_unique_normalized_phone
 on public.profiles(public.normalize_service_phone(phone)) where public.normalize_service_phone(phone) is not null;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_role text := case when new.raw_user_meta_data->>'role'='provider' then 'provider' else 'user' end;
 v_name text := coalesce(nullif(btrim(new.raw_user_meta_data->>'full_name'),''),split_part(coalesce(new.email,''),'@',1));
 v_phone text := public.normalize_service_phone(new.raw_user_meta_data->>'phone');
 v_city text := nullif(btrim(new.raw_user_meta_data->>'city'),'');
 v_province text := nullif(btrim(new.raw_user_meta_data->>'province'),'');
 v_district text := nullif(btrim(new.raw_user_meta_data->>'district'),'');
 v_landmark text := nullif(btrim(new.raw_user_meta_data->>'nearest_landmark'),'');
 v_category text := nullif(btrim(new.raw_user_meta_data->>'category'),'');
begin
 if v_phone is null or v_city is null or v_province is null or v_district is null or v_landmark is null then
  raise exception 'Phone and complete location are required';
 end if;
 if v_role='provider' and v_category is null then raise exception 'Service category is required'; end if;
 insert into public.profiles(id,email,full_name,phone,role,city,province,district,nearest_landmark)
 values(new.id,new.email,v_name,v_phone,v_role,v_city,v_province,v_district,v_landmark)
 on conflict(id) do update set email=excluded.email;
 if v_role='provider' then
  insert into public.provider_details(provider_id,category) values(new.id,v_category) on conflict(provider_id) do nothing;
 end if;
 return new;
end $$;

-- Customers can read only their own private profile. Admins may inspect records.
-- Discovery and request contact details now use purpose-limited RPCs, not profile browsing.
drop policy if exists profiles_select_authed on public.profiles;
create policy profiles_select_authed on public.profiles for select to authenticated
 using(id=auth.uid() or public.is_superadmin());
drop policy if exists profiles_insert_self on public.profiles;
drop policy if exists profiles_update_self_or_admin on public.profiles;
create policy profiles_update_self_or_admin on public.profiles for update to authenticated
 using(id=auth.uid() and public.active_account_role() is not null)
 with check(id=auth.uid() and public.active_account_role() is not null);
revoke all on public.profiles from public,anon,authenticated;
grant select on public.profiles to authenticated;
revoke update (role,is_banned,email,subscription_end_date) on public.profiles from anon,authenticated;
grant update(full_name,phone,city,province,district,nearest_landmark) on public.profiles to authenticated;

-- Only self/admin may read raw provider details (particularly exact coordinates).
drop policy if exists pd_select_authed on public.provider_details;
create policy pd_select_authed on public.provider_details for select to authenticated
 using((provider_id=auth.uid() and public.active_account_role()='provider') or public.is_superadmin());
drop policy if exists pd_insert_self on public.provider_details;
drop policy if exists pd_update_self_or_admin on public.provider_details;
create policy pd_update_self_or_admin on public.provider_details for update to authenticated
 using(provider_id=auth.uid() and public.active_account_role()='provider')
 with check(provider_id=auth.uid() and public.active_account_role()='provider');
revoke all on public.provider_details from public,anon,authenticated;
grant select on public.provider_details to authenticated;
grant update(category,is_online) on public.provider_details to authenticated;

-- Restrict request mutation to validated state transitions. Raw REST and realtime
-- rows expose only safe metadata, not coordinates/contact/problem description.
drop policy if exists sr_select_participant on public.service_requests;
create policy sr_select_participant on public.service_requests for select to authenticated
 using(public.active_account_role() is not null and (seeker_id=auth.uid() or provider_id=auth.uid() or public.is_superadmin()));
drop policy if exists sr_insert_seeker on public.service_requests;
drop policy if exists sr_update_participant on public.service_requests;
revoke all on public.service_requests from public,anon,authenticated;
grant select(id,seeker_id,provider_id,status,created_at,started_at,updated_at,preferred_at) on public.service_requests to authenticated;

-- Tighten previously owner-only home rows to active customers. Link rows cannot
-- be forged directly; request_service() creates the link and private booking atomically.
drop policy if exists home_owner_read on public.homes;
create policy home_owner_read on public.homes for select to authenticated using(owner_id=auth.uid() and public.active_account_role()='user');
drop policy if exists home_owner_update on public.homes;
create policy home_owner_update on public.homes for update to authenticated using(owner_id=auth.uid() and public.active_account_role()='user') with check(owner_id=auth.uid() and public.active_account_role()='user');
drop policy if exists equipment_owner_read on public.home_equipment;
create policy equipment_owner_read on public.home_equipment for select to authenticated using(owner_id=auth.uid() and public.active_account_role()='user');
drop policy if exists equipment_owner_insert on public.home_equipment;
create policy equipment_owner_insert on public.home_equipment for insert to authenticated with check(owner_id=auth.uid() and public.active_account_role()='user');
drop policy if exists equipment_owner_update on public.home_equipment;
create policy equipment_owner_update on public.home_equipment for update to authenticated using(owner_id=auth.uid() and public.active_account_role()='user') with check(owner_id=auth.uid() and public.active_account_role()='user');
drop policy if exists link_owner_read on public.home_equipment_requests;
create policy link_owner_read on public.home_equipment_requests for select to authenticated using(owner_id=auth.uid() and public.active_account_role()='user');
drop policy if exists link_owner_insert on public.home_equipment_requests;
revoke insert on public.home_equipment_requests from authenticated;
drop policy if exists service_owner_read on public.home_service_records;
create policy service_owner_read on public.home_service_records for select to authenticated using(owner_id=auth.uid() and public.active_account_role()='user');
drop policy if exists service_owner_insert on public.home_service_records;
create policy service_owner_insert on public.home_service_records for insert to authenticated with check(
 owner_id=auth.uid() and public.active_account_role()='user' and (
 request_id is null or exists(select 1 from public.home_equipment_requests l join public.service_requests r on r.id=l.request_id
 where l.request_id=home_service_records.request_id and l.equipment_id=home_service_records.equipment_id
 and l.owner_id=auth.uid() and r.seeker_id=auth.uid() and r.status='completed')
 ));

create table if not exists public.service_reports(
 request_id uuid primary key references public.service_requests(id) on delete cascade,
 service_date date not null,
 work_description text not null check(char_length(btrim(work_description)) between 1 and 1000),
 cost_pkr numeric(12,2) not null check(cost_pkr between 0 and 9999999999.99),
 warranty_until date,
 next_service_date date,
 state text not null default 'submitted' check(state in ('submitted','revision_requested','confirmed')),
 revision_note text check(char_length(revision_note)<=1000),
 updated_at timestamptz not null default now(),
 confirmed_at timestamptz
);
alter table public.service_reports enable row level security;
revoke all on public.service_reports from public,anon,authenticated;
grant select on public.service_reports to authenticated;
drop policy if exists reports_participant on public.service_reports;
create policy reports_participant on public.service_reports for select to authenticated using(
 public.active_account_role() is not null and exists(select 1 from public.service_requests r where r.id=service_reports.request_id and (r.seeker_id=auth.uid() or r.provider_id=auth.uid()))
);

-- Existing nearby RPC is no longer exposed to callers because it returned phone.
revoke all on function public.nearby_providers(double precision,double precision,text,double precision) from public,anon,authenticated;
revoke all on function public.upsert_provider_location(uuid,double precision,double precision) from public,anon,authenticated;

create or replace function public.set_provider_service_location(p_lat double precision,p_lng double precision)
returns void language plpgsql security definer set search_path=public,extensions,pg_temp as $$
begin
 if public.active_account_role() is distinct from 'provider' then raise exception 'Active provider account required'; end if;
 if p_lat is null or p_lng is null or not(p_lat between -90 and 90 and p_lng between -180 and 180) then raise exception 'Valid GPS location required'; end if;
 perform public.upsert_provider_location(auth.uid(),p_lat,p_lng);
 update public.provider_details set location_updated_at=now() where provider_id=auth.uid();
 if not found then raise exception 'Provider profile not found'; end if;
end $$;

create or replace function public.search_service_providers(
 p_city text default null,p_category text default null,p_query text default null,
 p_lat double precision default null,p_lng double precision default null,
 p_online_only boolean default false,p_verified_only boolean default false,p_sort text default 'recommended'
) returns table(id uuid,full_name text,city text,district text,category text,average_rating numeric,services_delivered integer,
 is_online boolean,is_verified boolean,distance_meters double precision,review_count bigint)
language plpgsql stable security definer set search_path=public,extensions,pg_temp as $$
declare v_gps boolean:=p_lat is not null and p_lng is not null;
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer account required'; end if;
 if (p_lat is null) <> (p_lng is null) or (v_gps and not(p_lat between -90 and 90 and p_lng between -180 and 180)) then raise exception 'Invalid GPS location'; end if;
 if p_sort not in ('recommended','distance','rating') then raise exception 'Unknown sort'; end if;
 return query
 with distances as (
  select n.id,n.distance_meters from public.nearby_providers(coalesce(p_lat,0.0),coalesce(p_lng,0.0),p_category,50.0) n where v_gps and n.distance_meters is not null
 )
 select p.id,p.full_name::text,p.city::text,p.district::text,d.category::text,coalesce(d.average_rating,0)::numeric,
 coalesce(d.services_delivered,0)::integer,(coalesce(d.is_online,false) and not exists(select 1 from public.service_requests busy where busy.provider_id=p.id and busy.status='accepted' and busy.started_at is not null)),d.is_verified,
 case when v_gps then dist.distance_meters else null end,
 (select count(*) from public.reviews rv where rv.provider_id=p.id)
 from public.profiles p join public.provider_details d on d.provider_id=p.id left join distances dist on dist.id=p.id
 where p.role='provider' and not coalesce(p.is_banned,false)
 and (p_city is null or p.city=p_city) and (p_category is null or d.category=p_category)
 and (p_query is null or p.full_name ilike '%'||left(p_query,100)||'%' or d.category ilike '%'||left(p_query,100)||'%')
 and (not p_online_only or (coalesce(d.is_online,false) and not exists(select 1 from public.service_requests busy where busy.provider_id=p.id and busy.status='accepted' and busy.started_at is not null))) and (not p_verified_only or d.is_verified)
 -- GPS mode uses only recently updated locations, within 50km; city mode is explicit fallback.
 and (not v_gps or (dist.distance_meters is not null and d.location_updated_at>=now()-interval '7 days'))
 order by
 case when p_sort='recommended' then d.is_verified end desc nulls last,
 case when p_sort='recommended' then (coalesce(d.is_online,false) and not exists(select 1 from public.service_requests busy where busy.provider_id=p.id and busy.status='accepted' and busy.started_at is not null)) end desc nulls last,
 case when p_sort='distance' or p_sort='recommended' then dist.distance_meters end asc nulls last,
 d.average_rating desc nulls last,coalesce(d.services_delivered,0) desc,p.id
 limit 100;
end $$;

create or replace function public.get_public_provider(p_provider_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_result jsonb;
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer account required'; end if;
 select jsonb_build_object('id',p.id,'full_name',p.full_name,'city',p.city,'category',d.category,'is_online',(coalesce(d.is_online,false) and not exists(select 1 from public.service_requests busy where busy.provider_id=p.id and busy.status='accepted' and busy.started_at is not null)),'is_verified',d.is_verified,'average_rating',coalesce(d.average_rating,0),'services_delivered',coalesce(d.services_delivered,0),'review_count',(select count(*) from public.reviews rv where rv.provider_id=p.id),
 'reviews',coalesce((select jsonb_agg(to_jsonb(q)) from (select rv.rating,rv.comment,rv.created_at from public.reviews rv where rv.provider_id=p.id order by rv.created_at desc limit 10) q),'[]'::jsonb))
 into v_result from public.profiles p join public.provider_details d on d.provider_id=p.id where p.id=p_provider_id and p.role='provider' and not coalesce(p.is_banned,false);
 if v_result is null then raise exception 'Provider unavailable'; end if;
 return v_result;
end $$;

create or replace function public.request_service(
 p_provider_id uuid,p_equipment_id uuid,p_lat double precision,p_lng double precision,
 p_problem_description text,p_preferred_at timestamptz default null,p_service_address text default null
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_request uuid;
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer account required'; end if;
 if p_provider_id=auth.uid() or not exists(select 1 from public.profiles p join public.provider_details d on d.provider_id=p.id where p.id=p_provider_id and p.role='provider' and not coalesce(p.is_banned,false)) then raise exception 'Provider unavailable'; end if;
 if p_equipment_id is not null and not exists(select 1 from public.home_equipment e where e.id=p_equipment_id and e.owner_id=auth.uid() and not e.archived) then raise exception 'Equipment not found'; end if;
 if (p_lat is null) <> (p_lng is null) or (p_lat is not null and not(p_lat between -90 and 90 and p_lng between -180 and 180)) then raise exception 'Invalid GPS location'; end if;
 if p_service_address is not null and char_length(btrim(p_service_address)) not between 5 and 250 then raise exception 'Address must be 5–250 characters'; end if;
 if p_lat is null and p_service_address is null then raise exception 'GPS or a service address is required'; end if;
 if p_problem_description is null or char_length(btrim(p_problem_description)) not between 1 and 1000 then raise exception 'Describe the service needed (1–1000 characters)'; end if;
 if p_preferred_at is not null and p_preferred_at<now() then raise exception 'Preferred time must be in the future'; end if;
 insert into public.service_requests(seeker_id,provider_id,status,seeker_lat,seeker_lng,problem_description,preferred_at,service_address)
 values(auth.uid(),p_provider_id,'pending',p_lat,p_lng,btrim(p_problem_description),p_preferred_at,btrim(p_service_address)) returning id into v_request;
 if p_equipment_id is not null then
  insert into public.home_equipment_requests(request_id,equipment_id,owner_id) values(v_request,p_equipment_id,auth.uid());
 end if;
 return v_request;
end $$;

-- Preserve V1 function interface, but use the new validated request pathway.
create or replace function public.book_home_equipment(p_equipment_id uuid,p_provider_id uuid,p_lat double precision,p_lng double precision)
returns uuid language sql security definer set search_path=public,pg_temp as $$
 select public.request_service(p_provider_id,p_equipment_id,p_lat,p_lng,'Equipment maintenance',null,null)
$$;

-- Time and cost of requested/accepted/completed jobs are displayed consistently.
-- Contact and precise customer coordinates are released only after acceptance;
-- provider gets just the chosen equipment's name/category/model, never inventory.
create or replace function public.my_service_requests()
returns table(id uuid,seeker_id uuid,provider_id uuid,status text,seeker_lat double precision,seeker_lng double precision,
 created_at timestamptz,started_at timestamptz,updated_at timestamptz,preferred_at timestamptz,problem_description text,service_address text,
 seeker jsonb,provider jsonb,equipment jsonb,report jsonb,reviewed boolean)
language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if public.active_account_role() not in ('user','provider') or public.active_account_role() is null then raise exception 'Active account required'; end if;
 return query
 select r.id,r.seeker_id,r.provider_id,r.status::text,
 case when r.seeker_id=auth.uid() or (r.provider_id=auth.uid() and r.status='accepted') then r.seeker_lat::double precision end,
 case when r.seeker_id=auth.uid() or (r.provider_id=auth.uid() and r.status='accepted') then r.seeker_lng::double precision end,
 r.created_at::timestamptz,r.started_at,r.updated_at,r.preferred_at,r.problem_description,
 case when r.seeker_id=auth.uid() or (r.provider_id=auth.uid() and r.status='accepted') then r.service_address end,
 jsonb_build_object('id',s.id,'full_name',s.full_name,'phone',case when r.seeker_id=auth.uid() or r.status in ('accepted','completed') then s.phone else null end),
 jsonb_build_object('id',p.id,'full_name',p.full_name,'phone',case when r.provider_id=auth.uid() or r.status in ('accepted','completed') then p.phone else null end),
 case when e.id is not null then jsonb_build_object('id',case when r.seeker_id=auth.uid() then e.id else null end,'name',e.name,'category',e.category,'brand_model',e.brand_model) end,
 case when sr.request_id is not null then to_jsonb(sr) end,
 exists(select 1 from public.reviews rv where rv.request_id=r.id and rv.user_id=r.seeker_id)
 from public.service_requests r join public.profiles s on s.id=r.seeker_id join public.profiles p on p.id=r.provider_id
 left join public.home_equipment_requests l on l.request_id=r.id left join public.home_equipment e on e.id=l.equipment_id
 left join public.service_reports sr on sr.request_id=r.id
 where r.seeker_id=auth.uid() or r.provider_id=auth.uid()
 order by r.created_at desc;
end $$;

-- Replace existing change notifications so cancellation from either side is clear.
create or replace function public.notify_on_service_request()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_target uuid; v_kind text; v_title text; v_body text;
begin
 if tg_op='INSERT' then v_target:=new.provider_id;v_kind:='request';v_title:='New service request';v_body:='A customer requested your service.';
 elsif new.status is distinct from old.status then
  v_kind:='request_update';v_target:=new.seeker_id;
  if new.status='accepted' then v_title:='Request accepted';v_body:='Your provider accepted the job.';
  elsif new.status='declined' then v_title:='Request declined';v_body:='The provider cannot take this job.';
  elsif new.status='completed' then v_title:='Service confirmed';v_body:='Your booking is complete. You can leave a review.';
  elsif new.status='cancelled' then v_target:=case when auth.uid()=new.provider_id then new.seeker_id else new.provider_id end;v_title:='Booking cancelled';v_body:='The booking was cancelled.';
  end if;
 end if;
 if v_title is not null then insert into public.notifications(user_id,kind,title,body,ref_id) values(v_target,v_kind,v_title,v_body,new.id); end if;
 return new;
end $$;

create or replace function public.change_service_request(p_request_id uuid,p_action text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; v_role text:=public.active_account_role();
begin
 if v_role is null then raise exception 'Active account required'; end if;
 select * into r from public.service_requests q where q.id=p_request_id for update;
 if not found or auth.uid() not in(r.provider_id,r.seeker_id) then raise exception 'Request not found'; end if;
 if p_action in('accept','decline') and v_role='provider' and r.provider_id=auth.uid() and r.status='pending' then
  update public.service_requests set status=case when p_action='accept' then 'accepted' else 'declined' end,updated_at=now() where id=r.id;
 elsif p_action='start' and v_role='provider' and r.provider_id=auth.uid() and r.status='accepted' and r.started_at is null then
  update public.service_requests set started_at=now(),updated_at=now() where id=r.id;
  insert into public.notifications(user_id,kind,title,body,ref_id) values(r.seeker_id,'request_update','Job started','Your provider has marked the job as in progress.',r.id);
 elsif p_action='cancel' and ((v_role='user' and r.seeker_id=auth.uid()) or (v_role='provider' and r.provider_id=auth.uid())) and r.status in('pending','accepted') and r.started_at is null and not exists(select 1 from public.service_reports f where f.request_id=r.id) then
  update public.service_requests set status='cancelled',updated_at=now() where id=r.id;
 else raise exception 'This action is not allowed in the current state';
 end if;
end $$;

create or replace function public.submit_service_report(
 p_request_id uuid,p_service_date date,p_work_description text,p_cost_pkr numeric,p_warranty_until date,p_next_service_date date
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; v_report_state text;
begin
 if public.active_account_role() is distinct from 'provider' then raise exception 'Active provider account required'; end if;
 select * into r from public.service_requests q where q.id=p_request_id for update;
 if not found or r.provider_id<>auth.uid() or r.status<>'accepted' or r.started_at is null then raise exception 'Start the accepted job before submitting a report'; end if;
 if p_service_date is null or p_service_date>(now() at time zone 'Asia/Karachi')::date or p_work_description is null or char_length(btrim(p_work_description)) not between 1 and 1000 or p_cost_pkr is null or not(p_cost_pkr between 0 and 9999999999.99) then raise exception 'Valid service date, work details and cost required'; end if;
 if (p_warranty_until is not null and p_warranty_until<p_service_date) or (p_next_service_date is not null and p_next_service_date<p_service_date) then raise exception 'Warranty/maintenance date cannot precede service'; end if;
 select state into v_report_state from public.service_reports where request_id=r.id;
 if found and v_report_state<>'revision_requested' then raise exception 'Report already submitted or confirmed'; end if;
 insert into public.service_reports(request_id,service_date,work_description,cost_pkr,warranty_until,next_service_date,state,revision_note,updated_at)
 values(r.id,p_service_date,btrim(p_work_description),p_cost_pkr,p_warranty_until,p_next_service_date,'submitted',null,now())
 on conflict(request_id) do update set service_date=excluded.service_date,work_description=excluded.work_description,cost_pkr=excluded.cost_pkr,warranty_until=excluded.warranty_until,next_service_date=excluded.next_service_date,state='submitted',revision_note=null,updated_at=now();
 update public.service_requests set updated_at=now() where id=r.id;
 insert into public.notifications(user_id,kind,title,body,ref_id) values(r.seeker_id,'request_update','Service report ready','Review the work, charges and maintenance recommendation.',r.id);
end $$;

create or replace function public.request_report_revision(p_request_id uuid,p_reason text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype;
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer account required'; end if;
 select * into r from public.service_requests q where q.id=p_request_id for update;
 if not found or r.seeker_id<>auth.uid() or r.status<>'accepted' then raise exception 'Request unavailable'; end if;
 if p_reason is null or char_length(btrim(p_reason)) not between 1 and 1000 then raise exception 'Correction details required'; end if;
 update public.service_reports set state='revision_requested',revision_note=btrim(p_reason),updated_at=now() where request_id=r.id and state='submitted';
 if not found then raise exception 'No pending report to revise'; end if;
 update public.service_requests set updated_at=now() where id=r.id;
 insert into public.notifications(user_id,kind,title,body,ref_id) values(r.provider_id,'request_update','Report correction requested','The customer requested a correction to your service report.',r.id);
end $$;

create or replace function public.confirm_service_report(p_request_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.service_requests%rowtype; f public.service_reports%rowtype; v_equipment uuid;
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer account required'; end if;
 select * into r from public.service_requests q where q.id=p_request_id for update;
 if not found or r.seeker_id<>auth.uid() then raise exception 'Request not found'; end if;
 select * into f from public.service_reports sr where sr.request_id=r.id for update;
 if not found then raise exception 'Service report not submitted'; end if;
 if r.status='completed' and f.state='confirmed' then return; end if;
 if r.status<>'accepted' or f.state<>'submitted' then raise exception 'Report is not ready for confirmation'; end if;
 select l.equipment_id into v_equipment from public.home_equipment_requests l where l.request_id=r.id and l.owner_id=auth.uid();
 if v_equipment is not null then
  insert into public.home_service_records(equipment_id,owner_id,request_id,service_date,description,cost_pkr,warranty_until)
  values(v_equipment,auth.uid(),r.id,f.service_date,f.work_description,f.cost_pkr,f.warranty_until);
  update public.home_equipment set next_service_date=f.next_service_date where id=v_equipment and owner_id=auth.uid();
 end if;
 update public.service_reports set state='confirmed',confirmed_at=now(),updated_at=now() where request_id=r.id;
 update public.service_requests set status='completed',updated_at=now() where id=r.id;
 insert into public.notifications(user_id,kind,title,body,ref_id) values(r.provider_id,'request_update','Job confirmed','Customer confirmed the service report.',r.id);
end $$;

-- One review per completed booking. Existing duplicate reviews must be resolved
-- by the owner before staging migration; no historical records are silently deleted.
create unique index if not exists reviews_one_per_request on public.reviews(request_id) where request_id is not null;
alter table public.reviews drop constraint if exists reviews_rating_valid_range;
alter table public.reviews add constraint reviews_rating_valid_range check(rating is not null and rating between 1 and 5);
drop policy if exists reviews_select_all on public.reviews;
create policy reviews_select_all on public.reviews for select to authenticated using(public.active_account_role() is not null and (provider_id=auth.uid() or user_id=auth.uid() or public.is_superadmin()));
drop policy if exists reviews_insert_seeker on public.reviews;
create policy reviews_insert_seeker on public.reviews for insert to authenticated with check(
 public.active_account_role()='user' and reviews.user_id=auth.uid() and exists(select 1 from public.service_requests r where r.id=reviews.request_id and r.seeker_id=auth.uid() and r.provider_id=reviews.provider_id and r.status='completed')
);
drop policy if exists reviews_update_author on public.reviews;
create policy reviews_update_author on public.reviews for update to authenticated using(user_id=auth.uid() and public.active_account_role()='user') with check(user_id=auth.uid() and public.active_account_role()='user');
revoke all on public.reviews from public,anon,authenticated;
grant select on public.reviews to authenticated;
grant insert(request_id,provider_id,user_id,rating,comment) on public.reviews to authenticated;
grant update(rating,comment) on public.reviews to authenticated;

-- Private notifications: read only own; only read_at can be changed.
drop policy if exists notif_select_self on public.notifications;
create policy notif_select_self on public.notifications for select to authenticated using(user_id=auth.uid() and public.active_account_role() is not null);
drop policy if exists notif_update_self on public.notifications;
create policy notif_update_self on public.notifications for update to authenticated using(user_id=auth.uid() and public.active_account_role() is not null) with check(user_id=auth.uid() and public.active_account_role() is not null);
revoke all on public.notifications from public,anon,authenticated;
grant select on public.notifications to authenticated;
grant update(read_at) on public.notifications to authenticated;
drop policy if exists tx_select_participant on public.transactions;
create policy tx_select_participant on public.transactions for select to authenticated using(public.active_account_role() is not null and (sender_id=auth.uid() or receiver_id=auth.uid() or public.is_superadmin()));
drop policy if exists settings_select_all on public.system_settings;
create policy settings_select_all on public.system_settings for select to authenticated using(public.active_account_role() is not null);
drop policy if exists audit_insert_authed on public.audit_log;
create policy audit_insert_authed on public.audit_log for insert to authenticated with check(actor_id=auth.uid() and public.is_superadmin());

-- Only an active administrator can set verification; write the audit in the same transaction.
create or replace function public.set_provider_verification(p_provider_id uuid,p_verified boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.is_superadmin() or p_verified is null then raise exception 'Administrator required'; end if;
 if not exists(select 1 from public.profiles p where p.id=p_provider_id and p.role='provider' and not coalesce(p.is_banned,false)) then raise exception 'Active provider required'; end if;
 update public.provider_details set is_verified=p_verified where provider_id=p_provider_id;
 if not found then raise exception 'Provider profile not found'; end if;
 insert into public.audit_log(actor_id,action,target_type,target_id,payload) values(auth.uid(),case when p_verified then 'provider.verify' else 'provider.unverify' end,'user',p_provider_id,jsonb_build_object('is_verified',p_verified));
end $$;
revoke all on function public.set_provider_verification(uuid,boolean) from public,anon;
grant execute on function public.set_provider_verification(uuid,boolean) to authenticated;

create or replace function public.record_home_service(
 p_equipment_id uuid,p_request_id uuid,p_service_date date,p_description text,p_cost_pkr numeric,p_warranty_until date,p_next_service_date date
) returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_record uuid;
begin
 if public.active_account_role() is distinct from 'user' or not exists(select 1 from public.home_equipment e where e.id=p_equipment_id and e.owner_id=auth.uid() and not e.archived) then raise exception 'Equipment not found'; end if;
 if p_service_date is null or p_service_date>(now() at time zone 'Asia/Karachi')::date or (p_next_service_date is not null and p_next_service_date<p_service_date) or (p_warranty_until is not null and p_warranty_until<p_service_date) then raise exception 'Invalid service dates'; end if;
 insert into public.home_service_records(equipment_id,owner_id,request_id,service_date,description,cost_pkr,warranty_until) values(p_equipment_id,auth.uid(),p_request_id,p_service_date,btrim(p_description),p_cost_pkr,p_warranty_until) returning id into v_record;
 update public.home_equipment set next_service_date=p_next_service_date where id=p_equipment_id and owner_id=auth.uid();
 return v_record;
end $$;
revoke all on function public.record_home_service(uuid,uuid,date,text,numeric,date,date) from public,anon;
grant execute on function public.record_home_service(uuid,uuid,date,text,numeric,date,date) to authenticated;

-- Definer routines must never receive the default PUBLIC execute grant.
revoke all on function public.set_provider_service_location(double precision,double precision),
 public.search_service_providers(text,text,text,double precision,double precision,boolean,boolean,text),
 public.get_public_provider(uuid),public.request_service(uuid,uuid,double precision,double precision,text,timestamptz,text),
 public.book_home_equipment(uuid,uuid,double precision,double precision),
 public.my_service_requests(),public.change_service_request(uuid,text),
 public.submit_service_report(uuid,date,text,numeric,date,date),public.request_report_revision(uuid,text),public.confirm_service_report(uuid)
 from public,anon;
grant execute on function public.set_provider_service_location(double precision,double precision),
 public.search_service_providers(text,text,text,double precision,double precision,boolean,boolean,text),
 public.get_public_provider(uuid),public.request_service(uuid,uuid,double precision,double precision,text,timestamptz,text),
 public.book_home_equipment(uuid,uuid,double precision,double precision),public.my_service_requests(),public.change_service_request(uuid,text),
 public.submit_service_report(uuid,date,text,numeric,date,date),public.request_report_revision(uuid,text),public.confirm_service_report(uuid)
 to authenticated;

commit;
