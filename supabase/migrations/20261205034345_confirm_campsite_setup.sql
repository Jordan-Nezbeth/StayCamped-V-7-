alter table public.booking_requests
  add column campground text check (char_length(campground) between 1 and 160),
  add column campsite text check (char_length(campsite) between 1 and 80),
  add column setup_window text check (char_length(setup_window) between 1 and 160),
  add constraint booking_requires_campsite_pair check ((campground is null) = (campsite is null)),
  add constraint booking_requires_setup_confirmation check (
    status <> 'accepted' or campground is null or setup_window is not null
  );

create function public.request_campsite_booking(
  p_listing uuid, p_check_in date, p_check_out date, p_campground text, p_campsite text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  booking_id uuid;
  saved public.booking_requests;
begin
  if coalesce(char_length(btrim(p_campground)), 0) not between 1 and 160
     or coalesce(char_length(btrim(p_campsite)), 0) not between 1 and 80 then
    raise exception 'Enter the campground name and campsite number.';
  end if;

  booking_id := public.request_booking(p_listing, p_check_in, p_check_out);
  update public.booking_requests
  set campground = btrim(p_campground), campsite = btrim(p_campsite)
  where id = booking_id and renter_id = auth.uid() and status = 'pending' and campground is null;

  select * into strict saved from public.booking_requests
  where id = booking_id and renter_id = auth.uid();

  if saved.campground is distinct from btrim(p_campground)
     or saved.campsite is distinct from btrim(p_campsite) then
    raise exception 'A request already exists for those dates with different campsite details.';
  end if;
  return booking_id;
end;
$$;

create function public.confirm_campsite_setup(p_booking uuid, p_window text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  saved public.booking_requests;
begin
  if auth.uid() is null or coalesce(char_length(btrim(p_window)), 0) not between 1 and 160 then
    raise exception 'Enter a delivery and setup window.';
  end if;

  update public.booking_requests
  set setup_window = btrim(p_window)
  where id = p_booking and owner_id = auth.uid() and status = 'pending' and campground is not null
  returning * into saved;

  if not found then
    select * into saved from public.booking_requests
    where id = p_booking and owner_id = auth.uid() and status = 'accepted';
    if not found or saved.setup_window is distinct from btrim(p_window) then
      raise exception 'This booking cannot be changed.';
    end if;
    return saved.status;
  end if;
  return public.decide_booking(p_booking, true);
end;
$$;

revoke all on function public.request_campsite_booking(uuid,date,date,text,text) from public, anon;
revoke all on function public.confirm_campsite_setup(uuid,text) from public, anon;
grant execute on function public.request_campsite_booking(uuid,date,date,text,text) to authenticated;
grant execute on function public.confirm_campsite_setup(uuid,text) to authenticated;
