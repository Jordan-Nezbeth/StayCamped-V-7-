const {createHash}=require('node:crypto');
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
    const {subject,text,id,pilot}=JSON.parse(payload);
    // Only allow role-specific pilot addresses on a signed, single-use request.
    let destination='support@staycamped.com';
    if(pilot!==undefined){
      const permitted=new Map([
        ['guest','736fa4b21ae1220e7131eeb32694e5817e8eaeb0d77aa2857a9cf2eb6f282dbe'],
        ['host','96920c2cc8fa1e57580a4ed1388ae4abbdd59993adcc455ea4bc46e7134f4065']
      ]);
      if(typeof pilot?.address!=='string'||!permitted.has(pilot.role)||
         createHash('sha256').update(pilot.address).digest('hex')!==permitted.get(pilot.role)||
         id.split('/')[1]!==pilot.role)return res.status(403).end();
      destination=pilot.address;
    }
    const r=await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':id},
      body:JSON.stringify({from:'Stay Camped <bookings@staycamped.com>',reply_to:'support@staycamped.com',
        to:[destination],subject,text}),signal:AbortSignal.timeout(6500)
    });
    if(!r.ok)return res.status(r.status).end();
    return res.json({id:(await r.json()).id});
  }catch{return res.status(502).end()}
};
