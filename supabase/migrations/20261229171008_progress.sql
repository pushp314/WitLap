-- A single optional snapshot per authenticated account. No public leaderboard.
create table public.lap_backups (
 user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
 revision uuid not null default gen_random_uuid(),
 saved_at timestamptz not null default now(),
 payload jsonb not null check (
   jsonb_typeof(payload)='object' and payload ?& array['lap','start','history']
   and jsonb_typeof(payload->'lap')='object' and jsonb_typeof(payload->'history')='array'
   and jsonb_array_length(payload->'history')<=30 and octet_length(payload::text)<=65536
 )
);
create table public.plus_interest (
 user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
 recorded_at timestamptz not null default now(),
 monthly_inr integer not null default 149 check(monthly_inr=149)
);
alter table public.lap_backups enable row level security;
alter table public.plus_interest enable row level security;
revoke all on public.lap_backups,public.plus_interest from public,anon,authenticated;
grant select,delete on public.lap_backups,public.plus_interest to authenticated;
grant insert(payload),update(payload) on public.lap_backups to authenticated;
grant insert(monthly_inr) on public.plus_interest to authenticated;
create policy own_backup on public.lap_backups to authenticated
 using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy own_signal on public.plus_interest to authenticated
 using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create function public.rotate_lap_revision() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 new.saved_at:=now();
 new.revision:=gen_random_uuid();
 return new;
end;
$$;
revoke execute on function public.rotate_lap_revision() from public,anon,authenticated;
create trigger on_lap_saved before update on public.lap_backups for each row execute function public.rotate_lap_revision();
-- Supabase Data API handles user isolation. A PATCH or DELETE also filters on the last seen
-- revision and asks for a representation so a stale write can be detected by the client.

