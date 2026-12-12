alter table public.booking_requests
 add column sandbox_session text unique,
 add column sandbox_total integer,
 add column guest_terms_v1_at timestamptz,
 add column host_terms_v1_at timestamptz;
create function public.submit_test_stay(p_draft jsonb,p_session text,p_total int,p_terms text)
returns uuid language plpgsql security definer set search_path='' as $$
declare bid uuid; b public.booking_requests;
begin
 if p_terms is distinct from 'sandbox-v1' or auth.uid() is null or
 (p_session is not null and (p_session !~ '^cs_test_[A-Za-z0-9_]+$' or p_total is null or p_total<50)) or
 (p_session is null) <> ((p_draft->>'delivery') is null) then raise exception 'Review required'; end if;
 bid:=public.request_priced_campsite_booking((p_draft->>'listing')::uuid,(p_draft->>'arrival')::date,(p_draft->>'departure')::date,p_draft->>'park',p_draft->>'site',(p_draft->>'nightly')::int,(p_draft->>'delivery')::int);
 select * into strict b from public.booking_requests where id=bid and renter_id=auth.uid() for update;
 if b.status<>'pending' or (b.sandbox_session is not null and b.sandbox_session is distinct from p_session)
 or (p_session is not null and p_total is distinct from ((b.check_out-b.check_in)*round(b.nightly_price*100)+b.delivery_setup_cents+800))
 then raise exception 'Existing request or price changed'; end if;
 update public.booking_requests set guest_terms_v1_at=coalesce(guest_terms_v1_at,now()),sandbox_session=p_session,sandbox_total=p_total where id=bid;
 return bid;
end $$;
create function public.approve_test_stay(p_booking uuid,p_window text,p_delivery int,p_terms text)
returns text language plpgsql security definer set search_path='' as $$
declare b public.booking_requests;
begin
 select * into strict b from public.booking_requests where id=p_booking and owner_id=auth.uid() for update;
 if p_terms is distinct from 'sandbox-v1' or b.cancellation_requested_by is not null or (b.delivery_setup_cents is not null and b.delivery_setup_cents is distinct from p_delivery) then raise exception 'Review required'; end if;
 if b.campground is null then perform public.decide_booking(p_booking,true);
 else perform public.confirm_setup_with_quote(p_booking,p_window,p_delivery); end if;
 update public.booking_requests set host_terms_v1_at=coalesce(host_terms_v1_at,now()) where id=p_booking and status='accepted';
 return 'accepted';
end $$;
revoke all on function public.submit_test_stay(jsonb,text,int,text),public.approve_test_stay(uuid,text,int,text) from public,anon;
grant execute on function public.submit_test_stay(jsonb,text,int,text),public.approve_test_stay(uuid,text,int,text) to authenticated;
