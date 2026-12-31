-- Additional recovery envelope checks. A snapshot is never a source for a grant or assessment.
-- Exact JSON equality preserves array order and rejects supersets accepted by JSONB containment.
create function witlap_private.rc1_exact() returns trigger language plpgsql
security invoker set search_path='' as $$
declare payload jsonb:=new.state; k text; r jsonb; n int; d text; marks jsonb;
begin
  if (jsonb_typeof(payload->'practice')='object' and jsonb_typeof(payload->'memory')='object'
    and jsonb_typeof(coalesce(payload->'lessons','{}'::jsonb))='object'
    and (payload->>'revision') ~ '^(0|[1-9][0-9]{0,14})$'
    and jsonb_typeof(payload->'history')='array' and jsonb_typeof(payload->'focus')='array') is not true
    then raise exception 'invalid envelope'; end if;
  foreach k in array array['history','focus'] loop
    select count(distinct (case when k='history' then value#>>'{packet,date}' else value->>'day' end))
      into n from jsonb_array_elements(payload->k);
    if n<>jsonb_array_length(payload->k) then raise exception 'invalid day'; end if;
    if tg_op='UPDATE' then
      for r in select value from jsonb_array_elements(old.state->k) loop
        if not exists(select 1 from jsonb_array_elements(payload->k) where value=r)
          then raise exception 'exact result conflict'; end if;
      end loop;
    end if;
  end loop;
  for r in select value from jsonb_array_elements(payload->'focus') loop
    if (jsonb_typeof(r->'day')='number' and (r->>'day') ~ '^[0-9]{1,6}$'
      and r-array['day','a','b']::text[]='{}'::jsonb) is not true then raise exception 'invalid focus';end if;
    foreach k in array array['a','b'] loop
      if (jsonb_typeof(r->k->'hit')='number' and (r->k->>'hit') ~ '^([0-9]|1[0-9]|2[0-4])$'
        and jsonb_typeof(r->k->'extra')='number' and (r->k->>'extra') ~ '^[0-6]$'
        and (r->k)-array['hit','extra']::text[]='{}'::jsonb) is not true then raise exception 'invalid half';end if;
    end loop;
  end loop;
  for r in select value from jsonb_array_elements(jsonb_build_array(payload->'active')||(payload->'history')) where value<>'null'::jsonb loop
    if (jsonb_typeof(r)='object' and r-array['packet','phase','lines','locked','reread','help']::text[]='{}'::jsonb
      and r#>'{packet,synthetic}'='true'::jsonb and r#>'{packet,edition}'='1'::jsonb
      and r#>>'{packet,date}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and r#>>'{packet,release}' ~ '^[a-f0-9]{64}$'
      and jsonb_array_length(r#>'{packet,cards}')=5 and jsonb_typeof(r->'locked')='string'
      and jsonb_typeof(r->'reread')='boolean' and jsonb_typeof(r->'help')='boolean'
      and jsonb_array_length(r->'lines') between 0 and 5) is not true then raise exception 'invalid lap';end if;
    if r=payload->'active' then
      d:=r#>>'{packet,date}';
      if (r->>'phase' in ('ask','read','advice','review') and ((r->>'phase'='advice')=(r->>'locked'<>''))) is not true
         or exists(select 1 from jsonb_array_elements(payload->'history') where value#>>'{packet,date}'>=d)
        then raise exception 'active conflict';end if;
    elsif (r->>'phase'='done' and r->>'locked'='' and jsonb_array_length(r->'lines')=5) is not true then raise exception 'unfinished history';end if;
    if exists(select 1 from jsonb_array_elements(r->'lines') j where
      (j-array['first','final','help','reread']::text[]='{}'::jsonb and jsonb_typeof(j->'first')='string'
       and jsonb_typeof(j->'final')='string' and jsonb_typeof(j->'help')='boolean' and jsonb_typeof(j->'reread')='boolean') is not true)
       then raise exception 'invalid answer';end if;
  end loop;
  foreach k in array array['practice','memory','lessons'] loop
    marks:=coalesce(payload->k,'{}'::jsonb);
    if (select count(*) from jsonb_object_keys(marks))> (case k when 'practice' then 80 when 'memory' then 3 else 51 end)
      then raise exception 'too many records';end if;
    if tg_op='UPDATE' and exists(select 1 from jsonb_each(old.state->k) e where e.value is distinct from marks->e.key and
      (k='practice' and e.value->'correct'='null'::jsonb and marks ? e.key and
       (e.value->'assisted'='false'::jsonb or marks->e.key->'assisted'='true'::jsonb)) is not true)
      then raise exception 'practice conflict';end if;
  end loop;
  return new;
end $$;
revoke all on function witlap_private.rc1_exact() from public,anon,authenticated,service_role;
create trigger rc1_exact before insert or update on witlap_private.rc1_backups for each row execute function witlap_private.rc1_exact();
