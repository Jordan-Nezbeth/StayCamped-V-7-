// Server only. Inputs come from authenticated, locked booking drafts, never browser totals.
const origin = 'https://stay-camped-v-7-krr4.vercel.app';
function setup(draft) {
  const {id,guest,customer,total,version,consentAt} = draft;
  if (!id || !guest || !/^cus_[a-zA-Z0-9]+$/.test(customer || '') ||
      !Number.isSafeInteger(total) || total < 50 || total > 99999999 ||
      !version || !consentAt || draft.state !== 'draft') throw Error('Review price and terms first');
  return new URLSearchParams({
    mode:'setup', currency:'usd', customer, client_reference_id:id,
    'payment_method_types[0]':'card', 'metadata[guest]':guest,
    'metadata[total]':String(total), 'metadata[version]':version,
    'custom_text[submit][message]':'Save your card for this request. No charge today. If the host approves, Stay Camped will attempt one charge of $'+(total/100).toFixed(2)+'.',
    success_url:origin+'/guest-portal.html?setup={CHECKOUT_SESSION_ID}',
    cancel_url:origin+'/book-a-stay.html'
  });
}
// Only after authenticated Stripe retrieval with expand[]=setup_intent.
function canSubmit(d,s) {
  setup(d);
  const i=s?.setup_intent;
  return !!(s?.id && s.id===d.session && s.livemode===false && s.mode==='setup' &&
    s.status==='complete' && s.customer===d.customer && s.client_reference_id===d.id &&
    s.metadata?.guest===d.guest && s.metadata.total===String(d.total) &&
    s.metadata.version===d.version && i?.status==='succeeded' && i.livemode===false &&
    i.customer===d.customer && /^pm_[a-zA-Z0-9]+$/.test(i.payment_method || ''));
}
// Caller must reserve dates atomically and persist payment state before dispatch.
// Only a verified successful payment event may confirm a stay.
function payment(d, currentTotal) {
  if (d.state!=='approved_awaiting_payment' || !d.reserved || !d.consentAt ||
      d.cancelled || d.total!==currentTotal || !Number.isSafeInteger(currentTotal) ||
      currentTotal<50 || currentTotal>99999999 || !d.id || !d.setupVerified ||
      !d.customer || !d.method) throw Error('Payment blocked');
  return {key:'stay-test-payment-'+d.id,body:new URLSearchParams({
    amount:String(currentTotal),currency:'usd',customer:d.customer,payment_method:d.method,
    off_session:'true',confirm:'true','metadata[request]':d.id
  })};
}
module.exports={setup,canSubmit,payment};
