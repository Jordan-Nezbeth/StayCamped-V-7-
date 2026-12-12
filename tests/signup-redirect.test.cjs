const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.SIGNUP_ASSETS || path.join(__dirname,'..');
const read = name => fs.readFileSync(path.join(root,name),'utf8');
const origin = 'https://stay-camped-v-7-krr4.vercel.app';
for (const [role, target] of [['guest','book-a-stay.html'],['owner','host-portal.html']]) {
  for (const instant of [false,true]) test(role + (instant ? ' session destination' : ' confirmation request'),async () => {
    const page = role+'-signup.html';
    const html = read(page);
    assert.match(html,/src="\.\/account-signup\.js"/);
    let submit, redirect, assigned;
    const status = {};
    const form = {
      dataset:{next:html.match(/data-next="([^"]+)"/)[1]},
      elements:{email:{value:'fixture@example.invalid'},password:{value:'fixture'}},
      querySelector:()=>({}),reset(){},addEventListener(event,fn){if(event==='submit')submit=fn}
    };
    vm.runInNewContext(read('account-signup.js').replace(/^import .*$/m,''),{
      URL, document:{querySelector:id=>id==='#account-signup'?form:status},
      window:{location:{href:origin+'/'+page+'?next=http://localhost:3000',assign:url=>assigned=url}},
      supabase:{auth:{signUp:async args=>{
        redirect=args.options.emailRedirectTo;
        return {data:{session:instant?{}:null}};
      }}}
    });
    await submit({preventDefault(){}});
    assert.equal(redirect,origin+'/'+target);
    assert.equal(assigned,instant?redirect:undefined);
    if(!instant)assert.match(status.textContent,/Check your email/);
  });
}
