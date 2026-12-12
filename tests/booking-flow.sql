-- Run as a database administrator. Fixtures are created and rolled back together.
begin;

do $$
declare
  host_id uuid := gen_random_uuid();
  renter_id uuid := gen_random_uuid();
  camper_id uuid := gen_random_uuid();
  first_booking uuid;
  overlapping_booking uuid;
  adjacent_booking uuid;
  withdrawn_booking uuid;
  arrival date := current_date + 30;
  visible_camper record;
begin
  insert into auth.users (id) values (host_id), (renter_id);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', host_id::text, 'role', 'authenticated', 'is_anonymous', false)::text,
    true
  );
  perform set_config('request.jwt.claim.sub', host_id::text, true);
  perform public.publish_camper_with_photos(
    camper_id,
    'Booking test fixture',
    'Test campground',
    70,
    'Published by the host-flow regression test.',
    array['https://example.com/camper-front.jpg', 'https://example.com/camper-inside.jpg']
  );
  if not exists (
    select 1 from public.host_marketplace_campers()
    where id = camper_id and title = 'Booking test fixture' and paused = false
  ) then
    raise exception 'The host must see the camper after publishing it.';
  end if;

  perform set_config('request.jwt.claim.sub', renter_id::text, true);
  select * into visible_camper from public.browse_camper_catalog() where id = camper_id;
  if not found or visible_camper.is_owned or cardinality(visible_camper.photo_urls) <> 2 then
    raise exception 'A renter must discover the published camper and both photos.';
  end if;
  first_booking := public.request_campsite_booking(camper_id, arrival, arrival + 2, 'Test campground', '12');
  if public.request_campsite_booking(camper_id, arrival, arrival + 2, 'Test campground', '12')
      is distinct from first_booking then
    raise exception 'A retry should return the original booking.';
  end if;
  begin
    perform public.request_campsite_booking(camper_id, arrival, arrival + 2, 'Test campground', '13');
    raise exception 'A retry changed the original campsite.';
  exception when raise_exception then
    if sqlerrm <> 'A request already exists for those dates with different campsite details.' then
      raise;
    end if;
  end;
  if not exists (
    select 1 from public.booking_requests where id = first_booking
      and status = 'pending' and campground = 'Test campground' and campsite = '12'
  ) then
    raise exception 'The request must retain its campground and campsite.';
  end if;
  overlapping_booking := public.request_campsite_booking(camper_id, arrival + 1, arrival + 3, 'Test campground', '15');
  withdrawn_booking := public.request_campsite_booking(camper_id, arrival + 2, arrival + 4, 'Test campground', '16');
  perform public.withdraw_pending_booking(withdrawn_booking);
  perform public.withdraw_pending_booking(withdrawn_booking);
  adjacent_booking := public.request_campsite_booking(camper_id, arrival + 2, arrival + 4, 'Test campground', '17');
  if adjacent_booking = withdrawn_booking or not exists (
    select 1 from public.booking_requests where id = withdrawn_booking and status = 'withdrawn' and campsite = '16'
  ) or not exists (
    select 1 from public.booking_requests where id = adjacent_booking and status = 'pending' and campsite = '17'
  ) then
    raise exception 'After withdrawal, the guest must be able to submit a fresh request for the same dates.';
  end if;

  perform set_config('request.jwt.claim.sub', host_id::text, true);
  if public.set_marketplace_camper_paused(camper_id, true) is distinct from true then
    raise exception 'The host should be able to pause a camper.';
  end if;
  if exists (select 1 from public.browse_camper_catalog() where id = camper_id) then
    raise exception 'A paused camper should be removed from the catalog.';
  end if;
  perform set_config('request.jwt.claim.sub', renter_id::text, true);
  begin
    perform public.request_campsite_booking(camper_id, arrival + 5, arrival + 7, 'Test campground', '18');
    raise exception 'A paused camper accepted a new request.';
  exception when raise_exception then
    if sqlerrm <> 'This camper is unavailable for booking.' then
      raise;
    end if;
  end;
  if public.request_campsite_booking(camper_id, arrival, arrival + 2, 'Test campground', '12')
      is distinct from first_booking then
    raise exception 'A retry for an existing request must still work while paused.';
  end if;
  perform set_config('request.jwt.claim.sub', host_id::text, true);
  if public.confirm_setup_with_quote(first_booking, '3–5 p.m.', 0) is distinct from 'accepted' then
    raise exception 'The host should be able to accept with delivery included.';
  end if;
  if public.confirm_setup_with_quote(first_booking, '3–5 p.m.', 0) is distinct from 'accepted' then
    raise exception 'Retrying the same host confirmation should return the accepted status.';
  end if;
  begin
    perform public.confirm_setup_with_quote(first_booking, '4–6 p.m.', 2000);
    raise exception 'An accepted setup quote was changed.';
  exception when raise_exception then
    if sqlerrm <> 'The accepted quote cannot be changed.' then
      raise;
    end if;
  end;
  if not exists (
    select 1 from public.booking_requests where id = first_booking
      and status = 'accepted' and setup_window = '3–5 p.m.' and delivery_setup_cents = 0
  ) then
    raise exception 'Acceptance must retain the setup window and zero-dollar quote.';
  end if;
  begin
    perform public.confirm_setup_with_quote(overlapping_booking, '3–5 p.m.', 2000);
    raise exception 'The overlapping request was accepted.';
  exception when raise_exception then
    if sqlerrm <> 'An accepted stay already overlaps those dates.' then
      raise;
    end if;
  end;
  if not exists (
    select 1 from public.booking_requests where id = overlapping_booking
      and status = 'pending' and setup_window is null and delivery_setup_cents is null
  ) then
    raise exception 'Overlap rejection must leave the request pending without a quote.';
  end if;
  if public.decide_booking(overlapping_booking, false) is distinct from 'declined' then
    raise exception 'The host should be able to decline a pending request.';
  end if;
  if public.confirm_setup_with_quote(adjacent_booking, '3–5 p.m.', 2000) is distinct from 'accepted' then
    raise exception 'Checkout and check-in on the same date should be allowed.';
  end if;
  if (select count(*) from public.booking_request_email_queue where booking_id=first_booking and event not in ('requested','accepted'))<>12
   or (select count(*) from public.booking_request_email_queue where booking_id=overlapping_booking and event='declined')<>3 then
   raise exception 'Incorrect reminder or decision fanout';
  end if;
  insert into public.booking_events(booking_id,kind,source_id) select first_booking,k,first_booking from unnest(array['payment_success','payment_failure','changed','delivered','completed','refunded','payout','review']) k;
  if (select count(*) from public.booking_request_email_queue where booking_id=first_booking and position(':' in event)>0)<>22 then raise exception 'Bad event routing'; end if;
  if public.claim_booking_mail(first_booking,'support','accepted') is distinct from 1 or public.claim_booking_mail(first_booking,'support','accepted') is not null then raise exception 'Invalid claim'; end if;
  if not public.finish_booking_mail(first_booking,'support','accepted',1,null,'http_429') or public.claim_booking_mail(first_booking,'support','accepted') is not null then raise exception 'Retry backoff failed'; end if;
  if public.set_marketplace_camper_paused(camper_id, false) is distinct from false then
    raise exception 'The host should be able to resume a camper.';
  end if;
  if not exists (select 1 from public.browse_camper_catalog() where id = camper_id) then
    raise exception 'Resuming a camper should restore it to the catalog.';
  end if;

  perform set_config('request.jwt.claim.sub', renter_id::text, true);
  if public.request_booking_cancellation(first_booking) is distinct from 'guest' then
    raise exception 'The guest should be able to request cancellation.';
  end if;
  perform set_config('request.jwt.claim.sub', host_id::text, true);
  if public.request_booking_cancellation(first_booking) is distinct from 'guest'
      or public.request_booking_cancellation(adjacent_booking) is distinct from 'host' then
    raise exception 'Cancellation must retain the first requester and allow the host to initiate a request.';
  end if;
  if not exists (
    select 1 from public.booking_requests where id = first_booking
      and status = 'accepted' and cancellation_requested_at is not null and cancellation_requested_by = 'guest'
  ) then
    raise exception 'A cancellation request must keep the dates reserved until resolved.';
  end if;
end;
$$;

rollback;

select 'Booking flow passed' as result;

