-- RC1 additive, staging only. Never put this schema on the PostgREST exposure list.
create table witlap_private.rc1_backups (
  owner uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  version uuid not null default gen_random_uuid(),
  updated timestamptz not null default clock_timestamp(),
  state jsonb not null check (
    (jsonb_typeof(state)='object' and state->'schema'='1'::jsonb
     and jsonb_typeof(state->'revision')='number' and (state->>'revision')::bigint>=0
     and state ? 'active' and jsonb_typeof(state->'active') in ('object','null')
     and jsonb_array_length(state->'history')<=30 and jsonb_array_length(state->'focus')<=30
     and jsonb_typeof(state->'practice')='object' and jsonb_typeof(state->'memory')='object'
     and jsonb_typeof(state->'guided')='boolean'
     and state - array['schema','revision','active','history','focus','practice','memory','guided','studying','lessons']::text[]='{}'::jsonb
     and octet_length(state::text)<=262144) is true
  )
);
alter table witlap_private.rc1_backups enable row level security;
revoke all on witlap_private.rc1_backups from public,anon,authenticated,service_role;
create policy rc1_owner on witlap_private.rc1_backups to authenticated
 using(owner=(select auth.uid())) with check(owner=(select auth.uid()));
grant select,insert(state),update(state) on witlap_private.rc1_backups to authenticated;

-- Backups are personal recovery copies, never trusted assessment or entitlement evidence.
create function witlap_private.rc1_guard() returns trigger language plpgsql
 security invoker set search_path='' as $$
declare prior jsonb; replacement jsonb; n int; field text;
begin
 if tg_op='UPDATE' then
   foreach field in array array['history','focus'] loop
    for prior in select value from jsonb_array_elements(old.state->field) loop
     if not (new.state->field @> jsonb_build_array(prior)) then raise exception 'protected history conflict';end if;
    end loop;
   end loop;
   prior:=old.state->'active';
   if prior <> 'null'::jsonb then
     select value into replacement from jsonb_array_elements((new.state->'history')||jsonb_build_array(new.state->'active'))
       where value->'packet'=prior->'packet' limit 1;
     if replacement is null then raise exception 'open lap conflict';end if;
     n:=jsonb_array_length(prior->'lines');
     for i in 0..n-1 loop
       if prior->'lines'->i is distinct from replacement->'lines'->i then raise exception 'answer conflict';end if;
     end loop;
     if prior->>'locked'<>'' and prior->>'locked' is distinct from coalesce(replacement->'lines'->n->>'first',replacement->>'locked')
       then raise exception 'first lock conflict';end if;
   end if;
   new.version:=gen_random_uuid();new.updated:=clock_timestamp();
 end if;
 return new;
end $$;
revoke all on function witlap_private.rc1_guard() from public,anon,authenticated;
create trigger rc1_guard before update on witlap_private.rc1_backups for each row execute function witlap_private.rc1_guard();

create function public.witlap_rc1_sync(op text,expected uuid,doc jsonb)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare row_data witlap_private.rc1_backups%rowtype;
begin
 perform set_config('response.headers','[{"Cache-Control":"private, no-store"}]',true);
 if auth.uid() is null then raise exception 'sign-in required';end if;
 if op='read' and doc is null and expected is null then
   select * into row_data from witlap_private.rc1_backups where owner=auth.uid();
   if not found then return null;end if;
 elsif op='save' and doc is not null then
   if expected is null then
     insert into witlap_private.rc1_backups(state) values(doc) on conflict(owner) do nothing returning * into row_data;
   else
     update witlap_private.rc1_backups set state=doc where owner=auth.uid() and version=expected returning * into row_data;
   end if;
   if not found then raise sqlstate 'PT409' using message='backup conflict';end if;
 else raise exception 'unsupported operation';end if;
 return to_jsonb(row_data)-'owner';
end $$;
revoke all on function public.witlap_rc1_sync(text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.witlap_rc1_sync(text,uuid,jsonb) to authenticated;

-- An edition has its own V4 reader slug. A seal fixes the pages, amount and title.
create table witlap_private.rc1_editions (
 slug text primary key references witlap_private.books(slug),
 work text not null check(work ~ '^[a-z0-9-]{1,80}$'),
 edition int not null check(edition>0),
 digest text not null check(digest ~ '^[0-9a-f]{64}$'),
 unique(work,edition)
);
alter table witlap_private.rc1_editions enable row level security;
revoke all on witlap_private.rc1_editions from public,anon,authenticated,service_role;
create function witlap_private.rc1_seal() returns trigger language plpgsql security invoker set search_path='' as $$
declare b witlap_private.books%rowtype; pages jsonb; total int; lastpage int;
begin
 if tg_table_name='rc1_editions' then
   if tg_op<>'INSERT' then raise exception 'sealed edition';end if;
   select * into strict b from witlap_private.books where slug=new.slug for update;
   select count(*),max(page_no),jsonb_agg(body order by page_no) into total,lastpage,pages
     from witlap_private.book_pages where book_slug=new.slug;
   if total<>b.page_count or lastpage<>total or b.published or new.digest is distinct from
      encode(sha256(convert_to(jsonb_build_array(b.slug,b.title,b.price_paise,b.currency,pages)::text,'UTF8')),'hex')
      then raise exception 'edition mismatch';end if;
 elsif tg_table_name='books' then
   if exists(select from witlap_private.rc1_editions where slug=old.slug)
     and (tg_op='DELETE' or to_jsonb(old)-'published' <> to_jsonb(new)-'published') then raise exception 'sealed edition';end if;
 else
   if tg_op<>'INSERT' then
    perform 1 from witlap_private.books where slug=old.book_slug for update;
    if exists(select from witlap_private.rc1_editions where slug=old.book_slug) then raise exception 'sealed edition';end if;
   end if;
   if tg_op<>'DELETE' then
    perform 1 from witlap_private.books where slug=new.book_slug for update;
    if exists(select from witlap_private.rc1_editions where slug=new.book_slug) then raise exception 'sealed edition';end if;
   end if;
 end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;
revoke all on function witlap_private.rc1_seal() from public,anon,authenticated;
create trigger rc1_seal before insert or update or delete on witlap_private.rc1_editions for each row execute function witlap_private.rc1_seal();
create trigger rc1_protect_book before update or delete on witlap_private.books for each row execute function witlap_private.rc1_seal();
create trigger rc1_protect_page before insert or update or delete on witlap_private.book_pages for each row execute function witlap_private.rc1_seal();

create function witlap_private.rc1_catalogue() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('slug',e.slug,'title',b.title,'edition',e.edition,'total',b.page_count)
 order by e.work,e.edition desc),'[]'::jsonb)
 from witlap_private.rc1_editions e join witlap_private.books b using(slug)
 where b.published and exists(select from witlap_private.entitlements t join witlap_private.orders o on o.id=t.order_id
   where t.book_slug=e.slug and t.buyer=auth.uid() and t.revoked_at is null and o.state='captured')
$$;
create function public.witlap_rc1_shelf() returns jsonb language plpgsql volatile security invoker set search_path='' as $$
begin
 perform set_config('response.headers','[{"Cache-Control":"private, no-store"}]',true);
 return witlap_private.rc1_catalogue();
end $$;
revoke all on function witlap_private.rc1_catalogue(),public.witlap_rc1_shelf() from public,anon,authenticated,service_role;
grant execute on function witlap_private.rc1_catalogue(),public.witlap_rc1_shelf() to authenticated;
