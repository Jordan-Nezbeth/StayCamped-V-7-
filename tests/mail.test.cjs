const test=require('node:test');
const assert=require('node:assert/strict');
const {stripTypeScriptTypes}=require('node:module');
const source=stripTypeScriptTypes(require('node:fs').readFileSync('supabase/functions/send-booking-emails/index.ts','utf8'));
test('sandbox mail stays isolated and records provider outcomes', async()=>{
 let handler, target="invalid", sent=0, results=[];
 const fetch=async(url,options)=>{
   const body=JSON.parse(options.body);
   if(url.endsWith('/pending_booking_emails'))return Response.json(['arrival','payment_success:id','alert:host:arrival'].map(event=>({
    event, booking_id:'fixture',email:'never@example.invalid',recipient_role:'guest',nightly_price:90,delivery_setup_cents:10000,check_in:'2027-01-10',check_out:'2027-01-13'
   })));
   if(url.endsWith('/claim_booking_mail'))return Response.json(1);
   if(url.endsWith('/finish_booking_mail')){ results.push(body);return Response.json(true); }
   if(url.endsWith('/issue_mail_ticket'))return Response.json('abc');
   assert.equal(url,'https://www.staycamped.com/api/booking-mail');
   assert.equal(body.ticket,'abc');
   assert.match(JSON.parse(body.payload).text,/\$370.00/);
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

test('relay refuses invalid tickets and ignores recipient overrides',async()=>{
 const mail=require('../api/booking-mail.js');
 process.env.STAYCAMPED_RESEND_KEY='mock';
 process.env.STAYCAMPED_SUPABASE_PUBLISHABLE_KEY='mock';
 let allow=false, sends=0;
 const req={method:'POST',body:{ticket:'a'.repeat(36),payload:JSON.stringify({to:'bad@example.invalid',id:'test',subject:'test',text:'test'})}};
 const res={setHeader(){},status(n){this.code=n;return this},end(){},json(v){this.result=v}};
 global.fetch=async(url,opts)=>{
   if(url.endsWith('consume_mail_ticket'))return Response.json(allow);
   assert.equal(url,'https://api.resend.com/emails');
   assert.deepEqual(JSON.parse(opts.body).to,['support@staycamped.com']);
   sends++;return Response.json({id:'ok'});
 };
 await mail(req,res);assert.equal(res.code,403);assert.equal(sends,0);
 allow=true;await mail(req,res);assert.equal(res.result.id,'ok');assert.equal(sends,1);
 req.body.payload=JSON.stringify({id:'test/guest/requested',pilot:{role:'guest',address:'unknown@example.invalid'}});
 await mail(req,res);assert.equal(res.code,403);assert.equal(sends,1);
});
