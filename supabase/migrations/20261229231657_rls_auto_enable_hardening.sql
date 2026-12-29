-- Reconcile Supabase's public.rls_auto_enable() event-trigger function privileges.
-- Production (npkqqghuqrfftumsvbkg) previously had this hardening applied out-of-band;
-- this migration brings the state under version control and applies cleanly across
-- fresh, staging, and production databases.
-- Does not modify the function definition or the ensure_rls event trigger.
begin;
do $$
declare
  fn regprocedure := pg_catalog.to_regprocedure('public.rls_auto_enable()');
begin
  if fn is null then
    return;
  end if;

  if pg_catalog.pg_get_function_result(fn) <> 'event_trigger' then
    raise exception 'Unexpected return type for public.rls_auto_enable(): %',
      pg_catalog.pg_get_function_result(fn);
  end if;

  revoke execute on function public.rls_auto_enable() from public;

  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    revoke execute on function public.rls_auto_enable() from anon;
  end if;

  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    revoke execute on function public.rls_auto_enable() from authenticated;
  end if;
end;
$$;
commit;
