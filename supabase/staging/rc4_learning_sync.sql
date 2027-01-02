-- RC4 additive, staging only. Never expose witlap_private via PostgREST.
-- Preserves existing rc1_backups / witlap_rc1_sync and production lap_backups untouched.
-- Authenticated callers have ZERO direct write grants on learning_backups; all writes go
-- through public.witlap_learning_sync(...) with CAS, idempotency, owner checks and triggers.

create table witlap_private.learning_backups (
  owner uuid not null references auth.users(id) on delete cascade,
  track_key text not null check (track_key in ('rates-hour-v1', 'think-v1')),
  schema_version integer not null check (schema_version = 1),
  version uuid not null default gen_random_uuid(),
  last_request_id uuid,
  last_request_hash text check (last_request_hash is null or last_request_hash ~ '^[a-f0-9]{64}$'),
  updated timestamptz not null default clock_timestamp(),
  state jsonb not null,
  conflict_status text not null default 'none' check (conflict_status in ('none', 'unresolved')),
  disputed_slots jsonb not null default '[]'::jsonb,
  conflict_records jsonb not null default '[]'::jsonb,
  primary key (owner, track_key)
);

alter table witlap_private.learning_backups enable row level security;
revoke all on witlap_private.learning_backups from public, anon, authenticated, service_role;
create policy learning_owner_read on witlap_private.learning_backups
  for select to authenticated
  using (owner = (select auth.uid()));
grant select on witlap_private.learning_backups to authenticated;

create function witlap_private.learning_is_uint6(v jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^(0|[1-9][0-9]{0,5})$';
$$;

create function witlap_private.learning_is_safe_ms(v jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(v) = 'number'
    and (v #>> '{}') ~ '^(0|[1-9][0-9]{0,15})$'
    and (v #>> '{}')::bigint between 0 and 8640000000000000;
$$;

create function witlap_private.learning_ist_day(ms bigint) returns bigint
language sql immutable set search_path = '' as $$
  select floor((ms::numeric + 19800000) / 86400000)::bigint;
$$;

create function witlap_private.learning_is_valid_date(d text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare dt date;
begin
  if d is null or d !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return false; end if;
  dt := to_date(d, 'YYYY-MM-DD');
  return to_char(dt, 'YYYY-MM-DD') = d;
exception when others then
  return false;
end $$;

create function witlap_private.learning_is_id_array(v jsonb, max_len int, pat text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare n int; uniq int;
begin
  if jsonb_typeof(v) <> 'array' then return false; end if;
  n := jsonb_array_length(v);
  if n > max_len then return false; end if;
  if exists (
    select 1 from jsonb_array_elements(v) e
    where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ pat
  ) then return false; end if;
  select count(distinct e #>> '{}') into uniq from jsonb_array_elements(v) e;
  return uniq = n;
end $$;

create function witlap_private.learning_rates_answer(item_id text) returns integer
language sql immutable set search_path = '' as $$
  select case item_id
    when 'SYNTH-RATE-COACH-1' then 40
    when 'SYNTH-RATE-APP-1' then 27
    when 'SYNTH-RATE-REV-1' then 36
    when 'SYNTH-RATE-REV-2' then 28
    when 'SYNTH-RATE-REV-3' then 36
    when 'SYNTH-RATE-REV-4' then 42
    when 'SYNTH-RATE-REV-5' then 42
    when 'SYNTH-RATE-REV-6' then 52
    else null
  end;
$$;

create function witlap_private.learning_validate_rates_attempt(
  a jsonb,
  expected_item text,
  is_coach boolean,
  expected_exp text,
  slot jsonb
) returns boolean language plpgsql immutable set search_path = '' as $$
declare
  at_ms bigint;
  day_val bigint;
  hints int;
  rev_before boolean;
  assisted boolean;
  decl_guess boolean;
  exp_status text;
  rep boolean;
  elig boolean;
  ok boolean;
  ind_elig boolean;
  ind_ok boolean;
  expected_answer int;
begin
  if a = 'null'::jsonb then return true; end if;
  if jsonb_typeof(a) <> 'object' then return false; end if;
  if a - array[
    'itemId','itemVersion','day','atMs','submitted','correct','assisted',
    'hintsUsed','revealedBeforeAnswer','declaredGuess','repeatItem',
    'exposureStatus','independentEligible','independentSuccess'
  ]::text[] <> '{}'::jsonb then return false; end if;
  if jsonb_array_length(coalesce((select jsonb_agg(k) from jsonb_object_keys(a) k), '[]'::jsonb)) <> 14 then
    return false;
  end if;
  if (a ->> 'itemId') is distinct from expected_item
    or a -> 'itemVersion' <> '1'::jsonb
    or not witlap_private.learning_is_safe_ms(a -> 'atMs')
    or jsonb_typeof(a -> 'day') <> 'number'
    or (a ->> 'day') !~ '^-?[0-9]{1,8}$'
    or not witlap_private.learning_is_uint6(a -> 'submitted')
    or jsonb_typeof(a -> 'correct') <> 'boolean'
    or jsonb_typeof(a -> 'assisted') <> 'boolean'
    or jsonb_typeof(a -> 'hintsUsed') <> 'number'
    or (a ->> 'hintsUsed') !~ '^[012]$'
    or jsonb_typeof(a -> 'revealedBeforeAnswer') <> 'boolean'
    or jsonb_typeof(a -> 'declaredGuess') <> 'boolean'
    or jsonb_typeof(a -> 'repeatItem') <> 'boolean'
    or jsonb_typeof(a -> 'exposureStatus') <> 'string'
    or jsonb_typeof(a -> 'independentEligible') <> 'boolean'
    or jsonb_typeof(a -> 'independentSuccess') <> 'boolean'
  then return false; end if;

  at_ms := (a ->> 'atMs')::bigint;
  day_val := (a ->> 'day')::bigint;
  if day_val <> witlap_private.learning_ist_day(at_ms) then return false; end if;
  if slot -> 'openedAtMs' <> 'null'::jsonb and at_ms < (slot ->> 'openedAtMs')::bigint then return false; end if;

  hints := (a ->> 'hintsUsed')::int;
  rev_before := (a ->> 'revealedBeforeAnswer')::boolean;
  assisted := (a ->> 'assisted')::boolean;
  decl_guess := (a ->> 'declaredGuess')::boolean;
  exp_status := a ->> 'exposureStatus';
  rep := (a ->> 'repeatItem')::boolean;
  ok := (a ->> 'correct')::boolean;
  ind_elig := (a ->> 'independentEligible')::boolean;
  ind_ok := (a ->> 'independentSuccess')::boolean;

  expected_answer := witlap_private.learning_rates_answer(expected_item);
  if expected_answer is null then return false; end if;
  if ok <> ((a ->> 'submitted')::int = expected_answer) then return false; end if;

  if hints <> (slot ->> 'hintsUsed')::int then return false; end if;
  if rev_before and not (slot ->> 'revealed')::boolean then return false; end if;
  if assisted <> (hints > 0 or rev_before) then return false; end if;
  if exp_status is distinct from expected_exp then return false; end if;
  if rep <> (exp_status = 'repeat') then return false; end if;

  elig := (not is_coach) and (not assisted) and (not decl_guess) and (exp_status = 'fresh');
  if ind_elig <> elig then return false; end if;
  if ind_ok <> (elig and ok) then return false; end if;
  return true;
end $$;

create function witlap_private.learning_validate_rates_slot(
  slot jsonb,
  expected_item text,
  is_coach boolean,
  expected_exp text,
  max_ms bigint,
  min_ms bigint
) returns boolean language plpgsql immutable set search_path = '' as $$
declare
  opened_ms bigint;
  opened_day bigint;
  attempt jsonb;
  retry jsonb;
  retry_ms bigint;
begin
  if jsonb_typeof(slot) <> 'object' then return false; end if;
  if slot - array['itemId','openedDay','openedAtMs','hintsUsed','revealed','firstAttempt','retry']::text[] <> '{}'::jsonb then
    return false;
  end if;
  if jsonb_array_length(coalesce((select jsonb_agg(k) from jsonb_object_keys(slot) k), '[]'::jsonb)) <> 7 then
    return false;
  end if;
  if (slot ->> 'itemId') is distinct from expected_item
    or jsonb_typeof(slot -> 'hintsUsed') <> 'number'
    or (slot ->> 'hintsUsed') !~ '^[012]$'
    or jsonb_typeof(slot -> 'revealed') <> 'boolean'
  then return false; end if;

  if slot -> 'openedAtMs' <> 'null'::jsonb or slot -> 'openedDay' <> 'null'::jsonb then
    if not witlap_private.learning_is_safe_ms(slot -> 'openedAtMs')
      or jsonb_typeof(slot -> 'openedDay') <> 'number'
      or (slot ->> 'openedDay') !~ '^-?[0-9]{1,8}$'
    then return false; end if;
    opened_ms := (slot ->> 'openedAtMs')::bigint;
    opened_day := (slot ->> 'openedDay')::bigint;
    if opened_day <> witlap_private.learning_ist_day(opened_ms)
      or opened_ms < min_ms
      or opened_ms > max_ms
    then return false; end if;
  elsif (slot ->> 'hintsUsed')::int > 0
    or (slot ->> 'revealed')::boolean
    or slot -> 'firstAttempt' <> 'null'::jsonb
    or slot -> 'retry' <> 'null'::jsonb
  then return false; end if;

  attempt := slot -> 'firstAttempt';
  if not witlap_private.learning_validate_rates_attempt(attempt, expected_item, is_coach, expected_exp, slot) then
    return false;
  end if;
  if attempt <> 'null'::jsonb and (attempt ->> 'atMs')::bigint > max_ms then return false; end if;

  retry := slot -> 'retry';
  if retry <> 'null'::jsonb then
    if attempt = 'null'::jsonb or (attempt ->> 'correct')::boolean then return false; end if;
    if jsonb_typeof(retry) <> 'object' then return false; end if;
    if retry - array['day','atMs','submitted','correct','afterSolution']::text[] <> '{}'::jsonb then
      return false;
    end if;
    if jsonb_array_length(coalesce((select jsonb_agg(k) from jsonb_object_keys(retry) k), '[]'::jsonb)) <> 5 then
      return false;
    end if;
    if not witlap_private.learning_is_safe_ms(retry -> 'atMs')
      or jsonb_typeof(retry -> 'day') <> 'number'
      or (retry ->> 'day') !~ '^-?[0-9]{1,8}$'
      or not witlap_private.learning_is_uint6(retry -> 'submitted')
      or jsonb_typeof(retry -> 'correct') <> 'boolean'
      or jsonb_typeof(retry -> 'afterSolution') <> 'boolean'
    then return false; end if;
    retry_ms := (retry ->> 'atMs')::bigint;
    if (retry ->> 'day')::bigint <> witlap_private.learning_ist_day(retry_ms)
      or retry_ms < (attempt ->> 'atMs')::bigint
      or retry_ms > max_ms
    then return false; end if;
    if (retry ->> 'afterSolution')::boolean and not (slot ->> 'revealed')::boolean then return false; end if;
    if (retry ->> 'correct')::boolean <> ((retry ->> 'submitted')::int = witlap_private.learning_rates_answer(expected_item)) then
      return false;
    end if;
  end if;
  return true;
end $$;

create function witlap_private.learning_validate_rates_state(p_owner uuid, s jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  allowed_keys text[] := array[
    'schema','version','lessonId','sessionId','exposure','seq','stage','paused',
    'resumeStage','source','startedDay','startedAtMs','lastDay','lastAtMs',
    'declaredGuess','coach','application','reviews','streak','completedDay',
    'completedAtMs','dueDay','seenActionIds'
  ];
  src jsonb;
  exp jsonb;
  exp_status text;
  prior_items jsonb;
  stage text;
  started_ms bigint;
  last_ms bigint;
  app_min_ms bigint;
  completed_ms bigint;
  completed_day bigint;
  reuses_coach boolean := false;
  coach_exp text;
  app_exp text;
  rev_exp text;
  expected_streak int := 0;
  expected_due bigint;
  gaps int[] := array[1,3,7,14];
  reviews jsonb;
  rev_len int;
  i int;
  rev_slot jsonb;
  rev_item text;
  min_ms bigint;
  allowed_rev_items text[] := array[
    'SYNTH-RATE-REV-1','SYNTH-RATE-REV-2','SYNTH-RATE-REV-3',
    'SYNTH-RATE-REV-4','SYNTH-RATE-REV-5','SYNTH-RATE-REV-6'
  ];
  seen_rev_items text[] := array[]::text[];
begin
  if octet_length(s::text) > 65536 or jsonb_typeof(s) <> 'object' then return false; end if;
  if s - allowed_keys <> '{}'::jsonb then return false; end if;
  if jsonb_array_length(coalesce((select jsonb_agg(k) from jsonb_object_keys(s) k), '[]'::jsonb)) <> array_length(allowed_keys, 1) then
    return false;
  end if;
  if s -> 'schema' <> '"witlap-rates-session/1"'::jsonb
    or s -> 'version' <> '1'::jsonb
    or s -> 'lessonId' <> '"rates-hour-v1"'::jsonb
    or jsonb_typeof(s -> 'sessionId') <> 'string'
    or (s ->> 'sessionId') !~ '^[A-Za-z0-9_-]{8,64}$'
    or jsonb_typeof(s -> 'seq') <> 'number'
    or (s ->> 'seq') !~ '^(0|[1-9][0-9]{0,9})$'
    or jsonb_typeof(s -> 'paused') <> 'boolean'
    or jsonb_typeof(s -> 'streak') <> 'number'
    or (s ->> 'streak') !~ '^(0|[1-9][0-9]{0,3})$'
    or not witlap_private.learning_is_safe_ms(s -> 'startedAtMs')
    or not witlap_private.learning_is_safe_ms(s -> 'lastAtMs')
    or jsonb_typeof(s -> 'startedDay') <> 'number'
    or jsonb_typeof(s -> 'lastDay') <> 'number'
  then return false; end if;

  started_ms := (s ->> 'startedAtMs')::bigint;
  last_ms := (s ->> 'lastAtMs')::bigint;
  if last_ms < started_ms
    or (s ->> 'startedDay')::bigint <> witlap_private.learning_ist_day(started_ms)
    or (s ->> 'lastDay')::bigint <> witlap_private.learning_ist_day(last_ms)
  then return false; end if;

  stage := s ->> 'stage';
  if stage is null or stage not in (
    'guess','coach','coach_feedback','application','application_feedback',
    'summary','review','review_feedback'
  ) or (s ->> 'resumeStage') is distinct from stage then return false; end if;

  exp := s -> 'exposure';
  if jsonb_typeof(exp) <> 'object'
    or exp - array['status','priorItemIds']::text[] <> '{}'::jsonb
    or jsonb_array_length(coalesce((select jsonb_agg(k) from jsonb_object_keys(exp) k), '[]'::jsonb)) <> 2
  then return false; end if;
  exp_status := exp ->> 'status';
  prior_items := exp -> 'priorItemIds';
  if exp_status not in ('known','unknown')
    or not witlap_private.learning_is_id_array(prior_items, 256, '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$')
  then return false; end if;

  src := s -> 'source';
  if jsonb_typeof(src) <> 'object' then return false; end if;
  if (src ->> 'owner') is distinct from ('account:' || p_owner::text) then return false; end if;
  if src ->> 'kind' = 'standalone' then
    if src - array['kind','owner','synthetic']::text[] <> '{}'::jsonb
      or src -> 'synthetic' <> 'true'::jsonb
    then return false; end if;
  elsif src ->> 'kind' = 'lap' then
    if src - array[
      'kind','owner','synthetic','date','release','itemId','itemVersion','method',
      'slot','mappingId','reusesCoachItem','outcome','first','final','key',
      'corrected','help','reread'
    ]::text[] <> '{}'::jsonb then return false; end if;
    if jsonb_array_length(coalesce((select jsonb_agg(k) from jsonb_object_keys(src) k), '[]'::jsonb)) <> 18 then
      return false;
    end if;
    if jsonb_typeof(src -> 'synthetic') <> 'boolean'
      or not witlap_private.learning_is_valid_date(src ->> 'date')
      or (src ->> 'release') !~ '^[a-f0-9]{64}$'
      or (src ->> 'itemId') !~ '^(SIM-[A-Z0-9-]{1,50}|[A-Za-z][A-Za-z0-9_-]{0,63})$'
      or jsonb_typeof(src -> 'itemVersion') <> 'number'
      or (src ->> 'itemVersion') !~ '^[1-9][0-9]{0,5}$'
      or jsonb_typeof(src -> 'method') <> 'string'
      or length(src ->> 'method') not between 1 and 64
      or jsonb_typeof(src -> 'slot') <> 'number'
      or (src ->> 'slot') !~ '^[1-5]$'
      or (src ->> 'mappingId') !~ '^[A-Za-z0-9_-]{1,64}$'
      or jsonb_typeof(src -> 'reusesCoachItem') <> 'boolean'
      or (src ->> 'outcome') not in ('corrected_after_first_miss','changed_to_incorrect','unresolved_incorrect')
      or not witlap_private.learning_is_uint6(src -> 'first')
      or not witlap_private.learning_is_uint6(src -> 'final')
      or not witlap_private.learning_is_uint6(src -> 'key')
      or jsonb_typeof(src -> 'corrected') <> 'boolean'
      or jsonb_typeof(src -> 'help') <> 'boolean'
      or jsonb_typeof(src -> 'reread') <> 'boolean'
    then return false; end if;
    if ((src ->> 'first') = (src ->> 'key')) and ((src ->> 'final') = (src ->> 'key')) then
      return false;
    end if;
    if ((src ->> 'outcome') = 'corrected_after_first_miss') <> ((src ->> 'first') <> (src ->> 'key') and (src ->> 'final') = (src ->> 'key'))
      or ((src ->> 'outcome') = 'changed_to_incorrect') <> ((src ->> 'first') = (src ->> 'key') and (src ->> 'final') <> (src ->> 'key'))
      or ((src ->> 'outcome') = 'unresolved_incorrect') <> ((src ->> 'first') <> (src ->> 'key') and (src ->> 'final') <> (src ->> 'key'))
    then return false; end if;
    if ((src ->> 'corrected')::boolean) <> ((src ->> 'outcome') = 'corrected_after_first_miss') then
      return false;
    end if;
    reuses_coach := (src ->> 'reusesCoachItem')::boolean;
  else
    return false;
  end if;

  if not witlap_private.learning_is_id_array(s -> 'seenActionIds', 64, '^[A-Za-z0-9_-]{1,64}$') then
    return false;
  end if;

  if stage = 'guess' and s -> 'declaredGuess' <> 'null'::jsonb then return false; end if;
  if stage <> 'guess' and (
    jsonb_typeof(s -> 'declaredGuess') <> 'string'
    or (s ->> 'declaredGuess') not in ('smaller','equal','larger','unsure')
  ) then return false; end if;

  coach_exp := case
    when reuses_coach then 'repeat'
    when exp_status = 'unknown' then 'unknown'
    when prior_items ? (s -> 'coach' ->> 'itemId') then 'repeat'
    else 'fresh'
  end;
  if not witlap_private.learning_validate_rates_slot(
    s -> 'coach', 'SYNTH-RATE-COACH-1', true, coach_exp, last_ms, started_ms
  ) or (s -> 'coach' -> 'openedAtMs') = 'null'::jsonb then return false; end if;

  app_min_ms := case
    when s -> 'coach' -> 'firstAttempt' <> 'null'::jsonb then (s -> 'coach' -> 'firstAttempt' ->> 'atMs')::bigint
    else started_ms
  end;
  app_exp := case
    when exp_status = 'unknown' then 'unknown'
    when prior_items ? (s -> 'application' ->> 'itemId') then 'repeat'
    else 'fresh'
  end;
  if not witlap_private.learning_validate_rates_slot(
    s -> 'application', 'SYNTH-RATE-APP-1', false, app_exp, last_ms, app_min_ms
  ) then return false; end if;

  reviews := s -> 'reviews';
  if jsonb_typeof(reviews) <> 'array' then return false; end if;
  rev_len := jsonb_array_length(reviews);
  if rev_len > 6 then return false; end if;

  if stage in ('guess','coach','coach_feedback','application','application_feedback') then
    if rev_len <> 0
      or s -> 'completedAtMs' <> 'null'::jsonb
      or s -> 'completedDay' <> 'null'::jsonb
      or s -> 'dueDay' <> 'null'::jsonb
      or (s ->> 'streak')::int <> 0
    then return false; end if;
    if stage = 'guess' and (
      (s -> 'coach' ->> 'hintsUsed')::int <> 0
      or (s -> 'coach' ->> 'revealed')::boolean
      or s -> 'coach' -> 'firstAttempt' <> 'null'::jsonb
      or s -> 'coach' -> 'retry' <> 'null'::jsonb
      or s -> 'application' -> 'openedAtMs' <> 'null'::jsonb
    ) then return false; end if;
    if stage = 'coach' and (
      s -> 'coach' -> 'firstAttempt' <> 'null'::jsonb
      or s -> 'coach' -> 'retry' <> 'null'::jsonb
      or s -> 'application' -> 'openedAtMs' <> 'null'::jsonb
    ) then return false; end if;
    if stage = 'coach_feedback' and (
      s -> 'coach' -> 'firstAttempt' = 'null'::jsonb
      or s -> 'application' -> 'openedAtMs' <> 'null'::jsonb
    ) then return false; end if;
    if stage = 'application' and (
      s -> 'coach' -> 'firstAttempt' = 'null'::jsonb
      or s -> 'application' -> 'openedAtMs' = 'null'::jsonb
      or s -> 'application' -> 'firstAttempt' <> 'null'::jsonb
      or s -> 'application' -> 'retry' <> 'null'::jsonb
    ) then return false; end if;
    if stage = 'application_feedback' and (
      s -> 'coach' -> 'firstAttempt' = 'null'::jsonb
      or s -> 'application' -> 'firstAttempt' = 'null'::jsonb
    ) then return false; end if;
    return true;
  end if;

  if s -> 'coach' -> 'firstAttempt' = 'null'::jsonb
    or s -> 'application' -> 'firstAttempt' = 'null'::jsonb
    or not witlap_private.learning_is_safe_ms(s -> 'completedAtMs')
    or jsonb_typeof(s -> 'completedDay') <> 'number'
    or jsonb_typeof(s -> 'dueDay') <> 'number'
  then return false; end if;

  completed_ms := (s ->> 'completedAtMs')::bigint;
  completed_day := (s ->> 'completedDay')::bigint;
  if completed_day <> witlap_private.learning_ist_day(completed_ms)
    or completed_ms < (s -> 'application' -> 'firstAttempt' ->> 'atMs')::bigint
    or completed_ms > last_ms
  then return false; end if;

  expected_due := completed_day + gaps[1];
  min_ms := completed_ms;
  for i in 0..rev_len - 1 loop
    rev_slot := reviews -> i;
    if jsonb_typeof(rev_slot) <> 'object' or jsonb_typeof(rev_slot -> 'itemId') <> 'string' then
      return false;
    end if;
    rev_item := rev_slot ->> 'itemId';
    if not (rev_item = any(allowed_rev_items)) or rev_item = any(seen_rev_items) then
      return false;
    end if;
    seen_rev_items := array_append(seen_rev_items, rev_item);
    rev_exp := case
      when exp_status = 'unknown' then 'unknown'
      when prior_items ? rev_item then 'repeat'
      else 'fresh'
    end;
    if not witlap_private.learning_validate_rates_slot(
      rev_slot, rev_item, false, rev_exp, last_ms, min_ms
    ) or rev_slot -> 'openedAtMs' = 'null'::jsonb then return false; end if;
    if (rev_slot ->> 'openedDay')::bigint < expected_due then return false; end if;
    if i = rev_len - 1 and stage = 'review' then
      if rev_slot -> 'firstAttempt' <> 'null'::jsonb or rev_slot -> 'retry' <> 'null'::jsonb then
        return false;
      end if;
    elsif rev_slot -> 'firstAttempt' = 'null'::jsonb then
      return false;
    else
      if (rev_slot -> 'firstAttempt' ->> 'independentSuccess')::boolean then
        expected_streak := expected_streak + 1;
      else
        expected_streak := 0;
      end if;
      expected_due := (rev_slot -> 'firstAttempt' ->> 'day')::bigint + gaps[least(expected_streak + 1, 4)];
      min_ms := case
        when rev_slot -> 'retry' <> 'null'::jsonb then (rev_slot -> 'retry' ->> 'atMs')::bigint
        else (rev_slot -> 'firstAttempt' ->> 'atMs')::bigint
      end;
    end if;
  end loop;

  if stage = 'review' and rev_len = 0 then return false; end if;
  if stage = 'review_feedback' and (rev_len = 0 or (reviews -> (rev_len - 1) -> 'firstAttempt') = 'null'::jsonb) then
    return false;
  end if;
  if (s ->> 'streak')::int <> expected_streak or (s ->> 'dueDay')::bigint <> expected_due then
    return false;
  end if;
  return true;
end $$;

create function witlap_private.learning_validate_think_state(s jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  allowed_tracks text[] := array['times25','times5','times50','times99'];
  allowed_actions text[] := array[
    'begin','hint','choices','answer','retry','reflect','next',
    'predict','reveal','step','skip','review','practice','notebook','transfer'
  ];
  k text;
  moves jsonb;
  ids jsonb;
  n int;
  i int;
  m jsonb;
  prev_day bigint;
  cur_day bigint;
  act text;
  expected_len int;
  has_events boolean;
begin
  if octet_length(s::text) > 131072 or jsonb_typeof(s) <> 'object' then return false; end if;
  if s - array['version','tracks','eventIds']::text[] <> '{}'::jsonb then return false; end if;
  if s -> 'version' <> '1'::jsonb or jsonb_typeof(s -> 'tracks') <> 'object' then return false; end if;
  has_events := s ? 'eventIds';
  if has_events and jsonb_typeof(s -> 'eventIds') <> 'object' then return false; end if;

  for k in select jsonb_object_keys(s -> 'tracks') loop
    if not (k = any(allowed_tracks)) then return false; end if;
    moves := s -> 'tracks' -> k;
    if jsonb_typeof(moves) <> 'array' then return false; end if;
    n := jsonb_array_length(moves);
    if n < 1 or n > 768 then return false; end if;
    prev_day := -1;
    for i in 0..n - 1 loop
      m := moves -> i;
      if jsonb_typeof(m) <> 'array' or jsonb_array_length(m) not between 2 and 4 then return false; end if;
      if jsonb_typeof(m -> 0) <> 'number' or (m ->> 0) !~ '^(0|[1-9][0-9]{0,5})$' then return false; end if;
      cur_day := (m ->> 0)::bigint;
      if cur_day > 100000 or cur_day < prev_day then return false; end if;
      prev_day := cur_day;
      if jsonb_typeof(m -> 1) <> 'string' or not ((m ->> 1) = any(allowed_actions)) then return false; end if;
      act := m ->> 1;
      if (i = 0) <> (act = 'begin') then return false; end if;
      expected_len := case
        when act = 'answer' then 4
        when act in ('step','retry','reflect','predict') then 3
        else 2
      end;
      if jsonb_array_length(m) <> expected_len then return false; end if;
      if expected_len >= 3 and (jsonb_typeof(m -> 2) <> 'number' or (m ->> 2) !~ '^(0|[1-9][0-9]{0,5})$') then
        return false;
      end if;
      if act = 'reflect' and (m ->> 2)::int > 2 then return false; end if;
      if expected_len = 4 and (jsonb_typeof(m -> 3) <> 'number' or (m ->> 3) !~ '^[0-3]$') then
        return false;
      end if;
    end loop;
    if has_events then
      ids := s -> 'eventIds' -> k;
      if ids is null
        or not witlap_private.learning_is_id_array(ids, 768, '^[A-Za-z0-9_-]{1,64}$')
        or jsonb_array_length(ids) <> n
      then return false; end if;
    end if;
  end loop;

  if has_events then
    for k in select jsonb_object_keys(s -> 'eventIds') loop
      if not ((s -> 'tracks') ? k) then return false; end if;
    end loop;
  end if;
  return true;
end $$;

create function witlap_private.learning_guard() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  k text;
  old_arr jsonb;
  new_arr jsonb;
  old_len int;
  i int;
  old_slot jsonb;
  new_slot jsonb;
  prior_id text;
begin
  if new.track_key = 'rates-hour-v1' then
    if not witlap_private.learning_validate_rates_state(new.owner, new.state) then
      raise exception 'invalid rates learning state';
    end if;
  elsif new.track_key = 'think-v1' then
    if not witlap_private.learning_validate_think_state(new.state) then
      raise exception 'invalid think learning state';
    end if;
  else
    raise exception 'unsupported learning track';
  end if;

  if tg_op = 'UPDATE' then
    if new.owner is distinct from old.owner
      or new.track_key is distinct from old.track_key
      or new.schema_version is distinct from old.schema_version
    then raise exception 'immutable learning key'; end if;

    if new.track_key = 'rates-hour-v1' then
      if (new.state ->> 'sessionId') is distinct from (old.state ->> 'sessionId')
        or (new.state -> 'source') is distinct from (old.state -> 'source')
        or (new.state -> 'startedAtMs') is distinct from (old.state -> 'startedAtMs')
        or (new.state -> 'startedDay') is distinct from (old.state -> 'startedDay')
      then raise exception 'immutable rates session identity'; end if;

      if (new.state ->> 'lastAtMs')::bigint < (old.state ->> 'lastAtMs')::bigint
        or (new.state ->> 'seq')::bigint < (old.state ->> 'seq')::bigint
      then raise exception 'rates history regression'; end if;

      if (old.state -> 'exposure' ->> 'status') = 'unknown'
        and (new.state -> 'exposure' ->> 'status') <> 'unknown'
      then raise exception 'exposure status regression'; end if;
      for prior_id in select jsonb_array_elements_text(old.state -> 'exposure' -> 'priorItemIds') loop
        if not ((new.state -> 'exposure' -> 'priorItemIds') ? prior_id) then
          raise exception 'exposure history shrink';
        end if;
      end loop;

      if old.state -> 'declaredGuess' <> 'null'::jsonb
        and new.state -> 'declaredGuess' is distinct from old.state -> 'declaredGuess'
      then raise exception 'declared guess conflict'; end if;

      if old.state -> 'completedAtMs' <> 'null'::jsonb and (
        new.state -> 'completedAtMs' is distinct from old.state -> 'completedAtMs'
        or new.state -> 'completedDay' is distinct from old.state -> 'completedDay'
      ) then raise exception 'completion timestamp conflict'; end if;

      foreach k in array array['coach','application'] loop
        old_slot := old.state -> k;
        new_slot := new.state -> k;
        if old_slot -> 'openedAtMs' <> 'null'::jsonb and (
          new_slot -> 'openedAtMs' is distinct from old_slot -> 'openedAtMs'
          or new_slot -> 'openedDay' is distinct from old_slot -> 'openedDay'
        ) then raise exception 'slot open conflict'; end if;
        if (new_slot ->> 'hintsUsed')::int < (old_slot ->> 'hintsUsed')::int then
          raise exception 'hint regression';
        end if;
        if (old_slot ->> 'revealed')::boolean and not (new_slot ->> 'revealed')::boolean then
          raise exception 'reveal regression';
        end if;
        if (old_slot ->> 'revealed')::boolean
          and old_slot -> 'firstAttempt' = 'null'::jsonb
          and new_slot -> 'firstAttempt' <> 'null'::jsonb
          and not (new_slot -> 'firstAttempt' ->> 'revealedBeforeAnswer')::boolean
        then
          raise exception 'reveal before answer conflict';
        end if;
        if old_slot -> 'firstAttempt' = 'null'::jsonb
          and new_slot -> 'firstAttempt' <> 'null'::jsonb
          and (new_slot -> 'firstAttempt' ->> 'hintsUsed')::int < (old_slot ->> 'hintsUsed')::int
        then
          raise exception 'hint before answer conflict';
        end if;
        if old_slot -> 'firstAttempt' <> 'null'::jsonb
          and new_slot -> 'firstAttempt' is distinct from old_slot -> 'firstAttempt'
        then raise exception 'first attempt conflict'; end if;
        if old_slot -> 'retry' <> 'null'::jsonb
          and new_slot -> 'retry' is distinct from old_slot -> 'retry'
        then raise exception 'retry conflict'; end if;
      end loop;

      old_arr := old.state -> 'reviews';
      new_arr := new.state -> 'reviews';
      old_len := jsonb_array_length(old_arr);
      if jsonb_array_length(new_arr) < old_len then raise exception 'review history shrink'; end if;
      for i in 0..old_len - 1 loop
        old_slot := old_arr -> i;
        new_slot := new_arr -> i;
        if (new_slot ->> 'itemId') is distinct from (old_slot ->> 'itemId')
          or new_slot -> 'openedAtMs' is distinct from old_slot -> 'openedAtMs'
          or new_slot -> 'openedDay' is distinct from old_slot -> 'openedDay'
        then raise exception 'review identity conflict'; end if;
        if (new_slot ->> 'hintsUsed')::int < (old_slot ->> 'hintsUsed')::int then
          raise exception 'review hint regression';
        end if;
        if (old_slot ->> 'revealed')::boolean and not (new_slot ->> 'revealed')::boolean then
          raise exception 'review reveal regression';
        end if;
        if (old_slot ->> 'revealed')::boolean
          and old_slot -> 'firstAttempt' = 'null'::jsonb
          and new_slot -> 'firstAttempt' <> 'null'::jsonb
          and not (new_slot -> 'firstAttempt' ->> 'revealedBeforeAnswer')::boolean
        then
          raise exception 'reveal before answer conflict';
        end if;
        if old_slot -> 'firstAttempt' = 'null'::jsonb
          and new_slot -> 'firstAttempt' <> 'null'::jsonb
          and (new_slot -> 'firstAttempt' ->> 'hintsUsed')::int < (old_slot ->> 'hintsUsed')::int
        then
          raise exception 'hint before answer conflict';
        end if;
        if old_slot -> 'firstAttempt' <> 'null'::jsonb
          and new_slot -> 'firstAttempt' is distinct from old_slot -> 'firstAttempt'
        then raise exception 'review first attempt conflict'; end if;
        if old_slot -> 'retry' <> 'null'::jsonb
          and new_slot -> 'retry' is distinct from old_slot -> 'retry'
        then raise exception 'review retry conflict'; end if;
      end loop;
    else
      for k in select jsonb_object_keys(old.state -> 'tracks') loop
        if not ((new.state -> 'tracks') ? k) then raise exception 'think track removed'; end if;
        old_arr := old.state -> 'tracks' -> k;
        new_arr := new.state -> 'tracks' -> k;
        old_len := jsonb_array_length(old_arr);
        if jsonb_array_length(new_arr) < old_len then raise exception 'think history shrink'; end if;
        for i in 0..old_len - 1 loop
          if new_arr -> i is distinct from old_arr -> i then
            raise exception 'think event conflict';
          end if;
        end loop;
        if old.state ? 'eventIds' and (old.state -> 'eventIds') ? k then
          if not (new.state ? 'eventIds') or not ((new.state -> 'eventIds') ? k) then
            raise exception 'think event id missing';
          end if;
          old_arr := old.state -> 'eventIds' -> k;
          new_arr := new.state -> 'eventIds' -> k;
          for i in 0..jsonb_array_length(old_arr) - 1 loop
            if new_arr -> i is distinct from old_arr -> i then
              raise exception 'think event id conflict';
            end if;
          end loop;
        end if;
      end loop;
    end if;

    if jsonb_typeof(new.conflict_records) <> 'array'
      or jsonb_typeof(old.conflict_records) <> 'array'
      or jsonb_array_length(new.conflict_records) < jsonb_array_length(old.conflict_records)
      or octet_length(new.conflict_records::text) > 131072
    then
      raise exception 'conflict audit shrink';
    end if;

    new.version := gen_random_uuid();
    new.updated := clock_timestamp();
  end if;
  return new;
end $$;

revoke all on function witlap_private.learning_is_uint6(jsonb) from public, anon, authenticated, service_role;
revoke all on function witlap_private.learning_is_safe_ms(jsonb) from public, anon, authenticated, service_role;
revoke all on function witlap_private.learning_ist_day(bigint) from public, anon, authenticated, service_role;
revoke all on function witlap_private.learning_is_valid_date(text) from public, anon, authenticated, service_role;
revoke all on function witlap_private.learning_is_id_array(jsonb, int, text) from public, anon, authenticated, service_role;
revoke all on function witlap_private.learning_rates_answer(text) from public, anon, authenticated, service_role;
revoke all on function witlap_private.learning_validate_rates_attempt(jsonb, text, boolean, text, jsonb) from public, anon, authenticated, service_role;
revoke all on function witlap_private.learning_validate_rates_slot(jsonb, text, boolean, text, bigint, bigint) from public, anon, authenticated, service_role;
revoke all on function witlap_private.learning_validate_rates_state(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function witlap_private.learning_validate_think_state(jsonb) from public, anon, authenticated, service_role;
revoke all on function witlap_private.learning_guard() from public, anon, authenticated, service_role;

create trigger learning_guard
  before insert or update on witlap_private.learning_backups
  for each row execute function witlap_private.learning_guard();

create function public.witlap_learning_sync(
  op text,
  track text,
  expected uuid,
  doc jsonb,
  request_id uuid default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  row_data witlap_private.learning_backups%rowtype;
  req_hash text;
  merged_slots jsonb;
  merged_items jsonb;
  out_env jsonb;
  entry jsonb;
  resolution text;
begin
  perform set_config('response.headers', '[{"Cache-Control":"private, no-store"}]', true);
  if uid is null then
    raise sqlstate '42501' using message = 'sign-in required';
  end if;
  if track is null or track not in ('rates-hour-v1', 'think-v1') then
    raise exception 'unsupported learning track';
  end if;

  if op = 'read' and expected is null and doc is null and request_id is null then
    select * into row_data
      from witlap_private.learning_backups
      where owner = uid and track_key = track;
    if not found then return null; end if;
    out_env := to_jsonb(row_data) - 'owner' - 'last_request_id' - 'last_request_hash' - 'conflict_status' - 'disputed_slots' - 'conflict_records';
    if row_data.conflict_status = 'unresolved' then
      select coalesce(jsonb_agg(distinct item), '[]'::jsonb) into merged_items
        from jsonb_array_elements(row_data.conflict_records) r,
             jsonb_array_elements_text(coalesce(r -> 'itemIds', '[]'::jsonb)) item;
      out_env := out_env || jsonb_build_object(
        'dispute', jsonb_build_object(
          'status', row_data.conflict_status,
          'slots', row_data.disputed_slots,
          'itemIds', merged_items,
          'records', row_data.conflict_records
        )
      );
    end if;
    return out_env;
  end if;

  if op = 'save' and doc is not null then
    req_hash := encode(sha256(convert_to(doc::text, 'UTF8')), 'hex');
    select * into row_data
      from witlap_private.learning_backups
      where owner = uid and track_key = track
      for update;

    if found and request_id is not null and row_data.last_request_id = request_id then
      if row_data.last_request_hash = req_hash and row_data.state = doc then
        out_env := to_jsonb(row_data) - 'owner' - 'last_request_id' - 'last_request_hash' - 'conflict_status' - 'disputed_slots' - 'conflict_records';
        if row_data.conflict_status = 'unresolved' then
          select coalesce(jsonb_agg(distinct item), '[]'::jsonb) into merged_items
            from jsonb_array_elements(row_data.conflict_records) r,
                 jsonb_array_elements_text(coalesce(r -> 'itemIds', '[]'::jsonb)) item;
          out_env := out_env || jsonb_build_object(
            'dispute', jsonb_build_object(
              'status', row_data.conflict_status,
              'slots', row_data.disputed_slots,
              'itemIds', merged_items,
              'records', row_data.conflict_records
            )
          );
        end if;
        return out_env;
      end if;
      raise sqlstate 'PT409' using message = 'request id conflict';
    end if;

    if found and row_data.conflict_status = 'unresolved' then
      raise sqlstate 'PT409' using message = 'unresolved learning conflict';
    end if;

    if not found and expected is null then
      insert into witlap_private.learning_backups(owner, track_key, schema_version, last_request_id, last_request_hash, state)
      values (uid, track, 1, request_id, req_hash, doc)
      on conflict (owner, track_key) do nothing
      returning * into row_data;
      if not found then raise sqlstate 'PT409' using message = 'learning backup conflict'; end if;
    elsif found and expected is not null and row_data.version = expected then
      update witlap_private.learning_backups
         set state = doc,
             last_request_id = request_id,
             last_request_hash = req_hash
       where owner = uid
         and track_key = track
         and version = expected
       returning * into row_data;
      if not found then raise sqlstate 'PT409' using message = 'learning backup conflict'; end if;
    else
      raise sqlstate 'PT409' using message = 'learning backup conflict';
    end if;

    return to_jsonb(row_data) - 'owner' - 'last_request_id' - 'last_request_hash' - 'conflict_status' - 'disputed_slots' - 'conflict_records';
  end if;

  if op = 'flag_conflict' and expected is not null and doc is not null then
    req_hash := encode(sha256(convert_to(doc::text, 'UTF8')), 'hex');
    if jsonb_typeof(doc) <> 'object'
      or doc - array['kind','slots','itemIds','local','remote']::text[] <> '{}'::jsonb
      or jsonb_array_length(coalesce((select jsonb_agg(k) from jsonb_object_keys(doc) k), '[]'::jsonb)) <> 5
      or (doc ->> 'kind') not in ('split_reveal','split_hint','attempt_conflict','history_conflict')
      or jsonb_typeof(doc -> 'slots') <> 'array'
      or jsonb_array_length(doc -> 'slots') = 0
      or exists (select 1 from jsonb_array_elements(doc -> 'slots') x where jsonb_typeof(x) <> 'string')
      or jsonb_typeof(doc -> 'itemIds') <> 'array'
      or exists (select 1 from jsonb_array_elements(doc -> 'itemIds') x where jsonb_typeof(x) <> 'string')
    then
      raise exception 'invalid conflict payload';
    end if;
    if track = 'rates-hour-v1' and not witlap_private.learning_validate_rates_state(uid, doc -> 'local') then
      raise exception 'invalid rates learning state';
    elsif track = 'think-v1' and not witlap_private.learning_validate_think_state(doc -> 'local') then
      raise exception 'invalid think learning state';
    end if;

    select * into row_data
      from witlap_private.learning_backups
      where owner = uid and track_key = track
      for update;
    if not found then raise sqlstate 'PT409' using message = 'learning backup conflict'; end if;
    if request_id is not null and row_data.last_request_id = request_id then
      if row_data.last_request_hash <> req_hash then
        raise sqlstate 'PT409' using message = 'request id conflict';
      end if;
    elsif row_data.version <> expected then
      raise sqlstate 'PT409' using message = 'learning backup conflict';
    else
      if (doc -> 'remote') is distinct from row_data.state then
        raise sqlstate 'PT409' using message = 'learning backup conflict';
      end if;
      select coalesce(jsonb_agg(distinct s), '[]'::jsonb) into merged_slots
        from jsonb_array_elements_text(row_data.disputed_slots || (doc -> 'slots')) s;
      entry := doc || jsonb_build_object('recordedAt', clock_timestamp()::text);
      update witlap_private.learning_backups
         set conflict_status = 'unresolved',
             disputed_slots = merged_slots,
             conflict_records = row_data.conflict_records || jsonb_build_array(entry),
             last_request_id = request_id,
             last_request_hash = req_hash
       where owner = uid
         and track_key = track
         and version = expected
       returning * into row_data;
      if not found then raise sqlstate 'PT409' using message = 'learning backup conflict'; end if;
    end if;

    select coalesce(jsonb_agg(distinct item), '[]'::jsonb) into merged_items
      from jsonb_array_elements(row_data.conflict_records) r,
           jsonb_array_elements_text(coalesce(r -> 'itemIds', '[]'::jsonb)) item;
    return (to_jsonb(row_data) - 'owner' - 'last_request_id' - 'last_request_hash' - 'conflict_status' - 'disputed_slots' - 'conflict_records')
      || jsonb_build_object(
        'dispute', jsonb_build_object(
          'status', row_data.conflict_status,
          'slots', row_data.disputed_slots,
          'itemIds', merged_items,
          'records', row_data.conflict_records
        )
      );
  end if;

  if op = 'resolve_conflict' and expected is not null and doc is not null then
    if jsonb_typeof(doc) <> 'object'
      or doc - array['resolution']::text[] <> '{}'::jsonb
      or (doc ->> 'resolution') not in ('keep_quarantined','acknowledge_assisted','confirm_answer_first')
    then
      raise exception 'invalid conflict resolution';
    end if;
    resolution := doc ->> 'resolution';
    req_hash := encode(sha256(convert_to(doc::text, 'UTF8')), 'hex');
    select * into row_data
      from witlap_private.learning_backups
      where owner = uid and track_key = track
      for update;
    if not found then
      raise sqlstate 'PT409' using message = 'learning backup conflict';
    end if;
    if request_id is not null and row_data.last_request_id = request_id then
      if row_data.last_request_hash <> req_hash then
        raise sqlstate 'PT409' using message = 'request id conflict';
      end if;
    elsif row_data.conflict_status <> 'unresolved' or row_data.version <> expected then
      raise sqlstate 'PT409' using message = 'learning backup conflict';
    else
      entry := jsonb_build_object('resolution', resolution, 'resolvedAt', clock_timestamp()::text, 'itemIds', '[]'::jsonb);
      update witlap_private.learning_backups
         set conflict_status = case when resolution = 'confirm_answer_first' then 'none' else 'unresolved' end,
             disputed_slots = case when resolution = 'confirm_answer_first' then '[]'::jsonb else row_data.disputed_slots end,
             conflict_records = row_data.conflict_records || jsonb_build_array(entry),
             last_request_id = request_id,
             last_request_hash = req_hash
       where owner = uid
         and track_key = track
         and version = expected
       returning * into row_data;
    end if;
    out_env := to_jsonb(row_data) - 'owner' - 'last_request_id' - 'last_request_hash' - 'conflict_status' - 'disputed_slots' - 'conflict_records';
    if row_data.conflict_status = 'unresolved' then
      select coalesce(jsonb_agg(distinct item), '[]'::jsonb) into merged_items
        from jsonb_array_elements(row_data.conflict_records) r,
             jsonb_array_elements_text(coalesce(r -> 'itemIds', '[]'::jsonb)) item;
      out_env := out_env || jsonb_build_object(
        'dispute', jsonb_build_object(
          'status', row_data.conflict_status,
          'slots', row_data.disputed_slots,
          'itemIds', merged_items,
          'records', row_data.conflict_records
        )
      );
    end if;
    return out_env;
  end if;

  raise exception 'unsupported operation';
end $$;

revoke all on function public.witlap_learning_sync(text, text, uuid, jsonb, uuid) from public, anon, authenticated, service_role;
grant execute on function public.witlap_learning_sync(text, text, uuid, jsonb, uuid) to authenticated;
