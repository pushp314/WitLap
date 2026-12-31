-- Private staging only. Add the new guard before retiring the old cap.
-- Existing exact-match, CAS, RLS and grant rules remain in force.
do $upgrade$
declare previous text; expanded text;
begin
  select pg_get_constraintdef(oid) into strict previous from pg_constraint
    where conrelid='witlap_private.rc1_backups'::regclass and conname='rc1_backups_state_check' and convalidated;
  if regexp_count(previous,'<= 30\)')<>2 or regexp_count(previous,'<= 262144\)')<>1
    then raise exception 'Unexpected snapshot schema'; end if;
  expanded := replace(replace(previous,'<= 30)','<= 120)'),'<= 262144)','<= 1048576)');
  execute 'alter table witlap_private.rc1_backups add constraint rc2_backups_state_check ' || expanded;
  alter table witlap_private.rc1_backups add constraint rc2_reserve
    check (state->'active'='null'::jsonb or jsonb_array_length(state->'history')<120);
  alter table witlap_private.rc1_backups drop constraint rc1_backups_state_check;
end $upgrade$;

-- Reject oversized arrays before iterating historical rows. Protect open help
-- just like open first choices, whether the next copy is in progress or done.
create function witlap_private.rc2_guard() returns trigger language plpgsql
security invoker set search_path='' as $$
declare prior jsonb; nextlap jsonb; field text; idx integer;
begin
 if octet_length(new.state::text)>1048576 or jsonb_array_length(new.state->'history')>120 or jsonb_array_length(new.state->'focus')>120
   then raise exception 'snapshot capacity'; end if;
 if tg_op='UPDATE' then
   prior:=old.state->'active';
   if prior <> 'null'::jsonb then
     idx:=jsonb_array_length(prior->'lines');
     select value into nextlap from jsonb_array_elements((new.state->'history')||jsonb_build_array(new.state->'active'))
       where value->'packet'=prior->'packet' limit 1;
     if nextlap is null or jsonb_array_length(nextlap->'lines')<idx then raise exception 'active conflict'; end if;
     foreach field in array array['help','reread'] loop
       if prior->field='true'::jsonb and (case when jsonb_array_length(nextlap->'lines')>idx
         then nextlap->'lines'->idx->field else nextlap->field end) is distinct from 'true'::jsonb
         then raise exception 'help conflict';end if;
     end loop;
   end if;
 end if;
 return new;
end $$;
revoke all on function witlap_private.rc2_guard() from public,anon,authenticated,service_role;
create trigger rc0_capacity before insert or update on witlap_private.rc1_backups for each row execute function witlap_private.rc2_guard();
