import {readFile} from "node:fs/promises";
// Test-only equivalent for the subset of Supabase Storage metadata and RLS
// used by migration 0010. It does NOT model Storage binaries or HTTP.
export async function setupRequestMediaFixture(db){
 await db.exec(`
  create schema if not exists storage;
  create table if not exists storage.buckets(id text primary key,name text not null,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table if not exists storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets(id),name text not null,metadata jsonb,unique(bucket_id,name));
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon,authenticated,service_role;
  grant select,insert,update,delete on storage.objects to anon,authenticated,service_role;
 `);
 await db.exec(await readFile(new URL("../../supabase/migrations/0010_v3_request_media.sql",import.meta.url),"utf8"));
}
