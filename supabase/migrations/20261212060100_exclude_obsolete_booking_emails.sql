CREATE OR REPLACE FUNCTION public.pending_booking_emails()
 RETURNS TABLE(booking_id uuid, recipient_role text, event text, email text, camper_title text, check_in date, check_out date, campground text, campsite text, nightly_price numeric, delivery_setup_cents integer, setup_window text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select q.booking_id, q.recipient_role, q.event, u.email::text, b.camper_title,
    b.check_in, b.check_out, b.campground, b.campsite, b.nightly_price,
    b.delivery_setup_cents, b.setup_window
  from public.booking_request_email_queue q
  join public.booking_requests b on b.id = q.booking_id
  join auth.users u on u.id = case when q.recipient_role = 'host' then b.owner_id else b.renter_id end
  where q.sent_at is null and u.email is not null
    and b.check_out > current_date and b.cancellation_requested_by is null
    and ((q.event = 'requested' and b.status = 'pending')
      or (q.event in ('accepted','declined') and q.event = b.status))
  order by q.queued_at, q.booking_id, q.recipient_role, q.event
  limit 25
$function$
