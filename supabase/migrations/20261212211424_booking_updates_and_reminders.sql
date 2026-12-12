alter table public.booking_request_email_queue drop constraint booking_request_email_queue_recipient_role_check,
  add constraint booking_request_email_queue_recipient_role_check check(recipient_role in ('guest','host','support'));

create or replace function public.enqueue_booking_request_emails()
returns trigger language plpgsql security definer set search_path='' as $$
declare kind text;
begin
  if tg_op='INSERT' then
    if new.status='pending' then kind:='requested'; end if;
  elsif new.status is distinct from old.status and new.status in ('accepted','declined','withdrawn') then
    kind:=new.status;
  elsif new.cancellation_requested_at is not null and old.cancellation_requested_at is null then
    kind:='cancellation_requested';
  end if;
  if kind is not null then
    insert into public.booking_request_email_queue(booking_id,recipient_role,event)
      select new.id,r,kind from unnest(array['guest','host','support']) r on conflict do nothing;
  end if;
  if kind='accepted' then
    insert into public.booking_request_email_queue(booking_id,recipient_role,event,queued_at)
      select new.id,r,e,(d::timestamp + interval '9 hours') at time zone 'America/New_York'
      from unnest(array['guest','host','support']) r
      cross join (values ('week',new.check_in-7),('arrival',new.check_in-1),('departure',new.check_out-1)) as reminders(e,d)
      where ((d::timestamp + interval '9 hours') at time zone 'America/New_York') > now()
      on conflict do nothing;
  end if;
  return new;
end $$;
create or replace trigger queue_booking_request_emails after insert or update of status,cancellation_requested_at on public.booking_requests
for each row execute function public.enqueue_booking_request_emails();

insert into public.booking_request_email_queue(booking_id,recipient_role,event)
select id,'support','requested' from public.booking_requests where status='pending' and check_in>=current_date on conflict do nothing;

create or replace function public.pending_booking_emails()
returns table(booking_id uuid, recipient_role text, event text, email text, camper_title text, check_in date, check_out date, campground text, campsite text, nightly_price numeric, delivery_setup_cents integer, setup_window text)
language sql stable security definer set search_path='' as $$
  select q.booking_id,q.recipient_role,q.event,
    case when q.recipient_role='support' then 'support@staycamped.com' else u.email::text end,
    b.camper_title,b.check_in,b.check_out,b.campground,b.campsite,b.nightly_price,b.delivery_setup_cents,b.setup_window
  from public.booking_request_email_queue q join public.booking_requests b on b.id=q.booking_id
  left join auth.users u on u.id=case q.recipient_role when 'guest' then b.renter_id when 'host' then b.owner_id end
  cross join (select (now() at time zone 'America/New_York')::date as today) t
  where q.sent_at is null and q.queued_at<=now() and (q.recipient_role='support' or (u.email_confirmed_at is not null and u.email is not null))
  and b.check_out>today and case
    when b.cancellation_requested_at is not null then q.event='cancellation_requested'
    when q.event='requested' then b.status='pending' and b.check_in>=today
    when q.event in ('accepted','declined','withdrawn') then b.status=q.event
    when q.event='week' then b.status='accepted' and b.check_in=today+7
    when q.event='arrival' then b.status='accepted' and b.check_in=today+1
    when q.event='departure' then b.status='accepted' and b.check_out=today+1
    else false end
  order by q.queued_at,q.booking_id,q.recipient_role limit 25
$$;
revoke all on function public.pending_booking_emails() from public,anon,authenticated;
grant execute on function public.pending_booking_emails() to service_role;
