begin;
create table public.beta_signups (
  email text primary key check (char_length(email) between 5 and 254 and email = lower(btrim(email))),
  consent_version text not null default 'beta-18-v1',
  requested_at timestamptz not null default now()
);
alter table public.beta_signups enable row level security;
revoke all on public.beta_signups from public, anon, authenticated, service_role;
grant insert, select on public.beta_signups to service_role;
comment on table public.beta_signups is 'Beta requests only. No answers. A request does not verify inbox ownership.';
commit;
