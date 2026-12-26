import {PGlite} from "@electric-sql/pglite";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {setupRequestMediaFixture} from "./request-media-db.mjs";
export async function makeDatabase({v3=false,hardening=true}={}){
const db = new PGlite();
const A="11111111-1111-4111-8111-111111111111", B="22222222-2222-4222-8222-222222222222", P="33333333-3333-4333-8333-333333333333", Q="44444444-4444-4444-8444-444444444444", M="55555555-5555-4555-8555-555555555555", C="66666666-6666-4666-8666-666666666666";

await db.exec(`
create role authenticated; create role anon; create role service_role bypassrls; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to authenticated,anon; grant execute on function auth.uid() to authenticated,anon;
create table auth.users (id uuid primary key,email text,raw_user_meta_data jsonb);
create table public.profiles(id uuid primary key,email text,full_name text,phone text,role text,city text,province text,district text,nearest_landmark text,is_banned boolean default false, subscription_end_date date,created_at timestamptz default now());
create table public.provider_details(provider_id uuid primary key references profiles(id),category text,average_rating numeric default 0,services_delivered integer default 0,is_online boolean default false,loc_lat double precision,loc_lng double precision);
create table public.service_requests(id uuid primary key default gen_random_uuid(),seeker_id uuid not null references profiles(id),provider_id uuid not null references profiles(id),status text not null default 'pending' check(status in('pending','accepted','declined','completed','cancelled')),seeker_lat double precision,seeker_lng double precision, created_at timestamptz default now());
create unique index service_requests_active_unique on service_requests(seeker_id,provider_id) where status in('pending','accepted');
create table public.reviews(id uuid primary key default gen_random_uuid(),request_id uuid,provider_id uuid,user_id uuid,rating integer,comment text,created_at timestamptz default now());
create table public.transactions(id uuid primary key default gen_random_uuid(),sender_id uuid,receiver_id uuid,amount numeric,transaction_type text,status text,created_at timestamptz default now(),request_id uuid);
create table public.system_settings(id uuid primary key default gen_random_uuid());
create table public.audit_log(id uuid primary key default gen_random_uuid(),actor_id uuid,action text,target_type text,target_id uuid,payload jsonb,created_at timestamptz default now());
grant all on all tables in schema public to authenticated;
-- Geometry adapter in the isolated fixture only. Production uses existing actual PostGIS functions.
create function public.upsert_provider_location(p_provider_id uuid,p_lat double precision,p_lng double precision)
returns void language sql as $$ update provider_details set loc_lat=p_lat,loc_lng=p_lng where provider_id=p_provider_id $$;
create function public.nearby_providers(p_lat double precision,p_lng double precision,p_category text,p_radius_km double precision)
returns table(id uuid,distance_meters double precision) language sql stable as $$
select p.provider_id, sqrt((loc_lat-p_lat)^2+(loc_lng-p_lng)^2)*111000 from provider_details p
where (p_category is null or p.category=p_category) and (loc_lat is null or sqrt((loc_lat-p_lat)^2+(loc_lng-p_lng)^2)*111 <= p_radius_km)
$$;
insert into profiles(id,email,full_name,phone,role,city,province,district,nearest_landmark) values
('${A}','a@test.local','Mounas','03000000001','user','Sheikhupura','Punjab','Sheikhupura','A'),
('${B}','b@test.local','Other','03000000002','user','Sheikhupura','Punjab','Sheikhupura','B'),
('${P}','p@test.local','Ali','03000000003','provider','Sheikhupura','Punjab','Sheikhupura','P'),
('${Q}','q@test.local','Hassan','03000000004','provider','Sheikhupura','Punjab','Sheikhupura','Q'),
('${M}','m@test.local','Admin','03000000005','superadmin','Lahore','Punjab','Lahore','M');
insert into provider_details(provider_id,category,is_online,loc_lat,loc_lng) values ('${P}','Plumber',true,null,null),('${Q}','Plumber',false,31.71,74.21);
`);
// Use real review/completion/notification triggers from the baseline migration.
const base=await readFile(new URL("../../supabase/migrations/0001_hardening.sql",import.meta.url),"utf8");
const a=base.indexOf("create or replace function public.recompute_provider_rating");
const b=base.indexOf("-- audit_log",a);
assert.ok(a>=0&&b>a);
await db.exec(base.slice(a,b).replace(/-- -+\s*$/,""));
await db.exec("grant all on public.notifications to authenticated;");
for(const file of ["0002_rls.sql","0003_rls_fixes.sql","0004_signup_location_required.sql","0005_digital_home_manager.sql","0006_secure_two_sided_workflow.sql","0007_admin_reconciliation.sql"]){await db.exec(await readFile(new URL("../../supabase/migrations/"+file,import.meta.url),"utf8"));}
await db.exec(await readFile(new URL("../../supabase/migrations/0006_secure_two_sided_workflow.sql",import.meta.url),"utf8"));
await db.exec(await readFile(new URL("../../supabase/migrations/0007_admin_reconciliation.sql",import.meta.url),"utf8"));


if(v3){
 for(const file of ["0008_v3_booking.sql","0009_v3_provider_matching.sql"])await db.exec(await readFile(new URL("../../supabase/migrations/"+file,import.meta.url),"utf8"));
 await setupRequestMediaFixture(db);
 for(const file of ["0011_v3_push.sql","0012_v3_family_sharing.sql","0013_v3_auth_safety.sql","0014_v3_payment_operations.sql"])await db.exec(await readFile(new URL("../../supabase/migrations/"+file,import.meta.url),"utf8"));
 if(hardening)for(const file of ["20261226143800_production_security_boundary.sql","20261226145508_least_privilege_runtime.sql","20261226150048_platform_readiness_checks.sql"])await db.exec(await readFile(new URL("../../supabase/migrations/"+file,import.meta.url),"utf8"));
}
return {db,A,B,P,Q,M,C};
}
