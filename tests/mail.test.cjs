const test=require('node:test');
const assert=require('node:assert/strict');
const {stripTypeScriptTypes}=require('node:module');
const source=stripTypeScriptTypes(require('node:fs').readFileSync('supabase/functions/send-booking-emails/index.ts','utf8'));
test('sandbox mail stays isolated and records provider outcomes', async()=>{
 let handler, target, sent=0, results=[];
 const fetch=async(url,options)=>{
   const body=JSON.parse(options.body);
   if(url.endsWith('/pending_booking_emails'))return Response.json(['arrival','payment_success:id','alert:host:arrival'].map(event=>({
    event, booking_id:'fixture',email:'never@example.invalid',recipient_role:'guest',nightly_price:90,delivery_setup_cents:10000,check_in:'2027-01-10',check_out:'2027-01-13'
   })));
   if(url.endsWith('/claim_booking_mail'))return Response.json(1);
   if(url.endsWith('/finish_booking_mail')){ results.push(body);return Response.json(true); }
   assert.equal(url,'https://api.resend.com/emails');
   assert.deepEqual(body.to,['support@staycamped.com']);
   assert.match(body.text,/\$370.00/);
   sent++;
   return sent===1?new Response(null,{status:429}):Response.json({id:'mock-id'});
 };
 const Deno={serve:f=>handler=f,env:{get:k=>k==='BOOKING_TEST_RECIPIENT'?target:'mock'}};
 new Function('Deno','fetch',source)(Deno,fetch);
 const req=new Request('https://example.invalid',{method:'POST',headers:{'X-Booking-Worker-Secret':'mock'}});
 assert.equal((await handler(req)).status,503);
 target='never@example.invalid';
 assert.equal((await handler(req)).status,503);
 target='support@staycamped.com';
 assert.equal((await handler(req)).status,502);
 assert.equal(sent,3);
 assert.equal(results[0].failure,'http_429');
 assert.equal(results[1].provider,'mock-id');
});
