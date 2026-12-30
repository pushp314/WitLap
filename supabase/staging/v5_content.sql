-- Staging only. Intentionally outside the production migration stream.
-- The sole permitted input is a preflighted synthetic snapshot. No learner tables.
create schema witlap_v5;
revoke all on schema witlap_v5 from public, anon, authenticated, service_role;
alter default privileges in schema witlap_v5 revoke all on tables from public, anon, authenticated, service_role;

create table witlap_v5.permits (
  hash text primary key check (hash ~ '^[a-f0-9]{64}$'),
  purpose text not null check (purpose='synthetic-rehearsal')
);
create table witlap_v5.batches (
  hash text primary key references witlap_v5.permits,
  body text not null check (octet_length(body) <= 2000000 and
    hash = encode(sha256(convert_to(body,'UTF8')),'hex')),
  batch_id text not null check (batch_id like 'SIM-%'),
  revision integer not null check (revision > 0),
  unique(batch_id, revision)
);
create table witlap_v5.revisions (
  root text not null check(root ~ '^SIM-[A-Z0-9-]+$'),
  revision integer not null check(revision > 0),
  item jsonb not null check(item->>'root_id'=root and (item->>'revision')::integer=revision),
  primary key(root,revision)
);
create table witlap_v5.slots (
  hash text not null references witlap_v5.batches,
  day date not null, reserve boolean not null,
  slot smallint not null check (slot between 1 and 5),
  root text not null, revision integer not null,
  primary key(hash,day,slot), unique(hash,root),
  foreign key(root, revision) references witlap_v5.revisions
);
create index slots_ref on witlap_v5.slots(root,revision);
create table witlap_v5.timeline (
  generation bigint primary key,
  action text not null check(action in ('simulate','withdraw','restore')),
  hash text not null references witlap_v5.batches,
  happened_at timestamptz not null default clock_timestamp(),
  actor name not null default session_user
);
create index timeline_hash on witlap_v5.timeline(hash,generation);
-- Disposable read projection, rebuilt in the same transaction as every pointer change.
create table witlap_v5.delivery (
  day date primary key, packet jsonb not null,
  gate text not null check (gate ~ '^[0-9a-f]{64}$')
);
create function witlap_v5.immutable() returns trigger
language plpgsql set search_path='' as $$
begin raise exception 'immutable content or audit'; end $$;
do $$
declare tbl text;
begin
  foreach tbl in array array['permits','batches','revisions','slots','timeline','delivery'] loop
    execute format('alter table witlap_v5.%I enable row level security',tbl);
    if tbl <> 'delivery' then
      execute format('create trigger immutable before update or delete or truncate on witlap_v5.%I for each statement execute function witlap_v5.immutable()',tbl);
    end if;
  end loop;
end $$;

-- Recompute the exact SHA over the UTF-8 canonical JSON produced by the Node preflight.
create function witlap_v5.stage(canonical text, expected text) returns text
language plpgsql security invoker set search_path='' as $$
declare
  h text := encode(sha256(convert_to(canonical,'UTF8')),'hex');
  doc jsonb; b jsonb; q jsonb; d jsonb; s jsonb;
  i int:=0; j int; day0 date;
begin
  if h is null or h is distinct from expected or octet_length(canonical)>2000000 or
     not exists(select from witlap_v5.permits where hash=h) then raise exception 'unverified snapshot'; end if;
  perform pg_advisory_xact_lock(55201, 1);
  if exists(select from witlap_v5.batches where hash=h) then return h; end if;
  doc:=canonical::jsonb; b:=doc->'batch';
  if (doc->>'contract'='V5.2B/1' and b->>'schema_version'='witlap-synthetic/1'
    and b->>'timezone'='Asia/Kolkata' and b->>'source_url' like 'synthetic://%'
    and jsonb_array_length(b->'days')=14 and jsonb_array_length(b->'items')=70
    and jsonb_array_length(b->'reviews')=70 and jsonb_array_length(b->'exposure_map')=70
    and doc#>>'{policy,revision}' like 'SIM-%') is not true then raise exception 'invalid synthetic envelope'; end if;
  day0:=(b->>'first_date')::date;
  insert into witlap_v5.batches values(h,canonical,b->>'batch_id',(b->>'batch_revision')::int);
  for q in select value from jsonb_array_elements(b->'items') loop
    if (q->>'pool'='synthetic-daily' and q->>'review_status'='reviewed'
        and q->>'rights_status'='synthetic' and q->>'source_ref' like 'SIM-%') is not true
        then raise exception 'held item'; end if;
    insert into witlap_v5.revisions values(q->>'root_id',(q->>'revision')::int,q) on conflict do nothing;
    if not exists(select from witlap_v5.revisions where root=q->>'root_id'
       and revision=(q->>'revision')::int and item=q) then raise exception 'immutable revision'; end if;
  end loop;
  for d in select value from jsonb_array_elements(b->'days') loop
    if ((d->>'day_index')::int=i+1 and (d->>'proposed_date')::date=day0+i
       and d->>'role'=(case when i<7 then 'scheduled' else 'reserve' end)
       and jsonb_array_length(d->'slots')=5) is not true then raise exception 'day order'; end if;
    j:=0;
    for s in select value from jsonb_array_elements(d->'slots') loop
      j:=j+1;
      if (s->>'slot')::int is distinct from j or not exists (
        select from witlap_v5.revisions r where r.root=s->>'root_id'
          and r.revision=(s->>'revision')::int and (r.item->>'slot')::int=j
          and (b->'items') @> jsonb_build_array(r.item)
          and (b->'reviews') @> jsonb_build_array(jsonb_build_object('root_id',r.root,'revision',r.revision,'disposition','accept'))
          and (b->'exposure_map') @> jsonb_build_array(jsonb_build_object('root_id',r.root,'revision',r.revision,'relation','clear'))
      ) then raise exception 'unresolved slot'; end if;
      insert into witlap_v5.slots values(h,day0+i,i>=7,j,s->>'root_id',(s->>'revision')::int);
    end loop;
    i:=i+1;
  end loop;
  return h;
end $$;

-- Owner-only compare-and-swap. A stale actor can never replace a newer plan.
create function witlap_v5.transition(op text, target text, expected bigint, gate_hash text default null)
returns bigint language plpgsql security invoker set search_path='' as $$
declare prev witlap_v5.timeline%rowtype; gen bigint; n int;
begin
  perform pg_advisory_xact_lock(55201,1);
  select * into prev from witlap_v5.timeline order by generation desc limit 1;
  gen:=coalesce(prev.generation,0);
  if gen is distinct from expected then raise exception 'stale generation'; end if;
  if not exists(select from witlap_v5.batches b where b.hash=target and
     encode(sha256(convert_to(b.body,'UTF8')),'hex')=target) then raise exception 'unverified snapshot'; end if;
  if op='withdraw' then
    if prev.hash is distinct from target or prev.action='withdraw' then raise exception 'stale withdrawal'; end if;
  elsif op in ('simulate','restore') then
    if (prev.action is not null and prev.action<>'withdraw') or gate_hash is null
        or gate_hash !~ '^[a-f0-9]{64}$' then raise exception 'active plan or missing gate'; end if;
    if (op='restore') is distinct from exists(select from witlap_v5.timeline where hash=target and action='withdraw')
        then raise exception 'explicit restore required for retired plan'; end if;
  else raise exception 'unsupported operation'; end if;
  delete from witlap_v5.delivery;
  if op<>'withdraw' then
    insert into witlap_v5.delivery(day,packet,gate)
      select s.day, jsonb_build_object('edition',1,'date',to_char(s.day,'YYYY-MM-DD'),
        'release',target,'synthetic',true,'cards',jsonb_agg(jsonb_build_object(
          'id',r.root,'version',r.revision,'slot',s.slot,'skill',item->'skill','level',item->'level',
          'prompt',item->'prompt','passage',item->'passage','options',item->'options',
          'unit',item->'unit','key',item->'key','advice',item->'advice','why',item->'worked_solution',
          'method',item->'operation') order by s.slot)),gate_hash
      from witlap_v5.slots s join witlap_v5.revisions r using(root,revision)
      where s.hash=target and not s.reserve group by s.day having count(*)=5;
    get diagnostics n=row_count;
    if n<>7 then raise exception 'incomplete plan'; end if;
  end if;
  insert into witlap_v5.timeline(generation,action,hash) values(gen+1,op,target);
  return gen+1;
end $$;

revoke all on all functions in schema witlap_v5 from public,anon,authenticated,service_role;
revoke all on all tables in schema witlap_v5 from public,anon,authenticated,service_role;
-- Only the protected staging Worker has the high-entropy ticket. No URL parameter,
-- participant token, ID, client date, reserve lookup or arbitrary selector is accepted.
grant usage on schema witlap_v5 to anon;
grant select(packet,day) on witlap_v5.delivery to anon;
create policy stage_day on witlap_v5.delivery for select to anon using (
  day=(statement_timestamp() at time zone 'Asia/Kolkata')::date
  and gate=encode(sha256(convert_to(nullif(current_setting('request.headers',true),'')::jsonb
                                ->>'x-witlap-stage','UTF8')),'hex')
);
create function public.witlap_v5_today() returns jsonb
language sql stable security invoker set search_path='' as $$
  select packet from witlap_v5.delivery
    where day=(statement_timestamp() at time zone 'Asia/Kolkata')::date
$$;
revoke all on function public.witlap_v5_today() from public, anon, authenticated, service_role;
grant execute on function public.witlap_v5_today() to anon;
