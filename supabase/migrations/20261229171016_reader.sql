-- Empty book catalogue and per-page access only. Apply on staging first.
-- Never expose this schema through the Data API. No client grants on tables.
begin;
create schema witlap_private;
revoke all on schema witlap_private from public, anon, authenticated;
grant usage on schema witlap_private to authenticated;

create table witlap_private.books (
  slug text primary key check(slug ~ '^[a-z0-9-]{1,96}$'),
  title text not null check(length(title) between 1 and 200),
  price_paise integer not null check(price_paise > 0),
  currency text not null default 'INR' check(currency='INR'),
  page_count integer not null check(page_count between 1 and 5000),
  published boolean not null default false
);
create table witlap_private.book_pages (
  book_slug text not null references witlap_private.books(slug),
  page_no integer not null check(page_no between 1 and 5000),
  body text not null check(length(btrim(body)) between 1 and 12000),
  primary key(book_slug, page_no)
);
create table witlap_private.orders (
  id uuid primary key default gen_random_uuid(),
  buyer uuid not null references auth.users(id),
  book_slug text not null references witlap_private.books(slug),
  request_id uuid not null,
  amount_paise integer not null check(amount_paise > 0),
  currency text not null default 'INR' check(currency='INR'),
  provider_order text unique,
  provider_payment text unique,
  state text not null default 'pending'
    check(state in ('pending','captured','refunded','disputed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(buyer, request_id),
  unique(id, buyer, book_slug),
  check(state <> 'captured' or
    (provider_order is not null and provider_payment is not null))
);
create unique index one_active_purchase on witlap_private.orders(buyer,book_slug)
  where state in ('pending','captured','disputed');
create table witlap_private.payment_events (
  event_id text primary key,
  order_id uuid not null references witlap_private.orders(id),
  kind text not null,
  received_at timestamptz not null default now()
);
create index events_per_order on witlap_private.payment_events(order_id);
create table witlap_private.entitlements (
  order_id uuid primary key,
  buyer uuid not null,
  book_slug text not null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  foreign key(order_id, buyer, book_slug)
    references witlap_private.orders(id,buyer,book_slug)
);
create index reader_lookup on witlap_private.entitlements(buyer,book_slug)
  where revoked_at is null;

alter table witlap_private.books enable row level security;
alter table witlap_private.book_pages enable row level security;
alter table witlap_private.orders enable row level security;
alter table witlap_private.payment_events enable row level security;
alter table witlap_private.entitlements enable row level security;
revoke all on all tables in schema witlap_private from public, anon, authenticated;

-- Keep the privileged function out of exposed schemas. Authorisation is checked
-- for every page, even if the person could read the preceding page.
create function witlap_private.authorised_page(text, integer)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('body',p.body,'total',b.page_count)
  from witlap_private.books b
  join witlap_private.book_pages p on p.book_slug=b.slug
  where b.slug=$1 and b.published and p.page_no=$2 and $2 between 1 and b.page_count
    and exists (
      select 1 from witlap_private.entitlements e
      join witlap_private.orders o on o.id=e.order_id
      where e.buyer=(select auth.uid()) and e.book_slug=b.slug
        and e.revoked_at is null and o.state='captured'
    )
$$;
revoke all on function witlap_private.authorised_page(text,integer) from public, anon, authenticated;
grant execute on function witlap_private.authorised_page(text,integer) to authenticated;

-- Volatile prevents PostgREST from exposing a GET route for this RPC.
create function public.read_book_page(book_slug text, page_no integer)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
begin
  perform set_config('response.headers','[{"Cache-Control":"private, no-store"}]',true);
  return witlap_private.authorised_page($1,$2);
end;
$$;
revoke all on function public.read_book_page(text,integer) from public, anon, authenticated;
grant execute on function public.read_book_page(text,integer) to authenticated;
commit;
