-- Review only. Resolve legacy pending requests and coordinate client rollout before applying.
begin;
create table public.booking_agreements (
 booking_id uuid references public.booking_requests(id) not null,
 participant text not null check (participant in ('guest','host')),
 actor uuid not null references auth.users(id),
 version text not null,
 agreed_at timestamptz not null default now(),
 primary key (booking_id,participant,version)
);
alter table public.booking_agreements enable row level security;
revoke all on public.booking_agreements from public,anon,authenticated;

create function public.request_agreed_stay(p_listing uuid,p_check_in date,p_check_out date,p_campground text,p_campsite text,p_terms text)
returns uuid language plpgsql security definer set search_path='' as $$
declare b uuid;
begin
 if p_terms is distinct from 'v1' then raise exception 'Review the current guest terms.'; end if;
 b := public.request_campsite_booking(p_listing,p_check_in,p_check_out,p_campground,p_campsite);
 insert into public.booking_agreements(booking_id,participant,actor,version)
 values(b,'guest',auth.uid(),p_terms) on conflict do nothing;
 return b;
end $$;

create function public.approve_agreed_stay(p_booking uuid,p_terms text,p_window text default null,p_delivery_setup_cents integer default null)
returns text language plpgsql security definer set search_path='' as $$
declare result text;
begin
 if p_terms is distinct from 'v1' or not exists (
 select 1 from public.booking_agreements a join public.booking_requests b on b.id=a.booking_id
 where b.id=p_booking and b.owner_id=auth.uid() and b.renter_id=a.actor
 and a.participant='guest' and a.version=p_terms
 ) then raise exception 'Both parties must agree to the current booking terms.'; end if;
 if p_window is null and p_delivery_setup_cents is null then
   result := public.decide_booking(p_booking,true);
 else
   result := public.confirm_setup_with_quote(p_booking,p_window,p_delivery_setup_cents);
 end if;
 if result is distinct from 'accepted' then raise exception 'Approval failed.'; end if;
 insert into public.booking_agreements(booking_id,participant,actor,version)
 values(p_booking,'host',auth.uid(),p_terms) on conflict do nothing;
 return result;
end $$;

create function public.decline_stay(p_booking uuid) returns text
language sql security definer set search_path='' as $$ select public.decide_booking(p_booking,false) $$;
revoke execute on function public.request_booking(uuid,date,date), public.request_campsite_booking(uuid,date,date,text,text),
 public.decide_booking(uuid,boolean), public.confirm_campsite_setup(uuid,text), public.confirm_setup_with_quote(uuid,text,integer)
 from public,anon,authenticated;
revoke execute on function public.request_agreed_stay(uuid,date,date,text,text,text),public.approve_agreed_stay(uuid,text,text,integer),public.decline_stay(uuid) from public,anon;
grant execute on function public.request_agreed_stay(uuid,date,date,text,text,text),public.approve_agreed_stay(uuid,text,text,integer),public.decline_stay(uuid) to authenticated;
commit;
