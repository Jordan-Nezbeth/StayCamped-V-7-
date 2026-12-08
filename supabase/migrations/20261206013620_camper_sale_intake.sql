alter table public."Listings" add column marketplace_sale_url text;

create function public.marketplace_camper_sale_links()
returns table (id uuid, sale_url text)
language sql stable security definer set search_path = '' as $$
  select c.id, l.marketplace_sale_url
  from public.marketplace_campers() c
  join public."Listings" l on l.id = c.id
  where l.marketplace_sale_url is not null
$$;

revoke all on function public.marketplace_camper_sale_links() from public;
grant execute on function public.marketplace_camper_sale_links() to anon, authenticated;

create table public.camper_sale_applications (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id),
  camper_name text not null check (length(btrim(camper_name)) between 1 and 120),
  asking_price numeric(10,2) not null check (asking_price between 1 and 999999),
  details text not null check (length(details) <= 1500),
  created_at timestamptz not null default now()
);

alter table public.camper_sale_applications enable row level security;
revoke all on public.camper_sale_applications from public, anon, authenticated;
grant insert (camper_name, asking_price, details) on public.camper_sale_applications to authenticated;
create policy "Owners submit their own sale applications"
  on public.camper_sale_applications for insert to authenticated
  with check (owner_id = auth.uid());
