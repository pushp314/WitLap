-- Run only on empty private staging. Everything including the test identity rolls back.
begin;
set local statement_timeout='15s';
do $test$
declare
 who uuid:=gen_random_uuid(); v uuid; saved jsonb; original jsonb;
 doc jsonb:='{"schema":1,"revision":1,"history":[],"active":null,"focus":[],"practice":{},"memory":{},"guided":false}';
 cardset jsonb; sample jsonb; lap jsonb; answers jsonb;
begin
 if exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal)
    or exists(select 1 from witlap_private.rc1_backups)
    then raise exception 'Non-empty or unexpected staging'; end if;
 -- Use a full synthetic five-card packet supplied by the offline generator.
 sample:=$fixture$__SYNTHETIC_DAY__$fixture$::jsonb;
 cardset:=sample->'cards';
 select jsonb_agg(jsonb_build_object('first',value->'key','final',value->'key','help',false,'reread',false) order by seq)
 into answers from jsonb_array_elements(cardset) with ordinality as cards(value,seq);
 insert into auth.users(id) values(who);
 perform set_config('request.jwt.claim.sub',who::text,true);
 set local role authenticated;
 if auth.uid()<>who then raise exception 'Wrong claim';end if;
 for i in 1..121 loop
    lap:=jsonb_build_object('packet',sample||jsonb_build_object('date',to_char(date '2026-12-29'+i,'YYYY-MM-DD')),
      'phase','done','lines',answers,'locked','','help',false,'reread',false);
    doc:=doc||jsonb_build_object('history',jsonb_build_array(lap)||(doc->'history'),'revision',i,
       'focus',jsonb_build_array(jsonb_build_object('day',20816+i,'a','{"hit":23,"extra":1}'::jsonb,'b','{"hit":22,"extra":1}'::jsonb))||(doc->'focus'));
    if i in (30,31,60,120) then
       saved:=public.witlap_rc1_sync('save',v,doc);
       v:=(saved->>'version')::uuid;
       if v is null or public.witlap_rc1_sync('read',null,null)->'state' is distinct from doc then raise exception 'Recovery mismatch';end if;
       if i=30 then original:=doc#>'{history,-1}';end if;
       if doc#>'{history,-1}' is distinct from original then raise exception 'Archive changed';end if;
    end if;
 end loop;
 begin
   perform public.witlap_rc1_sync('save',v,doc);
   raise exception 'Overflow accepted';
 exception when raise_exception then if sqlerrm<>'snapshot capacity' then raise;end if;end;
 if public.witlap_rc1_sync('read',null,null) is distinct from saved then raise exception 'Rejected update changed history';end if;
 reset role;
end $test$;
select 'PASS staging rollback-only 30 31 60 120 recovery, 121 refused, retained last state' as result;
rollback;
