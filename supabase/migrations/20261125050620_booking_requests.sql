create extension if not exists btree_gist;

create table public.booking_requests (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public."Listings"(id),
  renter_id uuid not null references auth.users(id),
  owner_id uuid not null references auth.users(id),
  check_in date not null,
  check_out date not null,
  nightly_price numeric not null check (nightly_price > 0),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check (check_out > check_in),
  check (renter_id <> owner_id),
  unique (listing_id, renter_id, check_in, check_out),
  exclude using gist (
    listing_id with =,
    daterange(check_in, check_out, '[)') with &&
  ) where (status = 'accepted')
);

alter table public.booking_requests enable row level security;
revoke all on public.booking_requests from anon, authenticated;
grant select on public.booking_requests to authenticated;

create policy booking_participants_can_read on public.booking_requests
  for select to authenticated
  using ((select auth.uid()) in (owner_id, renter_id));

create function public.request_booking(p_listing uuid, p_check_in date, p_check_out date)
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

create function public.decide_booking(p_booking uuid, p_accept boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  decision text;
  requested_status text := case when p_accept then 'accepted' else 'declined' end;
begin
  if auth.uid() is null or p_accept is null then
    raise exception 'Sign in and choose a booking decision.';
  end if;

  update public.booking_requests
  set status = requested_status, decided_at = now()
  where id = p_booking and owner_id = auth.uid() and status = 'pending'
    and (not p_accept or check_in >= current_date)
  returning status into decision;

  if decision is null then
    select status into decision from public.booking_requests
    where id = p_booking and owner_id = auth.uid() and status = requested_status;
  end if;
  if decision is null then
    raise exception 'This booking cannot be changed.';
  end if;
  return decision;
exception when exclusion_violation then
  raise exception 'An accepted stay already overlaps those dates.';
end;
$$;

revoke all on function public.request_booking(uuid, date, date) from public, anon;
revoke all on function public.decide_booking(uuid, boolean) from public, anon;
grant execute on function public.request_booking(uuid, date, date) to authenticated;
grant execute on function public.decide_booking(uuid, boolean) to authenticated;
