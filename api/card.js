const allowedOrigins = new Set(['https://stay-camped-v-7-krr4.vercel.app', 'https://www.staycamped.com']);
const db='https://vqoirfycaqbaknfetdxj.supabase.co';
const terms='sandbox-v1';
const valid=(ok)=>{if(!ok)throw Error('Review required')};
const token=/^cs_test_[A-Za-z0-9_]+$/;
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 const key=process.env.STAYCAMPED_STRIPE_TEST_KEY;
 const fee=Number(process.env.STAYCAMPED_TEST_BOOKING_FEE_CENTS);
 const origin=req.headers.origin;
 const authorization=req.headers.authorization;
 if(req.method!=='POST'||!allowedOrigins.has(origin)||!/^Bearer \S+$/.test(authorization||'')||!/^rk_test_/.test(key||'')||fee!==800)return res.status(403).json({error:'Test checkout unavailable'});
 async function call(path,body){
  const r=await fetch(db+path,{method:body?'POST':'GET',headers:{authorization,apikey:process.env.STAYCAMPED_SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(7000)});
  valid(r.ok);return r.json();
 }
 async function stripe(path,body,id){
  const r=await fetch('https://api.stripe.com/v1/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,...(id?{'Idempotency-Key':id}:{})},body:body?new URLSearchParams(body):undefined,signal:AbortSignal.timeout(9000)});
  if(!r.ok){const e=(await r.json()).error;throw Error('Stripe '+r.status+' '+[e.code,e.param,e.type].filter(x=>x&&/^[a-z_]{1,42}$/.test(x)).join(' '))}
  const s=await r.json();valid(s.livemode===false);return s;
 }
 try{
  const user=await call('/auth/v1/user');valid(user.id&&!user.is_anonymous);
  const {action,draft:d,session,booking,window,delivery,version,total}=req.body;
  if(action==='start'){
   valid(version===terms&&typeof d.park==='string'&&typeof d.site==='string'&&d.site.trim()&&d.site.length<=80&&d.park.length<=160);
   const nights=(Date.parse(d.departure)-Date.parse(d.arrival))/86400000;
   const listing=(await call('/rest/v1/rpc/browse_camper_catalog',{})).find(x=>x.id===d.listing);
   const options=await call('/rest/v1/rpc/camper_delivery_options',{p_listing:d.listing});
   valid(listing&&!listing.is_owned&&Number.isInteger(nights)&&nights>0&&d.arrival>=new Date().toISOString().slice(0,10)&&Math.round(listing.price_per_night*100)===d.nightly);
   valid(Number.isInteger(d.delivery)&&options.rates.some(x=>x.campground===d.park&&x.cents===d.delivery)&&total===nights*d.nightly+d.delivery+fee&&total>=50&&total<=99999999);
   const input={mode:'setup',currency:'usd',customer_creation:'always',client_reference_id:user.id,
    'metadata[terms]':terms,'metadata[total]':total,'metadata[agreed]':Date.now(),
    success_url:origin+'/guest-portal.html?setup={CHECKOUT_SESSION_ID}',cancel_url:origin+'/book-a-stay.html',
    'custom_text[submit][message]':'Test cards only. Save a card and request this stay. On approval we will simulate one payment of $'+(total/100).toFixed(2)+'. No real charge.'};
   for(const name of ['listing','arrival','departure','nightly','delivery','park','site'])input['metadata['+name+']']=d[name];
   const s=await stripe('checkout/sessions',input);
   valid(s.mode==='setup'&&token.test(s.id)&&new URL(s.url).origin==='https://checkout.stripe.com');
   return res.json({url:s.url});
  }
  valid(token.test(session)&&['finish','approve','receipt'].includes(action));
  const s=await stripe('checkout/sessions/'+session+'?expand[]=setup_intent');
  const m=s.metadata,i=s.setup_intent;
  valid(s.id===session&&s.mode==='setup'&&s.status==='complete'&&s.customer&&i.customer===s.customer&&i.livemode===false&&i.status==='succeeded'&&i.payment_method&&m.terms===terms);
  if(action==='finish'){
   valid(s.client_reference_id===user.id&&Date.now()-Number(m.agreed)<86400000);
   const id=await call('/rest/v1/rpc/submit_test_stay',{p_draft:m,p_terms:terms,p_session:session,p_total:Number(m.total)});
   return res.json({id});
  }
  valid(/^[0-9a-f-]{36}$/.test(booking));
  const read=async()=> (await call('/rest/v1/booking_requests?id=eq.'+booking))[0];
  let b=await read();
  valid(b&&b.sandbox_session===session&&b.renter_id===s.client_reference_id&&b.guest_terms_v1_at&&b.listing_id===m.listing&&b.check_in===m.arrival&&b.check_out===m.departure&&b.campground===m.park&&b.campsite===m.site&&b.sandbox_total===Number(m.total)&&b.delivery_setup_cents===Number(m.delivery)&&Math.round(b.nightly_price*100)===Number(m.nightly));
  let pendingPayments;
  if(action==='approve'){
   valid(version===terms&&user.id===b.owner_id&&!b.cancellation_requested_by&&delivery===b.delivery_setup_cents);
   if(b.status==='pending'){
    // Leave dates available if Stripe cannot read payment history.
    pendingPayments=await callStripeList();
    await call('/rest/v1/rpc/approve_test_stay',{p_booking:booking,p_window:window,p_delivery:delivery,p_terms:terms});
   }
   b=await read();
  }
  valid(b.status==='accepted'&&b.host_terms_v1_at);
  const path='payment_intents';
  const matches=p=>p.livemode===false&&p.metadata?.booking===booking&&p.amount===b.sandbox_total&&p.currency==='usd'&&p.customer===s.customer&&p.payment_method===i.payment_method;
  const prior=(pendingPayments ?? await callStripeList()).find(matches);
  async function callStripeList(){
   const r=await fetch('https://api.stripe.com/v1/payment_intents?customer='+encodeURIComponent(s.customer),{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(7000)});
   valid(r.ok);const list=await r.json();valid(Array.isArray(list.data)&&!list.has_more);return list.data;
  }
  let p=prior;
  if(!p&&action==='approve'){
   valid(!b.cancellation_requested_by&&Date.now()-Date.parse(b.decided_at)<20*3600000);
   p=await stripe(path,{amount:b.sandbox_total,currency:'usd',customer:s.customer,payment_method:i.payment_method,confirm:true,off_session:true,'payment_method_types[0]':'card','metadata[booking]':booking},'sc-test-'+booking);
  }
  return res.json({paid:!!p&&matches(p)&&p.status==='succeeded'&&p.amount_received===b.sandbox_total});
 }catch(e){return res.status(409).json({error:e.message.startsWith('Stripe ')?e.message:'Unable to verify the stay or price.'})}
};
