const {createHash}=require('node:crypto');
const {bookingMailHtml}=require("../booking-mail-html.cjs");
module.exports=async function mail(req,res){
  res.setHeader('Cache-Control','no-store');
  const key=process.env.STAYCAMPED_RESEND_KEY;
  const apikey=process.env.STAYCAMPED_SUPABASE_PUBLISHABLE_KEY;
  if(!key||!apikey)return res.status(503).end();
  const {ticket,payload}=req.body||{};
  if(req.method!=='POST'||typeof ticket!=='string'||!/^[a-f0-9-]{36}$/.test(ticket)||
    typeof payload!=='string'||payload.length>16000)return res.status(403).end();
  try{
    const expected_hash=createHash('sha256').update(payload).digest('hex');
    const check=await fetch('https://vqoirfycaqbaknfetdxj.supabase.co/rest/v1/rpc/consume_mail_ticket',{
      method:'POST',headers:{apikey,'Content-Type':'application/json'},
      body:JSON.stringify({ticket,expected_hash}),signal:AbortSignal.timeout(4000)
    });
    if(!check.ok||await check.json()!==true)return res.status(403).end();
    const {subject,text,id}=JSON.parse(payload);
    const r=await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':id},
      body:JSON.stringify({from:'Stay Camped <bookings@staycamped.com>',reply_to:'support@staycamped.com',
        to:['support@staycamped.com'],subject,text,html:bookingMailHtml(subject,text,id)}),signal:AbortSignal.timeout(6500)
    });
    if(!r.ok)return res.status(r.status).end();
    return res.json({id:(await r.json()).id});
  }catch{return res.status(502).end()}
};
