-- Provider multi-skill and service area upgrade for ProLocal.
-- Apply after 0006 (authorization hardening). No existing provider row is deleted.
begin;

create or replace function public.provider_skill_supported(p_skill text)
returns boolean language sql immutable set search_path=pg_catalog as $$
 select coalesce(p_skill=any(array[
   'Electrician','Plumber','AC Technician','Carpenter','Painter','Cleaner','Mechanic',
   'Appliance Technician','UPS / Solar Technician','Mason','Welder','Gardener',
   'Pest Control','Home Maintenance','Other'
 ]::text[]),false);
$$;

create or replace function public.provider_secondary_skills_valid(p_skills text[])
returns boolean language sql immutable set search_path=public,pg_catalog as $$
 select coalesce(cardinality(p_skills)<=14 and not exists(
   select 1 from unnest(p_skills) s(skill) where not public.provider_skill_supported(s.skill)
 ) and cardinality(p_skills)=(select count(distinct s.skill) from unnest(p_skills) s(skill)),false);
$$;

alter table public.provider_details
 add column if not exists secondary_skills text[] not null default '{}',
 add column if not exists service_radius_km integer not null default 50;
alter table public.provider_details drop constraint if exists provider_details_secondary_skills_valid;
alter table public.provider_details add constraint provider_details_secondary_skills_valid
 check(public.provider_secondary_skills_valid(secondary_skills));
alter table public.provider_details drop constraint if exists provider_details_service_radius_valid;
alter table public.provider_details add constraint provider_details_service_radius_valid
 check(service_radius_km between 5 and 50);

-- Enforce catalog values on new providers and actual primary-skill changes.
-- Legacy category text remains readable until its provider deliberately corrects it.
create or replace function public.enforce_provider_primary_skill()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if tg_op='UPDATE' then
   if new.category is not distinct from old.category then return new; end if;
 end if;
 if not public.provider_skill_supported(new.category::text) then
   raise exception 'Select a supported service category';
 end if;
 return new;
end $$;
drop trigger if exists trg_enforce_provider_primary_skill on public.provider_details;
create trigger trg_enforce_provider_primary_skill before insert or update of category
 on public.provider_details for each row execute function public.enforce_provider_primary_skill();

create index if not exists provider_secondary_skills_idx on public.provider_details using gin (secondary_skills);

-- Existing direct legacy category and online updates remain protected by 0006 RLS.
-- New fields have no authenticated direct UPDATE grant; only this self-only RPC.
revoke update(secondary_skills,service_radius_km) on public.provider_details from anon,authenticated;
grant select(secondary_skills,service_radius_km) on public.provider_details to authenticated;
create or replace function public.set_provider_service_options(p_primary text,p_secondary text[],p_radius_km integer)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if public.active_account_role() is distinct from 'provider' then raise exception 'Active provider account required'; end if;
 if not public.provider_skill_supported(p_primary) or not public.provider_secondary_skills_valid(p_secondary)
    or p_primary=any(p_secondary) then
   raise exception 'Select valid, distinct service skills';
 end if;
 if p_radius_km is null or p_radius_km not between 5 and 50 then
   raise exception 'Travel radius must be between 5 and 50 km';
 end if;
 update public.provider_details set category=p_primary,secondary_skills=p_secondary,service_radius_km=p_radius_km
  where provider_id=auth.uid();
 if not found then raise exception 'Provider profile not found'; end if;
end $$;
revoke all on function public.set_provider_service_options(text,text[],integer) from public,anon;
grant execute on function public.set_provider_service_options(text,text[],integer) to authenticated;

-- Store an approximate provider service center, not a live precise home position.
-- Customer booking addresses remain unaffected.
create or replace function public.set_provider_service_location(p_lat double precision,p_lng double precision)
returns void language plpgsql security definer set search_path=public,extensions,pg_temp as $$
begin
 if public.active_account_role() is distinct from 'provider' then raise exception 'Active provider account required'; end if;
 if p_lat is null or p_lng is null or not(p_lat between -90 and 90 and p_lng between -180 and 180) then raise exception 'Valid GPS location required'; end if;
 perform public.upsert_provider_location(auth.uid(),round(p_lat::numeric,2)::double precision,round(p_lng::numeric,2)::double precision);
 update public.provider_details set location_updated_at=now() where provider_id=auth.uid();
 if not found then raise exception 'Provider profile not found'; end if;
end $$;

-- Hide from GPS matching without deleting a provider profile; city remains usable.
-- The old approximate center is retained privately and never returned to a customer.
create or replace function public.hide_provider_service_location()
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if public.active_account_role() is distinct from 'provider' then raise exception 'Active provider account required'; end if;
 update public.provider_details set location_updated_at=null where provider_id=auth.uid();
 if not found then raise exception 'Provider profile not found'; end if;
end $$;
revoke all on function public.hide_provider_service_location() from public,anon;
grant execute on function public.hide_provider_service_location() to authenticated;

-- Same input/output signature as 0006. Return only coarse distances and display
-- the matched skill when filtering, preserving backward-compatible clients.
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
  select n.id,n.distance_meters from public.nearby_providers(
    coalesce(round(p_lat::numeric,2),0)::double precision,
    coalesce(round(p_lng::numeric,2),0)::double precision,
    null,50.0) n where v_gps and n.distance_meters is not null
 )
 select p.id,p.full_name::text,p.city::text,p.district::text,
 case when p_category is not null then p_category else d.category::text end,
 coalesce(d.average_rating,0)::numeric,coalesce(d.services_delivered,0)::integer,
 (coalesce(d.is_online,false) and not exists(select 1 from public.service_requests busy where busy.provider_id=p.id and busy.status='accepted' and busy.started_at is not null)),d.is_verified,
 case when v_gps then greatest(1000.0,ceil(dist.distance_meters/1000.0)*1000.0)::double precision else null end,
 (select count(*) from public.reviews rv where rv.provider_id=p.id)
 from public.profiles p join public.provider_details d on d.provider_id=p.id left join distances dist on dist.id=p.id
 where p.role='provider' and not coalesce(p.is_banned,false)
 and (p_city is null or lower(btrim(p.city::text))=lower(btrim(p_city)))
 and (p_category is null or d.category::text=p_category or d.secondary_skills @> array[p_category])
 and (p_query is null or p.full_name ilike '%'||left(p_query,100)||'%' or d.category ilike '%'||left(p_query,100)||'%'
      or exists(select 1 from unnest(d.secondary_skills) s(skill) where s.skill ilike '%'||left(p_query,100)||'%'))
 and (not coalesce(p_online_only,false) or (coalesce(d.is_online,false) and not exists(select 1 from public.service_requests busy where busy.provider_id=p.id and busy.status='accepted' and busy.started_at is not null)))
 and (not coalesce(p_verified_only,false) or d.is_verified)
 -- GPS matches must be within both the platform's maximum and a provider's
 -- declared travel radius, with a recent location. No distance in city mode.
 and (not v_gps or (dist.distance_meters is not null and dist.distance_meters<=d.service_radius_km*1000
       and d.location_updated_at>=now()-interval '7 days'))
 order by
 case when p_sort='recommended' then d.is_verified end desc nulls last,
 case when p_sort='recommended' then (coalesce(d.is_online,false) and not exists(select 1 from public.service_requests busy where busy.provider_id=p.id and busy.status='accepted' and busy.started_at is not null)) end desc nulls last,
 case when v_gps and (p_sort='distance' or p_sort='recommended') then ceil(dist.distance_meters/1000.0) end asc nulls last,
 d.average_rating desc nulls last,coalesce(d.services_delivered,0) desc,p.id
 limit 100;
end $$;

-- Public provider detail contains self-declared skills and radius, no private
-- coordinates, phone, or address. Existing clients can ignore added JSON keys.
create or replace function public.get_public_provider(p_provider_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_result jsonb;
begin
 if public.active_account_role() is distinct from 'user' then raise exception 'Active customer account required'; end if;
 select jsonb_build_object('id',p.id,'full_name',p.full_name,'city',p.city,'category',d.category,
 'skills',array_prepend(d.category::text,array_remove(d.secondary_skills,d.category::text)),
 'service_radius_km',d.service_radius_km,
 'is_online',(coalesce(d.is_online,false) and not exists(select 1 from public.service_requests busy where busy.provider_id=p.id and busy.status='accepted' and busy.started_at is not null)),
 'is_verified',d.is_verified,'average_rating',coalesce(d.average_rating,0),'services_delivered',coalesce(d.services_delivered,0),'review_count',(select count(*) from public.reviews rv where rv.provider_id=p.id),
 'reviews',coalesce((select jsonb_agg(to_jsonb(q)) from (select rv.rating,rv.comment,rv.created_at from public.reviews rv where rv.provider_id=p.id order by rv.created_at desc limit 10) q),'[]'::jsonb))
 into v_result from public.profiles p join public.provider_details d on d.provider_id=p.id where p.id=p_provider_id and p.role='provider' and not coalesce(p.is_banned,false);
 if v_result is null then raise exception 'Provider unavailable'; end if;
 return v_result;
end $$;
revoke all on function public.set_provider_service_location(double precision,double precision),
 public.search_service_providers(text,text,text,double precision,double precision,boolean,boolean,text),
 public.get_public_provider(uuid) from public,anon;
grant execute on function public.set_provider_service_location(double precision,double precision),
 public.search_service_providers(text,text,text,double precision,double precision,boolean,boolean,text),
 public.get_public_provider(uuid) to authenticated;

commit;
