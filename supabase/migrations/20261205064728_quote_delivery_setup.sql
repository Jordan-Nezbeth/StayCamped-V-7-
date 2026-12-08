alter table public.booking_requests
  add column delivery_setup_cents integer check (delivery_setup_cents between 0 and 1000000);

create function public.confirm_setup_with_quote(p_booking uuid, p_window text, p_delivery_setup_cents integer)
returns text language plpgsql security definer set search_path = '' as $$
declare
  booking public.booking_requests;
begin
  if auth.uid() is null or p_delivery_setup_cents is null
     or p_delivery_setup_cents not between 0 and 1000000 then
    raise exception 'Enter a valid delivery and setup charge.';
  end if;

  select * into booking from public.booking_requests
  where id = p_booking and owner_id = auth.uid() and campground is not null
  for update;
  if not found then raise exception 'This booking cannot be changed.'; end if;

  if booking.status = 'accepted' then
    if booking.delivery_setup_cents is distinct from p_delivery_setup_cents
       or booking.setup_window is distinct from btrim(p_window) then
      raise exception 'The accepted quote cannot be changed.';
    end if;
    return booking.status;
  end if;
  if booking.status <> 'pending' then raise exception 'This booking cannot be changed.'; end if;

  update public.booking_requests
  set delivery_setup_cents = p_delivery_setup_cents
  where id = booking.id;
  return public.confirm_campsite_setup(p_booking, p_window);
end;
$$;

revoke all on function public.confirm_setup_with_quote(uuid,text,integer) from public, anon;
grant execute on function public.confirm_setup_with_quote(uuid,text,integer) to authenticated;
