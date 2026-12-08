alter table public."Listings" add column marketplace_paused_at timestamptz;

create function public.host_marketplace_campers()
returns table (id uuid, title text, paused boolean)
language sql stable security definer set search_path = '' as $$
  select l.id, l.title, l.marketplace_paused_at is not null
  from public."Listings" l
  where l.owner_id = auth.uid() and l.marketplace_published_at is not null
  order by l.title, l.id
$$;

create function public.set_marketplace_camper_paused(p_listing uuid, p_paused boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  paused boolean;
begin
  if p_paused is null then raise exception 'Choose a listing status.'; end if;
  update public."Listings"
  set marketplace_paused_at = case when p_paused then coalesce(marketplace_paused_at, now()) end
  where id = p_listing and owner_id = auth.uid() and marketplace_published_at is not null
  returning marketplace_paused_at is not null into paused;
  if not found then raise exception 'This camper listing cannot be changed.'; end if;
  return paused;
end;
$$;

revoke all on function public.host_marketplace_campers() from public, anon;
revoke all on function public.set_marketplace_camper_paused(uuid,boolean) from public, anon;
grant execute on function public.host_marketplace_campers() to authenticated;
grant execute on function public.set_marketplace_camper_paused(uuid,boolean) to authenticated;

create or replace function public.marketplace_campers()
returns table (id uuid, title text, location text, price_per_night numeric)
language sql stable security definer set search_path = '' as $$
  select l.id, l.title, l.location, l.price_per_night
  from public."Listings" l
  where (auth.uid() is null or l.owner_id <> auth.uid())
    and l.owner_id is not null
    and l.marketplace_published_at is not null and l.marketplace_paused_at is null
    and l.price_per_night > 0
  order by l.title, l.id
$$;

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
    (listing_id, renter_id, owner_id, check_in, check_out, nightly_price)
  select id, requester, owner_id, p_check_in, p_check_out, price_per_night
  from public."Listings"
  where id = p_listing and owner_id <> requester and price_per_night > 0
    and marketplace_published_at is not null and marketplace_paused_at is null
  for share
  on conflict (listing_id, renter_id, check_in, check_out) do nothing
  returning id into booking_id;

  if booking_id is null then
    select id into booking_id from public.booking_requests
    where listing_id = p_listing and renter_id = requester
      and check_in = p_check_in and check_out = p_check_out;
  end if;
  if booking_id is null then
    raise exception 'This camper is unavailable for booking.';
  end if;
  return booking_id;
end;
$$;
