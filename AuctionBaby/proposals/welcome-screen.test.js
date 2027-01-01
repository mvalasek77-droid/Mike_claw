const {chromium,devices}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path');
const R=__dirname+'/web-next',O=__dirname+'/webshots';fs.mkdirSync(O,{recursive:true});
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webmanifest':'application/json'};
const srv=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';const f=path.join(R,p);fs.existsSync(f)?(r.writeHead(200,{'Content-Type':T[path.extname(f)]||'text/plain'}),r.end(fs.readFileSync(f))):(r.writeHead(404),r.end())});
let bad=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)bad++};
function api(){const db={calls:[],users:{},prof:null,dob:null};return{db,h:async rt=>{const q=rt.request(),u=new URL(q.url()),b=(()=>{try{return JSON.parse(q.postData()||'{}')}catch{return{}}})();const H={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
 const J=(o,s=200)=>rt.fulfill({status:s,headers:H,contentType:'application/json',body:JSON.stringify(o)});if(q.method()==='OPTIONS')return rt.fulfill({status:204,headers:H});
 db.calls.push([q.method(),u.pathname,b]);const usr=()=>({id:'u1',name:null,email:'t@example.com',dateOfBirth:db.dob});
 switch(q.method()+u.pathname){case'POST/auth/register':if((b.password||'').length<8)return J({error:'Password must be at least 8 characters'},400);return J({userId:'u1',sessionToken:'tok',isNew:true,user:usr()});
 case'POST/auth/login':return J({userId:'u1',sessionToken:'tok',isNew:false,user:usr()});case'GET/me':return J({user:usr()});
 case'POST/me/dob':db.dob=b.dateOfBirth;return J({ok:true});case'GET/me/profile':return db.prof?J({profile:db.prof}):J({error:'none'},404);
 case'PUT/me/profile':if(db.failOnce){db.failOnce=0;return J({error:'server hiccup'},500)}db.prof={photos:[],...db.prof,...b};return J({profile:db.prof});default:return J({profiles:[],bids:[],matches:[],items:[]})}}}}
(async()=>{await new Promise(r=>srv.listen(8123,r));const br=await chromium.launch();
const run=async(name,dev,role)=>{const {defaultBrowserType,...d}=devices[dev];const c=await br.newContext({...d,serviceWorkers:'block'}),p=await c.newPage(),A=api();p.setDefaultTimeout(6000);p.on('pageerror',e=>ok(false,name+' page error '+e.message));
 await c.route(u=>u.hostname!=='localhost',rt=>new URL(rt.request().url()).hostname.endsWith('workers.dev')?A.h(rt):rt.abort());
 await p.goto('http://localhost:8123/');await p.waitForSelector('#w-new',{timeout:8000});
 const sn=await p.$('.safety-notice button');const shot=n=>p.screenshot({path:`${O}/${name}-${n}.png`});
 const closeSafety=async()=>{const n=p.locator('.safety-notice');await n.waitFor({timeout:4000}).catch(()=>{});if(await n.count()){const cb=n.locator('input[type=checkbox]');if(await cb.count())await cb.first().check();const ids=await n.locator('button').evaluateAll(b=>b.map(x=>x.id+'|'+x.innerText));console.log(name,'notice buttons',ids.join(' ; '));await n.locator('button').first().click();await n.waitFor({state:'detached',timeout:3000})}};
 await p.waitForTimeout(700);await closeSafety();await shot('w1');for(const i of[1,2]){await p.click(`[data-dot="${i}"]`);await p.waitForTimeout(900);await shot('w'+(i+1));}
 await p.click('.w-deck');ok(await p.$eval('.w-slide',e=>e.classList.contains('on')),name+': tapping moves to the next slide');
 ok(await p.evaluate(()=>{const b=document.querySelector('.w-actions').getBoundingClientRect();return b.bottom<=innerHeight+1&&document.documentElement.scrollWidth<=innerWidth}),name+': welcome fits the screen');
 await p.click('#w-have');await p.waitForSelector('#ob-signin');ok(/Welcome back/.test(await p.innerText('h1'))&&/Sign in/.test(await p.innerText('#ob-signin')),name+': existing-member screen');await p.waitForTimeout(300);await shot('have');
 await p.goBack();await p.waitForSelector('#w-peek');ok(true,name+': phone back button returns to welcome');await p.click('#w-peek');await p.waitForSelector('#guest-join');await p.click('#guest-join');await p.waitForSelector('#ob-register');ok(true,name+': guest join goes to the form');
 await p.click('#ob-back');await p.waitForSelector('#w-new');await p.click('#w-new');await p.waitForSelector('#ob-register');await p.waitForTimeout(300);await shot(1);ok(!await p.$('#ob-name'),name+': step 1 has no profile fields');
 await p.fill('#ob-email','t@example.com');await p.fill('#ob-pass','short');await p.click('#ob-register');await p.waitForTimeout(300);ok(/8 characters/.test(await p.innerText('#ob-pw-msg')),name+': short password explained');
 ok(await p.inputValue('#ob-email')==='t@example.com',name+': email kept after error');
 await p.fill('#ob-pass','longenough1');await p.click('#ob-register');await p.waitForSelector('#ob-go');await p.waitForTimeout(300);ok(!await p.$('#ob-apple')&&!await p.$('#ob-pass'),name+': sign-in options gone on step 2');
 ok(await p.evaluate(()=>scrollY)===0,name+': step 2 starts at top');await p.waitForTimeout(2500);await shot(2);
 const vis=await p.evaluate(()=>document.querySelector('#ob-go').getBoundingClientRect().bottom+scrollY);console.log(name,'step 2 button bottom',Math.round(vis),'viewport',p.viewportSize().height);
 await p.fill('#ob-name','Test Person');await p.click(`[data-role=${role}]`);ok(await p.inputValue('#ob-name')==='Test Person',name+': name kept after picking side');
 await p.click('#ob-go');await p.waitForTimeout(200);ok(!A.db.prof,name+': blocked without birthday');
 await p.fill('#ob-dob','2015-01-01');await p.click('#ob-go');await p.waitForTimeout(200);ok(!A.db.prof,name+': under 18 blocked');
 await p.fill('#ob-dob','1994-05-05');A.db.failOnce=1;await p.click('#ob-go');await p.waitForTimeout(500);ok(!A.db.prof&&await p.isEnabled('#ob-go'),name+': server error lets them retry');
 await p.click('#ob-go');await p.waitForFunction(()=>location.hash==='#/floor');ok(A.db.prof&&A.db.prof.role===role&&A.db.prof.name==='Test Person',name+': profile saved with right side');ok(A.db.prof.startingBid===(role==='woman'?100:null),name+': opening bid right');
 await p.waitForTimeout(1200);await p.evaluate(()=>document.querySelectorAll('.tour,.safety-notice').forEach(e=>e.remove()));await shot(3);
 A.db.prof={...A.db.prof,startingBid:role==='woman'?250:null,archetype:'romantic',prompts:[{question:'From iOS',answer:'keep me'}]};
 await p.evaluate(()=>{location.hash='#/you'});await p.waitForSelector('button.btn[data-go=edit]');await shot(4);await p.click('button.btn[data-go=edit]');await p.waitForSelector('#ed-save');
 await p.fill('#ed-city','Seattle');await p.fill('#ed-bio','Hello "there"');await p.fill('#ed-pleasure','Apple pie');await p.click('[data-interest=Food]');await shot(5);await p.click('#ed-save');await p.waitForFunction(()=>location.hash==='#/you');
 const q=A.db.prof;ok(q.location==='Seattle'&&q.bio==='Hello "there"'&&q.interests.join()==='Food',name+': edits saved');ok(q.archetype==='romantic'&&q.prompts.some(x=>x.question==='From iOS')&&q.prompts.some(x=>x.answer==='Apple pie')&&q.startingBid===(role==='woman'?250:null),name+': other saved fields survive an edit');
 // new account on the same phone
 await p.evaluate(()=>document.querySelectorAll('.tour,.invite').forEach(e=>e.remove()));{const top=await p.evaluate(()=>{const b=document.querySelector('#signout');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect(),e=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return e.id||e.outerHTML.slice(0,160)});console.log(name,'on top of sign out:',top);await p.waitForTimeout(700);const d=await p.$$('[role=dialog]');console.log(name,'dialogs',d.length);for(const x of d)await x.evaluate(e=>e.remove());await p.click('#signout');await p.waitForSelector('#w-new');await p.click('#w-new');await p.waitForSelector('#ob-register').catch(async e=>{await shot('fail');throw e})}A.db.prof=null;A.db.dob=null;await p.fill('#ob-email','n@example.com');await p.fill('#ob-pass','longenough1');await p.click('#ob-register');await p.waitForSelector('#ob-go');ok(await p.inputValue('#ob-name')===''&&!await p.$('[aria-pressed=true]'),name+': second account starts blank');
 await p.reload();await p.waitForSelector('#ob-go');ok(true,name+': coming back later lands on step 2');
 A.db.prof={role,name:'Back Again',location:'Seattle',prompts:[],interests:[],photos:[]};A.db.dob='1990-01-01';await p.evaluate(()=>document.querySelectorAll('.safety-notice').forEach(e=>e.remove()));await p.click('#ob-switch');await p.waitForSelector('#ob-signin');await p.fill('#ob-email','t@example.com');await p.fill('#ob-pass','longenough1');await p.click('#ob-signin');await p.waitForFunction(()=>location.hash==='#/floor');ok(true,name+': returning member skips setup');
 await c.close()};
await Promise.all([run('iphone','iPhone 14','woman'),run('android','Pixel 7','man')]);
await br.close();srv.close();console.log(bad?bad+' FAILED':'ALL PASSED');process.exit(bad?1:0)})().catch(e=>{console.error('ERROR',e.message);process.exit(1)})
