-- The request queue may already exist on the pilot database.
create table if not exists public.booking_request_email_queue (
  booking_id uuid not null references public.booking_requests(id) on delete cascade,
  recipient_role text not null check (recipient_role in ('host', 'guest')),
  queued_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (booking_id, recipient_role)
);
alter table public.booking_request_email_queue enable row level security;
revoke all on public.booking_request_email_queue from public, anon, authenticated;
grant select, update on public.booking_request_email_queue to service_role;

alter table public.booking_request_email_queue
  add column if not exists event text not null default 'requested';
alter table public.booking_request_email_queue drop constraint booking_request_email_queue_pkey;
alter table public.booking_request_email_queue add primary key (booking_id, recipient_role, event);

create or replace function public.enqueue_booking_request_emails()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'pending' then
      insert into public.booking_request_email_queue (booking_id, recipient_role)
      values (new.id, 'host'), (new.id, 'guest') on conflict do nothing;
    end if;
  elsif new.status in ('accepted', 'declined') and new.status is distinct from old.status then
    insert into public.booking_request_email_queue (booking_id, recipient_role, event)
    values (new.id, 'guest', new.status) on conflict do nothing;
  end if;
  return new;
end
$$;
revoke all on function public.enqueue_booking_request_emails() from public, anon, authenticated;
drop trigger if exists queue_booking_request_emails on public.booking_requests;
create trigger queue_booking_request_emails after insert or update of status on public.booking_requests
for each row execute function public.enqueue_booking_request_emails();

create function public.pending_booking_emails()
returns table (
  booking_id uuid, recipient_role text, event text, email text, camper_title text,
  check_in date, check_out date, campground text, campsite text, nightly_price numeric,
  delivery_setup_cents integer, setup_window text
)
language sql stable security definer set search_path = ''
as $$
  select q.booking_id, q.recipient_role, q.event, u.email::text, b.camper_title,
    b.check_in, b.check_out, b.campground, b.campsite, b.nightly_price,
    b.delivery_setup_cents, b.setup_window
  from public.booking_request_email_queue q
  join public.booking_requests b on b.id = q.booking_id
  join auth.users u on u.id = case when q.recipient_role = 'host' then b.owner_id else b.renter_id end
  where q.sent_at is null and u.email is not null
  order by q.queued_at, q.booking_id, q.recipient_role, q.event
  limit 25
$$;
revoke all on function public.pending_booking_emails() from public, anon, authenticated;
grant execute on function public.pending_booking_emails() to service_role;
