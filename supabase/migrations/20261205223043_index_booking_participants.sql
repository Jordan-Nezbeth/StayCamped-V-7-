create index if not exists booking_requests_owner_id_idx
  on public.booking_requests (owner_id);

create index if not exists booking_requests_renter_id_idx
  on public.booking_requests (renter_id);
