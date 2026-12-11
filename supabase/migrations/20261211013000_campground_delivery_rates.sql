alter table public."Listings"
  add column campground_delivery_rates jsonb not null default '[]',
  add column allow_custom_delivery_quote boolean not null default false;

create function public.camper_delivery_options(p_listing uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('rates', campground_delivery_rates, 'allow_quote', allow_custom_delivery_quote)
  from public."Listings"
  where id = p_listing and (owner_id = auth.uid()
    or (marketplace_published_at is not null and marketplace_paused_at is null))
$$;

create function public.set_camper_delivery_options(p_listing uuid, p_rates jsonb, p_allow_quote boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or p_rates is null or jsonb_typeof(p_rates) <> 'array'
     or jsonb_array_length(p_rates) not between 1 and 50 then
    raise exception 'Add between 1 and 50 campgrounds.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_rates) item
    where coalesce(length(btrim(item->>'campground')), 0) not between 1 and 160
       or case when coalesce(item->>'cents', '') ~ '^[0-9]{1,7}$'
          then (item->>'cents')::integer > 1000000 else true end
  ) or (select count(distinct lower(btrim(item->>'campground'))) from jsonb_array_elements(p_rates) item)
       <> jsonb_array_length(p_rates) then
    raise exception 'Enter unique campground names and valid delivery fees.';
  end if;
  update public."Listings"
  set campground_delivery_rates = p_rates, allow_custom_delivery_quote = coalesce(p_allow_quote, false)
  where id = p_listing and owner_id = auth.uid();
  if not found then raise exception 'This camper cannot be changed.'; end if;
end
$$;

create function public.publish_camper_with_delivery(
  p_id uuid, p_title text, p_location text, p_rate numeric, p_description text,
  p_photo_urls text[], p_rates jsonb, p_allow_quote boolean
)
returns void language plpgsql set search_path = ''
as $$
begin
  perform public.publish_camper_with_photos(p_id, p_title, p_location, p_rate, p_description, p_photo_urls);
  perform public.set_camper_delivery_options(p_id, p_rates, p_allow_quote);
end
$$;

create function public.request_priced_campsite_booking(
  p_listing uuid, p_check_in date, p_check_out date, p_campground text, p_campsite text,
  p_expected_nightly_cents integer, p_expected_delivery_cents integer
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  listing public."Listings";
  booking_id uuid;
  saved public.booking_requests;
  campground_name text;
  delivery_cents integer;
begin
  select * into listing from public."Listings" where id = p_listing for share;
  if not found or listing.marketplace_published_at is null or listing.marketplace_paused_at is not null then
    raise exception 'This camper is unavailable for booking.';
  end if;
  select item->>'campground', (item->>'cents')::integer into campground_name, delivery_cents
  from jsonb_array_elements(listing.campground_delivery_rates) item
  where lower(btrim(item->>'campground')) = lower(btrim(p_campground));
  if campground_name is null and not listing.allow_custom_delivery_quote then
    raise exception 'This campground is unavailable for delivery.';
  end if;
  if delivery_cents is distinct from p_expected_delivery_cents
    or round(listing.price_per_night * 100) is distinct from p_expected_nightly_cents::numeric then
    raise exception 'Pricing changed. Refresh the camper list and review the new price.';
  end if;
  booking_id := public.request_campsite_booking(
    p_listing, p_check_in, p_check_out, coalesce(campground_name, p_campground), p_campsite
  );
  select * into strict saved from public.booking_requests where id = booking_id for update;
  if saved.status = 'pending' and saved.delivery_setup_cents is null then
    update public.booking_requests set delivery_setup_cents = delivery_cents where id = booking_id;
  elsif saved.delivery_setup_cents is distinct from delivery_cents then
    raise exception 'A request already exists with a different delivery price. Open Your Stays.';
  end if;
  return booking_id;
end
$$;

revoke all on function public.camper_delivery_options(uuid) from public;
grant execute on function public.camper_delivery_options(uuid) to anon, authenticated;
revoke all on function public.set_camper_delivery_options(uuid,jsonb,boolean),
  public.publish_camper_with_delivery(uuid,text,text,numeric,text,text[],jsonb,boolean),
  public.request_priced_campsite_booking(uuid,date,date,text,text,integer,integer) from public, anon;
grant execute on function public.set_camper_delivery_options(uuid,jsonb,boolean),
  public.publish_camper_with_delivery(uuid,text,text,numeric,text,text[],jsonb,boolean),
  public.request_priced_campsite_booking(uuid,date,date,text,text,integer,integer) to authenticated;

create function public.preserve_booking_delivery_price()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if old.delivery_setup_cents is not null and new.delivery_setup_cents is distinct from old.delivery_setup_cents then
    raise exception 'The delivery price saved on this request cannot be changed.';
  end if;
  return new;
end
$$;

create trigger preserve_booking_delivery_price before update of delivery_setup_cents
on public.booking_requests for each row execute function public.preserve_booking_delivery_price();
