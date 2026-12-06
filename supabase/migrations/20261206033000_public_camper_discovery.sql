create function public.browse_camper_catalog()
returns table (id uuid, title text, location text, price_per_night numeric,
  description text, photo_urls text[], sale_url text, is_owned boolean)
language sql stable security definer set search_path = '' as $$
  select l.id, l.title, l.location, l.price_per_night, l.description,
    case when cardinality(l.marketplace_photo_urls) > 0 then l.marketplace_photo_urls
      when nullif(l.image_url, '') is not null then array[l.image_url]
      else array[]::text[] end,
    l.marketplace_sale_url, coalesce(l.owner_id = auth.uid(), false)
  from public."Listings" l
  where l.owner_id is not null and l.price_per_night > 0
    and l.marketplace_published_at is not null and l.marketplace_paused_at is null
  order by l.title, l.id
$$;

revoke all on function public.browse_camper_catalog() from public;
grant execute on function public.browse_camper_catalog() to anon, authenticated;
