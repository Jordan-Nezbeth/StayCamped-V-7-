alter table public."Listings"
  add column marketplace_photo_urls text[] not null default '{}';

create function public.marketplace_camper_cards()
returns table (id uuid, title text, location text, price_per_night numeric,
  description text, photo_urls text[])
language sql stable security definer set search_path = '' as $$
  select c.id, c.title, c.location, c.price_per_night, l.description,
    case when cardinality(l.marketplace_photo_urls) > 0 then l.marketplace_photo_urls
      when nullif(l.image_url, '') is not null then array[l.image_url]
      else array[]::text[] end
  from public.marketplace_campers() c
  join public."Listings" l on l.id = c.id
  order by c.title, c.id
$$;

revoke all on function public.marketplace_camper_cards() from public;
grant execute on function public.marketplace_camper_cards() to anon, authenticated;

create function public.publish_camper_with_photos(
  p_id uuid, p_title text, p_location text, p_rate numeric,
  p_description text, p_photo_urls text[]
) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform public.publish_marketplace_camper(p_id, p_title, p_location, p_rate, p_description);
  perform public.set_marketplace_camper_photos(p_id, p_photo_urls);
end
$$;

create function public.set_marketplace_camper_photos(p_id uuid, p_photo_urls text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_photo_urls is null or cardinality(p_photo_urls) > 6
    or exists (select 1 from unnest(p_photo_urls) url
      where url is null or length(url) > 2000 or url !~ '^https://[^[:space:]]+$') then
    raise exception 'Enter up to six HTTPS photo links.';
  end if;

  update public."Listings" set marketplace_photo_urls = p_photo_urls
  where id = p_id and owner_id = auth.uid() and marketplace_published_at is not null;
  if not found then raise exception 'This camper cannot be changed.'; end if;
end
$$;

revoke all on function public.publish_camper_with_photos(uuid, text, text, numeric, text, text[]) from public, anon;
revoke all on function public.set_marketplace_camper_photos(uuid, text[]) from public, anon;
grant execute on function public.publish_camper_with_photos(uuid, text, text, numeric, text, text[]) to authenticated;
grant execute on function public.set_marketplace_camper_photos(uuid, text[]) to authenticated;
