create or replace function public.marketplace_campers()
returns table (id uuid, title text, location text, price_per_night numeric)
language sql stable security definer set search_path = '' as $$
  select l.id, l.title, l.location, l.price_per_night
  from public."Listings" l
  where (auth.uid() is null or l.owner_id <> auth.uid())
    and l.owner_id is not null
    and l.marketplace_published_at is not null and l.price_per_night > 0
  order by l.title, l.id
$$;

grant execute on function public.marketplace_campers() to anon;
