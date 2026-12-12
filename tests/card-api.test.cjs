const test=require('node:test'),assert=require('node:assert/strict'),handler=require('../api/card');
process.env.STAYCAMPED_STRIPE_TEST_KEY='rk_test_fixture';
process.env.STAYCAMPED_TEST_BOOKING_FEE_CENTS='800';
const draft={listing:'rv',arrival:'2030-01-01',departure:'2030-01-03',park:'Lake',site:'1',nightly:7000,delivery:10000};
const booking='00000000-0000-0000-0000-000000000001';
const setup={id:'cs_test_abc',mode:'setup',status:'complete',livemode:false,customer:'cus',client_reference_id:'guest',metadata:{...draft,total:'24800',agreed:Date.now(),terms:'sandbox-v1'},setup_intent:{customer:'cus',livemode:false,status:'succeeded',payment_method:'pm'}};
let user='guest',pays=0,prior=[],stay={listing_id:'rv',renter_id:'guest',owner_id:'host',sandbox_session:setup.id,guest_terms_v1_at:'now',status:'pending',nightly_price:70,delivery_setup_cents:10000,campground:'Lake',campsite:'1',sandbox_total:24800,check_in:draft.arrival,check_out:draft.departure};
global.fetch=async(url,opt)=>{
 let out;
 if(url.endsWith('/user'))out={id:user};
 else if(url.endsWith('/browse_camper_catalog'))out=[{id:'rv',price_per_night:70}];
 else if(url.endsWith('/camper_delivery_options'))out={rates:[{campground:'Lake',cents:10000}]};
 else if(url.endsWith('/sessions')){assert.equal(opt.body.get('mode'),'setup');out={...setup,url:'https://checkout.stripe.com/test'}}
 else if(url.includes('/sessions/'))out=setup;
 else if(url.includes('booking_requests?'))out=[stay];
 else if(url.endsWith('submit_test_stay'))out=booking;
 else if(url.endsWith('approve_test_stay')){stay.status='accepted';stay.host_terms_v1_at='now';stay.decided_at=new Date().toISOString();out='accepted'}
 else if(url.includes('payment_intents?'))out={data:prior};
 else if(url.endsWith('payment_intents')){pays++;out={livemode:false,customer:'cus',payment_method:'pm',metadata:{booking},currency:'usd',amount:+opt.body.get('amount'),amount_received:24800,status:'succeeded'};prior.push(out)}
 else throw Error();
 return {ok:true,json:async()=>out};
};
function invoke(action,changes={}){return handler({method:'POST',headers:{origin:'https://stay-camped-v-7-krr4.vercel.app',authorization:'Bearer test'},body:{action,booking,draft,session:setup.id,total:24800,version:'sandbox-v1',delivery:10000,...changes}},{setHeader(){},status(){return this},json:x=>x})}
test('guest and host sandbox lifecycle',async()=>{
 assert.ok((await invoke('start',{version:null})).error);
 assert.ok((await invoke('start',{total:1})).error);
 assert.ok((await invoke('start')).url);
 assert.equal((await invoke('finish')).id,booking);
 assert.ok((await invoke('approve')).error);
 assert.equal(pays,0);
 user='host';
 assert.ok((await invoke('approve',{delivery:0})).error);
 assert.ok((await invoke('approve')).paid);
 assert.ok((await invoke('approve')).paid);
 user='guest';
 assert.ok((await invoke('receipt')).paid);
 assert.equal(pays,1);
});
