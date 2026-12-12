alter table public.booking_request_email_queue
 add column attempts int not null default 0,
 add column retry_at timestamptz,
 add column provider_id text,
 add column failure_code text,
 add column escalated_at timestamptz;

create table public.booking_mail_log(
 id bigint generated always as identity primary key,
 booking_id uuid not null references public.booking_requests on delete cascade,
 recipient_role text not null, event text not null, attempt int not null,
 logged_at timestamptz not null default now(), provider_id text, failure_code text
);
alter table public.booking_mail_log enable row level security;
revoke all on public.booking_mail_log from public,anon,authenticated;
grant select on public.booking_mail_log to service_role;

-- Only trusted integrations may record verified external events.
create table public.booking_events(
 booking_id uuid not null references public.booking_requests on delete cascade,
 kind text not null check(kind in ('payment_success','payment_failure','changed','delivered','completed','cancelled','refunded','payout','review')),
 source_id uuid not null, occurred_at timestamptz not null default now(),
 primary key(booking_id,kind,source_id)
);
alter table public.booking_events enable row level security;
revoke all on public.booking_events from public,anon,authenticated;
grant select,insert on public.booking_events to service_role;
grant select on public.booking_events to authenticated;
create policy participants_read_events on public.booking_events for select to authenticated using (
 kind <> 'payout' and exists (select 1 from public.booking_requests b where b.id=booking_id and (select auth.uid()) in (b.owner_id,b.renter_id))
);
create function public.queue_verified_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.booking_request_email_queue(booking_id,recipient_role,event)
 select new.booking_id,r,new.kind||':'||new.source_id from unnest(case new.kind
 when 'payout' then array['host','support'] when 'review' then array['guest','host']
 else array['guest','host','support'] end) r on conflict do nothing;
 return new;
end $$;
revoke all on function public.queue_verified_event() from public,anon,authenticated;
create trigger enqueue_verified_event after insert on public.booking_events for each row execute function public.queue_verified_event();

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
      from unnest(array['guest','host']) r
      cross join (values ('week',new.check_in-7),('arrival',new.check_in-1),('departure',new.check_out-1),('three_days',new.check_in-3),('today',new.check_in),('followup',new.check_out+1)) as reminders(e,d)
      where ((d::timestamp + interval '9 hours') at time zone 'America/New_York') > now()
      on conflict do nothing;
  end if;
  return new;
end $$;
create or replace function public.pending_booking_emails()
returns table(booking_id uuid, recipient_role text, event text, email text, camper_title text, check_in date, check_out date, campground text, campsite text, nightly_price numeric, delivery_setup_cents integer, setup_window text)
language sql stable security definer set search_path='' as $$
  select q.booking_id,q.recipient_role,q.event,
    case when q.recipient_role='support' then 'support@staycamped.com' else u.email::text end,
    b.camper_title,b.check_in,b.check_out,b.campground,b.campsite,b.nightly_price,b.delivery_setup_cents,b.setup_window
  from public.booking_request_email_queue q join public.booking_requests b on b.id=q.booking_id
  left join auth.users u on u.id=case q.recipient_role when 'guest' then b.renter_id when 'host' then b.owner_id end
  cross join (select (now() at time zone 'America/New_York')::date as today) t
  where q.sent_at is null and q.queued_at<=now() and q.attempts<6 and coalesce(q.retry_at,q.queued_at)<=now() and (q.recipient_role='support' or (u.email_confirmed_at is not null and u.email is not null))
  and case
    when position(':' in q.event)>0 then q.queued_at>now()-interval '24 hours' and (
      split_part(q.event,':',1)<>'payment_failure' or not exists(select 1 from public.booking_events e where e.booking_id=q.booking_id and e.kind='payment_success'))
    when exists(select 1 from public.booking_events e where e.booking_id=q.booking_id and e.kind='cancelled') then false
    when b.cancellation_requested_at is not null then q.event='cancellation_requested'
    when q.event='followup' then b.status='accepted' and b.check_out=today-1 and q.recipient_role<>'support'
    when b.check_out<=today then false
    when q.event='requested' then b.status='pending' and b.check_in>=today
    when q.event in ('accepted','declined','withdrawn') then b.status=q.event
    when q.recipient_role='support' then false
    when exists(select 1 from public.booking_events e where e.booking_id=q.booking_id and e.kind='completed') then false
    when q.event='today' then b.status='accepted' and b.check_in=today
    when q.event='three_days' then b.status='accepted' and b.check_in=today+3
    when q.event='week' then b.status='accepted' and b.check_in=today+7
    when q.event='arrival' then b.status='accepted' and b.check_in=today+1
    when q.event='departure' then b.status='accepted' and b.check_out=today+1
    else false end
  order by q.queued_at,q.booking_id,q.recipient_role limit 25
$$;
revoke all on function public.pending_booking_emails() from public,anon,authenticated;
grant execute on function public.pending_booking_emails() to service_role;

create function public.claim_booking_mail(bid uuid,recipient text,kind text) returns int language sql security definer set search_path='' as $$
 update public.booking_request_email_queue q set attempts=attempts+1,retry_at=now()+interval '5 minutes',
 escalated_at=case when attempts=5 then now() end
 where q.booking_id=bid and q.recipient_role=recipient and q.event=kind and q.sent_at is null
 and coalesce(q.retry_at,q.queued_at)<=now() and q.attempts<6
 and exists(select 1 from public.pending_booking_emails() p where p.booking_id=bid and p.recipient_role=recipient and p.event=kind)
 returning attempts
$$;
create function public.finish_booking_mail(bid uuid,recipient text,kind text,n int,provider text,failure text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update public.booking_request_email_queue set provider_id=provider,failure_code=failure,
 sent_at=case when provider is not null then now() end,
 retry_at=case when provider is null then now()+make_interval(mins=>(1<<n)) end,
 escalated_at=case when provider is null and n>=6 then now() end
 where booking_id=bid and recipient_role=recipient and event=kind and attempts=n and sent_at is null;
 if not found then return false; end if;
 insert into public.booking_mail_log(booking_id,recipient_role,event,attempt,provider_id,failure_code)
 values(bid,recipient,kind,n,provider,failure);
 if provider is null and n=6 and recipient<>'support' then
 insert into public.booking_request_email_queue(booking_id,recipient_role,event) values(bid,'support','alert:'||recipient||':'||kind) on conflict do nothing;
 end if;
 return true;
end $$;
revoke all on function public.claim_booking_mail(uuid,text,text),public.finish_booking_mail(uuid,text,text,int,text,text) from public,anon,authenticated;
grant execute on function public.claim_booking_mail(uuid,text,text),public.finish_booking_mail(uuid,text,text,int,text,text) to service_role;

