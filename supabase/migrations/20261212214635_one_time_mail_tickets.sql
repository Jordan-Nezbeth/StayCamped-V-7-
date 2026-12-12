create table public.booking_mail_tickets(
 digest bytea primary key, payload_hash text not null, expires timestamptz not null
);
alter table public.booking_mail_tickets enable row level security;
revoke all on public.booking_mail_tickets from public,anon,authenticated;
create function public.issue_mail_ticket(payload_hash text) returns uuid
language plpgsql security definer set search_path='' as $$
declare ticket uuid:=gen_random_uuid();
begin
 delete from public.booking_mail_tickets where expires<now();
 insert into public.booking_mail_tickets values(sha256(uuid_send(ticket)),payload_hash,now()+interval '60 seconds');
 return ticket;
end $$;
create function public.consume_mail_ticket(ticket uuid,expected_hash text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 delete from public.booking_mail_tickets where digest=sha256(uuid_send(ticket)) and payload_hash=expected_hash and expires>now();
 return found;
end $$;
revoke all on function public.issue_mail_ticket(text),public.consume_mail_ticket(uuid,text) from public,anon,authenticated;
grant execute on function public.issue_mail_ticket(text) to service_role;
grant execute on function public.consume_mail_ticket(uuid,text) to anon;
