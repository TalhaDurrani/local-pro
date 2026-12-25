-- Digital Home Manager v1. Apply after 0001-0004. Customer-owned data only.
-- No existing production rows are modified by this migration.
begin;

create table if not exists public.homes (
  owner_id uuid primary key references public.profiles(id) on delete cascade default auth.uid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);

create table if not exists public.home_equipment (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.homes(owner_id) on delete cascade default auth.uid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  category text not null check (category in ('AC','Electrical','UPS / Solar','Plumbing','Appliance','Other')),
  brand_model text check (char_length(brand_model) <= 150),
  purchase_date date,
  warranty_until date,
  next_service_date date,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique(id, owner_id)
);

create table if not exists public.home_equipment_requests (
  request_id uuid primary key references public.service_requests(id) on delete cascade,
  equipment_id uuid not null,
  owner_id uuid not null default auth.uid(),
  foreign key (equipment_id, owner_id) references public.home_equipment(id, owner_id) on delete cascade,
  unique (request_id, equipment_id, owner_id)
);

create table if not exists public.home_service_records (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null,
  owner_id uuid not null default auth.uid(),
  request_id uuid unique references public.home_equipment_requests(request_id) on delete set null,
  service_date date not null,
  description text not null check (char_length(btrim(description)) between 1 and 1000),
  cost_pkr numeric(12,2) not null check (cost_pkr >= 0),
  warranty_until date,
  created_at timestamptz not null default now(),
  foreign key (equipment_id, owner_id) references public.home_equipment(id, owner_id) on delete cascade
);

create index if not exists home_equipment_owner_idx on public.home_equipment(owner_id);
create index if not exists home_records_owner_date_idx on public.home_service_records(owner_id, service_date desc);
create index if not exists home_links_owner_idx on public.home_equipment_requests(owner_id, equipment_id);

-- New tables do not rely on the broader profile/superadmin read policies.
-- The owner alone can access a household's maintenance data.
alter table public.homes enable row level security;
alter table public.home_equipment enable row level security;
alter table public.home_equipment_requests enable row level security;
alter table public.home_service_records enable row level security;

revoke all on public.homes, public.home_equipment, public.home_equipment_requests, public.home_service_records from public, anon, authenticated;
grant select, insert on public.homes, public.home_equipment, public.home_equipment_requests, public.home_service_records to authenticated;
grant update(name) on public.homes to authenticated;
grant update(name, category, brand_model, purchase_date, warranty_until, next_service_date, archived) on public.home_equipment to authenticated;

drop policy if exists home_owner_read on public.homes;
create policy home_owner_read on public.homes for select to authenticated using (owner_id = auth.uid());
drop policy if exists home_owner_insert on public.homes;
create policy home_owner_insert on public.homes for insert to authenticated
  with check (owner_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'user' and not coalesce(p.is_banned,false)));
drop policy if exists home_owner_update on public.homes;
create policy home_owner_update on public.homes for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists equipment_owner_read on public.home_equipment;
create policy equipment_owner_read on public.home_equipment for select to authenticated using (owner_id = auth.uid());
drop policy if exists equipment_owner_insert on public.home_equipment;
create policy equipment_owner_insert on public.home_equipment for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists equipment_owner_update on public.home_equipment;
create policy equipment_owner_update on public.home_equipment for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists link_owner_read on public.home_equipment_requests;
create policy link_owner_read on public.home_equipment_requests for select to authenticated using (owner_id = auth.uid());
drop policy if exists link_owner_insert on public.home_equipment_requests;
create policy link_owner_insert on public.home_equipment_requests for insert to authenticated
  with check (owner_id = auth.uid()
    and exists (select 1 from public.service_requests r where r.id = home_equipment_requests.request_id and r.seeker_id = auth.uid()));

drop policy if exists service_owner_read on public.home_service_records;
create policy service_owner_read on public.home_service_records for select to authenticated using (owner_id = auth.uid());
drop policy if exists service_owner_insert on public.home_service_records;
create policy service_owner_insert on public.home_service_records for insert to authenticated
  with check (owner_id = auth.uid() and (
    request_id is null or exists (
      select 1 from public.home_equipment_requests l join public.service_requests r on r.id = l.request_id
       where l.request_id = home_service_records.request_id and l.equipment_id = home_service_records.equipment_id
         and l.owner_id = auth.uid() and r.seeker_id = auth.uid() and r.status = 'completed'
    )
  ));

-- Create a normal pending service request and privately link it to an asset
-- atomically. Providers receive the normal request; no home data is exposed.
create or replace function public.book_home_equipment(
  p_equipment_id uuid, p_provider_id uuid, p_lat double precision, p_lng double precision
) returns uuid language plpgsql security invoker set search_path = public as $$
declare v_request uuid;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role = 'user' and not coalesce(p.is_banned,false)
  ) then raise exception 'A customer account is required'; end if;
  if not exists (select 1 from public.home_equipment e where e.id = p_equipment_id and e.owner_id = auth.uid() and not e.archived)
    then raise exception 'Equipment not found'; end if;
  if p_provider_id = auth.uid() or not exists (
    select 1 from public.profiles p join public.provider_details d on d.provider_id = p.id
     where p.id = p_provider_id and p.role = 'provider' and not coalesce(p.is_banned,false)
  ) then raise exception 'Provider is unavailable'; end if;
  if p_lat is null or p_lng is null or not (p_lat between -90 and 90 and p_lng between -180 and 180)
    then raise exception 'Valid service location required'; end if;
  insert into public.service_requests(seeker_id, provider_id, status, seeker_lat, seeker_lng)
    values (auth.uid(), p_provider_id, 'pending', p_lat, p_lng) returning id into v_request;
  insert into public.home_equipment_requests(request_id, equipment_id, owner_id)
    values (v_request, p_equipment_id, auth.uid());
  return v_request;
end $$;
revoke all on function public.book_home_equipment(uuid,uuid,double precision,double precision) from public,anon;
grant execute on function public.book_home_equipment(uuid,uuid,double precision,double precision) to authenticated;

-- Service history and its optional next due date update together.
create or replace function public.record_home_service(
  p_equipment_id uuid, p_request_id uuid, p_service_date date, p_description text,
  p_cost_pkr numeric, p_warranty_until date, p_next_service_date date
) returns uuid language plpgsql security invoker set search_path = public as $$
declare v_record uuid;
begin
  if auth.uid() is null or not exists (
    select 1 from public.home_equipment e where e.id = p_equipment_id and e.owner_id = auth.uid() and not e.archived
  ) then raise exception 'Equipment not found'; end if;
  if p_service_date > current_date or (p_next_service_date is not null and p_next_service_date < p_service_date)
    then raise exception 'Invalid service dates'; end if;
  insert into public.home_service_records(equipment_id, owner_id, request_id, service_date, description, cost_pkr, warranty_until)
    values (p_equipment_id, auth.uid(), p_request_id, p_service_date, btrim(p_description), p_cost_pkr, p_warranty_until)
    returning id into v_record;
  update public.home_equipment set next_service_date = p_next_service_date
    where id = p_equipment_id and owner_id = auth.uid();
  return v_record;
end $$;
revoke all on function public.record_home_service(uuid,uuid,date,text,numeric,date,date) from public,anon;
grant execute on function public.record_home_service(uuid,uuid,date,text,numeric,date,date) to authenticated;

commit;
