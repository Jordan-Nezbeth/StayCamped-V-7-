alter table public.booking_requests
  drop constraint booking_requests_status_check,
  add constraint booking_requests_status_check
    check (status in ('pending', 'accepted', 'declined', 'withdrawn'));

create function public.withdraw_pending_booking(p_booking uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  requester uuid := auth.uid();
begin
  update public.booking_requests
  set status = 'withdrawn', decided_at = now()
  where id = p_booking and renter_id = requester and status = 'pending';

  if not found and not exists (
    select 1 from public.booking_requests
    where id = p_booking and renter_id = requester and status = 'withdrawn'
  ) then
    raise exception 'Only your pending requests can be withdrawn.';
  end if;
end;
$$;

revoke all on function public.withdraw_pending_booking(uuid) from public, anon;
grant execute on function public.withdraw_pending_booking(uuid) to authenticated;
