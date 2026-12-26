-- Private request attachments and idempotent customer submission.
-- Supabase Storage must exist. No public media URLs or service-role credentials in browsers.
begin;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('service-request-media','service-request-media',false,5242880,
 array['image/jpeg','image/png','image/webp','audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav','audio/aac','audio/x-m4a'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create table if not exists public.service_request_submissions(
 seeker_id uuid not null references public.profiles(id) on delete cascade,
 draft_id uuid not null,
 request_id uuid unique references public.service_requests(id) on delete set null,
 payload_hash text not null,
 submitted_at timestamptz,
 primary key(seeker_id,draft_id)
);
alter table public.service_request_submissions enable row level security;
revoke all on public.service_request_submissions from public,anon,authenticated;

create table if not exists public.service_request_media(
 request_id uuid not null references public.service_requests(id) on delete cascade,
 object_name text not null primary key,
 media_kind text not null check(media_kind in ('photo','audio')),
 mime_type text not null,
 size_bytes integer not null check(size_bytes between 1 and 5242880),
 created_at timestamptz not null default now()
);
create index if not exists service_request_media_request_idx on public.service_request_media(request_id);
alter table public.service_request_media enable row level security;
revoke all on public.service_request_media from public,anon,authenticated;
grant select on public.service_request_media to authenticated,service_role;

-- Only the active customer who submitted the booking and the selected provider
-- may open the attachment while it is actionable, or after a completed booking.
create or replace function public.can_read_request_media(p_request_id uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from public.service_requests r where r.id=p_request_id and
  ((r.seeker_id=auth.uid() and public.active_account_role()='user')
   or (r.provider_id=auth.uid() and public.active_account_role()='provider' and r.status in ('pending','accepted','completed'))))
$$;
revoke all on function public.can_read_request_media(uuid) from public,anon,authenticated;
grant execute on function public.can_read_request_media(uuid) to authenticated;

drop policy if exists request_media_participant on public.service_request_media;
create policy request_media_participant on public.service_request_media for select to authenticated
using(public.can_read_request_media(request_id));

create or replace function public.owns_staging_media_path(p_name text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(public.active_account_role()='user' and split_part(p_name,'/',1)=auth.uid()::text
  and p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|webm|ogg|m4a|mp3|wav|aac)$',false)
$$;
create or replace function public.can_read_request_media_object(p_name text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from public.service_request_media m where m.object_name=p_name and public.can_read_request_media(m.request_id))
 or (public.owns_staging_media_path(p_name) and not exists(select 1 from public.service_request_media m where m.object_name=p_name))
$$;
create or replace function public.can_delete_staging_media(p_name text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select public.owns_staging_media_path(p_name) and not exists(select 1 from public.service_request_media m where m.object_name=p_name)
$$;
revoke all on function public.owns_staging_media_path(text),public.can_read_request_media_object(text),public.can_delete_staging_media(text) from public,anon,authenticated;
grant execute on function public.owns_staging_media_path(text),public.can_read_request_media_object(text),public.can_delete_staging_media(text) to authenticated;

drop policy if exists "request media private upload" on storage.objects;
create policy "request media private upload" on storage.objects for insert to authenticated
with check(bucket_id='service-request-media' and public.owns_staging_media_path(name));
drop policy if exists "request media private read" on storage.objects;
create policy "request media private read" on storage.objects for select to authenticated
using(bucket_id='service-request-media' and public.can_read_request_media_object(name));
drop policy if exists "request media staging delete" on storage.objects;

-- Restrictive policies also forbid broader existing permissive storage policies
-- from accidentally granting access to this bucket. Other buckets unaffected.
drop policy if exists "restrict service request media upload" on storage.objects;
create policy "restrict service request media upload" on storage.objects as restrictive for insert to public
with check(bucket_id<>'service-request-media' or public.owns_staging_media_path(name));
drop policy if exists "restrict service request media read" on storage.objects;
create policy "restrict service request media read" on storage.objects as restrictive for select to public
using(bucket_id<>'service-request-media' or public.can_read_request_media_object(name));
drop policy if exists "restrict service request media update" on storage.objects;
create policy "restrict service request media update" on storage.objects as restrictive for update to public
using(bucket_id<>'service-request-media') with check(bucket_id<>'service-request-media');
drop policy if exists "restrict service request media delete" on storage.objects;
create policy "restrict service request media delete" on storage.objects as restrictive for delete to public
using(bucket_id<>'service-request-media');

-- For anon and other roles, restrictive policy helpers must be callable but
-- still return false unless auth.uid() is a matching active customer/provider.
grant execute on function public.owns_staging_media_path(text),public.can_read_request_media_object(text),public.can_delete_staging_media(text) to anon;

create or replace function public.request_service_with_draft(
 p_draft_id uuid,p_provider_id uuid,p_equipment_id uuid,p_lat double precision,p_lng double precision,
 p_problem_description text,p_preferred_at timestamptz,p_service_address text,p_attachments jsonb default '[]'::jsonb
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_request uuid; v_submission public.service_request_submissions%rowtype; v_payload jsonb; v_payload_hash text;
 v_media jsonb; v_path text; v_mime text; v_kind text; v_metadata jsonb; v_size integer; v_photos int:=0; v_audio int:=0;
begin
 if public.active_account_role() is distinct from 'user' or p_draft_id is null then raise exception 'Active customer account and draft ID required'; end if;
 if p_attachments is null or jsonb_typeof(p_attachments)<>'array' or jsonb_array_length(p_attachments)>4 then raise exception 'At most 3 photos and 1 voice note'; end if;
 v_payload:=jsonb_build_object('provider',p_provider_id,'equipment',p_equipment_id,'lat',p_lat,'lng',p_lng,
   'description',btrim(p_problem_description),'preferred',p_preferred_at,'address',btrim(p_service_address),'media',p_attachments);
 v_payload_hash:=encode(sha256(convert_to(v_payload::text,'UTF8')),'hex');
 insert into public.service_request_submissions(seeker_id,draft_id,payload_hash) values(auth.uid(),p_draft_id,v_payload_hash) on conflict do nothing;
 select * into v_submission from public.service_request_submissions s where s.seeker_id=auth.uid() and s.draft_id=p_draft_id for update;
 if v_submission.payload_hash is distinct from v_payload_hash then raise exception 'Retry must use the unchanged saved request'; end if;
 if v_submission.submitted_at is not null then
   if v_submission.request_id is null then raise exception 'This submission was already recorded but the booking no longer exists'; end if;
   return v_submission.request_id;
 end if;

 for v_media in select value from jsonb_array_elements(p_attachments) loop
   if jsonb_typeof(v_media)<>'object' then raise exception 'Invalid attachment'; end if;
   v_path:=v_media->>'path';
   if v_path is null or not public.owns_staging_media_path(v_path) or split_part(v_path,'/',2)<>p_draft_id::text then raise exception 'Invalid attachment path'; end if;
   select metadata into v_metadata from storage.objects where bucket_id='service-request-media' and name=v_path for share;
   if not found or v_metadata is null then raise exception 'Attachment upload not found'; end if;
   v_mime:=lower(split_part(coalesce(v_metadata->>'mimetype',''),';',1));
   if (v_metadata->>'size') is null or (v_metadata->>'size') !~ '^[0-9]{1,7}$' then raise exception 'Attachment size unavailable'; end if;
   v_size:=(v_metadata->>'size')::integer;
   if v_size<1 or v_size>5242880 then raise exception 'Attachment must be up to 5 MiB'; end if;
   if v_mime in ('image/jpeg','image/png','image/webp') then v_photos:=v_photos+1;
   elsif v_mime in ('audio/webm','audio/ogg','audio/mp4','audio/mpeg','audio/wav','audio/aac','audio/x-m4a') then v_audio:=v_audio+1;
   else raise exception 'Attachment must be an allowed photo or audio format'; end if;
   if v_photos>3 or v_audio>1 then raise exception 'At most 3 photos and 1 voice note'; end if;
 end loop;

 v_request:=public.request_service(p_provider_id,p_equipment_id,p_lat,p_lng,p_problem_description,p_preferred_at,p_service_address);
 for v_media in select value from jsonb_array_elements(p_attachments) loop
   v_path:=v_media->>'path';
   select metadata into v_metadata from storage.objects where bucket_id='service-request-media' and name=v_path;
   v_mime:=lower(split_part(v_metadata->>'mimetype',';',1)); v_size:=(v_metadata->>'size')::integer;
   v_kind:=case when v_mime like 'image/%' then 'photo' else 'audio' end;
   insert into public.service_request_media(request_id,object_name,media_kind,mime_type,size_bytes)
     values(v_request,v_path,v_kind,v_mime,v_size);
 end loop;
 update public.service_request_submissions set request_id=v_request,submitted_at=now() where seeker_id=auth.uid() and draft_id=p_draft_id;
 return v_request;
end $$;
revoke all on function public.request_service_with_draft(uuid,uuid,uuid,double precision,double precision,text,timestamptz,text,jsonb) from public,anon,authenticated;
grant execute on function public.request_service_with_draft(uuid,uuid,uuid,double precision,double precision,text,timestamptz,text,jsonb) to authenticated;
commit;
