create extension if not exists pg_cron;
create extension if not exists pg_net;
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'staycamped_worker');
create or replace function public.check_booking_worker(candidate text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from vault.decrypted_secrets where name='staycamped_worker' and decrypted_secret=candidate)
$$;
revoke all on function public.check_booking_worker(text) from public,anon,authenticated;
grant execute on function public.check_booking_worker(text) to service_role;
select cron.schedule('staycamped-booking-mail','*/2 * * * *',$job$
  select net.http_post(
    url:='https://vqoirfycaqbaknfetdxj.supabase.co/functions/v1/send-booking-emails',
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZxb2lyZnljYXFiYWtuZmV0ZHhqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTIxNzA5NDgsImV4cCI6MjA2Nzc0Njk0OH0.PJaoaaMQkQmBIdRQLPs7rYWzxivhQloOm2Gd6UTc204',
      'X-Booking-Worker-Secret',(select decrypted_secret from vault.decrypted_secrets where name='staycamped_worker')),
    body:='{}'::jsonb,timeout_milliseconds:=55000)
  where exists(select 1 from public.pending_booking_emails());
$job$);