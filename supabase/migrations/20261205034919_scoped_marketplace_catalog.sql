alter table public."Listings" add column marketplace_published_at timestamptz;

create function public.publish_marketplace_camper(
  p_id uuid, p_title text, p_location text, p_rate numeric, p_description text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  host_id uuid := auth.uid();
  listing_id uuid;
begin
  if host_id is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true' then
    raise exception 'Sign in with a verified account to publish a camper.';
  end if;
  if p_id is null
     or coalesce(char_length(btrim(p_title)), 0) not between 1 and 120
     or coalesce(char_length(btrim(p_location)), 0) not between 1 and 160
     or p_rate is null or p_rate not between .01 and 10000
     or p_rate <> round(p_rate, 2)
     or coalesce(char_length(p_description), 0) > 1500 then
    raise exception 'Check the camper name, delivery area, description and nightly rate.';
  end if;

  insert into public."Listings" (
    id, owner_id, title, location, price_per_night, description, marketplace_published_at
  ) values (
    p_id, host_id, btrim(p_title), btrim(p_location), p_rate, btrim(p_description), now()
  )
  on conflict (id) do nothing
  returning id into listing_id;

  if listing_id is null then
    select id into listing_id from public."Listings"
    where id = p_id and owner_id = host_id and marketplace_published_at is not null
      and title = btrim(p_title) and location = btrim(p_location) and price_per_night = p_rate
      and description is not distinct from btrim(p_description);
  end if;
  if listing_id is null then raise exception 'The listing could not be published.'; end if;
  return listing_id;
end;
$$;

create function public.marketplace_campers()
returns table (id uuid, title text, location text, price_per_night numeric)
language sql stable security definer set search_path = '' as $$
  select l.id, l.title, l.location, l.price_per_night
  from public."Listings" l
  where auth.uid() is not null and l.owner_id <> auth.uid()
    and l.marketplace_published_at is not null and l.price_per_night > 0
  order by l.title, l.id
$$;

revoke all on function public.publish_marketplace_camper(uuid,text,text,numeric,text) from public, anon;
revoke all on function public.marketplace_campers() from public, anon;
grant execute on function public.publish_marketplace_camper(uuid,text,text,numeric,text) to authenticated;
grant execute on function public.marketplace_campers() to authenticated;
