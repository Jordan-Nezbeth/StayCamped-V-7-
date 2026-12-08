alter table public.booking_requests
  add constraint accepted_campsite_booking_has_quote check (
    status <> 'accepted'
    or campground is null
    or (nullif(btrim(setup_window), '') is not null and delivery_setup_cents is not null)
  );
