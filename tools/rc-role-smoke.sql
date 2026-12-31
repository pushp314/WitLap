-- Single rollback-only Supabase staging test. Never run against production.
begin;
do $test$
declare
 who uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid(); v uuid; saved jsonb;
 doc jsonb:='{"schema":1,"revision":1,"history":[],"active":null,"focus":[],"practice":{},"memory":{},"guided":false}';
begin
 if exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal)
   then raise exception 'unexpected user trigger'; end if;
 if has_function_privilege('anon','public.witlap_rc1_sync(text,uuid,jsonb)','execute')
    or has_function_privilege('anon','public.witlap_rc1_shelf()','execute') then raise exception 'anonymous access';end if;
 insert into auth.users(id) values(who),(other_id);
 perform set_config('request.jwt.claim.sub',who::text,true);
 set local role authenticated;
 if auth.uid()<>who then raise exception 'claim mismatch';end if;
 saved:=public.witlap_rc1_sync('save',null,doc);
 v:=(saved->>'version')::uuid;
 if v is null or public.witlap_rc1_sync('read',null,null)->'state' is distinct from doc then raise exception 'missing state';end if;
 perform set_config('request.jwt.claim.sub',other_id::text,true);
 if auth.uid()<>other_id or public.witlap_rc1_sync('read',null,null) is not null or public.witlap_rc1_shelf()<>'[]'::jsonb then raise exception 'cross-user read';end if;
 begin
   perform public.witlap_rc1_sync('save',v,doc);
   raise exception 'cross-user write';
 exception when sqlstate 'PT409' then null;end;
 perform set_config('request.jwt.claim.sub',who::text,true);
 perform public.witlap_rc1_sync('save',v,doc);
 begin
   perform public.witlap_rc1_sync('save',v,doc);
   raise exception 'stale writer';
 exception when sqlstate 'PT409' then null;end;
 reset role;
end $test$;
select 'PASS anonymous grants, two temporary auth principals, snapshot roundtrip, cross-read and write isolation, stale token, empty shelf' as result;
rollback;
