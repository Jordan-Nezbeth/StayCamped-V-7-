create unique index booking_requests_active_dates_unique
  on public.booking_requests (listing_id, renter_id, check_in, check_out)
  where status <> 'withdrawn';

alter table public.booking_requests
  drop constraint booking_requests_listing_id_renter_id_check_in_check_out_key;

create or replace function public.request_booking(p_listing uuid, p_check_in date, p_check_out date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  requester uuid := auth.uid();
  booking_id uuid;
begin
  if requester is null or p_check_in is null or p_check_out is null
     or p_check_in < current_date or p_check_out <= p_check_in then
    raise exception 'Sign in and choose valid stay dates.';
  end if;

  insert into public.booking_requests
    (listing_id, renter_id, owner_id, check_in, check_out, nightly_price, camper_title)
  select id, requester, owner_id, p_check_in, p_check_out, price_per_night, nullif(btrim(title), '')
  from public."Listings"
  where id = p_listing and owner_id <> requester and price_per_night > 0
    and marketplace_published_at is not null and marketplace_paused_at is null
  for share
  on conflict (listing_id, renter_id, check_in, check_out) where status <> 'withdrawn' do nothing
  returning id into booking_id;

  if booking_id is null then
    select id into booking_id from public.booking_requests
    where listing_id = p_listing and renter_id = requester
      and check_in = p_check_in and check_out = p_check_out and status <> 'withdrawn';
  end if;
  if booking_id is null then
    raise exception 'This camper is unavailable for booking.';
  end if;
  return booking_id;
end;
$$;
