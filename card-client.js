import { supabase } from './loadListings.js';
export async function cardAction(input) {
  const {data:{session}}=await supabase.auth.getSession();
  if(!session) throw Error('Sign in again.');
  const r=await fetch('/api/card',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({...input,version:'sandbox-v1'})});
  if(!r.ok)throw Error('Unable to verify test payment.');
  return r.json();
}
export function receipt(card,b) {
  const note=document.createElement('p');
  note.textContent='Checking test payment…';
  card.append(note);
  cardAction({action:'receipt',session:b.sandbox_session,booking:b.id}).then(r=>{
    note.textContent=r.paid?'Test payment successful · Simulated stay confirmed.':'Payment pending. This stay is not confirmed.';
  }).catch(()=>note.textContent='Payment unverified. Do not deliver. Refresh to check again.');
}
