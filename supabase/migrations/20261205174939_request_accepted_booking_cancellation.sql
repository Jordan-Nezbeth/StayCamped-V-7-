alter table public.booking_requests
  add column cancellation_requested_at timestamptz,
  add column cancellation_requested_by text check (cancellation_requested_by in ('guest', 'host')),
  add constraint booking_cancellation_request_pair
    check ((cancellation_requested_at is null) = (cancellation_requested_by is null));

create function public.request_booking_cancellation(p_booking uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  participant uuid := auth.uid();
  requested_by text;
begin
  update public.booking_requests
  set cancellation_requested_at = now(),
      cancellation_requested_by = case when renter_id = participant then 'guest' else 'host' end
  where id = p_booking and participant in (renter_id, owner_id)
    and status = 'accepted' and cancellation_requested_at is null and check_out > current_date
  returning cancellation_requested_by into requested_by;

  if requested_by is null then
    select cancellation_requested_by into requested_by
    from public.booking_requests
    where id = p_booking and participant in (renter_id, owner_id) and status = 'accepted';
  end if;
  if requested_by is null then
    raise exception 'A cancellation request is unavailable for this booking.';
  end if;
  return requested_by;
end;
$$;

revoke all on function public.request_booking_cancellation(uuid) from public, anon;
grant execute on function public.request_booking_cancellation(uuid) to authenticated;
